// Website-to-knowledge ingestion. No external deps; fetch injectable for tests.
export function stripHtml(html=""){return String(html).replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();}
export function parseSitemap(xml=""){return [...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1].trim());}
export function chunkText(text,size=900){const out=[];let s=String(text).trim();while(s.length>size){let cut=s.lastIndexOf(". ",size);if(cut<200)cut=size;out.push(s.slice(0,cut+1).trim());s=s.slice(cut+1).trim();}if(s)out.push(s);return out;}
const CATS=[["pricing",/price|pricing|cost|৳|tk|taka/i],["delivery",/deliver|shipping|courier|cod|cash on/i],["returns",/return|refund|exchange/i],["warranty",/warranty|guarantee/i],["hours",/open|hours|support time/i],["contact",/contact|phone|email|whatsapp/i],["products",/product|service|shop|store|sell/i]];
export function extractKnowledge({businessId,sourceUrl="",title="",text=""}){
  return chunkText(text).map((chunk,i)=>{
    const cat=CATS.find(([,re])=>re.test(chunk))?.[0]||"general";
    return {id:`kn_${businessId}_${Math.abs(hash(sourceUrl+chunk))}_${i}`,businessId,category:cat,title:title||cat,text:chunk,sourceUrl,status:"pending_review",confidence:sourceUrl?0.8:0.6,createdAt:new Date().toISOString()};
  });
}
function hash(s){let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))|0;return h;}
export function assertPublicHttpUrl(value){
  const u=new URL(value);
  if(!["http:","https:"].includes(u.protocol))throw new Error("only http/https URLs allowed");
  const h=u.hostname.toLowerCase();
  if(h==="localhost"||h.endsWith(".local")||h.endsWith(".internal"))throw new Error("private host blocked");
  const ip=h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if(ip){const[a,b]=ip.slice(1).map(Number);
    if(a===10||a===127||a===0||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===169&&b===254))throw new Error("private IP blocked");}
  if(h.includes(":")||h.startsWith("["))throw new Error("IP literal hosts blocked");
  return u;
}
async function fetchCapped(fetchImpl,url,{timeoutMs=8000,maxBytes=512000}={}){
  const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
  try{const r=await fetchImpl(url,{signal:ctrl.signal,redirect:"manual",headers:{"user-agent":"assistant.bd-crawler/0.1"}});
    if(!r.ok)return null;
    const text=await r.text();if(text.length>maxBytes)throw new Error("response too large");return text;
  }finally{clearTimeout(timer);}
}
export async function crawlWebsite(url,{fetchImpl=fetch,maxPages=20,timeoutMs=8000}={}){
  const base=assertPublicHttpUrl(url);maxPages=Math.min(50,Math.max(1,maxPages));
  const seen=new Set();const pages=[];let queue=[base.href];
  try{const sm=await fetchCapped(fetchImpl,new URL("/sitemap.xml",base).href,{timeoutMs});
    if(sm)queue=[...parseSitemap(sm).filter(u=>{try{return assertPublicHttpUrl(u).origin===base.origin}catch{return false}}),...queue];}catch{}
  for(const u of queue){if(pages.length>=maxPages||seen.has(u))continue;seen.add(u);
    try{assertPublicHttpUrl(u);const html=await fetchCapped(fetchImpl,u,{timeoutMs});if(!html)continue;
      const title=(html.match(/<title[^>]*>([^<]+)<\/title>/i)||[])[1]||"";
      pages.push({url:u,title:title.trim().slice(0,200),text:stripHtml(html).slice(0,20000)});
    }catch{}}
  return pages;
}
export function importDocument({businessId,name="",content=""}){
  if(typeof content!=="string"||content.length>200000)throw new Error("document content required (max 200000 chars)");
  if(String(name).length>200)throw new Error("document name too long");
  const ext=name.split(".").pop()?.toLowerCase();
  if(!["txt","md","csv"].includes(ext)) throw new Error("MVP import supports txt/md/csv; pdf/docx via AWS Textract scaffolded");
  const text=ext==="csv"?content.replace(/,/g," "):content;
  return extractKnowledge({businessId,sourceUrl:`upload://${name}`,title:name,text});
}
export function detectLanguage(text=""){
  if(/[\u0980-\u09FF]/.test(text))return "bn";
  if(/\b(ami|apni|koto|dam|kobe|ache|chai|lagbe|hobe|keno|kivabe)\b/i.test(text))return "banglish";
  return "en";
}
const STOP=new Set("the a an is are what how can i you your please tell me about for and or to of in on".split(" "));
export function searchKnowledge(items,query,limit=3){
  const terms=query.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter(t=>t&&!STOP.has(t));
  return items.filter(k=>k.status==="approved").map(k=>({k,score:terms.reduce((n,t)=>n+(k.text.toLowerCase().includes(t)?1:0)+(k.category.includes(t)?2:0),0)}))
    .filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,limit).map(x=>x.k);
}
