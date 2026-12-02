/*
  WhatsApp Store Ordering: server.

  - POST /parse            reads a shopping message with Claude (used by the web demo)
  - GET/POST /webhook      Meta sends incoming WhatsApp messages here; the bot replies
  - GET /orders            orders placed on WhatsApp, for the owner's dashboard   (server key)
  - POST /orders/status    move an order along and message the customer          (server key)
  - GET /products          stock of every product                                  (server key)
  - POST /products/stock   switch a product in or out of stock                     (server key)
  - GET /health            what is configured

  Needs Node.js 18 or newer. Start: cd server, npm install, npm start.
  Settings come from server/.env (see .env.example) or the host's environment.
*/
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* ---------- load .env without extra packages ---------- */
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
}
// Pasted keys often carry spaces or quotes.
const cleanKey = (process.env.ANTHROPIC_API_KEY || '').replace(/\s+/g, '').replace(/^["']+|["']+$/g, '');
if (cleanKey) process.env.ANTHROPIC_API_KEY = cleanKey;

const PORT = Number(process.env.PORT || 8787);
const STORE_NAME = process.env.STORE_NAME || 'Sharma General Store';
const WA_TOKEN = process.env.WA_TOKEN || '';
const WA_PHONE_ID = process.env.WA_PHONE_NUMBER_ID || '';
const WA_API_VERSION = process.env.WA_API_VERSION || 'v21.0';
const VERIFY_TOKEN = process.env.WA_VERIFY_TOKEN || '';
const APP_SECRET = process.env.WA_APP_SECRET || '';
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*';
const DRY_RUN = process.env.DRY_RUN === '1';
const PARSE_LIMIT = Number(process.env.PARSE_LIMIT_PER_HOUR || 40);
const AI_READY = Boolean(cleanKey);
const WA_READY = Boolean(WA_TOKEN && WA_PHONE_ID);

const core = require('../shared/store-core.js');
const ai = require('./ai-parse');
const createBot = require('./bot');

/* ---------- data, kept in JSON files in server/data ---------- */
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const file = (n) => path.join(dataDir, n + '.json');
const load = (n, fb) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { return fb; } };
const db = {
  sessions: load('sessions', {}),
  customers: load('customers', {}),
  orders: load('orders', []),
  meta: load('meta', { seq: 5000, outOfStock: null }),
  save() { ['sessions', 'customers', 'orders', 'meta'].forEach((n) => fs.writeFileSync(file(n), JSON.stringify(this[n], null, 1))); }
};
if (Array.isArray(db.meta.outOfStock)) core.P.forEach((p) => { p.stock = !db.meta.outOfStock.includes(p.id); });
const saveStock = () => { db.meta.outOfStock = core.P.filter((p) => !p.stock).map((p) => p.id); db.save(); };

/* ---------- WhatsApp Cloud API ---------- */
const mask = (phone) => String(phone).slice(0, -4) + '****';
async function sendWhatsApp(payload) {
  if (DRY_RUN || !WA_READY) {
    const i = payload.interactive;
    const body = payload.text ? payload.text.body : i ? i.body.text + '  [' + (i.action.buttons ? i.action.buttons.map((b) => b.reply.title).join(' | ') : i.action.button) + ']' : '';
    console.log('[dry run] to', mask(payload.to) + ':', body.replace(/\n/g, ' / '));
    return { dryRun: true };
  }
  const res = await fetch(`https://graph.facebook.com/${WA_API_VERSION}/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((out.error && out.error.message) || 'WhatsApp API error ' + res.status);
  return out;
}

/* ---------- message reading: Claude first, built-in matcher as backup ---------- */
async function parseText(text) {
  if (AI_READY) {
    try { return await ai.parse(text); } catch (err) { console.error('AI parse failed, using built-in matcher:', ai.describeError(err)); }
  }
  return core.local(text);
}

function placeOrder(o) {
  const order = Object.assign({ no: ++db.meta.seq, status: 'New', createdAt: new Date().toISOString() }, o);
  db.orders.unshift(order);
  if (db.orders.length > 1000) db.orders.length = 1000;
  db.save();
  console.log(order.createdAt, 'new order #' + order.no, 'from', mask(order.phone));
  return order;
}

const bot = createBot({ core, parseText, db, send: sendWhatsApp, placeOrder, storeName: STORE_NAME });

/* ---------- HTTP helpers ---------- */
function reply(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOW_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key'
  });
  res.end(JSON.stringify(body));
}
function readRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 300000) { reject(new Error('Request too large')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const json = (raw) => { try { return raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch (e) { throw new Error('Body is not valid JSON'); } };
function isAdmin(req) {
  if (!ADMIN_KEY) return true;
  const got = Buffer.from(String(req.headers['x-admin-key'] || ''));
  const want = Buffer.from(ADMIN_KEY);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function signatureOk(req, raw) {
  if (!APP_SECRET) return true;
  const sig = String(req.headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(raw).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
const hits = {};
function parseAllowed(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const h = (hits[ip] || []).filter((t) => now - t < 3600e3);
  hits[ip] = h;
  if (h.length >= PARSE_LIMIT) return false;
  h.push(now);
  return true;
}

/* ---------- incoming WhatsApp messages: one at a time per customer ---------- */
const queues = {};
const seen = new Set();
function onWebhook(body) {
  (body.entry || []).forEach((entry) => (entry.changes || []).forEach((change) => {
    const v = change.value || {};
    const names = {};
    (v.contacts || []).forEach((c) => { names[c.wa_id] = c.profile && c.profile.name; });
    (v.messages || []).forEach((msg) => {
      if (seen.has(msg.id)) return; // Meta can deliver a message twice
      seen.add(msg.id);
      if (seen.size > 5000) seen.delete(seen.values().next().value);
      const p = msg.from;
      queues[p] = (queues[p] || Promise.resolve()).then(() => bot.handle(msg, names[p])).catch((err) => console.error('reply to', mask(p), 'failed:', err.message));
    });
  }));
}

const FLOW = { Delivery: ['New', 'Packed', 'Out for delivery', 'Delivered'], Pickup: ['New', 'Packed', 'Ready for pickup', 'Picked up'] };

/* ---------- routes ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = req.method + ' ' + url.pathname.replace(/\/+$/, '');
  try {
    if (req.method === 'OPTIONS') return reply(res, 204, {});

    if (route === 'GET ' || route === 'GET /health') {
      return reply(res, 200, { ok: true, store: STORE_NAME, ai: AI_READY, model: ai.MODEL, whatsapp: WA_READY, dryRun: DRY_RUN, adminKey: Boolean(ADMIN_KEY), orders: db.orders.length });
    }

    if (route === 'POST /parse') {
      if (!AI_READY) return reply(res, 503, { error: 'AI is not set up on the server (ANTHROPIC_API_KEY missing).' });
      if (!parseAllowed(req)) return reply(res, 429, { error: 'Too many messages from this device. Try again later.' });
      const { text } = json(await readRaw(req));
      if (!text || typeof text !== 'string') return reply(res, 400, { error: 'Send { "text": "..." }' });
      try {
        return reply(res, 200, core.dehydrate(await ai.parse(text)));
      } catch (err) {
        return reply(res, 502, { error: ai.describeError(err) });
      }
    }

    if (route === 'GET /webhook') {
      if (url.searchParams.get('hub.mode') === 'subscribe' && VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === VERIFY_TOKEN) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(url.searchParams.get('hub.challenge') || '');
      }
      return reply(res, 403, { error: 'Verify token does not match' });
    }
    if (route === 'POST /webhook') {
      const raw = await readRaw(req);
      if (!signatureOk(req, raw)) return reply(res, 401, { error: 'Bad signature' });
      reply(res, 200, { ok: true }); // answer Meta at once; replies go out afterwards
      return onWebhook(json(raw));
    }

    // Everything below is for the owner's dashboard.
    if (!isAdmin(req)) return reply(res, 401, { error: 'Wrong or missing server key' });

    if (route === 'GET /orders') {
      const customers = db.customers;
      return reply(res, 200, { orders: db.orders.slice(0, 200).map((o) => Object.assign({}, o, { lastMsgAt: (customers[o.phone] || {}).lastMsgAt || o.createdAt })) });
    }
    if (route === 'POST /orders/status') {
      const { no, status } = json(await readRaw(req));
      const order = db.orders.find((o) => o.no === Number(no));
      if (!order) return reply(res, 404, { error: 'No such order' });
      const allowed = (FLOW[order.mode] || FLOW.Pickup).concat('Cancelled');
      if (!allowed.includes(status)) return reply(res, 400, { error: 'Unknown status for this order' });
      order.status = status;
      order.updatedAt = new Date().toISOString();
      db.save();
      let notified = false, error = null;
      const msg = bot.statusText(order);
      if (msg) {
        try { await bot.text(order.phone, msg); notified = true; } catch (err) {
          error = err.message;
          console.error('status message to', mask(order.phone), 'failed:', err.message);
        }
      }
      return reply(res, 200, { order, notified, error, dryRun: DRY_RUN || !WA_READY });
    }
    if (route === 'GET /products') {
      return reply(res, 200, { products: core.P.map((p) => ({ id: p.id, stock: p.stock })) });
    }
    if (route === 'POST /products/stock') {
      const { id, stock } = json(await readRaw(req));
      if (!core.has(core.byId, String(id))) return reply(res, 404, { error: 'No such product' });
      core.byId[id].stock = Boolean(stock);
      saveStock();
      return reply(res, 200, { id, stock: core.byId[id].stock });
    }
    return reply(res, 404, { error: 'Not found' });
  } catch (err) {
    if (!res.headersSent) reply(res, 400, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`${STORE_NAME} ordering server on port ${PORT}`);
  console.log('  AI:       ', AI_READY ? 'on (' + ai.MODEL + ')' : 'off (set ANTHROPIC_API_KEY); using the built-in matcher');
  console.log('  WhatsApp: ', WA_READY ? (DRY_RUN ? 'configured, DRY_RUN on (replies are printed, not sent)' : 'live') : 'not configured (replies are printed here)');
  console.log('  Server key:', ADMIN_KEY ? 'required' : 'not set (anyone can open the dashboard routes)');
});
