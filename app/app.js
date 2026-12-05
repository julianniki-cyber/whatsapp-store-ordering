/* Store Desk: login, super admin store management, and each store's dashboard
   (orders, products, a test chat with the store's own bot, settings).
   Talks to the ordering server at STORE_CONFIG.serverUrl (js/config.js). */
{
const CFG = window.STORE_CONFIG || {};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = StoreCore.inr;
const fmt = (t) => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
const H = 3600e3;

// Labels table cells on small screens (tables with class="stack").
new MutationObserver(() => { for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; } }).observe(document, { childList: true, subtree: true });

let token = '';
try { token = localStorage.getItem('sd-token') || ''; } catch (_) { /* private mode */ }
let me = null;          // signed-in user
let viewStoreId = null; // the store a super admin opened
let storeInfo = null;   // { store, whatsappConnected, ai }

/* ---------- server calls ---------- */
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (me && me.role === 'super' && viewStoreId && path.startsWith('/api/')) headers['X-Store-Id'] = String(viewStoreId);
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), opts.timeout || 70000);
  let r;
  try {
    r = await fetch(CFG.serverUrl + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: c.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'The server took too long to answer.' : 'Could not reach the server. Check your connection.');
  } finally { clearTimeout(timer); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/auth/login' && path !== '/auth/password') { signedOut(j.error || 'Please log in again.'); throw new Error(j.error || 'Please log in again.'); }
  if (!r.ok) throw new Error(j.error || 'Server error ' + r.status);
  return j;
}
let tt;
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 3200); }

/* ---------- views ---------- */
function show(view) {
  ['vLogin', 'vSuper', 'vStore'].forEach((v) => { $(v).hidden = v !== view; });
  $('bar').hidden = view === 'vLogin';
  if (view !== 'vStore') stopPoll();
  window.scrollTo(0, 0);
}
function signedOut(msg) {
  token = ''; me = null; viewStoreId = null; storeInfo = null;
  try { localStorage.removeItem('sd-token'); } catch (_) { /* ignore */ }
  $('lErr').textContent = msg || '';
  show('vLogin');
}

/* ---------- dialog ---------- */
function dialog(title, html, onReady) {
  $('dlgT').textContent = title;
  $('dlgB').innerHTML = html;
  $('dlg').hidden = false;
  const first = $('dlgB').querySelector('input,select,textarea,button');
  if (first) first.focus();
  if (onReady) onReady($('dlgB'));
}
const closeDialog = () => { $('dlg').hidden = true; $('dlgB').innerHTML = ''; };
$('dlg').addEventListener('click', (e) => { if (e.target === $('dlg') || e.target.closest('[data-close]')) closeDialog(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dlg').hidden) closeDialog(); });
function credentials(title, email, password, note) {
  const link = location.href.split('#')[0];
  const txt = `Store Desk login\n${link}\nEmail: ${email}\nPassword: ${password}`;
  dialog(title, `<p>${esc(note)}</p><div class="cred">Login page: ${esc(link)}<br>Email: <code>${esc(email)}</code><br>Password: <code>${esc(password)}</code></div>
   <p class="muted small">This password is shown only now. The owner can change it under Settings.</p>
   <div class="dbtns"><button type="button" id="cpyCred">Copy login details</button><button type="button" class="pri" data-close>Done</button></div>`, (b) => {
    b.querySelector('#cpyCred').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(txt); toast('Login details copied'); } catch (_) { toast('Copy did not work here. Select the text instead.'); }
    });
  });
}

/* ---------- login ---------- */
$('loginF').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('lErr').textContent = ''; $('lBtn').disabled = true;
  const wake = setTimeout(() => { $('lWake').hidden = false; }, 4000);
  try {
    const r = await api('/auth/login', { body: { email: $('lEmail').value.trim(), password: $('lPass').value } });
    token = r.token;
    try { localStorage.setItem('sd-token', token); } catch (_) { /* ignore */ }
    $('lPass').value = '';
    await start();
  } catch (err) { $('lErr').textContent = err.message; }
  finally { clearTimeout(wake); $('lWake').hidden = true; $('lBtn').disabled = false; }
});
$('logout').addEventListener('click', async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (_) { /* ignore */ } signedOut(''); });

async function start() {
  const r = await api('/auth/me');
  me = r.user;
  $('barUser').textContent = me.email;
  if (me.role === 'super') { $('barTitle').textContent = 'Store Desk'; $('barSub').textContent = 'Super admin'; openSuper(); }
  else { viewStoreId = null; openStore(); }
}

/* ---------- super admin ---------- */
let stores = [];
async function openSuper() {
  viewStoreId = null;
  $('backAll').hidden = true;
  $('barTitle').textContent = 'Store Desk'; $('barSub').textContent = 'Super admin';
  show('vSuper');
  try { stores = (await api('/admin/stores')).stores; } catch (err) { toast(err.message); stores = []; }
  renderStores();
}
function renderStores() {
  const act = stores.filter((s) => s.active);
  $('superStats').innerHTML = [['Stores', stores.length], ['Active', act.length], ['WhatsApp number added', stores.filter((s) => s.waPhoneId).length], ['Orders today', stores.reduce((t, s) => t + s.ordersToday, 0)]]
    .map(([l, v]) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`).join('');
  $('superEmpty').hidden = stores.length > 0;
  $('storeTable').hidden = !stores.length;
  $('storeRows').innerHTML = stores.map((s) => `<tr class="srow2">
    <td><b>${esc(s.name)}</b><span class="muted small">${esc(s.displayPhone || 'No phone shown')}</span><br><span class="muted small">${s.hasFacts ? 'Store info filled in' : 'Store info not filled in'}${s.openQuestions ? ` · <b style="display:inline;color:inherit">${s.openQuestions} open question${s.openQuestions === 1 ? '' : 's'}</b>` : ''}</span></td>
    <td>${esc(s.ownerEmail || '—')}${s.ownerName ? `<br><span class="muted small">${esc(s.ownerName)}</span>` : ''}</td>
    <td>${s.waPhoneId ? `<span class="tag">Number added</span><br><span class="muted small">ID ${esc(s.waPhoneId)}</span>` : '<span class="tag warn">Not connected</span>'}</td>
    <td class="num">${s.products}</td>
    <td class="num">${s.ordersToday} <span class="muted small">of ${s.orders}</span></td>
    <td>${s.active ? '<span class="tag">Active</span>' : '<span class="tag off">Paused</span>'}</td>
    <td><div class="acts2"><button class="pri" data-open="${s.id}">Open</button><button data-edit="${s.id}">Edit</button><button data-pw="${s.id}">New password</button><button data-pause="${s.id}">${s.active ? 'Pause' : 'Resume'}</button></div></td></tr>`).join('');
}
function storeForm(s) {
  s = s || {};
  return `<form id="storeF">
   <label>Store name<input name="name" required maxlength="80" value="${esc(s.name || '')}"></label>
   <div class="two"><label>Phone shown to customers<input name="displayPhone" maxlength="30" placeholder="+91 98450 00000" value="${esc(s.displayPhone || '')}"></label>
   <label>WhatsApp phone number ID<input name="waPhoneId" inputmode="numeric" maxlength="40" placeholder="From Meta > WhatsApp > API Setup" value="${esc(s.waPhoneId || '')}"><small>Meta: the number\'s Phone number ID. Twilio sandbox: 14155238886. Leave empty until ready.</small></label></div>
   <div class="two"><label>Owner's name<input name="ownerName" maxlength="80" value="${esc(s.ownerName || '')}"></label>
   <label>Owner's login email<input name="ownerEmail" type="email" required maxlength="200" value="${esc(s.ownerEmail || '')}"></label></div>
   ${s.id ? '' : `<label>Password for the owner<input name="ownerPassword" type="text" minlength="8" autocomplete="off" placeholder="Leave empty to create one"></label>
   <label class="check"><input type="checkbox" name="sampleProducts" checked> Start with sample grocery products (the owner can edit or delete them)</label>`}
   <p class="err" id="sfErr"></p>
   <div class="dbtns"><button type="button" data-close>Cancel</button><button class="pri">${s.id ? 'Save' : 'Create store and login'}</button></div></form>`;
}
$('addStoreBtn').addEventListener('click', () => dialog('Add a store', storeForm(), (b) => {
  b.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = Object.fromEntries(f.entries()); body.sampleProducts = f.has('sampleProducts');
    e.target.querySelector('.pri').disabled = true;
    try {
      const r = await api('/admin/stores', { body });
      closeDialog();
      stores = (await api('/admin/stores')).stores; renderStores();
      credentials(`${r.store.name} is ready`, r.ownerEmail, r.password || body.ownerPassword, 'Send these login details to the store owner. They can add products and see orders straight away.');
    } catch (err) { b.querySelector('#sfErr').textContent = err.message; e.target.querySelector('.pri').disabled = false; }
  });
}));
$('storeRows').addEventListener('click', async (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  const s = stores.find((x) => String(x.id) === (btn.dataset.open || btn.dataset.edit || btn.dataset.pw || btn.dataset.pause));
  if (!s) return;
  if (btn.dataset.open) { viewStoreId = s.id; openStore(); return; }
  if (btn.dataset.edit) {
    dialog('Edit ' + s.name, storeForm(s), (b) => b.querySelector('form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try { await api('/admin/stores/' + s.id, { method: 'PUT', body: Object.fromEntries(new FormData(ev.target).entries()) }); closeDialog(); toast('Saved'); openSuper(); }
      catch (err) { b.querySelector('#sfErr').textContent = err.message; }
    }));
    return;
  }
  if (btn.dataset.pw) {
    dialog('New password for ' + s.name, `<p>The owner (${esc(s.ownerEmail)}) is logged out everywhere and gets a new password.</p><div class="dbtns"><button type="button" data-close>Cancel</button><button class="pri" id="pwGo">Create new password</button></div>`, (b) => {
      b.querySelector('#pwGo').addEventListener('click', async () => {
        try { const r = await api(`/admin/stores/${s.id}/password`, { body: {} }); credentials('New password for ' + s.name, r.ownerEmail, r.password, 'Send these login details to the store owner.'); }
        catch (err) { toast(err.message); closeDialog(); }
      });
    });
    return;
  }
  if (btn.dataset.pause) {
    const pause = s.active;
    dialog((pause ? 'Pause ' : 'Resume ') + s.name, `<p>${pause ? 'The owner is logged out and the WhatsApp bot stops answering until you resume the store. Orders and products are kept.' : 'The owner can log in again and the WhatsApp bot answers customers.'}</p><div class="dbtns"><button type="button" data-close>Cancel</button><button class="pri" id="psGo">${pause ? 'Pause store' : 'Resume store'}</button></div>`, (b) => {
      b.querySelector('#psGo').addEventListener('click', async () => {
        try { await api('/admin/stores/' + s.id, { method: 'PUT', body: { active: !pause } }); closeDialog(); toast(pause ? 'Store paused' : 'Store resumed'); openSuper(); }
        catch (err) { toast(err.message); closeDialog(); }
      });
    });
  }
});
$('backAll').addEventListener('click', openSuper);

/* ---------- one store ---------- */
let tab = 'orders';
async function openStore() {
  $('backAll').hidden = !(me.role === 'super');
  show('vStore');
  $('storeName').textContent = 'Loading…'; $('storeLine').textContent = '';
  try { storeInfo = await api('/api/store'); } catch (err) { toast(err.message); if (me.role === 'super') openSuper(); return; }
  const s = storeInfo.store;
  $('storeName').textContent = s.name;
  $('barTitle').textContent = s.name;
  $('barSub').textContent = me.role === 'super' ? 'Viewing as super admin' : 'Store Desk';
  $('storeLine').textContent = storeInfo.whatsappConnected
    ? `Your WhatsApp bot is live${s.displayPhone ? ' on ' + s.displayPhone : ''}. Orders appear here as they come in.`
    : 'WhatsApp is not connected yet. Add your products and try the bot on the Test tab meanwhile.';
  orders = []; sel = null; products = []; questions = []; knownNos = null; chatReady = false; $('tMsgs').innerHTML = '';
  $('tName').textContent = s.name; $('tAv').textContent = s.name.trim().slice(0, 2).toUpperCase();
  document.querySelector('#vStore .tabs [data-tab=design]').hidden = !storeInfo.design;
  showTab('orders');
}
function showTab(t) {
  tab = t;
  document.querySelectorAll('#vStore .tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $('tOrders').hidden = t !== 'orders'; $('tQuestions').hidden = t !== 'questions'; $('tProducts').hidden = t !== 'products'; $('tInfo').hidden = t !== 'info'; $('tTest').hidden = t !== 'test'; $('tDesign').hidden = t !== 'design'; $('tSettings').hidden = t !== 'settings';
  stopPoll();
  // Orders and the questions count refresh every 15 seconds on every tab.
  if (t === 'orders') loadOrders(true);
  loadQuestions();
  poll = setInterval(() => { loadOrders(false); loadQuestions(); }, 15000);
  if (t === 'info') renderFacts();
  if (t === 'products') loadProducts();
  if (t === 'test') openChat();
  if (t === 'settings') renderSettings();
  if (t === 'design') openDesign();
  if (t === 'questions') renderQuestions();
}
document.querySelector('#vStore .tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });

/* ---------- orders ---------- */
let orders = [], sel = null, poll = null, knownNos = null;
const picked = new Map(); // order no -> Set of picked item indexes (this device only)
const stopPoll = () => { clearInterval(poll); poll = null; };
const FLOW = { Delivery: ['New', 'Packed', 'Out for delivery', 'Delivered'], Pickup: ['New', 'Packed', 'Ready for pickup', 'Picked up'] };
const tone = (s) => (s === 'New' ? 'new' : s === 'Packed' ? 'pack' : /Out|Ready/.test(s) ? 'go' : 'done');
const total = (items) => items.reduce((t, i) => t + i.qty * i.price, 0);
const when = (t) => new Date(t).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const shortTime = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase() : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };

async function loadOrders(first) {
  try {
    const r = await api('/api/orders');
    orders = r.orders;
    const nos = new Set(orders.map((o) => o.no));
    if (!first && knownNos) {
      const fresh = orders.filter((o) => !knownNos.has(o.no) && !o.test);
      if (fresh.length) toast(`New WhatsApp order #${fresh[0].no} from ${fresh[0].cust}`);
      fresh.forEach((o) => { o.fresh = true; });
    }
    knownNos = nos;
    if (!orders.some((o) => o.no === sel)) sel = orders[0] ? orders[0].no : null;
    renderOrders();
  } catch (err) { if (first) toast(err.message); }
}
function renderOrders() {
  const today = orders.filter((o) => !o.test && new Date(o.createdAt).toDateString() === new Date().toDateString());
  $('stats').innerHTML = [['New orders', orders.filter((o) => o.status === 'New').length], ['Packed, waiting', orders.filter((o) => o.status === 'Packed').length], ['Out or ready', orders.filter((o) => /Out|Ready/.test(o.status)).length], ["Today's sales", inr(today.reduce((t, o) => t + total(o.items), 0))]]
    .map(([l, v]) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`).join('');
  $('olist').innerHTML = orders.length ? orders.map((o) => `<button class="oitem${o.no === sel ? ' sel' : ''}${o.fresh ? ' fresh' : ''}" data-no="${o.no}"><span class="on">#${o.no} · ${esc(o.cust)}</span><span class="pill" data-t="${o.test ? 'test' : tone(o.status)}">${o.test ? 'Test' : esc(o.status)}</span><span class="om">${esc(shortTime(o.createdAt))} · ${o.items.length} items · ${esc(o.pay)}</span><b class="ot">${inr(total(o.items))}</b></button>`).join('')
    : '<p class="muted" style="padding:16px">No orders yet. When customers order on WhatsApp they appear here. Try it on the Test the bot tab.</p>';
  orders.forEach((o) => { o.fresh = false; });
  renderDetail();
}
function renderDetail() {
  const o = orders.find((x) => x.no === sel), d = $('odet');
  if (!o) { d.innerHTML = '<p class="muted">Select an order to see its packing list.</p>'; return; }
  const chk = picked.get(o.no) || new Set();
  const fl = FLOW[o.mode] || FLOW.Pickup, nx = fl[fl.indexOf(o.status) + 1];
  const open = Date.parse(o.lastMsgAt) + 24 * H > Date.now();
  const done = !nx || o.status === 'Cancelled';
  d.innerHTML = `<div class="dh2"><h3>Order #${o.no}</h3><span class="pill" data-t="${tone(o.status)}">${esc(o.status)}</span></div>
   <div class="cust"><b>${esc(o.cust)}${o.test ? ' (test order)' : ''}</b>${o.test ? '' : `<span>+${esc(o.phone)}</span>`}<span>${esc(o.mode === 'Pickup' ? 'Will pick up from the store' : o.addr)}</span><span>${esc(o.pay)} · Received ${esc(shortTime(o.createdAt))}</span></div>
   ${o.test ? '<p class="win">Test order from the Test the bot tab. Status changes are not sent to anyone.</p>' : `<p class="win${open ? '' : ' closed'}">${open ? `WhatsApp reply window open until ${esc(when(Date.parse(o.lastMsgAt) + 24 * H))}. Status updates go to the customer.` : '24-hour reply window closed. WhatsApp only allows approved template messages now, so the customer may not get status updates.'}</p>`}
   <div class="said"><span>Customer sent on WhatsApp</span>${(o.said.length ? o.said : ['(chose from buttons only)']).map((s) => `<p>${esc(s)}</p>`).join('')}</div>
   <div class="ph"><b>Packing list</b><span>${chk.size} of ${o.items.length} picked</span></div>
   ${o.items.map((it, k) => `<label class="pi${chk.has(k) ? ' ck' : ''}" style="grid-template-columns:auto auto minmax(0,1fr) auto"><input type="checkbox" data-k="${k}"${chk.has(k) ? ' checked' : ''}><span class="pq">${it.qty} ×</span><span class="pn">${esc(it.name || it.id)}<small>${esc(it.label || '')} · ${inr(it.price)} each</small></span><span class="pa">${inr(it.qty * it.price)}</span></label>`).join('')}
   <div class="tot"><span>Total to collect</span><b>${inr(total(o.items))}</b></div>
   <div class="acts">${done ? `<span class="muted" style="align-self:center">${o.status === 'Cancelled' ? 'Order cancelled.' : 'Order complete.'}</span>` : `<button class="pri" data-st="${esc(nx)}">Mark as ${esc(nx.toLowerCase())}</button>`}<button id="cpy">Copy packing list</button>${done ? '' : '<button class="warnbtn" data-st="Cancelled">Cancel order</button>'}</div>`;
}
$('olist').addEventListener('click', (e) => { const b = e.target.closest('.oitem'); if (!b) return; sel = +b.dataset.no; renderOrders(); });
$('odet').addEventListener('change', (e) => {
  const k = e.target.dataset.k; if (k == null) return;
  const set = picked.get(sel) || new Set(); picked.set(sel, set);
  set.has(+k) ? set.delete(+k) : set.add(+k);
  renderDetail();
});
$('odet').addEventListener('click', async (e) => {
  const o = orders.find((x) => x.no === sel); if (!o) return;
  const st = e.target.dataset.st;
  if (st) {
    if (st === 'Cancelled' && !e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again to cancel'; return; }
    e.target.disabled = true;
    try {
      const r = await api(`/api/orders/${o.no}/status`, { body: { status: st } });
      Object.assign(o, r.order);
      if (st === 'Packed') picked.set(o.no, new Set(o.items.map((_, k) => k)));
      toast(o.test ? 'Status saved (test order, nothing sent)' : r.sent ? `WhatsApp update sent to ${o.cust}` : r.error ? `Saved, but WhatsApp did not send: ${r.error}` : 'Status saved. WhatsApp is not connected, so nothing was sent.');
    } catch (err) { toast(err.message); }
    renderOrders();
    return;
  }
  if (e.target.id === 'cpy') {
    const txt = `Order #${o.no} · ${o.cust} · ${o.mode} · ${o.pay}\n` + o.items.map((it) => `${it.qty} × ${it.name} (${it.label})`).join('\n') + `\nTotal ${inr(total(o.items))}`;
    try { await navigator.clipboard.writeText(txt); toast('Packing list copied'); } catch (_) { toast('Copying is blocked here'); }
  }
});

/* ---------- questions the bot passed to the store ---------- */
let questions = [];
async function loadQuestions() {
  try { questions = (await api('/api/questions')).questions; } catch (_) { return; }
  const open = questions.filter((x) => !x.done && !x.test).length;
  $('qBadge').hidden = !open; $('qBadge').textContent = open;
  if (tab === 'questions' && !document.activeElement.closest('#qList')) renderQuestions();
}
function renderQuestions() {
  $('qList').innerHTML = questions.length ? questions.map((x) => `<div class="qcard${x.done ? ' done' : ''}" data-q="${x.id}">
    <div class="qhead"><span><b>${esc(x.cust || 'Customer')}</b>${x.test ? ' <span class="pill" data-t="test">Test</span>' : ` · +${esc(x.phone)}`}</span><span>${esc(shortTime(x.createdAt))}${x.done ? ' · Done' : ''}</span></div>
    <p class="qtext">${esc(x.text)}</p>
    ${x.answer ? `<div class="qbot">Bot replied: ${fmt(x.answer)}</div>` : ''}
    ${x.reply ? `<div class="qyou">You replied: ${fmt(x.reply)}</div>` : ''}
    ${x.done ? `<div class="qreply"><button data-undo="${x.id}">Move back to open</button></div>` : `<div class="qreply"><textarea placeholder="Type your reply to the customer" aria-label="Reply" maxlength="2000"></textarea><button class="pri" data-send="${x.id}">Send reply</button><button data-done="${x.id}">Mark done</button></div>`}
  </div>`).join('') : '<p class="muted">No questions yet. When the bot can\'t answer something from your store information, it appears here.</p>';
}
$('qList').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.send || b.dataset.done || b.dataset.undo;
  if (!id) return;
  b.disabled = true;
  try {
    if (b.dataset.send) {
      const txt = b.parentElement.querySelector('textarea').value.trim();
      if (!txt) { toast('Type a reply first'); b.disabled = false; return; }
      const r = await api(`/api/questions/${id}/reply`, { body: { text: txt } });
      if (r.error) { toast('WhatsApp did not send: ' + r.error); b.disabled = false; return; }
      toast(r.test ? 'Saved (test question, nothing sent)' : r.sent ? 'Reply sent on WhatsApp' : 'Saved. WhatsApp is not connected, so nothing was sent.');
    } else {
      await api('/api/questions/' + id, { body: { done: !b.dataset.undo } });
    }
    document.activeElement.blur();
    await loadQuestions(); renderQuestions();
  } catch (err) { toast(err.message); b.disabled = false; }
});

/* ---------- store information (fact sheet) ---------- */
function renderFacts() {
  $('facts').value = storeInfo.facts || '';
  $('factsMsg').textContent = '';
  countFacts();
}
const countFacts = () => { $('factsCount').textContent = `${$('facts').value.length} / 6000 characters`; };
$('facts').addEventListener('input', () => { countFacts(); $('factsMsg').textContent = ''; });
$('factsF').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('factsSave').disabled = true; $('factsMsg').className = 'err';
  try {
    const r = await api('/api/store/facts', { method: 'PUT', body: { facts: $('facts').value } });
    storeInfo.facts = r.facts;
    $('factsMsg').className = 'err ok'; $('factsMsg').textContent = 'Saved. The bot uses this from the next message.';
  } catch (err) { $('factsMsg').textContent = err.message; }
  $('factsSave').disabled = false;
});

/* ---------- products ---------- */
let products = [];
async function loadProducts() {
  try { products = (await api('/api/products')).products; } catch (err) { toast(err.message); }
  renderProducts();
}
function renderProducts() {
  const q = $('psearch').value.toLowerCase().trim();
  const list = products.filter((p) => !q || (p.name + ' ' + p.brand + ' ' + p.aliases + ' ' + p.category).toLowerCase().includes(q));
  const out = products.filter((p) => !p.inStock).length;
  $('pcount').textContent = products.length ? `${products.length} product${products.length === 1 ? '' : 's'}${out ? ` · ${out} out of stock` : ''}${q ? ` · ${list.length} shown` : ''}` : '';
  $('pEmpty').hidden = products.length > 0;
  renderCatBar();
  $('ptbody').innerHTML = list.map((p) => `<tr>
    <td class="ptd">${p.image ? `<img class="thumb" src="${esc(CFG.serverUrl + p.image)}" alt="" loading="lazy">` : `<span class="nothumb" title="No photo">${esc(p.name.slice(0, 1))}</span>`}</td>
    <td class="pname"><b>${esc(p.name)}</b>${p.brand ? `<small>${esc(p.brand)}</small>` : ''}</td>
    <td>${esc(p.label)}</td><td>${esc(p.category)}</td>
    <td class="al">${esc(p.aliases.split(' ').slice(0, 6).join(', '))}</td>
    <td class="num">${inr(p.price)}</td>
    <td><label class="sw"><input type="checkbox" data-stock="${p.id}"${p.inStock ? ' checked' : ''}><span>${p.inStock ? 'In stock' : 'Out of stock'}</span></label></td>
    <td><button class="rowbtn" data-pedit="${p.id}">Edit</button></td></tr>`).join('');
}
$('psearch').addEventListener('input', renderProducts);
$('ptbody').addEventListener('change', async (e) => {
  const p = products.find((x) => String(x.id) === e.target.dataset.stock); if (!p) return;
  const want = e.target.checked;
  try { const r = await api('/api/products/' + p.id, { method: 'PUT', body: { inStock: want } }); Object.assign(p, r.product); toast(`${p.name} is ${want ? 'in stock' : 'out of stock'} for WhatsApp customers`); }
  catch (err) { toast(err.message); }
  renderProducts();
});
$('ptbody').addEventListener('click', (e) => { const b = e.target.closest('[data-pedit]'); if (b) productDialog(products.find((x) => String(x.id) === b.dataset.pedit)); });
$('addProd').addEventListener('click', () => productDialog(null));
function productDialog(p) {
  const cats = [...new Set(products.map((x) => x.category))].sort();
  const v = p || { name: '', brand: '', sizeValue: '', sizeUnit: 'g', label: '', price: '', category: '', aliases: '', inStock: true };
  dialog(p ? 'Edit product' : 'Add product', `<form id="prodF">
    <div class="photo"><div class="pv" id="pPrev">${p && p.image ? `<img src="${esc(CFG.serverUrl + p.image)}" alt="">` : '<span>No photo</span>'}</div>
     <div class="pacts"><label class="filebtn">${p && p.image ? 'Change photo' : 'Add photo'}<input type="file" id="pFile" accept="image/*"></label>${p && p.image ? '<button type="button" id="pRm" class="rowbtn">Remove photo</button>' : ''}
     <small>Needed for the WhatsApp catalog. A square photo on a plain background, at least 500 × 500, looks best.</small></div></div>
    <label>Product name<input name="name" required maxlength="80" value="${esc(v.name)}" placeholder="Amul Gold Milk"></label>
    <div class="two"><label>Brand<input name="brand" maxlength="60" value="${esc(v.brand)}"></label>
    <label>Price (₹)<input name="price" type="number" min="0" step="0.01" required value="${esc(v.price)}"></label></div>
    <div class="two"><label>Pack size<input name="sizeValue" type="number" min="0" step="any" value="${esc(v.sizeValue)}" placeholder="1000"></label>
    <label>Unit<select name="sizeUnit"><option value="g"${v.sizeUnit === 'g' ? ' selected' : ''}>grams (g)</option><option value="ml"${v.sizeUnit === 'ml' ? ' selected' : ''}>millilitres (ml)</option><option value="pc"${v.sizeUnit === 'pc' ? ' selected' : ''}>pieces</option></select></label></div>
    <div class="two"><label>Size shown to customers<input name="label" maxlength="30" value="${esc(v.label)}" placeholder="Filled in from the pack size"></label>
    <label>Category<input name="category" maxlength="40" list="catList" value="${esc(v.category)}" placeholder="Dairy"><datalist id="catList">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label></div>
    <label>Words customers use for it<textarea name="aliases" maxlength="300" placeholder="milk doodh dudh full cream">${esc(v.aliases)}</textarea><small>Other names, Hindi or local words and common misspellings, separated by spaces. The bot uses these to understand messages.</small></label>
    <label class="check"><input type="checkbox" name="inStock"${v.inStock ? ' checked' : ''}> In stock</label>
    ${p ? `<p class="muted small">WhatsApp catalog ID: ${esc(p.code)}</p>` : ''}
    <p class="err" id="pfErr"></p>
    <div class="dbtns">${p ? '<button type="button" id="pDel" class="warnbtn" style="margin-right:auto">Delete</button>' : ''}<button type="button" data-close>Cancel</button><button class="pri">${p ? 'Save' : 'Add product'}</button></div></form>`, (b) => {
    const f = b.querySelector('form');
    let photo = null; // a new photo waiting to be uploaded with Save
    b.querySelector('#pFile').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        photo = await resizePhoto(file);
        b.querySelector('#pPrev').innerHTML = `<img src="${photo.data}" alt="">`;
        b.querySelector('#pfErr').textContent = photo.small ? 'This photo is small; Meta may reject it from the catalog. Use one at least 500 × 500 if you can.' : '';
      } catch (err) { b.querySelector('#pfErr').textContent = err.message; }
    });
    const rm = b.querySelector('#pRm');
    if (rm) rm.addEventListener('click', async () => {
      try { await api(`/api/products/${p.id}/image`, { method: 'DELETE' }); b.querySelector('#pPrev').innerHTML = '<span>No photo</span>'; rm.remove(); photo = null; toast('Photo removed'); loadProducts(); }
      catch (err) { b.querySelector('#pfErr').textContent = err.message; }
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f).entries());
      d.inStock = f.inStock.checked;
      if (p && (String(d.sizeValue) !== String(p.sizeValue) || d.sizeUnit !== p.sizeUnit) && d.label === p.label) d.label = '';
      f.querySelector('.pri').disabled = true;
      try {
        const r = p ? await api('/api/products/' + p.id, { method: 'PUT', body: d }) : await api('/api/products', { body: d });
        if (photo) await api(`/api/products/${r.product.id}/image`, { body: { data: photo.data } });
        closeDialog(); toast(p ? 'Saved' : `Added ${r.product.name}`); loadProducts();
      } catch (err) { b.querySelector('#pfErr').textContent = err.message; f.querySelector('.pri').disabled = false; }
    });
    const del = b.querySelector('#pDel');
    if (del) del.addEventListener('click', async () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Tap again to delete'; return; }
      try { await api('/api/products/' + p.id, { method: 'DELETE' }); closeDialog(); toast('Deleted ' + p.name); loadProducts(); } catch (err) { b.querySelector('#pfErr').textContent = err.message; }
    });
  });
}
// Shrinks a photo on the device (max 1000 px, JPEG) before it is uploaded.
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let data = c.toDataURL('image/jpeg', 0.85);
      if (data.length > 1.1e6) data = c.toDataURL('image/jpeg', 0.7);
      resolve({ data, small: Math.min(img.width, img.height) < 500 });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be opened as a photo.')); };
    img.src = url;
  });
}

/* ---------- WhatsApp catalog setup ---------- */
function renderCatBar() {
  if (!storeInfo || !products.length) { $('catBar').hidden = true; return; }
  const withPhoto = products.filter((p) => p.image).length;
  $('catBar').hidden = false;
  $('catBar').innerHTML = `<span><b>WhatsApp catalog:</b> ${withPhoto} of ${products.length} products have photos (only those appear). ${storeInfo.catalogId ? `Connected to catalog ${esc(storeInfo.catalogId)}.` : 'Not connected yet.'}</span><button class="rowbtn" id="catSetup">${storeInfo.catalogId ? 'Catalog settings' : 'Set up catalog'}</button>`;
}
$('catBar').addEventListener('click', (e) => { if (e.target.id === 'catSetup') catalogDialog(); });
function catalogDialog() {
  const feed = CFG.serverUrl + storeInfo.feedPath;
  dialog('WhatsApp catalog', `<p>Customers tap <b>View catalog</b> in WhatsApp, browse your products with photos, add them to a cart and send it. Set it up once in Meta; after that Store Desk keeps it up to date.</p>
   <ol class="steps">
    <li>Add photos to your products here. Only products with a photo go into the catalog.</li>
    <li>Open <a href="https://business.facebook.com/commerce" target="_blank" rel="noopener">Meta Commerce Manager</a>, choose <b>Add catalog</b> → <b>E-commerce</b> → upload product info, and name it after the store.</li>
    <li>In the new catalog: <b>Catalog → Data sources → Add items → Data feed</b>, choose <b>Use a URL</b>, paste the link below and set the schedule to <b>Hourly</b>.
      <div class="feedrow"><input readonly id="feedUrl" value="${esc(feed)}" aria-label="Feed link"><button type="button" class="rowbtn" id="cpyFeed">Copy</button></div>
      <small class="muted">Keep this link private: it lists your products and prices.</small></li>
    <li>Copy the <b>catalog ID</b> (under the catalog name) and paste it here:
      <div class="feedrow"><input id="catId" inputmode="numeric" placeholder="e.g. 1234567890123456" value="${esc(storeInfo.catalogId)}"><button type="button" class="pri" id="catSave">Save</button></div></li>
    <li>In <a href="https://business.facebook.com/wa/manage/" target="_blank" rel="noopener">WhatsApp Manager</a> → <b>Account tools → Catalog</b>, pick this catalog and <b>Connect</b>. Turn on <b>Show catalog</b> and <b>Add to cart</b>.</li>
   </ol>
   <p class="muted small">Meta renames menus from time to time; look for these words. Try it first on the Test the bot tab: it shows the catalog with your photos.</p>
   <p class="err" id="catErr"></p>
   <div class="dbtns"><button type="button" class="pri" data-close>Done</button></div>`, (b) => {
    b.querySelector('#cpyFeed').addEventListener('click', async () => { try { await navigator.clipboard.writeText(feed); toast('Feed link copied'); } catch (_) { b.querySelector('#feedUrl').select(); toast('Press Cmd/Ctrl + C to copy'); } });
    b.querySelector('#catSave').addEventListener('click', async () => {
      try { const r = await api('/api/store/catalog', { method: 'PUT', body: { catalogId: b.querySelector('#catId').value } }); storeInfo.catalogId = r.catalogId; renderCatBar(); toast(r.catalogId ? 'Catalog ID saved' : 'Catalog disconnected'); }
      catch (err) { b.querySelector('#catErr').textContent = err.message; }
    });
  });
}

$('addSample').addEventListener('click', async () => {
  try { const r = await api('/api/products/sample', { body: {} }); toast(`Added ${r.added} sample products. Edit prices to match your store.`); loadProducts(); } catch (err) { toast(err.message); }
});

/* CSV import: name, brand, size, unit, label, price, category, aliases, in_stock, code */
const TEMPLATE = 'name,brand,size,unit,label,price,category,aliases,in_stock,code\nAmul Gold Milk,Amul,1000,ml,1 L,68,Dairy,milk doodh dudh full cream,yes,\nTata Salt,Tata,1000,g,1 kg,28,Staples,salt namak,yes,\n';
$('csvTpl').href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE);
function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
$('csvIn').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const rows = parseCSV((await file.text()).replace(/^﻿/, ''));
  if (rows.length < 2) { toast('That file has no product rows.'); return; }
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, '_'));
  const col = (r, ...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return (r[i] || '').trim(); } return ''; };
  if (head.indexOf('name') < 0 || head.indexOf('price') < 0) { toast('The first row must name the columns, including name and price. Download the CSV template.'); return; }
  const list = rows.slice(1).map((r) => ({
    name: col(r, 'name', 'product'), brand: col(r, 'brand'), sizeValue: col(r, 'size', 'size_value', 'pack_size'), sizeUnit: col(r, 'unit', 'size_unit').toLowerCase().replace(/^(gm|gms|grams?|kg)$/, 'g').replace(/^(l|ltr|litres?|liters?)$/, 'ml').replace(/^(pcs?|pieces?|nos?)$/, 'pc'),
    label: col(r, 'label', 'size_label'), price: col(r, 'price', 'mrp', 'rate'), category: col(r, 'category'), aliases: col(r, 'aliases', 'also_known_as', 'keywords'),
    inStock: !/^(no|n|0|false|out)/i.test(col(r, 'in_stock', 'stock')), code: col(r, 'code', 'id')
  }));
  // A unit given as kg or litre with a small size means kilos/litres: convert to g / ml.
  list.forEach((p, i) => { const u = col(rows[i + 1], 'unit', 'size_unit').toLowerCase(); if (/^(kg|l|ltr|litres?|liters?)$/.test(u) && Number(p.sizeValue) > 0) p.sizeValue = String(Number(p.sizeValue) * 1000); });
  dialog('Import products', `<p>${list.length} product${list.length === 1 ? '' : 's'} found in ${esc(file.name)}. Rows whose <b>code</b> matches an existing product update it; the rest are added.</p><p class="err" id="impErr"></p><div class="dbtns"><button type="button" data-close>Cancel</button><button class="pri" id="impGo">Import</button></div>`, (b) => {
    b.querySelector('#impGo').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try { const r = await api('/api/products/import', { body: { products: list } }); closeDialog(); toast(`Imported: ${r.added} added, ${r.updated} updated`); loadProducts(); }
      catch (err) { b.querySelector('#impErr').textContent = err.message; ev.target.disabled = false; }
    });
  });
});

/* ---------- test chat with the store's bot ---------- */
let chatReady = false, chatBusy = false;
const now = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const scrollChat = () => { $('tMsgs').scrollTop = $('tMsgs').scrollHeight; };
function bubble(side, html) {
  const m = document.createElement('div'); m.className = 'msg ' + side;
  const w = document.createElement('div'); w.className = 'w';
  const b = document.createElement('div'); b.className = 'bub';
  b.innerHTML = html + `<span class="ts">${now()}${side === 'out' ? ' ✓✓' : ''}</span>`;
  w.append(b); m.append(w); $('tMsgs').append(m); scrollChat();
  return w;
}
function renderPayload(p) {
  if (p.type === 'text') { bubble('in', `<div class="tx">${fmt(p.text.body)}</div>`); return; }
  const i = p.interactive;
  if (i.type === 'catalog_message' || i.type === 'product_list') {
    const w = bubble('in', `${i.header ? `<div class="tx"><b>${esc(i.header.text)}</b></div>` : ''}<div class="tx">${fmt(i.body.text)}</div>`);
    const box = document.createElement('div');
    box.className = 'cards';
    box.innerHTML = (i.type === 'catalog_message' ? '<button class="viewcat" data-viewcat>View catalog</button>' : '')
      + `<div class="clist"${i.type === 'catalog_message' ? ' hidden' : ''}>${(p._cards || []).map((c) => `<div class="pcard" data-id="${esc(c.id)}" data-q="0">${c.image ? `<img src="${esc(CFG.serverUrl + c.image)}" alt="" loading="lazy">` : '<span class="nothumb"></span>'}<span class="cn">${esc(c.name)}<small>${esc(c.label)} · ${inr(c.price)}</small></span><span class="qb"><button data-dq="-1" aria-label="One less">−</button><b>0</b><button data-dq="1" aria-label="One more">+</button></span></div>`).join('')}
        <button class="sendcart" data-sendcart disabled>Send to business</button></div>`;
    w.append(box); scrollChat();
    return;
  }
  const w = bubble('in', `<div class="tx">${fmt(i.body.text)}</div>${i.footer ? `<div class="ft">${esc(i.footer.text)}</div>` : ''}`);
  const box = document.createElement('div');
  if (i.type === 'button') {
    box.className = 'ib';
    box.innerHTML = i.action.buttons.map((b) => `<button data-tap="${esc(b.reply.id)}">${esc(b.reply.title)}</button>`).join('');
  } else {
    box.className = 'lrows';
    box.innerHTML = i.action.sections.flatMap((s) => s.rows).map((r) => `<button data-tap="${esc(r.id)}" data-title="${esc(r.title)}"><b>${esc(r.title)}</b>${r.description ? `<small>${esc(r.description)}</small>` : ''}</button>`).join('');
  }
  w.append(box); scrollChat();
}
async function chat(body, shown) {
  if (chatBusy) return;
  chatBusy = true;
  bubble('out', `<div class="tx">${fmt(shown)}</div>`);
  const typing = bubble('in', '<span class="dots"><i></i><i></i><i></i></span>');
  try {
    const r = await api('/api/bot-test', { body });
    typing.closest('.msg').remove();
    r.messages.forEach(renderPayload);
    if (r.messages.some((m) => m.type === 'text' && /#\d{4,}/.test(m.text.body) && /\*/.test(m.text.body)) && /^pay:/.test(body.tap || '')) toast('Test order placed. It is on the Orders tab, marked Test.');
    loadQuestions();
  } catch (err) { typing.closest('.msg').remove(); bubble('in', `<div class="tx">${esc(err.message)}</div>`); }
  chatBusy = false;
}
$('tMsgs').addEventListener('click', (e) => {
  // The WhatsApp catalog, simulated: View catalog, + / -, Send to business.
  const t = e.target.closest('button');
  if (t && t.dataset.viewcat !== undefined) { t.nextElementSibling.hidden = !t.nextElementSibling.hidden; scrollChat(); return; }
  if (t && t.dataset.dq) {
    const card = t.closest('.pcard'), q = Math.max(0, Math.min(99, Number(card.dataset.q) + Number(t.dataset.dq)));
    card.dataset.q = q; card.querySelector('.qb b').textContent = q;
    const n = [...card.parentElement.querySelectorAll('.pcard')].reduce((s, c) => s + Number(c.dataset.q), 0);
    const send = card.parentElement.querySelector('[data-sendcart]');
    send.disabled = !n; send.textContent = n ? `Send to business · ${n} item${n > 1 ? 's' : ''}` : 'Send to business';
    return;
  }
  if (t && t.dataset.sendcart !== undefined && !chatBusy) {
    const items = [...t.parentElement.querySelectorAll('.pcard')].filter((c) => Number(c.dataset.q) > 0).map((c) => ({ id: c.dataset.id, qty: Number(c.dataset.q) }));
    t.closest('.cards').querySelectorAll('button').forEach((x) => { x.disabled = true; });
    chat({ order: items }, `🛒 ${items.reduce((s, x) => s + x.qty, 0)} items sent from the catalog`);
    return;
  }
  const b = e.target.closest('button[data-tap]'); if (!b || chatBusy) return;
  b.parentElement.querySelectorAll('button').forEach((x) => { x.disabled = true; });
  chat({ tap: b.dataset.tap }, b.dataset.title || b.textContent);
});
$('tComp').addEventListener('submit', (e) => { e.preventDefault(); const v = $('tInp').value.trim(); if (!v) return; $('tInp').value = ''; chat({ text: v }, v); });
$('tTries').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) chat({ text: b.textContent }, b.textContent); });
$('tReset').addEventListener('click', async () => { try { await api('/api/bot-test', { body: { reset: true } }); } catch (_) { /* ignore */ } $('tMsgs').innerHTML = ''; chatReady = false; openChat(); });
async function openChat() {
  if (!products.length) { try { products = (await api('/api/products')).products; } catch (_) { /* ignore */ } }
  const word = (p) => (p.aliases.split(' ').find((w) => w.length > 2) || p.name.split(' ')[0]).toLowerCase();
  const inStock = products.filter((p) => p.inStock);
  const tries = ['hi'];
  if (inStock.length >= 2) tries.push(`2 ${word(inStock[0])}, 1 ${word(inStock[Math.floor(inStock.length / 2)])}`);
  if (inStock.length >= 3) tries.push(`${word(inStock[inStock.length - 1])} and ${word(inStock[1])}`);
  if (storeInfo.ai) tries.push('Do you deliver on Sunday?', 'कल सुबह 2 किलो चीनी भेज देना');
  tries.push('same as last time', 'cart');
  $('tTries').innerHTML = tries.map((t) => `<button>${esc(t)}</button>`).join('');
  if (!chatReady) {
    chatReady = true;
    bubble('in', `<div class="tx">${products.length ? 'Send a shopping list the way a customer would, for example one of the suggestions.' : 'Add some products first (Products tab), then send a shopping list here.'}</div>`);
  }
}

/* ---------- design tab: images made by Claude from a description ---------- */
const IDEAS = ['Diwali offer: 10% off on all dry fruits till Sunday', 'We now deliver to HSR Layout. Order on WhatsApp!', 'Fresh vegetables every morning from 7 am', 'हमारी दुकान अब रविवार को भी खुली है', 'Free home delivery on orders above ₹500'];
let design = null;
const designs = [];
const SIZES = { square: [1080, 1080], story: [1080, 1920], poster: [1240, 1754], banner: [1600, 900] };
const svgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
function openDesign() {
  const phone = storeInfo.store.displayPhone;
  $('desQr').disabled = !phone;
  if (!phone) $('desQr').checked = false;
  $('desQrL').textContent = phone ? `Add a QR code to order on WhatsApp (${phone})` : 'QR code: ask your administrator to add the store\'s phone number';
  $('desIdeas').innerHTML = IDEAS.map((t) => `<button type="button">${esc(t)}</button>`).join('');
  if (!storeInfo.ai) $('desErr').textContent = 'The design tool needs the AI to be switched on in the server.';
}
$('desIdeas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { $('desPrompt').value = b.textContent; $('desPrompt').focus(); } });
async function makeDesign(prompt, previous) {
  const btns = [$('desGo'), ...$('desTools').querySelectorAll('button')];
  btns.forEach((b) => { b.disabled = true; });
  $('desErr').className = 'err'; $('desErr').textContent = '';
  const started = Date.now();
  const label = $('desGo').textContent;
  const tick = setInterval(() => { $('desGo').textContent = `Designing… ${Math.round((Date.now() - started) / 1000)} s`; }, 1000);
  $('desPrev').classList.add('busy');
  try {
    const format = previous ? design.format : $('desSize').value;
    const r = await api('/api/design', { body: { prompt, format, qr: $('desQr').checked, useProducts: $('desProd').checked, previous }, timeout: 180000 });
    design = Object.assign(r, { prompt: previous ? design.prompt + ' · ' + prompt : prompt, format });
    designs.unshift(design);
    if (designs.length > 8) designs.pop();
    renderDesign();
  } catch (err) { $('desErr').textContent = err.message; }
  clearInterval(tick);
  $('desGo').textContent = label;
  $('desPrev').classList.remove('busy');
  btns.forEach((b) => { b.disabled = false; });
}
function renderDesign() {
  if (!design) return;
  $('desPrev').innerHTML = `<img src="${svgUrl(design.image)}" alt="Design: ${esc(design.prompt)}" style="aspect-ratio:${design.width}/${design.height}">`;
  $('desTools').hidden = false;
  $('desCap').textContent = design.caption || '';
  $('desHist').innerHTML = designs.length > 1 ? '<p class="muted small">Earlier versions (this visit)</p>' + designs.map((d, i) => `<button type="button" data-h="${i}" class="${d === design ? 'on' : ''}" title="${esc(d.prompt)}"><img src="${svgUrl(d.image)}" alt=""></button>`).join('') : '';
}
$('desHist').addEventListener('click', (e) => { const b = e.target.closest('[data-h]'); if (b) { design = designs[Number(b.dataset.h)]; renderDesign(); } });
$('desF').addEventListener('submit', (e) => { e.preventDefault(); const p = $('desPrompt').value.trim(); if (!p) { $('desErr').textContent = 'Describe what you want to make first.'; return; } makeDesign(p); });
$('desEditF').addEventListener('submit', (e) => { e.preventDefault(); const t = $('desEdit').value.trim(); if (!t || !design) return; $('desEdit').value = ''; makeDesign(t, design.svg); });
$('desAgain').addEventListener('click', () => { if (design) makeDesign(design.prompt.split(' · ')[0] + ' (make a different layout and colours from before)'); });
// Draws the design onto a canvas: the full image as PNG, or a square crop for product photos.
function drawDesign(d, square) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      if (square) {
        const s = Math.min(d.width, d.height), k = 1000 / s;
        c.width = c.height = 1000;
        c.getContext('2d').drawImage(img, (d.width - s) / 2, (d.height - s) / 2, s, s, 0, 0, s * k, s * k);
        resolve(c.toDataURL('image/jpeg', 0.88));
      } else {
        c.width = d.width; c.height = d.height;
        c.getContext('2d').drawImage(img, 0, 0, d.width, d.height);
        resolve(c.toDataURL('image/png'));
      }
    };
    img.onerror = () => reject(new Error('The design could not be turned into an image.'));
    img.src = svgUrl(d.image);
  });
}
$('desDl').addEventListener('click', async () => {
  try {
    const url = await drawDesign(design, false);
    const a = document.createElement('a');
    a.href = url; a.download = (storeInfo.store.name + ' ' + design.prompt).replace(/[^\w\u0900-\u0DFF]+/g, '-').slice(0, 60) + '.png';
    document.body.append(a); a.click(); a.remove();
  } catch (err) { toast(err.message); }
});
$('desUse').addEventListener('click', async () => {
  if (!products.length) { try { products = (await api('/api/products')).products; } catch (_) { /* ignore */ } }
  if (!products.length) { toast('Add products first'); return; }
  dialog('Use as a product photo', `<p>The middle square of this design becomes the photo for:</p>
    <label>Product<select id="useProd">${products.map((p) => `<option value="${p.id}">${esc(p.name)} ${esc(p.label)}${p.image ? ' (replaces its photo)' : ''}</option>`).join('')}</select></label>
    <p class="err" id="useErr"></p><div class="dbtns"><button type="button" data-close>Cancel</button><button type="button" class="pri" id="useGo">Use photo</button></div>`, (b) => {
    b.querySelector('#useGo').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try {
        const data = await drawDesign(design, true);
        const id = b.querySelector('#useProd').value;
        await api(`/api/products/${id}/image`, { body: { data } });
        closeDialog(); toast('Photo saved to the product'); products = [];
      } catch (err) { b.querySelector('#useErr').textContent = err.message; ev.target.disabled = false; }
    });
  });
});
$('desCapCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('desCap').textContent); toast('Message copied'); } catch (_) { toast('Select the text to copy it'); } });

/* ---------- settings ---------- */
function renderSettings() {
  const s = storeInfo.store;
  const rows = [['Store', s.name], ['Phone shown', s.displayPhone || '—'], ['WhatsApp bot', storeInfo.whatsappConnected ? 'Live' : s.waPhoneId ? 'Number added; the server is not sending yet' : 'Not connected yet'], ['Reading messages', storeInfo.ai ? 'Claude AI' : 'Built-in matcher'], ['Your login', me.email]];
  $('storeInfo').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}
$('pwF').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('pwMsg').className = 'err'; $('pwMsg').textContent = '';
  try {
    await api('/auth/password', { body: { current: $('pwCur').value, next: $('pwNew').value } });
    $('pwCur').value = ''; $('pwNew').value = '';
    $('pwMsg').className = 'err ok'; $('pwMsg').textContent = 'Password changed.';
  } catch (err) { $('pwMsg').textContent = err.message; }
});

/* ---------- start ---------- */
if (!CFG.serverUrl) { show('vLogin'); $('lErr').textContent = 'No server address set in js/config.js.'; }
else if (token) start().catch((err) => signedOut(/log in/i.test(err.message) ? '' : err.message));
else show('vLogin');
}
