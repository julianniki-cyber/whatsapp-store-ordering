/*
  Database: Postgres when DATABASE_URL is set (Render Postgres in production).
  Without it, an in-memory Postgres (pg-mem) is used so the server runs on a laptop
  with no setup; that data is lost when the server stops.
*/
'use strict';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS stores (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    wa_phone_id TEXT UNIQUE,
    display_phone TEXT NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    order_seq INTEGER NOT NULL DEFAULT 1000,
    facts TEXT NOT NULL DEFAULT '',
    feed_key TEXT NOT NULL DEFAULT '',
    catalog_id TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    pw_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    size_value DOUBLE PRECISION NOT NULL DEFAULT 1,
    size_unit TEXT NOT NULL DEFAULT 'pc',
    label TEXT NOT NULL DEFAULT '',
    price DOUBLE PRECISION NOT NULL DEFAULT 0,
    category TEXT NOT NULL DEFAULT 'Other',
    aliases TEXT NOT NULL DEFAULT '',
    in_stock BOOLEAN NOT NULL DEFAULT TRUE,
    image_ver INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (store_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    last_order JSONB,
    chat JSONB,
    last_msg_at TIMESTAMPTZ,
    PRIMARY KEY (store_id, phone)
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    no INTEGER NOT NULL,
    phone TEXT NOT NULL,
    cust TEXT NOT NULL DEFAULT '',
    addr TEXT NOT NULL DEFAULT '',
    items JSONB NOT NULL,
    mode TEXT NOT NULL,
    pay TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'New',
    said JSONB,
    test BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ,
    UNIQUE (store_id, no)
  )`,
  `CREATE TABLE IF NOT EXISTS questions (
    id SERIAL PRIMARY KEY,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    phone TEXT NOT NULL,
    cust TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    answer TEXT NOT NULL DEFAULT '',
    reply TEXT NOT NULL DEFAULT '',
    done BOOLEAN NOT NULL DEFAULT FALSE,
    test BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS product_images (
    product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
    store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`
];
// Columns added after the first release. Each runs once; "already exists" errors are ignored.
const MIGRATIONS = [
  `ALTER TABLE stores ADD COLUMN IF NOT EXISTS facts TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE stores ADD COLUMN IF NOT EXISTS feed_key TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE stores ADD COLUMN IF NOT EXISTS catalog_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS image_ver INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE questions ADD COLUMN IF NOT EXISTS reply TEXT NOT NULL DEFAULT ''`
];

let pool;
let inMemory = false;

function connect() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = require('pg');
    // Render's internal database URL (host like "dpg-abc123-a", no dots) and localhost need no SSL; external hosts do.
    let host = '';
    try { host = new URL(url).hostname; } catch (e) { /* leave empty */ }
    const ssl = !host || host === 'localhost' || host === '127.0.0.1' || !host.includes('.') ? false : { rejectUnauthorized: false };
    pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === '0' ? false : ssl, max: 5 });
  } else {
    const { newDb } = require('pg-mem');
    const mem = newDb();
    const { Pool } = mem.adapters.createPg();
    pool = new Pool();
    inMemory = true;
  }
}

async function init() {
  connect();
  for (const sql of SCHEMA) await pool.query(sql);
  for (const sql of MIGRATIONS) { try { await pool.query(sql); } catch (e) { /* already there */ } }
}

const q = (sql, params) => pool.query(sql, params);
// Runs fn(client) inside a transaction.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { init, q, tx, isInMemory: () => inMemory };
