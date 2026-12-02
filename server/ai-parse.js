/*
  Reads a customer's shopping message with Claude and maps it to catalog products.
  Needs ANTHROPIC_API_KEY. Returns plain ids; StoreCore.hydrate() checks them.
*/
'use strict';

const Anthropic = require('@anthropic-ai/sdk');

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';

const ITEM = { type: 'object', properties: { id: { type: 'string' }, qty: { type: 'integer' } }, required: ['id', 'qty'], additionalProperties: false };
const SCHEMA = {
  type: 'object',
  properties: {
    add: { type: 'array', items: ITEM },
    ask: {
      type: 'array',
      items: {
        type: 'object',
        properties: { said: { type: 'string' }, qty: { type: 'integer' }, options: { type: 'array', items: { type: 'string' } } },
        required: ['said', 'qty', 'options'], additionalProperties: false
      }
    },
    oos: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, qty: { type: 'integer' }, sub: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
        required: ['id', 'qty', 'sub'], additionalProperties: false
      }
    },
    unknown: { type: 'array', items: { type: 'string' } }
  },
  required: ['add', 'ask', 'oos', 'unknown'],
  additionalProperties: false
};

const INSTRUCTIONS = `You take orders for an Indian store on WhatsApp. Map the customer's message to product ids from the catalog.
- Customers write in English, Hindi, Hinglish or other Indian languages, often misspelled.
- Convert quantities to a number of packs of the listed size. Examples: "2 kg sugar" with a 1 kg pack is qty 2; "1 dozen eggs" with a 6 pcs pack is qty 2; "2 litre milk" prefers the 1 L pack, qty 2.
- If a mention fits several products and no brand or size decides it, put it in "ask" with up to 4 option ids.
- If the best product is OUT of stock, put it in "oos" with the id of a similar in-stock substitute as "sub", or null.
- Put mentions with no sensible match in "unknown", using the customer's words.
- Ignore greetings and filler words. Use only ids from the catalog.`;

let client;
function getClient() {
  if (!client) client = new Anthropic(); // reads ANTHROPIC_API_KEY
  return client;
}

/* parse(cat, text): cat is StoreCore.build(products) for one store.
   Resolves with { add, ask, oos, unknown } in StoreCore's hydrated shape.
   Each store's catalog and stock differ, so the catalog goes in the user message; the instructions stay cached. */
async function parse(cat, text) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: `Catalog (id|name size|price in rupees|stock|words customers use):\n${cat.catalogText()}\n\nCustomer message: """${String(text).slice(0, 600)}"""`
    }]
  });
  if (response.stop_reason === 'refusal') throw new Error('The AI declined this message');
  const block = response.content.find((b) => b.type === 'text');
  let json;
  try { json = JSON.parse(block ? block.text : ''); } catch (e) { throw new Error('The AI reply was not valid JSON'); }
  return cat.hydrate(json);
}

async function jsonCall({ system, user, schema, maxTokens }) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens || 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }]
  });
  if (response.stop_reason === 'refusal') throw new Error('The AI declined this message');
  if (response.stop_reason === 'max_tokens') throw new Error('The AI reply was cut off');
  const block = response.content.find((b) => b.type === 'text');
  try { return JSON.parse(block ? block.text : ''); } catch (e) { throw new Error('The AI reply was not valid JSON'); }
}

/* ---------- understand(): one WhatsApp message in any language ---------- */
const UNDERSTAND_SCHEMA = {
  type: 'object',
  properties: {
    language: { type: 'string' },
    add: SCHEMA.properties.add,
    ask: SCHEMA.properties.ask,
    oos: SCHEMA.properties.oos,
    unknown: SCHEMA.properties.unknown,
    remove: { type: 'array', items: { type: 'string' } },
    repeatLast: { type: 'boolean' },
    showCart: { type: 'boolean' },
    checkout: { type: 'boolean' },
    answer: { type: 'string' },
    handoff: { type: 'boolean' }
  },
  required: ['language', 'add', 'ask', 'oos', 'unknown', 'remove', 'repeatLast', 'showCart', 'checkout', 'answer', 'handoff'],
  additionalProperties: false
};

const UNDERSTAND_INSTRUCTIONS = `You are the WhatsApp ordering assistant for an Indian store. For each customer message you return JSON saying what to do. The app builds the cart, sends the buttons and handles checkout; you fill the fields.

Fields:
- language: the language and script the customer wrote in, e.g. "English", "Hindi", "Hinglish (Hindi in English letters)", "Tamil", "Tanglish (Tamil in English letters)", "Kannada", "Telugu", "Malayalam", "Bengali", "Marathi", "Gujarati". If the message is only numbers, product names or "ok", keep the language of the recent conversation, or "English" if there is none.
- add / ask / oos / unknown: products the customer wants to order now (rules below). Empty when they are not ordering.
- remove: ids of products they want taken out of their cart.
- repeatLast: true when they ask for the same items as their previous order.
- showCart: true when they ask to see their cart or its total.
- checkout: true when they say they are done and want to place the order.
- answer: your reply for everything that is not an order or a cart action: greetings, questions about the store, delivery, timings, charges, payment, returns, prices, complaints, thanks, small talk. Write it in the customer's language and script. Use only the store information and catalog below; never invent timings, delivery areas, charges, offers, discounts or policies. If the answer is not there, say you will check with the store and they will reply here soon, and set handoff to true. Keep it short, like a helpful shopkeeper on WhatsApp: 1 to 4 short lines, plain text, *bold* allowed for a key detail, at most one emoji. When greeting, welcome them to the store and say they can type their shopping list in any language. Leave answer empty when the message is only an order or a cart action, because the app replies to those itself.
- handoff: true when store staff must follow up personally: a question the store information does not answer, a complaint, a problem with an earlier order, a request for a call, or anything urgent.

Product rules:
- Map each product mentioned to ids from the catalog. Customers write in any language or script, often misspelled.
- Quantities are packs of the listed size: "2 kg sugar" with a 1 kg pack is qty 2; "1 dozen eggs" with a 6 pcs pack is qty 2; "2 litre milk" prefers the 1 L pack, qty 2.
- If a mention fits several products and no brand or size decides it, put it in "ask" with up to 4 option ids; "said" is the item in the customer's own words.
- If the best product is OUT of stock, put it in "oos" with the id of a similar in-stock substitute as "sub", or null.
- Mentions with no sensible match go in "unknown", in the customer's words.
- A question about a price or whether something is available ("how much is ghee?", "do you have paneer?") is a question: answer it from the catalog and do not add it to the cart.
- Use only ids from the catalog.`;

/* understand(cat, { storeName, facts, history, cart, text })
   Resolves with { language, order (hydrated add/ask/oos/unknown), remove, repeatLast, showCart, checkout, answer, handoff }. */
async function understand(cat, { storeName, facts, history, cart, text }) {
  const storeBlock = `Store: ${storeName}\n\nStore information (from the store owner):\n${String(facts || '').trim() || '(none given)'}\n\nCatalog (id|name size|price in rupees|stock|words customers use):\n${cat.catalogText() || '(no products yet)'}`;
  const hist = (history || []).map((h) => `${h.role === 'user' ? 'Customer' : 'Store'}: ${h.text}`).join('\n') || '(none)';
  const j = await jsonCall({
    system: [
      { type: 'text', text: UNDERSTAND_INSTRUCTIONS, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: storeBlock, cache_control: { type: 'ephemeral' } }
    ],
    user: `Recent conversation (oldest first):\n${hist}\n\nCustomer's cart now: ${cart || 'empty'}\n\nNew customer message: """${String(text).slice(0, 1000)}"""`,
    schema: UNDERSTAND_SCHEMA
  });
  const has = (id) => Object.prototype.hasOwnProperty.call(cat.byId, String(id));
  return {
    language: String(j.language || 'English').slice(0, 60),
    order: cat.hydrate(j),
    remove: (j.remove || []).filter(has).map(String),
    repeatLast: Boolean(j.repeatLast),
    showCart: Boolean(j.showCart),
    checkout: Boolean(j.checkout),
    answer: String(j.answer || '').trim().slice(0, 1500),
    handoff: Boolean(j.handoff)
  };
}

/* ---------- translate(): the bot's own messages into the customer's language ---------- */
const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: { translations: { type: 'array', items: { type: 'string' } } },
  required: ['translations'],
  additionalProperties: false
};
const TRANSLATE_INSTRUCTIONS = `You translate WhatsApp messages and button labels from an Indian store's ordering bot into the customer's language.
- Write in the script the customer uses: for "Hinglish (Hindi in English letters)" write Hindi in English letters; for "Hindi" use Devanagari; for "Tanglish" write Tamil in English letters.
- Keep product names, brand names, pack sizes, prices, ₹ amounts, order numbers, addresses and *bold* markers exactly as they are. Keep line breaks.
- Sound natural and friendly, like a local shopkeeper.
- Each item has a maximum length in characters. Stay within it, shortening the wording if needed; button labels are very short.
- Return exactly one translation per item, in the same order.`;

/* translate(language, items: [{ text, max }]) resolves with translated strings (same order). */
async function translate(language, items) {
  const j = await jsonCall({
    system: [{ type: 'text', text: TRANSLATE_INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
    user: `Translate into: ${language}\n\nItems (JSON):\n${JSON.stringify(items.map((x, i) => ({ n: i + 1, max: x.max, text: x.text })))}`,
    schema: TRANSLATE_SCHEMA,
    maxTokens: 8000
  });
  const out = j.translations || [];
  if (out.length !== items.length) throw new Error('Translation count did not match');
  return out.map((t, i) => { t = String(t || '').trim() || items[i].text; return t.length > items[i].max ? t.slice(0, items[i].max - 1) + '…' : t; });
}

function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY. Details: ' + err.message;
  if (err instanceof Anthropic.RateLimitError) return 'Too many AI requests right now. Try again in a minute.';
  if (err instanceof Anthropic.BadRequestError) return 'The AI request was rejected: ' + err.message;
  if (err instanceof Anthropic.APIError) return 'AI service error' + (err.status ? ' ' + err.status : '') + ': ' + err.message;
  return err && err.message ? err.message : String(err);
}

module.exports = { parse, understand, translate, describeError, MODEL };
