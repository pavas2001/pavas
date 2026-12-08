'use strict';
// Pixberry PayPlus — payment announcements, like a UPI soundbox.
//
// Every payment that reaches the café is recorded as a PayPlus event and spoken aloud:
//   • payments taken on the POS (by method; UPI, card and wallet by default, cash optional)
//   • payments a gateway reports to a signed webhook (Razorpay, Cashfree, or the generic PayPlus format)
// The event goes out live to the PayPlus counter screen (/payplus), the Signal staff app, lock-screen
// alerts, and PayPlus soundboxes (ESP32 + speaker), which long-poll for what to say.
const crypto = require('node:crypto');
const { all, get, run, insert, update, tx } = require('./db');
const U = require('./util');
const A = require('./auth');
const O = require('./orders');
const Push = require('./push');

const LANGS = ['en', 'hi', 'ml'];
const METHODS = ['upi', 'card', 'wallet', 'netbanking', 'cash', 'other'];
const PROVIDERS = ['razorpay', 'cashfree', 'generic'];

// ---------- Settings ----------
// Non-secret settings live in the regular settings table (key "payplus", defaults in util.js).
// Webhook secrets are kept under a separate key that no settings API returns; env vars override them.
const SECRET_KEY = 'payplus_gateways';
const ENV_SECRETS = { razorpay: 'RAZORPAY_WEBHOOK_SECRET', cashfree: 'CASHFREE_CLIENT_SECRET', generic: 'PAYPLUS_WEBHOOK_SECRET' };

function settings() { return U.getSetting('payplus'); }
function gateways() {
  const row = get('SELECT value FROM settings WHERE key = ?', SECRET_KEY);
  const stored = row ? JSON.parse(row.value) : {};
  const out = {};
  for (const p of PROVIDERS) {
    const g = stored[p] || {};
    const envSecret = process.env[ENV_SECRETS[p]] || '';
    out[p] = { enabled: !!g.enabled || !!envSecret, secret: envSecret || g.secret || '', branch_id: g.branch_id ?? null, from_env: !!envSecret };
  }
  return out;
}
/** Gateway config for screens: never includes the secret itself. */
function gatewaysPublic() {
  const g = gateways();
  return Object.fromEntries(PROVIDERS.map(p => [p, { enabled: g[p].enabled, has_secret: !!g[p].secret, branch_id: g[p].branch_id, from_env: g[p].from_env }]));
}
function saveGateway(provider, { enabled, secret, branch_id }) {
  if (!PROVIDERS.includes(provider)) throw U.httpError(400, `Gateway must be one of: ${PROVIDERS.join(', ')}`);
  const row = get('SELECT value FROM settings WHERE key = ?', SECRET_KEY);
  const all_ = row ? JSON.parse(row.value) : {};
  const cur = all_[provider] || {};
  const next = { ...cur };
  if (enabled !== undefined) next.enabled = !!enabled;
  if (secret !== undefined && secret !== '••••••') {
    const s = String(secret || '').trim();
    if (s && s.length < 8) throw U.httpError(400, 'That secret looks too short');
    next.secret = s;
  }
  if (branch_id !== undefined) {
    const b = branch_id ? Number(branch_id) : null;
    if (b && !get('SELECT id FROM branches WHERE id = ?', b)) throw U.httpError(400, 'Unknown branch');
    next.branch_id = b;
  }
  if (next.enabled && !next.secret && !process.env[ENV_SECRETS[provider]]) throw U.httpError(400, 'Enter the webhook secret before turning this gateway on');
  all_[provider] = next;
  U.setSetting(SECRET_KEY, all_);
  return gatewaysPublic()[provider];
}

// ---------- Words ----------
const WORDS = {
  en: { rupees: 'rupees', paise: 'paise', and: 'and', received: 'received', brand: 'PayPlus',
    via: { upi: 'via UPI', card: 'by card', wallet: 'by wallet', netbanking: 'by net banking', cash: 'in cash', other: '' } },
  hi: { rupees: 'रुपये', paise: 'पैसे', received: 'प्राप्त हुए', brand: 'पेप्लस',
    via: { upi: 'UPI से', card: 'कार्ड से', wallet: 'वॉलेट से', netbanking: 'नेट बैंकिंग से', cash: 'नकद', other: '' } },
  ml: { rupees: 'രൂപ', paise: 'പൈസ', received: 'ലഭിച്ചു', brand: 'പേപ്ലസ്',
    via: { upi: 'UPI വഴി', card: 'കാർഡ് വഴി', wallet: 'വാലറ്റ് വഴി', netbanking: 'നെറ്റ് ബാങ്കിംഗ് വഴി', cash: 'പണമായി', other: '' } },
};
const METHOD_LABEL = { upi: 'UPI', card: 'Card', wallet: 'Wallet', netbanking: 'Net banking', cash: 'Cash', other: 'Other' };

/**
 * The sentence a screen speaks with the phone's or browser's own voice. Numbers are written as digits,
 * which every text-to-speech voice reads in its own language.
 */
function speechText(amount, method, lang = 'en') {
  const w = WORDS[lang] || WORDS.en;
  const r = Math.floor(amount / 100), p = amount % 100;
  const sum = `${r.toLocaleString('en-IN')} ${w.rupees}${p ? `${lang === 'en' ? ` ${w.and}` : ''} ${p} ${w.paise}` : ''}`;
  const via = w.via[method] || '';
  return lang === 'en'
    ? `${w.brand}: ${w.received} ${sum}${via ? ` ${via}` : ''}.`
    : `${w.brand}: ${via ? `${via} ` : ''}${sum} ${w.received}.`;
}

/**
 * Number → recorded clips, Indian numbering (crore, lakh, thousand, hundred).
 * Clips: n_1 … n_99 (one to ninety-nine), h_1 … h_9 (one hundred … nine hundred), thousand, lakh, crore.
 * Every language's voice pack records the same names, so a soundbox only has to play files in order.
 */
function numberClips(n) {
  n = Math.floor(n);
  if (n <= 0) return ['n_0'];
  const out = [];
  const crore = Math.floor(n / 1e7), lakh = Math.floor(n / 1e5) % 100, thousand = Math.floor(n / 1000) % 100, hundred = Math.floor(n / 100) % 10, rest = n % 100;
  if (crore) out.push(...numberClips(crore), 'crore');
  if (lakh) out.push(`n_${lakh}`, 'lakh');
  if (thousand) out.push(`n_${thousand}`, 'thousand');
  if (hundred) out.push(`h_${hundred}`);
  if (rest) out.push(`n_${rest}`);
  return out;
}
/** The clips a soundbox plays for one payment, in the language's word order. */
function speechClips(amount, method, lang = 'en') {
  const r = Math.floor(amount / 100), p = amount % 100;
  const sum = [...(r ? [...numberClips(r), 'rupees'] : []), ...(p ? [`n_${p}`, 'paise'] : [])];
  if (!sum.length) sum.push('n_0', 'rupees');
  const via = method && method !== 'other' ? [`via_${method}`] : [];
  return lang === 'en' ? ['chime', 'received', ...sum, ...via] : ['chime', ...via, ...sum, 'received'];
}
/** Every clip name a voice pack needs (for the voice-pack script and the firmware README). */
function allClipNames() {
  return ['chime', 'received', 'rupees', 'paise', 'thousand', 'lakh', 'crore', 'n_0',
    ...Array.from({ length: 99 }, (_, i) => `n_${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `h_${i + 1}`),
    ...METHODS.filter(m => m !== 'other').map(m => `via_${m}`)];
}

// ---------- Privacy ----------
// Only a masked payer is ever stored or shown: "Ravi" and "ra****@okaxis", never full names, phones or VPAs.
function maskVpa(vpa) {
  const s = String(vpa || '').trim();
  const at = s.indexOf('@');
  if (at < 1) return '';
  const user = s.slice(0, at);
  return `${user.slice(0, Math.min(2, user.length))}****${s.slice(at).slice(0, 30)}`;
}
function firstName(name) { return String(name || '').trim().split(/\s+/)[0]?.slice(0, 24) || ''; }

// ---------- Events ----------
function toPublic(e, lang = settings().language) {
  return {
    id: e.id, branch_id: e.branch_id, source: e.source, provider: e.provider, amount: e.amount, method: e.method,
    method_label: METHOD_LABEL[e.method] || e.method, payer: e.payer_name || e.payer_vpa || '', order_id: e.order_id,
    order_number: e.order_number ?? null, status: e.status, note: e.note || '', created_at: e.created_at, test: e.source === 'test',
    say: Object.fromEntries(LANGS.map(l => [l, speechText(e.amount, e.method, l)])), text: speechText(e.amount, e.method, lang),
  };
}
function getEvent(id) {
  return get(`SELECT e.*, o.number AS order_number FROM payplus_events e LEFT JOIN orders o ON o.id = e.order_id WHERE e.id = ?`, id);
}

/**
 * Record one payment and announce it. Idempotent per (provider, provider_ref): a gateway retrying the
 * same webhook returns the first event and is not announced again.
 */
function record({ branchId, source, provider = null, providerRef = null, amount, method = 'upi', payerName = '', payerVpa = '', orderId = null, paymentId = null, note = '', announce = true }) {
  amount = Math.round(Number(amount));
  if (!(amount > 0)) throw U.httpError(400, 'Amount must be positive');
  if (!METHODS.includes(method)) method = 'other';
  if (!branchId) throw U.httpError(400, 'No branch for this payment');
  if (provider && providerRef) {
    const dup = get('SELECT id FROM payplus_events WHERE provider = ? AND provider_ref = ?', provider, String(providerRef));
    if (dup) return { event: getEvent(dup.id), duplicate: true };
  }
  const cfg = settings();
  const id = insert('payplus_events', {
    branch_id: branchId, source, provider, provider_ref: providerRef ? String(providerRef).slice(0, 120) : null, amount, method,
    payer_name: firstName(payerName), payer_vpa: maskVpa(payerVpa), order_id: orderId, payment_id: paymentId, note: String(note || '').slice(0, 200),
  });
  const e = getEvent(id);
  const loud = announce && cfg.enabled && amount >= (cfg.min_amount || 0);
  if (loud) announceEvent(e);
  return { event: e, duplicate: false, announced: loud };
}

function announceEvent(e) {
  const pub = toPublic(e);
  U.emit('payplus.payment', { branch_id: e.branch_id, event: pub });
  waiters.forEach(w => w(e));
  if (e.source !== 'test') pushToListeners(e).catch(() => {});
}

// ---------- POS ----------
/** Called after a payment is taken on the POS. Announces it if its method is switched on. */
function fromPos(orderId, paymentId, user) {
  const cfg = settings();
  const p = get('SELECT * FROM payments WHERE id = ?', paymentId);
  if (!p || p.kind !== 'payment') return null;
  const o = get('SELECT branch_id FROM orders WHERE id = ?', orderId);
  if (!o) return null;
  const method = METHODS.includes(p.method) ? p.method : 'other';
  const on = (cfg.announce_pos || []).includes(p.method);
  return record({ branchId: o.branch_id, source: 'pos', amount: p.amount, method, orderId, paymentId, note: user?.name ? `Taken by ${user.name}` : '', announce: on });
}

// ---------- Gateways ----------
const timingSafeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const hmac = (secret, data, enc) => crypto.createHmac('sha256', secret).update(data).digest(enc);

/**
 * Check a webhook's signature and turn it into a payment, or null if it isn't a successful payment
 * (other event types are acknowledged and ignored). Throws 401 on a bad signature.
 */
function parseWebhook(provider, headers, raw) {
  const g = gateways()[provider];
  if (!g) throw U.httpError(404, 'Unknown gateway');
  if (!g.enabled || !g.secret) throw U.httpError(403, 'This gateway is not switched on in PayPlus');
  const body = raw.toString('utf8');
  if (provider === 'razorpay') {
    // X-Razorpay-Signature: hex HMAC-SHA256 of the raw body with the webhook secret
    if (!timingSafeEq(headers['x-razorpay-signature'] || '', hmac(g.secret, raw, 'hex'))) throw U.httpError(401, 'Bad signature');
    const j = JSON.parse(body);
    if (!['payment.captured', 'order.paid'].includes(j.event)) return { ignored: j.event };
    const p = j.payload?.payment?.entity;
    if (!p || p.status !== 'captured') return { ignored: j.event };
    return { ref: p.id, amount: Number(p.amount), currency: p.currency, method: p.method, vpa: p.vpa || p.upi?.vpa, name: p.notes?.payer_name || '', order_ref: p.notes?.pixberry_order || p.notes?.order_ref || '' };
  }
  if (provider === 'cashfree') {
    // x-webhook-signature: base64 HMAC-SHA256 of (x-webhook-timestamp + raw body) with the client secret
    const ts = headers['x-webhook-timestamp'] || '';
    if (!ts || !timingSafeEq(headers['x-webhook-signature'] || '', hmac(g.secret, ts + body, 'base64'))) throw U.httpError(401, 'Bad signature');
    if (Math.abs(Date.now() - Number(ts)) > 15 * 60e3 && Math.abs(Date.now() / 1000 - Number(ts)) > 15 * 60) throw U.httpError(401, 'Stale webhook');
    const j = JSON.parse(body);
    const p = j.data?.payment;
    if (!/PAYMENT_SUCCESS/.test(j.type || '') || !p || p.payment_status !== 'SUCCESS') return { ignored: j.type };
    const group = String(p.payment_group || '').toLowerCase();
    return { ref: String(p.cf_payment_id), amount: Math.round(Number(p.payment_amount) * 100), currency: p.payment_currency || j.data?.order?.order_currency, method: group.includes('upi') ? 'upi' : group.includes('card') ? 'card' : group.includes('wallet') ? 'wallet' : group.includes('net') ? 'netbanking' : 'other', vpa: p.payment_method?.upi?.upi_id, name: j.data?.customer_details?.customer_name || '', order_ref: j.data?.order?.order_tags?.pixberry_order || '' };
  }
  // generic: X-PayPlus-Signature = hex HMAC-SHA256 of "<X-PayPlus-Timestamp>.<raw body>"
  const ts = headers['x-payplus-timestamp'] || '';
  if (!ts || !timingSafeEq(headers['x-payplus-signature'] || '', hmac(g.secret, `${ts}.${body}`, 'hex'))) throw U.httpError(401, 'Bad signature');
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 15 * 60) throw U.httpError(401, 'Stale webhook');
  const j = JSON.parse(body);
  if (j.status && j.status !== 'success') return { ignored: j.status };
  return { ref: j.id, amount: Math.round(Number(j.amount_paise ?? Number(j.amount) * 100)), currency: j.currency || 'INR', method: j.method, vpa: j.payer_vpa, name: j.payer_name, order_ref: j.order_ref || '' };
}

/** Handle a verified gateway payment: record, announce, and settle the linked bill if there is one. */
function fromGateway(provider, p) {
  if (!p.ref) throw U.httpError(400, 'Payment id missing');
  if (!(p.amount > 0)) throw U.httpError(400, 'Amount missing');
  if (p.currency && p.currency !== 'INR') throw U.httpError(400, 'Only INR payments are announced');
  const linked = p.order_ref ? get(`SELECT id, branch_id FROM orders WHERE public_key = ?`, String(p.order_ref)) : null;
  const branchId = linked?.branch_id || gateways()[provider].branch_id || get('SELECT id FROM branches WHERE active = 1 ORDER BY id LIMIT 1')?.id;
  const out = tx(() => {
    const r = record({ branchId, source: 'gateway', provider, providerRef: p.ref, amount: p.amount, method: String(p.method || 'upi').toLowerCase(), payerName: p.name, payerVpa: p.vpa, announce: false });
    if (!r.duplicate && linked) {
      try { applyToOrder(r.event.id, linked.id, null); }
      catch (e) { update('payplus_events', r.event.id, { note: `Not applied to the bill: ${e.message}`.slice(0, 200) }); }
    }
    return r;
  });
  out.event = getEvent(out.event.id);
  const cfg = settings();
  out.announced = !out.duplicate && cfg.enabled && cfg.announce_gateway !== false && out.event.amount >= (cfg.min_amount || 0);
  if (out.announced) announceEvent(out.event);
  return out;
}

/** Put an unlinked gateway payment (e.g. from the café's static UPI QR) onto a bill. */
function applyToOrder(eventId, orderId, user) {
  return tx(() => {
    const e = get('SELECT * FROM payplus_events WHERE id = ?', eventId);
    if (!e) throw U.httpError(404, 'Payment not found');
    if (e.source !== 'gateway') throw U.httpError(409, 'Only gateway payments can be applied to a bill');
    if (e.order_id) throw U.httpError(409, 'This payment is already on a bill');
    const o = get('SELECT id, branch_id FROM orders WHERE id = ?', orderId);
    if (!o || o.branch_id !== e.branch_id) throw U.httpError(404, 'Order not found');
    const methods = U.getSetting('payment_methods');
    const method = methods.includes(e.method) ? e.method : methods.includes('upi') ? 'upi' : methods[0];
    const r = O.addPayment(o.id, { method, amount: e.amount, reference: `${e.provider}:${e.provider_ref}`, note: 'PayPlus' }, user);
    update('payplus_events', e.id, { order_id: o.id, payment_id: r.payment_id });
    U.audit(user, 'payplus.apply', 'payplus_events', e.id, { order_id: o.id });
    return { event: toPublic(getEvent(e.id)), order: r.order };
  });
}

// ---------- Feed & totals ----------
function feed(branchId, { limit = 50, since = null } = {}) {
  const start = since || require('./signal').todayStartIso();
  const rows = all(`SELECT e.*, o.number AS order_number FROM payplus_events e LEFT JOIN orders o ON o.id = e.order_id
                    WHERE e.branch_id = ? AND e.created_at >= ? ORDER BY e.id DESC LIMIT ?`, branchId, start, Math.min(200, limit));
  const real = all(`SELECT method, source, COUNT(*) AS n, SUM(amount) AS amount FROM payplus_events WHERE branch_id = ? AND created_at >= ? AND source != 'test' GROUP BY method, source`, branchId, start);
  const totals = { count: 0, amount: 0, by_method: {}, gateway: 0, pos: 0 };
  for (const r of real) {
    totals.count += r.n; totals.amount += r.amount;
    totals.by_method[r.method] = (totals.by_method[r.method] || 0) + r.amount;
    totals[r.source] = (totals[r.source] || 0) + r.amount;
  }
  totals.unapplied = all(`SELECT COUNT(*) AS n FROM payplus_events WHERE branch_id = ? AND created_at >= ? AND source = 'gateway' AND order_id IS NULL`, branchId, start)[0].n;
  return { events: rows.map(e => toPublic(e)), totals };
}

// ---------- Phones ----------
function listener(userId) {
  const r = get('SELECT * FROM payplus_listeners WHERE user_id = ?', userId);
  return { push: !!r?.push };
}
function setListener(userId, { push }) {
  run(`INSERT INTO payplus_listeners (user_id, push, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET push = excluded.push, updated_at = excluded.updated_at`, userId, push ? 1 : 0, U.nowIso());
  return listener(userId);
}
const canHear = u => { const p = A.permsFor(u.role); return u.role === 'admin' || p.includes('payments.take') || p.includes('reports.view'); };
async function pushToListeners(e) {
  const users = all(`SELECT u.id, u.role FROM payplus_listeners l JOIN users u ON u.id = l.user_id WHERE l.push = 1 AND u.active = 1 AND (u.branch_id IS NULL OR u.branch_id = ?)`, e.branch_id)
    .filter(canHear).map(u => u.id);
  if (!users.length) return { sent: 0 };
  const via = METHOD_LABEL[e.method] || '';
  const who = e.payer_name || e.payer_vpa;
  return Push.sendToUsers(users, { title: `${U.money(e.amount)} received`, body: `PayPlus · ${via}${who ? ` · ${who}` : ''}${e.order_id ? ` · bill #${get('SELECT number FROM orders WHERE id = ?', e.order_id)?.number}` : ''}`, tag: `pay-${e.id}`, url: '/payplus' });
}

// ---------- Soundboxes ----------
const hashKey = k => crypto.createHash('sha256').update(String(k)).digest('hex');
const waiters = new Set(); // long-polling soundboxes, woken when a payment arrives

function pairDevice(branchId, name, user) {
  const key = `ppx_${U.token(24)}`;
  const last = get('SELECT MAX(id) AS m FROM payplus_events')?.m || 0; // a new box starts from now, not the backlog
  const id = insert('payplus_devices', { branch_id: branchId, name: String(name || '').slice(0, 60) || 'Soundbox', key_hash: hashKey(key), last_id: last });
  U.audit(user, 'payplus.device_paired', 'payplus_devices', id);
  return { device: devices(branchId).find(d => d.id === id), key };
}
function devices(branchId) {
  return all(`SELECT id, name, volume, language, battery, rssi, firmware, last_seen, created_at FROM payplus_devices WHERE branch_id = ? AND active = 1 ORDER BY id`, branchId)
    .map(d => ({ ...d, offline: !d.last_seen || (Date.now() - Date.parse(d.last_seen)) > 120e3 }));
}
function deviceByKey(key) { return key ? get('SELECT * FROM payplus_devices WHERE key_hash = ? AND active = 1', hashKey(key)) : null; }

/** What a soundbox should say now: payments since its last acknowledged one, skipping stale ones. */
function pendingFor(d) {
  const cfg = settings();
  const fresh = new Date(Date.now() - (cfg.stale_after_s || 120) * 1000).toISOString();
  const lang = d.language || cfg.language;
  return all(`SELECT * FROM payplus_events WHERE branch_id = ? AND id > ? AND created_at >= ? AND amount >= ? ORDER BY id LIMIT 5`, d.branch_id, d.last_id, fresh, cfg.min_amount || 0)
    .filter(e => e.source === 'pos' ? (cfg.announce_pos || []).includes(e.method) : e.source !== 'gateway' || cfg.announce_gateway !== false)
    .map(e => ({ id: e.id, amount: e.amount, method: e.method, text: speechText(e.amount, e.method, lang), clips: speechClips(e.amount, e.method, lang) }));
}
function devicePayload(d) {
  const cfg = settings();
  return { enabled: !!cfg.enabled, language: d.language || cfg.language, volume: d.volume, announcements: cfg.enabled ? pendingFor(d) : [] };
}
/**
 * Long-poll: resolves at once if something is waiting, else when a payment arrives or after waitMs.
 * Returns { promise, cancel } so the route can stop waiting when the soundbox hangs up.
 */
function waitForDevice(d, waitMs) {
  let cancel = () => {};
  const promise = new Promise(resolve => {
    const now = devicePayload(d);
    if (now.announcements.length || waitMs <= 0) return resolve(now);
    let done = false;
    const stop = () => { done = true; clearTimeout(timer); waiters.delete(onPay); };
    const finish = () => { if (done) return; stop(); resolve(devicePayload(get('SELECT * FROM payplus_devices WHERE id = ?', d.id) || d)); };
    const onPay = e => { if (e.branch_id === d.branch_id) setTimeout(finish, 50); };
    const timer = setTimeout(finish, waitMs);
    waiters.add(onPay);
    cancel = () => { if (!done) { stop(); resolve(null); } };
  });
  return { promise, cancel: () => cancel() };
}

module.exports = {
  LANGS, METHODS, PROVIDERS, METHOD_LABEL, settings, gateways, gatewaysPublic, saveGateway,
  speechText, speechClips, numberClips, allClipNames, maskVpa,
  record, fromPos, parseWebhook, fromGateway, applyToOrder, feed, toPublic, getEvent, announceEvent,
  listener, setListener, pushToListeners,
  hashKey, pairDevice, devices, deviceByKey, pendingFor, devicePayload, waitForDevice, waiters,
};
