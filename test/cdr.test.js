'use strict';
// Design files: CDR Studio mounted inside Pixberry (sign-in, permission, per-person files, the page).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixberry-cdr-'));
process.env.PIXBERRY_DB = path.join(dir, 'test.db');
process.env.PIXBERRY_BACKUP_DIR = path.join(dir, 'backups');
process.env.PIXBERRY_CDR_DIR = path.join(dir, 'cdr');
process.env.ADMIN_PASSWORD = 'admin-pass-123';

const { createApp, bootstrap } = require('../server/index');
const { run } = require('../server/db');
const { hashPassword } = require('../server/auth');

let base, server;
const tokens = {};
const SVG = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#1f6f5c"/></svg>';

async function login(username, password) {
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
  assert.equal(res.status, 200);
  return (await res.json()).token;
}
const auth = (who) => ({ authorization: `Bearer ${tokens[who]}` });

test.before(async () => {
  bootstrap();
  run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', 'Manager', 'mgr', hashPassword('mgr-pass-123'), 'manager');
  run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', 'Waiter', 'waiter', hashPassword('waiter-pass-123'), 'waiter');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  tokens.admin = await login('admin', 'admin-pass-123');
  tokens.mgr = await login('mgr', 'mgr-pass-123');
  tokens.waiter = await login('waiter', 'waiter-pass-123');
});
test.after(() => server.close());

test('the design files API needs a signed-in user with the design.files permission', async () => {
  assert.equal((await fetch(`${base}/api/cdr/status`)).status, 401);
  assert.equal((await fetch(`${base}/api/cdr/status`, { headers: auth('waiter') })).status, 403);
  const ok = await fetch(`${base}/api/cdr/status`, { headers: auth('mgr') });
  assert.equal(ok.status, 200);
  assert.ok((await ok.json()).formats.some((f) => f.id === 'pdf'));
});

test('files open, show their details and stay private to the person who opened them', async () => {
  const up = await fetch(`${base}/api/cdr/files?name=logo.cdr`, { method: 'POST', headers: { ...auth('admin'), 'content-type': 'application/octet-stream' }, body: SVG });
  assert.equal(up.status, 201);
  const info = await up.json();
  assert.equal(info.kind, 'svg');
  assert.equal(info.label, 'SVG drawing (saved with a .cdr name)');

  const own = await fetch(`${base}/api/cdr/files/${info.id}/view.svg`, { headers: auth('admin') });
  assert.equal(own.status, 200);
  assert.match(await own.text(), /<rect/);
  assert.equal((await fetch(`${base}/api/cdr/files/${info.id}`, { headers: auth('mgr') })).status, 404);
  assert.deepEqual(await (await fetch(`${base}/api/cdr/files`, { headers: auth('mgr') })).json(), []);

  const calls = await (await fetch(`${base}/api/cdr/files?name=calls.cdr`, { method: 'POST', headers: auth('mgr'), body: 'src,dst,duration\n100,200,30\n' })).json();
  const csv = await fetch(`${base}/api/cdr/files/${calls.id}/export/csv`, { headers: auth('mgr') });
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /src,dst,duration/);

  assert.equal((await fetch(`${base}/api/cdr/files/${info.id}`, { method: 'DELETE', headers: auth('admin') })).status, 200);
  assert.equal((await fetch(`${base}/api/cdr/files/${info.id}`, { headers: auth('admin') })).status, 404);
});

test('the Design files page is served with the Pixberry settings', async () => {
  const redirect = await fetch(`${base}/cdr`, { redirect: 'manual' });
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), '/cdr/');
  const page = await (await fetch(`${base}/cdr/`)).text();
  assert.match(page, /CDR Studio/);
  assert.match(page, /<script src="config.js"><\/script>/);
  const cfg = await (await fetch(`${base}/cdr/config.js`)).text();
  assert.match(cfg, /"api":"\/api\/cdr"/);
  assert.match(cfg, /"tokenKey":"pb.token"/);
  assert.equal((await fetch(`${base}/cdr/app.js`)).status, 200);
});
