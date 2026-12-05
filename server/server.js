/*
  WhatsApp Store Ordering: server for many stores.

  Roles
  - Super admin: creates stores, gives each store owner a login, connects each store's WhatsApp number.
  - Store owner: manages their own products and orders; their WhatsApp bot uses their products.

  Routes
  - POST /auth/login, POST /auth/logout, GET /auth/me, POST /auth/password
  - GET /admin/stores, POST /admin/stores, PUT /admin/stores/:id, POST /admin/stores/:id/password   (super admin)
  - GET /api/store, PUT /api/store/facts, GET /api/questions, POST /api/questions/:id(/reply),
    GET/POST /api/products, PUT/DELETE /api/products/:id, POST /api/products/import,
    POST /api/products/sample, GET /api/orders, POST /api/orders/:no/status, POST /api/bot-test       (store owner;
    a super admin passes X-Store-Id)
  - GET/POST /webhook     Meta sends every store's WhatsApp messages here; routed by phone number ID
  - POST /twilio/whatsapp Twilio (WhatsApp Sandbox) messages; the store whose WhatsApp number ID is the Twilio number
  - POST /demo/parse      the public demo page's AI
  - GET /health

  Needs Node.js 18+. Start: cd server, npm install, npm start. Settings: server/.env (see .env.example).
*/
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ---------- settings ---------- */
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
}
const cleanKey = (process.env.ANTHROPIC_API_KEY || '').replace(/\s+/g, '').replace(/^["']+|["']+$/g, '');
if (cleanKey) process.env.ANTHROPIC_API_KEY = cleanKey;

const PORT = Number(process.env.PORT || 8787);
const WA_TOKEN = process.env.WA_TOKEN || '';
// Twilio (an easy WhatsApp route for demos: the Twilio WhatsApp Sandbox).
const TWILIO_SID = (process.env.TWILIO_ACCOUNT_SID || '').trim();
const TWILIO_TOKEN = (process.env.TWILIO_AUTH_TOKEN || '').trim();
const TWILIO_NUMBER = (process.env.TWILIO_WHATSAPP_NUMBER || '+14155238886').replace(/[^\d+]/g, '');
const TWILIO_READY = Boolean(TWILIO_SID && TWILIO_TOKEN);
const TWILIO_ID = TWILIO_NUMBER.replace(/\D/g, ''); // what a store's "WhatsApp number ID" holds when it uses Twilio
const WA_API_VERSION = process.env.WA_API_VERSION || 'v21.0';
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN || '';
const APP_SECRET = process.env.WA_APP_SECRET || '';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*';
const DRY_RUN = process.env.DRY_RUN === '1';
const AI_READY = Boolean(cleanKey);
// The Design tab (Claude-made images) is off unless DESIGN_ENABLED=1 is set on the server.
const DESIGN_ON = process.env.DESIGN_ENABLED === '1';

const core = require('../shared/store-core.js');
const db = require('./db');
const auth = require('./auth');
const ai = require('./ai-parse');
const { converse, statusText } = require('./bot');
const { q } = db;

const mask = (phone) => String(phone).slice(0, -4) + '****';
const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------- products ---------- */
const productOut = (r) => ({
  id: r.id, code: r.code, name: r.name, brand: r.brand, sizeValue: Number(r.size_value), sizeUnit: r.size_unit,
  label: r.label, price: Number(r.price), category: r.category, aliases: r.aliases, inStock: r.in_stock,
  imageVer: Number(r.image_ver) || 0, image: r.image_ver ? `/img/${r.store_id}/${r.code}.jpg?v=${r.image_ver}` : ''
});
const str = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

// Checks a product from the dashboard. Returns { value } or { error }.
function cleanProduct(input, existing) {
  const x = Object.assign({}, existing || {}, input || {});
  const name = str(x.name, 80);
  if (!name) return { error: 'Product name is required.' };
  const price = Number(x.price);
  if (!(price >= 0 && price <= 1e6)) return { error: `Price for "${name}" must be a number between 0 and 10,00,000.` };
  const sizeUnit = ['g', 'ml', 'pc'].includes(x.sizeUnit) ? x.sizeUnit : 'pc';
  const sizeValue = Number(x.sizeValue) > 0 ? Math.min(Number(x.sizeValue), 1e7) : 1;
  const label = str(x.label, 30) || core.sizeLabel(sizeValue, sizeUnit);
  const code = str(x.code, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return {
    value: {
      code, name, brand: str(x.brand, 60), sizeValue, sizeUnit, label, price: Math.round(price * 100) / 100,
      category: str(x.category, 40) || 'Other', aliases: str(x.aliases, 300).toLowerCase(), inStock: x.inStock !== false && x.inStock !== 'false'
    }
  };
}
const MAX_PRODUCTS = 3000;

// Each store's catalog is built once and rebuilt when its products change.
const catalogs = new Map();
async function catalog(storeId) {
  if (!catalogs.has(storeId)) {
    const r = await q('SELECT * FROM products WHERE store_id = $1 ORDER BY category, name, id', [storeId]);
    catalogs.set(storeId, core.build(r.rows.map(productOut)));
  }
  return catalogs.get(storeId);
}
const dropCatalog = (storeId) => catalogs.delete(storeId);

async function insertProduct(client, storeId, p, taken) {
  let code = p.code;
  if (!code || taken.has(code)) code = core.makeCode(p.name, p.label, taken);
  taken.add(code);
  const r = await client.query(
    `INSERT INTO products (store_id, code, name, brand, size_value, size_unit, label, price, category, aliases, in_stock)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [storeId, code, p.name, p.brand, p.sizeValue, p.sizeUnit, p.label, p.price, p.category, p.aliases, p.inStock]);
  return r.rows[0];
}
async function takenCodes(client, storeId) {
  const r = await client.query('SELECT code FROM products WHERE store_id = $1', [storeId]);
  return new Set(r.rows.map((x) => x.code));
}

/* ---------- stores ---------- */
const storeOut = (s) => ({ id: s.id, name: s.name, displayPhone: s.display_phone, waPhoneId: s.wa_phone_id || '', active: s.active, createdAt: s.created_at });
// Each store's product feed has a private key in its address, so only Meta (given the link) reads it.
async function feedKey(store) {
  if (store.feed_key) return store.feed_key;
  const key = crypto.randomBytes(12).toString('hex');
  await q("UPDATE stores SET feed_key = $2 WHERE id = $1 AND feed_key = ''", [store.id, key]);
  const r = await q('SELECT feed_key FROM stores WHERE id = $1', [store.id]);
  store.feed_key = r.rows[0].feed_key;
  return store.feed_key;
}
// This server's public address, for links Meta follows (photos, product pages).
function baseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}
// One product in Meta's catalog format (used by the feed and by instant updates).
function catalogItem(store, r, base) {
  const name = String(r.name);
  return {
    id: r.code,
    title: name.slice(0, 150),
    description: `${name} ${r.label}${r.brand ? ' · ' + r.brand : ''}`.slice(0, 5000),
    availability: r.in_stock ? 'in stock' : 'out of stock',
    condition: 'new',
    price: `${Number(r.price).toFixed(2)} INR`,
    link: `${base}/p/${store.id}/${encodeURIComponent(r.code)}`,
    image_link: `${base}/img/${store.id}/${encodeURIComponent(r.code)}.jpg?v=${r.image_ver}`,
    brand: (r.brand || store.name).slice(0, 100),
    product_type: r.category
  };
}
// Sends product changes to the store's WhatsApp catalog straight away (stock, prices, photos).
// Needs the token to have catalog_management; otherwise the feed brings changes on Meta's schedule.
function syncCatalog(store, rows, base, removedCodes) {
  if (!store.catalog_id || store.catalog_id === 'preview' || !WA_TOKEN || DRY_RUN) return;
  const requests = rows.filter((r) => r.image_ver > 0).map((r) => ({ method: 'UPDATE', data: catalogItem(store, r, base) }))
    .concat((removedCodes || []).map((code) => ({ method: 'DELETE', data: { id: code } })));
  for (let i = 0; i < requests.length; i += 1000) {
    fetch(`https://graph.facebook.com/${WA_API_VERSION}/${store.catalog_id}/items_batch`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_type: 'PRODUCT_ITEM', allow_upsert: true, requests: requests.slice(i, i + 1000) })
    }).then((res) => res.json()).then((out) => {
      if (out.error) log(`catalog update for ${store.name} failed: ${out.error.message} (the feed will bring the change instead)`);
      else if (out.validation_status && out.validation_status.some((v) => (v.errors || []).length)) log(`catalog update for ${store.name}: some items were rejected`, JSON.stringify(out.validation_status).slice(0, 300));
    }).catch((err) => log(`catalog update for ${store.name} failed: ${err.message}`));
  }
}
/* ---------- Design tab: SVG images made by Claude ---------- */
const QRCode = require('qrcode');
const DESIGN_SIZES = { square: [1080, 1080], story: [1080, 1920], poster: [1240, 1754], banner: [1600, 900] };
// Keeps only safe SVG: no scripts, event handlers, foreign content or outside links.
function cleanSvg(svg) {
  let t = String(svg || '').trim().replace(/^<\?xml[^>]*>\s*/i, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
  if (!/^<svg[\s>]/i.test(t) || !/<\/svg>\s*$/i.test(t) || t.length > 400000) return '';
  t = t.replace(/<(script|foreignObject|iframe|object|embed|audio|video)[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(xlink:href|href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, attr, q, a, b) => {
      const v = (a !== undefined ? a : b).trim();
      return /^(#|product:|qr:whatsapp$|data:image\/(png|jpeg|webp|svg\+xml);base64,)/i.test(v) ? ` href="${v}"` : '';
    })
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\1\s*\)/gi, 'none');
  return t;
}
// Swaps "product:CODE" and "qr:whatsapp" for the real photo and QR code, so the image stands alone.
async function inlineAssets(svg, store) {
  const codes = [...new Set([...svg.matchAll(/href="product:([^"]+)"/g)].map((m) => m[1]))].slice(0, 12);
  const photos = {};
  for (const code of codes) {
    const r = await q('SELECT i.content_type, i.data FROM product_images i JOIN products p ON p.id = i.product_id WHERE p.store_id = $1 AND p.code = $2', [store.id, code]);
    if (r.rows[0]) photos[code] = `data:${r.rows[0].content_type};base64,${r.rows[0].data}`;
  }
  let out = svg.replace(/href="product:([^"]+)"/g, (m, code) => (photos[code] ? `href="${photos[code]}"` : 'href=""'));
  if (out.includes('href="qr:whatsapp"')) {
    const wa = String(store.display_phone || '').replace(/\D/g, '');
    const qr = wa ? await QRCode.toString(`https://wa.me/${wa.length === 10 ? '91' + wa : wa}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : '';
    out = out.replace(/href="qr:whatsapp"/g, qr ? `href="data:image/svg+xml;base64,${Buffer.from(qr).toString('base64')}"` : 'href=""');
  }
  return out;
}

const csvCell = (v) => { const t = String(v == null ? '' : v).replace(/[\r\n]+/g, ' '); return /[",]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Checks an uploaded photo (data URL). Returns { type, data } or throws.
function readPhoto(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new HttpError(400, 'Send the photo as a JPEG, PNG or WebP image.');
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 900 * 1024) throw new HttpError(400, 'That photo is too large. Use one under 900 KB.');
  const sig = buf.slice(0, 12).toString('hex');
  const ok = m[2] === 'jpeg' ? sig.startsWith('ffd8ff') : m[2] === 'png' ? sig.startsWith('89504e47') : (sig.startsWith('52494646') && buf.slice(8, 12).toString() === 'WEBP');
  if (!ok) throw new HttpError(400, 'That file is not a valid image.');
  return { type: m[1], data: m[3] };
}
const MAX_FACTS = 6000;
// Starting fact sheet for a new store. The bot leaves blank lines alone and says it will check with the store.
const factsTemplate = (name, phone) => `Store: ${name}
Phone: ${phone || ''}
Store address:
Opening hours:
Delivery area:
Delivery charge:
Minimum order for delivery:
Delivery time:
Payment: Cash on delivery, UPI on delivery, or pay at the store
Returns and exchanges:
Other things customers often ask:
`;
async function getStore(id) {
  const r = await q('SELECT * FROM stores WHERE id = $1', [id]);
  return r.rows[0] || null;
}

/* ---------- orders ---------- */
const orderOut = (o) => ({
  no: o.no, phone: o.phone, cust: o.cust, addr: o.addr, items: o.items, mode: o.mode, pay: o.pay, status: o.status,
  said: o.said || [], test: o.test, createdAt: o.created_at, updatedAt: o.updated_at, lastMsgAt: o.last_msg_at || o.created_at
});
const FLOW = { Delivery: ['New', 'Packed', 'Out for delivery', 'Delivered'], Pickup: ['New', 'Packed', 'Ready for pickup', 'Picked up'] };

async function placeOrder(storeId, o, test) {
  return db.tx(async (client) => {
    const seq = await client.query('UPDATE stores SET order_seq = order_seq + 1 WHERE id = $1 RETURNING order_seq', [storeId]);
    const no = seq.rows[0].order_seq;
    const r = await client.query(
      `INSERT INTO orders (store_id, no, phone, cust, addr, items, mode, pay, said, test)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [storeId, no, o.phone, o.cust, o.addr, JSON.stringify(o.items), o.mode, o.pay, JSON.stringify(o.said || []), Boolean(test)]);
    log(`store ${storeId}: new ${test ? 'test ' : ''}order #${no} from ${mask(o.phone)}`);
    return r.rows[0];
  });
}

/* ---------- WhatsApp ---------- */
function describePayload(p) {
  const i = p.interactive;
  if (p.text) return p.text.body;
  if (!i) return '';
  return i.body.text + '  [' + (i.action.buttons ? i.action.buttons.map((b) => b.reply.title).join(' | ') : i.action.button || i.type) + ']';
}
/* ---------- Twilio ---------- */
const isTwilioStore = (store) => TWILIO_READY && store.wa_phone_id === TWILIO_ID;
async function sendTwilio(to, body) {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(TWILIO_SID + ':' + TWILIO_TOKEN).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ From: 'whatsapp:' + TWILIO_NUMBER, To: 'whatsapp:+' + String(to).replace(/\D/g, ''), Body: String(body).slice(0, 1600) })
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.message || 'Twilio error ' + res.status);
  return out;
}
// Twilio signs each webhook: HMAC-SHA1 of the full URL plus the sorted form fields.
function twilioSignatureOk(req, url, params) {
  const sig = String(req.headers['x-twilio-signature'] || '');
  if (!sig) return false;
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  const expected = crypto.createHmac('sha1', TWILIO_TOKEN).update(Buffer.from(data, 'utf8')).digest('base64');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
// The sandbox has no buttons or lists: show them as numbered choices the customer replies with.
const KEYCAPS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
function toPlainText(payloads) {
  let n = 0;
  const options = {};
  const texts = payloads.map((p) => {
    if (p._alt) p = p._alt; // catalogs can't be shown here: use the plain version
    if (p.text) return p.text.body;
    const i = p.interactive;
    const opts = i.action.buttons ? i.action.buttons.map((b) => ({ id: b.reply.id, title: b.reply.title }))
      : (i.action.sections || []).flatMap((sec) => sec.rows.map((r) => ({ id: r.id, title: r.title, desc: r.description })));
    const lines = opts.map((o) => { n++; options[n] = { id: o.id, title: o.title }; return `${KEYCAPS[n - 1] || n + '.'} ${o.title}${o.desc ? ' · ' + o.desc : ''}`; });
    return [i.body.text, lines.join('\n'), i.footer ? '_' + i.footer.text + '_' : ''].filter(Boolean).join('\n\n');
  });
  return { texts, options };
}
// "2", "2️⃣" or the choice's own words count as tapping that choice.
function choiceFrom(text, options) {
  if (!options) return null;
  const t = String(text).trim().toLowerCase();
  const digits = t.replace(/\ufe0f|\u20e3/g, '').replace(/🔟/g, '10').replace(/[.)\s]/g, '');
  if (/^\d{1,2}$/.test(digits) && options[Number(digits)]) return options[Number(digits)];
  return Object.values(options).find((o) => o.title.toLowerCase() === t) || null;
}

async function sendWhatsApp(store, payload) {
  if (isTwilioStore(store) && !DRY_RUN) {
    const body = payload.text ? payload.text.body : toPlainText([payload]).texts[0];
    return sendTwilio(payload.to, body);
  }
  if (DRY_RUN || !WA_TOKEN || !store.wa_phone_id) {
    log(`[not sent] ${store.name} to ${mask(payload.to)}:`, describePayload(payload).replace(/\n/g, ' / '));
    return { dryRun: true };
  }
  const res = await fetch(`https://graph.facebook.com/${WA_API_VERSION}/${store.wa_phone_id}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((out.error && out.error.message) || 'WhatsApp API error ' + res.status);
  return out;
}

// Claude first; the built-in matcher if the AI is off or fails.
async function parseText(cat, text) {
  if (AI_READY) {
    try { return await ai.parse(cat, text); } catch (err) { console.error('AI failed, using the built-in matcher:', ai.describeError(err)); }
  }
  return cat.local(text);
}

/* ---------- replies in the customer's language ---------- */
const isEnglish = (lang) => !lang || /^english\b/i.test(String(lang).trim());
// Every piece of text in a batch of WhatsApp payloads, with its WhatsApp length limit.
function textSlots(payloads) {
  const slots = [];
  for (const p of payloads) {
    if (p._native) continue;
    if (p.text) slots.push({ o: p.text, k: 'body', max: 4096 });
    if (p._alt) slots.push(...textSlots([p._alt]));
    const i = p.interactive;
    if (!i) continue;
    if (i.header && i.header.text) slots.push({ o: i.header, k: 'text', max: 60 });
    slots.push({ o: i.body, k: 'text', max: 1024 });
    if (i.footer) slots.push({ o: i.footer, k: 'text', max: 60 });
    if (i.action.buttons) i.action.buttons.forEach((b) => slots.push({ o: b.reply, k: 'title', max: 20 }));
    if (i.action.button) slots.push({ o: i.action, k: 'button', max: 20 });
    (i.action.sections || []).forEach((sec) => {
      if (sec.title) slots.push({ o: sec, k: 'title', max: 24 });
      (sec.rows || []).forEach((r) => { slots.push({ o: r, k: 'title', max: 24 }); if (r.description) slots.push({ o: r, k: 'description', max: 72 }); });
    });
  }
  return slots;
}
async function localize(lang, payloads) {
  if (!AI_READY || isEnglish(lang)) return payloads;
  const slots = textSlots(payloads);
  if (!slots.length) return payloads;
  try {
    const out = await ai.translate(lang, slots.map((x) => ({ text: x.o[x.k], max: x.max })));
    slots.forEach((x, i) => { x.o[x.k] = out[i]; });
  } catch (err) {
    console.error('translation failed, sending English:', ai.describeError(err));
  }
  return payloads;
}
// Removes the app's own notes (_native, _alt, _cards) before a payload goes to WhatsApp.
const clean = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !k.startsWith('_')));

/* One customer message for one store. Replies are collected, put into the customer's
   language, then delivered in order with deliver(payload). */
async function handleMessage(store, msg, profileName, deliver, test, channel) {
  const cat = await catalog(store.id);
  const r = await q('SELECT * FROM customers WHERE store_id = $1 AND phone = $2', [store.id, msg.from]);
  const row = r.rows[0];
  const c = { name: (row && row.name) || '', address: (row && row.address) || '', lastOrder: (row && row.last_order) || null };
  if (profileName) c.name = str(profileName, 80);
  const s = (row && row.chat) || {};
  const outbox = [];
  if (channel === 'twilio' && msg.type === 'text') {
    const choice = choiceFrom(msg.text.body, s.options);
    if (choice) msg = { from: msg.from, type: 'interactive', interactive: { button_reply: { id: choice.id, title: choice.title } } };
  }
  let sendList = [];
  try {
    await converse({
      cat, storeName: store.name,
      // The Store Desk test chat previews the catalog even before it is connected in Meta.
      catalogId: store.catalog_id || (test ? 'preview' : ''),
      imageUrl: (p) => `/img/${store.id}/${encodeURIComponent(p.id)}.jpg?v=${p.img}`,
      send: async (p) => { outbox.push(p); },
      parseText: (text) => parseText(cat, text),
      understand: AI_READY ? (text, o) => ai.understand(cat, { storeName: store.name, facts: store.facts, history: o.history, cart: o.cart, text }) : null,
      flagQuestion: async (text, answer) => {
        await q('INSERT INTO questions (store_id, phone, cust, text, answer, test) VALUES ($1,$2,$3,$4,$5,$6)', [store.id, msg.from, c.name, str(text, 1000), str(answer, 1500), Boolean(test)]);
        log(`store ${store.id}: question for the store from ${mask(msg.from)}`);
      },
      placeOrder: (o) => placeOrder(store.id, o, test)
    }, msg, s, c);
  } catch (err) {
    console.error('conversation error:', err);
    outbox.push({ messaging_product: 'whatsapp', to: msg.from, type: 'text', text: { body: 'Sorry, something went wrong. Please send that again.' } });
  }
  try {
    await localize(s.lang, outbox);
    sendList = test ? outbox : outbox.map(clean);
    if (channel === 'twilio') {
      const plain = toPlainText(outbox);
      if (Object.keys(plain.options).length) s.options = plain.options;
      sendList = plain.texts;
    }
  } finally {
    const vals = [store.id, msg.from, c.name, c.address, c.lastOrder ? JSON.stringify(c.lastOrder) : null, JSON.stringify(s), new Date()];
    if (row) await q('UPDATE customers SET name = $3, address = $4, last_order = $5, chat = $6, last_msg_at = $7 WHERE store_id = $1 AND phone = $2', vals);
    else await q('INSERT INTO customers (store_id, phone, name, address, last_order, chat, last_msg_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', vals);
  }
  for (const p of sendList) {
    try { await deliver(p); } catch (err) { log(`sending to ${mask(msg.from)} failed: ${err.message}`); break; }
  }
}

// One message at a time per customer, so replies stay in order.
const queues = new Map();
function enqueue(key, fn) {
  const next = (queues.get(key) || Promise.resolve()).then(fn).catch((err) => console.error('message for', key.replace(/\d{4}$/, '****'), 'failed:', err.message));
  queues.set(key, next);
  next.then(() => { if (queues.get(key) === next) queues.delete(key); });
  return next;
}

const seen = new Set();
async function onWebhook(body) {
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const phoneId = v.metadata && v.metadata.phone_number_id;
      if (!phoneId || !(v.messages || []).length) continue;
      const r = await q('SELECT * FROM stores WHERE wa_phone_id = $1', [String(phoneId)]);
      const store = r.rows[0];
      if (!store) { log('message for unknown WhatsApp number ID', phoneId, '(add it to a store in the super admin page)'); continue; }
      if (!store.active) { log(`message for paused store ${store.name}; not answered`); continue; }
      const names = {};
      (v.contacts || []).forEach((ct) => { names[ct.wa_id] = ct.profile && ct.profile.name; });
      for (const msg of v.messages) {
        if (seen.has(msg.id)) continue; // Meta can deliver a message twice
        seen.add(msg.id);
        if (seen.size > 10000) seen.delete(seen.values().next().value);
        enqueue(store.id + ':' + msg.from, () => handleMessage(store, msg, names[msg.from], (p) => sendWhatsApp(store, p), false));
      }
    }
  }
}

/* ---------- HTTP helpers ---------- */
function reply(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOW_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Id'
  });
  res.end(JSON.stringify(body));
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Request too large')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function body(req, limit = 100000) {
  const raw = await readRaw(req, limit);
  try { return raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch (e) { throw new HttpError(400, 'Body is not valid JSON'); }
}
function signatureOk(req, raw) {
  if (!APP_SECRET) return true;
  const sig = String(req.headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const buckets = {};
function limited(key, max, windowMs) {
  const now = Date.now();
  const h = (buckets[key] || []).filter((t) => now - t < windowMs);
  buckets[key] = h;
  if (h.length >= max) return true;
  h.push(now);
  return false;
}
const tokenOf = (req) => (String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i) || [])[1] || '';
async function needUser(req) {
  const user = await auth.userFromToken(tokenOf(req));
  if (!user) throw new HttpError(401, 'Please log in again.');
  return user;
}
// The store a request works on: the owner's own store, or the one a super admin picked.
async function needStore(req, user) {
  const id = user.role === 'super' ? Number(req.headers['x-store-id']) : user.storeId;
  if (!id) throw new HttpError(400, 'Choose a store first.');
  const store = await getStore(id);
  if (!store) throw new HttpError(404, 'Store not found.');
  return store;
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/* ---------- routes ---------- */
async function route(req, res, url) {
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  const M = req.method;
  const at = (...p) => p.length === parts.length && p.every((x, i) => x === '*' || x === parts[i]);

  if (M === 'OPTIONS') return reply(res, 204, {});
  if (M === 'GET' && (at() || at('health'))) {
    return reply(res, 200, { ok: true, ai: AI_READY, model: ai.MODEL, whatsapp: Boolean(WA_TOKEN), twilio: TWILIO_READY ? TWILIO_NUMBER : false, dryRun: DRY_RUN, database: db.isInMemory() ? 'in-memory (data is lost on restart)' : 'postgres' });
  }

  /* --- public: product photos, product pages and the catalog feed (Meta reads these) --- */
  if (M === 'GET' && at('img', '*', '*')) {
    const code = decodeURIComponent(parts[2]).replace(/\.jpg$/, '');
    const r = await q('SELECT i.content_type, i.data FROM product_images i JOIN products p ON p.id = i.product_id WHERE p.store_id = $1 AND p.code = $2', [Number(parts[1]) || 0, code]);
    if (!r.rows.length) return reply(res, 404, { error: 'No photo' });
    const buf = Buffer.from(r.rows[0].data, 'base64');
    res.writeHead(200, { 'Content-Type': r.rows[0].content_type, 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' });
    return res.end(buf);
  }
  if (M === 'GET' && at('p', '*', '*')) {
    const store = await getStore(Number(parts[1]) || 0);
    const r = store ? await q('SELECT * FROM products WHERE store_id = $1 AND code = $2', [store.id, decodeURIComponent(parts[2])]) : { rows: [] };
    const p = r.rows[0];
    if (!p) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Product not found'); }
    const wa = String(store.display_phone || '').replace(/\D/g, '');
    const order = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(`1 ${p.name} ${p.label}`)}` : '';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(p.name)} · ${escHtml(store.name)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px;max-width:520px;color:#13201b}img{width:100%;border-radius:14px;background:#f3f0ea}h1{font-size:26px;margin:16px 0 4px}a{display:inline-block;margin-top:16px;background:#0f6e5e;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:600}</style></head>
<body>${p.image_ver ? `<img src="/img/${store.id}/${encodeURIComponent(p.code)}.jpg?v=${p.image_ver}" alt="">` : ''}<h1>${escHtml(p.name)}</h1><p>${escHtml(p.label)}${p.brand ? ' · ' + escHtml(p.brand) : ''}<br><b>₹${escHtml(Number(p.price).toFixed(2))}</b> · ${p.in_stock ? 'In stock' : 'Out of stock'}</p><p>${escHtml(store.name)}</p>${order ? `<a href="${escHtml(order)}">Order on WhatsApp</a>` : ''}</body></html>`);
  }
  if (M === 'GET' && at('feed', '*', '*')) {
    const store = await getStore(Number(parts[1]) || 0);
    const key = parts[2].replace(/\.csv$/, '');
    if (!store || !store.feed_key || key.length !== store.feed_key.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(store.feed_key))) return reply(res, 404, { error: 'Not found' });
    const r = await q('SELECT * FROM products WHERE store_id = $1 AND image_ver > 0 ORDER BY category, name', [store.id]);
    const base = baseUrl(req);
    const cols = ['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand', 'product_type'];
    const csv = [cols.join(',')].concat(r.rows.map((row) => { const it = catalogItem(store, row, base); return cols.map((c) => csvCell(it[c])).join(','); })).join('\n') + '\n';
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(csv);
  }

  /* --- WhatsApp webhook --- */
  if (at('webhook') && M === 'GET') {
    if (url.searchParams.get('hub.mode') === 'subscribe' && VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(url.searchParams.get('hub.challenge') || '');
    }
    return reply(res, 403, { error: 'Verify token does not match' });
  }
  if (at('webhook') && M === 'POST') {
    const raw = await readRaw(req, 1e6);
    if (!signatureOk(req, raw)) {
      log('webhook call rejected: bad signature' + (req.headers['x-hub-signature-256'] ? ' (check WA_APP_SECRET matches Meta > App settings > Basic > App secret)' : ' (no signature header)'));
      return reply(res, 401, { error: 'Bad signature' });
    }
    reply(res, 200, { ok: true }); // answer Meta at once; replies go out afterwards
    let parsed; try { parsed = JSON.parse(raw.toString('utf8')); } catch (e) { return; }
    // One line per call, so the setup can be checked in the logs.
    (parsed.entry || []).forEach((en) => (en.changes || []).forEach((ch) => {
      const v = ch.value || {};
      log(`webhook: field=${ch.field} phone_number_id=${(v.metadata && v.metadata.phone_number_id) || '-'} messages=${(v.messages || []).length} statuses=${(v.statuses || []).length}`);
    }));
    return onWebhook(parsed).catch((err) => console.error('webhook failed:', err.message));
  }

  /* --- Twilio WhatsApp (sandbox or a Twilio number): one number for one store --- */
  if (at('twilio', 'whatsapp') && M === 'POST') {
    const raw = await readRaw(req, 200000);
    const params = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
    if (!TWILIO_READY) { log('Twilio message arrived but TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are not set'); res.writeHead(200, { 'Content-Type': 'text/xml' }); return res.end('<Response></Response>'); }
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const urls = [`https://${host}${req.url}`, `http://${host}${req.url}`];
    if (!urls.some((u) => twilioSignatureOk(req, u, params))) {
      log('Twilio call rejected: bad signature (check TWILIO_AUTH_TOKEN, and that the sandbox URL is exactly https://' + host + '/twilio/whatsapp)');
      return reply(res, 403, { error: 'Bad signature' });
    }
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end('<Response></Response>'); // replies go out through Twilio's API afterwards
    const from = String(params.WaId || params.From || '').replace(/\D/g, '');
    const to = String(params.To || '').replace(/\D/g, '');
    log(`twilio: message to ${to} from ${mask(from)}`);
    if (!from || seen.has(params.MessageSid)) return;
    seen.add(params.MessageSid);
    const r = await q('SELECT * FROM stores WHERE wa_phone_id = $1', [to]);
    const store = r.rows[0];
    if (!store) { log(`Twilio number ${to} is not set on any store (Store Desk > Edit store > WhatsApp number ID: ${to})`); return; }
    if (!store.active) { log(`message for paused store ${store.name}; not answered`); return; }
    const msg = Number(params.NumMedia || 0) > 0 && !params.Body
      ? { from, type: 'image' }
      : { from, type: 'text', text: { body: String(params.Body || '') } };
    enqueue(store.id + ':' + from, () => handleMessage(store, msg, params.ProfileName, (text) => (DRY_RUN ? (log(`[not sent] ${store.name} to ${mask(from)}:`, text.replace(/\n/g, ' / ')), Promise.resolve()) : sendTwilio(from, text)), false, 'twilio'));
    return;
  }

  /* --- public demo page --- */
  if (at('demo', 'parse') && M === 'POST') {
    if (!AI_READY) return reply(res, 503, { error: 'AI is not set up on the server.' });
    if (limited('demo:' + ipOf(req), Number(process.env.PARSE_LIMIT_PER_HOUR || 40), 3600e3)) return reply(res, 429, { error: 'Too many messages from this device. Try again later.' });
    const { text } = await body(req, 5000);
    if (!text || typeof text !== 'string') return reply(res, 400, { error: 'Send { "text": "..." }' });
    const cat = core.build(core.SAMPLE);
    try { return reply(res, 200, cat.dehydrate(await ai.parse(cat, text))); } catch (err) { return reply(res, 502, { error: ai.describeError(err) }); }
  }

  /* --- login --- */
  if (at('auth', 'login') && M === 'POST') {
    if (limited('login:' + ipOf(req), 20, 15 * 60e3)) return reply(res, 429, { error: 'Too many login attempts. Wait 15 minutes and try again.' });
    const b = await body(req, 5000);
    const r = await q('SELECT * FROM users WHERE email = $1', [str(b.email, 200).toLowerCase()]);
    const u = r.rows[0];
    if (!u || !auth.checkPassword(b.password, u.pw_hash)) return reply(res, 401, { error: 'Email or password is wrong.' });
    if (u.store_id) {
      const s = await getStore(u.store_id);
      if (!s || !s.active) return reply(res, 403, { error: 'This store is paused. Contact your administrator.' });
    }
    return reply(res, 200, { token: await auth.createSession(u.id), user: { role: u.role, email: u.email, name: u.name, storeId: u.store_id } });
  }
  if (at('auth', 'logout') && M === 'POST') { await auth.endSession(tokenOf(req)); return reply(res, 200, { ok: true }); }
  if (at('auth', 'me') && M === 'GET') {
    const user = await needUser(req);
    const store = user.storeId ? await getStore(user.storeId) : null;
    if (store && !store.active) throw new HttpError(403, 'This store is paused. Contact your administrator.');
    return reply(res, 200, { user, store: store ? storeOut(store) : null });
  }
  if (at('auth', 'password') && M === 'POST') {
    const user = await needUser(req);
    const b = await body(req, 5000);
    const r = await q('SELECT pw_hash FROM users WHERE id = $1', [user.id]);
    if (!auth.checkPassword(b.current, r.rows[0].pw_hash)) throw new HttpError(400, 'Your current password is wrong.');
    if (String(b.next || '').length < 8) throw new HttpError(400, 'The new password needs at least 8 characters.');
    await q('UPDATE users SET pw_hash = $2 WHERE id = $1', [user.id, auth.hashPassword(b.next)]);
    return reply(res, 200, { ok: true });
  }

  /* --- super admin --- */
  if (parts[0] === 'admin') {
    const user = await needUser(req);
    if (user.role !== 'super') throw new HttpError(403, 'Only the super admin can do this.');

    if (at('admin', 'stores') && M === 'GET') {
      const [stores, owners, prods, ords, qs] = await Promise.all([
        q('SELECT * FROM stores ORDER BY id'),
        q("SELECT store_id, email, name FROM users WHERE role = 'owner'"),
        q('SELECT store_id, in_stock FROM products'),
        q('SELECT store_id, created_at FROM orders WHERE test = FALSE'),
        q('SELECT store_id FROM questions WHERE done = FALSE AND test = FALSE')
      ]);
      const today = new Date().toDateString();
      return reply(res, 200, {
        stores: stores.rows.map((s) => {
          const o = owners.rows.find((x) => x.store_id === s.id);
          const os = ords.rows.filter((x) => x.store_id === s.id);
          return Object.assign(storeOut(s), {
            ownerEmail: o ? o.email : '', ownerName: o ? o.name : '',
            products: prods.rows.filter((x) => x.store_id === s.id).length,
            orders: os.length, ordersToday: os.filter((x) => new Date(x.created_at).toDateString() === today).length,
            openQuestions: qs.rows.filter((x) => x.store_id === s.id).length, hasFacts: String(s.facts || '').split('\n').some((l) => !/^(Store|Phone|Payment):/.test(l) && /^[^:]*:[ \t]*\S|^[^:]+$/.test(l.trim()) && l.trim())
          });
        })
      });
    }
    if (at('admin', 'stores') && M === 'POST') {
      const b = await body(req);
      const name = str(b.name, 80);
      const email = str(b.ownerEmail, 200).toLowerCase();
      if (!name) throw new HttpError(400, 'Store name is required.');
      if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email for the store owner\'s login.');
      const waPhoneId = str(b.waPhoneId, 40).replace(/\D/g, '') || null;
      let password = String(b.ownerPassword || '');
      const generated = !password;
      if (generated) password = auth.newPassword();
      if (password.length < 8) throw new HttpError(400, 'The password needs at least 8 characters.');
      if ((await q('SELECT 1 FROM users WHERE email = $1', [email])).rows.length) throw new HttpError(409, 'That email already has a login.');
      if (waPhoneId && (await q('SELECT 1 FROM stores WHERE wa_phone_id = $1', [waPhoneId])).rows.length) throw new HttpError(409, 'That WhatsApp phone number ID is already used by another store.');
      const store = await db.tx(async (client) => {
        const s = (await client.query('INSERT INTO stores (name, wa_phone_id, display_phone, facts) VALUES ($1, $2, $3, $4) RETURNING *', [name, waPhoneId, str(b.displayPhone, 30), factsTemplate(name, str(b.displayPhone, 30))])).rows[0];
        await client.query("INSERT INTO users (store_id, role, email, name, pw_hash) VALUES ($1, 'owner', $2, $3, $4)", [s.id, email, str(b.ownerName, 80), auth.hashPassword(password)]);
        if (b.sampleProducts) {
          const taken = new Set();
          for (const p of core.SAMPLE) await insertProduct(client, s.id, cleanProduct(p).value, taken);
        }
        return s;
      });
      log(`super admin created store ${store.id} (${store.name})`);
      return reply(res, 201, { store: storeOut(store), ownerEmail: email, password: generated ? password : null });
    }
    if (at('admin', 'stores', '*') && M === 'PUT') {
      const store = await getStore(Number(parts[2]));
      if (!store) throw new HttpError(404, 'Store not found.');
      const b = await body(req);
      const name = b.name !== undefined ? str(b.name, 80) : store.name;
      if (!name) throw new HttpError(400, 'Store name is required.');
      const waPhoneId = b.waPhoneId !== undefined ? (str(b.waPhoneId, 40).replace(/\D/g, '') || null) : store.wa_phone_id;
      if (waPhoneId && waPhoneId !== store.wa_phone_id && (await q('SELECT 1 FROM stores WHERE wa_phone_id = $1 AND id <> $2', [waPhoneId, store.id])).rows.length) {
        throw new HttpError(409, 'That WhatsApp phone number ID is already used by another store.');
      }
      const displayPhone = b.displayPhone !== undefined ? str(b.displayPhone, 30) : store.display_phone;
      const active = b.active !== undefined ? Boolean(b.active) : store.active;
      const r = await q('UPDATE stores SET name = $2, wa_phone_id = $3, display_phone = $4, active = $5 WHERE id = $1 RETURNING *', [store.id, name, waPhoneId, displayPhone, active]);
      if (b.ownerEmail !== undefined) {
        const email = str(b.ownerEmail, 200).toLowerCase();
        if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email for the store owner\'s login.');
        if ((await q("SELECT 1 FROM users WHERE email = $1 AND NOT (store_id = $2 AND role = 'owner')", [email, store.id])).rows.length) throw new HttpError(409, 'That email already has a login.');
        await q("UPDATE users SET email = $2, name = $3 WHERE store_id = $1 AND role = 'owner'", [store.id, email, str(b.ownerName, 80)]);
      }
      if (!active) await q("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE store_id = $1)", [store.id]);
      return reply(res, 200, { store: storeOut(r.rows[0]) });
    }
    if (at('admin', 'stores', '*', 'password') && M === 'POST') {
      const storeId = Number(parts[2]);
      const b = await body(req, 5000);
      let password = String(b.password || '');
      const generated = !password;
      if (generated) password = auth.newPassword();
      if (password.length < 8) throw new HttpError(400, 'The password needs at least 8 characters.');
      const r = await q("UPDATE users SET pw_hash = $2 WHERE store_id = $1 AND role = 'owner' RETURNING id, email", [storeId, auth.hashPassword(password)]);
      if (!r.rows.length) throw new HttpError(404, 'This store has no owner login.');
      await q('DELETE FROM sessions WHERE user_id = $1', [r.rows[0].id]);
      return reply(res, 200, { ownerEmail: r.rows[0].email, password: generated ? password : null });
    }
    throw new HttpError(404, 'Not found');
  }

  /* --- a store's own data --- */
  if (parts[0] === 'api') {
    const user = await needUser(req);
    const store = await needStore(req, user);
    if (user.role !== 'super' && !store.active) throw new HttpError(403, 'This store is paused. Contact your administrator.');
    const sid = store.id;

    if (at('api', 'store') && M === 'GET') {
      return reply(res, 200, { store: storeOut(store), facts: store.facts || '', catalogId: store.catalog_id || '', design: DESIGN_ON && AI_READY, feedPath: `/feed/${store.id}/${await feedKey(store)}.csv`, whatsappConnected: Boolean(store.wa_phone_id && (WA_TOKEN || isTwilioStore(store)) && !DRY_RUN), ai: AI_READY });
    }
    if (at('api', 'store', 'catalog') && M === 'PUT') {
      const id = str((await body(req, 2000)).catalogId, 40).replace(/\D/g, '');
      await q('UPDATE stores SET catalog_id = $2 WHERE id = $1', [sid, id]);
      if (id) { store.catalog_id = id; const r = await q('SELECT * FROM products WHERE store_id = $1 AND image_ver > 0', [sid]); syncCatalog(store, r.rows, baseUrl(req)); }
      return reply(res, 200, { catalogId: id });
    }
    if (at('api', 'store', 'facts') && M === 'PUT') {
      const { facts } = await body(req, 50000);
      const text = String(facts == null ? '' : facts).replace(/\r\n/g, '\n').trim();
      if (text.length > MAX_FACTS) throw new HttpError(400, `Keep the store information under ${MAX_FACTS} characters.`);
      await q('UPDATE stores SET facts = $2 WHERE id = $1', [sid, text]);
      return reply(res, 200, { facts: text });
    }
    if (at('api', 'questions') && M === 'GET') {
      const r = await q('SELECT * FROM questions WHERE store_id = $1 ORDER BY done, created_at DESC LIMIT 200', [sid]);
      return reply(res, 200, { questions: r.rows.map((x) => ({ id: x.id, phone: x.phone, cust: x.cust, text: x.text, answer: x.answer, reply: x.reply, done: x.done, test: x.test, createdAt: x.created_at })) });
    }
    // The store answers a customer's question; it goes out from the store's WhatsApp number.
    if (at('api', 'questions', '*', 'reply') && M === 'POST') {
      const text = str((await body(req, 10000)).text, 2000);
      if (!text) throw new HttpError(400, 'Type a reply first.');
      const r0 = await q('SELECT * FROM questions WHERE id = $1 AND store_id = $2', [Number(parts[2]), sid]);
      const qn = r0.rows[0];
      if (!qn) throw new HttpError(404, 'Question not found.');
      let sent = false, error = null;
      if (!qn.test) {
        try { const out = await sendWhatsApp(store, { messaging_product: 'whatsapp', to: qn.phone, type: 'text', text: { body: text } }); sent = !out.dryRun; } catch (err) { error = err.message; }
      }
      if (error) return reply(res, 200, { sent, error });
      await q('UPDATE questions SET reply = $2, done = TRUE WHERE id = $1', [qn.id, text]);
      if (!qn.test) {
        // Keep the reply in the chat history so the bot knows what the store said.
        const cr = await q('SELECT chat FROM customers WHERE store_id = $1 AND phone = $2', [sid, qn.phone]);
        const chat = (cr.rows[0] && cr.rows[0].chat) || {};
        chat.history = (chat.history || []).concat({ role: 'bot', text: text.slice(0, 300) }).slice(-8);
        await q('UPDATE customers SET chat = $3 WHERE store_id = $1 AND phone = $2', [sid, qn.phone, JSON.stringify(chat)]);
      }
      return reply(res, 200, { sent, error: null, test: qn.test });
    }
    if (at('api', 'questions', '*') && M === 'POST') {
      const b = await body(req, 2000);
      const r = await q('UPDATE questions SET done = $3 WHERE id = $1 AND store_id = $2 RETURNING id', [Number(parts[2]), sid, b.done !== false]);
      if (!r.rows.length) throw new HttpError(404, 'Question not found.');
      return reply(res, 200, { ok: true });
    }

    if (at('api', 'products') && M === 'GET') {
      const r = await q('SELECT * FROM products WHERE store_id = $1 ORDER BY category, name, id', [sid]);
      return reply(res, 200, { products: r.rows.map(productOut) });
    }
    if (at('api', 'products') && M === 'POST') {
      const c = cleanProduct(await body(req));
      if (c.error) throw new HttpError(400, c.error);
      const count = (await q('SELECT COUNT(*) AS n FROM products WHERE store_id = $1', [sid])).rows[0].n;
      if (Number(count) >= MAX_PRODUCTS) throw new HttpError(400, `A store can have up to ${MAX_PRODUCTS} products.`);
      const row = await db.tx(async (client) => insertProduct(client, sid, c.value, await takenCodes(client, sid)));
      dropCatalog(sid);
      return reply(res, 201, { product: productOut(row) });
    }
    if (at('api', 'products', 'import') && M === 'POST') {
      const b = await body(req, 3e6);
      const rows = Array.isArray(b.products) ? b.products : [];
      if (!rows.length) throw new HttpError(400, 'No products to import.');
      if (rows.length > MAX_PRODUCTS) throw new HttpError(400, `Import up to ${MAX_PRODUCTS} products at a time.`);
      const clean = [];
      for (let i = 0; i < rows.length; i++) {
        const c = cleanProduct(rows[i]);
        if (c.error) throw new HttpError(400, `Row ${i + 2}: ${c.error}`);
        clean.push(c.value);
      }
      const result = await db.tx(async (client) => {
        const existing = (await client.query('SELECT * FROM products WHERE store_id = $1', [sid])).rows;
        const byCode = new Map(existing.map((r) => [r.code, r]));
        const taken = new Set(byCode.keys());
        let added = 0, updated = 0;
        for (const p of clean) {
          const old = p.code && byCode.get(p.code);
          if (old) {
            await client.query('UPDATE products SET name=$2, brand=$3, size_value=$4, size_unit=$5, label=$6, price=$7, category=$8, aliases=$9, in_stock=$10 WHERE id=$1',
              [old.id, p.name, p.brand, p.sizeValue, p.sizeUnit, p.label, p.price, p.category, p.aliases, p.inStock]);
            updated++;
          } else {
            if (taken.size >= MAX_PRODUCTS) throw new HttpError(400, `A store can have up to ${MAX_PRODUCTS} products.`);
            await insertProduct(client, sid, p, taken);
            added++;
          }
        }
        return { added, updated };
      });
      dropCatalog(sid);
      return reply(res, 200, result);
    }
    if (at('api', 'products', 'sample') && M === 'POST') {
      const added = await db.tx(async (client) => {
        const taken = await takenCodes(client, sid);
        let n = 0;
        for (const p of core.SAMPLE) { if (!taken.has(p.code)) { await insertProduct(client, sid, cleanProduct(p).value, taken); n++; } }
        return n;
      });
      dropCatalog(sid);
      return reply(res, 200, { added });
    }
    if (at('api', 'products', '*', 'image') && (M === 'POST' || M === 'DELETE')) {
      const r0 = await q('SELECT * FROM products WHERE id = $1 AND store_id = $2', [Number(parts[2]), sid]);
      const old = r0.rows[0];
      if (!old) throw new HttpError(404, 'Product not found.');
      await q('DELETE FROM product_images WHERE product_id = $1', [old.id]);
      let r;
      if (M === 'POST') {
        const photo = readPhoto((await body(req, 1.3e6)).data);
        await q('INSERT INTO product_images (product_id, store_id, content_type, data) VALUES ($1, $2, $3, $4)', [old.id, sid, photo.type, photo.data]);
        r = await q('UPDATE products SET image_ver = image_ver + 1 WHERE id = $1 RETURNING *', [old.id]);
        syncCatalog(store, r.rows, baseUrl(req));
      } else {
        r = await q('UPDATE products SET image_ver = 0 WHERE id = $1 RETURNING *', [old.id]);
        syncCatalog(store, [], baseUrl(req), [old.code]);
      }
      dropCatalog(sid);
      return reply(res, 200, { product: productOut(r.rows[0]) });
    }
    if (at('api', 'products', '*') && (M === 'PUT' || M === 'DELETE')) {
      const r0 = await q('SELECT * FROM products WHERE id = $1 AND store_id = $2', [Number(parts[2]), sid]);
      const old = r0.rows[0];
      if (!old) throw new HttpError(404, 'Product not found.');
      if (M === 'DELETE') {
        await q('DELETE FROM products WHERE id = $1', [old.id]);
        if (old.image_ver) syncCatalog(store, [], baseUrl(req), [old.code]);
        dropCatalog(sid);
        return reply(res, 200, { ok: true });
      }
      const c = cleanProduct(Object.assign({}, await body(req), { code: old.code }), productOut(old));
      if (c.error) throw new HttpError(400, c.error);
      const p = c.value;
      const r = await q('UPDATE products SET name=$2, brand=$3, size_value=$4, size_unit=$5, label=$6, price=$7, category=$8, aliases=$9, in_stock=$10 WHERE id=$1 RETURNING *',
        [old.id, p.name, p.brand, p.sizeValue, p.sizeUnit, p.label, p.price, p.category, p.aliases, p.inStock]);
      dropCatalog(sid);
      syncCatalog(store, r.rows, baseUrl(req));
      return reply(res, 200, { product: productOut(r.rows[0]) });
    }

    if (at('api', 'orders') && M === 'GET') {
      const r = await q(
        `SELECT o.*, c.last_msg_at FROM orders o
           LEFT JOIN customers c ON c.store_id = o.store_id AND c.phone = o.phone
          WHERE o.store_id = $1 ORDER BY o.created_at DESC LIMIT 300`, [sid]);
      return reply(res, 200, { orders: r.rows.map(orderOut) });
    }
    if (at('api', 'orders', '*', 'status') && M === 'POST') {
      const { status } = await body(req, 5000);
      const r0 = await q('SELECT * FROM orders WHERE store_id = $1 AND no = $2', [sid, Number(parts[2])]);
      const order = r0.rows[0];
      if (!order) throw new HttpError(404, 'Order not found.');
      if (!(FLOW[order.mode] || FLOW.Pickup).concat('Cancelled').includes(status)) throw new HttpError(400, 'Unknown status for this order.');
      const r = await q('UPDATE orders SET status = $2, updated_at = $3 WHERE id = $1 RETURNING *', [order.id, status, new Date()]);
      const updated = r.rows[0];
      let message = statusText(store.name, updated);
      let sent = false, error = null;
      if (message) {
        const cr = await q('SELECT chat FROM customers WHERE store_id = $1 AND phone = $2', [sid, updated.phone]);
        const lang = cr.rows[0] && cr.rows[0].chat && cr.rows[0].chat.lang;
        const p = { messaging_product: 'whatsapp', to: updated.phone, type: 'text', text: { body: message } };
        await localize(lang, [p]);
        message = p.text.body;
        if (!updated.test) {
          try { const out = await sendWhatsApp(store, p); sent = !out.dryRun; } catch (err) { error = err.message; }
        }
      }
      return reply(res, 200, { order: orderOut(updated), message, sent, error });
    }

    // Design tab: Claude draws an offer post, banner or poster as SVG from the owner's request.
    if (at('api', 'design') && M === 'POST') {
      if (!DESIGN_ON) throw new HttpError(403, 'The design tool is switched off.');
      if (!AI_READY) throw new HttpError(503, 'The design tool needs the AI (ANTHROPIC_API_KEY) on the server.');
      const b = await body(req, 500000);
      const request = str(b.prompt, 1500);
      if (!request) throw new HttpError(400, 'Describe what you want to make first.');
      if (limited('design:' + user.id, 30, 3600e3)) throw new HttpError(429, 'That is a lot of designs for one hour. Try again a little later.');
      const [width, height] = DESIGN_SIZES[b.format] || DESIGN_SIZES.square;
      const prods = b.useProducts === false ? [] : (await q('SELECT code, name, label, category FROM products WHERE store_id = $1 AND image_ver > 0 ORDER BY name LIMIT 80', [sid])).rows;
      const previous = b.previous ? cleanSvg(b.previous) : '';
      let out;
      try {
        out = await ai.design({ storeName: store.name, phone: store.display_phone, request, width, height, products: prods, wantQr: Boolean(b.qr) && /\d{6,}/.test(String(store.display_phone).replace(/\D/g, '')), previousSvg: previous || null });
      } catch (err) {
        throw new HttpError(502, 'The design could not be made: ' + ai.describeError(err));
      }
      const svg = cleanSvg(out.svg);
      if (!svg) throw new HttpError(502, 'The design came back incomplete. Please try again.');
      log(`store ${sid}: design made (${b.format || 'square'}, ${Math.round(svg.length / 1024)} KB)`);
      return reply(res, 200, { svg, image: await inlineAssets(svg, store), caption: out.caption, width, height });
    }

    // Try the store's bot without WhatsApp. Replies come back instead of being sent.
    if (at('api', 'bot-test') && M === 'POST') {
      if (limited('test:' + user.id, 120, 3600e3)) throw new HttpError(429, 'That is a lot of test messages. Try again in a while.');
      const b = await body(req, 20000);
      const phone = 'test-' + user.id;
      if (b.reset) { await q('DELETE FROM customers WHERE store_id = $1 AND phone = $2', [sid, phone]); return reply(res, 200, { messages: [] }); }
      const msg = Array.isArray(b.order)
        ? { from: phone, type: 'order', order: { product_items: b.order.slice(0, 100).map((x) => ({ product_retailer_id: str(x.id, 60), quantity: Math.max(1, Math.min(99, Number(x.qty) || 1)) })) } }
        : b.tap
          ? { from: phone, type: 'interactive', interactive: { button_reply: { id: str(b.tap, 100) } } }
          : { from: phone, type: 'text', text: { body: str(b.text, 1000) } };
      const out = [];
      await enqueue(sid + ':' + phone, () => handleMessage(store, msg, user.name || 'Test', async (p) => { out.push(p); return {}; }, true));
      return reply(res, 200, { messages: out });
    }
    throw new HttpError(404, 'Not found');
  }

  throw new HttpError(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    await route(req, res, url);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(req.method, url.pathname, 'failed:', err);
    if (!res.headersSent) reply(res, status, { error: status === 500 ? 'Something went wrong on the server.' : err.message });
  }
});

/* ---------- start ---------- */
(async () => {
  await db.init();
  // The super admin login comes from SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD.
  let email = str(process.env.SUPER_ADMIN_EMAIL, 200).toLowerCase();
  let password = process.env.SUPER_ADMIN_PASSWORD || '';
  if (!email && db.isInMemory()) { email = 'admin@local.test'; password = password || auth.newPassword(); console.log(`\n  Local super admin login: ${email} / ${password}\n`); }
  if (email && password) {
    const r = await q('SELECT id FROM users WHERE email = $1', [email]);
    if (!r.rows.length) {
      await q("INSERT INTO users (store_id, role, email, name, pw_hash) VALUES (NULL, 'super', $1, 'Super admin', $2)", [email, auth.hashPassword(password)]);
      log('created the super admin login for', email);
    } else if (process.env.SUPER_ADMIN_RESET === '1') {
      await q("UPDATE users SET pw_hash = $2, role = 'super', store_id = NULL WHERE id = $1", [r.rows[0].id, auth.hashPassword(password)]);
      log('reset the super admin password for', email);
    }
  } else if (!(await q("SELECT 1 FROM users WHERE role = 'super'")).rows.length) {
    console.warn('No super admin yet: set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD and restart.');
  }
  server.listen(PORT, () => {
    console.log(`Store ordering server on port ${PORT}`);
    console.log('  Database: ', db.isInMemory() ? 'in-memory (set DATABASE_URL to keep data)' : 'Postgres');
    console.log('  AI:       ', AI_READY ? 'on (' + ai.MODEL + ')' : 'off (set ANTHROPIC_API_KEY); using the built-in matcher');
    console.log('  Twilio:   ', TWILIO_READY ? `on (${TWILIO_NUMBER}); give a store WhatsApp number ID ${TWILIO_ID}` : 'off');
    console.log('  WhatsApp: ', WA_TOKEN ? (DRY_RUN ? 'token set, DRY_RUN on (replies are printed, not sent)' : 'live') : 'no WA_TOKEN (replies are printed here)');
  });
})().catch((err) => { console.error('Could not start:', err); process.exit(1); });
