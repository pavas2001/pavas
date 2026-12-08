'use strict';
// Pixberry PayPlus — staff API (counter screen /payplus and the staff app), the soundbox device API,
// and the payment-gateway webhooks.
const express = require('express');
const { get, run, update } = require('../db');
const U = require('../util');
const A = require('../auth');
const P = require('../payplus');

// ---------- Staff API (/api/payplus/…) ----------
const r = express.Router();
const VIEW = A.requirePerm('payments.take', 'reports.view');
const SETUP = A.requirePerm('settings.manage');
const DEVICES = A.requirePerm('settings.manage', 'tables.manage');

function publicBase(req) { return (U.getSetting('public_url') || `${req.protocol}://${req.get('host')}`).replace(/\/$/, ''); }

r.get('/payplus/feed', VIEW, (req, res) => {
  const cfg = P.settings();
  res.json({
    now: U.nowIso(), settings: cfg, me: P.listener(req.user.id), can_setup: A.can(req.user, 'settings.manage'), can_devices: A.can(req.user, 'settings.manage') || A.can(req.user, 'tables.manage'),
    ...P.feed(req.branchId, { limit: Number(req.query.limit) || 50 }),
  });
});

// Say something now, to check the speakers (not counted in totals, never sent as a lock-screen alert)
r.post('/payplus/test', VIEW, (req, res) => {
  const amount = U.toPaise(req.body?.amount ?? 1) ?? 100;
  if (!(amount > 0 && amount <= 1e9)) throw U.httpError(400, 'Amount must be between ₹0.01 and ₹1,00,00,000');
  const method = P.METHODS.includes(req.body?.method) ? req.body.method : 'upi';
  const out = P.record({ branchId: req.branchId, source: 'test', amount, method, note: `Test by ${req.user.name}`, announce: false });
  P.announceEvent(out.event); // a test is always spoken, whatever the minimum amount
  res.status(201).json(P.toPublic(out.event));
});

// Put a gateway payment (e.g. from the static UPI QR at the counter) onto a bill
r.post('/payplus/events/:id/apply', A.requirePerm('payments.take'), (req, res) => {
  const e = get('SELECT branch_id FROM payplus_events WHERE id = ?', req.params.id);
  if (!e || e.branch_id !== req.branchId) throw U.httpError(404, 'Payment not found');
  const orderId = Number(req.body?.order_id) || get(`SELECT id FROM orders WHERE branch_id = ? AND number = ? AND status IN ('open','billed') ORDER BY id DESC LIMIT 1`, req.branchId, Number(req.body?.order_number))?.id;
  if (!orderId) throw U.httpError(404, 'No open bill with that number');
  const out = P.applyToOrder(Number(req.params.id), orderId, req.user);
  U.emit('payplus.updated', { branch_id: req.branchId });
  res.json(out);
});

// This person's phone: lock-screen alerts for payments (uses the same phone link as Signal alerts)
r.put('/payplus/me', VIEW, (req, res) => res.json(P.setListener(req.user.id, { push: !!req.body?.push })));
r.post('/payplus/push/test', VIEW, async (req, res) => {
  res.json(await require('../push').sendToUsers([req.user.id], { title: `${U.money(25000)} received`, body: 'PayPlus · test alert. Payment alerts are working on this phone.', tag: 'pay-test', url: '/payplus' }));
});

// Settings
r.get('/payplus/settings', SETUP, (req, res) => {
  const base = publicBase(req);
  res.json({ settings: P.settings(), gateways: P.gatewaysPublic(), webhook_urls: Object.fromEntries(P.PROVIDERS.map(p => [p, `${base}/api/payplus/webhook/${p}`])), languages: P.LANGS, methods: P.METHODS });
});
r.put('/payplus/settings', SETUP, (req, res) => {
  const b = req.body || {}, cur = P.settings(), next = { ...cur };
  for (const k of ['enabled', 'announce_gateway', 'show_payer']) if (b[k] !== undefined) next[k] = !!b[k];
  if (b.language !== undefined) { if (!P.LANGS.includes(b.language)) throw U.httpError(400, `Language must be one of: ${P.LANGS.join(', ')}`); next.language = b.language; }
  if (b.announce_pos !== undefined) {
    if (!Array.isArray(b.announce_pos)) throw U.httpError(400, 'announce_pos must be a list of payment methods');
    next.announce_pos = [...new Set(b.announce_pos.map(String))].slice(0, 20);
  }
  if (b.min_amount !== undefined) { const v = U.toPaise(b.min_amount) ?? 0; if (!(v >= 0 && v <= 1e9)) throw U.httpError(400, 'Invalid minimum amount'); next.min_amount = v; }
  if (b.stale_after_s !== undefined) { const v = parseInt(b.stale_after_s, 10); if (!(v >= 15 && v <= 3600)) throw U.httpError(400, 'Stale time must be 15–3600 seconds'); next.stale_after_s = v; }
  U.setSetting('payplus', next);
  U.audit(req.user, 'payplus.settings', 'settings', null, next);
  U.emit('payplus.updated', {});
  res.json(next);
});
r.put('/payplus/gateways/:provider', SETUP, (req, res) => {
  const out = P.saveGateway(req.params.provider, req.body || {});
  U.audit(req.user, 'payplus.gateway', 'settings', null, { provider: req.params.provider, enabled: out.enabled, branch_id: out.branch_id, secret_changed: req.body?.secret !== undefined && req.body.secret !== '••••••' });
  res.json(out);
});

// Soundboxes
r.get('/payplus/devices', VIEW, (req, res) => res.json(P.devices(req.branchId)));
r.post('/payplus/devices', DEVICES, (req, res) => {
  const out = P.pairDevice(req.branchId, req.body?.name, req.user);
  U.emit('payplus.updated', { branch_id: req.branchId });
  res.status(201).json(out);
});
r.put('/payplus/devices/:id', DEVICES, (req, res) => {
  const d = get('SELECT * FROM payplus_devices WHERE id = ? AND branch_id = ? AND active = 1', req.params.id, req.branchId);
  if (!d) throw U.httpError(404, 'Soundbox not found');
  const b = req.body || {}, patch = {};
  if (b.name !== undefined) patch.name = String(b.name || '').slice(0, 60);
  if (b.volume !== undefined) { const v = parseInt(b.volume, 10); if (!(v >= 0 && v <= 100)) throw U.httpError(400, 'Volume must be 0–100'); patch.volume = v; }
  if (b.language !== undefined) { if (b.language && !P.LANGS.includes(b.language)) throw U.httpError(400, 'Unknown language'); patch.language = b.language || null; }
  update('payplus_devices', d.id, patch);
  U.audit(req.user, 'payplus.device_updated', 'payplus_devices', d.id, patch);
  res.json(P.devices(req.branchId).find(x => x.id === d.id));
});
r.delete('/payplus/devices/:id', DEVICES, (req, res) => {
  const d = get('SELECT id FROM payplus_devices WHERE id = ? AND branch_id = ? AND active = 1', req.params.id, req.branchId);
  if (!d) throw U.httpError(404, 'Soundbox not found');
  run('UPDATE payplus_devices SET active = 0 WHERE id = ?', d.id); // its key stops working
  U.audit(req.user, 'payplus.device_removed', 'payplus_devices', d.id);
  res.json({ ok: true });
});

// ---------- Soundbox API (/api/payplus/device/…, X-Device-Key) ----------
const device = express.Router();
const hits = new Map();
device.use((req, _res, next) => {
  const d = P.deviceByKey(req.get('x-device-key'));
  if (!d) return next(U.httpError(401, 'Unknown or removed soundbox'));
  const now = Date.now(), h = (hits.get(d.id) || []).filter(t => now - t < 60e3);
  if (h.length >= 120) return next(U.httpError(429, 'Too many requests from this soundbox'));
  h.push(now); hits.set(d.id, h);
  req.device = d;
  next();
});
function seen(d, b = {}) {
  const patch = { last_seen: U.nowIso() };
  if (b.battery != null && Number.isFinite(Number(b.battery))) patch.battery = Math.max(0, Math.min(100, Math.round(Number(b.battery))));
  if (b.rssi != null && Number.isFinite(Number(b.rssi))) patch.rssi = Math.round(Number(b.rssi));
  if (b.firmware != null) patch.firmware = String(b.firmware).slice(0, 32);
  update('payplus_devices', d.id, patch);
}
// Long-poll: { wait: seconds (0–25) } → { enabled, language, volume, announcements: [{ id, amount, method, text, clips }] }
device.post('/poll', async (req, res) => {
  seen(req.device, req.body || {});
  const wait = Math.max(0, Math.min(25, Number(req.body?.wait) || 0)) * 1000;
  const w = P.waitForDevice(req.device, wait);
  res.on('close', w.cancel);
  const out = await w.promise;
  if (out && !res.writableEnded) res.json(out);
});
// The box finished playing announcements up to this id
device.post('/ack', (req, res) => {
  const id = Number(req.body?.id);
  if (!Number.isInteger(id) || id < 0) throw U.httpError(400, 'id required');
  run('UPDATE payplus_devices SET last_id = MAX(last_id, ?), last_seen = ? WHERE id = ?', id, U.nowIso(), req.device.id);
  res.json({ ok: true });
});

// ---------- Gateway webhooks (/api/payplus/webhook/:provider), raw body for signature checks ----------
const webhook = express.Router();
webhook.post('/:provider', express.raw({ type: () => true, limit: '256kb' }), (req, res) => {
  const provider = req.params.provider;
  if (!P.PROVIDERS.includes(provider)) throw U.httpError(404, 'Unknown gateway');
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  let p;
  try { p = P.parseWebhook(provider, req.headers, raw); }
  catch (e) { if (e instanceof SyntaxError) throw U.httpError(400, 'Body is not JSON'); throw e; }
  if (p.ignored !== undefined) return res.json({ ok: true, ignored: p.ignored || 'not a successful payment' });
  const out = P.fromGateway(provider, p);
  res.json({ ok: true, duplicate: out.duplicate, event_id: out.event.id, announced: !!out.announced });
});

module.exports = { router: r, device, webhook };
