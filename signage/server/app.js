'use strict';
const path = require('node:path');
const express = require('express');
const { all, get, run, tx, allSettings, setSetting, getSetting, DEFAULT_SETTINGS } = require('./db');
const auth = require('./auth');
const C = require('./calc');
const excel = require('./excel');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => new HttpError(400, msg);
const today = () => new Date().toISOString().slice(0, 10);
const str = (v, max = 2000) => (v == null ? '' : String(v).trim().slice(0, max));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const dateOrNull = v => (v && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
const oneOf = (v, list, dflt) => (list.includes(v) ? v : dflt);

function log(jobId, user, text) {
  run('INSERT INTO activity (job_id, user_name, text) VALUES (?, ?, ?)', jobId, user ? user.name : 'system', text);
}

// ---------- jobs: loading with totals ----------
function itemsFor(jobIds) {
  if (!jobIds.length) return new Map();
  const map = new Map(jobIds.map(id => [id, []]));
  for (const it of all(`SELECT * FROM job_items WHERE job_id IN (${jobIds.map(() => '?').join(',')}) ORDER BY sort, id`, ...jobIds)) map.get(it.job_id).push(it);
  return map;
}
function paidFor(jobIds) {
  if (!jobIds.length) return new Map();
  return new Map(all(`SELECT job_id, SUM(amount) AS paid FROM payments WHERE job_id IN (${jobIds.map(() => '?').join(',')}) GROUP BY job_id`, ...jobIds).map(r => [r.job_id, r.paid]));
}
function withTotals(jobs) {
  const ids = jobs.map(j => j.id);
  const items = itemsFor(ids), paid = paidFor(ids);
  const t = today();
  return jobs.map(j => ({
    ...j, ...C.jobTotals(j, items.get(j.id), paid.get(j.id) || 0),
    overdue: !!(j.due_date && j.due_date < t && C.OPEN_STATUSES.includes(j.status)),
  }));
}
const JOB_SELECT = `SELECT j.*, c.name AS client_name, c.phone AS client_phone, c.company AS client_company, u.name AS assigned_name
  FROM jobs j LEFT JOIN clients c ON c.id = j.client_id LEFT JOIN users u ON u.id = j.assigned_to`;

function loadJob(id) {
  const j = get(`${JOB_SELECT} WHERE j.id = ?`, id);
  if (!j) throw new HttpError(404, 'Job not found');
  const [job] = withTotals([j]);
  job.items = all('SELECT * FROM job_items WHERE job_id = ? ORDER BY sort, id', id).map(C.decorateItem);
  job.payments = all('SELECT * FROM payments WHERE job_id = ? ORDER BY date, id', id);
  job.expenses = all('SELECT * FROM expenses WHERE job_id = ? ORDER BY date, id', id);
  job.tasks = all('SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE job_id = ? ORDER BY date IS NULL, date, time', id);
  job.activity = all('SELECT * FROM activity WHERE job_id = ? ORDER BY id DESC LIMIT 200', id);
  job.client = job.client_id ? get('SELECT * FROM clients WHERE id = ?', job.client_id) : null;
  job.expense_total = C.r2(job.expenses.reduce((s, e) => s + e.amount, 0));
  job.profit = C.r2(job.taxable - job.expense_total);
  return job;
}

function nextJobNo() {
  const prefix = str(getSetting('job_prefix'), 10) || 'SG';
  const year = new Date().getFullYear();
  const base = `${prefix}-${year}-`;
  const last = get('SELECT job_no FROM jobs WHERE job_no LIKE ? ORDER BY length(job_no) DESC, job_no DESC LIMIT 1', base + '%');
  const n = last ? (parseInt(last.job_no.slice(base.length), 10) || 0) + 1 : 1;
  return base + String(n).padStart(4, '0');
}

function cleanItem(it, i) {
  return {
    description: str(it.description, 500), sign_type: str(it.sign_type, 100), material: str(it.material, 200),
    width: num(it.width), height: num(it.height), unit: oneOf(it.unit, C.UNITS, 'ft'),
    qty: it.qty === undefined || it.qty === '' ? 1 : num(it.qty), rate_type: oneOf(it.rate_type, C.RATE_TYPES, 'sqft'),
    rate: num(it.rate), sort: i,
  };
}
function saveItems(jobId, items) {
  run('DELETE FROM job_items WHERE job_id = ?', jobId);
  (items || []).map(cleanItem).filter(it => it.description || it.rate || it.width).forEach(it => {
    run(`INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, jobId, it.description, it.sign_type, it.material, it.width, it.height, it.unit, it.qty, it.rate_type, it.rate, it.sort);
  });
}
const JOB_FIELDS = {
  title: v => str(v, 300), job_type: v => str(v, 100), site_location: v => str(v, 500),
  status: v => oneOf(v, C.STATUSES, 'enquiry'), priority: v => oneOf(v, C.PRIORITIES, 'normal'),
  enquiry_date: dateOrNull, due_date: dateOrNull, completed_date: dateOrNull,
  client_id: v => (v ? num(v) || null : null), assigned_to: v => (v ? num(v) || null : null),
  discount: num, gst_rate: num, source: v => str(v, 100), notes: v => str(v, 5000),
};

function createJob(body, user) {
  const title = str(body.title, 300);
  if (!title) throw bad('Job title is required');
  if (body.client_id && !get('SELECT id FROM clients WHERE id = ?', body.client_id)) throw bad('Client not found');
  const f = {};
  for (const [k, fn] of Object.entries(JOB_FIELDS)) f[k] = fn(body[k]);
  if (body.gst_rate === undefined || body.gst_rate === '') f.gst_rate = num(getSetting('gst_rate'));
  f.enquiry_date = f.enquiry_date || today();
  if (f.status === 'completed' && !f.completed_date) f.completed_date = today();
  const job_no = str(body.job_no, 40) && !get('SELECT id FROM jobs WHERE job_no = ?', str(body.job_no, 40)) ? str(body.job_no, 40) : nextJobNo();
  const keys = Object.keys(f);
  const r = run(`INSERT INTO jobs (job_no, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`, job_no, ...keys.map(k => f[k]));
  const id = Number(r.lastInsertRowid);
  saveItems(id, body.items);
  log(id, user, `Job created (${f.status.replace('_', ' ')})`);
  return id;
}

function updateJob(id, body, user) {
  const old = get('SELECT * FROM jobs WHERE id = ?', id);
  if (!old) throw new HttpError(404, 'Job not found');
  const f = {};
  for (const [k, fn] of Object.entries(JOB_FIELDS)) if (k in body) f[k] = fn(body[k]);
  if ('title' in f && !f.title) throw bad('Job title is required');
  if (f.status && f.status !== old.status) {
    log(id, user, `Status: ${old.status.replace('_', ' ')} → ${f.status.replace('_', ' ')}`);
    if (f.status === 'completed' && !('completed_date' in body && f.completed_date)) f.completed_date = old.completed_date || today();
    if (f.status !== 'completed' && !('completed_date' in body)) f.completed_date = null;
  }
  const keys = Object.keys(f);
  if (keys.length) run(`UPDATE jobs SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, ...keys.map(k => f[k]), id);
  if (Array.isArray(body.items)) saveItems(id, body.items);
}

// ---------- reports ----------
function monthKey(d) { return String(d || '').slice(0, 7); }
function report(from, to) {
  const jobs = withTotals(all(`${JOB_SELECT} WHERE j.status != 'cancelled'`));
  const inRange = d => d && d >= from && d <= to;
  const billed = jobs.filter(j => ['completed'].includes(j.status) ? inRange(j.completed_date) : false);
  const booked = jobs.filter(j => inRange(j.enquiry_date) && !['enquiry', 'site_visit', 'quoted', 'on_hold'].includes(j.status));
  const pays = all('SELECT p.*, j.job_no FROM payments p JOIN jobs j ON j.id = p.job_id WHERE p.date BETWEEN ? AND ?', from, to);
  const exps = all('SELECT * FROM expenses WHERE date BETWEEN ? AND ?', from, to);
  const months = new Map();
  const m = k => { if (!months.has(k)) months.set(k, { month: k, completed_value: 0, collected: 0, expenses: 0, jobs_completed: 0, sqft: 0 }); return months.get(k); };
  for (const j of billed) { const x = m(monthKey(j.completed_date)); x.completed_value += j.total; x.jobs_completed++; x.sqft += j.sqft; }
  for (const p of pays) m(monthKey(p.date)).collected += p.amount;
  for (const e of exps) m(monthKey(e.date)).expenses += e.amount;
  const monthly = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map(x => ({ ...x, completed_value: C.r2(x.completed_value), collected: C.r2(x.collected), expenses: C.r2(x.expenses), sqft: C.r2(x.sqft), net_cash: C.r2(x.collected - x.expenses) }));

  const byType = new Map();
  const items = itemsFor(booked.map(j => j.id));
  for (const j of booked) for (const it of items.get(j.id)) {
    const k = it.sign_type || j.job_type || 'Unspecified';
    const x = byType.get(k) || { sign_type: k, items: 0, sqft: 0, value: 0 };
    x.items++; x.sqft += C.itemSqft(it) * it.qty; x.value += C.itemAmount(it);
    byType.set(k, x);
  }
  const expByCat = new Map();
  for (const e of exps) expByCat.set(e.category, (expByCat.get(e.category) || 0) + e.amount);
  const payByMode = new Map();
  for (const p of pays) payByMode.set(p.mode, (payByMode.get(p.mode) || 0) + p.amount);

  const outstanding = new Map();
  for (const j of jobs) if (j.balance > 0.5 && !['enquiry', 'site_visit', 'quoted'].includes(j.status)) {
    const k = j.client_id || 0;
    const x = outstanding.get(k) || { client_id: j.client_id, client_name: j.client_name || '(no client)', client_phone: j.client_phone || '', jobs: 0, balance: 0 };
    x.jobs++; x.balance += j.balance; outstanding.set(k, x);
  }
  const sum = (a, f) => C.r2(a.reduce((s, x) => s + f(x), 0));
  return {
    from, to,
    summary: {
      jobs_booked: booked.length, booked_value: sum(booked, j => j.total),
      jobs_completed: billed.length, completed_value: sum(billed, j => j.total),
      collected: sum(pays, p => p.amount), expenses: sum(exps, e => e.amount),
      net_cash: C.r2(sum(pays, p => p.amount) - sum(exps, e => e.amount)), sqft_completed: sum(billed, j => j.sqft),
    },
    monthly,
    by_sign_type: [...byType.values()].map(x => ({ ...x, sqft: C.r2(x.sqft), value: C.r2(x.value) })).sort((a, b) => b.value - a.value),
    expenses_by_category: [...expByCat].map(([category, amount]) => ({ category, amount: C.r2(amount) })).sort((a, b) => b.amount - a.amount),
    payments_by_mode: [...payByMode].map(([mode, amount]) => ({ mode, amount: C.r2(amount) })).sort((a, b) => b.amount - a.amount),
    outstanding: [...outstanding.values()].map(x => ({ ...x, balance: C.r2(x.balance) })).sort((a, b) => b.balance - a.balance),
  };
}

// ---------- app ----------
function createApp() {
  const app = express();
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
    next();
  });
  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

  const api = express.Router();
  api.use(express.json({ limit: '20mb' }));

  api.post('/login', (req, res) => {
    const username = str(req.body.username, 100), key = `${req.ip}|${username.toLowerCase()}`;
    if (auth.throttle(key)) throw new HttpError(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    const u = get('SELECT * FROM users WHERE username = ? AND active = 1', username);
    if (!u || !auth.verifyPassword(str(req.body.password, 200), u.password_hash)) { auth.noteFail(key); throw new HttpError(401, 'Wrong username or password'); }
    auth.fails.delete(key);
    res.json({ token: auth.createSession(u.id), user: { id: u.id, name: u.name, username: u.username, role: u.role } });
  });

  // everything below needs a signed-in user
  api.use((req, res, next) => {
    const h = req.get('authorization') || '';
    req.user = auth.userFromToken(h.startsWith('Bearer ') ? h.slice(7) : req.query.token);
    if (!req.user) throw new HttpError(401, 'Please sign in');
    next();
  });
  const role = (...roles) => (req, res, next) => { if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have permission for this'); next(); };
  const managers = role('admin', 'manager');
  const admins = role('admin');

  api.post('/logout', (req, res) => { run('DELETE FROM sessions WHERE user_id = ? AND token = ?', req.user.id, (req.get('authorization') || '').slice(7)); res.json({ ok: true }); });
  api.get('/me', (req, res) => res.json(req.user));
  api.get('/meta', (req, res) => res.json({
    user: req.user, settings: allSettings(), statuses: C.STATUSES, open_statuses: C.OPEN_STATUSES, priorities: C.PRIORITIES,
    units: C.UNITS, rate_types: C.RATE_TYPES, pay_modes: C.PAY_MODES, expense_categories: C.EXPENSE_CATEGORIES, task_kinds: C.TASK_KINDS,
    users: all('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name'), roles: auth.ROLES,
  }));
  api.post('/password', (req, res) => {
    const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
    if (!auth.verifyPassword(str(req.body.current, 200), u.password_hash)) throw bad('Current password is wrong');
    if (str(req.body.password, 200).length < 6) throw bad('New password must be at least 6 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(req.body.password), u.id);
    res.json({ ok: true });
  });

  // settings & users
  api.put('/settings', admins, (req, res) => {
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in req.body) {
      let v = req.body[k];
      if (k === 'gst_rate') v = num(v);
      else if (k === 'sign_types') v = (Array.isArray(v) ? v : String(v).split('\n')).map(s => str(s, 100)).filter(Boolean);
      else v = str(v, 3000);
      setSetting(k, v);
    }
    res.json(allSettings());
  });
  api.get('/users', managers, (req, res) => res.json(all('SELECT id, name, username, role, phone, active, created_at FROM users ORDER BY active DESC, name')));
  api.post('/users', admins, (req, res) => {
    const name = str(req.body.name, 100), username = str(req.body.username, 50), pw = str(req.body.password, 200);
    if (!name || !username) throw bad('Name and username are required');
    if (pw.length < 6) throw bad('Password must be at least 6 characters');
    if (get('SELECT id FROM users WHERE username = ?', username)) throw bad('That username is taken');
    const r = run('INSERT INTO users (name, username, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)', name, username, auth.hashPassword(pw), oneOf(req.body.role, auth.ROLES, 'staff'), str(req.body.phone, 30));
    res.json({ id: Number(r.lastInsertRowid) });
  });
  api.put('/users/:id', admins, (req, res) => {
    const u = get('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) throw new HttpError(404, 'User not found');
    const roleV = oneOf(req.body.role, auth.ROLES, u.role), active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
    if (u.id === req.user.id && (roleV !== 'admin' || !active)) throw bad('You cannot remove your own admin access');
    run('UPDATE users SET name = ?, role = ?, phone = ?, active = ? WHERE id = ?', str(req.body.name, 100) || u.name, roleV, str(req.body.phone ?? u.phone, 30), active, u.id);
    if (req.body.password) {
      if (String(req.body.password).length < 6) throw bad('Password must be at least 6 characters');
      run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(req.body.password), u.id);
      run('DELETE FROM sessions WHERE user_id = ?', u.id);
    }
    if (!active) run('DELETE FROM sessions WHERE user_id = ?', u.id);
    res.json({ ok: true });
  });

  // clients
  api.get('/clients', (req, res) => {
    const q = `%${str(req.query.q, 100)}%`;
    const clients = all(`SELECT * FROM clients WHERE name LIKE ? OR company LIKE ? OR phone LIKE ? ORDER BY name`, q, q, q);
    const jobs = withTotals(all('SELECT * FROM jobs WHERE client_id IS NOT NULL AND status != ?', 'cancelled'));
    const by = new Map();
    for (const j of jobs) { const x = by.get(j.client_id) || { jobs: 0, open_jobs: 0, billed: 0, balance: 0, last_job: null }; x.jobs++; if (C.OPEN_STATUSES.includes(j.status)) x.open_jobs++; x.billed += j.total; if (!['enquiry', 'site_visit', 'quoted'].includes(j.status)) x.balance += j.balance; if (!x.last_job || j.enquiry_date > x.last_job) x.last_job = j.enquiry_date; by.set(j.client_id, x); }
    res.json(clients.map(c => { const x = by.get(c.id) || { jobs: 0, open_jobs: 0, billed: 0, balance: 0, last_job: null }; return { ...c, ...x, billed: C.r2(x.billed), balance: C.r2(x.balance) }; }));
  });
  const CLIENT_FIELDS = ['name', 'company', 'phone', 'email', 'address', 'gstin', 'notes'];
  api.get('/clients/:id', (req, res) => {
    const c = get('SELECT * FROM clients WHERE id = ?', req.params.id);
    if (!c) throw new HttpError(404, 'Client not found');
    c.jobs = withTotals(all(`${JOB_SELECT} WHERE j.client_id = ? ORDER BY j.id DESC`, c.id));
    res.json(c);
  });
  api.post('/clients', (req, res) => {
    if (!str(req.body.name)) throw bad('Client name is required');
    const r = run(`INSERT INTO clients (${CLIENT_FIELDS.join(', ')}) VALUES (${CLIENT_FIELDS.map(() => '?').join(', ')})`, ...CLIENT_FIELDS.map(k => str(req.body[k], 2000)));
    res.json({ id: Number(r.lastInsertRowid) });
  });
  api.put('/clients/:id', (req, res) => {
    if (!get('SELECT id FROM clients WHERE id = ?', req.params.id)) throw new HttpError(404, 'Client not found');
    if (!str(req.body.name)) throw bad('Client name is required');
    run(`UPDATE clients SET ${CLIENT_FIELDS.map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...CLIENT_FIELDS.map(k => str(req.body[k], 2000)), req.params.id);
    res.json({ ok: true });
  });
  api.delete('/clients/:id', managers, (req, res) => {
    if (get('SELECT id FROM jobs WHERE client_id = ? LIMIT 1', req.params.id)) throw bad('This client has jobs. Delete or move those jobs first.');
    run('DELETE FROM clients WHERE id = ?', req.params.id);
    res.json({ ok: true });
  });

  // jobs
  api.get('/jobs', (req, res) => {
    const where = [], p = [];
    if (req.query.status === 'open') where.push(`j.status IN (${C.OPEN_STATUSES.map(() => '?').join(',')})`), p.push(...C.OPEN_STATUSES);
    else if (req.query.status) where.push('j.status = ?'), p.push(req.query.status);
    if (req.query.client_id) where.push('j.client_id = ?'), p.push(req.query.client_id);
    if (req.query.assigned_to) where.push('j.assigned_to = ?'), p.push(req.query.assigned_to);
    if (req.query.from) where.push('j.enquiry_date >= ?'), p.push(req.query.from);
    if (req.query.to) where.push('j.enquiry_date <= ?'), p.push(req.query.to);
    if (req.query.q) {
      const q = `%${str(req.query.q, 100)}%`;
      where.push('(j.job_no LIKE ? OR j.title LIKE ? OR j.site_location LIKE ? OR j.job_type LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.company LIKE ?)');
      p.push(q, q, q, q, q, q, q);
    }
    let jobs = withTotals(all(`${JOB_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY j.id DESC`, ...p));
    if (req.query.overdue) jobs = jobs.filter(j => j.overdue);
    if (req.query.unpaid) jobs = jobs.filter(j => j.balance > 0.5 && !['enquiry', 'site_visit', 'quoted', 'cancelled'].includes(j.status));
    res.json(jobs);
  });
  api.get('/jobs/:id', (req, res) => res.json(loadJob(req.params.id)));
  api.post('/jobs', (req, res) => {
    const id = tx(() => {
      if (!req.body.client_id && req.body.new_client && str(req.body.new_client.name)) {
        const nc = req.body.new_client;
        req.body.client_id = Number(run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', str(nc.name, 200), str(nc.phone, 30), str(nc.company, 200), str(nc.address, 500)).lastInsertRowid);
      }
      return createJob(req.body, req.user);
    });
    res.json(loadJob(id));
  });
  api.put('/jobs/:id', (req, res) => { tx(() => updateJob(req.params.id, req.body, req.user)); res.json(loadJob(req.params.id)); });
  api.post('/jobs/:id/duplicate', (req, res) => {
    const j = loadJob(req.params.id);
    const id = tx(() => createJob({ ...j, job_no: '', status: 'enquiry', enquiry_date: today(), due_date: null, completed_date: null, title: j.title + ' (copy)' }, req.user));
    res.json(loadJob(id));
  });
  api.post('/jobs/:id/notes', (req, res) => {
    if (!get('SELECT id FROM jobs WHERE id = ?', req.params.id)) throw new HttpError(404, 'Job not found');
    const t = str(req.body.text, 2000);
    if (!t) throw bad('Write a note first');
    log(req.params.id, req.user, t);
    res.json(loadJob(req.params.id));
  });
  api.delete('/jobs/:id', managers, (req, res) => { run('DELETE FROM jobs WHERE id = ?', req.params.id); res.json({ ok: true }); });

  // payments
  api.post('/jobs/:id/payments', (req, res) => {
    if (!get('SELECT id FROM jobs WHERE id = ?', req.params.id)) throw new HttpError(404, 'Job not found');
    const amount = num(req.body.amount);
    if (!amount) throw bad('Enter the amount received');
    run('INSERT INTO payments (job_id, date, amount, mode, reference, notes) VALUES (?, ?, ?, ?, ?, ?)', req.params.id, dateOrNull(req.body.date) || today(), amount, oneOf(req.body.mode, C.PAY_MODES, 'cash'), str(req.body.reference, 200), str(req.body.notes, 500));
    log(req.params.id, req.user, `Payment received: ${amount} (${req.body.mode || 'cash'})`);
    res.json(loadJob(req.params.id));
  });
  api.get('/payments', (req, res) => {
    const from = dateOrNull(req.query.from) || '0000-01-01', to = dateOrNull(req.query.to) || '9999-12-31';
    res.json(all(`SELECT p.*, j.job_no, j.title, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id
      WHERE p.date BETWEEN ? AND ? ORDER BY p.date DESC, p.id DESC`, from, to));
  });
  api.delete('/payments/:id', managers, (req, res) => {
    const p = get('SELECT * FROM payments WHERE id = ?', req.params.id);
    if (!p) throw new HttpError(404, 'Payment not found');
    run('DELETE FROM payments WHERE id = ?', p.id);
    log(p.job_id, req.user, `Payment of ${p.amount} on ${p.date} deleted`);
    res.json(loadJob(p.job_id));
  });

  // expenses
  const cleanExpense = b => {
    const amount = num(b.amount);
    if (!amount) throw bad('Enter the expense amount');
    if (b.job_id && !get('SELECT id FROM jobs WHERE id = ?', b.job_id)) throw bad('Job not found');
    return [b.job_id ? num(b.job_id) : null, dateOrNull(b.date) || today(), oneOf(b.category, C.EXPENSE_CATEGORIES, 'other'), str(b.description, 500), str(b.vendor, 200), amount];
  };
  api.get('/expenses', (req, res) => {
    const from = dateOrNull(req.query.from) || '0000-01-01', to = dateOrNull(req.query.to) || '9999-12-31';
    res.json(all(`SELECT e.*, j.job_no, j.title AS job_title FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id WHERE e.date BETWEEN ? AND ? ORDER BY e.date DESC, e.id DESC`, from, to));
  });
  api.post('/expenses', (req, res) => {
    const v = cleanExpense(req.body);
    const r = run('INSERT INTO expenses (job_id, date, category, description, vendor, amount) VALUES (?, ?, ?, ?, ?, ?)', ...v);
    if (v[0]) log(v[0], req.user, `Expense added: ${v[2]} ${v[5]}`);
    res.json({ id: Number(r.lastInsertRowid) });
  });
  api.put('/expenses/:id', (req, res) => {
    if (!get('SELECT id FROM expenses WHERE id = ?', req.params.id)) throw new HttpError(404, 'Expense not found');
    run('UPDATE expenses SET job_id = ?, date = ?, category = ?, description = ?, vendor = ?, amount = ? WHERE id = ?', ...cleanExpense(req.body), req.params.id);
    res.json({ ok: true });
  });
  api.delete('/expenses/:id', managers, (req, res) => { run('DELETE FROM expenses WHERE id = ?', req.params.id); res.json({ ok: true }); });

  // tasks / schedule
  api.get('/tasks', (req, res) => {
    const where = [], p = [];
    if (req.query.from) where.push('t.date >= ?'), p.push(req.query.from);
    if (req.query.to) where.push('t.date <= ?'), p.push(req.query.to);
    if (req.query.assigned_to) where.push('t.assigned_to = ?'), p.push(req.query.assigned_to);
    if (req.query.done !== undefined && req.query.done !== '') where.push('t.done = ?'), p.push(req.query.done === '1' ? 1 : 0);
    res.json(all(`SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, j.status AS job_status, c.name AS client_name, c.phone AS client_phone
      FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.date IS NULL, t.date, t.time, t.id`, ...p));
  });
  const cleanTask = b => [oneOf(b.kind, C.TASK_KINDS, 'other'), dateOrNull(b.date), str(b.time, 10), b.assigned_to ? num(b.assigned_to) : null, b.done ? 1 : 0, str(b.notes, 1000)];
  api.post('/jobs/:id/tasks', (req, res) => {
    if (!get('SELECT id FROM jobs WHERE id = ?', req.params.id)) throw new HttpError(404, 'Job not found');
    const v = cleanTask(req.body);
    run('INSERT INTO tasks (job_id, kind, date, time, assigned_to, done, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', req.params.id, ...v);
    log(req.params.id, req.user, `Scheduled ${v[0].replace('_', ' ')}${v[1] ? ' on ' + v[1] : ''}`);
    res.json(loadJob(req.params.id));
  });
  api.put('/tasks/:id', (req, res) => {
    const t = get('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!t) throw new HttpError(404, 'Task not found');
    const v = cleanTask({ ...t, ...req.body });
    run('UPDATE tasks SET kind = ?, date = ?, time = ?, assigned_to = ?, done = ?, notes = ? WHERE id = ?', ...v, t.id);
    if (v[4] && !t.done) log(t.job_id, req.user, `${v[0].replace('_', ' ')} done`);
    res.json(loadJob(t.job_id));
  });
  api.delete('/tasks/:id', (req, res) => {
    const t = get('SELECT * FROM tasks WHERE id = ?', req.params.id);
    if (!t) throw new HttpError(404, 'Task not found');
    run('DELETE FROM tasks WHERE id = ?', t.id);
    res.json(loadJob(t.job_id));
  });

  // rate card
  const RATE_FIELDS = ['name', 'sign_type', 'material', 'rate_type', 'rate', 'notes'];
  const cleanRate = b => { if (!str(b.name)) throw bad('Name is required'); return [str(b.name, 200), str(b.sign_type, 100), str(b.material, 200), oneOf(b.rate_type, C.RATE_TYPES, 'sqft'), num(b.rate), str(b.notes, 500)]; };
  api.get('/rates', (req, res) => res.json(all('SELECT * FROM rates ORDER BY sign_type, name')));
  api.post('/rates', managers, (req, res) => res.json({ id: Number(run(`INSERT INTO rates (${RATE_FIELDS.join(', ')}) VALUES (?, ?, ?, ?, ?, ?)`, ...cleanRate(req.body)).lastInsertRowid) }));
  api.put('/rates/:id', managers, (req, res) => { run(`UPDATE rates SET ${RATE_FIELDS.map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...cleanRate(req.body), req.params.id); res.json({ ok: true }); });
  api.delete('/rates/:id', managers, (req, res) => { run('DELETE FROM rates WHERE id = ?', req.params.id); res.json({ ok: true }); });

  // dashboard & reports
  api.get('/dashboard', (req, res) => {
    const t = today(), month = t.slice(0, 7) + '-01';
    const jobs = withTotals(all(`${JOB_SELECT} WHERE j.status != 'cancelled'`));
    const open = jobs.filter(j => C.OPEN_STATUSES.includes(j.status));
    const counts = Object.fromEntries(C.STATUSES.map(s => [s, 0]));
    for (const j of withTotals(all('SELECT * FROM jobs'))) counts[j.status]++;
    const receivable = jobs.filter(j => !['enquiry', 'site_visit', 'quoted'].includes(j.status) && j.balance > 0.5);
    const weekEnd = new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10);
    res.json({
      counts, open_jobs: open.length,
      open_value: C.r2(open.filter(j => !['enquiry', 'site_visit', 'quoted', 'on_hold'].includes(j.status)).reduce((s, j) => s + j.total, 0)),
      pipeline_value: C.r2(open.filter(j => ['enquiry', 'site_visit', 'quoted'].includes(j.status)).reduce((s, j) => s + j.total, 0)),
      receivable: C.r2(receivable.reduce((s, j) => s + j.balance, 0)),
      collected_month: C.r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE date >= ?', month).s),
      expenses_month: C.r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE date >= ?', month).s),
      completed_month: jobs.filter(j => j.status === 'completed' && j.completed_date >= month).length,
      overdue: open.filter(j => j.overdue).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 20),
      due_soon: open.filter(j => j.due_date && j.due_date >= t && j.due_date <= weekEnd).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 20),
      today_tasks: all(`SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, c.name AS client_name, c.phone AS client_phone FROM tasks t JOIN jobs j ON j.id = t.job_id
        LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id WHERE t.done = 0 AND t.date <= ? ORDER BY t.date, t.time`, t),
      top_receivable: receivable.sort((a, b) => b.balance - a.balance).slice(0, 10),
      recent: jobs.slice().sort((a, b) => b.id - a.id).slice(0, 8),
    });
  });
  api.get('/reports', managers, (req, res) => {
    const y = new Date().getFullYear();
    res.json(report(dateOrNull(req.query.from) || `${y}-01-01`, dateOrNull(req.query.to) || `${y}-12-31`));
  });

  // Excel
  api.get('/export.xlsx', managers, async (req, res) => {
    const buf = await excel.exportWorkbook({ jobs: withTotals(all(`${JOB_SELECT} ORDER BY j.id`)), all, settings: allSettings() });
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="signage-${today()}.xlsx"` });
    res.send(buf);
  });
  api.get('/template.xlsx', async (req, res) => {
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="signage-import-template.xlsx"' });
    res.send(await excel.templateWorkbook());
  });
  api.post('/import/preview', managers, express.raw({ type: () => true, limit: '20mb' }), async (req, res) => {
    if (!req.body || !req.body.length) throw bad('Choose an Excel or CSV file');
    res.json(await excel.readUpload(req.body, str(req.query.name, 200)));
  });
  api.post('/import/commit', managers, (req, res) => {
    res.json(tx(() => excel.importRows({ rows: req.body.rows, mapping: req.body.mapping, defaults: req.body.defaults || {}, user: req.user, createJob, get, run, log, today })));
  });

  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
  });
  return app;
}

module.exports = { createApp, report, HttpError };
