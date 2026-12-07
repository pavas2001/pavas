'use strict';
// Sizes, areas and job totals.

const UNIT_TO_FT = { ft: 1, in: 1 / 12, cm: 1 / 30.48, mm: 1 / 304.8, m: 3.280839895 };
const UNITS = Object.keys(UNIT_TO_FT);
const RATE_TYPES = ['sqft', 'rft', 'piece', 'lumpsum'];
const STATUSES = ['enquiry', 'site_visit', 'quoted', 'approved', 'design', 'production', 'installation', 'completed', 'on_hold', 'cancelled'];
const OPEN_STATUSES = STATUSES.filter(s => !['completed', 'cancelled'].includes(s));
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const PAY_MODES = ['cash', 'upi', 'bank', 'cheque', 'card', 'other'];
const EXPENSE_CATEGORIES = ['material', 'printing', 'fabrication', 'labour', 'transport', 'installation', 'electricals', 'rent', 'salary', 'other'];
const TASK_KINDS = ['site_visit', 'measurement', 'design', 'printing', 'fabrication', 'installation', 'delivery', 'follow_up', 'other'];

const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

function itemSqft(it) {
  const f = UNIT_TO_FT[it.unit] || 1;
  return (Number(it.width) || 0) * f * (Number(it.height) || 0) * f;
}
function itemAmount(it) {
  const qty = Number(it.qty) || 0, rate = Number(it.rate) || 0;
  switch (it.rate_type) {
    case 'piece': return r2(qty * rate);
    case 'lumpsum': return r2(rate);
    case 'rft': return r2((Number(it.width) || 0) * (UNIT_TO_FT[it.unit] || 1) * qty * rate);
    default: return r2(itemSqft(it) * qty * rate);
  }
}
function decorateItem(it) {
  const sqft = itemSqft(it);
  return { ...it, sqft: r2(sqft), total_sqft: r2(sqft * (Number(it.qty) || 0)), amount: itemAmount(it) };
}
function jobTotals(job, items, paid) {
  const subtotal = r2(items.reduce((s, it) => s + itemAmount(it), 0));
  const discount = r2(Math.min(Number(job.discount) || 0, subtotal));
  const taxable = r2(subtotal - discount);
  const gst = r2(taxable * (Number(job.gst_rate) || 0) / 100);
  const total = r2(taxable + gst);
  const p = r2(paid);
  const sqft = r2(items.reduce((s, it) => s + itemSqft(it) * (Number(it.qty) || 0), 0));
  return { subtotal, discount, taxable, gst, total, paid: p, balance: r2(total - p), sqft };
}

// "10x4", "10 X 4 ft", "120*48 in", "3m x 1.2m" → { width, height, unit }
function parseSize(s) {
  const m = String(s || '').toLowerCase().replace(/feet|foot|'/g, 'ft').replace(/inch(es)?|"/g, 'in')
    .match(/([\d.]+)\s*(ft|in|cm|mm|m)?\s*[x×*]\s*([\d.]+)\s*(ft|in|cm|mm|m)?/);
  if (!m) return null;
  return { width: Number(m[1]), height: Number(m[3]), unit: m[4] || m[2] || 'ft' };
}

module.exports = { UNIT_TO_FT, UNITS, RATE_TYPES, STATUSES, OPEN_STATUSES, PRIORITIES, PAY_MODES, EXPENSE_CATEGORIES, TASK_KINDS, r2, itemSqft, itemAmount, decorateItem, jobTotals, parseSize };
