-- assistant.bd tenant-isolated schema. Apply in Supabase SQL editor / migration.
-- RLS on every table; access only via business owner or business_members.
create extension if not exists pgcrypto;

create table if not exists businesses(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  product text not null default 'support',
  website text check (website is null or website ~ '^https?://'),
  allowed_origins text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create table if not exists business_members(
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner','admin','agent','viewer')),
  created_at timestamptz not null default now(),
  primary key (business_id,user_id));
create table if not exists api_keys(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  key_hash text not null unique, -- store hash only, never the raw key
  label text not null default '',
  scopes text[] not null default '{}',
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now());
create table if not exists knowledge(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  category text not null default 'general', title text not null default '',
  text text not null check (char_length(text) <= 20000),
  source_url text, status text not null default 'pending_review'
    check (status in ('pending_review','approved','rejected')),
  confidence numeric check (confidence between 0 and 1),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists conversations(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  channel text not null check (channel in ('web_widget','email','whatsapp','facebook','instagram','telegram','voice','api')),
  customer text not null default 'Guest',
  status text not null default 'open' check (status in ('open','human_handoff','resolved','closed')),
  priority text not null default 'normal', language text not null default 'en',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists messages(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  sender text not null check (sender in ('customer','ai_agent','human_agent','system')),
  text text not null check (char_length(text) <= 4000),
  sources jsonb not null default '[]', created_at timestamptz not null default now());
create table if not exists followups(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  preset text not null, message text not null, due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','sent','cancelled','failed')),
  created_at timestamptz not null default now());
create table if not exists unanswered(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete set null,
  question text not null, reason text not null default 'no_approved_knowledge',
  created_at timestamptz not null default now());
create table if not exists audit_log(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  event text not null, detail jsonb not null default '{}',
  created_at timestamptz not null default now());

create index if not exists idx_knowledge_business_status on knowledge(business_id,status);
create index if not exists idx_conversations_business on conversations(business_id,created_at desc);
create index if not exists idx_messages_conversation on messages(conversation_id,created_at);
create index if not exists idx_followups_due on followups(status,due_at);
create index if not exists idx_audit_business on audit_log(business_id,created_at desc);

create or replace function public.is_business_member(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from businesses b where b.id=bid and b.owner_id=auth.uid())
      or exists(select 1 from business_members m where m.business_id=bid and m.user_id=auth.uid());
$$;

alter table businesses enable row level security;
alter table business_members enable row level security;
alter table api_keys enable row level security;
alter table knowledge enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table followups enable row level security;
alter table unanswered enable row level security;
alter table audit_log enable row level security;

drop policy if exists businesses_owner on businesses;
create policy businesses_owner on businesses for all
  using (owner_id=auth.uid() or public.is_business_member(id))
  with check (owner_id=auth.uid());
drop policy if exists members_read on business_members;
create policy members_read on business_members for select using (public.is_business_member(business_id));
drop policy if exists members_write on business_members;
create policy members_write on business_members for all
  using (exists(select 1 from businesses b where b.id=business_id and b.owner_id=auth.uid()))
  with check (exists(select 1 from businesses b where b.id=business_id and b.owner_id=auth.uid()));

-- Tenant tables: member-only for every operation.
do $$
declare t text;
begin
  foreach t in array array['api_keys','knowledge','conversations','messages','followups','unanswered'] loop
    execute format('drop policy if exists %I_member on %I', t, t);
    execute format('create policy %I_member on %I for all using (public.is_business_member(business_id)) with check (public.is_business_member(business_id))', t, t);
  end loop;
end $$;

-- Audit log: members may read/insert; updates and deletes have no policy (denied).
drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select using (public.is_business_member(business_id));
drop policy if exists audit_insert on audit_log;
create policy audit_insert on audit_log for insert with check (public.is_business_member(business_id));

-- Least-privilege grants (RLS still governs authenticated access).
-- Default privileges otherwise leave anon/authenticated with TRUNCATE and no DML.
revoke all on businesses, business_members, api_keys, knowledge, conversations,
  messages, followups, unanswered, audit_log from public, anon, authenticated, service_role;
grant select, insert, update, delete on businesses, business_members, api_keys,
  knowledge, conversations, messages, followups, unanswered to authenticated;
grant select, insert on audit_log to authenticated; -- append-only for users
grant select, insert, update, delete on businesses, business_members, api_keys,
  knowledge, conversations, messages, followups, unanswered, audit_log to service_role;
revoke all on function public.is_business_member(uuid) from public, anon;
grant execute on function public.is_business_member(uuid) to authenticated, service_role;

-- Form service (Typeform-style onboarding/demo forms), tenant-scoped.
create table if not exists forms(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  title text not null default '',
  status text not null default 'active' check (status in ('active','paused','archived')),
  questions jsonb not null default '[]',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(business_id,slug));
create table if not exists form_responses(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  form_id uuid not null references forms(id) on delete cascade,
  answers jsonb not null default '{}' check (pg_column_size(answers) <= 16384),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  contact_email text check (contact_email is null or char_length(contact_email) <= 200),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 32),
  consent boolean not null default false,
  language text not null default 'en' check (language in ('en','bn','banglish')),
  status text not null default 'new' check (status in ('new','reviewed','archived')),
  created_at timestamptz not null default now());
create index if not exists idx_forms_business on forms(business_id,status);
create index if not exists idx_form_responses_business on form_responses(business_id,created_at desc);
alter table forms enable row level security;
alter table form_responses enable row level security;
drop policy if exists forms_member on forms;
create policy forms_member on forms for all
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
drop policy if exists form_responses_member on form_responses;
create policy form_responses_member on form_responses for all
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
revoke all on forms, form_responses from public, anon, authenticated, service_role;
grant select, insert, update, delete on forms, form_responses to authenticated;
grant select, insert, update, delete on forms, form_responses to service_role;
