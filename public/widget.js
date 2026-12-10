// Embed: <script src="https://assistant.bd/widget.js" data-business="BIZ_ID" data-api="https://assistant.bd"></script>
(function(){const s=document.currentScript;const api=s?.dataset.api||location.origin;const biz=s?.dataset.business;
 if(!biz){ // demo page wiring
  let meta;const $=q=>document.querySelector(q);
  (async()=>{meta=await(await fetch('/api/meta')).json();$('#channel').innerHTML=meta.channels.map(c=>`<option>${c}</option>`).join('');
   $('#meta').textContent='Pilot: DropShop | Integrations scaffolded: '+meta.integrations.map(i=>i.label).join(', ');refresh();})();
  async function refresh(){if($('#inbox'))$('#inbox').textContent=JSON.stringify(await(await fetch('/api/inbox?businessId='+meta.pilotBusinessId)).json(),null,2);
   if($('#analytics'))$('#analytics').textContent=JSON.stringify(await(await fetch('/api/analytics?businessId='+meta.pilotBusinessId)).json(),null,2);}
  document.addEventListener('click',async e=>{if(e.target.id==='refresh')refresh();
   if(e.target.id==='send'){const r=await fetch('/api/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({businessId:meta.pilotBusinessId,channel:$('#channel').value,customer:$('#customer').value,text:$('#text').value})});$('#out').textContent=JSON.stringify(await r.json(),null,2);refresh();}
   if(e.target.id==='crawl'){const r=await fetch('/api/crawl',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({businessId:meta.pilotBusinessId,url:$('#url').value})});$('#out').textContent=JSON.stringify(await r.json(),null,2);refresh();}});
  return;}
 const box=document.createElement('div');box.innerHTML='<button style="position:fixed;right:16px;bottom:16px;z-index:9999">Chat</button>';
 box.onclick=async()=>{const text=prompt('How can we help?');if(!text)return;
  const r=await fetch(api+'/api/messages',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({businessId:biz,text})});
  const d=await r.json();alert(d.messages?.at(-1)?.text||'Thanks');};
 document.body.appendChild(box);})();
