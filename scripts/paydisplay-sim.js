'use strict';
// Pay Display simulator: behaves like the ESP32 screen, in your terminal. Scan the QR with a UPI app to try it.
//   npm run paydisplay -- <device key>            keep watching (Ctrl+C to stop)
//   npm run paydisplay -- <device key> --once     show what's on the screen now and exit
// Set PIXBERRY_URL if the server isn't on http://localhost:3000.
const [key, flag] = process.argv.slice(2);
const base = (process.env.PIXBERRY_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
if (!key) { console.error('Usage: npm run paydisplay -- <device key> [--once]'); process.exit(1); }

// Draw the module grid exactly as the firmware reads it: row by row, 8 cells per byte, MSB first.
function drawQr({ size, bits }) {
  const b = Buffer.from(bits, 'hex');
  const dark = (x, y) => x >= 0 && y >= 0 && x < size && y < size && !!(b[(y * size + x) >> 3] & (0x80 >> ((y * size + x) & 7)));
  const lines = [];
  for (let y = -2; y < size + 2; y += 2) {      // two rows per character line, with a light border
    let s = '';
    for (let x = -2; x < size + 2; x++) {
      const top = dark(x, y), bot = dark(x, y + 1);
      s += top && bot ? ' ' : top ? '▄' : bot ? '▀' : '█'; // inverted: light cells are drawn, so it scans on dark terminals
    }
    lines.push(s);
  }
  return lines.join('\n');
}

function render(st) {
  console.clear();
  console.log(`── ${st.cafe} ── [${st.screen}]`);
  if (st.title) console.log(st.title);
  if (st.amount_text && st.screen === 'bill') console.log(`Amount: ${st.amount_text}`);
  if (st.subtitle) console.log(st.subtitle);
  if (st.message) console.log(st.message);
  if (st.qr) console.log('\n' + drawQr(st.qr) + '\n');
  if (st.screen === 'paid') console.log('\n   ✓  PAID\n');
  if (st.uri) console.log(st.uri);
}

async function main() {
  let v = '';
  for (;;) {
    const res = await fetch(`${base}/api/device/pay?v=${encodeURIComponent(v)}&wait=${flag === '--once' ? 0 : 25}&fw=sim-1.0`, { headers: { 'x-device-key': key } });
    const st = await res.json().catch(() => ({}));
    if (!res.ok) { console.error(`✗ ${res.status}: ${st.error || 'request failed'}`); process.exit(1); }
    if (st.v !== v) render(st);
    v = st.v;
    if (flag === '--once') return;
  }
}
main().catch(e => { console.error(`✗ ${e.message}`); process.exit(1); });
