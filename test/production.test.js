import test from "node:test";import assert from "node:assert/strict";
import {loadConfig,assertConfig} from "../src/config.js";
import {createServer} from "../src/server.js";
import {createStore,createBusiness,redact} from "../src/core.js";
import {assertPublicHttpUrl,crawlWebsite} from "../src/knowledge.js";
import {MINI_TEMPLATES,templateBySubdomain} from "../src/templates.js";
import {bedrockReply,sesSend,assertWithinCostGuardrail,awsStatus} from "../src/aws.js";

const KEY="k".repeat(40);
async function withServer(config,fn){
 const s=createStore();const pilot=createBusiness(s,{name:"DropShop"});
 const server=createServer(config,s,pilot);
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{await fn(base,pilot);}finally{await new Promise(r=>server.close(r));}
}
const prodConfig=()=>loadConfig({NODE_ENV:"production",ASSISTANT_API_KEY:KEY,
 ALLOWED_ORIGINS:"https://dropshop.bd",SUPABASE_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",
 SUPABASE_SERVICE_ROLE_KEY:"x",RATE_LIMIT_PER_MINUTE:"3",BODY_LIMIT_BYTES:"1024"});

test("production config fails closed",()=>{
 const bad=loadConfig({NODE_ENV:"production"});
 assert.ok(bad.errors.length>=3);assert.throws(()=>assertConfig(bad),/fail-closed/);
 assert.equal(prodConfig().errors.length,0);
 assert.ok(loadConfig({NODE_ENV:"production",ASSISTANT_API_KEY:KEY,ALLOWED_ORIGINS:"*",
  SUPABASE_URL:"https://x",SUPABASE_SERVICE_ROLE_KEY:"y"}).errors.some(e=>e.includes("*")));
});
test("auth, origin, headers, health/readiness",async()=>{
 await withServer(prodConfig(),async(base)=>{
  let r=await fetch(base+"/health");assert.equal(r.status,200);
  assert.equal(r.headers.get("x-content-type-options"),"nosniff");
  assert.match(r.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  r=await fetch(base+"/ready");assert.equal(r.status,200);
  assert.equal((await r.json()).persistence,"supabase_configured_not_verified");
  r=await fetch(base+"/api/inbox");assert.equal(r.status,401);
  r=await fetch(base+"/api/inbox",{headers:{"x-api-key":"wrong"}});assert.equal(r.status,401);
  r=await fetch(base+"/api/inbox",{headers:{"x-api-key":KEY}});assert.equal(r.status,200);
  r=await fetch(base+"/api/meta",{headers:{origin:"https://evil.example"}});assert.equal(r.status,403);
  r=await fetch(base+"/api/meta",{headers:{origin:"https://dropshop.bd"}});
  assert.equal(r.headers.get("access-control-allow-origin"),"https://dropshop.bd");
 });
});
test("body cap, bad JSON, content-type, traversal, templates",async()=>{
 await withServer(prodConfig(),async(base,pilot)=>{
  let r=await fetch(base+"/api/messages",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({businessId:pilot.id,text:"x".repeat(2000)})});
  assert.equal(r.status,413);
  r=await fetch(base+"/api/messages",{method:"POST",headers:{"content-type":"application/json"},body:"{bad"});
  assert.equal(r.status,400);
  r=await fetch(base+"/api/messages",{method:"POST",headers:{"content-type":"text/plain"},body:"hi"});
  assert.equal(r.status,415);
  r=await fetch(base+"/..%2fpackage.json");assert.equal(r.status,404);
  r=await fetch(base+"/api/templates");const t=await r.json();
  assert.deepEqual(t.map(x=>x.id),["shop","fashion","food","resale","support"]);
 });
});
test("rate limit enforced",async()=>{
 await withServer(prodConfig(),async(base)=>{
  let last;for(let i=0;i<5;i++)last=await fetch(base+"/api/meta");
  assert.equal(last.status,429);
 });
});
test("SSRF guard + crawl timeout shape",async()=>{
 for(const u of ["http://localhost/admin","http://127.0.0.1/","http://10.0.0.1/","http://192.168.1.1/","http://169.254.169.254/latest","file:///etc/passwd"])
  assert.throws(()=>assertPublicHttpUrl(u));
 await assert.rejects(()=>crawlWebsite("http://localhost",{fetchImpl:async()=>({ok:true,text:async()=>""})}));
});
test("PII redaction phone/card/email",()=>{
 const out=redact("call 01712345678 or +8801812345678 mail a@b.com card 1234 5678 9012 3456 nid 1234567890123");
 assert.doesNotMatch(out,/01712345678|a@b\.com|1234 5678|1234567890123/);
});
test("AWS flag-off + cost guardrail",async()=>{
 const c=loadConfig({});
 assert.equal(awsStatus(c).bedrock.enabled,false);
 await assert.rejects(()=>bedrockReply(c),/flag-off/);
 await assert.rejects(()=>sesSend(c),/flag-off/);
 assert.equal(assertWithinCostGuardrail(c,0.01),true);
 assert.throws(()=>assertWithinCostGuardrail(c,1),/guardrail/);
});
test("mini template registry",()=>{
 assert.equal(MINI_TEMPLATES.length,5);
 assert.equal(templateBySubdomain("shop.assistant.bd").id,"shop");
 assert.match(templateBySubdomain("resale.assistant.bd").guardrail,/no escrow/);
});
