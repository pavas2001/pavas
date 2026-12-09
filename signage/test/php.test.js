'use strict';
// Runs the PHP edition (signage/web) on PHP's built-in server and checks the API end to end.
const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let php = true;
try { execFileSync('php', ['-r', 'exit(extension_loaded("pdo_sqlite") ? 0 : 1);']); } catch { php = false; }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-php-'));
const port = 3300 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
let srv, token = '';

async function call(method, route, body) {
  const [p, qs] = route.split('?');
  let url = `${base}/api.php?r=${encodeURIComponent(p)}${qs ? '&' + qs : ''}`;
  if (method === 'PUT' || method === 'DELETE') url += '&_m=' + method;
  const r = await fetch(url, { method: method === 'GET' ? 'GET' : 'POST', headers: { 'X-Auth-Token': token, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}

test('PHP edition', { skip: !php && 'php with pdo_sqlite is not installed' }, async t => {
  srv = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', path.join(__dirname, '..', 'web')], { env: { ...process.env, SIGNAGE_DB: path.join(dir, 'test.sqlite') }, stdio: 'ignore' });
  t.after(() => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/api.php?r=/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }

  await t.test('first-run setup creates the admin', async () => {
    assert.equal((await call('GET', '/setup')).body.needed, true);
    assert.equal((await call('GET', '/meta')).status, 401);
    const r = await call('POST', '/setup', { name: 'Owner', username: 'owner', password: 'secret1', company_name: 'Test Signs' });
    token = r.body.token;
    assert.ok(token);
    assert.equal((await call('POST', '/setup', { username: 'x', password: 'yyyyyy' })).status, 403);
    const m = (await call('GET', '/meta')).body;
    assert.equal(m.settings.company_name, 'Test Signs');
    assert.equal(m.user.role, 'admin');
    token = '';
    assert.equal((await call('POST', '/login', { username: 'owner', password: 'bad' })).status, 401);
    token = (await call('POST', '/login', { username: 'owner', password: 'secret1' })).body.token;
  });

  await t.test('job lifecycle and totals match the Node edition', async () => {
    const j = (await call('POST', '/jobs', { title: 'Shop board', new_client: { name: 'Test Client', phone: '9000000001' }, gst_rate: 18,
      items: [{ description: 'ACP', width: 10, height: 4, unit: 'ft', qty: 1, rate_type: 'sqft', rate: 100 }, { description: 'Letters', width: 120, height: 24, unit: 'in', qty: 1, rate_type: 'sqft', rate: 0 }] })).body;
    assert.match(j.job_no, /^SG-\d{4}-0001$/);
    assert.equal(j.total, 4720);
    assert.equal(j.sqft, 60);
    assert.equal(typeof j.client_id, 'number');
    let r = await call('PUT', `/jobs/${j.id}`, { status: 'approved', due_date: '2020-01-01' });
    assert.equal(r.body.status, 'approved');
    assert.equal(r.body.overdue, true);
    r = await call('POST', `/jobs/${j.id}/payments`, { amount: 2000, mode: 'upi' });
    assert.equal(r.body.balance, 2720);
    r = await call('POST', `/jobs/${j.id}/tasks`, { kind: 'installation', date: '2020-01-01' });
    r = await call('PUT', `/tasks/${r.body.tasks[0].id}`, { done: true });
    assert.equal(r.body.tasks[0].done, 1);
    await call('POST', '/expenses', { job_id: j.id, amount: 1500, category: 'material' });
    assert.equal((await call('GET', `/jobs/${j.id}`)).body.profit, 2500);
    r = await call('PUT', `/jobs/${j.id}`, { status: 'completed' });
    assert.ok(r.body.completed_date);
    const d = (await call('GET', '/dashboard')).body;
    assert.equal(d.receivable, 2720);
    assert.equal(d.counts.completed, 1);
    const rep = (await call('GET', '/reports?from=2000-01-01&to=2100-01-01')).body;
    assert.equal(rep.summary.jobs_completed, 1);
    assert.equal(rep.outstanding[0].balance, 2720);
    assert.equal(rep.by_sign_type.length, 1);
    const dup = (await call('POST', `/jobs/${j.id}/duplicate`)).body;
    assert.match(dup.job_no, /0002$/);
    assert.equal((await call('GET', '/jobs?q=Test%20Client')).body.length, 2);
    assert.equal((await call('GET', '/jobs?status=open')).body.length, 1);
    assert.equal((await call('POST', '/jobs', { title: '' })).status, 400);
    const cl = (await call('GET', '/clients')).body;
    assert.equal(cl[0].balance, 2720);
    assert.equal((await call('DELETE', `/clients/${cl[0].id}`)).status, 400);
    assert.equal((await call('DELETE', `/jobs/${dup.id}`)).status, 200);
  });

  await t.test('roles', async () => {
    await call('POST', '/users', { name: 'Fitter', username: 'fitter', password: 'fitter-pass', role: 'staff' });
    const admin = token;
    token = (await call('POST', '/login', { username: 'fitter', password: 'fitter-pass' })).body.token;
    assert.equal((await call('GET', '/reports')).status, 403);
    assert.equal((await call('DELETE', '/jobs/1')).status, 403);
    assert.equal((await call('GET', '/export')).status, 403);
    assert.equal((await call('GET', '/jobs')).status, 200);
    token = admin;
  });

  await t.test('excel row import and export data', async () => {
    const mapping = { job_no: 0, date: 1, client_name: 2, client_phone: 3, title: 4, size: 5, qty: 6, rate: 7, amount: 8, paid: 9, status: 10, site_location: 11 };
    const rows = [
      ['W-1', '2026-11-02', 'Alpha Stores', 9876500001, 'Front flex', '20x5', 1, 25, 2500, 1000, 'Completed', 'Market road'],
      ['W-1', '', 'Alpha Stores', 9876500001, 'Side flex', '5x3', 2, 25, 750, '', '', ''],
      ['W-2', '03/11/2026', 'Beta Clinic', '9876500002', 'LED board', '', '', '', '₹ 18,000', '5,000', 'work in progress', 'Hospital jn'],
      ['', '', '', '', '', '', '', '', '', '', '', ''],
    ];
    const r = (await call('POST', '/import/commit', { rows, mapping, defaults: { status: 'completed', gst_rate: 0 } })).body;
    assert.deepEqual({ ...r, errors: r.errors.length }, { jobs: 2, items: 3, clients: 2, payments: 2, skipped: 1, duplicates: 0, errors: 0 });
    const jobs = (await call('GET', '/jobs?q=W-')).body;
    const w1 = jobs.find(j => j.job_no === 'W-1'), w2 = jobs.find(j => j.job_no === 'W-2');
    assert.equal(w1.total, 3250); assert.equal(w1.paid, 1000); assert.equal(w1.sqft, 130); assert.equal(w1.enquiry_date, '2026-11-02');
    assert.equal(w2.total, 18000); assert.equal(w2.status, 'production'); assert.equal(w2.balance, 13000); assert.equal(w2.enquiry_date, '2026-11-03');
    const again = (await call('POST', '/import/commit', { rows, mapping, defaults: {} })).body;
    assert.equal(again.jobs, 0); assert.equal(again.duplicates, 3);
    const ex = (await call('GET', '/export')).body;
    assert.ok(ex.jobs.length >= 3 && ex.items.length >= 4 && ex.clients.length >= 3 && ex.payments.length >= 3);
  });

  await t.test('private files are not served', async () => {
    // PHP's built-in server ignores .htaccess, so this checks the random database name and code folder guards
    const cfg = fs.readdirSync(dir);
    assert.ok(cfg.includes('test.sqlite'));
    const r = await fetch(base + '/api-core.php');
    assert.equal(r.status, 403);
  });
});
