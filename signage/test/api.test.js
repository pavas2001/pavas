'use strict';
process.env.SIGNAGE_DB = ':memory:';
process.env.ADMIN_PASSWORD = 'admin-pass';
const test = require('node:test');
const assert = require('node:assert');
const ExcelJS = require('exceljs');
const { createApp } = require('../server/app');
const { ensureAdmin } = require('../server/auth');
const C = require('../server/calc');
const X = require('../server/excel');

let base, server, token;
async function call(method, path, body, raw) {
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = 'application/octet-stream';
  const r = await fetch(base + '/api' + path, { method, headers, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}

test.before(async () => {
  ensureAdmin();
  server = createApp().listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('calculations', () => {
  assert.equal(C.itemAmount({ width: 10, height: 4, unit: 'ft', qty: 2, rate_type: 'sqft', rate: 50 }), 4000);
  assert.equal(C.itemAmount({ width: 120, height: 48, unit: 'in', qty: 1, rate_type: 'sqft', rate: 10 }), 400);
  assert.equal(C.itemAmount({ width: 12, height: 0, unit: 'ft', qty: 1, rate_type: 'rft', rate: 900 }), 10800);
  assert.equal(C.itemAmount({ qty: 4, rate_type: 'piece', rate: 1800 }), 7200);
  assert.equal(C.itemAmount({ qty: 3, rate_type: 'lumpsum', rate: 5000 }), 5000);
  assert.deepEqual(C.parseSize('10 X 4 ft'), { width: 10, height: 4, unit: 'ft' });
  assert.deepEqual(C.parseSize('120*48 in'), { width: 120, height: 48, unit: 'in' });
  const t = C.jobTotals({ discount: 100, gst_rate: 18 }, [{ width: 10, height: 4, unit: 'ft', qty: 1, rate_type: 'sqft', rate: 50 }], 500);
  assert.deepEqual(t, { subtotal: 2000, discount: 100, taxable: 1900, gst: 342, total: 2242, paid: 500, balance: 1742, sqft: 40 });
  assert.equal(X.parseDate('05/12/2026'), '2026-12-05');
  assert.equal(X.parseDate(46000), '2025-12-09');
  assert.equal(X.parseNumber('₹ 12,500/-'), 12500);
  assert.equal(X.parseStatus('Work in progress', 'x'), 'production');
  assert.equal(X.parseStatus('Delivered', 'x'), 'completed');
});

test('sign in is required and works', async () => {
  token = 'nope';
  assert.equal((await call('GET', '/meta')).status, 401);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'wrong' }) });
  assert.equal(r.status, 401);
  const ok = await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin-pass' }) })).json();
  token = ok.token;
  assert.equal((await call('GET', '/meta')).body.user.username, 'admin');
});

test('job lifecycle: create, status, payments, tasks, expenses, dashboard', async () => {
  const j = (await call('POST', '/jobs', { title: 'Shop board', new_client: { name: 'Test Client', phone: '9000000001' }, gst_rate: 18,
    items: [{ description: 'ACP', width: 10, height: 4, unit: 'ft', qty: 1, rate_type: 'sqft', rate: 100 }] })).body;
  assert.match(j.job_no, /^SG-\d{4}-0001$/);
  assert.equal(j.total, 4720);
  assert.equal(j.client.name, 'Test Client');
  let r = await call('PUT', `/jobs/${j.id}`, { status: 'approved', due_date: '2020-01-01' });
  assert.equal(r.body.status, 'approved');
  assert.equal(r.body.overdue, true);
  r = await call('POST', `/jobs/${j.id}/payments`, { amount: 2000, mode: 'upi' });
  assert.equal(r.body.balance, 2720);
  r = await call('POST', `/jobs/${j.id}/tasks`, { kind: 'installation', date: '2020-01-01' });
  assert.equal(r.body.tasks.length, 1);
  r = await call('PUT', `/tasks/${r.body.tasks[0].id}`, { done: true });
  assert.equal(r.body.tasks[0].done, 1);
  assert.equal((await call('POST', '/expenses', { job_id: j.id, amount: 1500, category: 'material' })).status, 200);
  r = await call('GET', `/jobs/${j.id}`);
  assert.equal(r.body.profit, 2500);
  r = await call('PUT', `/jobs/${j.id}`, { status: 'completed' });
  assert.ok(r.body.completed_date);
  const d = (await call('GET', '/dashboard')).body;
  assert.equal(d.receivable, 2720);
  assert.equal(d.counts.completed, 1);
  const rep = (await call('GET', '/reports?from=2000-01-01&to=2100-01-01')).body;
  assert.equal(rep.summary.jobs_completed, 1);
  assert.equal(rep.outstanding[0].balance, 2720);
  const dup = (await call('POST', `/jobs/${j.id}/duplicate`)).body;
  assert.match(dup.job_no, /0002$/);
  assert.equal(dup.items.length, 1);
  assert.equal((await call('GET', '/jobs?q=Test%20Client')).body.length, 2);
  assert.equal((await call('POST', '/jobs', { title: '' })).status, 400);
});

test('staff cannot see reports or delete jobs', async () => {
  await call('POST', '/users', { name: 'Fitter', username: 'fitter', password: 'fitter-pass', role: 'staff' });
  const admin = token;
  token = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'fitter', password: 'fitter-pass' }) })).json()).token;
  assert.equal((await call('GET', '/reports')).status, 403);
  assert.equal((await call('DELETE', '/jobs/1')).status, 403);
  assert.equal((await call('GET', '/jobs')).status, 200);
  token = admin;
});

test('excel import with column mapping, multi-line jobs and re-import safety', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Register');
  ws.addRow(['SIGNAGE WORK REGISTER 2026']);
  ws.addRow(['Sl No', 'Date', 'Party Name', 'Mobile', 'Work Details', 'Size', 'Qty', 'Rate', 'Amount', 'Advance', 'Status', 'Location']);
  ws.addRow(['W-1', new Date('2026-11-02'), 'Alpha Stores', 9876500001, 'Front flex', '20x5', 1, 25, 2500, 1000, 'Completed', 'Market road']);
  ws.addRow(['W-1', '', 'Alpha Stores', 9876500001, 'Side flex', '5x3', 2, 25, 750, '', '', '']);
  ws.addRow(['W-2', '03/11/2026', 'Beta Clinic', '9876500002', 'LED board', '', '', '', '₹ 18,000', '5,000', 'work in progress', 'Hospital jn']);
  ws.addRow([]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const prev = (await call('POST', '/import/preview?name=reg.xlsx', undefined, buf)).body;
  const s = prev.sheets[0];
  assert.equal(s.rows.length, 3);
  assert.equal(s.headers[2], 'Party Name');
  assert.equal(s.mapping.client_name, 2);
  assert.equal(s.mapping.client_phone, 3);
  assert.equal(s.mapping.title, 4);
  assert.equal(s.mapping.size, 5);
  assert.equal(s.mapping.paid, 9);
  assert.equal(s.mapping.amount, 8);
  assert.equal(s.mapping.job_no, 0);
  const r = (await call('POST', '/import/commit', { rows: s.rows, mapping: s.mapping, defaults: { status: 'completed', gst_rate: 0 } })).body;
  assert.equal(r.jobs, 2); assert.equal(r.items, 3); assert.equal(r.clients, 2); assert.equal(r.payments, 2);
  const jobs = (await call('GET', '/jobs?q=W-')).body;
  const w1 = jobs.find(j => j.job_no === 'W-1'), w2 = jobs.find(j => j.job_no === 'W-2');
  assert.equal(w1.total, 3250); assert.equal(w1.paid, 1000); assert.equal(w1.sqft, 130); assert.equal(w1.enquiry_date, '2026-11-02');
  assert.equal(w2.total, 18000); assert.equal(w2.status, 'production'); assert.equal(w2.balance, 13000); assert.equal(w2.enquiry_date, '2026-11-03');
  const again = (await call('POST', '/import/commit', { rows: s.rows, mapping: s.mapping, defaults: {} })).body;
  assert.equal(again.jobs, 0); assert.equal(again.duplicates, 3);

  const csv = Buffer.from('Customer,Phone,Job,Amount,Paid\nGamma,9000,Banner,1200,1200\n');
  const p2 = (await call('POST', '/import/preview?name=a.csv', undefined, csv)).body.sheets[0];
  assert.equal(p2.rows.length, 1);
  const r2 = (await call('POST', '/import/commit', { rows: p2.rows, mapping: p2.mapping, defaults: { gst_rate: 0 } })).body;
  assert.equal(r2.jobs, 1); assert.equal(r2.payments, 1);
});

test('excel export has all sheets', async () => {
  const r = await call('GET', '/export.xlsx');
  assert.equal(r.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.body);
  assert.deepEqual(wb.worksheets.map(w => w.name), ['Jobs', 'Job items', 'Clients', 'Payments', 'Expenses', 'Schedule']);
  assert.ok(wb.getWorksheet('Jobs').rowCount >= 5);
  assert.equal((await call('GET', '/template.xlsx')).status, 200);
});
