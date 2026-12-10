import http from "node:http";import fs from "node:fs";import path from "node:path";import crypto from "node:crypto";
import {fileURLToPath} from "node:url";
import {createStore,createBusiness,receiveMessage,inbox,scheduleFollowup,dueFollowups,ingestPages,ingestDocument,reviewKnowledge,listKnowledge,analytics,unansweredQueue,FOLLOWUP_PRESETS,INTEGRATIONS,CHANNELS} from "./core.js";
import {crawlWebsite} from "./knowledge.js";
import {loadConfig,assertConfig} from "./config.js";
import {MINI_TEMPLATES} from "./templates.js";
import {awsStatus} from "./aws.js";
import {persistenceStatus} from "./persistence.js";
const root=path.dirname(fileURLToPath(import.meta.url));const pub=path.resolve(root,"..","public");
export const store=createStore();
export const pilot=createBusiness(store,{name:"DropShop",product:"ecommerce support+sales",website:"https://dropshop.bd"});
const SECURITY_HEADERS={"x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"no-referrer",
 "permissions-policy":"camera=(), microphone=(), geolocation=()",
 "content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
 "strict-transport-security":"max-age=31536000; includeSubDomains","cache-control":"no-store"};
function timingSafeEqual(a,b){const x=Buffer.from(String(a||"")),y=Buffer.from(String(b||""));
 return x.length===y.length&&x.length>0&&crypto.timingSafeEqual(x,y);}
export function isAuthorized(req,config){
 if(!config.apiKey)return !config.production;
 return timingSafeEqual(req.headers["x-api-key"],config.apiKey);}
export function originAllowed(req,config){
 const origin=req.headers.origin;if(!origin)return true;
 if(config.allowedOrigins.includes(origin))return true;
 if(!config.production&&/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))return true;
 return false;}
function makeRateLimiter(limit){const hits=new Map();
 return(key,now=Date.now())=>{const arr=(hits.get(key)||[]).filter(t=>t>now-60000);
  if(arr.length>=limit)return false;arr.push(now);hits.set(key,arr);return true;};}
async function readBody(req,limit){const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;
  if(size>limit){const e=new Error("body too large");e.status=413;throw e;}chunks.push(chunk);}
 const raw=Buffer.concat(chunks).toString("utf8");if(!raw)return{};
 try{const p=JSON.parse(raw);if(!p||typeof p!=="object"||Array.isArray(p))throw new Error("bad");return p;}
 catch{const e=new Error("invalid JSON body");e.status=400;throw e;}}
export function createServer(config=loadConfig(),activeStore=store,activePilot=pilot){
 const rateLimit=makeRateLimiter(config.rateLimitPerMinute);
 const server=http.createServer(async(req,res)=>{
  const send=(code,obj,extra={})=>{const headers={...SECURITY_HEADERS,...extra,vary:"Origin"};
   if(req.headers.origin&&originAllowed(req,config))headers["access-control-allow-origin"]=req.headers.origin;
   if(obj===null){res.writeHead(code,headers);return res.end();}
   res.writeHead(code,{"content-type":"application/json",...headers});res.end(JSON.stringify(obj));};
  try{const url=new URL(req.url,"http://localhost");const q=url.searchParams;
   if(!originAllowed(req,config))return send(403,{error:"origin not allowed"});
   if(req.method==="OPTIONS")return send(204,null,{"access-control-allow-headers":"content-type,x-api-key","access-control-allow-methods":"GET,POST,OPTIONS","access-control-max-age":"600"});
   if(url.pathname.startsWith("/api/")&&!rateLimit(`${req.socket.remoteAddress||"unknown"}:${url.pathname}`))return send(429,{error:"rate limit exceeded"});
   if(url.pathname==="/health"&&req.method==="GET")return send(200,{ok:true,service:"assistant.bd"});
   if(url.pathname==="/ready"&&req.method==="GET"){const ready=config.errors.length===0;
    return send(ready?200:503,{ready,production:config.production,errors:config.errors,
     persistence:persistenceStatus(config),aws:awsStatus(config)});}
   if(url.pathname==="/api/meta"&&req.method==="GET")return send(200,{channels:CHANNELS,integrations:INTEGRATIONS,followupPresets:FOLLOWUP_PRESETS,miniTemplates:MINI_TEMPLATES,pilotBusinessId:activePilot.id});
   if(url.pathname==="/api/templates"&&req.method==="GET")return send(200,MINI_TEMPLATES);
   if(url.pathname==="/api/messages"&&req.method==="POST"){
    if(!/application\/json/.test(req.headers["content-type"]||""))return send(415,{error:"application/json required"});
    return send(201,receiveMessage(activeStore,await readBody(req,config.bodyLimitBytes)));}
   if(url.pathname.startsWith("/api/")){
    if(!isAuthorized(req,config))return send(401,{error:"unauthorized"});
    if(req.method==="POST"&&!/application\/json/.test(req.headers["content-type"]||""))return send(415,{error:"application/json required"});
    if(url.pathname==="/api/businesses"&&req.method==="POST")return send(201,createBusiness(activeStore,await readBody(req,config.bodyLimitBytes)));
    if(url.pathname==="/api/crawl"&&req.method==="POST"){const b=await readBody(req,config.bodyLimitBytes);
     const pages=await crawlWebsite(b.url,{maxPages:Math.min(config.crawlMaxPages,b.maxPages||config.crawlMaxPages),timeoutMs:config.crawlTimeoutMs});
     return send(201,{pages:pages.length,knowledge:ingestPages(activeStore,b.businessId,pages)});}
    if(url.pathname==="/api/documents"&&req.method==="POST"){const b=await readBody(req,config.bodyLimitBytes);return send(201,ingestDocument(activeStore,b.businessId,b));}
    if(url.pathname==="/api/knowledge"&&req.method==="GET")return send(200,listKnowledge(activeStore,q.get("businessId"),q.get("status")));
    if(url.pathname==="/api/knowledge/review"&&req.method==="POST"){const b=await readBody(req,config.bodyLimitBytes);return send(200,reviewKnowledge(activeStore,b.businessId,b.knowledgeId,b.status));}
    if(url.pathname==="/api/inbox"&&req.method==="GET")return send(200,inbox(activeStore,q.get("businessId")));
    if(url.pathname==="/api/analytics"&&req.method==="GET")return send(200,analytics(activeStore,q.get("businessId")));
    if(url.pathname==="/api/unanswered"&&req.method==="GET")return send(200,unansweredQueue(activeStore,q.get("businessId")));
    if(url.pathname==="/api/followups"&&req.method==="POST"){const b=await readBody(req,config.bodyLimitBytes);return send(201,scheduleFollowup(activeStore,b.conversationId,b.preset));}
    if(url.pathname==="/api/followups/due"&&req.method==="GET")return send(200,dueFollowups(activeStore,new Date(),q.get("businessId")));
    return send(404,{error:"not found"});}
   if(req.method!=="GET")return send(405,{error:"method not allowed"});
   let file=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
   if(!path.extname(file))file+=".html";
   const fp=path.resolve(pub,file);
   if((fp===pub||fp.startsWith(pub+path.sep))&&fs.existsSync(fp)&&fs.statSync(fp).isFile()){
    res.writeHead(200,{...SECURITY_HEADERS,"content-type":file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html"});
    return res.end(fs.readFileSync(fp));}
   return send(404,{error:"not found"});
  }catch(e){return send(e.status||400,{error:e.message});}});
 server.headersTimeout=10000;server.requestTimeout=30000;server.keepAliveTimeout=5000;
 return server;}
export const server=createServer();
if(import.meta.url===`file://${process.argv[1]}`){
 const config=assertConfig(loadConfig());
 createServer(config).listen(config.port,()=>console.log("assistant.bd on",config.port));}
