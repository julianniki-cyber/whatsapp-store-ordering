/* WhatsApp Store Ordering — front-end prototype
   Customer chat (left) and store owner dashboard (right).
   Sample data only. When the page runs inside Claude it can use Claude AI to read
   messages; anywhere else it uses the built-in matcher further down this file. */

// Labels table cells on small screens (used by tables with class="stack")
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true});

{
const {P,byId,has,local,hydrate}=StoreCore;
/* placeholder product pictures; the real store uploads its own photos */
const VIS={atta5:['bag','#d9a441','ATTA'],atta10:['bag','#c98a2e','ATTA'],sugar1:['bag','#e9e4d8','SUGAR'],rice5:['bag','#7a3b2e','RICE'],sonam:['bag','#3d7a4f','RICE'],toor:['bag','#e0b030','DAL'],moong:['bag','#6aa84f','DAL'],salt:['bag','#2f6fb5','SALT'],oil:['bottle','#f2c230','OIL'],mustard:['bottle','#b8860b','OIL'],ghee:['jar','#f0c75e','GHEE'],milk500:['pouch','#4a8fd8','MILK'],milk1:['pouch','#e0a526','MILK'],curd:['cup','#f4f1e8','DAHI'],paneer:['block','#f6f3ea','PANEER'],butter:['block','#f5d04c','BUTTER'],eggs:['tray','#cbb89a',''],bread:['loaf','#c98c4a','BREAD'],maggi1:['pack','#f2c200','NOODLES'],maggi4:['pack','#e0a800','4 PACK'],parleg:['pack','#f3d36b','BISCUIT'],goodday:['pack','#e6a23c','COOKIES'],lays:['pack','#2e7bd6','CHIPS'],tea:['box','#9b2a2f','TEA'],coffee:['jar','#5a3a28','COFFEE'],coke:['bottle','#8a1c2b','COLA'],onion:['veg','#a8456b',''],potato:['veg','#c9a46a',''],tomato:['veg','#e2412f',''],banana:['banana','#f2d03b',''],lux:['bar','#e58fb0','SOAP'],dettol:['bar','#2e8b57','SOAP'],colgate:['tube','#c93a3a','PASTE'],shampoo:['bottle','#4fb3d9','SHAMPOO'],surf:['bag','#2a5bd7','POWDER'],vim:['bar','#9acd32','DISH'],harpic:['bottle','#1f4fa3','CLEANER']};
const LY={bag:40,bottle:44,jar:42,pouch:40,cup:42,block:42,loaf:42,pack:35,box:38,bar:38,tube:35};
function pic(p,s=48){
 const[sh,c,l]=VIS[p.id]||['box','#8a8a8a',''];const lt=/^#[ef]/i.test(c)?'#3a2d1c':'#fff';let g='';
 if(sh==='bag')g=`<path d="M16 14h32l3 40a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4z" fill="${c}"/><path d="M16 14h32v5H16z" fill="#000" opacity=".18"/>`;
 if(sh==='bottle')g=`<rect x="27" y="5" width="10" height="9" rx="2" fill="#555"/><path d="M24 14h16l5 9v32a4 4 0 0 1-4 4H23a4 4 0 0 1-4-4V23z" fill="${c}"/>`;
 if(sh==='jar')g=`<rect x="18" y="9" width="28" height="9" rx="2" fill="#444"/><rect x="14" y="18" width="36" height="40" rx="7" fill="${c}"/>`;
 if(sh==='pouch')g=`<path d="M14 20l11-12h25v48a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4z" fill="${c}"/>`;
 if(sh==='cup')g=`<path d="M13 24h38l-5 31a4 4 0 0 1-4 3H22a4 4 0 0 1-4-3z" fill="${c}" stroke="#cfc6b3"/><rect x="10" y="18" width="44" height="7" rx="3" fill="#3d7ad6"/>`;
 if(sh==='block')g=`<path d="M8 30l14-10h34v22L42 52H8z" fill="${c}" stroke="#c9bb97"/><path d="M8 30h34l14-10M42 30v22" fill="none" stroke="#c9bb97"/>`;
 if(sh==='tray')g=`<rect x="6" y="28" width="52" height="24" rx="5" fill="${c}"/>`+[[16,34],[32,34],[48,34],[16,46],[32,46],[48,46]].map(([x,y])=>`<ellipse cx="${x}" cy="${y-4}" rx="6" ry="7.5" fill="#f4ead8" stroke="#d9c8a8"/>`).join('');
 if(sh==='loaf')g=`<path d="M10 54V31c0-12 10-19 22-19s22 7 22 19v23z" fill="${c}"/><path d="M14 31c0-9 8-15 18-15s18 6 18 15" fill="none" stroke="#000" opacity=".15" stroke-width="3"/>`;
 if(sh==='pack')g=`<path d="M7 18q25-7 50 0v30q-25 7-50 0z" fill="${c}"/><path d="M7 18q25-7 50 0v4q-25-7-50 0z" fill="#000" opacity=".15"/>`;
 if(sh==='box')g=`<path d="M14 12l6-5h34l-6 5z" fill="#000" opacity=".25"/><rect x="14" y="12" width="34" height="46" rx="2" fill="${c}"/><path d="M48 12l6-5v46l-6 5z" fill="${c}" opacity=".7"/>`;
 if(sh==='veg')g=`<circle cx="22" cy="40" r="14" fill="${c}"/><circle cx="42" cy="40" r="14" fill="${c}" opacity=".9"/><circle cx="32" cy="25" r="13" fill="${c}"/><circle cx="28" cy="21" r="3" fill="#fff" opacity=".35"/>`;
 if(sh==='banana')g=`<path d="M9 18c7 28 36 34 47 22-15 5-35-1-41-24z" fill="${c}" stroke="#b39318"/><path d="M14 24c9 22 30 26 40 18" fill="none" stroke="#b39318"/><rect x="7" y="14" width="6" height="6" rx="2" fill="#6b5a1e"/>`;
 if(sh==='bar')g=`<rect x="7" y="22" width="50" height="28" rx="11" fill="${c}"/><rect x="13" y="26" width="38" height="8" rx="4" fill="#fff" opacity=".25"/>`;
 if(sh==='tube')g=`<path d="M10 22h38l10 6v8l-10 6H10z" fill="${c}"/><rect x="3" y="25" width="8" height="14" rx="1" fill="#e5e5e5"/>`;
 const t=l?`<text x="${sh==='tube'?30:32}" y="${LY[sh]||40}" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-weight="700" font-size="${l.length>6?5.5:l.length>5?7:9}" fill="${lt}">${l}</text>`:'';
 return `<svg class="pic" viewBox="0 0 64 64" width="${s}" height="${s}" aria-hidden="true">${g}${t}</svg>`;
}
const STORE='Sharma General Store';
const ME={name:'Priya Menon',phone:'+91 98450 12345',addr:'Flat 302, Green Park Apartments, Indiranagar, Bengaluru'};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inr=n=>'₹'+Math.round(n).toLocaleString('en-IN');
const now=()=>new Date().toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}).toLowerCase();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const msgs=$('msgs');
let cart=[],ncart=[],said=[],lastCart=null,co={},sample=null,seq=1042,sel=1042,shCat='All';
const total=items=>items.reduce((s,i)=>s+i.qty*i.price,0);
const cartTotal=()=>cart.reduce((s,c)=>s+c.qty*byId[c.id].price,0);
const H=3600e3;
const mk=(no,cust,phone,addr,items,mode,pay,status,time,s,win,day='today')=>({no,cust,phone,addr,items:items.map(([id,qty])=>({id,qty,price:byId[id].price})),mode,pay,status,time,said:s,win,day,chk:new Set()});
let orders=[
 mk(1042,'Anita Das','+91 99001 44120','12 Lake View Road, Indiranagar',[['tea',1],['parleg',2],['milk1',2],['sugar1',1]],'Delivery','Paid by UPI','New','7:02 pm',['1 tata tea gold, 2 parle g, 2 litre amul gold milk, 1kg cheeni'],Date.now()+23*H),
 mk(1041,'Rahul Verma','+91 98861 20774','44 HAL 2nd Stage, Indiranagar',[['atta10',1],['toor',1],['oil',2],['onion',2],['potato',3]],'Delivery','Cash on delivery','Packed','6:41 pm',['10 kg aashirvaad atta, toor dal 1kg, fortune oil 2 litre, pyaz 2 kg, aloo 3kg'],Date.now()+22*H),
 mk(1040,'Meera Iyer','+91 97400 55231','7 CMH Road, Indiranagar',[['curd',2],['bread',1],['butter',1]],'Pickup','Pay at store','Ready for pickup','6:15 pm',['2 dahi, bread and amul butter'],Date.now()+21*H),
 mk(1038,ME.name,ME.phone,ME.addr,[['milk1',2],['bread',1],['eggs',2]],'Delivery','Paid by UPI','Delivered','Yesterday',['2 litre milk, bread, 1 dozen eggs'],Date.now()-3*H,'yesterday')];

/* ---------- reading messages: Claude through the server, Claude in an artifact, or the built-in matcher ---------- */
const CFG=window.STORE_CONFIG||{};
let srv=null; // 'up' once the server says its AI is ready
const fetchT=(url,opt={},ms=20000)=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);return fetch(url,{...opt,signal:c.signal}).finally(()=>clearTimeout(t))};
async function ai(text){
 if(srv==='up'){
  const r=await fetchT(CFG.serverUrl+'/parse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})},45000);
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(j.error||'Server error'),{code:r.status===429?'rate_limited':'server'});
  return hydrate(j);
 }
 const cat=P.map(p=>`${p.id}|${p.name} ${p.label}|${p.price}|${p.stock?'in':'OUT'}|${p.al}`).join('\n');
 const prompt=`You take orders for an Indian departmental store on WhatsApp. Map the customer's message to product ids from the catalog. Customers write in English, Hindi, Hinglish or other Indian languages, often misspelled. Convert quantities to a number of packs of the listed size (e.g. "2 kg sugar" with a 1 kg pack = 2; "1 dozen eggs" with a 6 pcs pack = 2; "2 litre milk" prefers the 1 L pack, qty 2). If a mention fits several products and no brand or size decides it, put it in "ask" with up to 4 option ids. If the best product is OUT of stock, put it in "oos" with the id of a similar in-stock substitute, or null. Put mentions with no sensible match in "unknown". Ignore greetings and filler words.
Catalog (id|name size|price in rupees|stock|words customers use):
${cat}
Customer message: """${text.slice(0,600)}"""
Reply with JSON only, in this shape: {"add":[{"id":"","qty":1}],"ask":[{"said":"","qty":1,"options":[""]}],"oos":[{"id":"","qty":1,"sub":""}],"unknown":[""]}`;
 return hydrate(await sample.json(prompt,{modelTier:'quick'}));
}
/* ---------- WhatsApp message types (real limits) ---------- */
const scroll=()=>{msgs.scrollTop=msgs.scrollHeight};
const fmt=t=>esc(t).replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/\n/g,'<br>');
const cut=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
const B=(title,on)=>({title:cut(title,20),on});           // reply button: max 3, 20 chars
const pend={};let mid=0;
function row(side){const m=document.createElement('div');m.className='msg '+side;const w=document.createElement('div');w.className='w';const b=document.createElement('div');b.className='bub';w.append(b);m.append(w);msgs.append(m);return b}
function stamp(b,out){const s=document.createElement('span');s.className='ts';s.textContent=now()+(out?' ✓✓':'');b.append(s)}
function userSay(t){const b=row('out');b.insertAdjacentHTML('beforeend',`<div class="tx">${fmt(t)}</div>`);stamp(b,true);scroll()}
function botMsg(body,o={}){
 const b=row('in'),id=++mid;
 b.insertAdjacentHTML('beforeend',`${o.image?`<div class="hdr">${o.image}</div>`:''}<div class="tx">${fmt(cut(body,1024))}</div>${o.footer?`<div class="ft">${esc(cut(o.footer,60))}</div>`:''}`);stamp(b);
 const labels=o.buttons?o.buttons.slice(0,3).map(x=>x.title):o.list?['☰  '+cut(o.list.button,20)]:o.mpm?['View items']:o.catalog?['View catalog']:o.order?['Review and pay']:null;
 if(labels){const box=document.createElement('div');box.className='ib';box.innerHTML=labels.map((l,i)=>`<button data-m="${id}" data-i="${i}">${esc(l)}</button>`).join('');b.parentElement.append(box)}
 pend[id]={...o,el:b.parentElement,done:false};scroll();return id;
}
function disableMsg(id){const p=pend[id];if(!p)return;p.done=true;p.el.querySelectorAll('.ib button').forEach(x=>x.disabled=true)}
function typingOn(){const b=row('in');b.innerHTML='<span class="dots"><i></i><i></i><i></i></span>';scroll();return()=>b.closest('.msg').remove()}
msgs.addEventListener('click',e=>{
 const b=e.target.closest('button[data-m]');if(!b)return;const id=+b.dataset.m,p=pend[id];if(!p)return;
 if(p.mpm)return openSheet(p.mpm);
 if(p.catalog)return openSheet();
 if(p.done)return;
 if(p.buttons){const bt=p.buttons[+b.dataset.i];disableMsg(id);userSay(bt.title);setTimeout(bt.on,350)}
 else if(p.list)openList(id);
 else if(p.order)openPay(id);
});
/* list message: max 10 rows, 24-char titles, 72-char descriptions */
let lCur=null,lPick=null;
function openList(id){
 const p=pend[id];lCur=id;lPick=null;$('lTitle').textContent=cut(p.list.button,20);let n=0;
 $('lBody').innerHTML=p.list.sections.map((s,si)=>`${s.title?`<p class="lst">${esc(cut(s.title,24))}</p>`:''}${s.rows.map((r,ri)=>n++>=10?'':`<label class="lr"><span><b>${esc(cut(r.title,24))}</b>${r.desc?`<small>${esc(cut(r.desc,72))}</small>`:''}</span><input type="radio" name="lr" value="${si}.${ri}"></label>`).join('')}`).join('');
 $('lSend').disabled=true;$('lsheet').hidden=false;
}
$('lBody').addEventListener('change',e=>{lPick=e.target.value;$('lSend').disabled=false});
$('lClose').addEventListener('click',()=>{$('lsheet').hidden=true});
$('lSend').addEventListener('click',()=>{const p=pend[lCur];if(!p||!lPick)return;const[si,ri]=lPick.split('.').map(Number);const r=p.list.sections[si].rows[ri];$('lsheet').hidden=true;disableMsg(lCur);userSay(cut(r.title,24));setTimeout(r.on,350)});
/* ---------- cart (a plain message; edited through a list) ---------- */
function addCart(id,q){const c=cart.find(x=>x.id===id);if(c)c.qty=Math.min(99,c.qty+q);else cart.push({id,qty:q})}
function setQty(id,d){const c=cart.find(x=>x.id===id);if(!c)return;c.qty=Math.min(99,c.qty+d);if(c.qty<=0)cart=cart.filter(x=>x!==c)}
function cartMsg(note){
 if(lastCart)disableMsg(lastCart);
 const pre=note?note+'\n\n':'';
 if(!cart.length){lastCart=null;botMsg(pre+'Your cart is empty. Type your list, or browse the catalog.',{catalog:true});return}
 let lines=cart.map(c=>{const p=byId[c.id];return `${c.qty} × ${p.name} ${p.label} — ${inr(p.price*c.qty)}`});
 if(lines.length>25)lines=lines.slice(0,25).concat(`…and ${lines.length-25} more`);
 lastCart=botMsg(pre+'*Your cart*\n'+lines.join('\n')+`\n\n*Total: ${inr(cartTotal())}*`,{footer:'Type more items, or "remove maggi"',
  buttons:[B('Place order',checkout),B('Edit cart',editCart),B('Add more',()=>botMsg('Here is our catalog. Add what you need, then tap Send to business.',{catalog:true}))]});
}
function editCart(){
 if(!cart.length)return cartMsg();
 const rows=cart.slice(0,10).map(c=>{const p=byId[c.id];return {title:p.name,desc:`${c.qty} × ${p.label} · ${inr(p.price*c.qty)}`,on:()=>editItem(c.id)}});
 botMsg('Which item do you want to change?'+(cart.length>10?'\n\nA list shows 10 items at most. For the others, type e.g. "remove sugar".':''),{list:{button:'Choose item',sections:[{title:'Your cart',rows}]}});
}
function editItem(id){
 const c=cart.find(x=>x.id===id);if(!c)return cartMsg();const p=byId[id];
 botMsg(`*${p.name} ${p.label}*\nYou have ${c.qty} in your cart.`,{buttons:[B('Add one',()=>{setQty(id,1);cartMsg('Updated.')}),B('Remove one',()=>{setQty(id,-1);cartMsg('Updated.')}),B('Remove item',()=>{setQty(id,-999);cartMsg(`Removed ${p.name}.`)})]});
}
function apply(r){
 r.add.forEach(a=>addCart(a.p.id,a.qty));
 const n=r.add.length;
 if(n)cartMsg(`Added ${n} item${n>1?'s':''}.`);
 r.ask.forEach(a=>{const q=a.options[0].qty;botMsg(`Which *${a.said}* would you like?${q>1?` You asked for ${q}.`:''}\n\nTap View items, add the one you want, then tap Send.`,{footer:`${a.options.length} options`,mpm:{title:cut(a.said.replace(/^./,c=>c.toUpperCase()),24),ids:a.options.map(o=>o.p.id)}})});
 r.oos.forEach(o=>o.sub
  ?botMsg(`*${o.p.name} ${o.p.label}* is out of stock today.\n\nWould you like *${o.sub.name} ${o.sub.label}* (${inr(o.sub.price)}) instead?`,{image:pic(o.sub,112),buttons:[B('Yes, add it',()=>{addCart(o.sub.id,o.subQty);cartMsg(`Added ${o.sub.name}.`)}),B('No thanks',()=>botMsg('Okay, no problem.'))]})
  :botMsg(`*${o.p.name} ${o.p.label}* is out of stock today. Sorry!`));
 if(r.unknown.length)botMsg(`I couldn't find ${r.unknown.map(u=>'"'+u+'"').join(', ')}. Try another name, or browse the catalog.`,{catalog:true});
 if(!n&&!r.ask.length&&!r.oos.length&&!r.unknown.length)botMsg('I didn\'t catch any products there. Try something like "2 kg sugar, 1 dozen eggs".');
}
function intent(t){
 if(/^(hi+|hello|hey|namaste|namaskar)\b/.test(t)&&t.length<25)return()=>botMsg('Namaste Priya! Send your list whenever you\'re ready.',{catalog:true});
 if(/(same as last|last time|usual|repeat|wahi)/.test(t))return()=>{const l=orders.find(o=>o.cust===ME.name);if(!l)return botMsg('I couldn\'t find an earlier order.');l.items.forEach(i=>addCart(i.id,i.qty));cartMsg(`Added everything from your last order (#${l.no}).`)};
 if(/^(cart|show cart|my cart|view cart)$/.test(t))return()=>cartMsg();
 if(/^(clear|empty|cancel)( (the |my )?cart)?$/.test(t))return()=>{cart=[];cartMsg('Cart cleared.')};
 if(/^(checkout|place order|done|that'?s all|bas|confirm)$/.test(t))return checkout;
 const m=t.match(/^(remove|delete|hatao|hata do)\s+(.+)/);
 if(m)return()=>{const r=local(m[2]);const ids=[...r.add.map(a=>a.p.id),...r.ask.flatMap(a=>a.options.map(o=>o.p.id)),...r.oos.map(o=>o.p.id)];const b=cart.length;cart=cart.filter(c=>!ids.includes(c.id));cartMsg(cart.length<b?'Removed.':'That wasn\'t in your cart.')};
 return null;
}
async function handle(text){
 text=text.trim();if(!text)return;userSay(text);said.push(text);
 const off=typingOn();
 try{
  const f=intent(text.toLowerCase());
  if(f){await sleep(400);off();return f()}
  let r=null;
  if(aiOn()&&$('aiT').checked){try{r=await ai(text)}catch(e){if(e&&e.code==='not_granted'){sample=null;setAI()}r=null}}
  else await sleep(450);
  off();apply(r||local(text));
 }catch(e){off();botMsg('Sorry, something went wrong. Please try again.')}
}
/* ---------- checkout and UPI payment (order_details) ---------- */
function checkout(){
 if(!cart.length)return botMsg('Your cart is empty. Send me your list first.',{catalog:true});
 if(lastCart){disableMsg(lastCart);lastCart=null}co={};
 botMsg(`${cart.length} item${cart.length>1?'s':''} · *${inr(cartTotal())}*\nHow would you like to get your order?`,{buttons:[B('Home delivery',()=>{co.mode='Delivery';askPay()}),B('Store pickup',()=>{co.mode='Pickup';askPay()})]});
}
function askPay(){
 const later=co.mode==='Delivery'?'Cash on delivery':'Pay at store';
 botMsg((co.mode==='Delivery'?`Delivering to ${ME.addr}.`:'We\'ll message you when it is ready to collect.')+'\n\nHow would you like to pay?',{buttons:[B('Pay now with UPI',payNow),B(later,()=>{co.pay=later;place()})]});
}
function payNow(){
 if(!cart.length)return botMsg('Your cart is empty now.');
 co.items=cart.map(c=>[c.id,c.qty]);co.no=++seq;
 const t=cartTotal();
 botMsg(`*Order #${co.no}*\n${cart.length} item${cart.length>1?'s':''} · ${inr(t)}\nReview your order and pay with any UPI app.`,{footer:'Payment request',order:{no:co.no,items:co.items,total:t}});
}
let pCur=null;
function openPay(id){
 const o=pend[id].order;pCur=id;
 $('pBody').innerHTML=`<p class="muted">Order #${o.no} · ${esc(STORE)}</p>${o.items.map(([i,q])=>{const x=byId[i];return `<div class="srow">${pic(x,48)}<div class="cn">${esc(x.name)}<small>${q} × ${esc(x.label)}</small></div><div class="amt">${inr(q*x.price)}</div></div>`}).join('')}<div class="tot"><span>Total</span><b>${inr(o.total)}</b></div>
 <p class="lst">Pay with</p><label class="lr"><span><b>WhatsApp Pay</b><small>UPI</small></span><input type="radio" name="pm" checked></label><label class="lr"><span><b>Other UPI app</b><small>GPay, PhonePe, Paytm and others</small></span><input type="radio" name="pm"></label>
 <p class="muted" style="font-size:13px;margin-top:10px">Prototype: no real payment is made.</p>`;
 $('pPay').textContent=`Pay ${inr(o.total)}`;$('pPay').disabled=false;$('psheet').hidden=false;
}
$('pClose').addEventListener('click',()=>{$('psheet').hidden=true});
$('pPay').addEventListener('click',async()=>{
 const p=pend[pCur];if(!p||p.done)return;$('pPay').disabled=true;$('pPay').textContent='Processing…';await sleep(1100);
 $('psheet').hidden=true;disableMsg(pCur);botMsg(`Payment of *${inr(p.order.total)}* received for order #${p.order.no}.`,{footer:'Order status · Paid'});co.pay='Paid by UPI';await sleep(400);place();
});
function place(){
 const items=co.items||cart.map(c=>[c.id,c.qty]);
 if(!items.length)return botMsg('Your cart is empty now, so there is nothing to place.');
 const o=mk(co.no||++seq,ME.name,ME.phone,ME.addr,items,co.mode,co.pay,'New',now(),said.slice(),Date.now()+24*H);
 o.fresh=true;orders.unshift(o);sel=o.no;cart=[];said=[];co={};showTab('orders');renderDash();
 botMsg(`*Order #${o.no} confirmed.*\n${o.items.length} items · ${inr(total(o.items))}\n${o.mode==='Delivery'?'Home delivery':'Store pickup'} · ${o.pay}\n\nWe'll message you here when it's packed.`);
 toast(`New WhatsApp order #${o.no} from ${ME.name}`);
}
/* ---------- WhatsApp's own catalog + native cart ---------- */
const nTotal=()=>ncart.reduce((s,c)=>s+c.qty*byId[c.id].price,0);
function nSet(id,d){const c=ncart.find(x=>x.id===id);if(c){c.qty=Math.min(99,c.qty+d);if(c.qty<=0)ncart=ncart.filter(x=>x!==c)}else if(d>0)ncart.push({id,qty:d});renderSheet()}
let shF=null;
function openSheet(f){shF=f&&f.ids?f:null;$('shT').textContent=shF?shF.title:'Catalog';$('shS').textContent=shF?'Product message from '+STORE:STORE;$('shQ').hidden=!!shF;$('shCats').hidden=!!shF;$('sheet').hidden=false;renderSheet()}
function renderSheet(){
 if($('sheet').hidden)return;
 $('shCats').innerHTML=['All',...new Set(P.map(p=>p.cat))].map(c=>`<button data-cat="${esc(c)}" class="${c===shCat?'on':''}">${esc(c)}</button>`).join('');
 const q=$('shQ').value.toLowerCase().trim();
 const list=shF?shF.ids.map(i=>byId[i]):P.filter(p=>(shCat==='All'||p.cat===shCat)&&(!q||p.name.toLowerCase().includes(q)||p.toks.some(k=>k.startsWith(q))));
 $('shList').innerHTML=list.map(p=>{const c=ncart.find(x=>x.id===p.id);return `<div class="srow${p.stock?'':' oos'}">${pic(p,48)}<div class="cn">${esc(p.name)}<small>${esc(p.label)} · ${inr(p.price)}${p.stock?'':' · out of stock'}</small></div>${!p.stock?'':c?`<div class="qb"><button data-s="-1" data-id="${p.id}" aria-label="One less">−</button><b>${c.qty}</b><button data-s="1" data-id="${p.id}" aria-label="One more">+</button></div>`:`<button class="add" data-s="1" data-id="${p.id}">Add</button>`}</div>`}).join('')||'<p class="muted" style="padding:12px 0">No products match.</p>';
 const n=ncart.reduce((s,c)=>s+c.qty,0);$('shSend').disabled=!n;$('shSend').textContent=n?`Send to business · ${n} item${n>1?'s':''} · ${inr(nTotal())}`:'Add items to your cart';
}
$('sheet').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.id==='shClose'){$('sheet').hidden=true;return}
 if(b.id==='shSend')return sendCatalogCart();
 if(b.dataset.cat){shCat=b.dataset.cat;return renderSheet()}
 if(b.dataset.id)nSet(b.dataset.id,+b.dataset.s)});
$('shQ').addEventListener('input',renderSheet);
async function sendCatalogCart(){
 if(!ncart.length)return;$('sheet').hidden=true;
 const n=ncart.reduce((s,c)=>s+c.qty,0),t=nTotal();
 const th=ncart.slice(0,3).map(c=>pic(byId[c.id],40)).join('');const b=row('out');b.insertAdjacentHTML('beforeend',`<div class="ordc"><div class="th">${th}</div><b>${n} item${n>1?'s':''}</b><span>${inr(t)} (estimated total)</span><small>View sent cart</small></div>`);stamp(b,true);scroll();
 said.push(`[Sent ${n} items from the WhatsApp catalog]`);ncart.forEach(c=>addCart(c.id,c.qty));ncart=[];
 const off=typingOn();await sleep(500);off();cartMsg('Got the items from your catalog cart.');
}
/* ---------- owner dashboard ---------- */
const FLOW={Delivery:['New','Packed','Out for delivery','Delivered'],Pickup:['New','Packed','Ready for pickup','Picked up']};
const tone=s=>s==='New'?'new':s==='Packed'?'pack':/Out|Ready/.test(s)?'go':'done';
const when=t=>new Date(t).toLocaleString('en-IN',{weekday:'short',hour:'numeric',minute:'2-digit'});
function renderDash(){
 const td=orders.filter(o=>o.day==='today');
 const st=[['New orders',orders.filter(o=>o.status==='New').length],['Packed, waiting',orders.filter(o=>o.status==='Packed').length],['Out or ready',orders.filter(o=>/Out|Ready/.test(o.status)).length],["Today's sales",inr(td.reduce((s,o)=>s+total(o.items),0))]];
 $('stats').innerHTML=st.map(([l,v])=>`<div class="stat"><span>${l}</span><b>${v}</b></div>`).join('');
 $('olist').innerHTML=orders.map(o=>`<button class="oitem${o.no===sel?' sel':''}${o.fresh?' fresh':''}" data-no="${o.no}"><span class="on">#${o.no} · ${esc(o.cust)}</span><span class="pill" data-t="${tone(o.status)}">${esc(o.status)}</span><span class="om">${o.live?'WhatsApp · ':'Demo · '}${esc(o.time)} · ${o.items.length} items · ${esc(o.pay)}</span><b class="ot">${inr(total(o.items))}</b></button>`).join('');
 orders.forEach(o=>o.fresh=false);renderDetail();
}
function renderDetail(){
 const o=orders.find(x=>x.no===sel),d=$('odet');
 if(!o){d.innerHTML='<p class="muted">Select an order to see its packing list.</p>';return}
 const fl=FLOW[o.mode],nx=fl[fl.indexOf(o.status)+1],open=o.win>Date.now();
 d.innerHTML=`<div class="dh2"><h3>Order #${o.no}</h3><span class="pill" data-t="${tone(o.status)}">${esc(o.status)}</span></div>
 <div class="cust"><b>${esc(o.cust)}</b><span>${esc(o.phone)}</span><span>${esc(o.mode==='Pickup'?'Will pick up from the store':o.addr)}</span><span>${esc(o.pay)} · Received ${esc(o.time)}</span></div>
 <p class="win${open?'':' closed'}">${open?`WhatsApp reply window open until ${esc(when(o.win))}. Updates go as normal messages.`:'24-hour reply window closed. Updates must use an approved template message, which Meta charges for.'}</p>
 <div class="said"><span>Customer sent on WhatsApp</span>${o.said.map(s=>`<p>${esc(s)}</p>`).join('')}</div>
 <div class="ph"><b>Packing list</b><span>${o.chk.size} of ${o.items.length} picked</span></div>
 ${o.items.map((it,k)=>{const p=byId[it.id];return `<label class="pi${o.chk.has(k)?' ck':''}"><input type="checkbox" data-k="${k}"${o.chk.has(k)?' checked':''}><span class="pq">${it.qty} ×</span>${pic(p,40)}<span class="pn">${esc(p.name)}<small>${esc(p.label)} · ${inr(it.price)} each</small></span><span class="pa">${inr(it.qty*it.price)}</span></label>`}).join('')}
 <div class="tot"><span>${/^Paid/.test(o.pay)?'Total (already paid)':'Total to collect'}</span><b>${inr(total(o.items))}</b></div>
 <div class="acts">${nx?`<button class="pri" id="adv">Mark as ${esc(nx.toLowerCase())}</button>`:'<span class="muted" style="align-self:center">Order complete.</span>'}<button id="cpy">Copy packing list</button></div>`;
}
$('olist').addEventListener('click',e=>{const b=e.target.closest('.oitem');if(!b)return;sel=+b.dataset.no;renderDash()});
$('odet').addEventListener('change',e=>{const k=e.target.dataset.k;if(k==null)return;const o=orders.find(x=>x.no===sel);o.chk.has(+k)?o.chk.delete(+k):o.chk.add(+k);renderDetail()});
$('odet').addEventListener('click',async e=>{
 const o=orders.find(x=>x.no===sel);if(!o)return;
 if(e.target.id==='adv'&&o.live){
  const fl=FLOW[o.mode],next=fl[fl.indexOf(o.status)+1];e.target.disabled=true;e.target.textContent='Updating…';
  try{const r=await api('/orders/status',{no:o.no,status:next});o.status=String(r.order.status);if(o.status==='Packed')o.items.forEach((_,k)=>o.chk.add(k));
   toast(r.notified?(r.dryRun?`Update for ${o.cust} printed in the server log (dry run)`:`WhatsApp update sent to ${o.cust}`):r.error?`Saved, but WhatsApp did not send: ${r.error}`:'Status saved')}
  catch(err){toast('Could not update: '+err.message)}
  renderDash();return;
 }
 if(e.target.id==='adv'){
  const fl=FLOW[o.mode];o.status=fl[fl.indexOf(o.status)+1];if(o.status==='Packed')o.items.forEach((_,k)=>o.chk.add(k));renderDash();
  const paid=/^Paid/.test(o.pay);
  if(o.cust===ME.name){const m={'Packed':`Your order #${o.no} is packed.`,'Out for delivery':`Order #${o.no} is on its way. `+(paid?'Already paid, nothing to pay on arrival.':`Please keep ${inr(total(o.items))} ready.`),'Ready for pickup':`Order #${o.no} is ready to collect at the store.`,'Delivered':`Order #${o.no} delivered. Thank you for shopping with ${STORE}!`,'Picked up':`Thanks for collecting order #${o.no}!`}[o.status];
   const off=typingOn();await sleep(600);off();botMsg(m,{footer:'Order status'})}
  else toast(o.win>Date.now()?`WhatsApp update sent to ${o.cust}`:`Template update sent to ${o.cust} (paid message)`);
 }
 if(e.target.id==='cpy'){const txt=`Order #${o.no} · ${o.cust} · ${o.mode} · ${o.pay}\n`+o.items.map(it=>`${it.qty} × ${byId[it.id].name} (${byId[it.id].label})`).join('\n')+`\nTotal ${inr(total(o.items))}`;
  try{await navigator.clipboard.writeText(txt);toast('Packing list copied')}catch(_){toast('Copying is blocked in this view')}}
});
function renderProducts(){
 const q=$('psearch').value.toLowerCase().trim();
 $('ptbody').innerHTML=P.filter(p=>!q||p.name.toLowerCase().includes(q)||p.toks.some(k=>k.startsWith(q))).map(p=>`<tr><td class="ptd">${pic(p,40)}</td><td>${esc(p.name)}</td><td>${esc(p.label)}</td><td class="al">${esc(p.al.split(' ').slice(0,5).join(', '))}</td><td class="num">${inr(p.price)}</td><td><label class="sw"><input type="checkbox" data-id="${p.id}"${p.stock?' checked':''}><span>${p.stock?'In stock':'Out of stock'}</span></label></td></tr>`).join('');
}
$('ptbody').addEventListener('change',async e=>{const p=byId[e.target.dataset.id];if(!p)return;p.stock=e.target.checked;renderProducts();renderSheet();
 if(!liveTimer)return toast(`${p.name} marked ${p.stock?'in stock':'out of stock'}`);
 try{await api('/products/stock',{id:p.id,stock:p.stock});toast(`${p.name} marked ${p.stock?'in stock':'out of stock'} for WhatsApp customers too`)}
 catch(err){p.stock=!p.stock;renderProducts();renderSheet();toast('Could not save on the server: '+err.message)}});
$('psearch').addEventListener('input',renderProducts);
function showTab(t){document.querySelectorAll('.tabs button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));$('vOrders').hidden=t!=='orders';$('stats').hidden=t!=='orders';$('vProducts').hidden=t!=='products';if(t==='products')renderProducts()}
document.querySelector('.tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)showTab(b.dataset.tab)});
let tt;function toast(t){const el=$('toast');el.textContent=t;el.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>el.classList.remove('show'),2600)}
const aiOn=()=>srv==='up'||!!sample;
let aiWait=true;
function setAI(){const t=$('aiT'),on=aiOn();t.disabled=!on;if(!on)t.checked=false;$('aiL').textContent=!on?(aiWait?'Connecting to Claude AI… (the built-in matcher works meanwhile)':'Using the built-in matcher (Claude AI is not available right now)'):t.checked?'Understanding messages with Claude AI'+(srv==='up'?'':' (in Claude)'):'Using the built-in matcher (tick to use Claude AI)'}
/* ---------- live orders from the server (real WhatsApp customers) ---------- */
let liveKey='',liveTimer=null;try{liveKey=localStorage.getItem('wso-key')||''}catch(_){}
async function api(path,body){
 const r=await fetchT(CFG.serverUrl+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Admin-Key':liveKey},body:body?JSON.stringify(body):undefined},70000);
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||'Server error '+r.status),{status:r.status});return j;
}
function fromServer(o){
 const d=new Date(o.createdAt),today=d.toDateString()===new Date().toDateString();
 return {no:o.no,cust:String(o.cust||'WhatsApp customer'),phone:'+'+String(o.phone||''),addr:String(o.addr||''),items:(o.items||[]).filter(i=>has(byId,i.id)),mode:o.mode==='Delivery'?'Delivery':'Pickup',pay:String(o.pay||''),status:String(o.status||'New'),
  time:today?d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'}).toLowerCase():d.toLocaleDateString('en-IN',{day:'numeric',month:'short'}),said:(o.said||[]).map(String),win:Date.parse(o.lastMsgAt||o.createdAt)+24*H,day:today?'today':'earlier',chk:new Set(),live:true};
}
function setLive(msg,connected){$('liveS').textContent=msg;$('liveF').hidden=!!connected;$('liveOff').hidden=!connected}
async function pullLive(first){
 try{
  const {orders:list}=await api('/orders');
  const old=new Map(orders.filter(o=>o.live).map(o=>[o.no,o]));
  const fresh=list.map(fromServer).map(o=>{const p=old.get(o.no);if(p)o.chk=p.chk;else if(!first){o.fresh=true;toast(`New WhatsApp order #${o.no} from ${o.cust}`)}return o});
  orders=[...fresh,...orders.filter(o=>!o.live)];
  if(first&&fresh.length)sel=fresh[0].no;
  setLive(`Connected to the server. ${fresh.length} real WhatsApp order${fresh.length===1?'':'s'}, listed above the samples. Checks every 15 seconds.`,true);renderDash();
 }catch(e){
  if(e.status===401){stopLive();setLive('That server key was not accepted.')}
  else setLive('Could not reach the server: '+e.message+'. Retrying.',true);
 }
}
async function startLive(){
 setLive('Connecting… (a sleeping free server can take up to a minute to wake)');
 try{const {products}=await api('/products');products.forEach(x=>{if(has(byId,x.id))byId[x.id].stock=!!x.stock});renderProducts();renderSheet()}catch(e){if(e.status===401){setLive('That server key was not accepted.');return}setLive('Could not reach the server: '+e.message);return}
 try{localStorage.setItem('wso-key',liveKey)}catch(_){}
 await pullLive(true);clearInterval(liveTimer);liveTimer=setInterval(()=>pullLive(false),15000);
}
function stopLive(){clearInterval(liveTimer);liveTimer=null;orders=orders.filter(o=>!o.live);if(!orders.some(o=>o.no===sel))sel=orders[0]?orders[0].no:null;renderDash();setLive('Showing sample orders only.')}
$('liveF').addEventListener('submit',e=>{e.preventDefault();liveKey=$('liveK').value.trim();$('liveK').value='';startLive()});
$('liveOff').addEventListener('click',()=>{try{localStorage.removeItem('wso-key')}catch(_){}liveKey='';stopLive()});
$('aiT').addEventListener('change',setAI);
$('comp').addEventListener('submit',e=>{e.preventDefault();const v=$('inp').value;$('inp').value='';handle(v)});
const TRIES=['2 kg sugar, 5kg aata, 1 dozen eggs','milk and 2 maggi','dettol soap, 1 kg pyaz','tel 1 litre, chawal','same as last time','remove eggs'];
$('tries').innerHTML=TRIES.map(q=>`<button>${esc(q)}</button>`).join('');
$('tries').addEventListener('click',e=>{const b=e.target.closest('button');if(b)handle(b.textContent)});
/* ---------- start ---------- */
botMsg(`Namaste Priya! I'm the ordering assistant for *${STORE}*.\n\nType your list the way you'd say it at the counter, in any spelling, English or Hindi words. Or browse our catalog.`,{catalog:true});
renderDash();setAI();
// Claude AI: the ordering server when it is reachable, else Claude itself when the page runs as a Claude artifact.
(async()=>{
 const viaServer=CFG.serverUrl?fetchT(CFG.serverUrl+'/health',{},70000).then(r=>r.json()).then(h=>{if(h&&h.ai)srv='up'}).catch(()=>{}):Promise.resolve();
 const viaClaude=(async()=>{try{if(window.claude&&typeof window.claude.use==='function')sample=await window.claude.use('sample')}catch(_){sample=null}})();
 await Promise.race([viaServer,viaClaude.then(()=>{if(!sample)return viaServer})]);
 aiWait=false;if(aiOn())$('aiT').checked=true;setAI();
 await viaServer;if(aiOn())$('aiT').checked=true;setAI();
})();
if(CFG.serverUrl&&liveKey)startLive();else setLive('Showing sample orders only.');
}
