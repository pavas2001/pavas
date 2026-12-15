'use strict';
// Quotations: staff API (create, edit, send, convert to order) and the customer's accept/decline link.
const express = require('express');
const { all } = require('../db');
const U = require('../util');
const A = require('../auth');
const Q = require('../quotes');

const r = express.Router();
const PERM = 'quotations.manage';

r.get('/quotations', A.requirePerm(PERM), (req, res) => {
  Q.expireDue();
  const where = ['q.branch_id = ?'], params = [req.branchId];
  if (req.query.status) { where.push('q.status = ?'); params.push(String(req.query.status)); }
  if (req.query.q) { where.push('(q.number LIKE ? OR q.customer_name LIKE ? OR q.company LIKE ? OR q.title LIKE ? OR q.customer_phone LIKE ?)'); for (let i = 0; i < 5; i++) params.push(`%${req.query.q}%`); }
  const rows = all(`SELECT q.id, q.number, q.public_key, q.title, q.customer_name, q.company, q.customer_phone, q.customer_email, q.event_date, q.guests, q.status,
      q.valid_until, q.total, q.created_at, q.sent_at, q.viewed_at, q.responded_at, q.order_id, o.number AS order_number,
      (SELECT COUNT(*) FROM quotation_lines l WHERE l.quotation_id = q.id) AS line_count
    FROM quotations q LEFT JOIN orders o ON o.id = q.order_id WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT ${Math.min(Number(req.query.limit) || 300, 1000)}`, ...params);
  res.json(rows);
});

r.get('/quotations/summary', A.requirePerm(PERM), (req, res) => {
  Q.expireDue();
  const by = Object.fromEntries(all('SELECT status, COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM quotations WHERE branch_id = ? GROUP BY status', req.branchId).map(x => [x.status, x]));
  const decided = (by.accepted?.n || 0) + (by.converted?.n || 0) + (by.declined?.n || 0) + (by.expired?.n || 0);
  const won = (by.accepted?.n || 0) + (by.converted?.n || 0);
  res.json({
    open: { n: by.sent?.n || 0, total: by.sent?.total || 0 },
    drafts: { n: by.draft?.n || 0, total: by.draft?.total || 0 },
    won: { n: won, total: (by.accepted?.total || 0) + (by.converted?.total || 0) },
    win_rate: decided ? Math.round((won / decided) * 100) : null,
  });
});

r.get('/quotations/:id', A.requirePerm(PERM), (req, res) => res.json(mine(req)));
r.post('/quotations', A.requirePerm(PERM), (req, res) => res.status(201).json(Q.save({ body: req.body, user: req.user, branchId: req.branchId })));
r.put('/quotations/:id', A.requirePerm(PERM), (req, res) => res.json(Q.save({ id: mine(req).id, body: req.body, user: req.user, branchId: req.branchId })));
r.delete('/quotations/:id', A.requirePerm(PERM), (req, res) => { Q.removeDraft(mine(req).id, req.user); res.json({ ok: true }); });
r.post('/quotations/:id/status', A.requirePerm(PERM), (req, res) => res.json(Q.setStatus(mine(req).id, String(req.body?.status || ''), { user: req.user, note: req.body?.note })));
r.post('/quotations/:id/duplicate', A.requirePerm(PERM), (req, res) => res.status(201).json(Q.duplicate(mine(req).id, { user: req.user, branchId: req.branchId })));
r.post('/quotations/:id/convert', A.requirePerm(PERM), A.requirePerm('orders.create'), (req, res) => {
  const out = Q.convert(mine(req).id, { user: req.user, sendToKitchen: !!req.body?.send_to_kitchen });
  res.status(201).json(out);
});

// Send the customer their link over the connected channels (WhatsApp / SMS / email) and mark it sent.
r.post('/quotations/:id/send', A.requirePerm(PERM), (req, res) => {
  let q = mine(req);
  if (!['draft', 'sent'].includes(q.status)) throw U.httpError(409, `A ${q.status} quotation can't be sent`);
  if (!q.customer_phone && !q.customer_email) throw U.httpError(400, 'Add the customer\'s phone or email first');
  const link = `${baseUrl(req)}/q/${q.public_key}`;
  const cafe = U.getSetting('cafe');
  const body = `Hello ${q.customer_name}, here is your quotation ${q.number} from ${cafe.name}${q.title ? ` for "${q.title}"` : ''}: ${U.money(q.total)}, valid until ${q.valid_until}.\nView, print or accept it here: ${link}`;
  U.messageCustomer({ phone: req.body?.via === 'email' ? '' : q.customer_phone, email: req.body?.via === 'phone' ? '' : q.customer_email }, body, `Quotation ${q.number} from ${cafe.name}`);
  if (q.status === 'draft') q = Q.setStatus(q.id, 'sent', { user: req.user });
  U.audit(req.user, 'quotation.send', 'quotation', q.id, { number: q.number });
  const messages = all(`SELECT channel, recipient, status, error FROM outbox WHERE body = ? ORDER BY id DESC LIMIT 3`, body);
  res.json({ quotation: q, link, messages });
});

function mine(req) {
  const q = Q.getQuote(Number(req.params.id));
  if (!q || (req.branchId && q.branch_id !== req.branchId)) throw U.httpError(404, 'Quotation not found');
  return q;
}
function baseUrl(req) {
  const pub = String(U.getSetting('public_url') || '').replace(/\/+$/, '');
  return pub || `${req.protocol}://${req.get('host')}`;
}

// ---------- Public: the customer accepts or declines from their link ----------
const publicRouter = express.Router();
const hits = new Map();
publicRouter.post('/:key/respond', (req, res) => {
  const k = req.ip, now = Date.now();
  const h = (hits.get(k) || []).filter(t => now - t < 60e3);
  if (h.length >= 10) throw U.httpError(429, 'Too many requests, please wait a moment.');
  h.push(now); hits.set(k, h);
  const q = Q.respond(req.params.key, req.body?.action, { name: req.body?.name, note: req.body?.note });
  res.json({ status: q.status });
});
publicRouter.get('/:key', (req, res) => {
  const q = Q.getByKey(req.params.key);
  if (!q) throw U.httpError(404, 'Quotation not found');
  const { internal_notes, created_by, customer_id, ...pub } = q; // eslint-disable-line no-unused-vars
  res.json(pub);
});

module.exports = { router: r, publicRouter };
