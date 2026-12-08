'use strict';
// PayPlus Soundbox simulator: acts like a real soundbox so you can try announcements without hardware.
//   npm run soundbox -- <soundbox key>          long-polls and prints each announcement (and its clips)
// Get a key from PayPlus › Setup › Pair a soundbox. Set PIXBERRY_URL if the server isn't on http://localhost:3000.
const key = process.argv[2];
const base = (process.env.PIXBERRY_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
if (!key) { console.error('Usage: npm run soundbox -- <soundbox key>'); process.exit(1); }

async function post(path, body, timeoutMs) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-device-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { status: res.status });
  return out;
}

async function main() {
  console.log(`Soundbox simulator listening on ${base} (Ctrl+C to stop)`);
  let delay = 2000;
  for (;;) {
    try {
      const r = await post('/api/payplus/device/poll', { wait: 20, firmware: 'sim-1.0', rssi: -55 }, 30000);
      delay = 2000;
      let last = 0;
      for (const a of r.announcements) {
        console.log(`🔊 [${r.language} · vol ${r.volume}] ${a.text}\n   clips: ${a.clips.join(' ')}`);
        last = a.id;
      }
      if (last) await post('/api/payplus/device/ack', { id: last }, 8000);
    } catch (e) {
      if (e.status === 401) { console.error(`✗ ${e.message}`); process.exit(1); }
      console.error(`✗ ${e.message}; retrying in ${delay / 1000}s`);
      await new Promise(r => setTimeout(r, delay));
      delay = Math.min(delay * 2, 60000);
    }
  }
}
main();
