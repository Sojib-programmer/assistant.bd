// assistant.bd production API runtime (Cloudflare Pages advanced-mode _worker.js).
// Persistence: Supabase PostgREST with service-role key held only as a Pages
// secret. Service role bypasses RLS, so every query here is tenant-scoped by
// business_id in code, on top of the RLS proven in supabase/schema.sql.
// Bedrock stays flag-off until scoped IAM + cost proof exist; /ready says so.
const TEMPLATES=[
 {id:"shop",subdomain:"shop.assistant.bd",category:"ecommerce"},
 {id:"fashion",subdomain:"fashion.assistant.bd",category:"fashion"},
 {id:"food",subdomain:"food.assistant.bd",category:"food"},
 {id:"resale",subdomain:"resale.assistant.bd",category:"resale"},
 {id:"support",subdomain:"support.assistant.bd",category:"support"}];
const CHANNELS=["web_widget","email","whatsapp","facebook","instagram","telegram","voice","api"];
const FOLLOWUP_PRESETS=[
 {id:"no_reply_1h",delayMinutes:60,message:"Hi, just checking if you still need help with this."},
 {id:"no_reply_24h",delayMinutes:1440,message:"Hi, following up on your request. Reply here and we will continue."},
 {id:"quote_3d",delayMinutes:4320,message:"Hi, did you get a chance to review the quote?"},
 {id:"resolved_7d",delayMinutes:10080,message:"Hi, is everything working well now?"}];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADERS={"x-content-type-options":"nosniff","referrer-policy":"strict-origin-when-cross-origin",
 "permissions-policy":"camera=(), microphone=(), geolocation=()","cache-control":"no-store"};

export function redact(text=""){return String(text)
 .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,"[redacted-email]")
 .replace(/\b(?:\+?880|0)1[3-9]\d{8}\b/g,"[redacted-phone]")
 .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,"[redacted-card]")
 .replace(/\b\d{10,17}\b/g,"[redacted-number]");}
function detectLanguage(t=""){if(/[\u0980-\u09FF]/.test(t))return "bn";
 if(/\b(ami|apni|koto|dam|kobe|ache|chai|lagbe|hobe|keno|kivabe)\b/i.test(t))return "banglish";return "en";}
async function sha256(s){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(s)));
 return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("");}
async function keyMatches(given,expected){
 if(!given||!expected)return false;
 const[a,b]=await Promise.all([sha256(given),sha256(expected)]);
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}

const hits=new Map();
function rateOk(key,limit=120,now=Date.now()){
 const arr=(hits.get(key)||[]).filter(t=>t>now-60000);
 if(arr.length>=limit)return false;arr.push(now);hits.set(key,arr);return true;}

export function configFromEnv(env={}){
 const origins=String(env.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim()).filter(Boolean);
 return{
  production:env.NODE_ENV==="production",
  apiKey:env.ASSISTANT_API_KEY||"",
  allowedOrigins:origins,
  supabaseEnabled:/^(1|true|yes)$/i.test(String(env.SUPABASE_ENABLED||"")),
  supabaseUrl:String(env.SUPABASE_URL||"").replace(/\/+$/,""),
  supabaseServiceRoleKey:env.SUPABASE_SERVICE_ROLE_KEY||"",
  bedrockEnabled:/^(1|true|yes)$/i.test(String(env.AWS_BEDROCK_ENABLED||"")),
 };}
export function persistenceReady(cfg){
 return cfg.supabaseEnabled&&/^https:\/\//.test(cfg.supabaseUrl)&&cfg.supabaseServiceRoleKey.length>20;}

function makeDb(cfg,fetchImpl){
 async function req(method,table,query="",body){
  const res=await fetchImpl(`${cfg.supabaseUrl}/rest/v1/${table}${query?"?"+query:""}`,{
   method,headers:{apikey:cfg.supabaseServiceRoleKey,authorization:`Bearer ${cfg.supabaseServiceRoleKey}`,
    "content-type":"application/json",prefer:"return=representation"},
   body:body===undefined?undefined:JSON.stringify(body)});
  const text=await res.text();
  if(!res.ok){const e=new Error(`persistence ${method} ${table} failed`);e.status=502;throw e;}
  return text?JSON.parse(text):null;}
 const eq=(col,val)=>`${col}=eq.${encodeURIComponent(val)}`;
 return{
  select:(table,query)=>req("GET",table,query),
  insert:(table,row)=>req("POST",table,"",row),
  update:(table,query,patch)=>req("PATCH",table,query,patch),
  eq,
  async business(id){if(!UUID.test(String(id||"")))return null;
   const rows=await req("GET","businesses",`select=*&${eq("id",id)}&limit=1`);return rows?.[0]||null;},
  async audit(businessId,event,detail={}){
   const safe=JSON.parse(JSON.stringify(detail,(k,v)=>typeof v==="string"?redact(v):v));
   try{await req("POST","audit_log","",{business_id:businessId,event,detail:safe});}catch{}},
 };}

const STOP=new Set("the a an is are what how can i you your please tell me about for and or to of in on do does".split(" "));
// Synonym/intent expansion so natural questions match approved knowledge
// without inventing anything: matching only ever returns approved rows.
const SYNONYMS={
 delivery:["delivery","charge","shipping","courier","dhaka"],shipping:["delivery","charge","courier"],
 charge:["charge","delivery","price","cost"],price:["price","cost","charge","taka"],cost:["cost","price","charge"],
 dam:["price","cost","charge","taka"],"দাম":["price","cost","charge","taka"],koto:["price","cost","charge"],
 cod:["cash","delivery","cod"],cash:["cash","delivery"],return:["return","refund","exchange"],
 refund:["refund","return"],hours:["hours","open","opening"],open:["open","hours","opening"],
 opening:["opening","hours","open"],support:["support","customer","help"],help:["help","support"],
 service:["service","support","platform"],platform:["platform","support"],assistant:["assistant","support"],
 human:["human","handoff"],agent:["agent","support","human"]};
function searchApproved(items,query){
 const raw=String(query).toLowerCase();
 const base=raw.split(/[^a-z0-9\u0980-\u09FF]+/).filter(t=>t&&!STOP.has(t));
 const terms=new Set(base);
 for(const t of base)for(const syn of (SYNONYMS[t]||[]))terms.add(syn);
 // "what do you do / who are you / ki koren" style intent -> about/service knowledge
 if(/\b(what do you do|who are you|what is (this|assistant)|about you)\b/.test(raw)||/কী করেন|কি করেন|আপনি কে/.test(raw))
  for(const t of ["assistant","support","platform","customer","knowledge","human"])terms.add(t);
 return items.filter(k=>k.status==="approved")
  .map(k=>{const hay=(k.text+" "+(k.title||"")).toLowerCase(),cat=(k.category||"").toLowerCase();
   let score=0;for(const t of terms){if(hay.includes(t))score+=1;if(cat.includes(t))score+=2;}
   return{k,score};})
  .filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,3).map(x=>x.k);}
const COPY={
 en:{handoff:"Human handoff requested. A team member will follow up through the business channel.",
     fallback:"I don't have approved information for that yet. I have saved your question for the team — please share contact details or ask for a human.",
     source:"Source",approved:"approved knowledge"},
 bn:{handoff:"মানুষের কাছে পাঠানো হয়েছে। টিমের একজন ব্যবসার চ্যানেলের মাধ্যমে যোগাযোগ করবেন।",
     fallback:"এ বিষয়ে অনুমোদিত তথ্য এখনো আমার কাছে নেই। আপনার প্রশ্নটি টিমের জন্য সংরক্ষণ করা হয়েছে — যোগাযোগের তথ্য দিন অথবা মানুষের সঙ্গে কথা বলতে চান বলুন।",
     source:"উৎস",approved:"অনুমোদিত তথ্য"},
 banglish:{handoff:"Human handoff requested. Team er ekjon business channel diye follow up korben.",
     fallback:"Ei bishoye approved information ekhono amar kache nei. Apnar proshno team er jonno save kora hoyeche — contact details din othoba human er sathe kotha bolte chan bolun.",
     source:"Source",approved:"approved knowledge"}};

export async function handleRequest(req,env={},fetchImpl=fetch){
 const cfg=configFromEnv(env);
 const u=new URL(req.url);
 const origin=req.headers.get("origin")||"";
 const corsOrigin=origin&&cfg.allowedOrigins.includes(origin)?origin:"";
 const J=(obj,status=200)=>{
  const h={...HEADERS,"content-type":"application/json",vary:"Origin"};
  if(corsOrigin)h["access-control-allow-origin"]=corsOrigin;
  return new Response(JSON.stringify(obj),{status,headers:h});};
 const err=(status,error)=>J({error},status);
 try{
  if(req.method==="OPTIONS"){
   if(origin&&!corsOrigin)return err(403,"origin_not_allowed");
   const h={...HEADERS,"access-control-allow-headers":"content-type,x-api-key",
    "access-control-allow-methods":"GET,POST,OPTIONS","access-control-max-age":"600",vary:"Origin"};
   if(corsOrigin)h["access-control-allow-origin"]=corsOrigin;
   return new Response(null,{status:204,headers:h});}
  if(u.pathname==="/health"&&req.method==="GET")
   return J({ok:true,service:"assistant.bd",mode:persistenceReady(cfg)?"production-persistence":"pilot"});
  if(u.pathname==="/ready"&&req.method==="GET"){
   let persistence=false;
   if(persistenceReady(cfg)){
    try{const db=makeDb(cfg,fetchImpl);
     await db.select("businesses","select=id&limit=1");persistence=true;}catch{persistence=false;}}
   return J({ready:persistence,mode:persistence?"production-persistence":"pilot",
    persistence:persistence?"supabase":"flag_off_or_unreachable",
    bedrock:cfg.bedrockEnabled?"enabled_unverified":"flag_off",
    reason:persistence?"Persistence live; Bedrock flag-off until IAM/cost proof."
                     :"Supabase persistence not wired or unreachable; API fail-closed."},
    persistence?200:503);}
  if(u.pathname==="/api/meta"&&req.method==="GET")
   return J({pilot:!persistenceReady(cfg),pilotBusinessId:env.PILOT_BUSINESS_ID||null,
    channels:CHANNELS,templates:TEMPLATES,
    integrations:[{id:"supabase",status:persistenceReady(cfg)?"live":"flag_off"},
                  {id:"aws_bedrock",status:"flag_off"}],
    auth:{google:"enabled",microsoft:"pending_setup"},
    followupPresets:FOLLOWUP_PRESETS.map(p=>p.id)});
  if(u.pathname==="/api/templates"&&req.method==="GET")return J(TEMPLATES);
  if(!u.pathname.startsWith("/api/")){
   const mini=TEMPLATES.find(t=>t.subdomain===u.hostname);
   if(mini&&(u.pathname==="/"||u.pathname==="")&&env.ASSETS)
    return env.ASSETS.fetch(new Request(new URL("/"+mini.id+"/",u),req));
   const KNOWN=new Set(["/","/features","/templates","/pricing","/docs","/help","/privacy","/terms",
    "/contact","/login","/signup","/dashboard","/form","/styles.css","/app.js","/form.js","/widget.js",
    "/favicon.ico","/robots.txt","/sitemap.xml"]);
   const clean=u.pathname.replace(/\.html$/,"").replace(/\/$/,"")||"/";
   const miniPath=TEMPLATES.some(t=>u.pathname===`/${t.id}`||u.pathname===`/${t.id}/`||u.pathname===`/${t.id}/index.html`);
   if(!KNOWN.has(clean)&&!KNOWN.has(u.pathname)&&!miniPath){
    if(env.ASSETS){const r=await env.ASSETS.fetch(new Request(new URL("/404.html",u),req));
     const body=await r.text();
     return new Response(body,{status:404,headers:{...HEADERS,"content-type":"text/html; charset=utf-8"}});}
    return err(404,"not_found");}
   if(env.ASSETS)return env.ASSETS.fetch(req);
   return err(404,"not_found");}
  // API below requires live persistence; never fall back to memory in production.
  if(!persistenceReady(cfg))return err(503,"persistence_not_configured");
  const ip=req.headers.get("cf-connecting-ip")||"unknown";
  if(!rateOk(`${ip}:${u.pathname}`))return err(429,"rate_limit_exceeded");
  const db=makeDb(cfg,fetchImpl);
  const readJson=async()=>{
   if(!/application\/json/.test(req.headers.get("content-type")||"")){const e=new Error("application/json required");e.status=415;throw e;}
   const raw=await req.text();
   if(raw.length>65536){const e=new Error("body too large");e.status=413;throw e;}
   if(!raw)return{};
   const p=JSON.parse(raw);
   if(!p||typeof p!=="object"||Array.isArray(p)){const e=new Error("invalid JSON body");e.status=400;throw e;}
   return p;};
  const str=(v,max,label)=>{if(typeof v!=="string"||!v.trim()||v.length>max){
    const e=new Error(`${label} required (max ${max} chars)`);e.status=400;throw e;}return v.trim();};

  if(u.pathname==="/api/messages"&&req.method==="POST"){
   const b=await readJson();
   const business=await db.business(b.businessId);
   if(!business)return err(404,"unknown_business");
   const bizOrigins=Array.isArray(business.allowed_origins)?business.allowed_origins:[];
   if(origin&&!corsOrigin&&!bizOrigins.includes(origin))return err(403,"origin_not_allowed");
   const channel=CHANNELS.includes(b.channel)?b.channel:"web_widget";
   const customer=str(String(b.customer||"Guest"),120,"customer");
   const text=redact(str(b.text,4000,"message"));
   let conv=null;
   if(b.conversationId){
    if(!UUID.test(String(b.conversationId)))return err(400,"bad_conversation_id");
    const rows=await db.select("conversations",
     `select=*&${db.eq("id",b.conversationId)}&${db.eq("business_id",business.id)}&limit=1`);
    conv=rows?.[0]||null;
    if(!conv)return err(404,"conversation_not_found_for_tenant");}
   const lang=detectLanguage(text),copy=COPY[lang]||COPY.en;
   const human=/human|agent|person|call me|manush|মানুষ|refund|money back|chargeback|taka ferot|ফেরত/i.test(text);
   if(!conv){
    const rows=await db.insert("conversations",{business_id:business.id,channel,customer,
     status:human?"human_handoff":"open",priority:human?"high":"normal",language:lang});
    conv=rows[0];}
   else if(human&&conv.status==="open"){
    const rows=await db.update("conversations",
     `${db.eq("id",conv.id)}&${db.eq("business_id",business.id)}`,
     {status:"human_handoff",priority:"high",updated_at:new Date().toISOString()});
    conv=rows?.[0]||conv;}
   await db.insert("messages",{business_id:business.id,conversation_id:conv.id,sender:"customer",text});
   const actions=[];let reply=null;
   if(conv.status==="human_handoff"){actions.push("handoff");
    reply=copy.handoff;}
   else{
    const knowledge=await db.select("knowledge",
     `select=*&${db.eq("business_id",business.id)}&status=eq.approved&limit=200`);
    const hits=searchApproved(knowledge||[],text);
    if(hits.length){actions.push("grounded_reply");
     reply=`${hits[0].text.slice(0,600)}\n${copy.source}: ${hits[0].source_url||hits[0].title||copy.approved}`;
     await db.insert("messages",{business_id:business.id,conversation_id:conv.id,sender:"ai_agent",
      text:reply,sources:hits.map(h=>h.source_url||h.title||h.id)});}
    else{actions.push("fallback_unanswered");
     await db.insert("unanswered",{business_id:business.id,conversation_id:conv.id,question:text});
reply=copy.fallback;
     await db.insert("messages",{business_id:business.id,conversation_id:conv.id,sender:"ai_agent",text:reply});}}
   if(conv.status==="human_handoff")
    await db.insert("messages",{business_id:business.id,conversation_id:conv.id,sender:"system",text:reply});
   await db.audit(business.id,"message_received",{conversationId:conv.id,actions});
   const messages=await db.select("messages",
    `select=*&${db.eq("business_id",business.id)}&${db.eq("conversation_id",conv.id)}&order=created_at.asc`);
   return J({conversation:conv,messages:messages||[],actions,stored:true},201);}

  if(u.pathname==="/api/forms/submit"&&req.method==="POST"){
   if(!rateOk(`form:${ip}`,10))return err(429,"rate_limit_exceeded");
   const b=await readJson();
   if(b.company_website)return J({ok:true,stored:false},202); // honeypot: silent drop
   if(b.consent!==true)return err(400,"consent_required");
   const businessId=b.businessId||env.PILOT_BUSINESS_ID;
   const business=await db.business(businessId);
   if(!business)return err(404,"unknown_business");
   const bizOrigins=Array.isArray(business.allowed_origins)?business.allowed_origins:[];
   if(origin&&!corsOrigin&&!bizOrigins.includes(origin))return err(403,"origin_not_allowed");
   const slug=/^[a-z0-9][a-z0-9-]{0,63}$/.test(String(b.slug||"onboarding"))?String(b.slug||"onboarding"):null;
   if(!slug)return err(400,"bad_form_slug");
   const a=(b.answers&&typeof b.answers==="object"&&!Array.isArray(b.answers))?b.answers:{};
   const pick=(v,max,label)=>str(String(v??""),max,label);
   const answers={
    business:pick(a.business,120,"business"),website:pick(a.website,300,"website"),
    category:pick(a.category,80,"category"),
    channels:Array.isArray(a.channels)?a.channels.filter(c=>CHANNELS.includes(c)).slice(0,8):[],
    volume:pick(a.volume,40,"volume"),need:String(a.need||"").trim().slice(0,1000)};
   if(!answers.channels.length)return err(400,"channels required");
   let website;try{website=new URL(answers.website);}catch{return err(400,"website must be a valid URL");}
   if(!["http:","https:"].includes(website.protocol))return err(400,"website must be http/https");
   answers.website=website.href;
   const contactName=pick(b.contactName||a.contactName,120,"contact name");
   const contactEmail=pick(b.contactEmail||a.contactEmail,200,"contact email").toLowerCase();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))return err(400,"valid contact email required");
   const contactPhone=String(b.contactPhone||a.contactPhone||"").trim().slice(0,32)||null;
   if(contactPhone&&!/^[+0-9][0-9\s-]{6,31}$/.test(contactPhone))return err(400,"valid contact phone required");
   let forms=await db.select("forms",`select=*&${db.eq("business_id",business.id)}&${db.eq("slug",slug)}&limit=1`);
   let form=forms?.[0];
   if(!form){const rows=await db.insert("forms",{business_id:business.id,slug,
     title:"Assistant.bd onboarding form",status:"active",
     questions:["business","website","category","channels","volume","need","contact","consent"]});
    form=rows[0];}
   if(form.status!=="active")return err(403,"form_paused");
   const rows=await db.insert("form_responses",{business_id:business.id,form_id:form.id,
    answers,contact_name:contactName,contact_email:contactEmail,contact_phone:contactPhone,
    consent:true,language:["en","bn","banglish"].includes(b.language)?b.language:"en",status:"new"});
   await db.audit(business.id,"form_response_received",{formSlug:slug,responseId:rows[0].id});
   return J({ok:true,stored:true,responseId:rows[0].id},201);}

  // Management API: fail-closed API key, tenant-scoped by businessId.
  if(!cfg.apiKey||cfg.apiKey.length<32)return err(503,"management_api_not_configured");
  if(!(await keyMatches(req.headers.get("x-api-key")||"",cfg.apiKey)))return err(401,"unauthorized");
  const q=u.searchParams;
  const needBusiness=async(id)=>{
   const business=await db.business(id);
   if(!business){const e=new Error("unknown_business");e.status=404;throw e;}
   return business;};

  if(u.pathname==="/api/businesses"&&req.method==="POST"){
   const b=await readJson();
   const name=str(b.name,120,"business name");
   const product=str(String(b.product||"support"),80,"product");
   let website=null;
   if(b.website){const w=new URL(String(b.website));
    if(!["http:","https:"].includes(w.protocol))return err(400,"website must be http/https");
    website=w.href;}
   const ownerId=UUID.test(String(b.ownerId||""))?b.ownerId:crypto.randomUUID();
   const allowedOrigins=Array.isArray(b.allowedOrigins)
    ?b.allowedOrigins.filter(o=>typeof o==="string"&&/^https?:\/\/[^/]+$/.test(o)).slice(0,20):[];
   const rows=await db.insert("businesses",
    {owner_id:ownerId,name,product,website,allowed_origins:allowedOrigins});
   const business=rows[0];
   await db.insert("business_members",{business_id:business.id,user_id:ownerId,role:"owner"});
   await db.audit(business.id,"business_created",{name});
   return J(business,201);}
  if(u.pathname==="/api/documents"&&req.method==="POST"){
   const b=await readJson();const business=await needBusiness(b.businessId);
   const text=str(b.text||b.content,20000,"document text");
   const rows=await db.insert("knowledge",{business_id:business.id,
    category:str(String(b.category||"general"),60,"category"),
    title:String(b.title||b.name||"").slice(0,200),text,
    source_url:b.sourceUrl?String(b.sourceUrl).slice(0,500):null,
    status:"pending_review",confidence:0.6});
   await db.audit(business.id,"knowledge_added",{count:1});
   return J(rows,201);}
  if(u.pathname==="/api/knowledge"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const status=q.get("status");
   const rows=await db.select("knowledge",
    `select=*&${db.eq("business_id",business.id)}${status?`&status=eq.${encodeURIComponent(status)}`:""}&order=created_at.desc&limit=200`);
   return J(rows||[]);}
  if(u.pathname==="/api/knowledge/review"&&req.method==="POST"){
   const b=await readJson();const business=await needBusiness(b.businessId);
   if(!["approved","rejected","pending_review"].includes(b.status))return err(400,"bad_status");
   if(!UUID.test(String(b.knowledgeId||"")))return err(400,"bad_knowledge_id");
   const rows=await db.update("knowledge",
    `${db.eq("id",b.knowledgeId)}&${db.eq("business_id",business.id)}`,
    {status:b.status,updated_at:new Date().toISOString()});
   if(!rows?.length)return err(404,"knowledge_not_found_for_tenant");
   await db.audit(business.id,"knowledge_reviewed",{knowledgeId:b.knowledgeId,status:b.status});
   return J(rows[0]);}
  if(u.pathname==="/api/forms"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const rows=await db.select("forms",
    `select=*&${db.eq("business_id",business.id)}&order=created_at.desc&limit=100`);
   return J(rows||[]);}
  if(u.pathname==="/api/forms/responses"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const rows=await db.select("form_responses",
    `select=*&${db.eq("business_id",business.id)}&order=created_at.desc&limit=200`);
   return J(rows||[]);}
  if(u.pathname==="/api/inbox"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const rows=await db.select("conversations",
    `select=*&${db.eq("business_id",business.id)}&order=created_at.desc&limit=200`);
   return J(rows||[]);}
  if(u.pathname==="/api/analytics"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const count=async(table,extra="")=>{
    const rows=await db.select(table,`select=id&${db.eq("business_id",business.id)}${extra}&limit=1000`);
    return (rows||[]).length;};
   return J({businessId:business.id,
    conversations:await count("conversations"),
    humanHandoffs:await count("conversations","&status=eq.human_handoff"),
    unanswered:await count("unanswered"),
    knowledgeApproved:await count("knowledge","&status=eq.approved"),
    knowledgePending:await count("knowledge","&status=eq.pending_review"),
    followupsScheduled:await count("followups","&status=eq.scheduled"),
    formResponses:await count("form_responses")});}
  if(u.pathname==="/api/unanswered"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const rows=await db.select("unanswered",
    `select=*&${db.eq("business_id",business.id)}&order=created_at.desc&limit=200`);
   return J(rows||[]);}
  if(u.pathname==="/api/followups"&&req.method==="POST"){
   const b=await readJson();
   const preset=FOLLOWUP_PRESETS.find(p=>p.id===b.preset);
   if(!preset)return err(400,"unknown_followup_preset");
   if(!UUID.test(String(b.conversationId||"")))return err(400,"bad_conversation_id");
   const convs=await db.select("conversations",`select=*&${db.eq("id",b.conversationId)}&limit=1`);
   const conv=convs?.[0];if(!conv)return err(404,"unknown_conversation");
   if(b.businessId&&b.businessId!==conv.business_id)return err(404,"conversation_not_found_for_tenant");
   const rows=await db.insert("followups",{business_id:conv.business_id,conversation_id:conv.id,
    preset:preset.id,message:preset.message,
    due_at:new Date(Date.now()+preset.delayMinutes*60000).toISOString(),status:"scheduled"});
   return J(rows[0],201);}
  if(u.pathname==="/api/followups/due"&&req.method==="GET"){
   const business=await needBusiness(q.get("businessId"));
   const rows=await db.select("followups",
    `select=*&${db.eq("business_id",business.id)}&status=eq.scheduled&due_at=lte.${encodeURIComponent(new Date().toISOString())}&order=due_at.asc&limit=200`);
   return J((rows||[]).map(f=>({...f,dueAt:f.due_at})));}
  return err(404,"not_found");
 }catch(e){
  return err(e.status||400,e.status?e.message:"bad_request");}}

export default{fetch:(req,env)=>handleRequest(req,env)};
