'use strict';
// Signal Cube simulator: acts like a real cube so you can test without hardware.
//   npm run cube -- <device key> <face>        face: service | bill | water | order | togo | rest
//   npm run cube -- <device key> cancel        (two quick shakes)
//   npm run cube -- <device key> heartbeat [battery] [on|off]
//   npm run cube -- <hub key> board            what a counter hub would show
//   npm run cube -- <hub key> done <request id>  press the hub's button
// Set PIXBERRY_URL if the server isn't on http://localhost:3000.
const [key, action = 'heartbeat', ...rest] = process.argv.slice(2);
const base = (process.env.PIXBERRY_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
if (!key) { console.error('Usage: npm run cube -- <device key> <service|bill|water|order|togo|rest|cancel|heartbeat>'); process.exit(1); }

async function main() {
  let path = '/api/device/heartbeat', body = { battery: 80, on_coaster: true, firmware: 'sim-1.0' };
  if (action === 'cancel') path = '/api/device/cancel';
  else if (action === 'board') { path = '/api/device/board'; body = { firmware: 'sim-1.0' }; }
  else if (action === 'done') { path = `/api/device/requests/${Number(rest[0])}/done`; body = {}; }
  else if (action === 'heartbeat') body = { battery: Number(rest[0] ?? 80), on_coaster: rest[1] !== 'off', firmware: 'sim-1.0' };
  else { path = '/api/device/face'; body = { face: action, on_coaster: true }; }
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-device-key': key }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { console.error(`✗ ${res.status}: ${out.error || 'request failed'}`); process.exit(1); }
  if (action === 'board') {
    if (!out.open) return console.log('✓ hub: café closed, nothing to show');
    if (!out.requests.length) return console.log('✓ hub: no open requests');
    for (const q of out.requests) console.log(`#${q.id}  ${q.table}  ${q.label}  ${Math.floor(q.age_s / 60)}m${q.late ? '  LATE' : ''}${q.by ? `  (${q.by} on the way)` : ''}`);
    return;
  }
  if (action === 'done') return console.log(`✓ request #${out.id} ${out.status}`);
  const r = out.request;
  console.log(`✓ ${out.table || 'cube'}: light ${out.light}${r ? ` · ${r.type}${r.acknowledged ? ' (staff on the way)' : ''}${r.late ? ' · LATE' : ''}` : ''}${out.cancelled != null ? ` · cancelled ${out.cancelled}` : ''}`);
}
main().catch(e => { console.error(`✗ ${e.message}`); process.exit(1); });
