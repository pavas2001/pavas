'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pomcaff-'));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.TWILIO_ACCOUNT_SID;
const app = require('../server/index.js');

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://localhost:${server.address().port}/api`; r(); }); }));
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (p, body, method) => {
    const res = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  };
}
async function signup(api, phone, role, extra = {}) {
  const otp = await api('/auth/otp', { phone, role, mode: 'signup' });
  assert.equal(otp.testMode, true);
  return api('/auth/verify', { phone, role, mode: 'signup', code: otp.testCode, name: 'Test', ...extra });
}

test('sample offers are seeded and marked', async () => {
  const api = client();
  const { offers } = await api('/offers');
  assert.ok(offers.length >= 10);
  assert.ok(offers.every(o => o.sample));
});

test('phone validation and login before signup', async () => {
  const api = client();
  assert.equal((await api('/auth/otp', { phone: '12345', role: 'customer', mode: 'signup' })).status, 400);
  assert.equal((await api('/auth/otp', { phone: '9000000001', role: 'customer', mode: 'login' })).status, 404);
});

test('wrong code is rejected and limited', async () => {
  const api = client();
  await api('/auth/otp', { phone: '9000000002', role: 'customer', mode: 'signup' });
  for (let i = 0; i < 5; i++) assert.equal((await api('/auth/verify', { phone: '9000000002', role: 'customer', mode: 'signup', code: '999999x', name: 'A' })).status, 400);
  assert.equal((await api('/auth/verify', { phone: '9000000002', role: 'customer', mode: 'signup', code: '000000', name: 'A' })).status, 429);
});

test('owner posts offer; it leads the hero; diner claims; owner redeems once', async () => {
  const owner = client(), diner = client();
  const o = await signup(owner, '9000000003', 'owner', { cafe: { name: 'Test Café', type: 'cafe', area: 'A', city: 'B' } });
  assert.equal(o.user.role, 'owner');
  const draft = (await owner('/partner/ai/write', { kind: 'combo', notes: 'tea + samosa for 49, usually 80' })).draft;
  assert.equal(draft.price, 49); assert.equal(draft.items, 'Tea + Samosa');
  const { offer } = await owner('/partner/offers', { kind: 'combo', ...draft, originalPrice: draft.original_price, photo: '/img/samosa.jpg' });
  assert.equal((await owner('/partner/offers', { kind: 'coupon', title: 'x', badge: '1', photo: 'https://evil/x.jpg' })).offer.photo, '');
  const featured = (await diner('/offers/featured')).offers;
  assert.equal(featured[0].id, offer.id);

  assert.equal((await diner('/claims', { offerId: offer.id })).status, 401);
  await signup(diner, '9000000004', 'customer');
  assert.equal((await owner('/claims', { offerId: offer.id })).status, 403);
  const { claim } = await diner('/claims', { offerId: offer.id });
  assert.match(claim.code, /^PC-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal((await diner('/claims', { offerId: offer.id })).claim.code, claim.code);
  assert.equal((await diner('/partner/redeem', { code: claim.code })).status, 403);
  assert.equal((await owner('/partner/redeem', { code: claim.code.toLowerCase() })).ok, true);
  assert.equal((await owner('/partner/redeem', { code: claim.code })).status, 409);
  const fy = await diner('/for-you');
  assert.ok(fy.picks.length > 0 && fy.picks.every(p => p.offer.id !== offer.id));
});

test('owners cannot touch other cafés offers', async () => {
  const a = client(), b = client();
  await signup(a, '9000000005', 'owner', { cafe: { name: 'A', type: 'cafe' } });
  await signup(b, '9000000006', 'owner', { cafe: { name: 'B', type: 'resto' } });
  const { offer } = await a('/partner/offers', { kind: 'coupon', title: 'Mine', badge: '10%' });
  assert.equal((await b(`/partner/offers/${offer.id}`, null, 'DELETE')).status, 404);
  assert.equal((await a(`/partner/offers/${offer.id}`, { active: false }, 'PATCH')).offer.active, false);
  assert.ok(!(await b('/offers')).offers.some(o => o.id === offer.id));
});

test('uploads accept real images only', async () => {
  const api = client();
  await signup(api, '9000000007', 'owner', { cafe: { name: 'C', type: 'bakery' } });
  assert.equal((await api('/partner/upload', { dataUrl: 'data:image/png;base64,' + Buffer.from('<svg>').toString('base64') })).status, 400);
  const jpg = fs.readFileSync(path.join(__dirname, '..', 'public', 'img', 'samosa.jpg')).toString('base64');
  const up = await api('/partner/upload', { dataUrl: 'data:image/jpeg;base64,' + jpg });
  assert.match(up.url, /^\/uploads\/[\w-]+\.jpg$/);
});
