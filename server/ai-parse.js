/*
  Reads a customer's shopping message with Claude and maps it to catalog products.
  Needs ANTHROPIC_API_KEY. Returns plain ids; StoreCore.hydrate() checks them.
*/
'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const core = require('../shared/store-core.js');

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

const INSTRUCTIONS = `You take orders for an Indian departmental store on WhatsApp. Map the customer's message to product ids from the catalog.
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

// Stock changes, so the catalog goes in the user message; the instructions stay cached.
function catalogText() {
  return core.P.map((p) => `${p.id}|${p.name} ${p.label}|${p.price}|${p.stock ? 'in' : 'OUT'}|${p.al}`).join('\n');
}

/* parse(text) resolves with { add, ask, oos, unknown } in StoreCore's hydrated shape. */
async function parse(text) {
  const response = await getClient().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: [{ type: 'text', text: INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: `Catalog (id|name size|price in rupees|stock|words customers use):\n${catalogText()}\n\nCustomer message: """${String(text).slice(0, 600)}"""`
    }]
  });
  if (response.stop_reason === 'refusal') throw new Error('The AI declined this message');
  const block = response.content.find((b) => b.type === 'text');
  let json;
  try { json = JSON.parse(block ? block.text : ''); } catch (e) { throw new Error('The AI reply was not valid JSON'); }
  return core.hydrate(json);
}

function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY. Details: ' + err.message;
  if (err instanceof Anthropic.RateLimitError) return 'Too many AI requests right now. Try again in a minute.';
  if (err instanceof Anthropic.BadRequestError) return 'The AI request was rejected: ' + err.message;
  if (err instanceof Anthropic.APIError) return 'AI service error' + (err.status ? ' ' + err.status : '') + ': ' + err.message;
  return err && err.message ? err.message : String(err);
}

module.exports = { parse, describeError, MODEL };
