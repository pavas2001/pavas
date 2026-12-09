'use strict';
// Mobile-number login with one-time codes, and cookie sessions.
// OTP delivery: Twilio SMS when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM are set;
// otherwise "test mode", where the code is returned to the browser and shown on screen.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { get, run, DATA_DIR } = require('./db');

const OTP_TTL_MS = 10 * 60e3;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PER_PHONE_PER_HOUR = 5;
const OTP_PER_IP_PER_HOUR = 30;
const SESSION_DAYS = 30;
const COOKIE = 'pc_session';

// Server secret used to hash codes and session tokens. Persisted so restarts keep sessions.
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, 'secret.key');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch {}
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();
const hmac = v => crypto.createHmac('sha256', SECRET).update(v).digest('hex');

const smsConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
const testMode = () => process.env.OTP_MODE === 'test' || !smsConfigured();

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// Accepts Indian 10-digit mobiles (with or without +91 / 0) and other numbers in +E.164 form.
function normPhone(input) {
  const raw = String(input || '').trim();
  const d = raw.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(d)) return '+91' + d;
  if (/^0[6-9]\d{9}$/.test(d)) return '+91' + d.slice(1);
  if (/^91[6-9]\d{9}$/.test(d)) return '+' + d;
  if (raw.startsWith('+') && /^\d{8,15}$/.test(d) && !d.startsWith('91')) return '+' + d;
  return null;
}

async function sendSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body }),
  });
  if (!res.ok) throw new Error('SMS provider returned ' + res.status);
}

// mode: 'signup' | 'login'
async function requestOtp({ phone: input, role, mode, ip }) {
  const phone = normPhone(input);
  if (!phone) throw new HttpError(400, 'Enter a valid mobile number.');
  if (!['customer', 'owner'].includes(role)) throw new HttpError(400, 'Unknown account type.');
  const existing = get('SELECT id FROM users WHERE phone = ? AND role = ?', phone, role);
  if (mode === 'login' && !existing) throw new HttpError(404, 'No account with this number yet. Please sign up first.');
  if (mode === 'signup' && existing) throw new HttpError(409, 'This number already has an account. Please log in.');

  const hourAgo = Date.now() - 3600e3;
  if (get('SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?', phone, hourAgo).n >= OTP_PER_PHONE_PER_HOUR)
    throw new HttpError(429, 'Too many codes requested for this number. Try again in an hour.');
  if (ip && get('SELECT COUNT(*) n FROM otps WHERE ip = ? AND created_at > ?', ip, hourAgo).n >= OTP_PER_IP_PER_HOUR)
    throw new HttpError(429, 'Too many codes requested. Try again later.');

  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  run('UPDATE otps SET used = 1 WHERE phone = ? AND role = ? AND used = 0', phone, role);
  run('INSERT INTO otps (phone, role, code_hash, ip, expires_at, created_at) VALUES (?,?,?,?,?,?)',
    phone, role, hmac(`${phone}|${role}|${code}`), ip || null, Date.now() + OTP_TTL_MS, Date.now());

  if (testMode()) return { phone, testMode: true, testCode: code };
  await sendSms(phone, `${code} is your PomCaff code. It expires in 10 minutes. Do not share it.`);
  return { phone, testMode: false };
}

function checkOtp(phone, role, code) {
  const row = get('SELECT * FROM otps WHERE phone = ? AND role = ? AND used = 0 ORDER BY id DESC LIMIT 1', phone, role);
  if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'This code has expired. Request a new one.');
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong attempts. Request a new code.');
  const want = Buffer.from(row.code_hash, 'hex');
  const got = Buffer.from(hmac(`${phone}|${role}|${String(code || '').trim()}`), 'hex');
  if (!crypto.timingSafeEqual(want, got)) {
    run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', row.id);
    throw new HttpError(400, 'That code is not right. Check it and try again.');
  }
  run('UPDATE otps SET used = 1 WHERE id = ?', row.id);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)', hmac(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}

function setSessionCookie(req, res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/',
    secure: req.secure || process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 864e5,
  });
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function loadUser(req, _res, next) {
  const token = readCookie(req, COOKIE);
  req.user = null;
  if (token) {
    const row = get(`SELECT u.id, u.phone, u.role, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, hmac(token));
    if (row && row.expires_at > Date.now()) req.user = { id: row.id, phone: row.phone, role: row.role, name: row.name };
  }
  next();
}

function logout(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', hmac(token));
  res.clearCookie(COOKIE, { path: '/' });
}

const requireRole = role => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please log in first.'));
  if (role && req.user.role !== role) return next(new HttpError(403, role === 'owner' ? 'This needs a café owner account.' : 'This needs a customer account.'));
  next();
};

module.exports = { HttpError, normPhone, requestOtp, checkOtp, createSession, setSessionCookie, loadUser, logout, requireRole, testMode };
