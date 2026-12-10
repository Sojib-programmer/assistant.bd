// Embed: <script src="https://assistant.bd/widget.js" data-business="BIZ_ID" data-api="https://assistant.bd"></script>
(function(){const s=document.currentScript;const api=s?.dataset.api||location.origin;const biz=s?.dataset.business;
 if(!biz){ // home-page pilot demo wiring; all elements optional
  const $=q=>document.querySelector(q);let meta={pilotBusinessId:"pilot",channels:["web_widget"],integrations:[]};
  (async()=>{try{meta=await(await fetch('/api/meta')).json();}catch{}
   if($('#channel')&&Array.isArray(meta.channels))$('#channel').innerHTML=meta.channels.map(c=>`<option value="${c}">${c}</option>`).join('');
   if($('#meta'))$('#meta').textContent='Pilot integrations scaffolded: '+(meta.integrations||[]).map(i=>i.label).join(', ');})();
  document.addEventListener('click',async e=>{
   if(e.target.id==='send'){const r=await fetch('/api/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({businessId:meta.pilotBusinessId,channel:$('#channel')?.value||'web_widget',customer:$('#customer')?.value||'Guest',text:$('#text')?.value||''})});
    const d=await r.json().catch(()=>({}));if($('#out'))$('#out').textContent=d.messages?.at(-1)?.text||JSON.stringify(d,null,2);}});
  return;}
 const box=document.createElement('div');box.innerHTML='<button type="button" aria-label="Open chat" style="position:fixed;right:16px;bottom:16px;z-index:9999">Chat</button>';
 box.onclick=async()=>{const text=prompt('How can we help?');if(!text)return;
  const r=await fetch(api+'/api/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({businessId:biz,text})});
  const d=await r.json().catch(()=>({}));alert(d.messages?.at(-1)?.text||'Thanks');};
 document.body.appendChild(box);})();
