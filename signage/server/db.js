'use strict';
// Signage work management — database (Node's built-in SQLite, nothing to install).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB_FILE = process.env.SIGNAGE_DB || path.join(__dirname, '..', 'data', 'signage.db');
if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', phone TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, company TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '',
  address TEXT DEFAULT '', gstin TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, job_no TEXT NOT NULL UNIQUE, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  title TEXT NOT NULL, job_type TEXT DEFAULT '', site_location TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'enquiry', priority TEXT NOT NULL DEFAULT 'normal',
  enquiry_date TEXT, due_date TEXT, completed_date TEXT,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  discount REAL NOT NULL DEFAULT 0, gst_rate REAL NOT NULL DEFAULT 18, source TEXT DEFAULT '',
  notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT ${NOW}, updated_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS jobs_client ON jobs(client_id);
CREATE TABLE IF NOT EXISTS job_items (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '', sign_type TEXT DEFAULT '', material TEXT DEFAULT '',
  width REAL NOT NULL DEFAULT 0, height REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'ft',
  qty REAL NOT NULL DEFAULT 1, rate_type TEXT NOT NULL DEFAULT 'sqft', rate REAL NOT NULL DEFAULT 0, sort INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS items_job ON job_items(job_id);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  date TEXT NOT NULL, amount REAL NOT NULL, mode TEXT DEFAULT 'cash', reference TEXT DEFAULT '', notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX IF NOT EXISTS payments_job ON payments(job_id);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  date TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'material', description TEXT DEFAULT '', vendor TEXT DEFAULT '',
  amount REAL NOT NULL, created_at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'installation', date TEXT, time TEXT DEFAULT '',
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL, done INTEGER NOT NULL DEFAULT 0, notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sign_type TEXT DEFAULT '', material TEXT DEFAULT '',
  rate_type TEXT NOT NULL DEFAULT 'sqft', rate REAL NOT NULL DEFAULT 0, notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE, user_name TEXT,
  text TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT ${NOW}
);
`);

const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const DEFAULT_SETTINGS = {
  company_name: 'My Signage Works', address: '', phone: '', email: '', gstin: '',
  currency: '₹', gst_rate: 18, job_prefix: 'SG', default_unit: 'ft',
  bank_details: '', quote_terms: '50% advance with order. Balance on installation.\nPrices valid for 15 days.',
  sign_types: ['Flex board', 'ACP board', 'Glow sign box', 'LED letter board', 'Acrylic letters', 'SS letters', 'Vinyl / sticker', 'One-way vision', 'Hoarding', 'Standee', 'Name board', 'Neon sign', 'Signage pylon', 'Wall graphics', 'Other'],
};
function getSetting(k) {
  const r = get('SELECT value FROM settings WHERE key = ?', k);
  return r ? JSON.parse(r.value) : DEFAULT_SETTINGS[k];
}
function allSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = JSON.parse(r.value);
  return out;
}
function setSetting(k, v) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));
}

module.exports = { db, all, get, run, tx, getSetting, allSettings, setSetting, DEFAULT_SETTINGS };
