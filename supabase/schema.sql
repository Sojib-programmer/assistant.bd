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
