'use strict';
// Pixberry Signal — table requests from Signal Cubes and QR, answered on the counter display and the staff app.
const crypto = require('node:crypto');
const { all, get, run, insert, tx } = require('./db');
const U = require('./util');
const O = require('./orders');
const Push = require('./push');

// Request types. 'waiter' is shown to people as "Service".
const TYPES = ['waiter', 'bill', 'water', 'order', 'togo', 'other'];
// Cube faces → request type. 'rest' (the Candle face) sends nothing and cancels the cube's open request.
const FACES = { service: 'waiter', bill: 'bill', water: 'water', order: 'order', togo: 'togo', rest: null };
const LABELS = { waiter: 'Service', bill: 'Bill', water: 'Water', order: 'Ready to order', togo: 'To go', other: 'Help' };
const WHAT = { waiter: 'is calling a waiter', bill: 'asked for the bill', water: 'asked for water', order: 'is ready to order', togo: 'wants a box to take away', other: 'needs help' };

const hashKey = k => crypto.createHash('sha256').update(String(k)).digest('hex');

/** Start of the café's local day, as a UTC ISO string. */
function todayStartIso() {
  const d = U.localParts().date;
  return new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - U.tzOffsetMinutes() * 60e3).toISOString();
}
const secondsSince = iso => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));

/**
 * Create a table request (or return the open one of the same type). Used by the QR page, cubes and staff.
 * For 'bill' with an open order, the order is marked billed and the table "bill requested".
 */
function createRequest({ branchId, table, type, source = 'qr', deviceId = null, note = '' }) {
  if (!TYPES.includes(type)) throw U.httpError(400, 'Unknown request type');
  return tx(() => {
    const existing = get(`SELECT id FROM service_requests WHERE table_id = ? AND type = ? AND status = 'open'`, table.id, type);
    const active = O.activeOrderForTable(table.id);
    if (type === 'bill' && active) {
      run(`UPDATE orders SET status = 'billed' WHERE id = ? AND status = 'open'`, active.id);
      run(`UPDATE tables SET status = 'bill_requested' WHERE id = ?`, table.id);
    }
    if (existing) return { id: existing.id, already: true };
    const id = insert('service_requests', { branch_id: branchId, table_id: table.id, order_id: active?.id ?? null, type, source, device_id: deviceId, note: String(note || '').slice(0, 200) });
    U.notify({ branch_id: branchId, audience: 'staff', type: `request_${type}`, message: `${table.label} ${WHAT[type]}${note ? `: ${String(note).slice(0, 80)}` : ''}`, ref: `table:${table.id}` });
    Push.notifyRequest({ branchId, tableLabel: table.label, sectionId: table.section_id ?? null, label: LABELS[type], requestId: id });
    return { id, already: false };
  });
}

/** Cancel a cube's unanswered requests (Candle face, a shake, or flipping to another face). */
function cancelCubeRequests(deviceId, exceptType = null) {
  return run(`UPDATE service_requests SET status = 'cancelled', resolved_at = ? WHERE device_id = ? AND status = 'open' AND claimed_by IS NULL${exceptType ? ' AND type != ?' : ''}`,
    U.nowIso(), deviceId, ...(exceptType ? [exceptType] : [])).changes;
}

function claim(id, user, branchId) {
  const r = get(`SELECT * FROM service_requests WHERE id = ? AND branch_id = ?`, id, branchId);
  if (!r) throw U.httpError(404, 'Request not found');
  if (r.status !== 'open') throw U.httpError(409, 'This request is already finished');
  if (r.claimed_by && r.claimed_by !== user.id) {
    const who = get('SELECT name FROM users WHERE id = ?', r.claimed_by)?.name || 'someone';
    throw U.httpError(409, `${who} is already on the way`);
  }
  run(`UPDATE service_requests SET claimed_by = ?, claimed_at = COALESCE(claimed_at, ?) WHERE id = ?`, user.id, U.nowIso(), id);
  return get('SELECT * FROM service_requests WHERE id = ?', id);
}
function resolve(id, user, branchId) {
  const r = get(`SELECT * FROM service_requests WHERE id = ? AND branch_id = ?`, id, branchId);
  if (!r) throw U.httpError(404, 'Request not found');
  if (r.status !== 'open') return r;
  const now = U.nowIso();
  run(`UPDATE service_requests SET status = 'done', resolved_at = ?, resolved_by = ?, claimed_by = COALESCE(claimed_by, ?), claimed_at = COALESCE(claimed_at, ?) WHERE id = ?`, now, user?.id ?? null, user?.id ?? null, now, id);
  return get('SELECT * FROM service_requests WHERE id = ?', id);
}

function openRequests(branchId) {
  const cfg = U.getSetting('signal');
  return all(`SELECT sr.id, sr.type, sr.source, sr.note, sr.table_id, sr.created_at, sr.claimed_by, sr.claimed_at, sr.escalation,
      t.label AS table_label, t.section_id, s.name AS section_name, u.name AS claimed_by_name
    FROM service_requests sr LEFT JOIN tables t ON t.id = sr.table_id LEFT JOIN sections s ON s.id = t.section_id LEFT JOIN users u ON u.id = sr.claimed_by
    WHERE sr.branch_id = ? AND sr.status = 'open' ORDER BY sr.created_at`, branchId)
    .map(r => ({ ...r, label: LABELS[r.type] || r.type, age_s: secondsSince(r.created_at), late: !r.claimed_by && secondsSince(r.created_at) >= cfg.escalate_after_s }));
}

function floor(branchId) {
  const reqs = all(`SELECT table_id, type, claimed_by FROM service_requests WHERE branch_id = ? AND status = 'open' ORDER BY created_at`, branchId);
  return all(`SELECT t.id, t.label, t.seats, t.kind, t.status, t.section_id, s.name AS section_name,
      o.id AS order_id, o.total AS order_total, o.created_at AS order_created_at,
      d.id AS device_id, d.battery, d.on_coaster, d.last_seen
    FROM tables t LEFT JOIN sections s ON s.id = t.section_id
    LEFT JOIN orders o ON o.id = (SELECT id FROM orders WHERE table_id = t.id AND status IN ('open','billed') ORDER BY id LIMIT 1)
    LEFT JOIN signal_devices d ON d.id = (SELECT id FROM signal_devices WHERE table_id = t.id AND active = 1 AND kind = 'cube' ORDER BY id LIMIT 1)
    WHERE t.branch_id = ? AND t.active = 1 AND t.kind = 'table' ORDER BY s.sort, t.sort, t.label`, branchId)
    .map(t => {
      const r = reqs.find(x => x.table_id === t.id);
      return { ...t, request_type: r?.type || null, request_claimed: !!r?.claimed_by, seated_min: t.order_created_at ? Math.floor(secondsSince(t.order_created_at) / 60) : null };
    });
}

function deviceHealth(d) {
  const offline = !d.last_seen || secondsSince(d.last_seen) > 600;
  const problems = [];
  if (offline) problems.push('offline');
  if (d.kind === 'cube' && d.on_coaster === 0) problems.push('off_coaster');
  if (d.battery != null && d.battery < 25) problems.push('low_battery');
  return { offline, problems };
}
function devices(branchId) {
  return all(`SELECT d.id, d.kind, d.name, d.table_id, t.label AS table_label, d.face, d.battery, d.on_coaster, d.rssi, d.firmware, d.last_seen, d.created_at,
      d.mac, d.hub_id, d.pressed_at
    FROM signal_devices d LEFT JOIN tables t ON t.id = d.table_id WHERE d.branch_id = ? AND d.active = 1 ORDER BY d.kind, t.sort, t.label, d.id`, branchId)
    .map(d => ({ ...d, ...deviceHealth(d) }))
    .sort((a, b) => b.problems.length - a.problems.length);
}

function staff(branchId) {
  return all(`SELECT u.id, u.name, u.role, ss.section_id, s.name AS section_name, COALESCE(ss.on_duty, 0) AS on_duty,
      (SELECT COUNT(*) FROM service_requests sr WHERE sr.claimed_by = u.id AND sr.status = 'open') AS open_claims
    FROM users u LEFT JOIN signal_staff ss ON ss.user_id = u.id LEFT JOIN sections s ON s.id = ss.section_id
    WHERE u.active = 1 AND (u.branch_id IS NULL OR u.branch_id = ?) AND COALESCE(ss.on_duty, 0) = 1 ORDER BY u.name`, branchId);
}

function stats(branchId) {
  const since = todayStartIso();
  const rows = all(`SELECT sr.type, sr.status, sr.created_at, sr.claimed_at, sr.resolved_at, sr.escalation, sr.resolved_by, u.name AS resolved_by_name
    FROM service_requests sr LEFT JOIN users u ON u.id = sr.resolved_by WHERE sr.branch_id = ? AND sr.created_at >= ? AND sr.status != 'cancelled'`, branchId, since);
  const by_type = Object.fromEntries(TYPES.filter(t => t !== 'other').map(t => [t, 0]));
  const by_staff = {};
  const times = [];
  for (const r of rows) {
    by_type[r.type] = (by_type[r.type] || 0) + 1;
    const first = r.claimed_at || r.resolved_at;
    if (first) times.push(Math.max(0, (Date.parse(first) - Date.parse(r.created_at)) / 1000));
    if (r.resolved_by_name) by_staff[r.resolved_by_name] = (by_staff[r.resolved_by_name] || 0) + 1;
  }
  return {
    total: rows.length, open: rows.filter(r => r.status === 'open').length,
    late: rows.filter(r => r.escalation > 0).length,
    avg_response_s: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
    fastest_s: times.length ? Math.round(Math.min(...times)) : null,
    by_type, by_staff: Object.entries(by_staff).map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
  };
}

// How long a cube may deep-sleep in one stretch once the café is closed. Short enough that it still
// notices sooner if the hours or a holiday are changed; long enough to make a real difference to battery.
const CLOSED_SLEEP_CAP_S = 6 * 3600;

/** What a cube should show: its own request and whether someone is on the way. */
function cubeState(device) {
  const cfg = U.getSetting('signal');
  const t = device.table_id ? get('SELECT label FROM tables WHERE id = ?', device.table_id) : null;
  const open = U.isOpenNow().open;
  if (!open) {
    // The café is shut: nobody is there to answer, so don't light up or wait on a request — and tell
    // the cube it can go to sleep instead of checking back every few seconds.
    const wait = U.secondsUntilNextOpen();
    return { table: t?.label || null, request: null, light: 'off', evening_mode: false, open: false, sleep_for_s: Math.min(wait ?? CLOSED_SLEEP_CAP_S, CLOSED_SLEEP_CAP_S) };
  }
  const r = device.table_id ? get(`SELECT id, type, claimed_by, created_at FROM service_requests WHERE table_id = ? AND status = 'open' ORDER BY created_at LIMIT 1`, device.table_id) : null;
  return {
    table: t?.label || null,
    request: r ? { id: r.id, type: r.type, acknowledged: !!r.claimed_by, late: !r.claimed_by && secondsSince(r.created_at) >= cfg.escalate_after_s } : null,
    // light: off | request (steady) | acknowledged (slow breathe) | late (pulse) | candle (evening flicker)
    light: r ? (r.claimed_by ? 'acknowledged' : secondsSince(r.created_at) >= cfg.escalate_after_s ? 'late' : 'request') : (cfg.evening_mode ? 'candle' : 'off'),
    evening_mode: !!cfg.evening_mode,
    open: true,
  };
}

// ---------- Radio hub (ESP-NOW button cubes) ----------
// The hub speaks the same JSON as the PIXBN website's hub_sync, so one hub firmware serves both:
//   in:  { cubes: [{ m: MAC, s: seconds since heard, b: battery mV }], press: [{ m: MAC, t: 'waiter' | 'bill' }] }
//   out: { cubes: { MAC: light }, poll: 3 }   light: free active ready requested seen bill test unpaired
const MAC_RE = /^[0-9A-F]{12}$/;
const FLASH_S = 10;
const battPercent = mv => (mv > 0 ? Math.max(0, Math.min(100, Math.round((mv - 3300) / 9))) : null); // 1-cell Li-ion, 3.3–4.2 V

function hubCube(hub, mac) {
  const d = get('SELECT * FROM signal_devices WHERE branch_id = ? AND mac = ? AND active = 1', hub.branch_id, mac);
  if (d) return d;
  // a new cube introduces itself: it has no key (the hub vouches for it), so store an unusable random hash
  const id = insert('signal_devices', { branch_id: hub.branch_id, kind: 'cube', name: `Cube ${mac.slice(-4)}`, mac, hub_id: hub.id,
    key_hash: hashKey(`mac:${mac}:${crypto.randomBytes(16).toString('hex')}`), face: 'rest' });
  return get('SELECT * FROM signal_devices WHERE id = ?', id);
}

/** The light a radio cube should show, by the PIXBN names the cube firmware knows. */
function hubLight(d, open) {
  if (d.ping_at && secondsSince(d.ping_at) < FLASH_S) return 'test';
  if (!d.table_id) return 'unpaired';
  if (!open) return 'free';
  const reqs = all(`SELECT type, claimed_by FROM service_requests WHERE table_id = ? AND status = 'open'`, d.table_id);
  if (reqs.length) {
    if (reqs.every(r => r.claimed_by)) return 'seen';             // someone is on the way
    return reqs.some(r => r.type === 'bill' && !r.claimed_by) ? 'bill' : 'requested';
  }
  const o = O.activeOrderForTable(d.table_id);
  if (!o) return 'free';
  const k = get(`SELECT SUM(kds_status = 'ready') AS ready, SUM(kds_status IN ('new','preparing')) AS cooking FROM order_items WHERE order_id = ?`, o.id);
  return k?.ready > 0 && !k.cooking ? 'ready' : 'active';
}

function hubSync(hub, body = {}) {
  const nowMs = Date.now();
  const macOf = m => (MAC_RE.test(m = String(m || '').toUpperCase()) ? m : null);
  const touched = new Set();
  let requests = 0;
  const open = U.isOpenNow().open;
  tx(() => {
    for (const c of (Array.isArray(body.cubes) ? body.cubes : []).slice(0, 150)) {
      const mac = c && macOf(c.m); if (!mac) continue;
      const d = hubCube(hub, mac);
      const seenIso = new Date(nowMs - Math.max(0, Math.min(600, Number(c.s) || 0)) * 1000).toISOString();
      const pct = battPercent(Number(c.b) || 0);
      run(`UPDATE signal_devices SET hub_id = ?, last_seen = CASE WHEN last_seen IS NULL OR last_seen < ? THEN ? ELSE last_seen END${pct != null ? ', battery = ?' : ''} WHERE id = ?`,
        hub.id, seenIso, seenIso, ...(pct != null ? [pct] : []), d.id);
      touched.add(d.id);
    }
  });
  for (const p of (Array.isArray(body.press) ? body.press : []).slice(0, 50)) {
    const mac = p && macOf(p.m); if (!mac) continue;
    const d = hubCube(hub, mac);
    run('UPDATE signal_devices SET hub_id = ?, pressed_at = ?, last_seen = ? WHERE id = ?', hub.id, U.nowIso(), U.nowIso(), d.id);
    touched.add(d.id);
    if (!d.table_id || !open) continue;   // not given a table yet (the press only highlights it in Cubes), or the café is shut
    const table = get('SELECT * FROM tables WHERE id = ?', d.table_id);
    if (!table) continue;
    const target = table.merged_into ? get('SELECT * FROM tables WHERE id = ?', table.merged_into) || table : table;
    createRequest({ branchId: d.branch_id, table: target, type: p.t === 'bill' ? 'bill' : 'waiter', source: 'cube', deviceId: d.id });
    U.emit('table.updated', { table_id: target.id, branch_id: d.branch_id });
    requests++;
  }
  const since = new Date(nowMs - 600e3).toISOString();
  const cubes = {};
  for (const d of all(`SELECT * FROM signal_devices WHERE branch_id = ? AND active = 1 AND mac IS NOT NULL AND last_seen > ?`, hub.branch_id, since)) {
    const t = d.table_id ? get('SELECT merged_into FROM tables WHERE id = ?', d.table_id) : null;
    cubes[d.mac] = hubLight(t?.merged_into ? { ...d, table_id: t.merged_into } : d, open);
  }
  return { cubes, poll: 3, requests, new_or_seen: touched.size };
}

function flash(deviceId) { run('UPDATE signal_devices SET ping_at = ? WHERE id = ?', U.nowIso(), deviceId); }

/** Escalate unanswered requests: first to the whole floor, then to the manager. Called by a background job. */
function escalate() {
  const cfg = U.getSetting('signal');
  const now = Date.now();
  let changed = 0;
  for (const r of all(`SELECT sr.id, sr.branch_id, sr.type, sr.created_at, sr.escalation, t.label, t.section_id FROM service_requests sr LEFT JOIN tables t ON t.id = sr.table_id
                       WHERE sr.status = 'open' AND sr.claimed_by IS NULL AND sr.escalation < 2`)) {
    const age = (now - Date.parse(r.created_at)) / 1000;
    const level = age >= cfg.manager_after_s ? 2 : age >= cfg.escalate_after_s ? 1 : 0;
    if (level <= r.escalation) continue;
    run('UPDATE service_requests SET escalation = ? WHERE id = ?', level, r.id);
    const mins = Math.floor(age / 60);
    if (level >= 1 && r.escalation < 1) U.notify({ branch_id: r.branch_id, audience: 'staff', type: 'request_late', message: `Late: ${r.label || 'A table'} · ${LABELS[r.type]} waiting ${mins} min`, ref: `request:${r.id}` });
    if (level >= 2) U.notify({ branch_id: r.branch_id, audience: 'manager', type: 'request_late', message: `${r.label || 'A table'} has waited ${mins} min for ${LABELS[r.type].toLowerCase()} and nobody has answered`, ref: `request:${r.id}` });
    Push.notifyRequest({ branchId: r.branch_id, tableLabel: r.label || 'A table', sectionId: r.section_id, label: LABELS[r.type], requestId: r.id, level, minutes: mins });
    U.emit('signal.updated', { branch_id: r.branch_id });
    changed++;
  }
  return changed;
}

module.exports = { TYPES, FACES, LABELS, hashKey, createRequest, cancelCubeRequests, claim, resolve, openRequests, floor, devices, deviceHealth, staff, stats, cubeState, escalate, todayStartIso, hubSync, hubLight, flash, battPercent };
