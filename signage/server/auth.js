'use strict';
const crypto = require('node:crypto');
const { get, run } = require('./db');

const ROLES = ['admin', 'manager', 'staff'];

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${crypto.scryptSync(String(pw), salt, 64).toString('base64')}`;
}
function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 64);
  const want = Buffer.from(h, 'base64');
  return want.length === hash.length && crypto.timingSafeEqual(want, hash);
}
function createSession(userId) {
  const t = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', t, userId, new Date(Date.now() + 7 * 86400e3).toISOString());
  run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
  return t;
}
function userFromToken(t) {
  if (!t) return null;
  const s = get('SELECT * FROM sessions WHERE token = ?', t);
  if (!s || s.expires_at < new Date().toISOString()) return null;
  const u = get('SELECT id, name, username, role, phone, active FROM users WHERE id = ?', s.user_id);
  return u && u.active ? u : null;
}

const fails = new Map();
function throttle(key) {
  const f = fails.get(key);
  return f && f.count >= 10 && Date.now() - f.first < 15 * 60e3;
}
function noteFail(key) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > 15 * 60e3) fails.set(key, { count: 1, first: Date.now() });
  else f.count++;
}

function ensureAdmin() {
  if (get('SELECT id FROM users LIMIT 1')) return null;
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
  run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', 'Administrator', 'admin', hashPassword(pw), 'admin');
  return pw;
}

module.exports = { ROLES, hashPassword, verifyPassword, createSession, userFromToken, throttle, noteFail, fails, ensureAdmin };
