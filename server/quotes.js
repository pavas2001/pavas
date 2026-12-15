'use strict';
// Quotation engine: numbering, totals, validity/expiry, the printable quote page and turning an
// accepted quote into an order that can be billed and paid on the POS.
const { all, get, run, tx, insert, update } = require('./db');
const { getSetting, setSetting, httpError, token, nowIso, localParts, emit, notify, money, audit } = require('./util');

const STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired', 'converted'];
const EDITABLE = ['draft', 'sent', 'expired'];

// ---------- Numbers & dates ----------
function nextNumber() {
  const cfg = getSetting('quotations');
  const year = localParts().date.slice(0, 4);
  const cur = getSetting('quotation_seq') || {};
  let n = cur.year === year ? cur.n + 1 : 1;
  const prefix = String(cfg.prefix || 'QT').replace(/[^A-Za-z0-9-]/g, '').slice(0, 10) || 'QT';
  let number;
  // Skip any number already taken (e.g. the prefix was changed back and forth)
  do { number = `${prefix}-${year}-${String(n).padStart(4, '0')}`; } while (get('SELECT id FROM quotations WHERE number = ?', number) && ++n);
  setSetting('quotation_seq', { year, n });
  return number;
}
function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const today = () => localParts().date;

// ---------- Totals ----------
function taxSnapshot() {
  const t = getSetting('tax');
  return { enabled: !!t.enabled, mode: t.mode === 'inclusive' ? 'inclusive' : 'exclusive', rate: Number(t.rate) || 0, label: t.label || 'Tax', split: !!t.split, rounding: !!getSetting('rounding') };
}
/**
 * Pure: lines [{ qty, unit_price (paise) }] + discount + tax snapshot → totals in paise.
 * Line totals are rounded to the paisa; the bill can be rounded to the nearest whole unit.
 */
function computeTotals(lines, { discount_type = null, discount_value = 0, tax = taxSnapshot() } = {}) {
  const subtotal = lines.reduce((s, l) => s + Math.round(Number(l.qty) * Number(l.unit_price)), 0);
  let discount = 0;
  if (discount_type === 'percent') discount = Math.round(subtotal * Math.min(100, Math.max(0, discount_value || 0)) / 100);
  else if (discount_type === 'flat') discount = Math.min(Math.max(0, discount_value || 0), subtotal);
  const taxable = subtotal - discount;
  let t = 0, total = taxable;
  if (tax.enabled && tax.rate > 0) {
    if (tax.mode === 'inclusive') t = Math.round(total - total / (1 + tax.rate / 100));
    else { t = Math.round(total * tax.rate / 100); total += t; }
  }
  let round_off = 0;
  if (tax.rounding) { round_off = Math.round(total / 100) * 100 - total; total += round_off; }
  return { subtotal, discount, tax: t, round_off, total };
}
function taxBreakdown(q) {
  const t = q.tax_cfg;
  if (!q.tax) return [];
  return t.split
    ? [{ label: `C${t.label} ${t.rate / 2}%`, amount: Math.floor(q.tax / 2) }, { label: `S${t.label} ${t.rate / 2}%`, amount: q.tax - Math.floor(q.tax / 2) }]
    : [{ label: `${t.label} ${t.rate}%`, amount: q.tax }];
}

// ---------- Validation ----------
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
function cleanLines(lines) {
  if (!Array.isArray(lines) || !lines.length) throw httpError(400, 'Add at least one line to the quotation');
  if (lines.length > 200) throw httpError(400, 'A quotation can have at most 200 lines');
  return lines.map((l, i) => {
    const item = l.item_id ? get('SELECT id, name, price FROM items WHERE id = ?', Number(l.item_id)) : null;
    if (l.item_id && !item) throw httpError(400, `Line ${i + 1}: menu item not found`);
    const description = str(l.description, 200) || item?.name;
    if (!description) throw httpError(400, `Line ${i + 1}: add a description`);
    const qty = Number(l.qty);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) throw httpError(400, `Line ${i + 1}: quantity must be more than 0`);
    let unit_price = l.unit_price === '' || l.unit_price == null ? item?.price : Math.round(Number(l.unit_price));
    if (!Number.isFinite(unit_price) || unit_price < 0) throw httpError(400, `Line ${i + 1}: enter a price`);
    return { item_id: item?.id ?? null, description, details: str(l.details, 500), qty: Math.round(qty * 1000) / 1000, unit: str(l.unit, 20), unit_price, sort: i };
  });
}
function cleanHeader(b, partial) {
  const out = {};
  const set = (k, v) => { if (!partial || b[k] !== undefined) out[k] = v; };
  set('title', str(b.title, 200));
  set('customer_name', str(b.customer_name, 120));
  set('company', str(b.company, 120));
  set('customer_phone', str(b.customer_phone, 30));
  set('customer_email', str(b.customer_email, 120));
  set('customer_address', str(b.customer_address, 300));
  set('customer_gstin', str(b.customer_gstin, 20).toUpperCase());
  set('notes', str(b.notes, 2000));
  set('terms', str(b.terms, 4000));
  set('internal_notes', str(b.internal_notes, 2000));
  if (!partial || b.event_date !== undefined) {
    if (b.event_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.event_date)) throw httpError(400, 'Invalid event date');
    out.event_date = b.event_date || null;
  }
  if (!partial || b.event_time !== undefined) {
    if (b.event_time && !/^\d{2}:\d{2}$/.test(b.event_time)) throw httpError(400, 'Invalid event time');
    out.event_time = b.event_time || null;
  }
  if (!partial || b.guests !== undefined) { const g = b.guests === '' || b.guests == null ? null : Math.round(Number(b.guests)); if (g != null && (!Number.isFinite(g) || g < 0)) throw httpError(400, 'Invalid number of guests'); out.guests = g; }
  if (!partial || b.valid_until !== undefined) {
    if (b.valid_until && !/^\d{4}-\d{2}-\d{2}$/.test(b.valid_until)) throw httpError(400, 'Invalid "valid until" date');
    out.valid_until = b.valid_until || addDays(today(), Number(getSetting('quotations').validity_days) || 15);
  }
  if (!partial || b.discount_type !== undefined || b.discount_value !== undefined) {
    const type = ['percent', 'flat'].includes(b.discount_type) ? b.discount_type : null;
    const value = type ? Math.round(Number(b.discount_value) || 0) : 0;
    if (value < 0 || (type === 'percent' && value > 100)) throw httpError(400, 'Discount must be between 0 and 100%');
    out.discount_type = type; out.discount_value = value;
  }
  if (out.customer_name === '' && !partial) throw httpError(400, 'Customer name is required');
  if (partial && b.customer_name !== undefined && !out.customer_name) throw httpError(400, 'Customer name is required');
  if (out.customer_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.customer_email)) throw httpError(400, 'Invalid email address');
  return out;
}

// ---------- Read ----------
function shape(q) {
  if (!q) return null;
  q.tax_cfg = JSON.parse(q.tax_cfg || '{}');
  q.lines = all('SELECT * FROM quotation_lines WHERE quotation_id = ? ORDER BY sort, id', q.id).map(l => ({ ...l, line_total: Math.round(l.qty * l.unit_price) }));
  q.tax_breakdown = taxBreakdown(q);
  q.editable = EDITABLE.includes(q.status);
  q.order_number = q.order_id ? get('SELECT number FROM orders WHERE id = ?', q.order_id)?.number ?? null : null;
  return q;
}
function getQuote(id) { expireDue(); return shape(get('SELECT * FROM quotations WHERE id = ?', id)); }
function getByKey(key) { expireDue(); return shape(get('SELECT q.* FROM quotations q WHERE q.public_key = ?', String(key))); }
function markViewed(id) { run('UPDATE quotations SET viewed_at = ? WHERE id = ? AND viewed_at IS NULL', nowIso(), id); }
// Sent quotes past their "valid until" date become expired (checked whenever quotes are read).
function expireDue() { run(`UPDATE quotations SET status = 'expired', updated_at = ? WHERE status = 'sent' AND valid_until < ?`, nowIso(), today()); }

// ---------- Write ----------
function save({ id = null, body, user, branchId }) {
  return tx(() => {
    const before = id ? get('SELECT * FROM quotations WHERE id = ?', id) : null;
    if (id && !before) throw httpError(404, 'Quotation not found');
    if (before && !EDITABLE.includes(before.status)) throw httpError(409, `This quotation is ${before.status} and can no longer be edited. Duplicate it to make a new version.`);
    const head = cleanHeader(body || {}, !!before);
    const lines = body?.lines !== undefined || !before ? cleanLines(body?.lines) : all('SELECT * FROM quotation_lines WHERE quotation_id = ? ORDER BY sort, id', id);
    const tax = taxSnapshot();
    const disc = { discount_type: head.discount_type !== undefined ? head.discount_type : before?.discount_type, discount_value: head.discount_value !== undefined ? head.discount_value : before?.discount_value };
    const totals = computeTotals(lines, { ...disc, tax });
    if (head.customer_phone) {
      const O = require('./orders');
      head.customer_id = O.upsertCustomer({ name: head.customer_name ?? before?.customer_name, phone: head.customer_phone, email: head.customer_email || '' });
    }
    const row = { ...head, ...totals, tax_cfg: JSON.stringify(tax), updated_at: nowIso() };
    // Editing an expired quote with a new validity date brings it back to "sent"
    if (before?.status === 'expired' && (row.valid_until || before.valid_until) >= today()) row.status = before.sent_at ? 'sent' : 'draft';
    let qid = id;
    if (before) update('quotations', id, row);
    else {
      if (row.terms === '' && body?.terms === undefined) row.terms = getSetting('quotations').terms || '';
      qid = insert('quotations', { ...row, branch_id: branchId, number: nextNumber(), public_key: token(16), status: 'draft', created_by: user?.id ?? null });
    }
    if (body?.lines !== undefined || !before) {
      run('DELETE FROM quotation_lines WHERE quotation_id = ?', qid);
      for (const l of lines) insert('quotation_lines', { ...l, quotation_id: qid });
    }
    const q = getQuote(qid);
    audit(user, before ? 'quotation.update' : 'quotation.create', 'quotation', qid, { number: q.number, total: q.total });
    emit('quotations.changed', { id: qid, branch_id: q.branch_id });
    return q;
  });
}

const TRANSITIONS = {
  draft: ['sent'], sent: ['accepted', 'declined', 'draft'], expired: ['accepted', 'declined', 'draft'],
  accepted: ['sent', 'declined'], declined: ['sent', 'draft'], converted: [],
};
function setStatus(id, status, { user = null, note = '' } = {}) {
  return tx(() => {
    const q = getQuote(id);
    if (!q) throw httpError(404, 'Quotation not found');
    if (!STATUSES.includes(status) || status === 'converted' || status === 'expired') throw httpError(400, 'Invalid status');
    if (q.status === status) return q;
    if (!TRANSITIONS[q.status].includes(status)) throw httpError(409, `A ${q.status} quotation can't be marked ${status}`);
    if (status === 'sent' && q.valid_until < today()) throw httpError(409, 'This quotation has passed its "valid until" date. Edit the date before sending it again.');
    const patch = { status, updated_at: nowIso() };
    if (status === 'sent' && !q.sent_at) patch.sent_at = nowIso();
    if (status === 'accepted' || status === 'declined') { patch.responded_at = nowIso(); if (note) patch.response_note = str(note, 1000); }
    update('quotations', id, patch);
    audit(user, `quotation.${status}`, 'quotation', id, { number: q.number });
    emit('quotations.changed', { id, branch_id: q.branch_id });
    return getQuote(id);
  });
}

// Customer response from the public link
function respond(key, action, { name = '', note = '' } = {}) {
  const q = getByKey(key);
  if (!q) throw httpError(404, 'Quotation not found');
  if (!['accept', 'decline'].includes(action)) throw httpError(400, 'Choose accept or decline');
  if (q.status === 'expired') throw httpError(409, 'This quotation has expired. Please contact us for an updated quote.');
  if (q.status !== 'sent') throw httpError(409, q.status === 'accepted' || q.status === 'converted' ? 'This quotation has already been accepted. Thank you!' : 'This quotation is not open for a response.');
  const status = action === 'accept' ? 'accepted' : 'declined';
  const by = str(name, 120);
  update('quotations', q.id, { status, responded_at: nowIso(), updated_at: nowIso(), response_note: [by && `${by}:`, str(note, 1000)].filter(Boolean).join(' ') });
  audit(null, `quotation.customer_${status}`, 'quotation', q.id, { number: q.number, by });
  notify({ branch_id: q.branch_id, audience: 'manager', type: `quotation_${status}`, message: `${q.customer_name} ${status} quotation ${q.number} (${money(q.total)})`, ref: `quotation:${q.id}` });
  emit('quotations.changed', { id: q.id, branch_id: q.branch_id });
  return getQuote(q.id);
}

function duplicate(id, { user, branchId }) {
  const q = getQuote(id);
  if (!q) throw httpError(404, 'Quotation not found');
  const { lines } = q;
  return save({
    body: {
      ...Object.fromEntries(['title', 'customer_name', 'company', 'customer_phone', 'customer_email', 'customer_address', 'customer_gstin', 'event_date', 'event_time', 'guests', 'discount_type', 'discount_value', 'notes', 'terms', 'internal_notes'].map(k => [k, q[k]])),
      valid_until: null, lines: lines.map(l => ({ item_id: l.item_id, description: l.description, details: l.details, qty: l.qty, unit: l.unit, unit_price: l.unit_price })),
    },
    user, branchId: q.branch_id || branchId,
  });
}

/**
 * Turn an accepted (or sent) quote into an open takeaway order at the quoted prices, so it can
 * be billed and paid on the POS. Menu-linked lines deduct stock through their recipes. Lines are
 * only sent to the kitchen display when asked (event food is usually prepared on the day).
 */
function convert(id, { user, sendToKitchen = false }) {
  const O = require('./orders');
  return tx(() => {
    const q = getQuote(id);
    if (!q) throw httpError(404, 'Quotation not found');
    if (q.status === 'converted') throw httpError(409, `Already converted to order #${q.order_number}`);
    if (!['accepted', 'sent'].includes(q.status)) throw httpError(409, 'Only a sent or accepted quotation can be converted to an order');
    const order = O.createOrder({
      branch_id: q.branch_id, type: 'takeaway', source: 'pos', user,
      customer: { name: q.customer_name, phone: q.customer_phone, email: q.customer_email },
      notes: [`From quotation ${q.number}`, q.title, q.event_date && `Event ${q.event_date}${q.event_time ? ` ${q.event_time}` : ''}`, q.guests && `${q.guests} guests`].filter(Boolean).join(' · '),
    });
    for (const l of q.lines) {
      const whole = Number.isInteger(l.qty);
      const item = l.item_id ? get('SELECT station_id FROM items WHERE id = ?', l.item_id) : null;
      const line = {
        order_id: order.id, item_id: whole ? l.item_id : null, name: whole ? l.description : `${l.description} (${l.qty}${l.unit ? ` ${l.unit}` : ''})`,
        unit_price: whole ? l.unit_price : l.line_total, qty: whole ? l.qty : 1, notes: l.details || '',
        station_id: item?.station_id ?? null, kds_status: sendToKitchen ? 'new' : 'served', added_by: 'quotation',
      };
      insert('order_items', line);
      if (l.item_id && whole) O.deductStock(q.branch_id, { item_id: l.item_id, variant_id: null, qty: l.qty }, `Quotation ${q.number}`, user, -1);
    }
    if (q.discount) run(`UPDATE orders SET discount_type = 'flat', discount_value = ? WHERE id = ?`, q.discount, order.id);
    O.recalc(order.id);
    update('quotations', q.id, { status: 'converted', order_id: order.id, updated_at: nowIso() });
    audit(user, 'quotation.convert', 'quotation', q.id, { number: q.number, order: order.number });
    const o = O.getOrder(order.id);
    emit('order.created', { order_id: o.id, branch_id: o.branch_id });
    emit('quotations.changed', { id: q.id, branch_id: q.branch_id });
    if (sendToKitchen) notify({ branch_id: o.branch_id, audience: 'kitchen', type: 'new_order', message: `New order #${o.number} from quotation ${q.number}`, ref: `order:${o.id}` });
    return { quotation: getQuote(q.id), order: o };
  });
}

function removeDraft(id, user) {
  const q = get('SELECT * FROM quotations WHERE id = ?', id);
  if (!q) throw httpError(404, 'Quotation not found');
  if (q.status !== 'draft') throw httpError(409, 'Only draft quotations can be deleted. Mark it declined instead.');
  run('DELETE FROM quotations WHERE id = ?', id);
  audit(user, 'quotation.delete', 'quotation', id, { number: q.number });
  emit('quotations.changed', { id, branch_id: q.branch_id });
}

// ---------- Printable page ----------
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const nl2br = s => esc(s).replace(/\n/g, '<br>');
function fmtDay(d) { return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
function fmtQty(n) { return Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 }); }

function quoteHtml(q, { autoPrint = false, staff = false } = {}) {
  const cafe = getSetting('cafe'), cfg = getSetting('quotations'), m = money;
  const branch = get('SELECT name, address, phone FROM branches WHERE id = ?', q.branch_id) || {};
  const issued = fmtDay(q.created_at.slice(0, 10));
  const open = q.status === 'sent' && !staff;
  const STAMP = { accepted: ['Accepted', '#1f8a4c'], converted: ['Accepted', '#1f8a4c'], declined: ['Declined', '#c62a3a'], expired: ['Expired', '#8a8492'], draft: ['Draft', '#b26a00'] };
  const stamp = STAMP[q.status];
  const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="r">${v}</td></tr>`;
  const event = [q.event_date && fmtDay(q.event_date), q.event_time, q.guests && `${q.guests} guests`].filter(Boolean).join(' · ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Quotation ${esc(q.number)} — ${esc(cafe.name)}</title>
<style>
*{box-sizing:border-box}body{font:14px/1.5 "Inter",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0;background:#f4f2f7;color:#1d1b20}
.page{max-width:820px;margin:24px auto;background:#fff;padding:40px 44px;border-radius:14px;box-shadow:0 2px 20px rgba(30,10,50,.08);position:relative}
header{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;border-bottom:3px solid #6b2fa0;padding-bottom:20px}
.brand img{max-height:56px;display:block;margin-bottom:8px}.brand h1{margin:0;font-size:22px}.mut{color:#5b5663}.sm{font-size:12.5px}
.doc{text-align:right;flex-shrink:0}.doc h2{margin:0;font-size:26px;letter-spacing:.08em;color:#6b2fa0;text-transform:uppercase}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:24px 0}.meta h3{margin:0 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#8a8492}
.kv td{padding:1px 0}.kv td:first-child{color:#5b5663;padding-right:12px}
.ttl{font-size:17px;font-weight:700;margin:0 0 12px}
table.lines{width:100%;border-collapse:collapse;margin-top:4px}table.lines th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#5b5663;border-bottom:1px solid #cdc6d6;padding:8px 6px}
table.lines td{border-bottom:1px solid #ece8f0;padding:9px 6px;vertical-align:top}.r{text-align:right;white-space:nowrap}.det{font-size:12.5px;color:#5b5663}
.tot{margin-left:auto;width:min(100%,320px);border-collapse:collapse;margin-top:14px}.tot td{padding:4px 6px}.tot .grand td{font-weight:800;font-size:18px;border-top:2px solid #1d1b20;padding-top:8px}
.box{background:#f7f6f9;border-radius:10px;padding:14px 16px;margin-top:22px}.box h3{margin:0 0 6px;font-size:13px}
footer{margin-top:28px;text-align:center;color:#5b5663}
.stamp{display:inline-block;margin-top:10px;transform:rotate(-6deg);border:3px solid;border-radius:8px;padding:2px 12px;font-weight:800;font-size:18px;text-transform:uppercase;letter-spacing:.1em;opacity:.8}
table.lines th.r{text-align:right}
.respond{max-width:820px;margin:0 auto 32px;background:#fff;border-radius:14px;padding:20px 24px;box-shadow:0 2px 20px rgba(30,10,50,.08)}
.respond input,.respond textarea{width:100%;font:inherit;padding:9px 11px;border:1px solid #cdc6d6;border-radius:8px;margin:4px 0 10px}
.btns{display:flex;gap:10px;flex-wrap:wrap}button{font:600 15px inherit;font-family:inherit;padding:10px 18px;border-radius:10px;border:1px solid #cdc6d6;background:#fff;cursor:pointer}
button.pri{background:#6b2fa0;color:#fff;border-color:#6b2fa0}button.ok{background:#1f8a4c;color:#fff;border-color:#1f8a4c}
.msg{padding:10px 14px;border-radius:8px;margin-bottom:10px}.msg.ok{background:#e3f4ea;color:#1f8a4c}.msg.bad{background:#fde7e9;color:#c62a3a}
.tools{max-width:820px;margin:16px auto 0;display:flex;gap:8px;justify-content:flex-end}
@media (max-width:640px){.page{padding:22px 18px;margin:0;border-radius:0}.meta{grid-template-columns:1fr}header{flex-direction:column}.doc{text-align:left}.doc .kv{margin-left:0!important}}
@media print{body{background:#fff}.page{box-shadow:none;margin:0;max-width:none;padding:0}.np{display:none!important}}
</style></head><body>
<div class="tools np"><button onclick="print()">🖨 Print / Save as PDF</button></div>
<div class="page">
<header><div class="brand">${cafe.logo_url ? `<img src="${esc(cafe.logo_url)}" alt="">` : ''}<h1>${esc(cafe.name)}</h1>
<div class="mut sm">${[branch.address || cafe.address, branch.phone || cafe.phone, cafe.email, cafe.website].filter(Boolean).map(esc).join('<br>')}${cafe.gstin ? `<br>GSTIN: ${esc(cafe.gstin)}` : ''}</div></div>
<div class="doc"><h2>Quotation</h2><table class="kv sm" style="margin-left:auto"><tr><td>Number</td><td><b>${esc(q.number)}</b></td></tr><tr><td>Date</td><td>${esc(issued)}</td></tr><tr><td>Valid until</td><td><b>${esc(fmtDay(q.valid_until))}</b></td></tr></table>${stamp ? `<div class="stamp" style="color:${stamp[1]};border-color:${stamp[1]}">${stamp[0]}</div>` : ''}</div></header>
<div class="meta"><div><h3>Prepared for</h3><b>${esc(q.customer_name)}</b>${q.company ? `<br>${esc(q.company)}` : ''}<div class="mut sm">${[q.customer_address && nl2br(q.customer_address), esc(q.customer_phone), esc(q.customer_email), q.customer_gstin && `GSTIN: ${esc(q.customer_gstin)}`].filter(Boolean).join('<br>')}</div></div>
${event ? `<div><h3>Event</h3>${esc(event)}</div>` : '<div></div>'}</div>
${q.title ? `<p class="ttl">${esc(q.title)}</p>` : ''}
<table class="lines"><thead><tr><th style="width:36px">#</th><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>
${q.lines.map((l, i) => `<tr><td class="mut">${i + 1}</td><td>${esc(l.description)}${l.details ? `<div class="det">${nl2br(l.details)}</div>` : ''}</td><td class="r">${fmtQty(l.qty)}${l.unit ? ` ${esc(l.unit)}` : ''}</td><td class="r">${m(l.unit_price)}</td><td class="r">${m(l.line_total)}</td></tr>`).join('')}
</tbody></table>
<table class="tot">${row('Subtotal', m(q.subtotal))}${q.discount ? row(`Discount${q.discount_type === 'percent' ? ` (${q.discount_value}%)` : ''}`, `−${m(q.discount)}`) : ''}
${q.tax_breakdown.map(t => row(`${esc(t.label)}${q.tax_cfg.mode === 'inclusive' ? ' (incl.)' : ''}`, m(t.amount))).join('')}${q.round_off ? row('Round off', m(q.round_off)) : ''}${row('Total', m(q.total), 'grand')}</table>
${q.notes ? `<div class="box"><h3>Notes</h3>${nl2br(q.notes)}</div>` : ''}
${q.terms ? `<div class="box"><h3>Terms &amp; conditions</h3><div class="sm">${nl2br(q.terms)}</div></div>` : ''}
${cfg.footer ? `<footer>${esc(cfg.footer)}</footer>` : ''}
</div>
${open ? `<div class="respond np" id="respond"><h3 style="margin-top:0">Would you like to go ahead?</h3>
<div id="rmsg"></div><label class="sm mut">Your name</label><input id="rn" value="${esc(q.customer_name)}" maxlength="120">
<label class="sm mut">Message (optional)</label><textarea id="rt" rows="2" maxlength="1000" placeholder="Any changes or questions?"></textarea>
<div class="btns"><button class="ok" data-act="accept">✓ Accept quotation</button><button data-act="decline">Decline</button></div></div>
<script>
document.getElementById('respond').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'decline' && !confirm('Decline this quotation?')) return;
  const box = document.getElementById('rmsg'); b.disabled = true;
  try {
    const r = await fetch(${JSON.stringify(`/api/public/quotes/${q.public_key}/respond`)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: b.dataset.act, name: document.getElementById('rn').value, note: document.getElementById('rt').value }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Something went wrong');
    location.reload();
  } catch (err) { box.className = 'msg bad'; box.textContent = err.message; b.disabled = false; }
});
</script>` : ''}
${!staff && (q.status === 'accepted' || q.status === 'converted') ? '<div class="respond np"><div class="msg ok" style="margin:0">Thank you — this quotation has been accepted. We\'ll be in touch to confirm the details.</div></div>' : ''}
${autoPrint ? '<script>addEventListener("load",()=>setTimeout(print,250))</script>' : ''}
</body></html>`;
}

module.exports = { STATUSES, computeTotals, taxSnapshot, nextNumber, getQuote, getByKey, markViewed, expireDue, save, setStatus, respond, duplicate, convert, removeDraft, quoteHtml, addDays };
