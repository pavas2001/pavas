'use strict';
// Excel export, import template, and importing a sheet with any column layout.
const ExcelJS = require('exceljs');
const C = require('./calc');

// Fields a column in the user's sheet can be mapped to, with header words we recognise.
const IMPORT_FIELDS = [
  { key: 'job_no', label: 'Job / order no.', match: /^(job|order|work|wo|sl|s\.?\s*no|sr|serial|ref|bill|invoice)\s*(no|number|#|id)?\.?$|^(job|order)\s*(no|number|id)|^no\.?$/i },
  { key: 'date', label: 'Date (enquiry / order)', match: /^(order\s*|enquiry\s*|job\s*|booking\s*|received\s*)?date$|^dt$|date of order/i },
  { key: 'client_name', label: 'Client name', match: /client|customer|party|name of (client|customer|party)|^name$|shop|firm/i },
  { key: 'client_phone', label: 'Client phone', match: /phone|mobile|contact\s*(no|number)?|whatsapp|ph\.?\s*no|^mob/i },
  { key: 'client_company', label: 'Client company / shop', match: /company|business|brand/i },
  { key: 'client_address', label: 'Client address', match: /^address|client address|customer address/i },
  { key: 'title', label: 'Work / job description', match: /work|job|description|particular|details|item|subject|title|requirement/i },
  { key: 'sign_type', label: 'Sign type / category', match: /type|category|product|board/i },
  { key: 'material', label: 'Material', match: /material|media|substrate|finish/i },
  { key: 'size', label: 'Size (e.g. 10x4)', match: /^size|dimension|measurement|w\s*x\s*h/i },
  { key: 'width', label: 'Width', match: /^width|^w$|^length|^l$/i },
  { key: 'height', label: 'Height', match: /^height|^h$|^breadth|^b$/i },
  { key: 'unit', label: 'Unit (ft / in / cm / mm / m)', match: /^unit|^uom/i },
  { key: 'qty', label: 'Quantity', match: /^qty|quantity|nos|pcs|no\.? of/i },
  { key: 'rate', label: 'Rate', match: /rate|price|per\s*sq|unit price/i },
  { key: 'sqft', label: 'Area (sq.ft)', match: /sq\.?\s*f|sqft|area|square/i },
  { key: 'amount', label: 'Amount / total', match: /amount|total|value|bill amt|net/i },
  { key: 'paid', label: 'Paid / advance received', match: /advance|paid|received|payment|adv/i },
  { key: 'balance', label: 'Balance due', match: /balance|due amount|pending amount|outstanding/i },
  { key: 'status', label: 'Status', match: /status|stage|progress/i },
  { key: 'due_date', label: 'Delivery / due date', match: /due|delivery|deadline|target|install(ation)?\s*date|completion/i },
  { key: 'completed_date', label: 'Completed date', match: /completed|finished|done date|delivered on/i },
  { key: 'site_location', label: 'Site / location', match: /site|location|place|area name|city|venue|where/i },
  { key: 'assigned', label: 'Assigned staff', match: /assigned|staff|technician|fitter|team|handled|employee|by$/i },
  { key: 'notes', label: 'Notes / remarks', match: /note|remark|comment|instruction/i },
];

function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result);
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('text' in v) return cellText(v.text);
    if ('error' in v) return '';
    return '';
  }
  return typeof v === 'string' ? v.trim() : v;
}

function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows;
}

function guessMapping(headers) {
  const mapping = {}, used = new Set();
  // exact-ish matches first, in field order, so "Advance" goes to paid and not amount etc.
  for (const f of IMPORT_FIELDS) {
    const idx = headers.findIndex((h, i) => !used.has(i) && h && f.match.test(String(h).trim()));
    if (idx >= 0) { mapping[f.key] = idx; used.add(idx); }
  }
  return mapping;
}

function sheetFromRows(name, raw) {
  // header row = first of the first 15 rows with 2+ text cells
  let hi = raw.findIndex((r, i) => i < 15 && r.filter(c => typeof c === 'string' && c.trim() && isNaN(Number(c))).length >= 2);
  if (hi < 0) hi = 0;
  const width = Math.max(0, ...raw.map(r => r.length));
  const headers = Array.from({ length: width }, (_, i) => String((raw[hi] || [])[i] ?? '').trim() || `Column ${i + 1}`);
  const rows = raw.slice(hi + 1).filter(r => r.some(c => c !== '' && c != null)).map(r => headers.map((_, i) => (r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : r[i] ?? '')));
  return { name, headers, rows, mapping: guessMapping(headers) };
}

async function readUpload(buf, filename = '') {
  const sheets = [];
  if (buf[0] === 0x50 && buf[1] === 0x4b) { // "PK" — an .xlsx zip
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    wb.eachSheet(ws => {
      if (ws.state && ws.state !== 'visible') return;
      const raw = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        const vals = []; row.eachCell({ includeEmpty: true }, (cell, c) => { vals[c - 1] = cellText(cell.value); });
        raw[n - 1] = Array.from(vals, v => v ?? '');
      });
      const s = sheetFromRows(ws.name, Array.from(raw, r => r || []).slice(0, 20000));
      if (s.rows.length) sheets.push(s);
    });
  } else if (buf[0] === 0xd0 && buf[1] === 0xcf) {
    const e = new Error('This is an old .xls file. Open it in Excel and use File › Save As › Excel Workbook (.xlsx), or CSV, then import that.'); e.status = 400; throw e;
  } else {
    const text = buf.toString('utf8').replace(/^﻿/, '');
    const s = sheetFromRows(filename.replace(/\.[^.]+$/, '') || 'CSV', parseCsv(text).slice(0, 20000));
    if (s.rows.length) sheets.push(s);
  }
  if (!sheets.length) { const e = new Error('No rows found in that file'); e.status = 400; throw e; }
  return { sheets, fields: IMPORT_FIELDS.map(({ key, label }) => ({ key, label })) };
}

function parseNumber(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[₹$,\s]|rs\.?|inr|\/-/gi, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}
function parseDate(v) {
  if (!v && v !== 0) return null;
  if (v instanceof Date) return isNaN(v) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400e3)).toISOString().slice(0, 10); // Excel serial
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/); // day first (India)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; if (Number(m[2]) <= 12) return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const d = new Date(s);
  return isNaN(d) ? null : d.toISOString().slice(0, 10);
}
function parseStatus(v, dflt) {
  const s = String(v || '').toLowerCase();
  if (!s) return dflt;
  if (/cancel|reject|lost|drop/.test(s)) return 'cancelled';
  if (/hold|wait|paus/.test(s)) return 'on_hold';
  if (/complet|done|finish|deliver|closed|installed|fixed/.test(s)) return 'completed';
  if (/install|fix|fitting|mount/.test(s)) return 'installation';
  if (/print|product|fabricat|progress|work|making|wip|pending/.test(s)) return 'production';
  if (/design|artwork|proof/.test(s)) return 'design';
  if (/approv|confirm|order/.test(s)) return 'approved';
  if (/quot|estimate/.test(s)) return 'quoted';
  if (/site|visit|measure/.test(s)) return 'site_visit';
  if (/enquir|inquir|lead|new/.test(s)) return 'enquiry';
  return C.STATUSES.includes(s) ? s : dflt;
}

function importRows({ rows, mapping, defaults, user, createJob, get, run, log, today }) {
  if (!Array.isArray(rows) || !rows.length) { const e = new Error('Nothing to import'); e.status = 400; throw e; }
  const val = (r, k) => (mapping[k] === undefined || mapping[k] === null || mapping[k] === '' ? '' : r[Number(mapping[k])] ?? '');
  const txt = (r, k) => String(val(r, k) ?? '').trim();
  const users = new Map();
  const result = { jobs: 0, items: 0, clients: 0, payments: 0, skipped: 0, duplicates: 0, errors: [] };
  const created = new Map(); // job no in sheet → job id created in this import
  const defaultStatus = C.STATUSES.includes(defaults.status) ? defaults.status : 'completed';
  const gst = defaults.gst_rate === '' || defaults.gst_rate === undefined ? 0 : Number(defaults.gst_rate) || 0;

  rows.forEach((r, i) => {
    try {
      const clientName = txt(r, 'client_name'), title = txt(r, 'title') || txt(r, 'sign_type');
      const amount = parseNumber(val(r, 'amount')), rate = parseNumber(val(r, 'rate'));
      if (!clientName && !title && !amount) { result.skipped++; return; }
      const sheetNo = txt(r, 'job_no');

      // item
      let w = parseNumber(val(r, 'width')), h = parseNumber(val(r, 'height')), unit = (txt(r, 'unit').toLowerCase().match(/ft|in|cm|mm|m/) || [defaults.unit || 'ft'])[0];
      if ((!w || !h) && txt(r, 'size')) { const s = C.parseSize(txt(r, 'size')); if (s) { w = s.width; h = s.height; unit = txt(r, 'unit') ? unit : s.unit; } }
      const qty = parseNumber(val(r, 'qty')) || 1, sqft = parseNumber(val(r, 'sqft'));
      if ((!w || !h) && sqft) { w = sqft / qty; h = 1; unit = 'ft'; }
      let item;
      if (rate && w && h) item = { width: w, height: h, unit, qty, rate_type: 'sqft', rate };
      else if (rate) item = { width: w, height: h, unit, qty, rate_type: 'piece', rate };
      else item = { width: w, height: h, unit, qty, rate_type: 'lumpsum', rate: amount };
      item.description = txt(r, 'title') || txt(r, 'sign_type') || 'Signage work';
      item.sign_type = txt(r, 'sign_type'); item.material = txt(r, 'material');
      // when the sheet's amount disagrees with rate × size (e.g. a minimum charge), trust the amount
      if (amount && item.rate_type !== 'lumpsum' && Math.abs(C.itemAmount(item) - amount) > 1) { item.rate_type = 'lumpsum'; item.rate = amount; }

      if (sheetNo && created.has(sheetNo)) { // another line of a job already imported
        const id = created.get(sheetNo);
        const n = get('SELECT COUNT(*) AS n FROM job_items WHERE job_id = ?', id).n;
        run(`INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, item.description, item.sign_type, item.material, item.width || 0, item.height || 0, item.unit, item.qty, item.rate_type, item.rate, n);
        result.items++;
        addPayment(id, r);
        return;
      }
      if (sheetNo && get('SELECT id FROM jobs WHERE job_no = ?', sheetNo)) { result.duplicates++; return; }

      // client
      let clientId = null;
      if (clientName) {
        const phone = txt(r, 'client_phone').replace(/\.0$/, '');
        const c = phone ? get('SELECT id FROM clients WHERE phone = ? OR (name = ? COLLATE NOCASE AND phone = ?)', phone, clientName, '') || get('SELECT id FROM clients WHERE name = ? COLLATE NOCASE AND phone = ?', clientName, phone)
          : get('SELECT id FROM clients WHERE name = ? COLLATE NOCASE', clientName);
        if (c) clientId = c.id;
        else { clientId = Number(run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', clientName, phone, txt(r, 'client_company'), txt(r, 'client_address')).lastInsertRowid); result.clients++; }
      }
      let assigned = null;
      const an = txt(r, 'assigned');
      if (an) { if (!users.has(an.toLowerCase())) users.set(an.toLowerCase(), get('SELECT id FROM users WHERE name = ? COLLATE NOCASE OR username = ? COLLATE NOCASE', an, an)?.id || null); assigned = users.get(an.toLowerCase()); }
      const status = parseStatus(txt(r, 'status'), defaultStatus);
      const date = parseDate(val(r, 'date')) || today();
      const notes = [txt(r, 'notes'), an && !assigned ? `Assigned: ${an}` : ''].filter(Boolean).join('\n');
      const id = createJob({
        job_no: sheetNo, client_id: clientId, title: title || 'Signage work', job_type: txt(r, 'sign_type'), site_location: txt(r, 'site_location'),
        status, enquiry_date: date, due_date: parseDate(val(r, 'due_date')), completed_date: parseDate(val(r, 'completed_date')) || (status === 'completed' ? (parseDate(val(r, 'due_date')) || date) : null),
        assigned_to: assigned, gst_rate: gst, notes, source: 'Excel import', items: [item],
      }, user);
      if (sheetNo) created.set(sheetNo, id);
      result.jobs++; result.items++;
      addPayment(id, r, amount);
    } catch (e) {
      result.errors.push(`Row ${i + 1}: ${e.message}`);
    }
  });

  function addPayment(jobId, r, amount) {
    let paid = parseNumber(val(r, 'paid'));
    if (!paid && mapping.balance !== undefined && mapping.balance !== '' && amount) paid = Math.max(0, amount - parseNumber(val(r, 'balance')));
    if (paid > 0) {
      run('INSERT INTO payments (job_id, date, amount, mode, notes) VALUES (?, ?, ?, ?, ?)', jobId, parseDate(val(r, 'date')) || today(), C.r2(paid), 'other', 'Imported from Excel');
      result.payments++;
    }
  }
  log(null, user, `Excel import: ${result.jobs} jobs, ${result.clients} new clients`);
  return result;
}

// ---------- export ----------
function styleSheet(ws) {
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}
const label = s => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

async function exportWorkbook({ jobs, all, settings }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = settings.company_name;
  const money = { numFmt: '#,##0.00' };

  const js = wb.addWorksheet('Jobs');
  js.columns = [
    { header: 'Job No', key: 'job_no', width: 15 }, { header: 'Date', key: 'enquiry_date', width: 12 }, { header: 'Client', key: 'client_name', width: 24 },
    { header: 'Phone', key: 'client_phone', width: 14 }, { header: 'Work', key: 'title', width: 32 }, { header: 'Type', key: 'job_type', width: 16 },
    { header: 'Site / Location', key: 'site_location', width: 22 }, { header: 'Status', key: 'status', width: 13 }, { header: 'Priority', key: 'priority', width: 10 },
    { header: 'Assigned', key: 'assigned_name', width: 14 }, { header: 'Due Date', key: 'due_date', width: 12 }, { header: 'Completed', key: 'completed_date', width: 12 },
    { header: 'Sq.ft', key: 'sqft', width: 9 }, { header: 'Subtotal', key: 'subtotal', width: 12, style: money }, { header: 'Discount', key: 'discount', width: 10, style: money },
    { header: 'GST %', key: 'gst_rate', width: 7 }, { header: 'GST', key: 'gst', width: 10, style: money }, { header: 'Total', key: 'total', width: 12, style: money },
    { header: 'Paid', key: 'paid', width: 12, style: money }, { header: 'Balance', key: 'balance', width: 12, style: money }, { header: 'Notes', key: 'notes', width: 30 },
  ];
  for (const j of jobs) js.addRow({ ...j, status: label(j.status), priority: label(j.priority) });
  styleSheet(js);

  const is = wb.addWorksheet('Job items');
  is.columns = [
    { header: 'Job No', key: 'job_no', width: 15 }, { header: 'Description', key: 'description', width: 32 }, { header: 'Sign type', key: 'sign_type', width: 16 },
    { header: 'Material', key: 'material', width: 18 }, { header: 'Width', key: 'width', width: 8 }, { header: 'Height', key: 'height', width: 8 },
    { header: 'Unit', key: 'unit', width: 6 }, { header: 'Qty', key: 'qty', width: 6 }, { header: 'Sq.ft (total)', key: 'total_sqft', width: 11 },
    { header: 'Rate per', key: 'rate_type', width: 9 }, { header: 'Rate', key: 'rate', width: 10, style: money }, { header: 'Amount', key: 'amount', width: 12, style: money },
  ];
  for (const it of all('SELECT i.*, j.job_no FROM job_items i JOIN jobs j ON j.id = i.job_id ORDER BY j.id, i.sort, i.id')) is.addRow(C.decorateItem(it));
  styleSheet(is);

  const cs = wb.addWorksheet('Clients');
  cs.columns = ['name', 'company', 'phone', 'email', 'address', 'gstin', 'notes'].map(k => ({ header: label(k), key: k, width: k === 'address' || k === 'notes' ? 30 : 18 }));
  for (const c of all('SELECT * FROM clients ORDER BY name')) cs.addRow(c);
  styleSheet(cs);

  const ps = wb.addWorksheet('Payments');
  ps.columns = [{ header: 'Date', key: 'date', width: 12 }, { header: 'Job No', key: 'job_no', width: 15 }, { header: 'Client', key: 'client_name', width: 22 },
    { header: 'Amount', key: 'amount', width: 12, style: money }, { header: 'Mode', key: 'mode', width: 9 }, { header: 'Reference', key: 'reference', width: 16 }, { header: 'Notes', key: 'notes', width: 24 }];
  for (const p of all('SELECT p.*, j.job_no, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id ORDER BY p.date, p.id')) ps.addRow({ ...p, mode: label(p.mode) });
  styleSheet(ps);

  const es = wb.addWorksheet('Expenses');
  es.columns = [{ header: 'Date', key: 'date', width: 12 }, { header: 'Category', key: 'category', width: 13 }, { header: 'Description', key: 'description', width: 30 },
    { header: 'Vendor', key: 'vendor', width: 18 }, { header: 'Job No', key: 'job_no', width: 15 }, { header: 'Amount', key: 'amount', width: 12, style: money }];
  for (const e of all('SELECT e.*, j.job_no FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id ORDER BY e.date, e.id')) es.addRow({ ...e, category: label(e.category) });
  styleSheet(es);

  const ts = wb.addWorksheet('Schedule');
  ts.columns = [{ header: 'Date', key: 'date', width: 12 }, { header: 'Time', key: 'time', width: 7 }, { header: 'Task', key: 'kind', width: 13 }, { header: 'Job No', key: 'job_no', width: 15 },
    { header: 'Site', key: 'site_location', width: 22 }, { header: 'Assigned', key: 'assigned_name', width: 14 }, { header: 'Done', key: 'done', width: 6 }, { header: 'Notes', key: 'notes', width: 30 }];
  for (const t of all('SELECT t.*, j.job_no, j.site_location, u.name AS assigned_name FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to ORDER BY t.date, t.time')) ts.addRow({ ...t, kind: label(t.kind), done: t.done ? 'Yes' : 'No' });
  styleSheet(ts);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function templateWorkbook() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Jobs');
  ws.columns = ['Job No', 'Date', 'Client', 'Phone', 'Work', 'Type', 'Material', 'Size', 'Qty', 'Rate', 'Amount', 'Advance', 'Status', 'Due Date', 'Site', 'Remarks']
    .map(h => ({ header: h, key: h, width: Math.max(10, h.length + 4) }));
  ws.addRow({ 'Job No': 'SG-001', Date: '05/12/2026', Client: 'Sample Traders', Phone: '9876543210', Work: 'Shop front board', Type: 'ACP board', Material: 'ACP + 3D acrylic letters', Size: '12x3', Qty: 1, Rate: 450, Amount: 16200, Advance: 8000, Status: 'Production', 'Due Date': '15/12/2026', Site: 'MG Road', Remarks: 'Night lit' });
  ws.addRow({ 'Job No': 'SG-001', Work: 'Side flex', Type: 'Flex board', Material: 'Star flex', Size: '6x4', Qty: 2, Rate: 28, Amount: 1344 });
  styleSheet(ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { IMPORT_FIELDS, readUpload, importRows, exportWorkbook, templateWorkbook, parseDate, parseNumber, parseStatus, guessMapping, parseCsv };
