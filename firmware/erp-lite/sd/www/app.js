/* Pixberry Lite — the web app served from the SD card. Talks to the ESP8266 at /api. */
'use strict';

const S = {
  info: null, token: null, user: null, admin: false,
  items: [], cart: new Map(), cat: 'All', q: '', pay: 'cash', discMode: '%', disc: '', tendered: '',
  settings: null, billsDate: null, view: 'pos', busy: false,
};

// ---------- Helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cur = () => (S.info && S.info.currency) || '₹';
const money = (p) => cur() + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = (p) => cur() + Math.round(p / 100).toLocaleString('en-IN');
const toPaise = (v) => { const n = Number(String(v).trim()); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const ymdToInput = (v) => `${String(v).slice(0, 4)}-${String(v).slice(4, 6)}-${String(v).slice(6, 8)}`;
const inputToYmd = (v) => v.replace(/-/g, '');
const fmtTime = (t) => new Date(t * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const fmtDateTime = (t) => new Date(t * 1000).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtShort = (t) => new Date(t * 1000).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtYmd = (v) => new Date(ymdToInput(v) + 'T12:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const payLabel = (p) => ({ cash: 'Cash', upi: 'UPI', card: 'Card' }[p] || p);

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), bad ? 4500 : 2500);
}

async function api(path, body, method) {
  const opts = { method: method || (body ? 'POST' : 'GET'), headers: {} };
  if (S.token) opts.headers['X-Token'] = S.token;
  if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch('/api/' + path, opts); }
  catch { throw new Error('Can’t reach the Pixberry box. Check the Wi-Fi.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login') { signOut(true); throw new Error('Signed out. Please sign in again.'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong (' + res.status + ')');
  return data;
}

function modal(html, onMount) {
  const m = $('#modal');
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  m.onclick = (e) => { if (e.target === m) closeModal(); };
  if (onMount) onMount($('.sheet', m));
  const f = $('input, select', m);
  if (f) f.focus();
}
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    modal(`<h2>${esc(title)}</h2><p class="muted">${esc(text)}</p>
      <div class="actions"><button data-a="no">Cancel</button><button data-a="yes" class="${danger ? 'primary danger' : 'primary'}">${esc(okLabel)}</button></div>`, (el) => {
      el.onclick = (e) => { const a = e.target.dataset.a; if (a) { closeModal(); resolve(a === 'yes'); } };
    });
  });
}

// ---------- Sign in ----------
async function boot() {
  try { S.info = await (await fetch('/api/info')).json(); }
  catch { $('#app').innerHTML = '<div class="center"><div><h2>Can’t reach the Pixberry box</h2><p class="muted">Check that this phone is on the café Wi-Fi (or the Pixberry-Lite hotspot) and reload.</p><button onclick="location.reload()">Reload</button></div></div>'; return; }
  document.title = S.info.name + ' · Pixberry Lite';
  try {
    const saved = JSON.parse(localStorage.getItem('pbl.session') || 'null');
    if (saved) Object.assign(S, saved);
  } catch {}
  if (S.token) {
    try { await loadItems(); if (!S.info.clock_ok) api('clock', { now: Date.now() }).catch(() => {}); return route(); }
    catch { /* falls through to sign in */ }
  }
  renderLogin();
}

function renderLogin(selected) {
  const users = S.info.users || [];
  let who = selected || (users.length === 1 ? users[0] : localStorage.getItem('pbl.lastUser'));
  if (!users.includes(who)) who = users[0];
  let pin = '';
  $('#app').innerHTML = `
    <div class="login card">
      <h1><span class="brand"><span class="dot"></span>${esc(S.info.name)}</span></h1>
      <p class="muted">Who’s billing?</p>
      <div class="who">${users.map((u) => `<button data-u="${esc(u)}" class="${u === who ? 'on' : ''}">${esc(u)}</button>`).join('')}</div>
      <p class="muted" style="text-align:center;margin:0">Enter your PIN</p>
      <div class="pin-dots" id="dots"></div>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '→'].map((k) => `<button data-k="${k}" ${k === '→' ? 'class="primary" aria-label="Sign in"' : ''}>${k}</button>`).join('')}</div>
      ${S.info.sd_ok ? '' : '<p class="banner" style="margin-top:12px">The SD card isn’t working. Bills can’t be saved.</p>'}
      <p class="faint" style="text-align:center;margin:12px 0 0;font-size:12px">Pixberry Lite ${esc(S.info.version)}</p>
    </div>`;
  const dots = () => { $('#dots').innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'f' : ''}"></i>`).join(''); };
  dots();
  const go = async () => {
    if (pin.length < 4) return toast('PINs have at least 4 digits', true);
    try {
      const r = await api('login', { user: who, pin, now: Date.now() });
      Object.assign(S, { token: r.token, user: r.user, admin: r.admin });
      localStorage.setItem('pbl.session', JSON.stringify({ token: r.token, user: r.user, admin: r.admin }));
      localStorage.setItem('pbl.lastUser', r.user);
      await loadItems();
      route();
      if (r.default_pin) toast('You’re using the default PIN. Change it in Settings.', true);
    } catch (e) { pin = ''; dots(); toast(e.message, true); }
  };
  $('#app').onclick = (e) => {
    const u = e.target.closest('[data-u]');
    if (u) { who = u.dataset.u; document.querySelectorAll('.who button').forEach((b) => b.classList.toggle('on', b === u)); return; }
    const k = e.target.closest('[data-k]');
    if (!k) return;
    const key = k.dataset.k;
    if (key === 'C') pin = '';
    else if (key === '→') return go();
    else if (pin.length < 12) pin += key;
    dots();
  };
  document.onkeydown = (e) => {
    if (S.token) return;
    if (/^\d$/.test(e.key) && pin.length < 12) { pin += e.key; dots(); }
    else if (e.key === 'Backspace') { pin = pin.slice(0, -1); dots(); }
    else if (e.key === 'Enter') go();
  };
}

function signOut(silent) {
  if (!silent && S.token) api('logout', {}).catch(() => {});
  S.token = null;
  S.cart.clear();
  localStorage.removeItem('pbl.session');
  renderLogin();
}

// ---------- Shell ----------
const VIEWS = [
  ['pos', 'Billing'], ['bills', 'Bills'], ['stock', 'Stock'], ['reports', 'Reports'], ['menu', 'Menu', true], ['settings', 'Settings'],
];

function route() {
  if (!S.token) return renderLogin();
  const v = (location.hash.slice(1) || 'pos').split('?')[0];
  S.view = VIEWS.some(([id, , adm]) => id === v && (!adm || S.admin)) ? v : 'pos';
  $('#app').onclick = null;
  $('#app').innerHTML = `
    <header class="top">
      <div class="brand"><span class="dot"></span>${esc(S.info.name)}</div>
      <nav class="tabs">${VIEWS.filter(([, , adm]) => !adm || S.admin).map(([id, label]) => `<a href="#${id}" class="${id === S.view ? 'on' : ''}">${label}</a>`).join('')}</nav>
      <button class="small ghost" id="out" title="Sign out">${esc(S.user)} · Sign out</button>
    </header>
    <main id="main"></main>`;
  $('#out').onclick = () => signOut();
  ({ pos: viewPos, bills: viewBills, stock: viewStock, reports: viewReports, menu: viewMenu, settings: viewSettings })[S.view]();
}
window.addEventListener('hashchange', route);

async function loadItems() { S.items = await api('items'); }
const itemById = (id) => S.items.find((i) => i.id === id);

// ---------- Billing ----------
function cartTotals() {
  // Same maths as the box (ErpLogic computeBill); the box recalculates and its numbers are what's saved.
  const incl = S.settings ? S.settings.tax_inclusive : true;
  const roundTo = S.settings ? S.settings.round_to : 100;
  const lines = [...S.cart].map(([id, qty]) => ({ it: itemById(id), qty })).filter((l) => l.it);
  const sub = lines.reduce((s, l) => s + l.qty * l.it.price, 0);
  let disc = 0;
  const dv = Number(S.disc) || 0;
  if (dv > 0) disc = S.discMode === '%' ? Math.round((sub * Math.min(dv, 100)) / 100) : Math.min(toPaise(dv), sub);
  let tax = 0, spread = 0;
  const last = lines.length - 1;
  lines.forEach((l, i) => {
    const amt = l.qty * l.it.price;
    const share = i === last ? disc - spread : Math.trunc((disc * amt) / (sub || 1));
    spread += share;
    const taxable = amt - share, bp = l.it.tax_bp;
    if (bp) tax += incl ? taxable - Math.round((taxable * 10000) / (10000 + bp)) : Math.round((taxable * bp) / 10000);
  });
  const pre = sub - disc + (incl ? 0 : tax);
  const total = roundTo > 1 ? Math.round(pre / roundTo) * roundTo : pre;
  return { lines, sub, disc, tax, round: total - pre, total, incl };
}

async function viewPos() {
  if (!S.settings) api('settings').then((s) => { S.settings = s; if (S.view === 'pos') drawCart(); }).catch(() => {});
  const cats = ['All', ...new Set(S.items.filter((i) => i.active).map((i) => i.cat || 'Other'))];
  if (!cats.includes(S.cat)) S.cat = 'All';
  $('#main').innerHTML = `
    ${S.info.clock_ok === false ? '<div class="banner">The box’s clock was set from this device because it has no internet. Check that the time here is right.</div>' : ''}
    <div class="pos">
      <section>
        <div class="row" style="margin-bottom:8px"><input id="q" type="search" placeholder="Search items" value="${esc(S.q)}" style="flex:1"></div>
        <div class="cats">${cats.map((c) => `<button data-cat="${esc(c)}" class="${c === S.cat ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>
        <div class="tiles" id="tiles"></div>
      </section>
      <aside class="card cart" id="cart"></aside>
    </div>`;
  $('#q').oninput = (e) => { S.q = e.target.value; drawTiles(); };
  $('.cats').onclick = (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    S.cat = b.dataset.cat;
    document.querySelectorAll('.cats button').forEach((x) => x.classList.toggle('on', x === b));
    drawTiles();
  };
  $('#tiles').onclick = (e) => {
    const t = e.target.closest('[data-id]');
    if (!t) return;
    const id = Number(t.dataset.id);
    S.cart.set(id, (S.cart.get(id) || 0) + 1);
    drawTiles();
    drawCart();
  };
  drawTiles();
  drawCart();
}

function drawTiles() {
  const q = S.q.trim().toLowerCase();
  const list = S.items.filter((i) => i.active && (S.cat === 'All' || (i.cat || 'Other') === S.cat) && (!q || i.name.toLowerCase().includes(q)));
  $('#tiles').innerHTML = list.length ? list.map((i) => {
    const inCart = S.cart.get(i.id) || 0;
    const stock = i.track ? (i.stock <= 0 ? '<span class="pill bad">Out</span>' : i.stock <= i.low ? `<span class="pill warn">${i.stock} left</span>` : `<span class="pill">${i.stock}</span>`) : '';
    return `<button class="tile ${i.track && i.stock <= 0 ? 'out' : ''}" data-id="${i.id}">
      <b>${esc(i.name)}</b>
      <span class="row"><span class="num">${money0(i.price)}</span>${inCart ? `<span class="q">${inCart}</span>` : stock}</span></button>`;
  }).join('') : '<p class="muted">No items match.</p>';
}

function drawCart() {
  const el = $('#cart');
  if (!el) return;
  const t = cartTotals();
  const count = t.lines.reduce((s, l) => s + l.qty, 0);
  const tendered = toPaise(S.tendered);
  el.innerHTML = `
    <div class="row"><h2 style="margin:0">Current bill</h2><span class="spacer"></span>${count ? '<button class="small ghost danger" data-act="clear">Clear</button>' : ''}</div>
    <div class="cart-lines">${t.lines.length ? t.lines.map((l) => `
      <div class="line"><div><div class="name">${esc(l.it.name)}</div><div class="faint num" style="font-size:13px">${money(l.it.price)}</div></div>
        <span class="stepper"><button data-dec="${l.it.id}" aria-label="One less">−</button><span class="num">${l.qty}</span><button data-inc="${l.it.id}" aria-label="One more">+</button></span>
        <span class="num" style="min-width:70px;text-align:right">${money(l.qty * l.it.price)}</span></div>`).join('')
      : '<p class="muted" style="padding:20px 0;text-align:center">Tap items to add them.</p>'}</div>
    <div class="row" style="margin-top:12px">
      <span class="muted" style="font-size:13px">Discount</span>
      <div class="seg"><button data-dm="%" class="${S.discMode === '%' ? 'on' : ''}">%</button><button data-dm="₹" class="${S.discMode === '₹' ? 'on' : ''}">${esc(cur())}</button></div>
      <input id="disc" inputmode="decimal" placeholder="0" value="${esc(S.disc)}" style="width:90px;flex:1">
    </div>
    <div class="sums num">
      <div class="r"><span>Subtotal</span><span>${money(t.sub)}</span></div>
      ${t.disc ? `<div class="r"><span>Discount</span><span>−${money(t.disc)}</span></div>` : ''}
      ${t.tax ? `<div class="r"><span>Tax${t.incl ? ' (included)' : ''}</span><span>${money(t.tax)}</span></div>` : ''}
      ${t.round ? `<div class="r"><span>Round off</span><span>${money(t.round)}</span></div>` : ''}
      <div class="r total"><span>Total</span><span>${money(t.total)}</span></div>
    </div>
    <div class="seg" style="width:100%;margin-bottom:10px">${['cash', 'upi', 'card'].map((p) => `<button data-pay="${p}" class="${S.pay === p ? 'on' : ''}" style="flex:1">${payLabel(p)}</button>`).join('')}</div>
    ${S.pay === 'cash' ? `<div class="row" style="margin-bottom:10px"><input id="tend" inputmode="decimal" placeholder="Cash received" value="${esc(S.tendered)}" style="flex:1">
      <span class="num" style="min-width:110px;text-align:right">${tendered >= t.total && t.total ? 'Change ' + money(tendered - t.total) : ''}</span></div>` : ''}
    <button class="primary big" data-act="charge" ${count && !S.busy ? '' : 'disabled'}>Charge ${count ? money(t.total) : ''}</button>`;
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.inc) S.cart.set(+b.dataset.inc, S.cart.get(+b.dataset.inc) + 1);
    else if (b.dataset.dec) { const id = +b.dataset.dec, q = S.cart.get(id) - 1; q > 0 ? S.cart.set(id, q) : S.cart.delete(id); }
    else if (b.dataset.dm) S.discMode = b.dataset.dm;
    else if (b.dataset.pay) S.pay = b.dataset.pay;
    else if (b.dataset.act === 'clear') { S.cart.clear(); S.disc = ''; S.tendered = ''; }
    else if (b.dataset.act === 'charge') return charge();
    else return;
    drawTiles();
    drawCart();
  };
  const disc = $('#disc');
  disc.onchange = () => { S.disc = disc.value; drawCart(); };
  const tend = $('#tend');
  if (tend) tend.onchange = () => { S.tendered = tend.value; drawCart(); };
}

async function charge() {
  const t = cartTotals();
  if (!t.lines.length || S.busy) return;
  const body = { key: Math.random().toString(36).slice(2, 14) + Date.now().toString(36), pay: S.pay, lines: t.lines.map((l) => ({ id: l.it.id, qty: l.qty })) };
  const dv = Number(S.disc) || 0;
  if (dv > 0) { if (S.discMode === '%') body.disc_bp = Math.round(dv * 100); else body.disc = toPaise(dv); }
  S.busy = true;
  drawCart();
  let bill;
  for (let attempt = 0; attempt < 3 && !bill; attempt++) {
    try { bill = await api('bills', body); }
    catch (e) {
      if (attempt === 2 || !/reach/.test(e.message)) { S.busy = false; drawCart(); return toast(e.message, true); }
      await new Promise((r) => setTimeout(r, 800));  // same key, so a retry can't double-bill
    }
  }
  S.busy = false;
  const tendered = S.pay === 'cash' ? toPaise(S.tendered) : NaN;
  S.cart.clear();
  S.disc = '';
  S.tendered = '';
  loadItems().then(() => { if (S.view === 'pos') { drawTiles(); drawCart(); } }).catch(() => {});
  drawTiles();
  drawCart();
  showReceipt(bill, { tendered, fresh: true });
  if (bill.low_stock && bill.low_stock.length) toast('Running low: ' + bill.low_stock.join(', '));
}

// ---------- Receipt ----------
function receiptHtml(b) {
  const s = S.settings || {};
  return `<div class="receipt">
    <div class="c big">${esc(s.name || S.info.name)}</div>
    ${s.address ? `<div class="c">${esc(s.address)}</div>` : ''}
    ${s.phone ? `<div class="c">${esc(s.phone)}</div>` : ''}
    ${s.gstin ? `<div class="c">GSTIN ${esc(s.gstin)}</div>` : ''}
    <hr><div class="r"><span>Bill #${b.no}</span><span>${esc(payLabel(b.pay))}</span></div>
    <div class="r"><span>${fmtDateTime(b.t)}</span><span>${esc(b.staff)}</span></div><hr>
    ${b.voided ? '<div class="void">VOID</div>' : ''}
    ${b.lines.map((l) => `<div>${esc(l.name)}</div><div class="r"><span>&nbsp; ${l.qty} × ${money(l.price)}</span><span>${money(l.qty * l.price)}</span></div>`).join('')}
    <hr><div class="r"><span>Subtotal</span><span>${money(b.sub)}</span></div>
    ${b.disc ? `<div class="r"><span>Discount</span><span>−${money(b.disc)}</span></div>` : ''}
    ${b.tax ? `<div class="r"><span>${b.incl ? 'Incl. tax' : 'Tax'}</span><span>${money(b.tax)}</span></div>` : ''}
    ${b.round ? `<div class="r"><span>Round off</span><span>${money(b.round)}</span></div>` : ''}
    <div class="r big"><span>TOTAL</span><span>${money(b.total)}</span></div>
    ${s.footer ? `<hr><div class="c">${esc(s.footer)}</div>` : ''}
  </div>`;
}

function printBill(b) {
  $('#print').innerHTML = receiptHtml(b);
  window.print();
}

function showReceipt(b, { tendered, fresh, date } = {}) {
  const change = Number.isFinite(tendered) && tendered >= b.total ? tendered - b.total : null;
  modal(`
    ${fresh ? `<h2>${money(b.total)} · ${esc(payLabel(b.pay))}</h2>${change !== null ? `<p class="muted">Change to return: <b>${money(change)}</b></p>` : ''}` : `<h2>Bill #${b.no}</h2>`}
    ${receiptHtml(b)}
    <div class="actions">
      ${!fresh && S.admin && !b.voided ? '<button class="danger" data-a="void">Void bill</button><span class="spacer"></span>' : ''}
      <button data-a="print">Print</button>
      <button class="primary" data-a="close">${fresh ? 'New bill' : 'Close'}</button>
    </div>`, (el) => {
    el.onclick = async (e) => {
      const a = e.target.dataset.a;
      if (a === 'print') printBill(b);
      else if (a === 'close') closeModal();
      else if (a === 'void') voidBill(b, date);
    };
  });
}

function voidBill(b, date) {
  modal(`<h2>Void bill #${b.no}?</h2><p class="muted">The bill stays on record, marked void, and is left out of reports. Tracked items go back into stock.</p>
    <label>Reason<input id="why" maxlength="40" placeholder="e.g. wrong order"></label>
    <div class="actions"><button data-a="no">Cancel</button><button class="primary" data-a="yes">Void bill</button></div>`, (el) => {
    el.onclick = async (e) => {
      const a = e.target.dataset.a;
      if (a === 'no') return closeModal();
      if (a !== 'yes') return;
      try {
        await api('bills/void', { date: Number(date), no: b.no, reason: $('#why').value.trim() });
        closeModal();
        toast('Bill voided');
        loadItems().catch(() => {});
        viewBills();
      } catch (err) { toast(err.message, true); }
    };
  });
}

// ---------- Bills ----------
async function viewBills() {
  S.billsDate = S.billsDate || ymd(new Date());
  $('#main').innerHTML = `<div class="row" style="margin-bottom:12px"><h1 style="margin:0">Bills</h1><span class="spacer"></span>
    <input type="date" id="d" value="${ymdToInput(S.billsDate)}" style="width:auto"></div><div class="card" id="list"><p class="muted">Loading…</p></div>`;
  if (!S.settings) S.settings = await api('settings').catch(() => null);
  $('#d').onchange = (e) => { if (e.target.value) { S.billsDate = inputToYmd(e.target.value); viewBills(); } };
  let bills;
  try { bills = await api('bills?date=' + S.billsDate); } catch (e) { $('#list').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  const live = bills.filter((b) => !b.voided);
  const total = live.reduce((s, b) => s + b.total, 0);
  $('#list').innerHTML = bills.length ? `
    <p class="muted">${live.length} bill${live.length === 1 ? '' : 's'} · <b class="num">${money(total)}</b>${bills.length > live.length ? ` · ${bills.length - live.length} voided` : ''}</p>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>Time</th><th>Items</th><th>Paid by</th><th>Staff</th><th class="r">Total</th></tr></thead><tbody>
    ${bills.slice().reverse().map((b) => `<tr class="click ${b.voided ? 'void' : ''}" data-no="${b.no}"><td class="num">${b.no}</td><td class="num">${fmtTime(b.t)}</td>
      <td>${esc(b.lines.map((l) => (l.qty > 1 ? l.qty + '× ' : '') + l.name).join(', ')).slice(0, 80)}</td><td>${esc(payLabel(b.pay))}</td><td>${esc(b.staff)}</td><td class="r num">${money(b.total)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No bills on this day.</p>';
  $('#list').onclick = (e) => {
    const tr = e.target.closest('[data-no]');
    if (tr) showReceipt(bills.find((b) => b.no === Number(tr.dataset.no)), { date: S.billsDate });
  };
}

// ---------- Stock ----------
async function viewStock() {
  const tracked = S.items.filter((i) => i.track);
  const low = tracked.filter((i) => i.stock <= i.low);
  $('#main').innerHTML = `
    <div class="row" style="margin-bottom:12px"><h1 style="margin:0">Stock</h1><span class="spacer"></span>${low.length ? `<span class="pill warn">${low.length} running low</span>` : ''}</div>
    <div class="card"><div class="table-wrap"><table class="stock"><thead><tr><th>Item</th><th class="r">In stock</th><th class="r">Low at</th><th></th></tr></thead><tbody>
      ${tracked.length ? tracked.map((i) => `<tr><td>${esc(i.name)} <span class="faint">${esc(i.cat)}</span></td>
        <td class="r num">${i.stock <= 0 ? `<span class="pill bad">${i.stock}</span>` : i.stock <= i.low ? `<span class="pill warn">${i.stock}</span>` : i.stock}</td>
        <td class="r num faint">${i.low}</td>
        <td class="r acts"><button class="small" data-s="in" data-id="${i.id}">+ Received</button> <button class="small" data-s="out" data-id="${i.id}">− Used</button> <button class="small" data-s="count" data-id="${i.id}">Count</button></td></tr>`).join('')
        : `<tr><td colspan="4" class="muted">No items track stock yet. ${S.admin ? 'Turn on “Track stock” for an item under Menu.' : 'An admin can turn it on under Menu.'}</td></tr>`}
    </tbody></table></div></div>
    <div class="card"><h2>Recent movements</h2><div id="log" class="table-wrap"><p class="muted">Loading…</p></div></div>`;
  $('#main').onclick = (e) => {
    const b = e.target.closest('[data-s]');
    if (b) stockDialog(itemById(+b.dataset.id), b.dataset.s);
  };
  try {
    const log = await api('stock/log');
    $('#log').innerHTML = log.length ? `<table><thead><tr><th>When</th><th>Item</th><th class="r">Change</th><th class="r">After</th><th>Why</th><th>By</th></tr></thead><tbody>
      ${log.slice(-60).reverse().map((m) => `<tr><td class="num" style="white-space:nowrap">${fmtShort(m.t)}</td><td>${esc(m.name)}</td><td class="r num">${m.delta > 0 ? '+' : ''}${m.delta}</td><td class="r num">${m.after}</td><td>${esc(m.reason)}</td><td>${esc(m.staff)}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Nothing yet.</p>';
  } catch (e) { $('#log').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}

function stockDialog(it, mode) {
  const titles = { in: 'Stock received', out: 'Used or wasted', count: 'Stock count' };
  modal(`<h2>${titles[mode]} · ${esc(it.name)}</h2><p class="muted">In stock now: <b>${it.stock}</b></p>
    <label>${mode === 'count' ? 'Counted quantity' : 'Quantity'}<input id="qty" type="number" inputmode="numeric" min="0" step="1"></label>
    ${mode === 'out' ? '<label>Reason<select id="why"><option>wasted</option><option>used in kitchen</option><option>damaged</option><option>expired</option><option>staff meal</option></select></label>' : ''}
    ${mode === 'in' ? '<label>Note (optional)<input id="why" maxlength="40" placeholder="e.g. supplier, invoice no."></label>' : ''}
    <div class="actions"><button data-a="no">Cancel</button><button class="primary" data-a="yes">Save</button></div>`, (el) => {
    el.onclick = async (e) => {
      const a = e.target.dataset.a;
      if (a === 'no') return closeModal();
      if (a !== 'yes') return;
      const q = Number($('#qty').value);
      if (!Number.isInteger(q) || q < 0 || (mode !== 'count' && q === 0)) return toast('Enter a whole number', true);
      const why = $('#why') ? $('#why').value.trim() : '';
      const body = { id: it.id, reason: mode === 'in' ? 'received' + (why ? ': ' + why : '') : mode === 'out' ? why : 'stock count' };
      if (mode === 'count') body.set = q; else body.delta = mode === 'in' ? q : -q;
      try {
        await api('stock', body);
        closeModal();
        await loadItems();
        viewStock();
        toast('Stock updated');
      } catch (err) { toast(err.message, true); }
    };
  });
}

// ---------- Reports ----------
let reportRange = null;
function presetRange(p) {
  const d = new Date(), to = ymd(d);
  if (p === 'today') return [to, to];
  if (p === 'yesterday') { d.setDate(d.getDate() - 1); const y = ymd(d); return [y, y]; }
  if (p === '7') { d.setDate(d.getDate() - 6); return [ymd(d), to]; }
  if (p === 'month') { d.setDate(1); return [ymd(d), to]; }
  if (p === '30') { d.setDate(d.getDate() - 29); return [ymd(d), to]; }
}

async function viewReports() {
  reportRange = reportRange || presetRange('today');
  const [from, to] = reportRange;
  $('#main').innerHTML = `
    <div class="row" style="margin-bottom:12px"><h1 style="margin:0">Reports</h1><span class="spacer"></span>
      <div class="seg">${[['today', 'Today'], ['yesterday', 'Yesterday'], ['7', '7 days'], ['month', 'This month']].map(([k, l]) => `<button data-p="${k}" class="${String(presetRange(k)) === String(reportRange) ? 'on' : ''}">${l}</button>`).join('')}</div>
    </div>
    <div class="row" style="margin-bottom:12px"><input type="date" id="from" value="${ymdToInput(from)}" style="width:auto"> <span class="muted">to</span> <input type="date" id="to" value="${ymdToInput(to)}" style="width:auto">
      <span class="spacer"></span><button id="csv">Download CSV</button></div>
    <div id="rep"><p class="muted">Loading…</p></div>`;
  $('.seg').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { reportRange = presetRange(b.dataset.p); viewReports(); } };
  const pick = () => { const f = $('#from').value, t = $('#to').value; if (f && t) { reportRange = [inputToYmd(f), inputToYmd(t)]; viewReports(); } };
  $('#from').onchange = pick;
  $('#to').onchange = pick;
  let r;
  try { r = await api(`report?from=${from}&to=${to}`); } catch (e) { $('#rep').innerHTML = `<div class="card muted">${esc(e.message)}</div>`; return; }
  $('#csv').onclick = () => downloadReportCsv(r);
  const maxDay = Math.max(1, ...r.days.map((d) => d.net));
  const maxHour = Math.max(1, ...r.hours);
  const firstHour = r.hours.findIndex((h) => h > 0), lastHour = 23 - [...r.hours].reverse().findIndex((h) => h > 0);
  const hours = firstHour < 0 ? [] : r.hours.slice(firstHour, lastHour + 1).map((v, i) => [firstHour + i, v]);
  const maxItem = Math.max(1, ...r.items.map((i) => i.amount));
  $('#rep').innerHTML = `
    <div class="kpis">
      <div class="kpi"><div class="v">${money0(r.net)}</div><div class="l">Net sales</div></div>
      <div class="kpi"><div class="v">${r.bills}</div><div class="l">Bills${r.voided ? ` · ${r.voided} voided` : ''}</div></div>
      <div class="kpi"><div class="v">${r.bills ? money0(r.net / r.bills) : '—'}</div><div class="l">Average bill</div></div>
      <div class="kpi"><div class="v">${money0(r.tax)}</div><div class="l">Tax</div></div>
      <div class="kpi"><div class="v">${money0(r.discount)}</div><div class="l">Discounts</div></div>
    </div>
    <div class="grid2">
      ${r.days.length > 1 ? `<div class="card"><h2>By day</h2><div class="bars">${r.days.map((d) => `<div style="height:${(100 * d.net) / maxDay}%" title="${fmtYmd(d.date)}: ${money(d.net)} (${d.bills} bills)"></div>`).join('')}</div>
        <div class="bar-labels">${r.days.map((d, i) => `<span>${i === 0 || i === r.days.length - 1 || r.days.length <= 10 ? fmtYmd(d.date) : ''}</span>`).join('')}</div></div>` : ''}
      <div class="card"><h2>Busy hours</h2>${hours.length ? `<div class="bars">${hours.map(([h, v]) => `<div style="height:${(100 * v) / maxHour}%" title="${h}:00–${h + 1}:00: ${money(v)}"></div>`).join('')}</div>
        <div class="bar-labels">${hours.map(([h]) => `<span>${h}</span>`).join('')}</div>` : '<p class="muted">No sales yet.</p>'}</div>
      <div class="card"><h2>Payments</h2>${r.pay.length ? `<table><tbody>${r.pay.map((p) => `<tr><td>${esc(payLabel(p.pay))}</td><td class="r num faint">${plural(p.bills, 'bill')}</td><td class="r num">${money(p.amount)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No sales yet.</p>'}</div>
    </div>
    <div class="card"><h2>Items sold</h2>${r.items.length ? `<div class="table-wrap"><table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Sales</th><th style="width:30%"></th></tr></thead><tbody>
      ${r.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="r num">${i.qty}</td><td class="r num">${money(i.amount)}</td><td><div class="meter"><i style="width:${(100 * i.amount) / maxItem}%"></i></div></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No sales yet.</p>'}</div>`;
}

function downloadReportCsv(r) {
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Pixberry Lite report', S.info.name], ['From', ymdToInput(r.from)], ['To', ymdToInput(r.to)], [],
    ['Bills', r.bills], ['Voided', r.voided], ['Gross', r.gross / 100], ['Discount', r.discount / 100], ['Tax', r.tax / 100], ['Round off', r.round / 100], ['Net sales', r.net / 100], [],
    ['Date', 'Bills', 'Net sales'], ...r.days.map((d) => [ymdToInput(d.date), d.bills, d.net / 100]), [],
    ['Payment', 'Bills', 'Amount'], ...r.pay.map((p) => [payLabel(p.pay), p.bills, p.amount / 100]), [],
    ['Item', 'Qty', 'Sales'], ...r.items.map((i) => [i.name, i.qty, i.amount / 100])];
  saveFile(rows.map((row) => row.map(q).join(',')).join('\r\n'), `report-${r.from}-${r.to}.csv`, 'text/csv');
}

function saveFile(text, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- Menu (admin) ----------
function viewMenu() {
  const cats = [...new Set(S.items.map((i) => i.cat || 'Other'))];
  $('#main').innerHTML = `
    <div class="row" style="margin-bottom:12px"><h1 style="margin:0">Menu</h1><span class="faint">${S.items.length} items</span><span class="spacer"></span><button class="primary" id="add">+ Add item</button></div>
    ${cats.map((c) => `<div class="card"><h2>${esc(c)}</h2><div class="table-wrap"><table><thead><tr><th>Item</th><th class="r">Price</th><th class="r">Tax</th><th class="r">Stock</th><th></th></tr></thead><tbody>
      ${S.items.filter((i) => (i.cat || 'Other') === c).map((i) => `<tr class="click" data-id="${i.id}"><td>${esc(i.name)} ${i.active ? '' : '<span class="pill">Hidden</span>'}</td>
        <td class="r num">${money(i.price)}</td><td class="r num faint">${i.tax_bp / 100}%</td><td class="r num">${i.track ? i.stock : '<span class="faint">—</span>'}</td><td class="r faint">Edit</td></tr>`).join('')}
    </tbody></table></div></div>`).join('') || '<div class="card muted">No items yet. Add your first one.</div>'}`;
  $('#add').onclick = () => itemDialog(null);
  $('#main').onclick = (e) => { const tr = e.target.closest('[data-id]'); if (tr) itemDialog(itemById(+tr.dataset.id)); };
}

function itemDialog(it) {
  const cats = [...new Set(S.items.map((i) => i.cat).filter(Boolean))];
  const v = it || { name: '', cat: cats[0] || '', price: 0, tax_bp: 500, stock: 0, low: 5, active: true, track: false };
  modal(`<h2>${it ? 'Edit item' : 'New item'}</h2>
    <label>Name<input id="f-name" maxlength="32" value="${esc(v.name)}"></label>
    <label>Category<input id="f-cat" maxlength="16" list="cats" value="${esc(v.cat)}"><datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <div class="row"><label style="flex:1">Price (${esc(cur())})<input id="f-price" inputmode="decimal" value="${v.price / 100}"></label>
      <label style="flex:1">Tax %<select id="f-tax">${[0, 5, 12, 18, 28].map((t) => `<option value="${t * 100}" ${v.tax_bp === t * 100 ? 'selected' : ''}>${t}%</option>`).join('')}${[0, 500, 1200, 1800, 2800].includes(v.tax_bp) ? '' : `<option value="${v.tax_bp}" selected>${v.tax_bp / 100}%</option>`}</select></label></div>
    <label class="check"><input type="checkbox" id="f-active" ${v.active ? 'checked' : ''}> Show on the billing screen</label>
    <label class="check"><input type="checkbox" id="f-track" ${v.track ? 'checked' : ''}> Track stock</label>
    <div class="row" id="f-stock-row" ${v.track ? '' : 'hidden'}>
      ${it ? '' : '<label style="flex:1">Opening stock<input id="f-stock" type="number" inputmode="numeric" value="0"></label>'}
      <label style="flex:1">Warn when at or below<input id="f-low" type="number" inputmode="numeric" value="${v.low}"></label></div>
    <div class="actions">${it ? '<button class="danger" data-a="del">Delete</button><span class="spacer"></span>' : ''}<button data-a="no">Cancel</button><button class="primary" data-a="save">Save</button></div>`, (el) => {
    $('#f-track').onchange = (e) => { $('#f-stock-row').hidden = !e.target.checked; };
    el.onclick = async (e) => {
      const a = e.target.dataset.a;
      if (a === 'no') return closeModal();
      if (a === 'del') {
        closeModal();
        if (!(await confirmBox('Delete ' + it.name + '?', 'Past bills keep it. To stop selling it for now, untick “Show on the billing screen” instead.', 'Delete', true))) return;
        try { await api('items/delete', { id: it.id }); await loadItems(); viewMenu(); toast('Deleted'); } catch (err) { toast(err.message, true); }
        return;
      }
      if (a !== 'save') return;
      const price = toPaise($('#f-price').value);
      if (!Number.isFinite(price) || price < 0) return toast('Enter a valid price', true);
      const body = { name: $('#f-name').value.trim(), cat: $('#f-cat').value.trim(), price, tax_bp: Number($('#f-tax').value),
        active: $('#f-active').checked, track: $('#f-track').checked, low: Number($('#f-low').value) || 0 };
      if (it) body.id = it.id; else if ($('#f-stock')) body.stock = Number($('#f-stock').value) || 0;
      try { await api('items', body); closeModal(); await loadItems(); viewMenu(); toast('Saved'); } catch (err) { toast(err.message, true); }
    };
  });
}

// ---------- Settings ----------
async function viewSettings() {
  $('#main').innerHTML = '<p class="muted">Loading…</p>';
  let s, sys, users = [];
  try { [s, sys] = await Promise.all([api('settings'), api('system')]); if (S.admin) users = await api('users'); }
  catch (e) { $('#main').innerHTML = `<div class="card muted">${esc(e.message)}</div>`; return; }
  S.settings = s;
  const dis = S.admin ? '' : 'disabled';
  const tzOpts = [[330, 'India (UTC+5:30)'], [345, 'Nepal (UTC+5:45)'], [360, 'Bangladesh (UTC+6)'], [300, 'Pakistan (UTC+5)'], [240, 'UAE (UTC+4)'], [180, 'Saudi Arabia (UTC+3)'], [0, 'UTC'], [60, 'UTC+1'], [480, 'Singapore (UTC+8)']];
  if (!tzOpts.some(([m]) => m === s.utc_offset_min)) tzOpts.push([s.utc_offset_min, `UTC${s.utc_offset_min >= 0 ? '+' : ''}${s.utc_offset_min / 60}`]);
  $('#main').innerHTML = `
    <h1>Settings</h1>
    ${S.admin ? '' : '<p class="muted">Only an admin can change café settings. You can change your own PIN.</p>'}
    <div class="grid2">
      <div class="card"><h2>Café and receipt</h2>
        <label>Café name<input id="s-name" maxlength="40" value="${esc(s.name)}" ${dis}></label>
        <label>Address<input id="s-address" maxlength="80" value="${esc(s.address)}" ${dis}></label>
        <div class="row"><label style="flex:1">Phone<input id="s-phone" maxlength="20" value="${esc(s.phone)}" ${dis}></label>
          <label style="flex:1">GSTIN<input id="s-gstin" maxlength="20" value="${esc(s.gstin)}" ${dis}></label></div>
        <label>Receipt footer<input id="s-footer" maxlength="60" value="${esc(s.footer)}" ${dis}></label>
      </div>
      <div class="card"><h2>Billing</h2>
        <label>Prices
          <select id="s-incl" ${dis}><option value="1" ${s.tax_inclusive ? 'selected' : ''}>include tax</option><option value="0" ${s.tax_inclusive ? '' : 'selected'}>are before tax (tax added on the bill)</option></select></label>
        <label>Round the bill total to
          <select id="s-round" ${dis}>${[[1, 'no rounding'], [50, 'nearest 50 paise'], [100, 'nearest rupee'], [500, 'nearest ₹5'], [1000, 'nearest ₹10']].map(([v, l]) => `<option value="${v}" ${s.round_to === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Largest discount a cashier can give (%)<input id="s-cdm" type="number" min="0" max="100" value="${s.cashier_discount_max}" ${dis}></label>
        <div class="row"><label style="flex:1">Currency symbol<input id="s-cur" maxlength="8" value="${esc(s.currency)}" ${dis}></label>
          <label style="flex:1">Time zone<select id="s-tz" ${dis}>${tzOpts.map(([m, l]) => `<option value="${m}" ${m === s.utc_offset_min ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      </div>
      <div class="card"><h2>Wi-Fi</h2>
        <p class="muted" style="font-size:13px">The box joins this network when it starts. If it can’t, it makes its own hotspot, <b>Pixberry-Lite</b>.</p>
        <label>Network name<input id="s-ssid" maxlength="32" value="${esc(s.wifi_ssid)}" ${dis} autocomplete="off"></label>
        <label>Password<input id="s-wpass" type="password" maxlength="64" placeholder="${s.wifi_pass_set ? 'unchanged' : ''}" ${dis} autocomplete="new-password"></label>
        <label>Address name (http://<i>name</i>.local)<input id="s-host" maxlength="24" value="${esc(s.hostname)}" ${dis}></label>
        <label>Hotspot password (8+ characters)<input id="s-ap" type="password" maxlength="64" placeholder="unchanged" ${dis} autocomplete="new-password"></label>
        <p class="faint" style="font-size:12px">Wi-Fi changes take effect after a restart.</p>
      </div>
      <div class="card"><h2>Status</h2>
        <table><tbody>
          <tr><td class="muted">Network</td><td>${sys.wifi ? `${esc(sys.wifi)} · ${esc(sys.ip)} · signal ${sys.rssi} dBm` : 'not connected'}${sys.hotspot ? `<br>Hotspot on · ${esc(sys.hotspot_ip)}` : ''}</td></tr>
          <tr><td class="muted">Address</td><td>http://${esc(sys.hostname)}.local</td></tr>
          <tr><td class="muted">SD card</td><td>${sys.sd_ok ? `${sys.sd_used_mb} MB used of ${sys.sd_total_mb} MB` : '<span class="pill bad">not found</span>'}</td></tr>
          <tr><td class="muted">Clock</td><td>${sys.time > 1.7e9 ? fmtDateTime(sys.time) : 'not set'} <span class="faint">(${esc(sys.clock)})</span></td></tr>
          <tr><td class="muted">Items</td><td>${sys.items} of ${sys.items_max}</td></tr>
          <tr><td class="muted">Bills so far</td><td>${sys.last_bill}</td></tr>
          <tr><td class="muted">Memory free</td><td>${Math.round(sys.heap / 1024)} KB</td></tr>
          <tr><td class="muted">Up for</td><td>${Math.floor(sys.uptime_s / 3600)} h ${Math.floor((sys.uptime_s % 3600) / 60)} min</td></tr>
          <tr><td class="muted">Firmware</td><td>${esc(sys.version)}</td></tr>
        </tbody></table>
        ${S.admin ? `<div class="row" style="margin-top:12px"><button data-exp="items">Download items</button><button data-exp="stock">Download stock log</button><button data-exp="sales">Today’s bills (TSV)</button><button class="danger" id="restart">Restart box</button></div>` : ''}
      </div>
    </div>
    ${S.admin ? '<div class="row" style="margin:12px 0"><span class="spacer"></span><button class="primary" id="save">Save settings</button></div>' : ''}
    <div class="grid2" style="margin-top:12px">
      <div class="card"><h2>My PIN</h2><label>New PIN (4–12 digits)<input id="my-pin" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></label>
        <button id="my-pin-save">Change my PIN</button></div>
      ${S.admin ? `<div class="card"><h2>Staff</h2><table><tbody>${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${u.admin ? '<span class="pill ok">Admin</span>' : '<span class="pill">Cashier</span>'}</td>
        <td class="r"><button class="small" data-u="${esc(u.name)}">Edit</button></td></tr>`).join('')}</tbody></table>
        <button style="margin-top:10px" id="add-user">+ Add staff</button></div>` : ''}
    </div>`;

  $('#my-pin-save').onclick = async () => {
    const pin = $('#my-pin').value;
    if (!/^\d{4,12}$/.test(pin)) return toast('The PIN must be 4–12 digits', true);
    try { await api('users', { name: S.user, pin }); $('#my-pin').value = ''; toast('PIN changed'); } catch (e) { toast(e.message, true); }
  };
  if (!S.admin) return;
  $('#save').onclick = async () => {
    const body = { name: $('#s-name').value, address: $('#s-address').value, phone: $('#s-phone').value, gstin: $('#s-gstin').value,
      footer: $('#s-footer').value, currency: $('#s-cur').value, utc_offset_min: Number($('#s-tz').value), tax_inclusive: $('#s-incl').value === '1',
      round_to: Number($('#s-round').value), cashier_discount_max: Number($('#s-cdm').value), wifi_ssid: $('#s-ssid').value.trim(), hostname: $('#s-host').value.trim() || 'pixberry' };
    if ($('#s-wpass').value) body.wifi_pass = $('#s-wpass').value;
    if (!body.wifi_ssid) body.wifi_pass = '';
    if ($('#s-ap').value) body.ap_pass = $('#s-ap').value;
    try {
      S.settings = await api('settings', body);
      S.info.name = S.settings.name;
      S.info.currency = S.settings.currency;
      toast('Settings saved');
      route();
    } catch (e) { toast(e.message, true); }
  };
  $('#restart').onclick = async () => {
    if (!(await confirmBox('Restart the box?', 'Billing is unavailable for about 20 seconds. Wi-Fi changes take effect after this.', 'Restart'))) return;
    try { await api('restart', {}); } catch {}
    toast('Restarting… this page reloads in 20 seconds');
    setTimeout(() => location.reload(), 20000);
  };
  $('#main').onclick = async (e) => {
    const ex = e.target.closest('[data-exp]');
    if (ex) {
      const what = ex.dataset.exp;
      try {
        const res = await fetch(`/api/export?file=${what}${what === 'sales' ? '&date=' + ymd(new Date()) : ''}`, { headers: { 'X-Token': S.token } });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
        saveFile(await res.text(), what === 'sales' ? `sales-${ymd(new Date())}.tsv` : `${what}.tsv`, 'text/tab-separated-values');
      } catch (err) { toast(err.message, true); }
    }
    const u = e.target.closest('[data-u]');
    if (u) userDialog(users.find((x) => x.name === u.dataset.u));
  };
  $('#add-user').onclick = () => userDialog(null);
}

function userDialog(u) {
  modal(`<h2>${u ? esc(u.name) : 'New staff member'}</h2>
    ${u ? '' : '<label>Name<input id="u-name" maxlength="16" autocomplete="off"></label>'}
    <label>${u ? 'New PIN (leave empty to keep)' : 'PIN (4–12 digits)'}<input id="u-pin" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></label>
    <label class="check"><input type="checkbox" id="u-admin" ${u && u.admin ? 'checked' : ''}> Admin (menu, settings, staff, voids, any discount)</label>
    <div class="actions">${u && u.name !== S.user ? '<button class="danger" data-a="del">Remove</button><span class="spacer"></span>' : ''}<button data-a="no">Cancel</button><button class="primary" data-a="save">Save</button></div>`, (el) => {
    el.onclick = async (e) => {
      const a = e.target.dataset.a;
      if (a === 'no') return closeModal();
      try {
        if (a === 'del') {
          closeModal();
          if (!(await confirmBox('Remove ' + u.name + '?', 'They won’t be able to sign in. Their past bills keep their name.', 'Remove', true))) return;
          await api('users/delete', { name: u.name });
        } else if (a === 'save') {
          const pin = $('#u-pin').value;
          if (pin && !/^\d{4,12}$/.test(pin)) return toast('The PIN must be 4–12 digits', true);
          const name = u ? u.name : $('#u-name').value.trim();
          await api('users', { name, pin, admin: $('#u-admin').checked });
          closeModal();
        } else return;
        S.info = await (await fetch('/api/info')).json();
        toast('Saved');
        viewSettings();
      } catch (err) { toast(err.message, true); }
    };
  });
}

boot();
