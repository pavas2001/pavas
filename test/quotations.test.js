'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixberry-quote-'));
process.env.PIXBERRY_DB = path.join(dir, 'test.db');
process.env.PIXBERRY_BACKUP_DIR = path.join(dir, 'backups');
process.env.ADMIN_PASSWORD = 'admin-pass-123';
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'scripts', 'seed.js')], { env: process.env });

const { createApp } = require('../server/index');
const { get, run } = require('../server/db');
const Q = require('../server/quotes');

let base, server, token;
async function call(method, url, body, auth = true) {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(auth && token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}
async function login(username, password) { return (await call('POST', '/api/auth/login', { username, password }, false)).body.token; }

test.before(async () => {
  server = createApp().listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  token = await login('admin', 'admin-pass-123');
});
test.after(() => server.close());

const tax = { enabled: true, mode: 'exclusive', rate: 5, label: 'GST', split: true, rounding: true };

test('quote totals: line rounding, discounts, exclusive and inclusive tax, round-off', () => {
  const lines = [{ qty: 3, unit_price: 12000 }, { qty: 2.5, unit_price: 33333 }]; // 360.00 + 833.325 → 833.33
  assert.deepEqual(Q.computeTotals(lines, { tax: { ...tax, rounding: false } }), { subtotal: 119333, discount: 0, tax: 5967, round_off: 0, total: 125300 });
  const pct = Q.computeTotals(lines, { discount_type: 'percent', discount_value: 10, tax });
  assert.equal(pct.discount, 11933);
  assert.equal(pct.total % 100, 0, 'rounded to whole rupees');
  assert.equal(Q.computeTotals([{ qty: 1, unit_price: 500 }], { discount_type: 'flat', discount_value: 9999, tax }).discount, 500, 'flat discount capped at subtotal');
  const incl = Q.computeTotals([{ qty: 1, unit_price: 10500 }], { tax: { ...tax, mode: 'inclusive', rounding: false } });
  assert.deepEqual([incl.tax, incl.total], [500, 10500]);
  assert.equal(Q.computeTotals(lines, { tax: { ...tax, enabled: false, rounding: false } }).total, 119333);
});

test('create, edit, send, customer accepts, convert to an order', async () => {
  const item = get('SELECT id, name, price FROM items WHERE available = 1 ORDER BY id LIMIT 1');
  let r = await call('POST', '/api/quotations', {
    title: 'Office breakfast', customer_name: 'Neha Rao', company: 'Acme Ltd', customer_phone: '+91 90000 11111', customer_email: 'neha@example.com',
    event_date: '2027-01-20', event_time: '09:00', guests: 40, discount_type: 'percent', discount_value: 5,
    lines: [{ item_id: item.id, qty: 40 }, { description: 'Delivery & setup', qty: 1, unit_price: 150000 }, { description: 'Fruit platter', qty: 2.5, unit: 'kg', unit_price: 60000 }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  let q = r.body;
  assert.match(q.number, /^QT-\d{4}-0001$/);
  assert.equal(q.status, 'draft');
  assert.equal(q.lines[0].unit_price, item.price, 'menu price used when no price given');
  assert.equal(q.lines[0].description, item.name);
  assert.equal(q.subtotal, item.price * 40 + 150000 + 150000);
  assert.ok(q.terms.length > 0, 'default terms filled in');
  assert.ok(q.valid_until > new Date().toISOString().slice(0, 10));

  r = await call('POST', '/api/quotations', { customer_name: 'X', lines: [] });
  assert.equal(r.status, 400);
  r = await call('POST', '/api/quotations', { customer_name: '', lines: [{ description: 'a', qty: 1, unit_price: 1 }] });
  assert.equal(r.status, 400);

  r = await call('PUT', `/api/quotations/${q.id}`, { guests: 45, discount_type: null });
  assert.equal(r.body.guests, 45);
  assert.equal(r.body.discount, 0);
  assert.equal(r.body.lines.length, 3, 'lines kept when not sent');

  // The customer's page and public JSON (no internal notes)
  let page = await fetch(`${base}/q/${q.public_key}?staff=1`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Neha Rao/);
  r = await call('POST', `/api/public/quotes/${q.public_key}/respond`, { action: 'accept' }, false);
  assert.equal(r.status, 409, 'a draft cannot be accepted');

  r = await call('POST', `/api/quotations/${q.id}/send`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.quotation.status, 'sent');
  assert.match(r.body.link, new RegExp(`/q/${q.public_key}$`));
  assert.ok(r.body.messages.length >= 1, 'a message was queued (or recorded as skipped)');

  page = await fetch(`${base}/q/${q.public_key}`);
  assert.match(await page.text(), /Accept quotation/);
  assert.ok(get('SELECT viewed_at FROM quotations WHERE id = ?', q.id).viewed_at, 'first customer view recorded');
  r = await call('GET', `/api/public/quotes/${q.public_key}`, null, false);
  assert.equal(r.body.internal_notes, undefined);

  r = await call('POST', `/api/public/quotes/${q.public_key}/respond`, { action: 'accept', name: 'Neha', note: 'Looks good' }, false);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'accepted');
  r = await call('PUT', `/api/quotations/${q.id}`, { guests: 50 });
  assert.equal(r.status, 409, 'accepted quotes are locked');

  r = await call('POST', `/api/quotations/${q.id}/convert`, {});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const order = r.body.order;
  assert.equal(r.body.quotation.status, 'converted');
  assert.equal(order.type, 'takeaway');
  assert.equal(order.subtotal, r.body.quotation.subtotal, 'order carries the quoted prices');
  assert.ok(order.items.some(i => i.name === 'Fruit platter (2.5 kg)' && i.qty === 1 && i.unit_price === 150000));
  assert.ok(order.items.every(i => i.kds_status === 'served'), 'not sent to the kitchen unless asked');
  r = await call('POST', `/api/quotations/${q.id}/convert`, {});
  assert.equal(r.status, 409, 'cannot convert twice');

  r = await call('GET', '/api/quotations/summary');
  assert.equal(r.body.won.n, 1);
});

test('duplicate, decline, delete drafts, numbering and expiry', async () => {
  let r = await call('POST', '/api/quotations', { customer_name: 'Sam', lines: [{ description: 'Birthday cake', qty: 1, unit_price: 250000 }] });
  const q = r.body;
  r = await call('POST', `/api/quotations/${q.id}/duplicate`);
  assert.equal(r.status, 201);
  assert.notEqual(r.body.number, q.number);
  assert.equal(r.body.lines[0].description, 'Birthday cake');
  r = await call('DELETE', `/api/quotations/${r.body.id}`);
  assert.equal(r.status, 200);

  r = await call('POST', `/api/quotations/${q.id}/status`, { status: 'accepted' });
  assert.equal(r.status, 409, 'draft → accepted is not allowed');
  await call('POST', `/api/quotations/${q.id}/status`, { status: 'sent' });
  r = await call('POST', `/api/public/quotes/${q.public_key}/respond`, { action: 'decline', note: 'Too pricey' }, false);
  assert.equal(r.body.status, 'declined');
  assert.equal((await call('DELETE', `/api/quotations/${q.id}`)).status, 409, 'only drafts can be deleted');

  // A sent quote past its date expires and can no longer be accepted
  r = await call('POST', '/api/quotations', { customer_name: 'Old', valid_until: '2030-01-01', lines: [{ description: 'Tea urn', qty: 1, unit_price: 90000 }] });
  const old = r.body;
  await call('POST', `/api/quotations/${old.id}/status`, { status: 'sent' });
  run('UPDATE quotations SET valid_until = ? WHERE id = ?', '2020-01-01', old.id);
  r = await call('GET', `/api/quotations?status=expired`);
  assert.ok(r.body.some(x => x.id === old.id));
  r = await call('POST', `/api/public/quotes/${old.public_key}/respond`, { action: 'accept' }, false);
  assert.equal(r.status, 409);
  r = await call('PUT', `/api/quotations/${old.id}`, { valid_until: '2031-01-01' });
  assert.equal(r.body.status, 'sent', 'new date re-opens it');
});

test('permissions: cashiers cannot see quotations by default', async () => {
  const t = await login('cashier', 'pixberry123');
  const res = await fetch(`${base}/api/quotations`, { headers: { authorization: `Bearer ${t}` } });
  assert.equal(res.status, 403);
  const mt = await login('manager', 'pixberry123');
  const res2 = await fetch(`${base}/api/quotations`, { headers: { authorization: `Bearer ${mt}` } });
  assert.equal(res2.status, 200);
  assert.equal((await fetch(`${base}/q/not-a-key`)).status, 404);
});
