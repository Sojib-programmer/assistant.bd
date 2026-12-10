// assistant.bd core MVP. In-memory store; Supabase schema in supabase/schema.sql.
import {extractKnowledge,importDocument,searchKnowledge,detectLanguage} from "./knowledge.js";
export const CHANNELS=["web_widget","email","whatsapp","facebook","instagram","telegram","voice","api"];
export const INTEGRATIONS=[
 {id:"aws_bedrock",label:"AWS Bedrock AI",status:"scaffolded"},{id:"aws_s3_sqs",label:"AWS S3/SQS ingestion",status:"scaffolded"},
 {id:"aws_ses",label:"AWS SES email",status:"scaffolded"},{id:"whatsapp",label:"WhatsApp",status:"scaffolded"},
 {id:"facebook_instagram",label:"Facebook / Instagram",status:"scaffolded"},{id:"telegram",label:"Telegram",status:"scaffolded"}];
export const FOLLOWUP_PRESETS=[
 {id:"no_reply_1h",label:"No reply in 1 hour",delayMinutes:60,message:"Hi, just checking if you still need help with this."},
 {id:"no_reply_24h",label:"No reply in 24 hours",delayMinutes:1440,message:"Hi, following up on your request. Reply here and we will continue."},
 {id:"quote_3d",label:"Quote follow-up in 3 days",delayMinutes:4320,message:"Hi, did you get a chance to review the quote?"},
 {id:"resolved_7d",label:"Satisfaction check in 7 days",delayMinutes:10080,message:"Hi, is everything working well now?"}];
export const DEFAULT_RULES=[
 {id:"human_request",when:{contains:["human","agent","person","call me","manush"]},then:{action:"handoff",reason:"customer_requested_human"}},
 {id:"refund",when:{contains:["refund","money back","chargeback","taka ferot"]},then:{action:"handoff",reason:"sensitive_money",tag:"billing"}},
 {id:"angry",when:{contains:["angry","terrible","scam","fraud","worst"]},then:{action:"handoff",reason:"negative_sentiment",priority:"high"}},
 {id:"followup",when:{contains:["follow up","follow-up","remind me"]},then:{action:"schedule_followup",preset:"no_reply_24h"}}];
let seq=1;const id=p=>`${p}_${seq++}`;
export function createStore(){return{businesses:new Map(),conversations:new Map(),messages:[],tasks:[],followups:[],knowledge:[],audit:[],unanswered:[]};}
function audit(store,businessId,event,detail={}){const safe=JSON.parse(JSON.stringify(detail,(k,v)=>typeof v==="string"?redact(v):v));
 store.audit.push({id:id("audit"),businessId,event,detail:safe,at:new Date().toISOString()});}
const str=(v,max,label)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new Error(`${label} required (max ${max} chars)`);return v.trim();};
export function createBusiness(store,{name,product="support",website="",rules=DEFAULT_RULES}={}){
 name=str(name,120,"business name");product=str(product,80,"product");
 if(website){const u=new URL(website);if(!["http:","https:"].includes(u.protocol))throw new Error("website must be http/https");}
 if(!Array.isArray(rules)||rules.length>50)throw new Error("rules must be an array (max 50)");
 const b={id:id("biz"),name,product,website,rules,createdAt:new Date().toISOString()};
 store.businesses.set(b.id,b);audit(store,b.id,"business_created",{name});return b;}
export function addKnowledge(store,businessId,items){const b=store.businesses.get(businessId);if(!b)throw new Error("unknown business");
 const scoped=items.map(k=>({...k,businessId}));store.knowledge.push(...scoped);audit(store,businessId,"knowledge_added",{count:scoped.length});return scoped;}
export function ingestPages(store,businessId,pages){return addKnowledge(store,businessId,pages.flatMap(p=>extractKnowledge({businessId,sourceUrl:p.url,title:p.title,text:p.text})));}
export function ingestDocument(store,businessId,doc){return addKnowledge(store,businessId,importDocument({businessId,...doc}));}
export function reviewKnowledge(store,businessId,knowledgeId,status){
 const k=store.knowledge.find(x=>x.id===knowledgeId&&x.businessId===businessId);if(!k)throw new Error("knowledge not found for tenant");
 if(!["approved","rejected","pending_review"].includes(status))throw new Error("bad status");
 k.status=status;audit(store,businessId,"knowledge_reviewed",{knowledgeId,status});return k;}
export function listKnowledge(store,businessId,status){return store.knowledge.filter(k=>k.businessId===businessId&&(!status||k.status===status));}
export function redact(text=""){return String(text)
 .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,"[redacted-email]")
 .replace(/\b(?:\+?880|0)1[3-9]\d{8}\b/g,"[redacted-phone]")
 .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,"[redacted-card]")
 .replace(/\b\d{10,17}\b/g,"[redacted-number]");}
export function matchRules(business,text){const t=text.toLowerCase();return business.rules.filter(r=>(r.when.contains||[]).some(k=>t.includes(k)));}
export function groundedReply(store,business,text){
 const hits=searchKnowledge(listKnowledge(store,business.id),text);
 if(!hits.length)return null;
 return{text:`${hits[0].text.slice(0,600)}\nSource: ${hits[0].sourceUrl||hits[0].title}`,sources:hits.map(h=>h.sourceUrl||h.title),knowledgeIds:hits.map(h=>h.id)};}
export function receiveMessage(store,{businessId,channel="web_widget",customer="Guest",text,conversationId}={}){
 const business=store.businesses.get(businessId);if(!business)throw new Error("unknown business");
 if(!CHANNELS.includes(channel))throw new Error("unknown channel");
 text=str(text,4000,"message");customer=str(String(customer||"Guest"),120,"customer");
 let conv=conversationId?store.conversations.get(conversationId):null;
 if(conv&&conv.businessId!==businessId)throw new Error("tenant isolation: conversation belongs to another business");
 if(!conv){conv={id:id("conv"),businessId,channel,customer,status:"open",priority:"normal",tags:[],language:detectLanguage(text),createdAt:new Date().toISOString()};store.conversations.set(conv.id,conv);}
 const clean=redact(text);store.messages.push({id:id("msg"),conversationId:conv.id,businessId,from:"customer",text:clean,at:new Date().toISOString()});
 const actions=[];
 for(const r of matchRules(business,clean)){actions.push(r.then.action);if(r.then.tag)conv.tags.push(r.then.tag);if(r.then.priority)conv.priority=r.then.priority;
  if(r.then.action==="handoff"){conv.status="human_handoff";store.tasks.push({id:id("task"),businessId,conversationId:conv.id,type:"human_handoff",reason:r.then.reason,status:"open"});}
  if(r.then.action==="schedule_followup")scheduleFollowup(store,conv.id,r.then.preset);}
 if(conv.status==="open"){
  const g=groundedReply(store,business,clean);
  if(g){store.messages.push({id:id("msg"),conversationId:conv.id,businessId,from:"ai_agent",text:g.text,sources:g.sources,at:new Date().toISOString()});actions.push("grounded_reply");}
  else{store.unanswered.push({id:id("unans"),businessId,conversationId:conv.id,question:clean,reason:"no_approved_knowledge",at:new Date().toISOString()});
   store.messages.push({id:id("msg"),conversationId:conv.id,businessId,from:"ai_agent",text:"I don't have approved information for that yet. I have saved your question for the team — please share contact details or ask for a human.",at:new Date().toISOString()});actions.push("fallback_unanswered");}
 }
 audit(store,businessId,"message_received",{conversationId:conv.id,actions});
 return{conversation:conv,messages:store.messages.filter(m=>m.conversationId===conv.id),actions};}
export function scheduleFollowup(store,conversationId,presetId,now=new Date()){
 const preset=FOLLOWUP_PRESETS.find(p=>p.id===presetId);if(!preset)throw new Error("unknown follow-up preset");
 const conv=store.conversations.get(conversationId);if(!conv)throw new Error("unknown conversation");
 const f={id:id("follow"),businessId:conv.businessId,conversationId,preset:presetId,message:preset.message,dueAt:new Date(now.getTime()+preset.delayMinutes*60000).toISOString(),status:"scheduled"};
 store.followups.push(f);return f;}
export function dueFollowups(store,now=new Date(),businessId){return store.followups.filter(f=>f.status==="scheduled"&&new Date(f.dueAt)<=now&&(!businessId||f.businessId===businessId));}
export function inbox(store,businessId){return[...store.conversations.values()].filter(c=>!businessId||c.businessId===businessId);}
export function analytics(store,businessId){
 const convs=inbox(store,businessId);
 return{businessId,conversations:convs.length,humanHandoffs:convs.filter(c=>c.status==="human_handoff").length,
  unanswered:store.unanswered.filter(u=>u.businessId===businessId).length,
  knowledgeApproved:listKnowledge(store,businessId,"approved").length,
  knowledgePending:listKnowledge(store,businessId,"pending_review").length,
  followupsScheduled:store.followups.filter(f=>f.businessId===businessId&&f.status==="scheduled").length};}
export function unansweredQueue(store,businessId){return store.unanswered.filter(u=>u.businessId===businessId);}
