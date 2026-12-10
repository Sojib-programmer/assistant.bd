import test from "node:test";import assert from "node:assert/strict";
import {createStore,createBusiness,receiveMessage,ingestPages,ingestDocument,reviewKnowledge,listKnowledge,analytics} from "../src/core.js";
import {parseSitemap,stripHtml,detectLanguage,crawlWebsite} from "../src/knowledge.js";
test("crawl sitemap + grounded approved reply with source",async()=>{
 const fetchImpl=async u=>({ok:true,text:async()=>u.includes("sitemap")?"<loc>https://shop.example/delivery</loc>":"<title>Delivery</title><p>Cash on delivery available across Bangladesh. Delivery charge depends on area.</p>"});
 const pages=await crawlWebsite("https://shop.example",{fetchImpl});assert.ok(pages.length>=1);
 const s=createStore();const b=createBusiness(s,{name:"DropShop"});
 const kn=ingestPages(s,b.id,pages);assert.ok(kn.length>=1);assert.equal(listKnowledge(s,b.id,"pending_review").length,kn.length);
 // unapproved knowledge must not answer
 let r=receiveMessage(s,{businessId:b.id,text:"cash on delivery ache?"});assert.ok(r.actions.includes("fallback_unanswered"));
 reviewKnowledge(s,b.id,kn[0].id,"approved");
 r=receiveMessage(s,{businessId:b.id,text:"cash on delivery ache?"});assert.ok(r.actions.includes("grounded_reply"));assert.match(r.messages.at(-1).text,/Source:/);
 assert.equal(analytics(s,b.id).unanswered,1);});
test("tenant isolation",()=>{const s=createStore();const a=createBusiness(s,{name:"A"});const b=createBusiness(s,{name:"B"});
 const kn=ingestDocument(s,a.id,{name:"faq.txt",content:"Return policy is reviewed by team."});
 assert.throws(()=>reviewKnowledge(s,b.id,kn[0].id,"approved"),/tenant/);
 const r=receiveMessage(s,{businessId:a.id,text:"hello"});
 assert.throws(()=>receiveMessage(s,{businessId:b.id,conversationId:r.conversation.id,text:"hi"}),/tenant isolation/);});
test("doc import + language + html",()=>{assert.equal(detectLanguage("dam koto?"),"banglish");assert.equal(detectLanguage("দাম কত?"),"bn");
 assert.equal(stripHtml("<p>Hello <b>world</b></p>"),"Hello world");assert.deepEqual(parseSitemap("<loc>https://x/</loc>"),["https://x/"]);});
