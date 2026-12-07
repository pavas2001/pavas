// Renders the PIXBN Plus Instagram Reels to MP4 (1080x1920, 30 fps) with a cover image each.
//   node marketing/instagram/reels.js            # all reels
//   node marketing/instagram/reels.js reel-a     # one reel
// Output: marketing/instagram/out/reels/
//
// Each reel is an HTML page. Elements animate from data attributes:
//   data-in="2.5"      time (s) the element enters
//   data-d="0.5"       enter duration
//   data-fx="up"       fade | up | down | left | right | pop | tap | grow | growy | print | move | none
//   data-out="6"       time it leaves (data-od = leave duration)
//   data-loop="shake"  shake | pulse | scan | blink   (runs after it has entered)
//   data-base="rotate(-4deg)"  a fixed transform kept under the animation
//   data-mx / data-my  offset for fx="move"
//   data-type="text"   typewriter text (starts at data-in, data-d = typing time)
//   data-k="t:v,t:v"   number that animates between values at times (data-pre / data-suf)

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const QRCode = require('qrcode');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, 'out', 'reels');
const FPS = 30;
const PHONE = '+91 92076 08672';
const SITE = 'pixberry.in';
const WA_LINK = 'https://wa.me/919207608672?text=' + encodeURIComponent("Hi, I'd like a free demo of PIXBN Plus");

const C = {
  navy: '#0e1a33', navy2: '#16264a', line: '#2a3d68', blue: '#2556e0', blueDeep: '#1f3fae',
  sky: '#93abf7', paper: '#f4f7fd', tint: '#e8eefc', ink: '#0e1a33', muted: '#5b6782',
  green: '#17a35a', red: '#e0453a', amber: '#f5b544',
};

const logo = (size, bg = '#fff', fg = C.blue) => `
<svg width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/>
<path d="M21 47V31c0-6 4-10 10-10h13" fill="none" stroke="${fg}" stroke-width="10" stroke-linecap="round"/></svg>`;

// small brand mark kept below Instagram's top bar
const mark = (dark = true) => `
<div style="position:absolute;left:90px;top:230px;display:flex;align-items:center;gap:14px;z-index:5">
  ${dark ? logo(52) : logo(52, C.navy, '#fff')}
  <div style="font-weight:800;font-size:30px;color:${dark ? '#fff' : C.ink}">PIXBN <span style="color:${dark ? C.sky : C.blue}">PLUS</span></div>
</div>`;

const css = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&family=Caveat:wght@600&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden}
body{font-family:'Plus Jakarta Sans',Inter,sans-serif;-webkit-font-smoothing:antialiased;color:#fff}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden}
section{position:absolute;inset:0;isolation:isolate}
.abs{position:absolute}
.h{font-weight:800;letter-spacing:-2px;line-height:1.05}
.cap{position:absolute;left:90px;right:90px;text-align:center;font-weight:800;font-size:58px;line-height:1.15;letter-spacing:-1px}
.chip{display:inline-block;padding:14px 26px;border-radius:16px;font-weight:700;font-size:30px}
.card{background:#fff;color:${C.ink};border-radius:30px;box-shadow:0 30px 70px rgba(0,0,0,.3)}
.kot{width:400px;background:#fffdf5;color:#111;font-family:'JetBrains Mono',monospace;padding:32px 30px}
.kot .t{text-align:center;font-weight:700;font-size:34px}
.kot .s{text-align:center;font-size:21px;margin:8px 0 16px;padding-bottom:16px;border-bottom:2px dashed #888}
.kot .r{font-size:24px;line-height:1.6;white-space:pre}
.printer{width:480px;height:46px;border-radius:14px;background:#1b2640;margin:0 auto;box-shadow:inset 0 -8px 0 #0b1224}
.slot{width:420px;margin:-6px auto 0;overflow:hidden;padding-bottom:30px}
.tap{position:absolute;width:110px;height:110px;margin:-55px 0 0 -55px;border-radius:50%;border:6px solid ${C.blue};background:rgba(37,86,224,.25);z-index:20}
.phone{position:absolute;background:#fff;border:16px solid #fff;outline:8px solid #0b1428;border-radius:56px;padding:26px 24px;box-shadow:0 40px 90px rgba(0,0,0,.4);color:${C.ink};overflow:hidden}
.item{display:flex;align-items:center;gap:18px;padding:16px 0;font-size:27px}
.item small{display:block;color:${C.muted};font-size:22px}
.thumb{width:86px;height:86px;border-radius:18px;flex:none}
.add{position:relative;margin-left:auto;width:96px;height:46px;border:3px solid ${C.blue};color:${C.blue};font-weight:800;font-size:20px;border-radius:12px;display:flex;align-items:center;justify-content:center}
.add .on{position:absolute;inset:-3px;border-radius:12px;background:${C.blue};color:#fff;display:flex;align-items:center;justify-content:center;font-size:24px}
.row{display:flex;justify-content:space-between}
.mono{font-family:'JetBrains Mono',monospace}
`;

// Shared end card, from time t0
function endCard(t0, qr, bg = C.navy) {
  return `
<section data-in="${t0}" data-fx="fade" data-d="0.4" style="background:${bg}">
  <div class="abs" style="left:0;right:0;top:300px;text-align:center" data-in="${t0 + 0.15}" data-fx="pop">${logo(150)}</div>
  <div class="abs h" style="left:90px;right:90px;top:500px;text-align:center;font-size:96px" data-in="${t0 + 0.35}">Run your whole café from <span style="color:${C.sky}">one screen.</span></div>
  <div class="abs" style="left:0;right:0;top:860px;text-align:center" data-in="${t0 + 0.7}">
    <span class="chip" style="background:${C.blue}">Free demo · 14-day free trial</span>
  </div>
  <div class="abs" style="left:0;right:0;top:990px;display:flex;justify-content:center" data-in="${t0 + 0.9}" data-fx="pop">
    <div style="background:#fff;padding:22px;border-radius:28px"><img src="${qr}" width="300" height="300" style="display:block"></div>
  </div>
  <div class="abs" style="left:0;right:0;top:1360px;text-align:center" data-in="${t0 + 1.1}">
    <div style="font-size:30px;color:#aab6d3">Scan to WhatsApp us, or call</div>
    <div style="font-size:64px;font-weight:800;margin-top:6px">${PHONE}</div>
    <div style="font-size:38px;font-weight:700;color:${C.sky};margin-top:6px">${SITE}</div>
  </div>
  <div class="abs" style="left:0;right:0;top:1580px;text-align:center;font-size:34px;font-weight:700" data-in="${t0 + 1.5}" data-loop="pulse">Comment “DEMO” 👇</div>
</section>`;
}

const tap = (t, x, y) => `<div class="tap" style="left:${x}px;top:${y}px" data-in="${t}" data-fx="tap" data-d="0.6"></div>`;

const kotHTML = (n, rows) => `<div class="kot"><div class="t">KOT ${n}</div><div class="s">Dine-in · T4 · 12:41</div><div class="r">${rows.join('\n')}</div></div>`;

// ---------- the reels ----------
function reels(qr, qrSite) {
  return {
    // A — before vs after
    'reel-a-before-after': {
      dur: 24, cover: 5.2,
      html: `
<section style="background:radial-gradient(circle at 50% 40%,#3a1d24,#160d12)" data-in="0" data-fx="none" data-out="7.4" data-od="0.2">
  ${mark()}
  <div class="cap" style="top:360px;font-size:70px"><span data-in="0.2" data-fx="none" data-type="Rush hour at a café without PIXBN 😩" data-d="1.2"></span></div>
  <div class="abs" style="left:110px;top:720px" data-in="1.5" data-fx="pop" data-base="rotate(-7deg)" data-loop="shake">
    <div style="background:#fff8dc;color:#333;font-family:Caveat,cursive;font-size:50px;line-height:1.1;padding:26px 34px;width:420px;box-shadow:0 20px 40px rgba(0,0,0,.4)">T4 – 2 chai<br>1 sandwch ??<br><s>brownie</s> no?</div>
  </div>
  <div class="abs" style="right:90px;top:690px" data-in="2.1" data-fx="pop" data-base="rotate(5deg)">
    <div style="background:#fff;color:${C.ink};font-size:40px;font-weight:800;padding:26px 32px;border-radius:30px 30px 30px 6px">“Whose order<br>is this?!” 🔥</div>
  </div>
  <div class="abs" style="left:150px;top:1120px" data-in="2.8" data-fx="pop" data-base="rotate(4deg)" data-loop="shake">
    <div style="background:#222;border-radius:24px;padding:24px;width:330px"><div class="mono" style="background:#b9c7a3;color:#222;font-size:40px;padding:18px;text-align:right;border-radius:10px">566+12%=??</div></div>
  </div>
  <div class="abs" style="right:100px;top:1140px" data-in="3.4" data-fx="pop" data-base="rotate(-4deg)" data-loop="blink">
    <span class="chip" style="background:${C.red};font-size:34px">Table 4 waiting 18 min ⏱️</span>
  </div>
  <div class="abs" style="left:0;right:0;top:1380px;text-align:center" data-in="4.0" data-fx="pop" data-loop="shake">
    <span class="chip" style="background:#3b2a33;border:3px solid #6b4a58;font-size:36px">🔔 Delivery! 🔔 Delivery! 🔔</span>
  </div>
  <div class="cap" style="top:1540px;font-size:44px;color:#f3c7cf" data-in="5.0">Sound familiar?</div>
</section>

<section style="background:${C.blue}" data-in="7.4" data-fx="fade" data-d="0.2" data-out="9.4" data-od="0.3">
  <div class="cap h" style="top:760px;font-size:120px" data-in="7.6" data-fx="pop">…and with<br>PIXBN Plus ✨</div>
</section>

<section style="background:${C.paper};color:${C.ink}" data-in="9.4" data-fx="fade" data-d="0.3" data-out="15.2" data-od="0.3">
  ${mark(false)}
  <div class="cap" style="top:350px;color:${C.ink}" data-in="9.6">Tap, tap. Sent to the kitchen.</div>
  <div class="abs card" style="left:70px;right:70px;top:520px;padding:34px;display:flex;gap:30px" data-in="9.6">
    <div style="flex:1.25;display:grid;grid-template-columns:1fr 1fr;gap:18px">
      ${[['Cappuccino', '170', '#eadfd2'], ['Paneer wrap', '199', '#f6dca8'], ['Cold coffee', '160', '#e9d8c6'], ['Walnut brownie', '140', '#dcc7b4'], ['Masala chai', '60', '#f0d9b8'], ['Veg sandwich', '150', '#dfe8c4']]
        .map(([n, p, c]) => `<div style="background:${c};border-radius:20px;padding:24px;height:190px;display:flex;flex-direction:column;justify-content:flex-end"><b style="font-size:26px">${n}</b><span style="font-size:22px;color:#555">₹${p}</span></div>`).join('')}
    </div>
    <div style="flex:1;display:flex;flex-direction:column;font-size:28px">
      <b style="font-size:30px">Table T4</b>
      <div style="color:${C.muted};font-size:21px;margin-bottom:16px">Dine-in · 2 guests</div>
      <div style="position:relative;height:42px">
        <div class="row abs" style="left:0;right:0" data-in="10.3" data-d="0.25" data-out="10.9" data-od="0.05"><span>Cappuccino ×1</span><span>170</span></div>
        <div class="row abs" style="left:0;right:0" data-in="10.9" data-fx="fade" data-d="0.1"><span>Cappuccino ×2</span><span>340</span></div>
      </div>
      <div class="row" style="height:42px" data-in="11.5" data-d="0.25"><span>Paneer wrap ×1</span><span>199</span></div>
      <div class="row" style="color:${C.muted};font-size:22px;margin-top:auto" data-in="11.5" data-fx="fade"><span>GST 5%</span><span>26.95</span></div>
      <div class="row" style="font-weight:800;font-size:34px;border-top:3px dashed #ccd;padding-top:12px;margin-top:8px"><span>Total</span><span data-k="9.6:0,10.3:170,10.9:340,11.5:566" data-pre="₹">₹0</span></div>
      <div style="position:relative;margin-top:20px;background:${C.blue};color:#fff;text-align:center;font-weight:800;padding:20px;border-radius:16px">Send KOT
        <div class="abs" style="inset:0;border-radius:16px;background:${C.green};display:flex;align-items:center;justify-content:center" data-in="12.6" data-fx="fade" data-d="0.15">Sent ✓</div>
      </div>
    </div>
  </div>
  ${tap(10.2, 216, 650)}${tap(10.8, 216, 650)}${tap(11.4, 459, 650)}${tap(12.5, 790, 1123)}
  <div class="abs" style="left:0;right:0;top:1260px" data-in="12.6" data-fx="fade" data-d="0.2">
    <div class="printer"></div>
    <div class="slot"><div data-in="12.8" data-fx="print" data-d="1.4">${kotHTML(1, ['2 × Cappuccino', '1 × Paneer wrap', '  - less spicy'])}</div></div>
  </div>
</section>

<section style="background:${C.paper};color:${C.ink}" data-in="15.2" data-fx="fade" data-d="0.3">
  ${mark(false)}
  <div class="cap" style="top:350px;color:${C.ink}" data-in="15.4">Guest scans. Money hits your bank.</div>
  <div class="abs card" style="left:190px;right:190px;top:560px;padding:50px;text-align:center" data-in="15.5" data-fx="pop">
    <div style="font-size:30px;color:${C.muted}">Bill #1042 · Table T4</div>
    <div style="font-size:92px;font-weight:800;margin:10px 0 30px">₹566</div>
    <img src="${qrSite}" width="340" height="340" style="display:block;margin:0 auto">
    <div style="font-size:30px;font-weight:700;margin-top:24px">Scan with any UPI app</div>
    <div style="font-size:20px;color:${C.muted};margin-top:6px">Sample bill</div>
  </div>
  <div class="abs" style="left:0;right:0;top:1400px;text-align:center" data-in="17.0" data-fx="pop">
    <span class="chip" style="background:${C.green};font-size:44px;padding:22px 40px">Paid ₹566 via UPI ✓</span>
  </div>
  <div class="cap" style="top:1560px;font-size:44px;color:${C.blue}" data-in="17.6">₹0 payment-gateway fees</div>
</section>

${endCard(19.0, qr)}`,
    },

    // B — scan, order, eat
    'reel-b-scan-order': {
      dur: 20, cover: 3.6,
      html: `
<section style="background:${C.navy}" data-in="0" data-fx="none">
  ${mark()}
  <div class="cap" style="top:350px"><span data-in="0.2" data-fx="none" data-type="No waiting for the menu card 📱" data-d="1.0"></span></div>
  <div class="cap" style="top:430px;font-size:36px;font-weight:600;color:#c9d3ea" data-in="1.2" data-out="4.0"><br>Guests scan the QR on the table</div>
  <div class="phone" style="left:250px;top:560px;width:580px;height:1050px;padding:0;background:#222" data-in="0.4" data-fx="up">
    <div style="position:absolute;inset:0;background:linear-gradient(#4a3b30,#2c241e)" data-in="0" data-fx="none" data-out="4.2" data-od="0.3">
      <div style="position:absolute;left:120px;top:230px;width:300px;background:#fff;border-radius:22px;padding:26px;text-align:center;color:${C.ink}">
        <div style="font-weight:800;font-size:28px;margin-bottom:12px">Table T4</div>
        <img src="${qrSite}" width="240" height="240" style="display:block;margin:0 auto">
        <div style="font-size:20px;margin-top:12px">Scan to order</div>
      </div>
      <div style="position:absolute;left:90px;top:200px;width:360px;height:480px;border:6px solid rgba(255,255,255,.9);border-radius:30px"></div>
      <div style="position:absolute;left:100px;top:210px;width:340px;height:6px;background:#5fd38d;box-shadow:0 0 20px #5fd38d" data-in="0.6" data-fx="fade" data-loop="scan" data-r="460"></div>
      <div style="position:absolute;left:0;right:0;top:760px;text-align:center" data-in="3.0" data-fx="pop"><span class="chip" style="background:${C.green};color:#fff">Table T4 found ✓</span></div>
    </div>
    <div style="position:absolute;inset:0;background:#fff;padding:34px 30px" data-in="4.0" data-fx="fade" data-d="0.3">
      <div class="row" style="align-items:center"><b style="font-size:36px">Menu</b><span class="chip" style="background:${C.tint};color:${C.blue};font-size:20px;padding:8px 14px">Table T4</span></div>
      <div style="margin:18px 0 6px;background:#e3f6e8;color:#1d7a3e;font-size:21px;font-weight:600;padding:12px 16px;border-radius:12px">📍 You're at the café: ordering is open</div>
      ${[['Cappuccino', '170', '#eadfd2', 6.6], ['Paneer wrap', '199', '#f6dca8', 5.6], ['Walnut brownie', '140', '#dcc7b4', 0], ['Cold coffee', '160', '#e9d8c6', 0]]
        .map(([n, p, c, t]) => `<div class="item"><div class="thumb" style="background:${c}"></div><div><b>${n}</b><small>₹${p}</small></div><div class="add">ADD${t ? `<div class="on" data-in="${t + 0.1}" data-fx="fade" data-d="0.12">1</div>` : ''}</div></div>`).join('')}
      <div style="position:absolute;left:30px;right:30px;bottom:34px;background:${C.blue};color:#fff;border-radius:18px;padding:24px 26px;font-weight:800;font-size:26px" class="row" data-in="5.7" data-fx="up" data-d="0.3">
        <span><span data-k="5.7:1,6.7:2" data-suf=" in cart">1 in cart</span> · <span data-k="5.7:199,6.7:369" data-pre="₹">₹199</span></span><span>Place order →</span>
      </div>
      <div style="position:absolute;inset:0;background:rgba(14,26,51,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;text-align:center;padding:40px" data-in="8.3" data-fx="fade" data-d="0.3">
        <div style="font-size:110px" data-in="8.4" data-fx="pop">✅</div>
        <div style="font-size:44px;font-weight:800;margin-top:20px">Order sent</div>
        <div style="font-size:28px;color:#c9d3ea;margin-top:10px">A waiter will confirm it in a moment</div>
      </div>
    </div>
  </div>
  ${tap(5.6, 730, 904)}${tap(6.6, 730, 784)}${tap(8.0, 680, 1525)}
  <div class="cap" style="top:1660px;font-size:38px;font-weight:600;color:#c9d3ea" data-in="4.4" data-out="7.4">See dish photos, order from your own phone</div>
  <div class="cap" style="top:1660px;font-size:38px;font-weight:600;color:#c9d3ea" data-in="7.5" data-out="10.0">No app to download</div>
</section>

<section style="background:${C.paper};color:${C.ink}" data-in="10.0" data-fx="fade" data-d="0.3">
  ${mark(false)}
  <div class="cap" style="top:350px;color:${C.ink}" data-in="10.2">A waiter confirms.<br>The kitchen gets the ticket.</div>
  <div class="abs card" style="left:150px;right:150px;top:600px;padding:44px" data-in="10.4" data-fx="pop">
    <div style="color:${C.blue};font-weight:800;letter-spacing:3px;font-size:22px">TABLE ORDERS</div>
    <div style="font-size:42px;font-weight:800;margin:12px 0 8px">Table T4 · QR order</div>
    <div style="font-size:28px;color:${C.muted}">1× Paneer wrap · 1× Cappuccino</div>
    <div style="position:relative;margin-top:30px;background:${C.blue};color:#fff;text-align:center;font-weight:800;font-size:30px;padding:24px;border-radius:18px">Confirm &amp; send to kitchen
      <div class="abs" style="inset:0;border-radius:18px;background:${C.green};display:flex;align-items:center;justify-content:center" data-in="11.8" data-fx="fade" data-d="0.15">Sent to kitchen ✓</div>
    </div>
  </div>
  ${tap(11.6, 540, 940)}
  <div class="abs" style="left:0;right:0;top:1130px" data-in="11.9" data-fx="fade" data-d="0.2">
    <div class="printer"></div>
    <div class="slot"><div data-in="12.1" data-fx="print" data-d="1.3">${kotHTML(4, ['1 × Paneer wrap', '1 × Cappuccino'])}</div></div>
  </div>
</section>

${endCard(15.0, qr)}`,
    },

    // C — location lock
    'reel-c-prank-orders': {
      dur: 18, cover: 6.0,
      html: `
<section style="background:${C.navy}" data-in="0" data-fx="none">
  ${mark()}
  <div class="cap" style="top:340px;font-size:54px" data-in="0" data-fx="none" data-out="7.2"><span data-in="0.2" data-fx="none" data-type="Someone scans your table QR… from home 🏠" data-d="1.4"></span></div>
  <div class="cap" style="top:340px;font-size:54px" data-in="7.3">Walk into the café, and ordering opens ✅</div>
  <div class="abs" style="left:70px;right:70px;top:520px;height:680px;border-radius:36px;overflow:hidden;background:#e8edf5" data-in="0.3">
    <div class="abs" style="left:-40px;right:-40px;top:300px;height:34px;background:#fff;transform:rotate(-8deg)"></div>
    <div class="abs" style="left:-40px;right:-40px;top:520px;height:28px;background:#fff;transform:rotate(6deg)"></div>
    <div class="abs" style="left:300px;top:-40px;bottom:-40px;width:30px;background:#fff;transform:rotate(10deg)"></div>
    <div class="abs" style="left:700px;top:-40px;bottom:-40px;width:26px;background:#fff;transform:rotate(-5deg)"></div>
    <div class="abs" style="left:110px;top:330px;width:340px;height:340px;margin:-170px 0 0 -170px;left:340px;top:420px;border-radius:50%;border:5px dashed ${C.blue};background:rgba(37,86,224,.14)" data-in="1.6" data-fx="pop" data-loop="pulse"></div>
    <div class="abs" style="left:340px;top:420px;transform:translate(-50%,-100%);font-size:80px" data-in="1.6" data-fx="none">📍</div>
    <div class="abs" style="left:250px;top:610px;font-weight:800;font-size:24px;color:${C.blue};background:#fff;padding:8px 14px;border-radius:10px" data-in="1.9">Your café · 100 m</div>
    <div class="abs" style="left:700px;top:90px;font-size:70px" data-in="0.8" data-fx="pop">🏠</div>
    <div class="abs" style="left:660px;top:190px;font-weight:700;font-size:22px;color:${C.ink};background:#fff;padding:6px 12px;border-radius:10px" data-in="0.9">Home · 2.4 km</div>
    <div class="abs" style="left:740px;top:250px;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:${C.red};border:8px solid #fff;box-shadow:0 6px 16px rgba(0,0,0,.3)" data-in="2.2" data-fx="pop" data-out="6.0" data-od="0.1"></div>
    <div class="abs" style="left:740px;top:250px;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:${C.green};border:8px solid #fff;box-shadow:0 6px 16px rgba(0,0,0,.3)" data-in="6.0" data-fx="move" data-d="1.4" data-mx="-360" data-my="200"></div>
  </div>
  <div class="abs card" style="left:120px;right:120px;top:1270px;padding:36px" data-in="2.6">
    <div class="row" style="align-items:center"><b style="font-size:34px">Menu · Table T4</b><span style="color:${C.muted};font-size:24px">3 items · ₹529</span></div>
    <div style="position:relative;height:96px;margin:22px 0">
      <div class="abs" style="inset:0;background:#fde8e6;color:#b3261e;font-weight:700;font-size:25px;padding:14px 20px;border-radius:14px" data-in="3.0" data-fx="fade" data-out="7.3" data-od="0.2">📍 You're 2.4 km away. Ordering opens when you're at the café.</div>
      <div class="abs" style="inset:0;background:#e3f6e8;color:#1d7a3e;font-weight:700;font-size:25px;padding:14px 20px;border-radius:14px;display:flex;align-items:center" data-in="7.4" data-fx="fade" data-d="0.2">📍 You're at the café: ordering is open</div>
    </div>
    <div style="position:relative;background:#c7cdd9;color:#fff;text-align:center;font-weight:800;font-size:30px;padding:24px;border-radius:18px">Place order 🔒
      <div class="abs" style="inset:0;border-radius:18px;background:${C.blue};display:flex;align-items:center;justify-content:center" data-in="7.4" data-fx="fade" data-d="0.2">Place order →</div>
    </div>
  </div>
  <div class="cap" style="top:1700px;font-size:38px;font-weight:600;color:#c9d3ea" data-in="3.6" data-out="7.2">They can browse. They can't order.</div>
  <div class="cap" style="top:1700px;font-size:38px;font-weight:600;color:#c9d3ea" data-in="7.8">No more prank orders. 🚫</div>
</section>

${endCard(11.5, qr)}`,
    },

    // D — day summary
    'reel-d-day-summary': {
      dur: 18, cover: 8.0,
      html: `
<section style="background:linear-gradient(#070d1c,${C.navy})" data-in="0" data-fx="none">
  ${mark()}
  <div class="abs h" style="left:0;right:0;top:420px;text-align:center;font-size:180px" data-in="0.2" data-fx="pop" data-out="4.0">🌙</div>
  <div class="abs h mono" style="left:0;right:0;top:680px;text-align:center;font-size:150px" data-in="0.5" data-out="4.0">11:02<span style="font-size:70px"> PM</span></div>
  <div class="cap" style="top:900px;font-size:56px" data-in="1.2" data-out="4.0">Shutter down. Heading home…</div>
  <div class="cap" style="top:1030px;font-size:40px;font-weight:600;color:#aab6d3" data-in="2.2" data-out="4.0">How did today go?</div>

  <div class="abs" style="left:110px;right:110px;top:380px;background:rgba(255,255,255,.95);color:${C.ink};border-radius:30px;padding:26px 30px;display:flex;gap:20px;align-items:center" data-in="4.2" data-fx="down" data-out="6.0">
    ${logo(72, C.navy, '#fff')}<div><b style="font-size:28px">WhatsApp · PIXBN Plus</b><div style="font-size:26px;color:${C.muted}">Your day summary is ready 📊</div></div>
  </div>
  <div class="abs" style="left:110px;right:110px;top:380px;background:#efeae2;border-radius:36px;padding:34px;color:${C.ink}" data-in="5.8" data-fx="up">
    <div style="font-weight:800;font-size:30px;margin-bottom:22px">PIXBN Plus</div>
    <div style="background:#fff;border-radius:6px 26px 26px 26px;padding:40px;font-size:38px;line-height:1.55">
      <b style="font-size:46px">📊 Day summary · Sat</b>
      <div class="row" style="margin-top:22px" data-in="6.4"><span>Sales</span><b data-k="6.4:0,7.6:48250" data-pre="₹">₹0</b></div>
      <div class="row" data-in="6.8"><span>Bills</span><b data-k="6.8:0,7.8:182">0</b></div>
      <div class="row" data-in="7.2"><span>Avg. bill</span><b>₹265</b></div>
      <div style="margin-top:22px" data-in="8.0">
        <div class="row" style="font-size:32px"><span>UPI 64%</span><span>Cash 36%</span></div>
        <div style="display:flex;height:26px;border-radius:13px;overflow:hidden;background:#e6e9f0;margin-top:8px">
          <div style="width:64%;background:${C.blue}" data-in="8.1" data-fx="grow" data-d="0.8"></div>
          <div style="width:36%;background:${C.amber}" data-in="8.6" data-fx="grow" data-d="0.6"></div>
        </div>
      </div>
      <div style="margin-top:22px" data-in="9.2">🏆 Top dish: <b>Cold coffee × 74</b></div>
      <div data-in="9.8">⏰ Busiest hour: <b>7–8 pm</b></div>
      <div style="color:#b3261e" data-in="10.4">⚠️ Low stock: <b>Milk (2 L left)</b></div>
      <div style="font-size:20px;color:${C.muted};margin-top:18px">Sample numbers</div>
    </div>
  </div>
  <div class="cap" style="top:1500px;font-size:46px" data-in="10.8">Know your numbers before you reach home.</div>
</section>

${endCard(12.8, qr)}`,
    },

    // E — offline billing
    'reel-e-offline': {
      dur: 17, cover: 4.6,
      html: `
<section style="background:${C.navy}" data-in="0" data-fx="none">
  ${mark()}
  <div class="cap" style="top:350px;font-size:54px" data-in="0" data-fx="none" data-out="3.0"><span data-in="0.2" data-fx="none" data-type="Saturday, 8:40 pm. Café is full…" data-d="1.0"></span></div>
  <div class="cap" style="top:350px;font-size:60px" data-in="3.1" data-out="7.0">The Wi-Fi goes down. 📶❌<br><span style="color:${C.sky}">Billing doesn't.</span></div>
  <div class="cap" style="top:350px;font-size:60px" data-in="7.1">Back online.<br><span style="color:${C.sky}">Everything syncs.</span></div>
  <div class="abs" style="left:0;right:0;top:620px;text-align:center;height:80px">
    <span class="chip abs" style="left:50%;transform:translateX(-50%);background:${C.green};font-size:34px" data-in="0.6" data-fx="fade" data-out="2.6" data-od="0.15">● Online</span>
    <span class="chip abs" style="left:50%;transform:translateX(-50%);background:${C.red};font-size:34px" data-in="2.6" data-fx="fade" data-d="0.15" data-out="7.0" data-od="0.15" data-loop="blink">● Offline mode</span>
    <span class="chip abs" style="left:50%;transform:translateX(-50%);background:${C.green};font-size:34px" data-in="7.0" data-fx="fade" data-d="0.15">● Online</span>
  </div>
  ${[['#1042', 'Table T4', '566', 3.6], ['#1043', 'Takeaway · Token 18', '240', 4.5], ['#1044', 'Table T7', '410', 5.4]].map(([n, w, a, t], i) => `
  <div class="abs card row" style="left:130px;right:130px;top:${780 + i * 175}px;padding:34px 40px;align-items:center;font-size:32px" data-in="${t}" data-fx="left">
    <div><b>Bill ${n}</b><div style="font-size:24px;color:${C.muted}">${w}</div></div>
    <div style="text-align:right"><b>₹${a}</b><div style="font-size:24px;color:${C.green};font-weight:700">Printed ✓</div></div>
  </div>`).join('')}
  <div class="abs" style="left:130px;right:130px;top:1330px;text-align:center;font-size:34px;font-weight:700;color:${C.amber}" data-in="6.0" data-out="7.4">3 bills waiting to sync</div>
  <div class="abs" style="left:130px;right:130px;top:1320px" data-in="7.4">
    <div class="row" style="font-size:30px;font-weight:700;margin-bottom:14px"><span>Syncing 3 bills…</span><span data-k="7.4:0,7.5:100" data-kd="1.5" data-suf="%">0%</span></div>
    <div style="height:22px;border-radius:11px;background:${C.navy2};overflow:hidden"><div style="height:100%;background:${C.green}" data-in="7.5" data-fx="grow" data-d="1.5"></div></div>
  </div>
  <div class="abs" style="left:0;right:0;top:1470px;text-align:center" data-in="9.2" data-fx="pop"><span class="chip" style="background:${C.green};font-size:40px">All synced ✓</span></div>
  <div class="cap" style="top:1620px;font-size:40px;color:#c9d3ea" data-in="9.6">No queue. No lost sales.</div>
</section>

${endCard(11.6, qr)}`,
    },
  };
}

// ---------- engine (runs in the page) ----------
const engine = `
const clamp=(x)=>Math.max(0,Math.min(1,x));
const eo=(p)=>1-Math.pow(1-p,3);
const back=(p)=>{const c=1.7;return 1+(c+1)*Math.pow(p-1,3)+c*Math.pow(p-1,2)};
const fmt=(v)=>Math.round(v).toLocaleString('en-IN');
window.seek=(t)=>{
  document.querySelectorAll('[data-in]').forEach(el=>{
    const d=el.dataset, tin=+d.in, dur=+(d.d||0.5), fx=d.fx||'up';
    const p=clamp((t-tin)/dur), e=eo(p);
    let op=t<tin?0:1, tr='';
    if(d.type!==undefined){ const cs=[...d.type]; el.textContent=cs.slice(0,Math.round(p*cs.length)).join(''); op=1; }
    switch(fx){
      case 'fade': op*=e; break;
      case 'up': op*=e; tr+=' translateY('+((1-e)*60)+'px)'; break;
      case 'down': op*=e; tr+=' translateY('+(-(1-e)*80)+'px)'; break;
      case 'left': op*=e; tr+=' translateX('+((1-e)*160)+'px)'; break;
      case 'right': op*=e; tr+=' translateX('+(-(1-e)*160)+'px)'; break;
      case 'pop': op*=clamp(p*3); tr+=' scale('+(0.5+0.5*back(p))+')'; break;
      case 'tap': op=(t<tin||p>=1)?0:0.9*(1-p); tr+=' scale('+(0.4+1.1*e)+')'; break;
      case 'grow': el.style.transformOrigin='left center'; tr+=' scaleX('+e+')'; op=1; break;
      case 'growy': el.style.transformOrigin='center bottom'; tr+=' scaleY('+e+')'; op=1; break;
      case 'print': tr+=' translateY('+(-(1-p)*100)+'%)'; op=t<tin?0:1; break;
      case 'move': op=t<tin?0:1; tr+=' translate('+(+d.mx*e)+'px,'+(+d.my*e)+'px)'; break;
      case 'none': break;
    }
    if(t>=tin && d.loop){
      const s=t-tin;
      if(d.loop==='shake') tr+=' translate('+(Math.sin(s*28)*4)+'px,'+(Math.cos(s*23)*3)+'px)';
      if(d.loop==='pulse') tr+=' scale('+(1+0.03*Math.sin(s*5))+')';
      if(d.loop==='blink') op*=0.65+0.35*Math.abs(Math.cos(s*4));
      if(d.loop==='scan') tr+=' translateY('+((Math.sin(s*3)*0.5+0.5)*(+d.r))+'px)';
    }
    if(d.out!==undefined){ const q=clamp((t-(+d.out))/(+(d.od||0.35))); op*=1-q; }
    el.style.opacity=op;
    el.style.transform=((d.base||'')+tr).trim()||'none';
  });
  document.querySelectorAll('[data-k]').forEach(el=>{
    const ks=el.dataset.k.split(',').map(s=>s.split(':').map(Number));
    let v=ks[0][1];
    for(let i=1;i<ks.length;i++){ const [tk,vk]=ks[i]; const pv=ks[i-1][1]; if(t>=tk) v=pv+(vk-pv)*eo(clamp((t-tk)/(+(el.dataset.kd||0.6)))); }
    el.textContent=(el.dataset.pre||'')+fmt(v)+(el.dataset.suf||'');
  });
};`;

function encode(file, dur) {
  return spawn('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-t', String(dur), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
}

async function render(browser, name, reel) {
  const pg = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await pg.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style><div id="stage">${reel.html}</div><script>${engine}</script>`, { waitUntil: 'networkidle' });
  await pg.evaluate(() => document.fonts.ready);

  if (process.env.STILLS) {
    for (const t of process.env.STILLS.split(',').map(Number)) {
      await pg.evaluate((x) => window.seek(x), t);
      await pg.screenshot({ path: path.join(process.env.STILL_DIR, `${name}-${t}.png`) });
    }
    await pg.close();
    return;
  }
  await pg.evaluate((t) => window.seek(t), reel.cover);
  await pg.screenshot({ path: path.join(OUT, name + '-cover.png') });

  const ff = encode(path.join(OUT, name + '.mp4'), reel.dur);
  const done = new Promise((res, rej) => ff.on('close', (c) => (c ? rej(new Error('ffmpeg ' + c)) : res())));
  const frames = Math.round(reel.dur * FPS);
  for (let f = 0; f < frames; f++) {
    await pg.evaluate((t) => window.seek(t), f / FPS);
    const buf = await pg.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
  await pg.close();
  console.log('✓', name, `${reel.dur}s`);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const qrOpts = { margin: 0, width: 600, color: { dark: '#0e1a33', light: '#ffffff' } };
  const all = reels(await QRCode.toDataURL(WA_LINK, qrOpts), await QRCode.toDataURL('https://' + SITE, qrOpts));
  const only = process.argv.slice(2);
  const names = Object.keys(all).filter((n) => !only.length || only.some((o) => n.startsWith(o)));
  const browser = await chromium.launch();
  const queue = [...names];
  await Promise.all([1, 2, 3].map(async () => { while (queue.length) { const n = queue.shift(); await render(browser, n, all[n]); } }));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
