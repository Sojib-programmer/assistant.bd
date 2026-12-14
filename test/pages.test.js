import test from "node:test";import assert from "node:assert/strict";
import fs from "node:fs";import path from "node:path";
import {createServer} from "../src/server.js";
import {loadConfig} from "../src/config.js";
import {createStore,createBusiness} from "../src/core.js";

const PAGES={ "/":"AI Customer Support, Trained on Your Business",
 "/features":"Features","/templates":"Mini lightweight templates",
 "/pricing":"request access","/docs":"Widget embed","/help":"Help",
 "/privacy":"Privacy","/terms":"Terms","/contact":"Contact",
 "/form":"Onboarding form","/login":"Log in","/signup":"Request pilot access","/dashboard":"User dashboard" };

test("public pages + dashboard exist, honest pilot, no fake claims",()=>{
 for(const [route,title] of Object.entries(PAGES)){
  const file=route==="/"?"index.html":route.slice(1)+".html";
  const html=fs.readFileSync(path.join("public",file),"utf8");
  assert.match(html,new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")),route);
  assert.doesNotMatch(html,/৳\s?\d|\$\d+\/month|trusted by \d|uptime 99/i,route);
 }
 const dash=fs.readFileSync("public/dashboard.html","utf8");
 for(const s of ["Overview","Inbox","Knowledge review","Templates","Analytics","Follow-ups","Settings / API key","Forms &amp; responses","/form","No fake data","Support command center","Command","Approval queue","Task queue","my.assistant.bd"])
  assert.match(dash,new RegExp(s.replace("/","\\/")));
 assert.doesNotMatch(dash,/Stripe|Shopify|Slack|Gmail|Paddle|Telnyx|Vapi/i);
 const app=fs.readFileSync("public/app.js","utf8");
 assert.doesNotMatch(app,/localStorage|sessionStorage/);
 assert.match(app,/x-api-key/);
});

test("server serves clean-url pages and css",async()=>{
 const s=createStore();const pilot=createBusiness(s,{name:"DropShop"});
 const server=createServer(loadConfig({}),s,pilot);
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  for(const route of Object.keys(PAGES)){
   const r=await fetch(base+route);assert.equal(r.status,200,route);
   assert.match(await r.text(),/Assistant\.bd|assistant\.bd/);}
  const css=await fetch(base+"/styles.css");
  assert.equal(css.status,200);assert.match(css.headers.get("content-type"),/text\/css/);
  const js=await fetch(base+"/app.js");assert.equal(js.status,200);
 }finally{await new Promise(r=>server.close(r));}
});

test("walkthrough fixes: auth buttons, signup submit, stale claims gone, hidden CSS",()=>{
 const login=fs.readFileSync("public/login.html","utf8");
 assert.match(login,/Continue with Google/); assert.match(login,/provider=google/);
 assert.match(login,/Microsoft — coming soon/); assert.match(login,/disabled/);
 const signup=fs.readFileSync("public/signup.html","utf8");
 assert.doesNotMatch(signup,/does not submit or store/); assert.match(signup,/id="consent"/);
 const app=fs.readFileSync("public/app.js","utf8");
 assert.match(app,/\/api\/forms\/submit/); assert.doesNotMatch(app,/nothing was submitted/);
 for(const f of ["docs","privacy","help"]){
  const html=fs.readFileSync(`public/${f}.html`,"utf8");
  assert.doesNotMatch(html,/Supabase persistence and AWS Bedrock are flag-off|does not store your message|no approved knowledge loaded/,f);
  assert.match(html,/persistence is live|approved knowledge|stored/i,f);
 }
 const css=fs.readFileSync("public/styles.css","utf8");
 assert.match(css,/\[hidden\]\{display:none!important\}/);
 assert.match(css,/\.sidebar \.pill\{color:#101828/);
 assert.ok(fs.existsSync("public/404.html"));
});
