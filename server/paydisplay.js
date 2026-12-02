'use strict';
// Pixberry Pay Display: a small screen at the counter (ESP32 + TFT) that shows a UPI QR for the bill.
//
//   • Idle: the café's static UPI QR (no amount), so it works as an ordinary "scan to pay" stand.
//   • Bill: a QR with the exact balance due and the order number filled in, so the guest can't mistype it.
//   • Paid: a big tick for a few seconds once the cashier records the payment, then back to idle.
//
// The server builds the QR itself and sends the module grid, so the device needs no QR library.
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { all, get, run } = require('./db');
const U = require('./util');
const O = require('./orders');

// name@handle — what UPI apps accept as a VPA / UPI ID
const VPA_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$/;

function upiSettings() { return U.getSetting('upi'); }
function isReady(s = upiSettings()) { return !!(s.enabled && VPA_RE.test(String(s.vpa || '').trim())); }

/**
 * Build a UPI payment link (NPCI "upi://pay" deep link, the same text that's inside a UPI QR).
 * amountPaise null/0 → a static QR: the guest types the amount in their app.
 */
function upiUri({ amountPaise = null, note = '', ref = '' } = {}, s = upiSettings()) {
  const cafe = U.getSetting('cafe');
  const p = [['pa', String(s.vpa).trim()], ['pn', String(s.payee_name || cafe.name || 'Cafe').trim().slice(0, 50)]];
  if (s.merchant_code) p.push(['mc', String(s.merchant_code).trim()]);
  if (ref && s.merchant_code) p.push(['tr', String(ref).slice(0, 35)]); // transaction ref: merchant VPAs only (personal VPAs can reject it)
  if (amountPaise > 0) p.push(['am', (amountPaise / 100).toFixed(2)]);
  p.push(['cu', U.getSetting('currency')?.code || 'INR']);
  if (note) p.push(['tn', String(note).slice(0, 50)]);
  // '@' stays as is: that's how bank-issued UPI QRs write it, and some apps don't decode %40
  return 'upi://pay?' + p.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&');
}

/** QR module grid for the device: size × size dark/light cells, packed row by row, 8 per byte, MSB first, as hex. */
function qrMatrix(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size, bytes = Buffer.alloc(Math.ceil((n * n) / 8));
  for (let i = 0; i < n * n; i++) if (modules.data[i]) bytes[i >> 3] |= 0x80 >> (i & 7);
  return { size: n, bits: bytes.toString('hex') };
}

// The device's fonts only have plain ASCII: "Café" → "Cafe", and anything else non-ASCII is dropped.
function screenText(t) {
  return String(t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—·]/g, '-')
    .replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

// The device's built-in fonts are plain ASCII: no ₹ glyph, so "Rs." instead.
function screenMoney(paise) {
  const sym = U.getSetting('currency')?.symbol || '₹';
  return U.money(paise).replace(sym, sym === '₹' ? 'Rs.' : sym);
}

function orderNote(o) {
  return `Bill ${o.number}${o.table_label ? ` Table ${o.table_label}` : ''}`; // no '#': some UPI apps show it as %23
}

/** What one display should show right now. Clears a finished bill once its "paid" screen has run. */
function displayState(device) {
  const s = upiSettings(), cafe = U.getSetting('cafe');
  const base = { cafe: cafe.name, poll_s: 25 };
  let st;
  if (!isReady(s)) {
    st = { ...base, screen: 'setup', message: 'Set up UPI in Pixberry: Settings > Tax, charges & payments' };
  } else {
    const o = device.pay_order_id ? O.getOrder(device.pay_order_id) : null;
    const paidFor = s.paid_screen_s ?? 8;
    if (o && O.ACTIVE.includes(o.status) && o.balance > 0) {
      const uri = upiUri({ amountPaise: o.balance, note: orderNote(o), ref: `PB${o.id}` }, s);
      st = {
        ...base, screen: 'bill', uri, qr: qrMatrix(uri), amount: o.balance, amount_text: screenMoney(o.balance),
        title: `Bill #${o.number}`, subtitle: o.table_label ? `Table ${o.table_label}` : (o.type === 'dine_in' ? '' : o.type === 'takeaway' ? 'Takeaway' : 'Pickup'),
        payee: s.vpa, order_id: o.id,
      };
    } else if (o && o.status === 'paid' && o.closed_at && Date.now() - Date.parse(o.closed_at) < paidFor * 1000) {
      const left = Math.ceil((paidFor * 1000 - (Date.now() - Date.parse(o.closed_at))) / 1000);
      st = { ...base, screen: 'paid', title: 'Paid - thank you!', subtitle: `Bill #${o.number} - ${screenMoney(o.total)}`, amount: o.total, amount_text: screenMoney(o.total), order_id: o.id, poll_s: Math.max(1, left) };
    } else {
      if (device.pay_order_id) run('UPDATE signal_devices SET pay_order_id = NULL WHERE id = ?', device.id);
      if (s.show_static_when_idle !== false) {
        const uri = upiUri({}, s);
        st = { ...base, screen: 'idle', uri, qr: qrMatrix(uri), title: 'Scan to pay', subtitle: `Any UPI app - ${s.vpa}`, payee: s.vpa };
      } else st = { ...base, screen: 'idle', title: cafe.name, subtitle: '' };
    }
  }
  for (const k of ['cafe', 'title', 'subtitle', 'message', 'payee']) if (st[k] != null) st[k] = screenText(st[k]);
  if (!st.cafe) st.cafe = 'Scan to pay';
  const { poll_s, ...stable } = st;
  st.v = crypto.createHash('sha1').update(JSON.stringify(stable)).digest('hex').slice(0, 10);
  return st;
}

function payDevices(branchId) {
  return all(`SELECT d.id, d.name, d.table_id, t.label AS table_label, d.pay_order_id, o.number AS pay_order_number, d.last_seen
    FROM signal_devices d LEFT JOIN tables t ON t.id = d.table_id LEFT JOIN orders o ON o.id = d.pay_order_id
    WHERE d.branch_id = ? AND d.kind = 'pay' AND d.active = 1 ORDER BY d.table_id IS NOT NULL, t.label, d.id`, branchId)
    .map(d => ({ ...d, offline: !d.last_seen || Date.now() - Date.parse(d.last_seen) > 120e3 }));
}

/**
 * Put an order's bill on a display. With no deviceId: the display assigned to the order's table,
 * else every counter display (one not assigned to a table). Returns the ids shown on.
 */
function show(order, deviceId = null) {
  if (!isReady()) throw U.httpError(409, 'Set up UPI first: Settings › Tax, charges & payments › UPI payment display');
  if (!O.ACTIVE.includes(order.status) || !(order.balance > 0)) throw U.httpError(409, 'Nothing left to pay on this order');
  let ids;
  if (deviceId) {
    const d = get(`SELECT id FROM signal_devices WHERE id = ? AND branch_id = ? AND kind = 'pay' AND active = 1`, deviceId, order.branch_id);
    if (!d) throw U.httpError(404, 'Payment display not found');
    ids = [d.id];
  } else {
    const q = `SELECT id FROM signal_devices WHERE branch_id = ? AND kind = 'pay' AND active = 1 AND `;
    ids = (order.table_id ? all(q + 'table_id = ?', order.branch_id, order.table_id) : []).map(d => d.id);
    if (!ids.length) ids = all(q + 'table_id IS NULL', order.branch_id).map(d => d.id);
  }
  if (!ids.length) throw U.httpError(404, 'No payment display is paired. Pair one in the staff app under Cubes.');
  for (const id of ids) run('UPDATE signal_devices SET pay_order_id = ?, pay_shown_at = ? WHERE id = ?', order.id, U.nowIso(), id);
  U.emit('paydisplay.updated', { branch_id: order.branch_id });
  return ids;
}

function clear(deviceId, branchId) {
  const n = run(`UPDATE signal_devices SET pay_order_id = NULL WHERE id = ? AND branch_id = ? AND kind = 'pay' AND active = 1`, deviceId, branchId).changes;
  if (!n) throw U.httpError(404, 'Payment display not found');
  U.emit('paydisplay.updated', { branch_id: branchId });
}

/**
 * Long-poll: resolve with the display's state as soon as it differs from `knownV`, or after `waitS`
 * seconds (or sooner, when a "paid" screen is due to end). The caller passes a fresh device row loader.
 */
function waitForChange(loadDevice, knownV, waitS, onClose) {
  return new Promise(resolve => {
    let st = displayState(loadDevice());
    if (!knownV || st.v !== knownV || waitS <= 0) return resolve(st);
    let done = false, timer;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer); U.bus.off('event', onEvent);
      resolve(displayState(loadDevice()));
    };
    const arm = () => { clearTimeout(timer); timer = setTimeout(finish, Math.min(waitS, st.poll_s) * 1000); };
    const branchId = loadDevice().branch_id;
    function onEvent(ev) {
      if (!['order.updated', 'paydisplay.updated'].includes(ev.type)) return;
      if (ev.data?.branch_id && ev.data.branch_id !== branchId) return;
      st = displayState(loadDevice());
      if (st.v !== knownV) finish(); else arm();
    }
    U.bus.on('event', onEvent);
    arm();
    onClose(() => { if (!done) { done = true; clearTimeout(timer); U.bus.off('event', onEvent); } });
  });
}

module.exports = { screenText, VPA_RE, isReady, upiUri, qrMatrix, displayState, payDevices, show, clear, waitForChange, orderNote };
