/* Passwords (scrypt) and login sessions (random tokens, stored hashed). */
'use strict';

const crypto = require('crypto');
const { q } = require('./db');

const SESSION_DAYS = 30;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = crypto.scryptSync(String(pw), salt, 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// Easy to read aloud or type from a phone: no 0/O or 1/l.
function newPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(12), (b) => chars[b % chars.length]).join('');
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sha(token), userId, new Date(Date.now() + SESSION_DAYS * 864e5)]);
  return token;
}
async function endSession(token) {
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
}
// Resolves with the signed-in user, or null.
async function userFromToken(token) {
  if (!token) return null;
  const r = await q(
    `SELECT u.id, u.role, u.email, u.name, u.store_id, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1`, [sha(token)]);
  const u = r.rows[0];
  if (!u) return null;
  if (new Date(u.expires_at) < new Date()) { await endSession(token); return null; }
  return { id: u.id, role: u.role, email: u.email, name: u.name, storeId: u.store_id };
}

module.exports = { hashPassword, checkPassword, newPassword, createSession, endSession, userFromToken };
