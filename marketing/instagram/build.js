// Renders the PIXBN Plus Instagram launch kit to PNG.
//   node marketing/instagram/build.js
// Output: marketing/instagram/out/  (feed posts 1080x1350, stories 1080x1920)

const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, 'out');
const PHONE = '+91 92076 08672';
const SITE = 'pixberry.in';
const WA_LINK = 'https://wa.me/919207608672?text=' + encodeURIComponent("Hi, I'd like a free demo of PIXBN Plus");

const C = {
  navy: '#0e1a33', navy2: '#16264a', line: '#2a3d68',
  blue: '#2556e0', blueDeep: '#1f3fae', sky: '#93abf7',
  paper: '#f4f7fd', tint: '#e8eefc', ink: '#0e1a33', muted: '#5b6782', white: '#fff',
};

// ---------- shared pieces ----------
const logo = (size = 64, bg = '#fff', fg = C.blue) => `
<svg width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="${bg}"/>
  <path d="M21 47V31c0-6 4-10 10-10h13" fill="none" stroke="${fg}" stroke-width="10" stroke-linecap="round"/>
</svg>`;

const brand = (dark) => `
<div class="brand">
  ${dark ? logo(60) : logo(60, C.navy, '#fff')}
  <div>
    <div class="bname" style="color:${dark ? '#fff' : C.ink}">PIXBN <span style="color:${dark ? C.sky : C.blue}">PLUS</span></div>
    <div class="bsub" style="color:${dark ? '#aab6d3' : C.muted}">by Pixberry · Café management</div>
  </div>
</div>`;

const footer = (dark) => `
<div class="foot" style="color:${dark ? '#c9d3ea' : C.muted};border-color:${dark ? C.line : '#d6def0'}">
  <span>${SITE}</span><span>Call / WhatsApp <b style="color:${dark ? '#fff' : C.ink}">${PHONE}</b></span>
</div>`;

const icon = (d, color = C.blue) =>
  `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  chef: '<path d="M6 13a4 4 0 0 1 1-7.9A5 5 0 0 1 17 5a4 4 0 0 1 1 8v6H6z"/><path d="M6 17h12"/>',
  rupee: '<path d="M6 4h12M6 9h12M9 4c6 0 6 10 0 10H6l8 7"/>',
  bike: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-7h5l3 7M10 10l-1-3H7"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  wifiOff: '<path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.5-1.8M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 11 5"/><circle cx="12" cy="20" r="1"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
};
const check = (color) => `<span class="ck">${icon(I.check, color).replace('width="34" height="34"', 'width="30" height="30"')}</span>`;

const phoneMock = () => `
<div class="phone">
  <div class="ph-top"><b>Menu</b><span class="pill">Table T4</span></div>
  <div class="ph-geo">📍 You're at the café: ordering is open</div>
  ${[['Cappuccino', '170', '#eadfd2'], ['Paneer wrap', '199', '#f6dca8'], ['Walnut brownie', '140', '#dcc7b4'], ['Cold coffee', '160', '#e9d8c6']]
    .map(([n, p, c], i) => `<div class="ph-item"><div class="ph-img" style="background:${c}"></div><div><b>${n}</b><br><span>₹${p}</span></div><div class="add${i === 1 ? ' on' : ''}">${i === 1 ? '1' : 'ADD'}</div></div>`).join('')}
  <div class="ph-bar"><span>1 item · ₹199</span><span>Place order →</span></div>
</div>`;

const kot = (n = 2, rows = ['1 × Paneer wrap', '  - less spicy', '2 × Cappuccino']) => `
<div class="kot">
  <div class="kot-h">KOT ${n}</div>
  <div class="kot-s">Dine-in · T4 · 12:41</div>
  <div class="kot-r">${rows.map((r) => `<div>${r.replace(/ /g, '&nbsp;')}</div>`).join('')}</div>
</div>`;

const css = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px}
body{font-family:'Plus Jakarta Sans',Inter,sans-serif;-webkit-font-smoothing:antialiased}
.slide{position:relative;width:1080px;overflow:hidden;padding:80px 84px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:18px}
.bname{font-weight:800;font-size:34px;letter-spacing:.5px;line-height:1}
.bsub{font-size:21px;margin-top:6px}
.tag{display:inline-block;font-weight:700;letter-spacing:3px;font-size:22px;text-transform:uppercase}
h1{font-weight:800;letter-spacing:-2.5px;line-height:1.02}
.lead{font-size:34px;line-height:1.45}
.foot{margin-top:auto;padding-top:28px;border-top:2px solid;display:flex;justify-content:space-between;font-size:24px;font-weight:500}
.chip{display:inline-block;padding:12px 22px;border-radius:12px;font-weight:600;font-size:24px}
.ck{display:inline-flex;width:46px;height:46px;border-radius:12px;align-items:center;justify-content:center;flex:none}
.phone{width:420px;background:#fff;border:14px solid #fff;outline:6px solid #0b1428;border-radius:44px;padding:20px 18px;box-shadow:0 40px 80px rgba(0,0,0,.35);color:${C.ink}}
.ph-top{display:flex;justify-content:space-between;align-items:center;font-size:26px}
.pill{background:${C.tint};color:${C.blue};font-size:16px;font-weight:700;padding:5px 12px;border-radius:20px}
.ph-geo{margin:14px 0;background:#e3f6e8;color:#1d7a3e;font-size:15px;font-weight:600;padding:8px 12px;border-radius:10px}
.ph-item{display:flex;align-items:center;gap:14px;padding:12px 0;font-size:19px}
.ph-item span{color:${C.muted};font-size:16px}
.ph-img{width:62px;height:62px;border-radius:14px;flex:none}
.add{margin-left:auto;border:2px solid ${C.blue};color:${C.blue};font-weight:800;font-size:14px;padding:5px 12px;border-radius:9px}
.add.on{background:${C.blue};color:#fff}
.ph-bar{margin-top:14px;background:${C.blue};color:#fff;border-radius:14px;padding:16px 18px;display:flex;justify-content:space-between;font-size:17px;font-weight:700}
.kot{width:330px;background:#fffdf5;color:#111;font-family:'JetBrains Mono',monospace;padding:28px 26px;box-shadow:0 30px 60px rgba(0,0,0,.3)}
.kot-h{text-align:center;font-weight:700;font-size:28px}
.kot-s{text-align:center;font-size:17px;margin:8px 0 14px;padding-bottom:14px;border-bottom:2px dashed #888}
.kot-r{font-size:19px;line-height:1.6}
.card{background:#fff;border:2px solid #dfe6f5;border-radius:26px;padding:32px}
.ic{width:66px;height:66px;border-radius:16px;background:${C.tint};display:flex;align-items:center;justify-content:center;margin-bottom:22px}
.card h3{font-size:31px;font-weight:700;margin-bottom:10px;color:${C.ink}}
.card p{font-size:23px;line-height:1.45;color:${C.muted}}
.big{font-weight:800;letter-spacing:-2px}
.num{display:inline-flex;width:54px;height:54px;border-radius:50%;background:${C.blue};color:#fff;font-weight:800;font-size:26px;align-items:center;justify-content:center;flex:none}
.swipe{position:absolute;right:84px;bottom:150px;font-weight:700;font-size:24px}
`;

const page = (bg, color, inner, h = 1350, extra = '') =>
  `<div class="slide" style="height:${h}px;background:${bg};color:${color};${extra}">${inner}</div>`;

// ---------- the posts ----------
function slides(qr, qrSite) {
  const D = (inner, h) => page(C.navy, '#fff', inner, h);
  const L = (inner, h) => page(C.paper, C.ink, inner, h);
  const B = (inner, h) => page(`linear-gradient(160deg,${C.blue},${C.blueDeep})`, '#fff', inner, h);

  const feed = {
    // 01 — Launch / hero
    'post-01-launch': D(`
      ${brand(true)}
      <div style="margin-top:70px"><span class="chip" style="background:${C.blue};color:#fff">Now live · Version 4.5</span></div>
      <h1 style="font-size:124px;margin-top:60px">Run your whole café from <span style="color:${C.sky}">one screen.</span></h1>
      <p class="lead" style="margin-top:44px;color:#c9d3ea;max-width:880px;font-size:38px">Billing, QR table ordering, kitchen tickets, UPI, stock and reports. On your phone, tablet or PC.</p>
      <div style="display:flex;gap:14px;margin-top:60px;flex-wrap:wrap">
        ${['Works in any browser', 'GST-ready bills', 'Made for India'].map((t) => `<span class="chip" style="background:${C.navy2};color:#dfe6fb;border:2px solid ${C.line}">${t}</span>`).join('')}
      </div>
      ${footer(true)}`),

    // 02 — QR ordering
    'post-02-qr-ordering': L(`
      ${brand(false)}
      <div style="display:flex;gap:40px;margin-top:60px;align-items:flex-start">
        <div style="flex:1">
          <span class="tag" style="color:${C.blue}">QR table ordering</span>
          <h1 style="font-size:84px;margin-top:22px">Guests order from their own phone.</h1>
          <p class="lead" style="margin-top:28px;color:${C.muted};font-size:30px">Scan the table QR, see dish photos, place the order. A waiter confirms before it reaches the kitchen.</p>
        </div>
      </div>
      <div style="position:absolute;right:84px;bottom:170px">${phoneMock()}</div>
      <div style="position:absolute;left:84px;bottom:200px;display:flex;flex-direction:column;gap:18px">
        ${['No app to download', 'Photos sell more', 'Fewer order mistakes'].map((t) => `<div style="display:flex;gap:14px;align-items:center;font-size:28px;font-weight:600">${check(C.blue).replace('class="ck"', `class="ck" style="background:${C.tint}"`)}${t}</div>`).join('')}
      </div>
      ${footer(false)}`),

    // 03 — Location-locked QR
    'post-03-location-lock': D(`
      ${brand(true)}
      <span class="tag" style="color:${C.sky};margin-top:80px">Location-locked QR</span>
      <h1 style="font-size:120px;margin-top:24px">No prank orders from home.</h1>
      <p class="lead" style="margin-top:34px;color:#c9d3ea">Anyone can browse your menu. Orders are accepted only from inside your café's radius.</p>
      <div style="margin:60px auto 0;position:relative;width:420px;height:420px">
        <div style="position:absolute;inset:0;border-radius:50%;border:3px dashed ${C.sky};background:rgba(147,171,247,.08)"></div>
        <div style="position:absolute;inset:110px;border-radius:50%;background:rgba(37,86,224,.35)"></div>
        <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-60%)">${icon(I.pin, '#fff').replace(/34/g, '90')}</div>
        <div style="position:absolute;left:50%;bottom:-20px;transform:translateX(-50%);background:${C.blue};padding:10px 22px;border-radius:12px;font-weight:700;font-size:24px;white-space:nowrap">Your café · 100 m</div>
      </div>
      ${footer(true)}`),

    // 04 — Kitchen KOT
    'post-04-kitchen-kot': B(`
      ${brand(true)}
      <span class="tag" style="color:#cfdbff;margin-top:70px">Kitchen screen &amp; KOT</span>
      <h1 style="font-size:96px;margin-top:22px">Every ticket to the right printer.</h1>
      <p class="lead" style="margin-top:28px;color:#dde6ff;font-size:31px;max-width:820px">Each kitchen section gets its own KOT. Removed items print a cancel ticket. Late tickets turn red.</p>
      <div style="display:flex;gap:34px;margin-top:56px;justify-content:center">
        <div style="transform:rotate(-4deg)">${kot(2)}</div>
        <div style="transform:rotate(3deg)">${kot(3, ['1 × Walnut brownie', '1 × Cold coffee', '  - no sugar'])}</div>
      </div>
      ${footer(true).replace(C.line, 'rgba(255,255,255,.3)')}`),

    // 05 — UPI no fees
    'post-05-upi': L(`
      ${brand(false)}
      <span class="tag" style="color:${C.blue};margin-top:70px">UPI payments</span>
      <h1 style="font-size:108px;margin-top:22px">₹0 gateway fees on UPI.</h1>
      <p class="lead" style="margin-top:28px;color:${C.muted}">Every bill shows a scan-to-pay QR with the exact amount filled in. Money goes straight to your bank.</p>
      <div style="display:flex;gap:30px;margin-top:60px;align-items:center">
        <div class="card" style="flex:1;font-family:'JetBrains Mono',monospace;font-size:22px;line-height:1.75">
          <div style="display:flex;justify-content:space-between"><span>Paneer wrap</span><span>199.00</span></div>
          <div style="display:flex;justify-content:space-between"><span>Cappuccino × 2</span><span>340.00</span></div>
          <div style="display:flex;justify-content:space-between;color:${C.muted}"><span>CGST 2.5%</span><span>13.48</span></div>
          <div style="display:flex;justify-content:space-between;color:${C.muted}"><span>SGST 2.5%</span><span>13.48</span></div>
          <div style="display:flex;justify-content:space-between;font-weight:700;border-top:2px dashed #bbb;margin-top:8px;padding-top:8px;font-size:26px"><span>Total</span><span>₹566</span></div>
        </div>
        <div class="card" style="text-align:center;padding:26px">
          <img src="${qrSite}" width="230" height="230" style="display:block">
          <div style="font-weight:700;font-size:24px;margin-top:14px">Pay ₹566 by UPI</div><div style="font-size:17px;color:${C.muted};margin-top:4px">Sample bill</div>
        </div>
      </div>
      ${footer(false)}`),

    // 06 — Offline billing
    'post-06-offline': D(`
      ${brand(true)}
      <div style="margin-top:90px" class="ic">${icon(I.wifiOff)}</div>
      <h1 style="font-size:124px;margin-top:10px">Internet down?<br><span style="color:${C.sky}">Billing isn't.</span></h1>
      <p class="lead" style="margin-top:40px;color:#c9d3ea">Bills keep printing when the Wi-Fi drops, and everything syncs the moment you're back online.</p>
      <p class="lead" style="margin-top:24px;color:#fff;font-weight:700">No queue at the counter. No lost sales.</p>
      <div style="margin-top:60px;background:${C.navy2};border:2px solid ${C.line};border-radius:26px;padding:30px 34px;display:flex;flex-direction:column;gap:18px">
        <div style="display:flex;justify-content:space-between;font-size:28px;font-weight:700"><span>⚠️ Offline mode</span><span style="color:#f5b544">3 bills waiting</span></div>
        ${['Bill #1042 · ₹566 · printed', 'Bill #1043 · ₹240 · printed', 'Bill #1044 · ₹410 · printed'].map((t) => `<div style="font-size:25px;color:#c9d3ea;display:flex;justify-content:space-between"><span>${t}</span><span style="color:#5fd38d">✓</span></div>`).join('')}
      </div>
      ${footer(true)}`),

    // 07 — Swiggy & Zomato
    'post-07-online-orders': L(`
      ${brand(false)}
      <span class="tag" style="color:${C.blue};margin-top:70px">Swiggy &amp; Zomato</span>
      <h1 style="font-size:100px;margin-top:22px">Dine-in, takeaway and delivery. One screen.</h1>
      <p class="lead" style="margin-top:28px;color:${C.muted}">Online orders land next to your counter orders, and platform commission shows up in your reports.</p>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:56px">
        ${[['Dine-in', 'T4 · ₹566', C.blue], ['Takeaway', 'Token 18 · ₹240', '#0f9d6b'], ['Delivery', 'Online · ₹410', '#e2552c']]
          .map(([a, b, c]) => `<div class="card" style="border-top:12px solid ${c};min-height:330px;display:flex;flex-direction:column"><h3 style="font-size:36px">${a}</h3><p style="font-size:26px">${b}</p><div style="margin-top:auto;background:${c};color:#fff;border-radius:12px;padding:12px;text-align:center;font-weight:700;font-size:22px">Print KOT</div></div>`).join('')}
      </div>
      ${footer(false)}`),

    // 08 — Stock & reports
    'post-08-numbers': B(`
      ${brand(true)}
      <span class="tag" style="color:#cfdbff;margin-top:70px">Stock · Reports · GST</span>
      <h1 style="font-size:104px;margin-top:22px">Know your numbers every day.</h1>
      <div style="display:flex;flex-direction:column;gap:40px;margin-top:70px">
        ${[
          ['Every sale takes its ingredients off stock', 'Low-stock alerts before you run out'],
          ['Sales by day, dish and hour', 'Profit by dish, and your busiest hours'],
          ['CGST/SGST split + CSV for your accountant', 'Invoice numbers by financial year'],
          ['Day summary on WhatsApp', 'The owner gets the day\'s sales in one message'],
        ].map(([a, b]) => `<div style="display:flex;gap:20px;align-items:flex-start">${check('#fff').replace('class="ck"', 'class="ck" style="background:rgba(255,255,255,.16)"')}<div><div style="font-size:35px;font-weight:700">${a}</div><div style="font-size:28px;color:#d6e0ff;margin-top:6px">${b}</div></div></div>`).join('')}
      </div>
      ${footer(true).replace(C.line, 'rgba(255,255,255,.3)')}`),

    // 09 — Demo CTA
    'post-09-book-demo': D(`
      ${brand(true)}
      <h1 style="font-size:118px;margin-top:80px">Book a free demo today.</h1>
      <p class="lead" style="margin-top:30px;color:#c9d3ea">For cafés, restaurants, bakeries and cloud kitchens. 14-day free trial.</p>
      <div style="display:flex;gap:40px;align-items:center;margin-top:60px">
        <div style="background:#fff;padding:18px;border-radius:24px"><img src="${qr}" width="260" height="260" style="display:block"></div>
        <div>
          <div style="font-size:26px;color:#aab6d3">Scan to WhatsApp us</div>
          <div style="font-size:50px;font-weight:800;margin-top:8px">${PHONE}</div>
          <div style="font-size:32px;color:${C.sky};font-weight:700;margin-top:12px">${SITE}</div>
        </div>
      </div>
      ${footer(true)}`),
  };

  // ---------- carousel: everything your café needs ----------
  const feats = [
    [I.pos, 'Fast POS billing', 'Dine-in, takeaway, delivery and quick bills in seconds.'],
    [I.qr, 'QR table ordering', 'Guests order from their phone. A waiter confirms it.'],
    [I.pin, 'Location-locked QR', 'Orders only from inside your café\'s radius.'],
    [I.chef, 'Kitchen screen & KOT', 'Tickets to each section\'s printer. Late ones turn red.'],
    [I.rupee, 'UPI payments', 'Exact-amount QR. Money goes straight to your bank.'],
    [I.bike, 'Swiggy & Zomato', 'Online orders on the same screen.'],
    [I.grid, 'Tables & bookings', 'Free, occupied, food ready and reservations on the map.'],
    [I.bell, 'Table call buttons', 'Guests press to call a waiter or ask for the bill.'],
    [I.box, 'Stock & recipes', 'Each sale takes its ingredients off stock.'],
    [I.users, 'Customers & Khata', 'Loyalty points, WhatsApp bills, credit for regulars.'],
    [I.chart, 'Reports & GST', 'Sales, profit by dish, CGST/SGST and a CSV export.'],
    [I.shield, 'Staff roles', 'Logins per role, discount limits, a log of every change.'],
  ];
  const carousel = {
    'carousel-1-cover': D(`
      ${brand(true)}
      <span class="tag" style="color:${C.sky};margin-top:110px">12 tools · 1 app</span>
      <h1 style="font-size:138px;margin-top:24px">Everything your café needs.</h1>
      <p class="lead" style="margin-top:34px;color:#c9d3ea">Stop juggling a billing machine, a notebook, three tablets and a calculator.</p>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:18px;margin-top:70px">${feats.map(([ic]) => `<div style="height:110px;border-radius:22px;background:${C.navy2};border:2px solid ${C.line};display:flex;align-items:center;justify-content:center">${icon(ic, C.sky).replace(/34/g, '48')}</div>`).join('')}</div>
      <div class="swipe" style="color:${C.sky}">Swipe →</div>
      ${footer(true)}`),
  };
  for (let s = 0; s < 3; s++) {
    const four = feats.slice(s * 4, s * 4 + 4);
    carousel[`carousel-${s + 2}-features`] = L(`
      ${brand(false)}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:56px">
        ${four.map(([ic, h, p]) => `<div class="card" style="min-height:470px;padding:38px"><div class="ic" style="width:84px;height:84px">${icon(ic).replace(/34/g, '44')}</div><h3 style="font-size:38px">${h}</h3><p style="font-size:29px">${p}</p></div>`).join('')}
      </div>
      <div class="swipe" style="color:${C.blue};bottom:150px">${s + 1}/3 →</div>
      ${footer(false)}`);
  }
  carousel['carousel-5-cta'] = B(`
    ${brand(true)}
    <h1 style="font-size:96px;margin-top:50px">Why cafés choose PIXBN Plus</h1>
    <div style="display:flex;flex-direction:column;gap:26px;margin-top:46px">
      ${['Runs in any browser, plus Android and Windows apps', 'No payment-gateway fees on UPI', 'Your data stays on your own website', 'Keeps billing when the internet drops', 'Bring your menu over from Excel in minutes', 'Simple yearly plan, 14-day free trial']
        .map((t) => `<div style="display:flex;gap:18px;align-items:center;font-size:36px;font-weight:600">${check('#fff').replace('class="ck"', 'class="ck" style="background:rgba(255,255,255,.16)"')}${t}</div>`).join('')}
    </div>
    <div style="margin-top:50px;font-size:36px;font-weight:800;background:#fff;color:${C.blue};padding:22px 30px;border-radius:18px;align-self:flex-start">DM "DEMO" to book a free walkthrough</div>
    ${footer(true).replace(C.line, 'rgba(255,255,255,.3)')}`);

  // ---------- stories 1080x1920 ----------
  const S = 1920;
  const stories = {
    'story-1-launch': page(C.navy, '#fff', `
      ${brand(true)}
      <span class="chip" style="background:${C.blue};color:#fff;margin-top:140px;align-self:flex-start">Introducing</span>
      <h1 style="font-size:132px;margin-top:40px">Run your whole café from <span style="color:${C.sky}">one screen.</span></h1>
      <div style="margin:150px auto 0;transform:scale(1.35)">${phoneMock()}</div>
      <div style="margin-top:auto;text-align:center;font-size:30px;color:#c9d3ea">Tap the link to book a free demo ↑</div>`, S),
    'story-2-poll': page(C.paper, C.ink, `
      ${brand(false)}
      <h1 style="font-size:120px;margin-top:220px">Still writing KOTs by hand?</h1>
      <p class="lead" style="margin-top:40px;color:${C.muted}">Add a poll sticker here: “Yes, every day” / “We use software”.</p>
      <div style="margin:200px auto 0;transform:rotate(-3deg) scale(1.7)">${kot(7, ['2 × Masala chai', '1 × Veg sandwich', '  - extra cheese', '1 × Brownie'])}</div>
      <div style="margin-top:auto;text-align:center;font-size:30px;color:${C.muted}">PIXBN Plus prints them for you, to the right kitchen printer.</div>`, S),
    'story-3-demo': page(`linear-gradient(170deg,${C.blue},${C.navy})`, '#fff', `
      ${brand(true)}
      <h1 style="font-size:140px;margin-top:220px">Free demo.<br>14-day trial.</h1>
      <p class="lead" style="margin-top:40px;color:#dde6ff">Cafés · restaurants · bakeries · cloud kitchens</p>
      <div style="margin:110px auto 0;background:#fff;padding:26px;border-radius:30px"><img src="${qr}" width="380" height="380" style="display:block"></div>
      <div style="text-align:center;margin-top:34px;font-size:32px;color:#dde6ff">Scan to WhatsApp us</div>
      <div style="margin-top:auto;text-align:center;font-size:52px;font-weight:800">${PHONE}</div>`, S),
  };

  return { feed, carousel, stories };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const qr = await QRCode.toDataURL(WA_LINK, { margin: 0, width: 600, color: { dark: '#0e1a33', light: '#ffffff' } });
  const qrSite = await QRCode.toDataURL('https://' + SITE, { margin: 0, width: 460, color: { dark: '#0e1a33', light: '#ffffff' } });
  const all = slides(qr, qrSite);
  const browser = await chromium.launch();
  const pg = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  for (const group of Object.values(all)) {
    for (const [name, html] of Object.entries(group)) {
      const h = name.startsWith('story') ? 1920 : 1350;
      await pg.setViewportSize({ width: 1080, height: h });
      await pg.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style>${html}`, { waitUntil: 'networkidle' });
      await pg.evaluate(() => document.fonts.ready);
      await pg.screenshot({ path: path.join(OUT, name + '.png'), clip: { x: 0, y: 0, width: 1080, height: h } });
      console.log('✓', name);
    }
  }
  await browser.close();
})();
