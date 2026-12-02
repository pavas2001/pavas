'use strict';
// Pay Display: UPI QR for the bill on the counter screen (ESP32 device API + staff API).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixberry-pay-'));
process.env.PIXBERRY_DB = path.join(dir, 'test.db');
process.env.PIXBERRY_BACKUP_DIR = path.join(dir, 'backups');
process.env.ADMIN_PASSWORD = 'admin-pass-123';
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'scripts', 'seed.js')], { env: { ...process.env } });

const QRCode = require('qrcode');
const { createApp } = require('../server/index');
const { get, run } = require('../server/db');
const P = require('../server/paydisplay');

let base, server;
const tokens = {};
const tableId = label => get('SELECT id FROM tables WHERE label = ?', label).id;
const itemId = name => get('SELECT id FROM items WHERE name = ?', name).id;

async function call(method, url, body, { as = 'admin', key } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (key) headers['x-device-key'] = key;
  else if (as && tokens[as]) headers.authorization = `Bearer ${tokens[as]}`;
  const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}
const params = uri => Object.fromEntries(new URL(uri.replace('upi://pay', 'http://x/pay')).searchParams);

test.before(async () => {
  server = createApp().listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [u, p] of [['admin', 'admin-pass-123'], ['cashier', 'pixberry123'], ['kitchen', 'pixberry123']]) {
    const r = await call('POST', '/api/auth/login', { username: u, password: p }, { as: null });
    assert.equal(r.status, 200, `login ${u}`);
    tokens[u] = r.body.token;
  }
});
test.after(() => server.close());

let key, deviceId, orderId;

test('UPI settings are validated', async () => {
  assert.equal((await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: 'not a upi id' } })).status, 400);
  assert.equal((await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: '' } })).status, 400);
  assert.equal((await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: 'cafe@okaxis', merchant_code: '12' } })).status, 400);
  assert.equal((await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: 'cafe@okaxis' } }, { as: 'cashier' })).status, 403);
});

test('pairing a payment display; before UPI is set up it shows the setup screen', async () => {
  run(`DELETE FROM signal_devices WHERE kind = 'pay'`); // the seed's demo display; these tests pair their own
  const r = await call('POST', '/api/signal/devices', { kind: 'pay', name: 'Counter screen' });
  assert.equal(r.status, 201);
  key = r.body.key; deviceId = r.body.device.id;
  assert.equal(r.body.device.kind, 'pay');
  const s = await call('GET', '/api/device/pay', null, { key });
  assert.equal(s.status, 200);
  assert.equal(s.body.screen, 'setup');
  assert.equal(get('SELECT last_seen FROM signal_devices WHERE id = ?', deviceId).last_seen != null, true);
  assert.equal((await call('GET', '/api/device/pay', null, { key: 'pbd_nope' })).status, 401);
});

test('idle: the static UPI QR, with no amount', async () => {
  const ok = await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: 'pixberry@okaxis', payee_name: 'Pixberry Cafe' } });
  assert.equal(ok.status, 200);
  const s = await call('GET', '/api/device/pay', null, { key });
  assert.equal(s.body.screen, 'idle');
  const p = params(s.body.uri);
  assert.equal(p.pa, 'pixberry@okaxis');
  assert.equal(p.pn, 'Pixberry Cafe');
  assert.equal(p.am, undefined);
  assert.equal(p.cu, 'INR');
  // the module grid decodes back to the same QR the qrcode library makes
  const ref = QRCode.create(s.body.uri, { errorCorrectionLevel: 'M' }).modules;
  assert.equal(s.body.qr.size, ref.size);
  const bits = Buffer.from(s.body.qr.bits, 'hex');
  for (let i = 0; i < ref.size * ref.size; i++) assert.equal(!!(bits[i >> 3] & (0x80 >> (i & 7))), !!ref.data[i]);
});

test('billing an order puts its exact amount on the counter display', async () => {
  const o = await call('POST', '/api/orders', { type: 'dine_in', table_id: tableId('T5'), items: [{ item_id: itemId('Americano'), qty: 2 }] });
  assert.equal(o.status, 201);
  orderId = o.body.id;
  const before = (await call('GET', '/api/device/pay', null, { key })).body;

  // long-poll with the current version: answers as soon as the bill appears
  const waiting = call('GET', `/api/device/pay?v=${before.v}&wait=10`, null, { key });
  await new Promise(r => setTimeout(r, 150));
  const t0 = Date.now();
  const billed = await call('POST', `/api/orders/${orderId}/bill`, {}, { as: 'cashier' });
  assert.equal(billed.status, 200);
  assert.deepEqual(billed.body.pay_display, [deviceId]);
  const s = (await waiting).body;
  assert.ok(Date.now() - t0 < 3000, 'long-poll returns promptly');
  assert.equal(s.screen, 'bill');
  assert.equal(s.amount, billed.body.balance);
  assert.match(s.amount_text, /^Rs\.\d/);
  assert.equal(s.title, `Bill #${billed.body.number}`);
  assert.equal(s.subtitle, 'Table T5');
  const p = params(s.uri);
  assert.equal(p.am, (billed.body.balance / 100).toFixed(2));
  assert.equal(p.tn, `Bill ${billed.body.number} Table T5`);
  assert.ok(s.uri.includes('pa=pixberry@okaxis&'), '@ is not percent-encoded');
  assert.equal(p.tr, undefined, 'no transaction ref for a personal UPI ID');

  // the same version and nothing changed: waits, then returns the same state
  const same = await call('GET', `/api/device/pay?v=${s.v}&wait=1`, null, { key });
  assert.equal(same.body.v, s.v);

  // the POS can show the same QR on screen
  const q = await call('GET', `/api/orders/${orderId}/upi-qr`, null, { as: 'cashier' });
  assert.equal(q.status, 200);
  assert.equal(q.body.uri, s.uri);
  assert.match(q.body.svg, /^<svg/);
  assert.equal((await call('GET', `/api/orders/${orderId}/upi-qr`, null, { as: 'kitchen' })).status, 403);
});

test('a part payment updates the amount; paying in full shows the tick, then idle', async () => {
  const o = (await call('GET', `/api/orders/${orderId}`, null, { as: 'cashier' })).body;
  await call('POST', `/api/orders/${orderId}/payments`, { method: 'cash', amount: 10000 }, { as: 'cashier' });
  let s = (await call('GET', '/api/device/pay', null, { key })).body;
  assert.equal(s.screen, 'bill');
  assert.equal(s.amount, o.balance - 10000);

  await call('PUT', '/api/settings/upi', { value: { enabled: true, vpa: 'pixberry@okaxis', paid_screen_s: 2 } });
  await call('POST', `/api/orders/${orderId}/payments`, { method: 'upi', amount: s.amount, reference: 'UTR123' }, { as: 'cashier' });
  s = (await call('GET', '/api/device/pay', null, { key })).body;
  assert.equal(s.screen, 'paid');
  assert.ok(s.poll_s <= 2);
  // long-poll ends by itself when the tick is due to go away
  const next = (await call('GET', `/api/device/pay?v=${s.v}&wait=10`, null, { key })).body;
  assert.equal(next.screen, 'idle');
  assert.equal(get('SELECT pay_order_id FROM signal_devices WHERE id = ?', deviceId).pay_order_id, null);
});

test('showing a bill by hand, clearing it, and errors', async () => {
  const o = (await call('POST', '/api/orders', { type: 'takeaway', items: [{ item_id: itemId('Americano'), qty: 1 }] })).body;
  const shown = await call('POST', `/api/orders/${o.id}/pay-display`, {}, { as: 'cashier' });
  assert.equal(shown.status, 200);
  assert.deepEqual(shown.body.shown_on, [deviceId]);
  assert.equal(shown.body.displays[0].pay_order_number, o.number);
  let s = (await call('GET', '/api/device/pay', null, { key })).body;
  assert.equal(s.screen, 'bill');
  assert.equal(s.subtitle, 'Takeaway');

  assert.equal((await call('POST', `/api/pay/displays/${deviceId}/clear`, {}, { as: 'cashier' })).status, 200);
  s = (await call('GET', '/api/device/pay', null, { key })).body;
  assert.equal(s.screen, 'idle');

  assert.equal((await call('POST', `/api/orders/${o.id}/pay-display`, { device_id: 99999 })).status, 404);
  assert.equal((await call('POST', `/api/orders/${orderId}/pay-display`, {})).status, 409, 'already paid');
  // cubes can't use the display endpoint
  const cube = await call('POST', '/api/signal/devices', { kind: 'cube', table_id: tableId('T6') });
  assert.equal((await call('GET', '/api/device/pay', null, { key: cube.body.key })).status, 400);
});

test('text for the device is plain ASCII', () => {
  assert.equal(P.screenText('Pixberry Café · Kochi'), 'Pixberry Cafe - Kochi');
  assert.equal(P.screenText('“Chai” — ₹40'), '"Chai" - 40');
  assert.equal(P.screenText('ചായക്കട'), '');
});

test('merchant UPI IDs get a merchant code and transaction ref', () => {
  const uri = P.upiUri({ amountPaise: 12345, note: 'Bill #7', ref: 'PB7' }, { vpa: 'shop@hdfcbank', payee_name: 'Shop', merchant_code: '5814' });
  const p = params(uri);
  assert.equal(p.am, '123.45');
  assert.equal(p.mc, '5814');
  assert.equal(p.tr, 'PB7');
});
