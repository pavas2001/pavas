// Records the PIXBN Plus walkthrough from the real running PHP app (Bloom Café demo).
// node record.js <outdir>        DRY=1 -> no screencast, PNG snapshots at checkpoints instead
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const OUT = path.resolve(process.argv[2] || 'take'); const DRY = !!process.env.DRY;
const SCR = process.env.PIXBN_DEMO_DIR || '/tmp/claude-0/s/688639698426/scratchpad'; // holds mysql/, pixbn-demo.sql
const SOCK = SCR + '/mysql/run/my.sock';
const BASE = 'http://127.0.0.1:8088/';
const sql = (s) => execFileSync('mariadb', ['-uroot', '--default-character-set=utf8mb4', '--socket=' + SOCK, 'pixbn', '-N', '-e', s]).toString().trim();
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT + '/f', { recursive: true });

// ---------- fresh demo data for each take ----------
execFileSync('bash', ['-c', `mariadb -uroot --socket=${SOCK} pixbn < ${SCR}/pixbn-demo.sql`]);
const ID = Object.fromEntries(sql('select name,id from pb_items').split('\n').map((l) => { const [n, i] = l.split('\t'); return [n, +i]; }));
const T2 = sql("select token from pb_tables where label='T2'");

let cookie = '', csrf = '';
async function api(a, body) {
  const opt = { method: body ? 'POST' : 'GET', headers: { cookie, 'x-csrf': csrf } };
  if (body) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(BASE + 'api.php?a=' + a, opt); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(a + ' ' + JSON.stringify(j).slice(0, 200)); return j;
}

const events = []; let t0 = 0;
const now = () => Date.now() / 1000;
const ev = (type, extra = {}) => events.push({ t: now(), type, ...extra });

(async () => {
  // a few live orders so the kitchen and token screens have something going on
  await api('login', { username: 'admin', password: 'Admin12345' }); csrf = (await api('me')).csrf;
  const mk = async (b) => (await api('pos_order', b)).order || {};
  await mk({ kind: 'dine_in', table: 'T7', items: [{ id: ID['Café latte'], qty: 2 }, { id: ID['Avocado toast'], qty: 1 }] });
  await mk({ kind: 'takeaway', customer: 'Rahul', items: [{ id: ID['Cold brew'], qty: 1 }, { id: ID['Classic club sandwich'], qty: 1 }] });
  await mk({ kind: 'takeaway', customer: 'Meera', items: [{ id: ID['Iced Spanish latte'], qty: 2 }] });
  await mk({ kind: 'online', platform: 'Swiggy', customer: 'Swiggy #4821', items: [{ id: ID['Chicken pesto bowl'], qty: 1 }, { id: ID['Chocolate milkshake'], qty: 1 }] });
  sql("update pb_orders set created_at = created_at - interval 4 minute where status='new'");
  sql(`update pb_orders set kots=replace(kots,'"s":"new"','"s":"served"') where status='served'`);

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, timezoneId: 'Asia/Kolkata', locale: 'en-IN',
    geolocation: { latitude: 12.97168, longitude: 77.64098, accuracy: 9 }, permissions: ['geolocation'], colorScheme: 'light' });
  await ctx.addInitScript({ path: __dirname + '/overlay.js' });
  // recording only: hide the trial banner (the demo runs on the free trial)
  await ctx.addInitScript(() => { if (window.top === window) addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#licBanner{display:none!important}'; document.head.appendChild(s); }); });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 160)));
  const O = (fn, ...a) => p.evaluate(([f, a]) => window.__ov[f](...a), [fn, a]);
  const W = (s) => p.waitForTimeout(s * 1000);
  let snapN = 0;
  const snap = async (name) => { if (DRY) await p.screenshot({ path: `${OUT}/${String(++snapN).padStart(2, '0')}-${name}.png` }); };

  // ---------- recording ----------
  const frames = []; let cdp, writing = Promise.resolve();
  async function startRec() {
    t0 = now(); if (DRY) return;
    cdp = await ctx.newCDPSession(p);
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const i = frames.length; frames.push(metadata.timestamp);
      writing = writing.then(() => fs.promises.writeFile(`${OUT}/f/${i}.jpg`, Buffer.from(data, 'base64')));
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  }
  // keep a frame coming even when nothing moves (screencast only sends on change)
  const tick = setInterval(() => p.evaluate(() => { const h = document.getElementById('__ovhost'); if (h) h.style.opacity = h.style.opacity === '0.999' ? '1' : '0.999'; }).catch(() => {}), 60);

  // ---------- helpers ----------
  async function box(sel, frame) {
    const loc = (frame || p).locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 8000 });
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const bb = await loc.boundingBox(); return { loc, x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, bb };
  }
  async function move(x, y, ms = 650) { await O('cursor', x, y, ms); await W(ms / 1000 + 0.08); }
  async function click(sel, { frame, ms = 650, after = 0.5, dy = 0, dx = 0 } = {}) {
    const { x, y } = await box(sel, frame); await move(x + dx, y + dy, ms);
    await O('ripple', x + dx, y + dy); ev('click'); await p.mouse.click(x + dx, y + dy); await W(after);
  }
  async function type(sel, text, { frame, delay = 55 } = {}) {
    await click(sel, { frame, after: 0.15 });
    for (const ch of text) { await p.keyboard.type(ch); if (ch !== ' ') ev('key'); await W(delay / 1000 * (0.7 + Math.random() * 0.6)); }
  }
  async function nav(view, after = 1.2) { await click('#menuBtn', { after: 0.55, ms: 500 }); await click(`#nav a[data-v="${view}"]`, { after: 0, ms: 550 }); ev('swoosh'); await W(0.15); await p.evaluate(() => scrollTo(0, 0)); await W(after); }
  async function scroll(dy, steps = 30, sel) {
    if (sel) { const { x, y } = await box(sel); await move(x, y, 500); }
    for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, dy / steps); await W(0.016); }
  }
  let chap = 0;
  const cap = async (t, s, dur) => { chap++; await O('cap', String(chap).padStart(2, '0'), t, s, dur); ev('cap'); };

  // ================= 0. intro
  await p.goto(BASE + 'admin.php'); await p.waitForSelector('#lu'); await W(0.6);
  await O('card', 'intro'); await W(0.3);
  await startRec(); ev('intro'); await W(6.2); await snap('intro');
  await O('card', null); ev('swoosh'); await W(0.9);

  // ================= 1. sign in
  await cap('Sign in', 'Every staff member gets their own login and role: owner, manager, cashier, waiter or kitchen.', 7);
  await type('#lu', 'admin'); await type('#lp', 'Admin12345', { delay: 45 }); await snap('login');
  await click('.login-go', { after: 2.2 }); ev('chime');

  // ================= 2. home
  await cap('Home: today at a glance', 'Sales, orders, best sellers and payment mix, live through the day.', 11);
  await snap('home'); await W(2.5);
  await scroll(520, 70, '#view'); await W(2.2); await snap('home2');
  await scroll(-520, 50); await W(1.5);
  const waSum = await p.$('#waSum');
  if (waSum && await waSum.isVisible()) { const { x, y } = await box('#waSum'); await move(x, y); await W(1.4); }

  // ================= 3. POS
  await nav('pos', 1.2);
  await cap('Take an order in seconds', 'Tap dishes, pick the table, add a kitchen note. Sold-out dishes lock themselves.', 22);
  await snap('pos');
  const tile = (n) => `#view button.tile:has-text("${n}")`;
  await click(tile('Cappuccino'), { after: 0.35 }); ev('pop');
  await click(tile('Cappuccino'), { ms: 250, after: 0.35 }); ev('pop');
  await click(tile('Paneer tikka sandwich'), { after: 0.35 }); ev('pop');
  await click(tile('Walnut brownie'), { after: 0.5 }); ev('pop');
  { const { x, y } = await box(tile('Tiramisu jar')); await move(x, y); await W(1.0); }
  { const { x, y } = await box('#ptable'); await move(x, y); ev('click'); await O('ripple', x, y); await p.selectOption('#ptable', 'T4'); await W(0.6); }
  await type('#pnote', 'Less sugar in one cappuccino'); await W(0.5); await snap('pos-cart');
  await click('#kotBtn', { after: 1.6 }); ev('success'); await snap('pos-kot');

  // ================= 4. kitchen
  await nav('kitchen', 1.4);
  await cap('Kitchen screen (KDS)', 'Every round is a ticket. Tickets turn red when they wait too long. No paper, no shouting.', 15);
  await snap('kitchen'); await W(1.5);
  const tk = (where, btn) => `#kb .ticket:has(.where:has-text("${where}")) button.btn.primary:has-text("${btn}")`;
  await click(tk('T4', 'Start'), { after: 1.4 }); ev('pop');
  await click(tk('T4', 'Ready'), { after: 1.2 }); ev('ding');
  await click(`#kb .ticket:has-text("Rahul") button.btn.primary:has-text("Start")`, { after: 1.0 }); ev('pop');
  await click(`#kb .ticket:has-text("Rahul") button.btn.primary:has-text("Ready")`, { after: 1.4 }); ev('ding');
  await snap('kitchen2');

  // ================= 5. token display
  await p.evaluate(() => (location.hash = 'tokens')); ev('swoosh'); await W(1.6);
  await cap('Token display for takeaway', 'Ready orders move across and are called out by voice on a TV near the counter.', 8);
  await snap('tokens'); await W(6.5);
  await p.evaluate(() => (location.hash = 'dashboard')); await W(0.3);

  // ================= 6. guest QR ordering (phone)
  await O('capOff'); await O('hideCursor');
  await O('stage', BASE + 'menu.php?t=' + T2); ev('swoosh'); await W(3.2);
  const g = p.frameLocator('#__phone');
  await snap('guest');
  await click('article.item:has-text("Iced Spanish latte") [data-inc]', { frame: g, after: 0.5 }); ev('pop');
  await click('article.item:has-text("Avocado toast") [data-inc]', { frame: g, after: 0.5 }); ev('pop');
  await O('stageText', 'Orders only from inside the café', 'The phone’s location is checked against the café’s 100 m radius, on the phone and again on the server. No prank orders from outside.');
  await W(1.2);
  await click('#cartbar [data-act="cart"]', { frame: g, after: 1.4 }); await snap('guest-cart'); W(1.5);
  await click('#place', { frame: g, after: 2.6 }); ev('success'); await snap('guest-placed');
  await O('stageText', 'Staff confirm, the kitchen gets a ticket', 'The order waits for one tap from a waiter, so nothing reaches the kitchen without a check. Guests can also call a waiter or ask for the bill.');
  await W(4.5);
  await O('stage', null); await O('hideCursor'); await W(0.8);

  // ================= 7. table orders
  await nav('tableorders', 1.2);
  await cap('QR orders: one tap to confirm', 'The waiter sees the table, items, total and distance from the café, then sends it to the kitchen.', 9);
  await snap('tableorders'); await W(2.2);
  await click('#tqp [data-acc]', { after: 2.0 }); ev('success'); await snap('tableorders2'); await W(1.5);

  // ================= 8. floor
  await nav('floor', 1.2);
  await cap('Tables & floor', 'See which tables are seated, ordering, waiting for the bill or need cleaning.', 7);
  await snap('floor'); await W(5.0);

  // ================= 9. bills / settle with UPI
  await nav('bills', 1.2);
  await cap('Bills & UPI payment', 'Open a bill, show a UPI QR with the exact amount filled in, split it any way guests want.', 21);
  await snap('bills'); await W(1.2);
  await click('#bl tr:has-text("T4")', { after: 1.4 }); await snap('bill-modal');
  await click('#mPay', { after: 1.4 }); await snap('settle-upi'); await W(1.8);
  await click('[data-how="people"]', { after: 1.6 }); await snap('settle-split'); await W(1.2);
  await click('[data-by="items"]', { after: 1.6 }); await W(1.0);
  await click('[data-how="one"]', { after: 1.2 });
  await click('[data-m="UPI"]', { after: 1.0 });
  await click('#confirmPay', { after: 2.0 }); ev('cash'); await snap('settled');
  if (await p.locator('.modal [data-close], .modal-bg [data-close]').first().isVisible().catch(() => false)) { await click('.modal [data-close], .modal-bg [data-close]', { after: 0.6 }); }
  await p.keyboard.press('Escape'); await W(0.6);

  // ================= 10. menu
  await nav('menu', 1.2);
  await cap('Menu with dish art', 'Prices, categories, veg / egg / non-veg marks, and photos or auto-made dish art.', 7);
  await snap('menu'); await W(2.5); await scroll(380, 50, '#view'); await W(2.5);

  // ================= 11. stock
  await nav('stock', 1.2);
  await cap('Dish stock', 'Set how many portions you have. Sales count them down and a dish locks itself at zero.', 7);
  await snap('stock'); await W(5.5);

  // ================= 12. ingredients & recipes
  await nav('inventory', 1.2);
  await cap('Ingredients, recipes & food cost', 'Each sale uses up its recipe, so you see stock left, low-stock alerts and the cost of every dish.', 10);
  await snap('inventory'); await W(3.0); await scroll(420, 60, '#view'); await W(3.5); await snap('inventory2');

  // ================= 13. purchases
  await nav('purchases', 1.2);
  await cap('Suppliers & purchases', 'Log what you buy and what you still owe each supplier. Stock goes up automatically.', 7);
  await snap('purchases'); await W(5.5);

  // ================= 14. customers
  await nav('customers', 1.2);
  await cap('Customers & Khata', 'Visit history, spend and credit dues for every regular, built up from the bills.', 7);
  await snap('customers'); await W(5.5);

  // ================= 15. reservations
  await nav('reservations', 1.2);
  await cap('Reservations', 'Today’s bookings with party size, table and notes.', 6);
  await snap('reservations'); await W(4.5);

  // ================= 16. reports
  await nav('reports', 1.4);
  await cap('Reports that answer real questions', 'Net sales, profit after food cost, payment mix and Swiggy / Zomato commission.', 13);
  await snap('reports'); await W(3.0); await scroll(600, 80, '#view'); await W(3.0); await snap('reports2');
  await scroll(600, 80); await W(3.0); await snap('reports3');

  // ================= 17. search + dark mode
  await cap('Find anything, day or night', 'Ctrl + K jumps to any screen, dish or bill. Dark mode for late shifts.', 11);
  await O('key', '<kbd>Ctrl</kbd>+<kbd>K</kbd>'); ev('click'); await p.keyboard.press('Control+k'); await W(1.0);
  await p.keyboard.type('rep', { delay: 140 }); ev('key'); await W(0.6); await snap('palette');
  await p.keyboard.type('orts', { delay: 120 }); await W(0.8); await p.keyboard.press('Escape'); await O('key', ''); await W(0.6);
  await click('#themeBtn', { after: 2.2 }); ev('swoosh'); await snap('dark');
  await nav('dashboard', 2.6); await snap('dark-home');
  await click('#themeBtn', { after: 1.0 });

  // ================= 18. setup + apps
  await nav('setup', 1.4);
  await cap('Set up once', 'Café details, GST, UPI ID and the ordering radius around your café. Ready in an afternoon.', 7);
  await W(1.0); await p.evaluate(() => document.querySelector('#srad').closest('.card').scrollIntoView({ block: 'start', behavior: 'smooth' })); await W(1.2);
  { const { x, y } = await box('#srad'); await move(x, y); } await snap('setup'); await W(3.5);
  await nav('apps', 1.4);
  await cap('Every device', 'Install on Windows or Android, or open in any browser. Keeps billing when the internet drops.', 7);
  await snap('apps'); await W(5.5);

  // ================= outro
  await O('capOff'); await O('hideCursor');
  await O('card', 'outro'); ev('outro'); await W(8.5); await snap('outro');

  clearInterval(tick);
  if (!DRY) { await cdp.send('Page.stopScreencast'); await writing; }
  const t1 = now();
  fs.writeFileSync(`${OUT}/timeline.json`, JSON.stringify({ t0, t1, frames, events: events.map((e) => ({ ...e, t: +(e.t - t0).toFixed(3) })) }, null, 1));
  console.log('duration', (t1 - t0).toFixed(1), 's frames', frames.length, 'events', events.length);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
