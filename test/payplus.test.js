'use strict';
// Pixberry PayPlus: payment announcements from the POS and gateway webhooks, soundboxes.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixberry-payplus-'));
process.env.PIXBERRY_DB = path.join(dir, 'test.db');
process.env.PIXBERRY_BACKUP_DIR = path.join(dir, 'backups');
process.env.ADMIN_PASSWORD = 'admin-pass-123';
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'scripts', 'seed.js')], { env: { ...process.env, CAFE_LAT: '12.9716', CAFE_LNG: '77.5946' } });

const { createApp } = require('../server/index');
const { get } = require('../server/db');
const P = require('../server/payplus');
const U = require('../server/util');

let base, server;
const tokens = {};
async function call(method, url, body, { as = 'admin', key, headers: extra = {}, raw } = {}) {
  const headers = { 'content-type': 'application/json', ...extra };
  if (key) headers['x-device-key'] = key;
  else if (as && tokens[as]) headers.authorization = `Bearer ${tokens[as]}`;
  const res = await fetch(base + url, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}
const events = [];
const onEvent = ev => { if (ev.type === 'payplus.payment') events.push(ev.data.event); };

test.before(async () => {
  server = createApp().listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [u, p] of [['admin', 'admin-pass-123'], ['cashier', 'pixberry123'], ['kitchen', 'pixberry123']]) {
    const r = await call('POST', '/api/auth/login', { username: u, password: p }, { as: null });
    assert.equal(r.status, 200, `login ${u}`);
    tokens[u] = r.body.token;
  }
  U.bus.on('event', onEvent);
});
test.after(() => { U.bus.off('event', onEvent); server.close(); });

test('amounts become Indian-numbering clips and sentences in each language', () => {
  assert.deepEqual(P.numberClips(250), ['h_2', 'n_50']);
  assert.deepEqual(P.numberClips(1500), ['n_1', 'thousand', 'h_5']);
  assert.deepEqual(P.numberClips(12345678), ['n_1', 'crore', 'n_23', 'lakh', 'n_45', 'thousand', 'h_6', 'n_78']);
  assert.deepEqual(P.numberClips(100000), ['n_1', 'lakh']);
  assert.deepEqual(P.speechClips(25050, 'upi', 'en'), ['chime', 'received', 'h_2', 'n_50', 'rupees', 'n_50', 'paise', 'via_upi']);
  assert.deepEqual(P.speechClips(25000, 'upi', 'hi'), ['chime', 'via_upi', 'h_2', 'n_50', 'rupees', 'received']);
  assert.deepEqual(P.speechClips(50, 'card', 'ml'), ['chime', 'via_card', 'n_50', 'paise', 'received']);
  assert.equal(P.speechText(25000, 'upi', 'en'), 'PayPlus: received 250 rupees via UPI.');
  assert.equal(P.speechText(150050, 'card', 'en'), 'PayPlus: received 1,500 rupees and 50 paise by card.');
  assert.equal(P.speechText(25000, 'upi', 'hi'), 'पेप्लस: UPI से 250 रुपये प्राप्त हुए.');
  assert.match(P.speechText(25000, 'upi', 'ml'), /UPI വഴി 250 രൂപ ലഭിച്ചു/);
  // every clip that can be asked for is in the voice pack list
  const names = new Set(P.allClipNames());
  for (const n of [1, 9, 99, 100, 999, 1000, 99999, 100000, 9999999, 10000000, 123456789]) for (const l of P.LANGS) for (const m of P.METHODS)
    for (const c of P.speechClips(n * 100 + (n % 100), m, l)) assert.ok(names.has(c), `missing clip ${c}`);
  // the voice-pack script makes exactly the clips the server can ask for
  const csv = execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'payplus-voice.js'), '--list', 'hi'], { encoding: 'utf8' });
  assert.deepEqual(csv.trim().split('\n').slice(1).map(l => l.split(',')[1]).sort(), [...names].sort());
  assert.equal(P.maskVpa('ravikumar@okaxis'), 'ra****@okaxis');
  assert.equal(P.maskVpa('not-a-vpa'), '');
});

let orderId, orderNumber;
test('a UPI payment taken on the POS is announced; cash is recorded quietly', async () => {
  const item = get(`SELECT i.id FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.available = 1 AND i.sold_out = 0 AND i.is_combo = 0
    AND i.available_from IS NULL AND i.available_days IS NULL AND c.available_from IS NULL
    AND NOT EXISTS (SELECT 1 FROM modifier_groups g WHERE g.item_id = i.id AND g.min_select > 0) AND NOT EXISTS (SELECT 1 FROM item_variants v WHERE v.item_id = i.id) ORDER BY i.id LIMIT 1`);
  const o = await call('POST', '/api/orders', { type: 'takeaway', items: [{ item_id: item.id, qty: 3 }] }, { as: 'cashier' });
  assert.equal(o.status, 201, JSON.stringify(o.body));
  orderId = o.body.id; orderNumber = o.body.number;
  const total = o.body.total;
  events.length = 0;
  const cash = await call('POST', `/api/orders/${orderId}/payments`, { method: 'cash', amount: 1000 }, { as: 'cashier' });
  assert.equal(cash.status, 200);
  assert.equal(events.length, 0, 'cash is not announced by default');
  const upi = await call('POST', `/api/orders/${orderId}/payments`, { method: 'upi', amount: total - 1000 }, { as: 'cashier' });
  assert.equal(upi.status, 200, JSON.stringify(upi.body));
  assert.equal(events.length, 1);
  assert.equal(events[0].amount, total - 1000);
  assert.equal(events[0].method, 'upi');
  assert.equal(events[0].source, 'pos');
  assert.equal(events[0].order_number, orderNumber);
  assert.match(events[0].say.en, /^PayPlus: received/);
  const feed = await call('GET', '/api/payplus/feed', null, { as: 'cashier' });
  assert.equal(feed.status, 200);
  assert.equal(feed.body.totals.amount, total, 'cash and UPI both count in the day total');
  assert.equal(feed.body.events.length, 2);
  // the kitchen can't see payments
  assert.equal((await call('GET', '/api/payplus/feed', null, { as: 'kitchen' })).status, 403);
});

const sign = (secret, data, enc) => crypto.createHmac('sha256', secret).update(data).digest(enc);
const RZP = 'rzp_whsec_test_123456';
function razorpayBody(id, amount, extra = {}) {
  return JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id, amount, currency: 'INR', status: 'captured', method: 'upi', vpa: 'ravikumar@okaxis', notes: { payer_name: 'Ravi Kumar', ...extra } } } } });
}

test('gateway webhooks: off until set up; secrets are never returned', async () => {
  const body = razorpayBody('pay_A1', 25000);
  assert.equal((await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: body, headers: { 'x-razorpay-signature': sign(RZP, body, 'hex') } })).status, 403);
  assert.equal((await call('PUT', '/api/payplus/gateways/razorpay', { enabled: true })).status, 400, 'needs a secret first');
  assert.equal((await call('PUT', '/api/payplus/gateways/razorpay', { enabled: true, secret: RZP }, { as: 'cashier' })).status, 403);
  const g = await call('PUT', '/api/payplus/gateways/razorpay', { enabled: true, secret: RZP });
  assert.equal(g.status, 200);
  assert.deepEqual(g.body, { enabled: true, has_secret: true, branch_id: null, from_env: false });
  const s = await call('GET', '/api/payplus/settings');
  assert.ok(!JSON.stringify(s.body).includes(RZP));
  assert.match(s.body.webhook_urls.razorpay, /\/api\/payplus\/webhook\/razorpay$/);
  const all = await call('GET', '/api/settings');
  assert.ok(!JSON.stringify(all.body).includes(RZP), 'not in the general settings API either');
});

test('Razorpay: signed payment is announced once, with a masked payer; bad signatures are refused', async () => {
  const body = razorpayBody('pay_A1', 25000);
  events.length = 0;
  const bad = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: body, headers: { 'x-razorpay-signature': sign('wrong-secret', body, 'hex') } });
  assert.equal(bad.status, 401);
  const ok = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: body, headers: { 'x-razorpay-signature': sign(RZP, body, 'hex') } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.duplicate, false);
  assert.equal(ok.body.announced, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].amount, 25000);
  assert.equal(events[0].payer, 'Ravi');
  const row = get('SELECT * FROM payplus_events WHERE id = ?', ok.body.event_id);
  assert.equal(row.payer_vpa, 'ra****@okaxis');
  assert.ok(!JSON.stringify(row).includes('ravikumar'), 'full VPA is never stored');
  // the gateway retries: same payment, no second announcement
  const again = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: body, headers: { 'x-razorpay-signature': sign(RZP, body, 'hex') } });
  assert.equal(again.body.duplicate, true);
  assert.equal(events.length, 1);
  // other event types are acknowledged and ignored
  const other = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_F', amount: 100, status: 'failed' } } } });
  const ig = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: other, headers: { 'x-razorpay-signature': sign(RZP, other, 'hex') } });
  assert.equal(ig.status, 200);
  assert.equal(ig.body.ignored, 'payment.failed');
});

test('an unlinked QR payment can be applied to a bill; a linked one settles the bill itself', async () => {
  const item = get(`SELECT i.id FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.available = 1 AND i.sold_out = 0 AND i.is_combo = 0
    AND i.available_from IS NULL AND i.available_days IS NULL AND c.available_from IS NULL
    AND NOT EXISTS (SELECT 1 FROM modifier_groups g WHERE g.item_id = i.id AND g.min_select > 0) AND NOT EXISTS (SELECT 1 FROM item_variants v WHERE v.item_id = i.id) ORDER BY i.id LIMIT 1`);
  const o = await call('POST', '/api/orders', { type: 'takeaway', items: [{ item_id: item.id, qty: 1 }] }, { as: 'cashier' });
  const total = o.body.total;
  // a static-QR payment arrives with no bill attached
  const body = razorpayBody('pay_B2', total);
  const w = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: body, headers: { 'x-razorpay-signature': sign(RZP, body, 'hex') } });
  const feed = await call('GET', '/api/payplus/feed', null, { as: 'cashier' });
  assert.ok(feed.body.totals.unapplied >= 1);
  const ap = await call('POST', `/api/payplus/events/${w.body.event_id}/apply`, { order_number: o.body.number }, { as: 'cashier' });
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  assert.equal(ap.body.order.status, 'paid');
  assert.equal((await call('POST', `/api/payplus/events/${w.body.event_id}/apply`, { order_id: o.body.id }, { as: 'cashier' })).status, 409, 'not twice');

  // a dynamic QR on the bill carries the bill's key, so the payment settles it straight away
  const o2 = await call('POST', '/api/orders', { type: 'takeaway', items: [{ item_id: item.id, qty: 2 }] }, { as: 'cashier' });
  const key = get('SELECT public_key FROM orders WHERE id = ?', o2.body.id).public_key;
  const b2 = razorpayBody('pay_C3', o2.body.total, { pixberry_order: key });
  const w2 = await call('POST', '/api/payplus/webhook/razorpay', null, { as: null, raw: b2, headers: { 'x-razorpay-signature': sign(RZP, b2, 'hex') } });
  assert.equal(w2.status, 200);
  const after = await call('GET', `/api/orders/${o2.body.id}`, null, { as: 'cashier' });
  assert.equal(after.body.status, 'paid');
  assert.equal(after.body.payments[0].reference, 'razorpay:pay_C3');
});

test('Cashfree and the generic PayPlus webhook', async () => {
  const CF = 'cf_secret_abcdef12';
  await call('PUT', '/api/payplus/gateways/cashfree', { enabled: true, secret: CF });
  const cf = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'o1', order_currency: 'INR' }, payment: { cf_payment_id: 998877, payment_status: 'SUCCESS', payment_amount: 120.5, payment_currency: 'INR', payment_group: 'upi', payment_method: { upi: { upi_id: 'anita@ybl' } } }, customer_details: { customer_name: 'Anita S' } } });
  const ts = String(Date.now());
  events.length = 0;
  const r1 = await call('POST', '/api/payplus/webhook/cashfree', null, { as: null, raw: cf, headers: { 'x-webhook-timestamp': ts, 'x-webhook-signature': sign(CF, ts + cf, 'base64') } });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.equal(events[0].amount, 12050);
  assert.equal(events[0].method, 'upi');
  assert.equal((await call('POST', '/api/payplus/webhook/cashfree', null, { as: null, raw: cf, headers: { 'x-webhook-timestamp': ts, 'x-webhook-signature': 'nope' } })).status, 401);

  const GEN = 'generic-secret-xyz';
  await call('PUT', '/api/payplus/gateways/generic', { enabled: true, secret: GEN });
  const g = JSON.stringify({ id: 'txn-1', amount_paise: 9900, method: 'upi', payer_name: 'Joe', payer_vpa: 'joe@upi', status: 'success' });
  const now = String(Math.floor(Date.now() / 1000));
  const r2 = await call('POST', '/api/payplus/webhook/generic', null, { as: null, raw: g, headers: { 'x-payplus-timestamp': now, 'x-payplus-signature': sign(GEN, `${now}.${g}`, 'hex') } });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  const old = String(Math.floor(Date.now() / 1000) - 3600);
  assert.equal((await call('POST', '/api/payplus/webhook/generic', null, { as: null, raw: g, headers: { 'x-payplus-timestamp': old, 'x-payplus-signature': sign(GEN, `${old}.${g}`, 'hex') } })).status, 401, 'replayed old webhook is refused');
  assert.equal((await call('POST', '/api/payplus/webhook/paypal', null, { as: null, raw: g })).status, 404);
});

let boxKey;
test('soundbox: pairing, long-poll wakes on a payment, ack, stale payments skipped', async () => {
  const p = await call('POST', '/api/payplus/devices', { name: 'Counter box' });
  assert.equal(p.status, 201);
  assert.match(p.body.key, /^ppx_/);
  boxKey = p.body.key;
  assert.equal((await call('POST', '/api/payplus/device/poll', { wait: 0 }, { key: 'ppx_nope' })).status, 401);
  // nothing from before pairing is replayed
  const first = await call('POST', '/api/payplus/device/poll', { wait: 0, firmware: 'test' }, { key: boxKey });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.announcements, []);
  // a long poll returns as soon as a payment arrives
  const t0 = Date.now();
  const waiting = call('POST', '/api/payplus/device/poll', { wait: 10 }, { key: boxKey });
  setTimeout(() => call('POST', '/api/payplus/test', { amount: 42 }, { as: 'cashier' }), 150);
  const got = await waiting;
  assert.ok(Date.now() - t0 < 5000, 'woken early');
  assert.equal(got.body.announcements.length, 1);
  const a = got.body.announcements[0];
  assert.equal(a.amount, 4200);
  assert.deepEqual(a.clips, ['chime', 'received', 'n_42', 'rupees', 'via_upi']);
  // played: acknowledge, and it isn't said again
  assert.equal((await call('POST', '/api/payplus/device/ack', { id: a.id }, { key: boxKey })).status, 200);
  assert.deepEqual((await call('POST', '/api/payplus/device/poll', { wait: 0 }, { key: boxKey })).body.announcements, []);
  // a payment older than the stale window is not announced late
  P.record({ branchId: 1, source: 'test', amount: 500, announce: false });
  require('../server/db').run(`UPDATE payplus_events SET created_at = ? WHERE id = (SELECT MAX(id) FROM payplus_events)`, new Date(Date.now() - 600e3).toISOString());
  assert.deepEqual((await call('POST', '/api/payplus/device/poll', { wait: 0 }, { key: boxKey })).body.announcements, []);
  // language and volume per box
  const dev = (await call('GET', '/api/payplus/devices')).body[0];
  assert.equal(dev.firmware, 'test');
  assert.equal((await call('PUT', `/api/payplus/devices/${dev.id}`, { language: 'hi', volume: 60 })).status, 200);
  await call('POST', '/api/payplus/test', { amount: 250 }, { as: 'cashier' });
  const hi = await call('POST', '/api/payplus/device/poll', { wait: 0 }, { key: boxKey });
  assert.equal(hi.body.volume, 60);
  assert.equal(hi.body.language, 'hi');
  assert.deepEqual(hi.body.announcements.at(-1).clips, ['chime', 'via_upi', 'h_2', 'n_50', 'rupees', 'received']);
  // removing the box stops its key working
  assert.equal((await call('DELETE', `/api/payplus/devices/${dev.id}`)).status, 200);
  assert.equal((await call('POST', '/api/payplus/device/poll', { wait: 0 }, { key: boxKey })).status, 401);
});

test('settings: minimum amount, POS methods, language; tests are not counted', async () => {
  assert.equal((await call('PUT', '/api/payplus/settings', { language: 'fr' })).status, 400);
  const s = await call('PUT', '/api/payplus/settings', { min_amount: 100, announce_pos: ['upi', 'cash'], language: 'ml' });
  assert.equal(s.status, 200);
  assert.equal(s.body.min_amount, 10000);
  events.length = 0;
  P.record({ branchId: 1, source: 'pos', amount: 5000, method: 'upi' });
  assert.equal(events.length, 0, 'below the minimum');
  P.record({ branchId: 1, source: 'pos', amount: 15000, method: 'upi' });
  assert.equal(events.length, 1);
  assert.match(events[0].text, /ലഭിച്ചു/);
  const feed = await call('GET', '/api/payplus/feed', null, { as: 'cashier' });
  assert.ok(feed.body.events.some(e => e.test));
  const tests = feed.body.events.filter(e => e.test).reduce((a, e) => a + e.amount, 0);
  const real = feed.body.events.filter(e => !e.test).reduce((a, e) => a + e.amount, 0);
  assert.ok(tests > 0);
  assert.equal(feed.body.totals.amount, real);
  assert.equal((await call('PUT', '/api/payplus/me', { push: true }, { as: 'cashier' })).body.push, true);
  await call('PUT', '/api/payplus/settings', { min_amount: 0, announce_pos: ['upi', 'card', 'wallet'], language: 'en' });
});
