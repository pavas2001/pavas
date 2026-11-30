'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixberry-portal-'));
process.env.PIXBERRY_DB = path.join(dir, 'test.db');
process.env.PIXBERRY_BACKUP_DIR = path.join(dir, 'backups');
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { createApp, bootstrap } = require('../server/index');
const { setSetting, getSetting } = require('../server/util');
const { createPortal, normalizeCode, validateCode } = require('../portal/server');

const listen = async srv => { srv.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r)); return `http://127.0.0.1:${srv.address().port}`; };
let cafe, cafeBase, portal, portalBase, deadPortal, deadBase;

test.before(async () => {
  bootstrap();
  setSetting('cafe', { ...getSetting('cafe'), name: 'Bluemoon Café', logo_url: '/assets/icon.svg' });
  cafe = createApp().listen(0, '127.0.0.1');
  await new Promise(r => cafe.once('listening', r));
  cafeBase = `http://127.0.0.1:${cafe.address().port}`;
  // Every code resolves to the test café server
  portal = createPortal({ domain: 'pixberry.com', cafeUrl: cafeBase, reserved: 'acme' });
  portalBase = await listen(portal);
  // A port nothing listens on: no such café
  deadPortal = createPortal({ domain: 'pixberry.com', cafeUrl: 'http://127.0.0.1:9/{cafe}' });
  deadBase = await listen(deadPortal);
});
test.after(() => { cafe.close(); portal.close(); deadPortal.close(); });

test('café server exposes its public name for the portal', async () => {
  const r = await fetch(`${cafeBase}/api/public/cafe`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { pixberry: true, name: 'Bluemoon Café', logo_url: '/assets/icon.svg' });
});

test('normalizes what people type into a café code', () => {
  for (const s of ['bluemoon', ' Bluemoon ', 'bluemoon.pixberry.com', 'https://bluemoon.pixberry.com/admin', 'BLUEMOON.PIXBERRY.COM.'])
    assert.equal(normalizeCode(s, 'pixberry.com'), 'bluemoon', s);
  const reserved = new Set(['app']);
  assert.equal(validateCode('bluemoon', reserved), null);
  assert.equal(validateCode('chai-point-2', reserved), null);
  for (const bad of ['', 'ab', '-abc', 'abc-', 'a--b', 'has space', 'x'.repeat(33), 'other.domain', 'app'])
    assert.ok(validateCode(bad, reserved), bad);
});

test('finds a café and returns its address, name and logo', async () => {
  const r = await fetch(`${portalBase}/api/lookup?cafe=${encodeURIComponent('https://Bluemoon.pixberry.com/admin')}`);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.code, 'bluemoon');
  assert.equal(body.name, 'Bluemoon Café');
  assert.equal(body.url, cafeBase);
  assert.equal(body.logo_url, `${cafeBase}/assets/icon.svg`);
});

test('rejects invalid and reserved codes', async () => {
  for (const code of ['', 'ab', 'app', 'www', 'acme', 'evil.com']) {
    const r = await fetch(`${portalBase}/api/lookup?cafe=${encodeURIComponent(code)}`);
    assert.equal(r.status, 400, code);
    assert.ok((await r.json()).error);
  }
});

test('reports an unknown café as not found', async () => {
  const r = await fetch(`${deadBase}/api/lookup?cafe=nosuchcafe`);
  assert.equal(r.status, 404);
  assert.match((await r.json()).error, /nosuchcafe/);
});

test('serves the page with the domain filled in and strict headers', async () => {
  const r = await fetch(`${portalBase}/`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /\.pixberry\.com/);
  assert.doesNotMatch(html, /\{\{DOMAIN\}\}/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${portalBase}/portal.js`)).status, 200);
  assert.equal((await fetch(`${portalBase}/healthz`)).status, 200);
  assert.equal((await fetch(`${portalBase}/nope`)).status, 404);
  assert.equal((await fetch(`${portalBase}/`, { method: 'POST' })).status, 405);
});

test('limits lookups per visitor', async () => {
  const p = createPortal({ domain: 'pixberry.com', cafeUrl: cafeBase });
  const base = await listen(p);
  let last;
  for (let i = 0; i < 31; i++) last = await fetch(`${base}/api/lookup?cafe=bluemoon`);
  assert.equal(last.status, 429);
  p.close();
});
