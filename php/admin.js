// PIXBN back office (PHP edition) — dashboard, POS billing, live tables, kitchen, bills, menu, stock, customers, reports, QR, setup.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, kind = '') => { const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = m; $('#toasts').append(t); setTimeout(() => t.remove(), 4200); };
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* off */ } } };
  let ME = null, cur = '₹';
  const money = n => cur + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const money2 = n => cur + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtTime = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtDate = iso => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ago = iso => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  const kindLabel = k => ({ quick: 'Quick bill', dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery', online: 'Online' }[k] || k);
  // where an order goes: the table, the platform (Swiggy #1234) or the order type
  const whereOf = o => o.kind === 'dine_in' ? o.table : o.kind === 'online' ? `${o.platform || o.table}${o.ext_ref ? ' #' + o.ext_ref : ''}` : kindLabel(o.kind);

  // time-based menus (Menu → Menu timings): categories in a timed menu show only while one of their menus is on
  const tmin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
  const ampm = t => { const m = tmin(t), h = Math.floor(m / 60) % 24; return `${h % 12 || 12}${m % 60 ? ':' + String(m % 60).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`; };
  function menuOn(M, d = new Date()) {
    const now = d.getHours() * 60 + d.getMinutes(), from = tmin(M.from), to = tmin(M.to), days = M.days || [], day = d.getDay(), yday = (day + 6) % 7, okDay = x => !days.length || days.includes(x);
    return from <= to ? okDay(day) && now >= from && now < to : (now >= from && okDay(day)) || (now < to && okDay(yday));
  }
  function catsOff(d = new Date()) {
    const on = {}, when = {}, off = {};
    for (const M of (ME && ME.menu_times) || []) for (const c of M.cats || []) { (when[c] = when[c] || []).push(`${M.name} ${ampm(M.from)}–${ampm(M.to)}`); if (menuOn(M, d)) on[c] = true; }
    for (const c in when) if (!on[c]) off[c] = when[c].join(', ');
    return off;
  }

  let routeGen = 0;   // bumps on every screen change: data that arrives for an earlier screen is dropped
  async function api(a, body, { form, query = '' } = {}) {
    const opt = { credentials: 'same-origin', headers: {} }, gen = routeGen;
    if (body || form) { opt.method = 'POST'; opt.headers['X-CSRF'] = ME?.csrf || ''; if (form) opt.body = form; else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); } }
    let r;
    try { r = await fetch(`api.php?a=${a}${query}`, opt); } catch { throw Object.assign(new Error("Can't reach the server. Check your internet connection."), { offline: true }); }
    const d = await r.json().catch(() => ({ error: 'Unexpected response from the server. Reload the page.' }));
    if (r.status === 401 && a !== 'login' && a !== 'me') { showLogin(); throw new Error('Please sign in again.'); }
    if (r.status === 402 && d.license) { if (ME) ME.license = d.license; showLicense(); throw new Error(d.error); }
    const stamp = r.headers.get('X-PB-V'); if (stamp && ME && ME.stamp && stamp !== ME.stamp && a !== 'me') stampChanged(stamp);
    if (!r.ok) throw Object.assign(new Error(d.error || 'Request failed'), { status: r.status, data: d, offline: r.status >= 502 && r.status <= 504 });
    if (!body && !form && a !== 'me' && gen !== routeGen) throw Object.assign(new Error('stale'), { stale: true });   // only reads; saves always finish
    return d;
  }
  // another device (or this one) changed settings or the menu: refresh what this screen shows, without waiting for a reload
  let stampBusy = false, menuHook = null;
  async function stampChanged(stamp) {
    const [oc, om] = String(ME.stamp).split('.'), [nc, nm] = stamp.split('.');
    ME.stamp = stamp;
    if (nm !== om && menuHook) menuHook();
    if (nc === oc || stampBusy) return;
    stampBusy = true;
    try {
      const me = await api('me'); ME = me; cur = ME.currency || '₹';
      $('#cafeName').textContent = ME.cafe; applyMode(); renderNav();
      const typing = document.activeElement && /input|textarea|select/i.test(document.activeElement.tagName) && $('#view').contains(document.activeElement);
      if (!typing && !$('.overlay') && !['setup', 'customize', 'printers', 'menu', 'pos'].includes(view)) route(); else $$('#nav a, #tabbar a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
      if (view === 'pos' && menuHook) menuHook();
    } catch { /* next poll tries again */ } finally { stampBusy = false; }
  }
  // a discount above this person's limit: an Admin types their username and password on this screen to approve it
  async function withApproval(call) {
    try { return await call(null); } catch (e) {
      if (!e.data?.need_approval) throw e;
      let msg = e.message;
      for (;;) {
        const ap = await new Promise(res => { const m = modal(`<h2>Manager approval</h2><p class="banner warn" style="margin:0">${esc(msg)}</p>
            <label>Admin username<input id="apU" autocomplete="off"></label><label>Password<input id="apP" type="password" autocomplete="off"></label>
            <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="apOk">Approve discount</button></div>`);
          let v = null; const ok = () => { v = { username: $('#apU', m.el).value.trim(), password: $('#apP', m.el).value }; m.close(); };
          $('#apOk', m.el).onclick = ok; $('#apP', m.el).onkeydown = ev => { if (ev.key === 'Enter') ok(); }; $('#apU', m.el).focus();
          new MutationObserver((_, ob) => { if (!m.el.isConnected) { ob.disconnect(); res(v); } }).observe(document.body, { childList: true }); });
        if (!ap) throw Object.assign(new Error('Discount not approved'), { stale: true });
        try { return await call(ap); } catch (e2) { if (!e2.data?.need_approval) throw e2; msg = e2.message; }
      }
    }
  }
  const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { if (!e.stale) toast(e.message, 'bad'); } };

  // ---------- icons ----------
  const P = {
    dashboard: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 7h6V4h-6z"/>',
    reservations: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 14h3"/>',
    tokens: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4M8 9v4M12 9h3v2h-3v2h3"/>',
    cdisplay: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/>',
    floor: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    kitchen: '<path d="M6 13.9A5 5 0 0 1 7 4a5 5 0 0 1 10 0 5 5 0 0 1 1 9.9V20H6z"/><path d="M6 17h12"/>',
    bills: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    stock: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    inventory: '<path d="M9 3h6M10 3v5L5 19a1.5 1.5 0 0 0 1.4 2h11.2a1.5 1.5 0 0 0 1.4-2L14 8V3"/><path d="M7.5 14h9"/>',
    purchases: '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L21 8H6"/><circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/>',
    attendance: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    audit: '<path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    ai: '<path d="M12 3l1.8 4.6L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8zM5 15l.6 1.4L7 17l-1.4.6L5 19l-.6-1.4L3 17l1.4-.6z"/>',
    logins: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5M15 12H3"/>',
    shop: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v8h14v-8M10 21v-5h4v5"/>',
    customers: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3"/>',
    reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
    setup: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15.6H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    subscription: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/><path d="m15 14 1.5 1.5L19 13"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    printers: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/><path d="M18 12h.01"/>',
    print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    wa: '<path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.5-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    tableorders: '<path d="M4 4h16v12H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
    import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
    customize: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    apps: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/><path d="M2 8h3M2 12h3M19 8h3M19 12h3"/>',
    clean: '<path d="M14 3 9 14M6 21l3-7 5 2-2 5z"/><path d="M17 8h4M19 6v4"/>',
  };
  const icon = (k, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] || ''}</svg>`;
  const pic = i => i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy" data-art="${esc(JSON.stringify({ name: i.name, cat: i.cat }))}">` : PBArt.svg(i);
  // A photo that fails to load (deleted, blocked by the host) shows the drawn picture instead
  document.addEventListener('error', e => { const img = e.target; if (img.tagName === 'IMG' && img.dataset.art) { try { img.outerHTML = PBArt.svg(JSON.parse(img.dataset.art)); } catch { /* ignore */ } } }, true);
  const diet = d => `<span class="diet ${esc(d)}" title="${d === 'nonveg' ? 'Non-veg' : d === 'egg' ? 'Egg' : 'Veg'}"></span>`;

  // ---------- navigation ----------
  const VIEWS = [
    ['dashboard', 'Home', 'sales', 'Run'], ['tableorders', 'Table orders', 'waiter', 'Run'], ['pos', 'Take order / POS', 'waiter', 'Run'], ['floor', 'Tables', 'waiter', 'Run'], ['reservations', 'Reservations', 'waiter', 'Run'],
    ['kitchen', 'Kitchen', 'kitchen', 'Run'], ['tokens', 'Token display', 'kitchen', 'Run'], ['bills', 'Bills & history', 'counter', 'Run'], ['cdisplay', 'Customer display', 'counter', 'Run', true],
    ['menu', 'Menu', 'menu', 'Manage'], ['stock', 'Stock', 'menu', 'Manage'], ['inventory', 'Ingredients & recipes', 'menu', 'Manage'], ['purchases', 'Purchases', 'menu', 'Manage'], ['attendance', 'Attendance', 'setup', 'Manage'], ['customers', 'Customers', 'counter', 'Manage'], ['qr', 'QR codes', 'tables', 'Manage'], ['printers', 'Printer setup', 'kitchen', 'Manage'],
    ['reports', 'Reports', 'sales', 'Grow'], ['ai', 'AI assistant', 'setup', 'Grow'], ['audit', 'Audit log', 'setup', 'Grow'], ['logins', 'Login history', 'setup', 'Grow'], ['import', 'Import data', 'setup', 'Grow'], ['setup', 'Setup', 'setup', 'Grow'], ['apps', 'Download app', 'kitchen', 'Grow'], ['shop', 'Shop', 'setup', 'Grow'], ['subscription', 'Subscription', 'setup', 'Grow'],
    ['customize', 'Customize', 'dev', 'Developer'],
  ];
  const APP_COLORS = { pos: 'coral', tableorders: 'teal', floor: 'violet', kitchen: 'amber', bills: 'pink', reports: 'rose', menu: 'green', customers: 'sky', qr: 'indigo', stock: 'olive', inventory: 'green', purchases: 'amber', attendance: 'sky', audit: 'slate', import: 'teal', setup: 'slate', dashboard: 'violet', subscription: 'slate', customize: 'slate', ai: 'violet' };
  let view = null, cleanup = [];
  const UI = () => ME.ui || { nav: {}, features: {}, pay_methods: ['Cash', 'UPI', 'Card'], links: [] };
  const isDev = () => ME.user.role === 'developer';
  const navCfg = k => (UI().nav || {})[k] || {};
  const viewLabel = k => navCfg(k).label || VIEWS.find(v => v[0] === k)?.[1] || k;
  // screens this login may open: the server decides the areas; the developer can hide or reorder screens (but never hides them from themself)
  const SIMPLE_HIDE = ['inventory', 'purchases', 'attendance', 'audit', 'import', 'customers'];
  const simple = () => UI().mode === 'simple';
  function applyMode() { document.body.classList.toggle('simple', simple()); const cb = $('#clockBtn'); if (cb) cb.hidden = simple(); }
  const allowed = () => VIEWS.filter(v => ME.areas.includes(v[2]) && !(v[0] === 'apps' && inApp()) && !(simple() && SIMPLE_HIDE.includes(v[0]) && !isDev()) && (isDev() || (!navCfg(v[0]).hidden && !(navCfg(v[0]).roles_hidden || []).includes(ME.user.role))))
    .map((v, i) => [v, i]).sort((a, b) => (navCfg(a[0][0]).order || a[1] + 1) - (navCfg(b[0][0]).order || b[1] + 1)).map(x => x[0]);
  function renderNav() {
    let grp = '';
    $('#nav').innerHTML = allowed().filter(v => !v[4]).map(([k, , , g]) => {
      const h = g !== grp ? `<div class="nav-grp">${g}</div>` : ''; grp = g;
      return `${h}<a href="#${k}" data-v="${k}">${icon(k)}<span>${esc(viewLabel(k))}</span><span class="badge" data-b="${k}" hidden></span></a>`;
    }).join('');
    // phone: app-style tab bar with the four most-used screens + "More"
    const pick = ['dashboard', 'tableorders', 'pos', 'floor', 'kitchen', 'bills'].filter(k => allowed().some(v => v[0] === k)).slice(0, 4);
    $('#tabbar').innerHTML = pick.map(k => `<a href="#${k}" data-v="${k}">${icon(k === 'dashboard' ? 'home' : k)}<span>${esc(viewLabel(k).replace(' / POS', ''))}</span><span class="badge" data-b="${k}" hidden></span></a>`).join('')
      + `<button type="button" id="tabMore">${icon('more')}<span>More</span></button>`;
    $('#tabMore').onclick = () => $('#side').classList.add('open');
  }
  addEventListener('hashchange', route);
  document.addEventListener('click', e => { if (e.target.closest('#waSum')) sendSummary().catch(err => toast(err.message, 'bad')); });
  // where each login starts: cashier → POS, waiter → POS (dine-in), kitchen → Kitchen; owners → Home
  const LAND = { cashier: 'pos', waiter: 'pos', kitchen: 'kitchen' };
  const homeView = () => { const l = LAND[ME.user.role]; return l && allowed().some(v => v[0] === l) ? l : allowed()[0][0]; };
  function route() {
    if (!ME) return;
    const h = location.hash.slice(1).split('?')[0];
    const list = allowed();
    view = list.some(v => v[0] === h) ? h : homeView();
    $$('#nav a, #tabbar a').forEach(a => a.classList.toggle('on', a.dataset.v === view));
    $('#title').textContent = viewLabel(view);
    $('#tsub').textContent = `${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · ${ME.cafe}`;
    document.title = `${$('#title').textContent} · ${ME.cafe}`;
    $('#side').classList.remove('open');
    cleanup.forEach(f => f()); cleanup = []; routeGen++;
    $$('.overlay').forEach(o => o.remove());   // a pop-up from the last screen never stays over the new one
    $('#view').innerHTML = '<div class="empty">Loading…</div>';
    document.body.classList.toggle('kiosk', view === 'cdisplay' || (view === 'tokens' && document.body.classList.contains('kiosk-on')));
    ({ dashboard, tableorders, pos, floor, reservations, kitchen, tokens, cdisplay, bills, menu, stock, inventory, purchases, attendance, audit, logins, shop, ai, customers, reports, qr, printers, imports, setup, apps, subscription, customize })[view === 'import' ? 'imports' : view]();
  }
  const every = (fn, ms) => { const t = setInterval(() => { if (!document.hidden) fn(); }, ms); cleanup.push(() => clearInterval(t)); };
  $('#menuBtn').onclick = () => { if (document.body.classList.contains('navhide')) document.body.classList.toggle('navpeek'); else $('#side').classList.toggle('open'); };
  // big screens: the side panel stays out of the way. ☰ brings it in; a tap anywhere outside it (or on a menu link) puts it away. 📌 keeps it open for good.
  const wide = () => matchMedia('(min-width: 981px)').matches;
  const navClose = () => document.body.classList.remove('navpeek');
  function navAuto() {
    const pinned = store.get('pb.navPin', false);
    $('#navPin').classList.toggle('on', pinned); $('#navPin').title = pinned ? 'Let the menu hide (open it with ☰)' : 'Keep the menu open';
    if (pinned || !wide()) { document.body.classList.remove('navhide', 'navpeek'); return; }
    document.body.classList.add('navhide');
  }
  document.addEventListener('pointerdown', e => { if (document.body.classList.contains('navpeek') && !e.target.closest('#side, #menuBtn')) navClose(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') navClose(); });
  $('#side').addEventListener('click', e => { if (e.target.closest('#nav a')) navClose(); });
  $('#navPin').onclick = () => { store.set('pb.navPin', !store.get('pb.navPin', false)); navAuto(); };
  addEventListener('resize', () => navAuto());
  $('#side').addEventListener('click', e => { if (e.target === $('#side')) $('#side').classList.remove('open'); });
  $('#themeBtn').onclick = () => { const d = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = d; store.set('pb.theme', d); };

  // ---------- install as an app (Android / Windows / Mac via Chrome or Edge) ----------
  let installEvt = null;
  // inside the PIXBN Android or Windows app, or the installed browser app: no need to offer the download
  try { if (/[?&]app=1\b/.test(location.search)) localStorage.setItem('pb.inApp', '1'); } catch { /* storage blocked */ }
  const inApp = () => !!window.PixberryApp || /PixberryApp/.test(navigator.userAgent) || isApp() || (() => { try { return localStorage.getItem('pb.inApp') === '1'; } catch { return false; } })();
  const isApp = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches || navigator.standalone === true;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (view === 'apps') apps(); });
  addEventListener('appinstalled', () => { installEvt = null; toast('PIXBN app installed ✓', 'ok'); if (view === 'apps') apps(); });

  // ---------- login & boot ----------
  function showLogin() { window.pbBootDone && window.pbBootDone(); ME = null; $('#app').hidden = true; $('#login').hidden = false; $('#lu').focus(); }
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); $('#le').textContent = '';
    try { await api('login', { username: $('#lu').value.trim(), password: $('#lp').value }); $('#lp').value = ''; await boot(); }
    catch (err) { $('#le').textContent = err.message; }
  });
  $('#logout').onclick = async () => { await api('logout', {}).catch(() => {}); location.reload(); };
  async function boot() {
    try { ME = await api('me'); } catch { return showLogin(); }
    cur = ME.currency || '₹';
    $('#login').hidden = true; $('#app').hidden = false;
    $('#cafeName').textContent = ME.cafe; $('#who').textContent = ME.user.name; $('#whoRole').textContent = ME.user.role; refreshOnShift(); setInterval(() => { if (!document.hidden) refreshOnShift(); }, 60000); $('#whoAv').textContent = (ME.user.name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    if (ME.license?.locked) { window.pbBootDone && window.pbBootDone(); return showLicense(); }
    const land = LAND[ME.user.role];   // opening the app: straight to this login's own screen
    if (land) { if (ME.user.role === 'waiter') Object.assign(posState, { kind: 'dine_in', order: null }); history.replaceState(null, '', '#' + homeView()); }
    licBanner(); applyMode(); renderNav(); route(); dropOldDay(); watchOrders(); navAuto(); window.pbBootDone && window.pbBootDone(); syncOffline(); setInterval(syncOffline, 20000); if (!window.__pbStation) window.__pbStation = setInterval(stationTick, 2500);
    if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // ---------- subscription ----------
  const licText = l => l.status === 'trial' ? `Free trial: ${l.days_left} day${l.days_left === 1 ? '' : 's'} left`
    : l.status === 'expiring' ? `Subscription ends in ${l.days_left} day${l.days_left === 1 ? '' : 's'} (${l.exp})`
    : l.status === 'grace' ? `Subscription ended on ${l.exp}. The app locks in ${l.grace_days + l.days_left} day(s)`
    : l.status === 'expired' ? `${l.plan === 'Free trial' ? 'Free trial' : 'Subscription'} ended on ${l.exp}`
    : l.status === 'ended' ? 'Subscription ended by the owner' : `Active until ${l.exp}`;
  function licBanner() {
    const l = ME.license, box = $('#licBanner');
    if (!l || l.status === 'active') { box.innerHTML = ''; return; }
    const cls = l.status === 'trial' ? 'info' : l.status === 'expiring' ? 'warn' : 'bad';
    box.innerHTML = `<div class="banner ${l.error ? 'bad' : cls}"><span><b>${esc(licText(l))}.</b> ${l.error ? `<b>Your licence key is saved but can't be checked:</b> ${esc(l.error)}` : l.status === 'trial' ? 'Activate a licence key to keep using PIXBN after the trial.' : 'Renew to keep billing and QR ordering running.'}</span>${ME.areas.includes('setup') ? '<a class="btn sm" href="#subscription">Enter licence key</a>' : ''}</div>`;
  }
  async function activate(key) {
    const c = await api('license_activate', { key, check: true }), h = c.have || {};
    let reset = false;
    if (Object.values(h).some(n => n > 0)) { const pick = await askReset(c); if (!pick) throw new Error('Activation cancelled. Nothing was changed.'); reset = pick === 'reset'; }
    await api('license_activate', { key, reset, confirm: reset ? 'RESET' : undefined });
    ME = await api('me');
    toast(`Licence activated · ${licText(ME.license)}${reset ? ' · trial data cleared' : ''}`, 'ok');
  }
  // the key is good: keep the records made so far, or clear the trial data and start fresh
  function askReset(c) {
    const h = c.have, n = (k, one, many) => `${h[k]} ${h[k] === 1 ? one : many}`;
    return new Promise(res => {
      let pick = 'keep', done = false;
      const m = modal(`<h2>Activate your licence</h2>
        <p class="banner ok" style="margin:0">✓ The key is valid${c.plan ? ` · ${esc(c.plan)}` : ''} · until ${esc(c.exp)}</p>
        <p style="margin:0">This website already has records from before. What should happen to them?</p>
        <div class="act-pick">
          <label class="act-opt on" data-pick="keep"><input type="radio" name="actp" value="keep" checked><div><b>Continue with the log</b><span>Keep everything as it is: ${n('bills', 'bill', 'bills')}, ${n('khata', 'khata entry', 'khata entries')}, ${n('shifts', 'attendance record', 'attendance records')} and the audit and login history.</span></div></label>
          <label class="act-opt" data-pick="reset"><input type="radio" name="actp" value="reset"><div><b>Reset the log</b><span>Clear the trial data and start fresh: all bills and KOTs, QR orders, khata, attendance, customer totals, the audit log and login history. <b>Menu, staff logins, tables, stock and settings are kept.</b></span></div></label>
        </div>
        <label id="actConf" hidden><span>Type <b>RESET</b> to confirm. This cannot be undone.</span><input id="actRs" autocomplete="off" placeholder="RESET"></label>
        <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary lg" id="actGo">Activate and keep my records</button></div>`);
      const sync = () => { $$('.act-opt', m.el).forEach(o => o.classList.toggle('on', o.dataset.pick === pick)); $('#actConf', m.el).hidden = pick !== 'reset';
        const go = $('#actGo', m.el); go.textContent = pick === 'reset' ? 'Activate and clear trial data' : 'Activate and keep my records'; go.className = 'btn lg ' + (pick === 'reset' ? 'danger' : 'primary');
        go.disabled = pick === 'reset' && $('#actRs', m.el).value.trim().toUpperCase() !== 'RESET'; };
      m.el.addEventListener('change', e => { if (e.target.name === 'actp') { pick = e.target.value; sync(); if (pick === 'reset') $('#actRs', m.el).focus(); } });
      $('#actRs', m.el).oninput = sync;
      $('#actGo', m.el).onclick = () => { done = true; m.close(); res(pick); };
      const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) res(null); } }); obs.observe(document.body, { childList: true });
      sync();
    });
  }
  function showLicense() {
    const l = ME?.license || {}, admin = ME?.areas.includes('setup');
    $('#app').hidden = true; const box = $('#login'); box.hidden = false; box.className = 'center';
    box.innerHTML = `<div class="card narrow" style="width:min(520px,100%)"><div class="row"><div class="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 22V11a6 6 0 0 1 6-6h11" fill="none" stroke="#2563eb" stroke-width="5.2" stroke-linecap="butt"/></svg></div><div><h1>${esc(ME?.cafe || 'PIXBN')}</h1><div class="muted">Subscription</div></div></div>
      <p class="banner bad" style="margin:0"><b>${esc(licText(l))}.</b> Billing, the kitchen screen and guest QR ordering are paused until the subscription is renewed.</p>
      ${l.error ? `<p class="banner warn" style="margin:0">${esc(l.error)}</p>` : ''}
      ${admin ? `<label>Licence key from your provider<textarea id="lkey" class="lic-key" placeholder="PBX1.…" spellcheck="false"></textarea></label><p class="hint" id="lerr" role="alert" style="color:var(--bad);margin:0"></p>
        <button class="btn primary lg" id="lact">Activate</button>` : '<p>Ask the café owner to renew the subscription, then sign in again.</p>'}
      <button class="btn ghost" id="lout">Sign out</button></div>`;
    $('#lout').onclick = async () => { await api('logout', {}).catch(() => {}); location.reload(); };
    if (admin) $('#lact').onclick = async () => { $('#lerr').textContent = ''; try { await activate($('#lkey').value); location.reload(); } catch (e) { $('#lerr').textContent = e.message; } };
  }

  // ---------- live order watch: badges + chime ----------
  let seenNew = null, audio = null, liveOrders = [], lastCalls = null, lastQr = null;
  // ---------- alert sounds (made in the browser: no sound files to upload) ----------
  // waiter devices: loud "ring-ring" for QR orders waiting · kitchen screens: "ding-dong" bell for new KOTs · tables calling: soft chime
  const snd = () => ({ on: true, repeat: true, vol: 0.9, ...store.get('pb.sound', {}) });
  const ctx = () => { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume().catch(() => {}); return audio; };
  function tone(at, freq, len, type, vol) { const a = ctx(), o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = freq; o.connect(g); g.connect(a.destination);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + len); o.start(at); o.stop(at + len + 0.02); }
  const SOUNDS = {
    waiter: v => { const t = ctx().currentTime; for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) tone(t + r * 0.75 + k * 0.11, k % 2 ? 1760 : 1320, 0.09, 'square', v * 0.35); },   // phone-like ring, twice
    kitchen: v => { const t = ctx().currentTime; [[988, 0], [784, 0.42], [988, 0.84], [784, 1.26]].forEach(([f, d]) => { tone(t + d, f, 0.7, 'sine', v); tone(t + d, f * 2, 0.4, 'sine', v * 0.25); }); },   // ding-dong bell, twice
    call: v => { const t = ctx().currentTime; [880, 1320].forEach((f, i) => tone(t + i * 0.18, f, 0.3, 'sine', v * 0.5)); },
  };
  function play(kind) {
    const c = snd(); if (!c.on) return;
    try { SOUNDS[kind](Number(c.vol) || 0.9); } catch { /* no audio */ }
    if (navigator.vibrate && kind !== 'call') try { navigator.vibrate(kind === 'waiter' ? [250, 120, 250, 120, 250] : [500, 200, 500]); } catch { /* ignore */ }
    soundHint();
  }
  const chime = () => play('call');
  // browsers keep sound off until the page is tapped once: say so, and switch it on with that tap
  function soundHint() {
    const need = snd().on && (!audio || audio.state !== 'running');
    let b = $('#sndHint');
    if (!need) { if (b) b.remove(); return; }
    if (b || !$('#licBanner')) return;
    b = document.createElement('button'); b.id = 'sndHint'; b.className = 'banner warn snd-hint'; b.type = 'button';
    b.innerHTML = '🔔 <b>Tap here to turn on order sounds</b> on this device';
    b.onclick = () => { ctx(); play('call'); setTimeout(soundHint, 300); };
    $('#licBanner').after(b);
  }
  document.addEventListener('pointerdown', () => { if (audio && audio.state === 'suspended') audio.resume().then(soundHint).catch(() => {}); else if (!audio && snd().on) { try { ctx(); setTimeout(soundHint, 200); } catch { /* ignore */ } } }, { capture: true });
  // small sound switch shown on Table orders and Kitchen
  const soundBar = kind => { const c = snd(); return `<div class="row snd-bar"><span class="hint">Sound on this device:</span>
      <button class="btn sm ${c.on ? 'violet' : ''}" data-snd="on">${c.on ? '🔔 On' : '🔕 Off'}</button>
      <label class="check" style="font-size:13px"><input type="checkbox" data-snd="repeat" ${c.repeat ? 'checked' : ''}> Repeat until handled</label>
      <input type="range" min="0.2" max="1" step="0.1" value="${c.vol}" data-snd="vol" aria-label="Volume" style="width:110px;min-height:0">
      <button class="btn sm" data-snd="test" data-k="${kind}">Test</button></div>`; };
  document.addEventListener('click', e => { const b = e.target.closest('[data-snd]'); if (!b || b.type === 'checkbox' || b.type === 'range') return; const c = snd();
    if (b.dataset.snd === 'on') { c.on = !c.on; store.set('pb.sound', c); const bar = b.closest('.snd-bar'); bar.outerHTML = soundBar(bar.querySelector('[data-k]')?.dataset.k || 'waiter'); if (c.on) play('call'); soundHint(); }
    if (b.dataset.snd === 'test') play(b.dataset.k); });
  document.addEventListener('change', e => { const b = e.target.closest('[data-snd]'); if (!b) return; const c = snd(); if (b.dataset.snd === 'repeat') c.repeat = b.checked; if (b.dataset.snd === 'vol') { c.vol = Number(b.value); play('call'); } store.set('pb.sound', c); });
  let lastWaiterRing = 0, lastKitchenRing = 0;
  const isKitchenScreen = () => view === 'kitchen' || ME.user.role === 'kitchen';
  const isWaiterDevice = () => ME.areas.includes('waiter') && !isKitchenScreen();
  // one kitchen ticket per KOT: a second round at a table never touches the first one
  const tickets = orders => orders.filter(o => o.status !== 'cancelled').flatMap(o => Object.entries(o.kots || {}).map(([k, v]) => ({ o, kot: Number(k), st: v.s, t: v.t, lines: o.items.filter(l => (l.kot || 1) === Number(k)) })))
    .filter(x => x.lines.length && ['new', 'preparing', 'ready'].includes(x.st));
  const BV = {};
  const applyB = () => Object.entries(BV).forEach(([k, n]) => $$(`[data-b="${k}"]`).forEach(b => { b.hidden = !n; b.textContent = n; }));
  const setB = (k, n) => { BV[k] = n; applyB(); };
  // Today's orders are copied onto this device so staff can still see who ate what if the server or internet goes down.
  // The copy holds one day only: a new day replaces it.
  function saveDay(orders) {
    try {
      const today = ME.today, keep = orders.filter(o => o.created_at && (new Date(o.created_at).toISOString().slice(0, 10) === today || new Date(o.created_at).toLocaleDateString('en-CA') === today || !o.paid));
      localStorage.setItem('pb.dayCache', JSON.stringify({ day: today, saved_at: new Date().toISOString(), cafe: ME.cafe, currency: cur, gst: ME.gst, bill: ME.bill, upi_id: ME.upi_id, orders: keep }));
    } catch { /* storage full or off */ }
  }
  const offQ = () => store.get('pb.offq', []);
  let offBusy = false;
  async function syncOffline() {
    const q = offQ(); if (!q.length || offBusy || !ME) return;
    offBusy = true; let n = 0;
    try {
      for (const x of q) {
        try {
          const o = await api('pos_order', x.body);
          if (!o.paid) await api('pay', { id: o.id, discount: x.pay.discount, payments: x.pay.payments, offline_at: x.at, approver: x.pay.approver || undefined });
          store.set('pb.offq', offQ().filter(y => y.ref !== x.ref)); n++;
        } catch (e) { if (e.offline) break; x.err = e.message; store.set('pb.offq', offQ().map(y => y.ref === x.ref ? x : y)); }
      }
    } finally { offBusy = false; }
    if (n) { toast(`${n} offline bill${n > 1 ? 's' : ''} saved to the server ✓`, 'ok'); refreshOrders().catch(() => {}); }
  }
  addEventListener('online', () => syncOffline());
  function dropOldDay() { try { const d = JSON.parse(localStorage.getItem('pb.dayCache') || 'null'); if (d && d.day !== ME.today) localStorage.removeItem('pb.dayCache'); } catch { /* ignore */ } }
  async function refreshOrders() {
    if (!ME || !ME.areas.includes('kitchen')) return [];
    let orders;
    try { orders = await api('orders'); } catch (e) { offlineBanner(true); throw e; }
    offlineBanner(false); liveOrders = orders; saveDay(orders);
    const fresh = new Set(tickets(orders).filter(x => x.st === 'new').map(x => x.o.id + ':' + x.kot));
    // kitchen screen: bell for each new KOT; repeats while a ticket is still waiting to be started
    const newKot = seenNew && [...fresh].some(k => !seenNew.has(k));
    if (isKitchenScreen()) {
      if (newKot) { play('kitchen'); lastKitchenRing = Date.now(); if (view !== 'kitchen') toast('New order for the kitchen'); }
      else if (fresh.size && snd().repeat && Date.now() - lastKitchenRing > 20000) { play('kitchen'); lastKitchenRing = Date.now(); }
    }
    seenNew = fresh;
    setB('kitchen', fresh.size);
    printIncoming(orders);
    try {
      const { calls, qr } = await api('calls');
      if (lastCalls !== null && calls > lastCalls) { chime(); if (view !== 'floor') toast('A table is calling: see Tables'); }
      // waiter devices: ring for a new QR order; ring again every 15 s while orders wait for a waiter
      if (isWaiterDevice()) {
        if (lastQr !== null && qr > lastQr) { play('waiter'); lastWaiterRing = Date.now(); if (view !== 'tableorders') toast(`New QR order waiting for confirmation (${qr})`); }
        else if (qr && snd().repeat && Date.now() - lastWaiterRing > 15000) { play('waiter'); lastWaiterRing = Date.now(); }
      }
      lastCalls = calls; lastQr = qr; setB('floor', calls); setB('tableorders', qr);
    } catch { /* ignore */ }
    return orders;
  }
  function offlineBanner(on) {
    let b = $('#offBanner');
    if (!on) { if (b) b.remove(); return; }
    if (b) return;
    b = document.createElement('div'); b.id = 'offBanner'; b.className = 'banner bad off-banner';
    b.innerHTML = `<span><b>Can't reach the server.</b> Today's orders saved on this device are still available.</span><a class="btn sm" href="offline.html">Open today's backup</a>`;
    $('#licBanner').after(b);
  }
  let lowSeen = null;
  async function watchAlerts() {
    try { const a = await api('alerts'); setB('stock', a.items.length); setB('inventory', a.ingredients.length); setB('reservations', a.resv);
      const now = [...a.items.map(i => `${i.name} (${i.stock} left)`), ...a.ingredients.map(i => `${i.name} (${+i.stock.toFixed(2)} ${i.unit})`)];
      if (lowSeen) { const fresh = now.filter(x => !lowSeen.some(y => y.split(' (')[0] === x.split(' (')[0])); if (fresh.length) toast('Running low: ' + fresh.slice(0, 3).join(', ') + (fresh.length > 3 ? ` +${fresh.length - 3} more` : ''), 'bad'); }
      lowSeen = now; } catch { /* offline: try again later */ }
  }
  function watchOrders() { watchAlerts(); setInterval(() => { if (!document.hidden) watchAlerts(); }, 60000); refreshOrders().catch(() => {}); setTimeout(soundHint, 1500); setInterval(() => { refreshOrders().catch(() => {}); }, 5000); }

  // ---------- money rules (mirror of the server) ----------
  const gstOn = () => ME.gst?.on !== false;
  const lineRate = (l, orderRate) => !gstOn() ? 0 : orderRate != null && orderRate !== '' ? Number(orderRate) : l && l.gst != null && l.gst !== '' ? Number(l.gst) : Number(ME.gst?.rate || 0);
  // { sub, discount, tax, total, by: { '5': tax, '18': tax } }: discount comes off before GST, shared across lines
  function calcLines(lines, discount = 0, orderRate = null) {
    const sub = Math.round(lines.reduce((a, l) => a + l.price * l.qty, 0) * 100) / 100;
    discount = Math.max(0, Math.min(discount, sub)); const by = {};
    for (const l of lines) { const amt = l.price * l.qty; if (amt <= 0) continue; const base = amt - (sub ? discount * amt / sub : 0), r = lineRate(l, orderRate) / 100;
      const t = ME.gst?.mode === 'inclusive' ? base - base / (1 + r) : base * r; const k = String(Math.round(r * 10000) / 100); by[k] = (by[k] || 0) + t; }
    Object.keys(by).forEach(k => { by[k] = Math.round(by[k] * 100) / 100; if (!(by[k] > 0)) delete by[k]; });
    const tax = Math.round(Object.values(by).reduce((a, x) => a + x, 0) * 100) / 100;
    const total = ME.gst?.mode === 'inclusive' ? Math.round((sub - discount) * 100) / 100 : Math.round((sub - discount + tax) * 100) / 100;
    return { sub, discount, tax, total, by };
  }
  // the first fix is often a rough network guess (±400 m) while GPS locks on: listen up to 15 s and keep the most precise one
  const bestFix = (wait = 15000, good = 30) => new Promise((res, rej) => {
    let best = null, id = null, done = false;
    const finish = err => { if (done) return; done = true; if (id !== null) navigator.geolocation.clearWatch(id); clearTimeout(tm); best ? res(best) : rej(err || { code: 3 }); };
    const tm = setTimeout(() => finish(), wait);
    id = navigator.geolocation.watchPosition(p => { const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
      if (!best || f.accuracy < best.accuracy) best = f; if (f.accuracy <= good) finish(); },
      e => { if (e.code === 1 || !best) finish(e); }, { enableHighAccuracy: true, timeout: wait, maximumAge: 0 });
  });
  function slideBar(bar) {
    if (!bar || bar._slide) return; bar._slide = true;
    const wrap = document.createElement('div'); wrap.className = 'slidebar'; bar.before(wrap); wrap.append(bar);
    const mk = (d, t) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sb-arr ' + (d < 0 ? 'l' : 'r'); b.setAttribute('aria-label', t); b.textContent = d < 0 ? '‹' : '›';
      b.onclick = () => bar.scrollBy({ left: d * bar.clientWidth * .7, behavior: 'smooth' }); wrap.append(b); return b; };
    const L = mk(-1, 'Scroll categories left'), R = mk(1, 'Scroll categories right');
    const upd = () => { const max = bar.scrollWidth - bar.clientWidth; L.hidden = bar.scrollLeft <= 2; R.hidden = bar.scrollLeft >= max - 2; };
    bar.addEventListener('scroll', upd, { passive: true }); new ResizeObserver(upd).observe(bar); upd();
    bar.addEventListener('wheel', e => { if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); bar.scrollLeft += e.deltaY; }, { passive: false });
    let x0 = null, s0 = 0, moved = false;
    bar.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; x0 = e.clientX; s0 = bar.scrollLeft; moved = false; });
    addEventListener('pointermove', e => { if (x0 === null) return; const dx = e.clientX - x0; if (Math.abs(dx) > 5) { moved = true; bar.classList.add('dragging'); } if (moved) bar.scrollLeft = s0 - dx; });
    addEventListener('pointerup', () => { x0 = null; setTimeout(() => bar.classList.remove('dragging')); });
    bar.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);   // a drag is not a tap on a category
  }
  const calc = (sub, discount = 0) => calcLines([{ price: sub, qty: 1 }], discount);
  // parcel (packing) charge on takeaway bills: same rule as the server's parcel_charge()
  // st: the bill's own choice: 0 follow Setup, 1 removed from this bill, 2 added to this bill by the cashier
  const parcelFor = (kind, lines, st = 0) => { const p = ME.parcel; if (!p || !lines.length || !(p.amount > 0) || st === 1) return 0;
    if (st !== 2 && (!p.on || !p.kinds.includes(kind))) return 0;
    return p.mode === 'item' ? Math.round(p.amount * lines.reduce((a, l) => a + l.qty, 0) * 100) / 100 : p.amount; };
  const pLine = (amt, label) => amt > 0 ? [{ id: 0, name: (label || '').trim() || ME.parcel?.label || 'Parcel charge', price: amt, qty: 1, gst: null, charge: true }] : [];
  const billLines = o => [...(o.items || []), ...pLine(+o.parcel || 0, o.parcel_label)];
  // the parcel charge on one bill: the amount typed on it, else the Setup rule (st 1 = removed on an older bill)
  const parcelOn = (kind, lines, amt, st = 0) => !lines.length ? 0 : amt != null && amt !== '' ? Math.max(0, Math.round(Number(amt) * 100) / 100) : parcelFor(kind, lines, st);   // dishes + parcel charge: what the bill is totalled and printed on
  const gstLabel = by => { const ks = Object.keys(by || {}).sort((a, b) => a - b); return ks.length ? 'GST ' + ks.map(k => k + '%').join(' + ') : 'GST'; };
  // the bill's GST lines: per rate, as CGST + SGST halves (or one GST line)
  const gstRows = (o, split) => { if (!gstOn() || !o.tax) return [];
    const by = o.gst_info && Object.keys(o.gst_info).length ? o.gst_info : { [String(ME.gst?.rate || 0)]: o.tax };
    return Object.keys(by).sort((a, b) => a - b).flatMap(k => split ? [[`CGST ${k / 2}%`, halves(by[k])[0]], [`SGST ${k / 2}%`, halves(by[k])[1]]] : [[`GST ${k}%`, by[k]]]); };

  const upiUri = o => ME.upi_id ? `upi://pay?pa=${encodeURIComponent(ME.upi_id)}&pn=${encodeURIComponent(ME.cafe)}&am=${o.total.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Bill ' + o.number)}` : '';
  const halves = tax => { const cg = Math.floor(Math.round(tax * 100) / 2) / 100; return [cg, Math.round((tax - cg) * 100) / 100]; };
  const qrSvg = text => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };

  // ---------- printing: paper size, theme and section order come from the developer's Customize screen ----------
  const PAPERS = { 58: ['58 mm thermal', 48], 80: ['80 mm thermal', 72], a5: ['A5 sheet', 128], a4: ['A4 sheet', 190], custom: ['Custom width', 0] };
  const SECTIONS = {
    bill: [['logo', 'Logo'], ['header', 'Café name'], ['address', 'Address, phone, GSTIN'], ['title', 'Title (e.g. TAX INVOICE)'], ['info', 'Bill no., date, table'], ['customer', 'Customer'],
      ['items', 'Items'], ['totals', 'Totals & GST'], ['payments', 'Payments'], ['upi', 'UPI pay QR (unpaid bills)'], ['footer', 'Footer message']],
    kot: [['title', 'Title (KOT no.)'], ['where', 'Table / order type'], ['info', 'Order no. & time'], ['items', 'Items'], ['note', 'Kitchen note']],
  };
  const PRINT_DEFAULT = {
    bill: { paper: '80', width: 72, margin: 3, theme: 'classic', size: 12, title: '', item_style: 'two_line', gst_split: true, sections: SECTIONS.bill.map(x => x[0]), hidden: [] },
    kot: { paper: '80', width: 72, margin: 3, theme: 'classic', size: 12, title: 'KOT', item_size: 15, prices: false, sections: SECTIONS.kot.map(x => x[0]), hidden: [] },
  };
  const printCfg = (kind, over) => ({ ...PRINT_DEFAULT[kind], ...((over || UI().print || {})[kind] || {}) });
  function printDoc(body, c) {
    const w = c.paper === 'custom' ? c.width : (PAPERS[c.paper] || PAPERS[80])[1];
    const page = c.paper === 'a4' ? 'A4' : c.paper === 'a5' ? 'A5' : `${w + 2 * c.margin}mm auto`;
    const sans = c.theme === 'modern', tight = c.theme === 'compact', sz = Number(c.size) || 12;
    return `<!doctype html><html><head><meta charset="utf-8"><title>Print</title><style>
      @page { size: ${page}; margin: ${c.margin}mm; } html { background: #fff; }
      body { font: ${sz}px/${tight ? 1.18 : 1.38} ${sans ? 'Arial, Helvetica, sans-serif' : 'ui-monospace, Menlo, Consolas, monospace'}; color: #000; width: ${w}mm; max-width: 100%; margin: 0; }
      h1 { font-size: ${sz + (sans ? 6 : 4)}px; text-align: center; margin: 0 0 2px; ${sans ? 'text-transform: uppercase; letter-spacing: .04em;' : ''} }
      .c { text-align: center; } .r { text-align: right; } .ttl { text-align: center; font-weight: 700; ${sans ? 'letter-spacing: .12em;' : ''} margin: 2px 0; }
      hr { border: 0; border-top: 1px ${sans ? 'solid' : tight ? 'dotted' : 'dashed'} #000; margin: ${tight ? 3 : 6}px 0; }
      table { width: 100%; border-collapse: collapse; } td, th { vertical-align: top; padding: ${tight ? 0 : 1}px 0; } td.r, th.r { padding-left: 5px; white-space: nowrap; } th { text-align: left; border-bottom: 1px solid #000; font-size: ${sz - 1}px; }
      .big td { font-size: ${sz + 3}px; font-weight: 700; } ${sans ? '.big td { border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 3px 0; }' : ''}
      .logo { max-width: 40mm; max-height: 20mm; display: block; margin: 0 auto 4px; } .qr svg { width: 34mm; height: 34mm; }
      .kot li { font-size: ${Number(c.item_size) || 15}px; font-weight: 700; margin: ${tight ? 1 : 3}px 0; } ul { padding-left: 14px; margin: 4px 0; } .where { font-size: ${sz + 4}px; font-weight: 700; text-align: center; }
      .kno { display: inline-block; border: 3px solid #000; border-radius: 6px; padding: 0 8px; font-size: ${sz + 14}px; line-height: 1.15; }
      .tbl { background: #000; color: #fff; text-align: center; font-size: ${sz + 20}px; font-weight: 800; line-height: 1.1; padding: 4px 2px; margin: 4px 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .tbl small { display: block; font-size: ${sz - 2}px; font-weight: 700; letter-spacing: .2em; }
      .ono { text-align: center; font-size: ${sz + 10}px; font-weight: 800; border: 2px solid #000; margin: 4px 0 2px; padding: 2px 0; }
    </style></head><body>${body}</body></html>`;
  }
  // print what is in the hidden print frame: browser dialog, or Android's printing inside the PIXBN app
  function framePrint(f) {
    if (window.PixberryApp && window.PixberryApp.print) { try { window.PixberryApp.print('<!doctype html>' + f.contentDocument.documentElement.outerHTML); return; } catch { /* fall back */ } }
    f.contentWindow.focus(); f.contentWindow.print();
  }
  function printHtml(body) {
    const kind = body.includes('class="doc kot"') ? 'kot' : 'bill';
    const f = $('#printFrame'), d = f.contentDocument;
    d.open(); d.write(printDoc(body, printCfg(kind))); d.close();
    setTimeout(() => framePrint(f), 250);
  }
  // join the visible sections in the chosen order, with a rule between groups
  function arrange(kind, c, parts, groups) {
    let out = '', last = null;
    for (const k of c.sections) { if ((c.hidden || []).includes(k)) continue; const h = parts[k]; if (!h) continue; if (last && groups[k] !== last) out += '<hr>'; out += h; last = groups[k]; }
    return `<div class="doc ${kind}">${out}</div>`;
  }
  // who took the order / sent this KOT
  const waiterOf = (o, kotNo) => (kotNo && o.kots && o.kots[kotNo] && o.kots[kotNo].w) || o.waiter || '';
  function billHtml(o, over) {
    const c = printCfg('bill', over), b = ME.bill || {}, gst = ME.gst || {};
    const items = c.item_style === 'one_line'
      ? `<table><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amt</th></tr>${billLines(o).map(l => `<tr><td>${esc(l.name)}</td><td class="r">${l.qty}</td><td class="r">${money2(l.price)}</td><td class="r">${money2(l.qty * l.price)}</td></tr>`).join('')}</table>`
      : `<table>${billLines(o).map(l => `<tr><td>${esc(l.name)}<br>${l.qty} × ${money2(l.price)}</td><td class="r">${money2(l.qty * l.price)}</td></tr>`).join('')}</table>`;
    const tax = gstRows(o, c.gst_split).map(([l, v]) => `<tr><td>${l}</td><td class="r">${money2(v)}</td></tr>`).join('');
    const parts = {
      logo: b.logo ? `<img class="logo" src="${location.href.replace(/admin\.php.*$/, '') + esc(b.logo)}" alt="">` : '',
      header: `<h1>${esc(ME.cafe)}</h1>`,
      address: b.address || b.phone || (b.gstin && gstOn()) ? `<div class="c">${esc(b.address || '')}${b.phone ? '<br>Ph: ' + esc(b.phone) : ''}${b.gstin && gstOn() ? '<br>GSTIN: ' + esc(b.gstin) : ''}</div>` : '',
      title: (c.title ? `<div class="ttl">${esc(c.title)}</div>` : '') + (o.kind === 'takeaway' && !o.part ? `<div class="where" style="font-size:22px;margin:4px 0">TOKEN ${esc(o.number)}</div>` : ''),
      info: `<table><tr><td>Bill #${o.number}</td><td class="r">${fmtDate(o.created_at)}</td></tr><tr><td>${esc(kindLabel(o.kind))}${o.kind === 'dine_in' ? ' · ' + esc(o.table) + (o.party > 1 ? ' (Group ' + o.party + ')' : '') : ''}</td><td class="r">${o.paid ? 'PAID' : 'UNPAID'}</td></tr>${o.inv_no ? `<tr><td colspan="2">Invoice No: <b>${esc(o.inv_no)}</b></td></tr>` : o.offline ? '<tr><td colspan="2"><b>OFFLINE BILL</b> · invoice no. given when synced</td></tr>' : ''}${o.part ? `<tr><td colspan="2"><b>Split bill: ${esc(o.part)}</b></td></tr>` : ''}${waiterOf(o) ? `<tr><td colspan="2">Waiter: <b>${esc(waiterOf(o))}</b></td></tr>` : ''}</table>`,
      customer: o.customer || o.phone ? `<div>${esc(o.customer || '')} ${esc(o.phone || '')}</div>` : '',
      items,
      totals: `<table><tr><td>Subtotal</td><td class="r">${money2(o.sub)}</td></tr>${o.discount ? `<tr><td>Discount</td><td class="r">−${money2(o.discount)}</td></tr>` : ''}${tax}
        <tr class="big"><td>TOTAL</td><td class="r">${money2(o.total)}</td></tr>${gst.mode === 'inclusive' && o.tax ? '<tr><td colspan="2">(prices include GST)</td></tr>' : ''}</table>`,
      payments: (o.payments || []).length ? `<table>${o.payments.map(p => `<tr><td>Paid · ${esc(p.method)}${p.person ? ' · ' + esc(p.person) : ''}</td><td class="r">${money2(p.amount)}</td></tr>`).join('')}</table>` : '',
      upi: !o.paid && ME.upi_id ? `<div class="c">Scan to pay by UPI<div class="qr">${qrSvg(upiUri(o))}</div>${esc(ME.upi_id)}</div>` : '',
      footer: `<div class="c">${esc(b.footer || 'Thank you!')}</div>`,
    };
    return arrange('bill', c, parts, { logo: 'h', header: 'h', address: 'h', title: 'h', info: 'i', customer: 'i', items: 'it', totals: 't', payments: 't', upi: 'u', footer: 'f' });
  }
  function kotHtml(o, kotNo, over) {
    const c = printCfg('kot', over), lines = o.items.filter(l => !kotNo || (l.kot || 1) === kotNo);
    const parts = {
      title: o.void ? `<h1>✕ CANCEL KOT${o.section ? ' · ' + esc(o.section) : ''}</h1><div class="ttl">DO NOT PREPARE${o.voidAll ? ' · WHOLE ORDER CANCELLED' : ''}</div>` : `<h1>${esc(c.title || 'KOT')}${kotNo ? ` <span class="kno">${kotNo}</span>` : ''}${o.section ? ' · ' + esc(o.section) : ''}</h1>`,
      where: o.kind === 'dine_in'
        ? `<div class="tbl"><small>TABLE</small>${esc(o.table)}${o.party > 1 ? `<small>Group ${o.party}</small>` : ''}</div>`
        : `<div class="where">${esc(o.kind === 'online' ? whereOf(o) : kindLabel(o.kind))}</div>`,
      info: `<div class="ono">ORDER #${o.number}</div><div class="c">${fmtTime(new Date().toISOString())}${waiterOf(o, kotNo) ? ' · Waiter: <b>' + esc(waiterOf(o, kotNo)) + '</b>' : ''}</div>`,
      items: `<ul class="kot">${lines.map(l => `<li>${l.qty} × ${esc(l.name)}${c.prices ? ` <span style="font-weight:400">${money2(l.qty * l.price)}</span>` : ''}${l.note ? `<br><small>— ${esc(l.note)}</small>` : ''}</li>`).join('')}</ul>`,
      note: o.note ? `<b>Note:</b> ${esc(o.note)}` : '',
    };
    return arrange('kot', c, parts, { title: 'h', where: 'h', info: 'h', items: 'it', note: 'n' });
  }
  // ---------- printers on THIS device: browser dialog, direct USB (WebUSB) or USB-serial (Web Serial), ESC/POS ----------
  const PRN_DEFAULT = {
    bill: { mode: 'browser', dev: null, ip: '', baud: 9600, cols: 48, cut: true, drawer: false, qr: true, copies: 1, rupee: 'Rs.' },
    kot: { mode: 'browser', dev: null, ip: '', baud: 9600, cols: 48, cut: true, big: true, copies: 1, rupee: 'Rs.' },
    extra: [],   // more KOT printers, each for some menu categories (e.g. cold drinks → bar printer)
    lib: [],     // printers saved on this device by name; each bill / KOT / section printer can use one as its default
    auto: { kot: store.get('pb.autoKot', false), kot_confirm: store.get('pb.autoKot', false), kot_incoming: false, bill: false },
  };
  // café printers shared by the admin: one device (the print station) prints for every staff phone / tablet / PC
  const isStation = () => { const sh = ME && ME.print_shared, sid = store.get('pb.station', ''); return !!(sh && sid && (!sh.station || sh.station === sid)); };
  const prn = () => { const v = store.get('pb.printers', {}), r = { bill: { ...PRN_DEFAULT.bill, ...(v.bill || {}) }, kot: { ...PRN_DEFAULT.kot, ...(v.kot || {}) }, extra: (v.extra || []).map(e => ({ ...PRN_DEFAULT.kot, name: 'KOT printer', cats: [], ...e })), auto: { ...PRN_DEFAULT.auto, ...(v.auto || {}) }, lib: Array.isArray(v.lib) ? v.lib : [] };
    const sh = ME && ME.print_shared, st = isStation();
    for (const k of ['bill', 'kot']) { if (sh && !st && !(v[k] && v[k].mode)) r[k].mode = 'shared'; if (r[k].mode === 'shared' && (!sh || st)) r[k].mode = 'browser'; }
    return r; };
  const prnSave = v => store.set('pb.printers', v);
  const ESC = {
    init: [0x1b, 0x40], left: [0x1b, 0x61, 0], center: [0x1b, 0x61, 1], right: [0x1b, 0x61, 2], bold: on => [0x1b, 0x45, on ? 1 : 0], invert: on => [0x1d, 0x42, on ? 1 : 0],
    size: n => [0x1d, 0x21, n],   // 0 normal, 0x01 tall, 0x10 wide, 0x11 both
    feed: n => [0x1b, 0x64, n], cut: [0x1d, 0x56, 0x42, 0x00], drawer: [0x1b, 0x70, 0x00, 0x19, 0xfa],
    qr: text => { const d = [...new TextEncoder().encode(text)], n = d.length + 3;
      return [0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x43, 6, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x30,
        0x1d, 0x28, 0x6b, n & 0xff, n >> 8, 0x31, 0x50, 0x30, ...d, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]; },
  };
  // printers know plain letters only: ₹ → "Rs.", accents dropped, fancy dashes → "-"
  const plain = (t, c) => String(t ?? '').replace(/₹/g, c.rupee || '').replace(/[×✕]/g, 'x').replace(/[·•]/g, '-').replace(/[—–−]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e\n]/g, '');
  class Ticket {
    constructor(c) { this.c = c; this.b = [...ESC.init]; this.cols = Number(c.cols) || 48; }
    raw(a) { this.b.push(...a); return this; }
    text(t) { this.b.push(...new TextEncoder().encode(plain(t, this.c))); return this; }
    ln(t = '') { return this.text(t + '\n'); }
    wrap(t, w = this.cols) { const out = []; let line = ''; for (const word of plain(t, this.c).split(/\s+/)) { if (!word) continue; if ((line + ' ' + word).trim().length > w) { if (line) out.push(line); line = word.length > w ? word.slice(0, w) : word; } else line = (line + ' ' + word).trim(); } if (line) out.push(line); return out.length ? out : ['']; }
    pair(l, r, w = this.cols) { l = plain(l, this.c); r = plain(r, this.c); const room = w - r.length - 1; const ls = this.wrap(l, Math.max(4, room)); ls.forEach((x, i) => this.ln(i === ls.length - 1 ? x + ' '.repeat(Math.max(1, w - x.length - r.length)) + r : x)); return this; }
    rule() { return this.ln('-'.repeat(this.cols)); }
    bytes() { return new Uint8Array(this.b); }
  }
  const m2 = n => money2(n);
  function escBill(o, c) {
    const pc = printCfg('bill'), b = ME.bill || {}, gst = ME.gst || {}, T = new Ticket(c);
    const parts = {
      header: () => T.raw(ESC.center).raw(ESC.bold(true)).raw(ESC.size(0x11)).ln(ME.cafe).raw(ESC.size(0)).raw(ESC.bold(false)),
      address: () => { const gi = b.gstin && gstOn(); if (!(b.address || b.phone || gi)) return false; T.raw(ESC.center); if (b.address) T.wrap(b.address).forEach(l => T.ln(l)); if (b.phone) T.ln('Ph: ' + b.phone); if (gi) T.ln('GSTIN: ' + b.gstin); },
      title: () => { const tok = o.kind === 'takeaway' && !o.part; if (!pc.title && !tok) return false; T.raw(ESC.center).raw(ESC.bold(true)); if (pc.title) T.ln(pc.title); if (tok) T.raw(ESC.size(0x11)).ln('TOKEN ' + o.number).raw(ESC.size(0)); T.raw(ESC.bold(false)); },
      info: () => { T.raw(ESC.left).pair('Bill #' + o.number, fmtDate(o.created_at)).pair(kindLabel(o.kind) + (o.kind === 'dine_in' ? ' - ' + o.table + (o.party > 1 ? ' G' + o.party : '') : ''), o.paid ? 'PAID' : 'UNPAID'); if (o.inv_no) T.ln('Invoice No: ' + o.inv_no); else if (o.offline) T.ln('OFFLINE BILL - invoice no. when synced'); if (o.part) T.raw(ESC.bold(true)).ln('Split bill: ' + o.part).raw(ESC.bold(false)); if (waiterOf(o)) T.ln('Waiter: ' + waiterOf(o)); },
      customer: () => { if (!(o.customer || o.phone)) return false; T.raw(ESC.left).ln([o.customer, o.phone].filter(Boolean).join(' ')); },
      items: () => { T.raw(ESC.left);
        if (pc.item_style === 'one_line') { T.pair('Item', 'Qty      Amt'); billLines(o).forEach(l => T.pair(l.name, String(l.qty).padStart(3) + ' ' + m2(l.qty * l.price).padStart(Math.max(8, T.cols > 40 ? 10 : 8)))); }
        else billLines(o).forEach(l => { T.wrap(l.name).forEach(x => T.ln(x)); T.pair('  ' + l.qty + ' x ' + m2(l.price), m2(l.qty * l.price)); }); },
      totals: () => { T.raw(ESC.left).pair('Subtotal', m2(o.sub)); if (o.discount) T.pair('Discount', '-' + m2(o.discount));
        gstRows(o, pc.gst_split).forEach(([l, v]) => T.pair(l, m2(v)));
        T.raw(ESC.bold(true)).raw(ESC.size(0x01)).pair('TOTAL', m2(o.total)).raw(ESC.size(0)).raw(ESC.bold(false)); if (gst.mode === 'inclusive' && o.tax) T.ln('(prices include GST)'); },
      payments: () => { if (!(o.payments || []).length) return false; T.raw(ESC.left); o.payments.forEach(p => T.pair('Paid - ' + p.method + (p.person ? ' - ' + p.person : ''), m2(p.amount))); },
      upi: () => { if (o.paid || !ME.upi_id || !c.qr) return false; T.raw(ESC.center).ln('Scan to pay by UPI').raw(ESC.qr(upiUri(o))).ln().ln(ME.upi_id); },
      footer: () => { T.raw(ESC.center).wrap(b.footer || 'Thank you!').forEach(l => T.ln(l)); },
      logo: () => false,
    };
    const groups = { header: 'h', address: 'h', title: 'h', info: 'i', customer: 'i', items: 'it', totals: 't', payments: 't', upi: 'u', footer: 'f' };
    let last = null;
    for (const k of pc.sections) { if ((pc.hidden || []).includes(k) || !parts[k]) continue; const mark = T.b.length; if (last && groups[k] !== last) T.raw(ESC.left).rule();
      if (parts[k]() === false) { T.b.length = mark; continue; } last = groups[k]; }
    return T;
  }
  function escKot(o, kotNo, c) {
    const pc = printCfg('kot'), T = new Ticket(c), lines = o.items.filter(l => !kotNo || (l.kot || 1) === kotNo), big = c.big;
    const parts = {
      title: () => { T.raw(ESC.center).raw(ESC.bold(true)).raw(ESC.size(0x11)).ln(o.void ? `X CANCEL KOT${o.section ? ' - ' + o.section : ''}` : `${pc.title || 'KOT'} ${kotNo || ''}${o.section ? ' - ' + o.section : ''}`.trim()).raw(ESC.size(0));
        if (o.void) T.ln(o.voidAll ? 'WHOLE ORDER CANCELLED' : 'DO NOT PREPARE'); T.raw(ESC.bold(false)); },
      where: () => { T.raw(ESC.center).raw(ESC.bold(true));
        if (o.kind === 'dine_in') { T.ln('TABLE').raw(ESC.invert(true)).raw(ESC.size(0x11)).ln(' ' + o.table + ' ').raw(ESC.size(0)).raw(ESC.invert(false)); if (o.party > 1) T.ln('Group ' + o.party); }
        else T.raw(ESC.size(0x11)).ln(o.kind === 'online' ? whereOf(o) : kindLabel(o.kind)).raw(ESC.size(0));
        T.raw(ESC.bold(false)); },
      info: () => { T.raw(ESC.center).raw(ESC.bold(true)).raw(ESC.size(0x11)).ln('ORDER #' + o.number).raw(ESC.size(0)).raw(ESC.bold(false)).ln(fmtTime(new Date().toISOString()));
        if (waiterOf(o, kotNo)) T.ln('Waiter: ' + waiterOf(o, kotNo)); },
      items: () => { T.raw(ESC.left); lines.forEach(l => { const w = big ? Math.floor(T.cols / 2) : T.cols; T.raw(ESC.bold(true)).raw(ESC.size(big ? 0x11 : 0));
          T.wrap(`${l.qty} x ${l.name}`, w).forEach(x => T.ln(x)); T.raw(ESC.size(0)).raw(ESC.bold(false));
          if (pc.prices) T.ln('    ' + m2(l.qty * l.price)); if (l.note) T.ln('  - ' + l.note); }); },
      note: () => { if (!o.note) return false; T.raw(ESC.left).raw(ESC.bold(true)).text('Note: ').raw(ESC.bold(false)).wrap(o.note).forEach(x => T.ln(x)); },
    };
    const groups = { title: 'h', where: 'h', info: 'h', items: 'it', note: 'n' };
    let last = null;
    for (const k of pc.sections) { if ((pc.hidden || []).includes(k) || !parts[k]) continue; const mark = T.b.length; if (last && groups[k] !== last) T.raw(ESC.left).rule();
      if (parts[k]() === false) { T.b.length = mark; continue; } last = groups[k]; }
    return T;
  }
  const finish = (T, c, drawer) => { T.raw(ESC.feed(4)); if (c.cut) T.raw(ESC.cut); if (drawer) T.raw(ESC.drawer); const one = T.bytes(), n = Math.max(1, Math.min(3, Number(c.copies) || 1)), all = new Uint8Array(one.length * n); for (let i = 0; i < n; i++) all.set(one, i * one.length); return all; };
  const ports = {};
  const devKey = d => d ? `${d.vendorId}:${d.productId}:${d.serialNumber || ''}` : '';
  async function usbFind(sel) { if (!navigator.usb) throw new Error('Direct USB printing needs Chrome or Edge (on Windows, Mac, ChromeOS or Android).'); const ds = await navigator.usb.getDevices();
    return ds.find(d => d.vendorId === sel.vendorId && d.productId === sel.productId && (!sel.serialNumber || d.serialNumber === sel.serialNumber)); }
  // inside the PIXBN Android app: USB printing through Android itself (browsers' WebUSB isn't available there)
  const appUsb = () => !!(window.PixberryApp && window.PixberryApp.usbPrint);
  let usbSeq = 0; const usbWait = {};
  window.__pbUsbDone = (id, ok, err) => { const w = usbWait[id]; if (!w) return; delete usbWait[id]; ok ? w.res() : w.rej(new Error(err || 'The USB printer did not print.')); };
  const appUsbSend = (sel, bytes) => new Promise((res, rej) => {
    const id = ++usbSeq; usbWait[id] = { res, rej };
    window.PixberryApp.usbPrint(id, b64(bytes), sel.vendorId, sel.productId);
    setTimeout(() => { if (usbWait[id]) { delete usbWait[id]; rej(new Error('The USB printer did not answer. If Android asks, tap OK to let PIXBN use it, then print again.')); } }, 30000);
  });
  async function sendUsb(sel, bytes) {
    if (appUsb()) { if (!sel) throw new Error('No USB printer chosen. Open Printer setup and press Connect printer.'); return appUsbSend(sel, bytes); }
    const d = sel && await usbFind(sel); if (!d) throw new Error('The USB printer is not connected. Plug it in, then open Printer setup and press Connect.');
    try {
      if (!d.opened) await d.open();
      if (d.configuration === null) await d.selectConfiguration(1);
      let ep = null, iface = null;
      for (const i of d.configuration.interfaces) for (const alt of i.alternates) { const e = alt.endpoints.find(x => x.direction === 'out' && x.type === 'bulk'); if (e && !ep) { ep = e; iface = i; } }
      if (!ep) throw new Error('This USB device has no printer connection. Choose the right device in Printer setup.');
      if (!iface.claimed) await d.claimInterface(iface.interfaceNumber);
      for (let i = 0; i < bytes.length; i += 4096) await d.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096));
    } catch (e) {
      if (/claim|access|security|denied/i.test(e.message || e.name)) throw new Error("This computer's printer driver is holding the printer, so the browser can't use it directly. Use Browser print, or see the Windows tip in Printer setup.");
      throw e;
    }
  }
  async function sendSerial(sel, baud, bytes) {
    if (!navigator.serial) throw new Error('USB-serial printing needs Chrome or Edge on a computer.');
    const ps = await navigator.serial.getPorts(); const port = ps.find(p => { const i = p.getInfo(); return i.usbVendorId === sel?.vendorId && i.usbProductId === sel?.productId; }) || (ps.length === 1 ? ps[0] : null);
    if (!port) throw new Error('The printer port is not connected. Open Printer setup and choose the COM port again.');
    if (!port.readable && !port.writable) await port.open({ baudRate: Number(baud) || 9600 });
    const w = port.writable.getWriter(); try { await w.write(bytes); } finally { w.releaseLock(); }
  }
  // Bluetooth printers: classic Bluetooth through the PIXBN Android app; Bluetooth LE (BLE) printers through Chrome / Edge (Web Bluetooth)
  const appBt = () => !!(window.PixberryApp && window.PixberryApp.btPrint);
  const BT_SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb', '0000ae30-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb'];
  const btDevs = {};   // Web Bluetooth devices picked since this page opened (browsers forget them on reload)
  async function btChar(dev) {
    const gatt = dev.gatt.connected ? dev.gatt : await dev.gatt.connect();
    for (const sv of BT_SERVICES) { let s; try { s = await gatt.getPrimaryService(sv); } catch { continue; }
      for (const ch of await s.getCharacteristics()) if (ch.properties.writeWithoutResponse || ch.properties.write) return ch; }
    throw new Error("This Bluetooth device doesn't take print data. Choose the printer again, or use the PIXBN Android app for classic Bluetooth printers.");
  }
  async function sendBt(sel, bytes) {
    if (!sel) throw new Error('No Bluetooth printer chosen. Open Printer setup and press Connect printer.');
    if (appBt()) return new Promise((res, rej) => { const id = ++usbSeq; usbWait[id] = { res, rej };
      window.PixberryApp.btPrint(id, b64(bytes), sel.address);
      setTimeout(() => { if (usbWait[id]) { delete usbWait[id]; rej(new Error('The Bluetooth printer did not answer. Check it is on and near this device.')); } }, 40000); });
    if (!navigator.bluetooth) throw new Error('Bluetooth printing needs Chrome or Edge, or the PIXBN Android app.');
    let dev = btDevs[sel.id];
    if (!dev && navigator.bluetooth.getDevices) { try { dev = (await navigator.bluetooth.getDevices()).find(d => d.id === sel.id); if (dev) btDevs[sel.id] = dev; } catch { /* not offered */ } }
    if (!dev) throw new Error('The browser needs the Bluetooth printer chosen again after the page reloads. Open Printer setup and press Connect printer.');
    let ch;
    try { ch = await btChar(dev); } catch (e) { if (/doesn't take/.test(e.message)) throw e; throw new Error('The Bluetooth printer is off or out of range. Switch it on, keep it near this device and print again.'); }
    const n = ch.properties.writeWithoutResponse ? 180 : 100;
    for (let i = 0; i < bytes.length; i += n) { const part = bytes.slice(i, i + n);
      if (ch.properties.writeWithoutResponse) { await ch.writeValueWithoutResponse(part); await new Promise(r => setTimeout(r, 20)); } else await ch.writeValue(part); }
  }
  const cdev = c => c.dev && c.dev.via === c.mode ? c.dev : null;
  const PM_NAME = { browser: 'Browser print', usb: 'USB direct', wifi: 'Network', bt: 'Bluetooth', serial: 'USB serial', shared: 'Café printer' };
  const b64 = bytes => { let out = ''; for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(out); };
  // Wi-Fi printer: queue the ticket; the print agent in the café (hub / Windows bridge) prints it. Waits up to ~15 s for the result.
  async function sendWifi(c, bytes, label) {
    const addr = String(c.ip || '').trim(); if (!addr) throw new Error('Enter the Wi-Fi printer\'s address in Printer setup (e.g. 192.168.1.50:9100).');
    // inside the PIXBN Android app: print straight to the network printer (no PC bridge needed)
    if (window.PixberryApp && window.PixberryApp.netPrint) {
      const [host, port] = addr.split(':');
      return new Promise((res, rej) => { const id = ++usbSeq; usbWait[id] = { res, rej };
        window.PixberryApp.netPrint(id, b64(bytes), host.trim(), Number(port) || 9100);
        setTimeout(() => { if (usbWait[id]) { delete usbWait[id]; rej(new Error('The network printer did not answer.')); } }, 20000); });
    }
    const { id } = await api('print_job', { printer: /:\d+$/.test(addr) ? addr : addr + ':9100', data: b64(bytes), label });
    for (let i = 0; i < 15; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const st = await api('print_status', null, { query: '&ids=' + id }); const j = st.jobs[0];
      if (j?.status === 'done') return;
      if (j?.status === 'failed') throw new Error('Wi-Fi printer: ' + (j.error || 'did not answer') + '. Check it is on and the address is right.');
      if (i === 5 && (st.agent_seen === null || st.agent_seen > 30)) throw new Error('No print agent is running in the café (PIXBN hub or the Windows print bridge), so the Wi-Fi printer can\'t be reached. The ticket will print if one starts within 10 minutes.');
    }
    throw new Error('The Wi-Fi printer is slow to answer. The ticket is still queued.');
  }
  async function sendTo(c, bytes, label = '') { if (c.mode === 'bt') return sendBt(cdev(c), bytes); if (c.mode === 'usb') return sendUsb(cdev(c), bytes); if (c.mode === 'serial') return sendSerial(cdev(c), c.baud, bytes); if (c.mode === 'wifi') return sendWifi(c, bytes, label); }
  // send a ticket to the café printer: Wi-Fi printers straight away, USB / browser printers through the print station
  const stationName = () => (ME.print_shared && ME.print_shared.station_name) || 'the counter';
  async function pollJob(id, station) {
    for (let i = 0; i < 15; i++) {
      await new Promise(r => setTimeout(r, 1000));
      let st; try { st = await api('print_status', null, { query: '&ids=' + id }); } catch (e) { if (e.stale) continue; throw e; }
      const j = st.jobs[0];
      if (j?.status === 'done') return;
      if (j?.status === 'failed') throw new Error(`Printer at ${stationName()}: ${j.error || 'did not print'}`);
      if (i === 4 && station && (st.station_seen === null || st.station_seen > 20)) throw new Error(`The print station (${stationName()}) is off. Open PIXBN on it: the ticket prints when it comes back within 10 minutes.`);
    }
    throw new Error(`The print station (${stationName()}) is slow to answer. The ticket is still queued.`);
  }
  async function sendShared(role, o, kotNo, label, paid) {
    const sh = ME.print_shared; if (!sh) throw new Error('The admin has stopped sharing the café printers. Choose a printer in Printer setup.');
    const c = role === 'bill' ? sh.bill : role === 'kot' ? sh.kot : sh.extra[Number(role.slice(1))] || sh.kot;
    if (c.mode === 'wifi') return sendWifi(c, role === 'bill' ? finish(escBill(o, c), c, c.drawer && paid) : finish(escKot(o, kotNo, c), c, false), label);
    const { id } = await api('station_job', { role, order: o, kot: kotNo || null, label, drawer: !!paid });
    return pollJob(id, true);
  }
  async function printBill(o, { auto } = {}) {
    const c = prn().bill;
    if (c.mode === 'browser') return printHtml(billHtml(o));
    if (c.mode === 'shared') {
      try { await sendShared('bill', o, null, `Bill #${o.number}`, o.paid); if (!auto) toast(`Bill printed at ${stationName()}`, 'ok'); }
      catch (e) { toast(e.message, 'bad'); if (!auto) printHtml(billHtml(o)); }
      return;
    }
    try { await sendTo(c, finish(escBill(o, c), c, c.drawer && o.paid), `Bill #${o.number}`); if (!auto) toast('Bill printed', 'ok'); }
    catch (e) { toast(e.message, 'bad'); if (!auto) printHtml(billHtml(o)); }
  }
  // one KOT is split between the kitchen printers by menu category; anything not given to a section goes to the main KOT printer
  async function kotJobs(o, kotNo, P) {
    if (!P.extra.length) return [[P.kot, o, '']];
    if (!ITEMS.length) ITEMS = await api('items').catch(() => []);
    const catOf = id => ITEMS.find(i => i.id === id)?.cat || '';
    const lines = o.items.filter(l => !kotNo || (l.kot || 1) === kotNo), used = new Set(), jobs = [];
    P.extra.forEach(e => { const ls = lines.filter(l => !used.has(l) && (e.cats || []).includes(catOf(l.id))); ls.forEach(l => used.add(l)); if (ls.length) jobs.push([e, { ...o, items: ls, section: e.name }, e.name]); });
    const rest = lines.filter(l => !used.has(l)); if (rest.length) jobs.push([P.kot, { ...o, items: rest }, '']);
    return jobs;
  }
  async function printKotTo(c, o, kotNo, auto, name) {
    if (c.mode === 'browser') return printHtml(kotHtml(o, kotNo));
    if (c.mode === 'shared') {
      try { await sendShared(c.role || 'kot', o, kotNo, `KOT ${kotNo || ''} · ${name ? name + ' · ' : ''}${o.kind === 'dine_in' ? o.table : kindLabel(o.kind)}`, false); if (!auto) toast(`KOT printed${name ? ' · ' + name : ''} at ${stationName()}`, 'ok'); }
      catch (e) { toast((name || 'KOT') + ': ' + e.message, 'bad'); if (!auto) printHtml(kotHtml(o, kotNo)); }
      return;
    }
    try { await sendTo(c, finish(escKot(o, kotNo, c), c, false), `KOT ${kotNo || ''} · ${name ? name + ' · ' : ''}${o.kind === 'dine_in' ? o.table : kindLabel(o.kind)}`); if (!auto) toast(`KOT printed${name ? ' · ' + name : ''}`, 'ok'); }
    catch (e) { toast((name || 'KOT') + ' printer: ' + e.message, 'bad'); if (!auto) printHtml(kotHtml(o, kotNo)); }
  }
  async function printKot(o, kotNo, { auto } = {}) {
    const P = prn(), sh = ME.print_shared;
    const jobs = await kotJobs(o, kotNo, P.kot.mode === 'shared' && sh ? { kot: { mode: 'shared', role: 'kot' }, extra: sh.extra.map((e, i) => ({ ...e, mode: 'shared', role: 'x' + i })) } : P);
    for (let i = 0; i < jobs.length; i++) { const [c, part, name] = jobs[i]; if (i && c.mode === 'browser') await new Promise(res => setTimeout(res, 1500)); await printKotTo(c, part, kotNo, auto, name); }
  }
  // items taken off a bill after the KOT went: tell each kitchen printer that had them (same split by section as the KOT)
  function printVoid(o, voided, all = false) {
    if (!voided || !voided.length || o.kind === 'quick') return;
    const P = prn();
    if (!(P.auto.kot || P.kot.mode !== 'browser' || P.extra.some(e => e.mode !== 'browser'))) { toast('Kitchen screen shows the cancellation', 'ok'); return; }
    printKot({ ...o, items: voided.map(l => ({ ...l, kot: 0 })), void: true, voidAll: all }, 0, { auto: true });
  }
  // the print station: print the tickets other staff devices send, on this device's own printers
  async function stationPrint(j) {
    const P = prn(), o = j.o, label = j.t === 'bill' ? `Bill #${o.number}` : `KOT ${j.k || ''}`;
    if (j.t === 'bill') { const c = P.bill; if (c.mode === 'browser') return printHtml(billHtml(o)); return sendTo(c, finish(escBill(o, c), c, c.drawer && j.drawer), label); }
    const c = j.role === 'kot' ? P.kot : P.extra[Number(j.role.slice(1))] || P.kot;
    if (c.mode === 'browser') return printHtml(kotHtml(o, j.k));
    return sendTo(c, finish(escKot(o, j.k, c), c, false), label);
  }
  let stationBusy = false;
  async function stationTick() {
    const sid = store.get('pb.station', ''); if (!sid || !ME || !ME.print_shared || stationBusy) return;
    stationBusy = true;
    try {
      const { jobs } = await api('station_jobs', { station: sid });
      for (let i = 0; i < jobs.length; i++) { const j = jobs[i]; let ok = true, error = '';
        if (i) await new Promise(r => setTimeout(r, 1500));   // the print dialog needs a moment between tickets
        try { await stationPrint(j); } catch (e) { ok = false; error = e.message; toast('Print station: ' + e.message, 'bad'); }
        if (ok && j.from) toast(`Printed for ${j.from}`, 'ok');
        await api('station_done', { station: sid, id: j.id, ok, error }).catch(() => {}); }
    } catch (e) { if (e.status === 409) { store.set('pb.station', ''); toast('This device is no longer the café print station.', 'bad'); } }
    finally { stationBusy = false; }
  }
  // kitchen computer: print each new KOT that arrives on its screen once (remembered across reloads)
  const kotDone = () => new Set(store.get('pb.kotPrinted', []));
  const kotMark = keys => { const s = [...kotDone(), ...keys]; store.set('pb.kotPrinted', s.slice(-400)); };
  function printIncoming(orders) {
    if (!prn().auto.kot_incoming) return;
    const done = kotDone(), todo = tickets(orders).filter(x => x.st === 'new' && !done.has(x.o.id + ':' + x.kot));
    if (!todo.length) return;
    kotMark(todo.map(x => x.o.id + ':' + x.kot));
    todo.forEach(x => printKot(x.o, x.kot, { auto: true }));
  }

  function waLink(o) {
    const text = `${ME.cafe}\nBill #${o.number}${o.inv_no ? ' · Invoice ' + o.inv_no : ''} · ${fmtDate(o.created_at)}\n` + billLines(o).map(l => `${l.qty} × ${l.name} — ${money2(l.qty * l.price)}`).join('\n') +
      `\n${o.discount ? `Discount: −${money2(o.discount)}\n` : ''}GST: ${money2(o.tax)}\nTotal: ${money2(o.total)}${o.paid ? ' (paid)' : ''}` +
      (!o.paid && ME.upi_id ? `\nPay by UPI: ${ME.upi_id}` : '') + `\n${ME.bill?.footer || 'Thank you!'}`;
    return `https://wa.me/${o.phone ? '91' + o.phone : ''}?text=${encodeURIComponent(text)}`;
  }

  // ---------- modal & command palette ----------
  function modal(html, { wide } = {}) {
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(ov);
    return { el: ov.firstElementChild, close };
  }
  function palette() {
    if (!ME || $('.palette')) return;
    const ov = document.createElement('div'); ov.className = 'overlay';
    ov.innerHTML = `<div class="palette"><input placeholder="Jump to a screen, table, bill number or dish…" aria-label="Search"><ul></ul></div>`;
    document.body.append(ov);
    const inp = $('input', ov), ul = $('ul', ov);
    let items = allowed().filter(v => !v[4]).map(([k, l]) => ({ label: l, hint: 'Screen', go: () => { location.hash = k; } }));
    // quick actions
    items.push({ label: document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode', hint: 'Action', go: () => $('#themeBtn').click() });
    if (ME.areas.includes('sales')) items.push({ label: "Send today's summary on WhatsApp", hint: 'Action', go: () => sendSummary().catch(err => toast(err.message, 'bad')) });
    if (ME.areas.includes('counter')) items.push({ label: 'Open customer display', hint: 'Action', go: () => window.open('admin.php#cdisplay', 'pbcd', 'popup,width=1024,height=700') },
      { label: 'Customers who owe (Khata)', hint: 'Customers', go: () => { location.hash = 'customers?due'; } }, { label: 'Pending bills', hint: 'Bills', go: () => { location.hash = 'bills?open'; } });
    if (ME.areas.includes('waiter')) items.push({ label: 'New table booking', hint: 'Reservations', go: () => { location.hash = 'reservations'; } });
    let sel = 0, list = items, pendingEnter = false, loading = ME.areas.includes('counter');
    const draw = () => { ul.innerHTML = list.slice(0, 12).map((x, i) => `<li data-i="${i}" class="${i === sel ? 'on' : ''}">${esc(x.label)}<small>${esc(x.hint)}</small></li>`).join('') || `<li>${loading ? 'Loading tables…' : 'No matches'}</li>`; };
    const pick = i => { const x = list[i]; if (!x && loading) { pendingEnter = true; return; } ov.remove(); if (x) x.go(); };
    const filter = () => { const q = inp.value.trim().toLowerCase(); sel = 0;
      list = items.filter(x => (x.label + ' ' + x.hint).toLowerCase().includes(q));
      if (/^\d+$/.test(q)) list.unshift({ label: `Find bill #${q}`, hint: 'Bills', go: () => { location.hash = 'bills'; setTimeout(() => { const s = $('#bq'); if (s) { s.value = q; s.dispatchEvent(new Event('input')); } }, 300); } });
      draw(); };
    inp.oninput = filter;
    inp.onkeydown = e => { if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, list.length - 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } if (e.key === 'Enter') pick(sel); if (e.key === 'Escape') ov.remove(); };
    ul.onclick = e => { const li = e.target.closest('[data-i]'); if (li) pick(Number(li.dataset.i)); };
    ov.onclick = e => { if (e.target === ov) ov.remove(); };
    draw(); inp.focus();
    // tables load in the background; results refresh (and a waiting Enter completes) when they arrive
    if (loading) api('floor').then(f => {
      items = items.concat(f.tables.map(t => ({ label: `Table ${t.label}`, hint: t.order ? `Open bill · ${money(t.order.total)}` : 'Free', go: () => openPos({ table: t.label }) })),
        [{ label: 'New takeaway bill', hint: 'POS', go: () => openPos({ kind: 'takeaway' }) }, { label: 'New delivery bill', hint: 'POS', go: () => openPos({ kind: 'delivery' }) },
         ...(ME.aggregators || []).map(a => ({ label: `New ${a.name} order`, hint: 'POS', go: () => openPos({ kind: 'online', platform: a.name }) }))]);
    }).catch(() => {}).finally(() => { loading = false; if (!document.body.contains(ov)) return; filter(); if (pendingEnter) pick(sel); });
  }
  $('#palBtn').onclick = palette;
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });

  // ---------- charts ----------
  function bars(data, { h = 170, fmt = v => v, hlLast = false } = {}) {
    const w = 600, pad = 26, max = Math.max(1, ...data.map(d => d.value)), bw = (w - pad) / data.length;
    const ticks = [0, .5, 1].map(f => ({ y: h - 18 - f * (h - 34), v: max * f }));
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Chart">${ticks.map(t => `<line class="grid-l" x1="${pad}" x2="${w}" y1="${t.y}" y2="${t.y}"/><text x="0" y="${t.y + 3}">${esc(String(fmt(Math.round(t.v))))}</text>`).join('')}
      ${data.map((d, i) => { const bh = (d.value / max) * (h - 34); const x = pad + i * bw + bw * .18; return `<rect class="bar ${hlLast && i === data.length - 1 ? 'today' : ''}" x="${x}" y="${h - 18 - bh}" width="${bw * .64}" height="${Math.max(bh, d.value ? 3 : 0)}" rx="${Math.min(7, bw * .2)}"><title>${esc(d.label)}: ${esc(String(fmt(d.value)))}</title></rect>${data.length <= 14 || i % Math.ceil(data.length / 12) === 0 ? `<text x="${x + bw * .32}" y="${h - 4}" text-anchor="middle">${esc(d.label)}</text>` : ''}`; }).join('')}</svg>`;
  }
  const hbars = (entries, fmt) => { const max = Math.max(1, ...entries.map(e => e[1])); return entries.map(([k, v]) => `<div class="hbar"><span>${esc(k)}</span><div class="t"><i style="width:${(v / max) * 100}%"></i></div><span class="num">${esc(fmt(v))}</span></div>`).join('') || '<p class="faint">Nothing yet.</p>'; };

  // =========================================================== DASHBOARD
  const DEFAULT_APPS = ['pos', 'tableorders', 'floor', 'pending', 'kitchen', 'reports', 'menu', 'customers'];
  function appList() {
    const ok = new Set(allowed().map(v => v[0]));
    const keys = Array.isArray(UI().apps) && UI().apps.length ? UI().apps : DEFAULT_APPS;
    return keys.map(k => {
      if (k === 'pending') return ok.has('bills') && { key: 'pending', label: 'Pending bills', href: '#bills?open', icon: 'bills', color: 'pink' };
      if (k.startsWith('link:')) { const l = (UI().links || [])[Number(k.slice(5))]; return l && { key: k, label: l.label, href: l.url, icon: 'link', color: 'slate', ext: true }; }
      return ok.has(k) && k !== 'dashboard' && { key: k, label: viewLabel(k).replace(' / POS', ''), href: '#' + k, icon: k, color: APP_COLORS[k] || 'violet', badge: ['tableorders', 'kitchen', 'floor'].includes(k) };
    }).filter(Boolean);
  }
  const PIE = ['#2563eb', '#0b1b33', '#f06a6a', '#22a99b', '#f0a33a'];
  function donut(entries) {
    const total = entries.reduce((a, e) => a + e[1], 0);
    if (!total) return '<p class="faint">No sales yet today.</p>';
    let acc = 0;
    const arcs = entries.map(([, v], i) => { const pct = v / total * 100; const a = `<circle r="15.915" cx="21" cy="21" fill="none" stroke="${PIE[i]}" stroke-width="7" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${25 - acc}"/>`; acc += pct; return a; }).join('');
    return `<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="Top products"><circle r="15.915" cx="21" cy="21" fill="none" stroke="var(--surface-2)" stroke-width="7"/>${arcs}<text x="21" y="22.5" text-anchor="middle">${total}</text><text x="21" y="27" text-anchor="middle" class="s">sold</text></svg>
      <ul>${entries.map(([k, v], i) => `<li><i style="background:${PIE[i]}"></i><span>${esc(k)}</span><b class="num">${v}</b></li>`).join('')}</ul></div>`;
  }
  async function sendSummary() {
    const s = await api('summary'), m2 = n => money2(n);
    const lines = [`*${s.cafe}* · ${new Date(s.day + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`, '',
      `Sales: *${m2(s.sales)}* from ${s.bills} bills${s.bills ? ` (avg ${m2(s.sales / s.bills)})` : ''}`, ...Object.entries(s.methods).map(([k, v]) => `  ${k}: ${m2(v)}`),
      ...(Object.keys(s.platforms).length ? ['Online: ' + Object.entries(s.platforms).map(([k, v]) => `${k} ${m2(v)}`).join(', ')] : []),
      `GST: ${m2(s.tax)} · Discounts: ${m2(s.discount)}`, ...(s.khata ? [`Given on credit: ${m2(s.khata)}`] : []),
      ...(s.cancelled ? [`Cancelled: ${s.cancelled} bill(s), ${m2(s.cancelled_value)}`] : []), ...(s.open ? [`Still open: ${s.open} bill(s)`] : []),
      ...(Object.keys(s.top).length ? ['', 'Top sellers: ' + Object.entries(s.top).map(([k, v]) => `${k} ×${v}`).join(', ')] : []),
      ...(s.low.length ? ['Running low: ' + s.low.join(', ')] : []), '', '— PIXBN Plus ERP & POS'];
    if (!s.owner_wa) toast('Tip: add the owner\'s WhatsApp number in Setup to send this straight to them.', 'ok');
    window.open(`https://wa.me/${s.owner_wa ? '91' + s.owner_wa : ''}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener');
  }
  function dashboard() {
    const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
    const spark = (vals, w = 300, h = 74) => {   // smooth area line of the week's sales
      if (!vals.length) return '';
      const max = Math.max(1, ...vals), step = w / Math.max(1, vals.length - 1), pts = vals.map((v, i) => [i * step, h - 6 - (v / max) * (h - 16)]);
      const line = pts.map((p, i) => i ? `C${pts[i - 1][0] + step / 2},${pts[i - 1][1]} ${p[0] - step / 2},${p[1]} ${p[0]},${p[1]}` : `M${p[0]},${p[1]}`).join(' ');
      const last = pts[pts.length - 1];
      return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${line} L${w},${h} L0,${h} Z" fill="url(#pbSpark)"/><path d="${line}" fill="none" stroke="#93c5fd" stroke-width="2.5" vector-effect="non-scaling-stroke"/><circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="#fff" stroke="#3b82f6" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
    };
    const stat = (ic, tone, l, v, d, href) => `<${href ? `a href="${href}"` : 'div'} class="mstat ${tone}"><span class="mi">${icon(ic)}</span><span class="ml">${l}</span><span class="mv num">${v}</span><span class="md">${d}</span></${href ? 'a' : 'div'}>`;
    const draw = guard(async () => {
      const d = await api('dashboard');
      const pct = d.yesterday.sales ? Math.round((d.today.sales - d.yesterday.sales) / d.yesterday.sales * 100) : null;
      const hrs = d.hours.map((v, i) => ({ label: i % 3 === 0 ? `${(i % 12) || 12}${i < 12 ? 'a' : 'p'}` : '', value: v })).slice(7, 24);
      const T = d.tables, clean = UI().features.cleaning !== false;
      const tot = Math.max(1, T.free + T.occupied + (clean ? T.cleaning : 0)), seg = n => (n / tot * 100).toFixed(2) + '%';
      const src = [d.source.qr || 0, d.source.pos || 0], srcT = Math.max(1, src[0] + src[1]);
      $('#view').innerHTML = `<div class="dash grid">
        <div class="dash-top">
          <section class="hero-card">
            <svg class="hc-corner" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 26V11a6 6 0 0 1 6-6h15" fill="none" stroke="currentColor" stroke-width="2"/></svg>
            <div class="hc-head"><div><div class="hc-greet">${greet()}, ${esc((ME.user.name || '').split(' ')[0])}</div><div class="hc-date">Here's how ${esc(ME.cafe)} is doing today</div></div><span class="row" style="gap:8px"><button class="btn sm" id="waSum" title="Send today's summary to the owner on WhatsApp">${icon('wa')} Day summary</button><span class="live"><i></i>Live</span></span></div>
            <div class="hc-body"><div><div class="hc-l">Sales today</div><div class="hc-v num">${money(d.today.sales)}</div>
              <div class="hc-d">${pct === null ? 'No sales yesterday to compare' : `<span class="delta ${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '↑' : '↓'} ${Math.abs(pct)}%</span> vs yesterday · ${money(d.yesterday.sales)}`}</div></div>
              <div class="hc-spark">${spark(d.week.map(w => w.sales))}<div class="hc-sl">Last 7 days</div></div></div>
            <div class="hc-actions">${ME.areas.includes('waiter') ? `<a class="hc-btn go" href="#pos">${icon('plus')} New order</a><a class="hc-btn" href="#floor">${icon('floor')} Tables</a>` : ''}${ME.areas.includes('sales') ? `<a class="hc-btn" href="#reports">${icon('reports')} Reports</a>` : ''}</div>
          </section>
          <div class="mstats">
            ${stat('bills', 'blue', 'Bills paid', d.today.orders, `Yesterday ${d.yesterday.orders}`)}
            ${stat('reports', 'teal', 'Average bill', money(d.today.avg), 'Per paid bill today')}
            ${stat('pos', 'amber', 'Pending bills', d.open.orders, `${money(d.open.value)} to collect`, '#bills?open')}
            ${stat('tableorders', 'rose', 'QR orders', d.qr_pending, d.qr_pending ? 'Waiting to confirm' : 'All confirmed', '#tableorders')}
          </div>
        </div>
        ${d.flags ? `<a class="alert-strip bad" href="#audit"><b>⚑ ${d.flags}</b><span>thing${d.flags > 1 ? 's' : ''} in today's audit log need${d.flags > 1 ? '' : 's'} a look: cancelled bills, big discounts or a changed UPI ID.</span><em>Open audit log →</em></a>` : ''}
        <section class="card launch"><div class="card-h"><h2>Quick launch</h2><span class="muted">Your most-used screens</span></div>
          <div class="apps">${appList().map(a => `<a class="app ${a.color}" href="${esc(a.href)}" ${a.ext ? 'target="_blank" rel="noopener"' : ''}><span class="ic">${icon(a.icon)}${a.badge ? `<span class="badge" data-b="${a.key}" hidden></span>` : ''}</span><span class="lb">${esc(a.label)}</span></a>`).join('')}</div></section>
        <div class="split">
          <div class="card"><div class="card-h"><div><h2>Sales this week</h2><div class="muted">Paid sales per day</div></div><span class="pill-n num">${money(d.week.reduce((s, w) => s + w.sales, 0))}</span></div>${bars(d.week.map(w => ({ label: new Date(w.day + 'T12:00').toLocaleDateString([], { weekday: 'short' }), value: w.sales })), { fmt: money, hlLast: true })}</div>
          <div class="card floor-now"><div class="card-h"><h2>Floor right now</h2><a class="btn sm" href="#floor">Open tables</a></div>
            <div class="occ-bar"><i class="f" style="width:${seg(T.free)}"></i><i class="o" style="width:${seg(T.occupied)}"></i>${clean ? `<i class="c" style="width:${seg(T.cleaning)}"></i>` : ''}</div>
            <div class="occ-leg"><a href="#floor"><i class="f"></i><b class="num">${T.free}</b><span>Available</span></a><a href="#floor"><i class="o"></i><b class="num">${T.occupied}</b><span>Occupied</span></a>${clean ? `<a href="#floor"><i class="c"></i><b class="num">${T.cleaning}</b><span>Cleaning</span></a>` : ''}</div>
            <div class="src"><div class="muted">Orders today by source</div>
              <div class="src-row"><span>Guest QR menu</span><div class="t"><i style="width:${src[0] / srcT * 100}%"></i></div><b class="num">${src[0]}</b></div>
              <div class="src-row"><span>Staff POS</span><div class="t"><i style="width:${src[1] / srcT * 100}%"></i></div><b class="num">${src[1]}</b></div>
              <div class="faint" style="font-size:12.5px">${d.customers} saved customer${d.customers === 1 ? '' : 's'} · ${d.on_shift} staff on shift${ME.areas.includes('setup') ? ' · <a href="#attendance">Attendance</a>' : ''}</div></div></div>
        </div>
        <div class="split">
          <div class="card"><div class="card-h"><div><h2>Orders by hour</h2><div class="muted">Today · plan staff around the peaks</div></div></div>${bars(hrs, { h: 150 })}</div>
          <div class="card"><div class="card-h"><div><h2>Top products</h2><div class="muted">Today</div></div></div>${donut(Object.entries(d.top).slice(0, 5))}</div>
        </div>
        ${(d.low_ing || []).length || d.low_stock.length ? `<div class="card"><div class="card-h"><h2>Running low</h2><div class="row">${(d.low_ing || []).length ? '<a class="btn sm" href="#purchases">Record a purchase</a>' : ''}${d.low_stock.length ? '<a class="btn sm" href="#stock">Update stock</a>' : ''}</div></div>
          <div class="row">${(d.low_ing || []).map(i => `<span class="chip alert">${esc(i.name)} · ${Number(i.stock).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${i.unit}</span>`).join('')}${d.low_stock.map(i => `<span class="chip alert">${esc(i.name)} · ${i.stock} left</span>`).join('')}</div></div>` : ''}
      </div>`;
      applyB();
    });
    draw(); every(draw, 30000);
  }


  // =========================================================== POS
  const posState = { kind: store.get('pb.posKind', 'dine_in'), runMin: store.get('pb.runMin', false), last: null, table: '', order: null, cart: new Map(), cat: '', q: '', phone: '', customer: '', note: '', discType: 'pct', discVal: 0 };
  // Android app / phone back button: close a pop-up or the menu first, then go back a screen, and only leave PIXBN from Home
  window.__pbBack = () => {
    const ov = $$('.overlay').pop(); if (ov) { ov.querySelector('[data-close]') ? ov.querySelector('[data-close]').click() : ov.remove(); return true; }
    if ($('#side')?.classList.contains('open')) { $('#side').classList.remove('open'); return true; }
    if (!ME || $('#app').hidden) return false;
    const home = homeView();
    if (view !== home) { navStack.pop(); navBack = true; location.hash = navStack[navStack.length - 1] || home; return true; }
    return false;
  };
  const navStack = []; let navBack = false;
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (navBack) { navBack = false; return; } if (navStack[navStack.length - 1] !== h) navStack.push(h); if (navStack.length > 30) navStack.shift(); });
  function openPos(opts = {}) {
    if (!opts.kind && !opts.order_id) opts.kind = store.get('pb.posKind', 'dine_in');
    Object.assign(posState, { last: null, kind: 'dine_in', table: '', order: null, newGroup: false, gstRate: null, cart: new Map(), phone: '', customer: '', note: '', discVal: 0, parcelAmt: null, parcelLbl: '', pShow: false }, opts);
    if (location.hash === '#pos') { cleanup.forEach(f => f()); cleanup = []; routeGen++; $$('.overlay').forEach(o => o.remove()); pos(); } else location.hash = 'pos';
  }
  let ITEMS = [];
  // a line on the bill before it is sent: weighed dishes cost price-per-kg × weight
  const cartLine = (id, v) => { const it = ITEMS.find(i => i.id === id) || {}; return v.weight ? { ...it, ...v, qty: 1, price: Math.round(it.price * v.weight * 100) / 100, name: `${it.name} (${+v.weight.toFixed(3)} kg)` } : { ...it, ...v }; };
  // ---- weighing scale on this device (USB / serial, Chrome or Edge on a PC): it keeps sending the weight
  const SCALE = { port: null, kg: null, at: 0, subs: new Set() };
  const scaleCfg = () => ({ baud: 9600, ask: '', ...store.get('pb.scale', {}) });
  async function scaleConnect(pick) {
    if (!navigator.serial) throw new Error('This browser cannot reach a scale. Use Chrome or Edge on a PC, or type the weight.');
    const port = pick ? await navigator.serial.requestPort() : (await navigator.serial.getPorts())[0];
    if (!port) return false;
    if (SCALE.port === port) return true;
    await port.open({ baudRate: Number(scaleCfg().baud) || 9600 }); SCALE.port = port; store.set('pb.scale', { ...scaleCfg(), on: true });
    (async () => { const dec = new TextDecoder(); let buf = '';
      while (port.readable) { const rd = port.readable.getReader(); try { for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value);
          const parts = buf.split(/[\r\n\x02\x03]+/); buf = parts.pop().slice(-60);
          for (const p of parts) { const m = p.match(/(-?\d+(?:\.\d+)?)\s*(kg|g|lb)?/i); if (!m) continue; let kg = parseFloat(m[1]); const u = (m[2] || 'kg').toLowerCase(); if (u === 'g') kg /= 1000; if (u === 'lb') kg *= 0.4536;
            SCALE.kg = Math.max(0, Math.round(kg * 1000) / 1000); SCALE.at = Date.now(); SCALE.subs.forEach(f => f(SCALE.kg)); } } } catch { break; } finally { rd.releaseLock(); } } SCALE.port = null; })();
    const ask = scaleCfg().ask; if (ask) { const w = port.writable.getWriter(); const t = setInterval(() => { if (!SCALE.port) return clearInterval(t); w.write(new TextEncoder().encode(ask === 'ENQ' ? '\x05' : ask + '\r\n')).catch(() => clearInterval(t)); }, 400); }
    return true;
  }
  // ---- customer display: a second screen on this computer shows the bill to the customer
  const cdChan = 'BroadcastChannel' in window ? new BroadcastChannel('pb-cd') : null;
  let cdThanks = 0;
  const cdSend = msg => { if (msg.t === 'thanks') cdThanks = Date.now(); else if (msg.t === 'idle' && Date.now() - cdThanks < 8000) return; try { store.set('pb.cd', msg); cdChan && cdChan.postMessage(msg); } catch { /* ignore */ } };
  // each menu category keeps the same colour everywhere
  const CAT_COLORS = ['#2563eb', '#16a34a', '#ea580c', '#db2777', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#0d9488', '#4f46e5', '#65a30d', '#c026d3'];
  const catColor = c => { let h = 0; for (const ch of String(c)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return CAT_COLORS[h % CAT_COLORS.length]; };
  async function pos() {
    const S = posState;
    ITEMS = await api('items').catch(e => { toast(e.message, 'bad'); return []; });
    let tables = [], floorsP = [];
    try { const fl = await api('floor'); tables = fl.tables; floorsP = fl.floors || []; } catch { /* ignore */ }
    const tOpt = t => `<option value="${esc(t.label)}" ${t.label === S.table ? 'selected' : ''}>${esc(t.label)}${t.order ? ` · running ${money(t.order.total)}` : ''}</option>`;
    const tableOpts = () => floorsP.length > 1 ? floorsP.map(fl => `<optgroup label="${esc(fl.name)}">${tables.filter(t => t.floor === fl.id).map(tOpt).join('')}</optgroup>`).join('') : tables.map(tOpt).join('');
    if (S.kind === 'dine_in' && !S.table && !S.order) S.table = tables.find(t => !t.order)?.label || tables[0]?.label || '';
    if (S.order_id) { try { S.order = await api('order_get', null, { query: '&id=' + S.order_id }); S.kind = S.order.kind; S.table = S.order.table; } catch { S.order = null; } S.order_id = null; }
    else if (S.kind === 'dine_in' && S.table && !S.order) S.order = tables.find(t => t.label === S.table)?.order || null;
    const cats = [...new Set(ITEMS.map(i => i.cat))];
    let offKey = JSON.stringify(catsOff());
    const catsHtml = () => { const off = catsOff(), cs = [...new Set(ITEMS.map(i => i.cat))];
      return `<button data-c="" class="${S.cat ? '' : 'on'}">All <span class="n">${ITEMS.filter(i => !off[i.cat]).length}</span></button>${cs.map(c => `<button data-c="${esc(c)}" class="${S.cat === c ? 'on' : ''} ${off[c] ? 'off' : ''}" style="--cc:${catColor(c)}" ${off[c] ? `title="Not now: ${esc(off[c])}"` : ''}><i></i>${esc(c)}${off[c] ? ' ⏱' : ''} <span class="n">${ITEMS.filter(i => i.cat === c).length}</span></button>`).join('')}`; };
    const canPay = ME.areas.includes('counter');
    const canQuick = ME.quick ?? ME.user.role === 'cashier';   // Setup → Billing chooses which staff may quick-bill
    if (S.kind === 'quick' && !canQuick) S.kind = 'dine_in';
    const canOnline = UI().features?.online_orders !== false && (ME.aggregators || []).length > 0;
    if (S.kind === 'online' && !canOnline) S.kind = 'takeaway';
    if (S.kind === 'online' && !(ME.aggregators || []).some(a => a.name === S.platform)) S.platform = ME.aggregators[0].name;
    menuHook = async () => { ITEMS = await api('items').catch(() => ITEMS); if (!$('#tiles')) return; drawTiles(); if (!$('#ticket').contains(document.activeElement)) drawTicket(); };
    cleanup.push(() => { menuHook = null; });
    $('#view').innerHTML = `<div class="pos">
      <div class="grid" style="gap:12px">
        <div class="row pos-tools" style="gap:8px;flex-wrap:nowrap"><div class="pos-search" style="flex:1">${icon('search')}<input id="pq" placeholder="Search dishes… (press / to focus, Enter to add)" value="${esc(S.q)}" autocomplete="off"></div>
          <div class="seg vmode" role="group" aria-label="Show dishes as">${[['grid', '▦', 'Grid'], ['list', '☰', 'List']].map(([k, g, t]) => `<button data-vm="${k}" class="${(store.get('pb.posView', 'grid')) === k ? 'on' : ''}" title="${t} view" aria-label="${t} view">${g}<span> ${t}</span></button>`).join('')}</div></div>
        <div class="cats" id="pcats">${catsHtml()}</div>
        <div class="tiles ${store.get('pb.posView', 'grid') === 'list' ? 'list' : ''}" id="tiles"></div>
      </div>
      <aside class="card ticket-panel" id="ticket"></aside><button class="btn primary lg" id="jumpBill" hidden></button></div>`;
    $('#jumpBill').onclick = () => $('#ticket').scrollIntoView({ behavior: 'smooth' });
    slideBar($('#pcats'));
    every(() => { const k = JSON.stringify(catsOff()); if (k !== offKey) { offKey = k; $('#pcats').innerHTML = catsHtml(); drawTiles(); } }, 30000);   // breakfast ends, snacks start
    $$('[data-vm]').forEach(b => b.onclick = () => { store.set('pb.posView', b.dataset.vm); $$('[data-vm]').forEach(x => x.classList.toggle('on', x === b)); $('#tiles').classList.toggle('list', b.dataset.vm === 'list'); });
    const tileHtml = i => { const n = S.cart.get(i.id)?.qty || 0, cc = catColor(i.cat); const out = i.sold_out || (i.stock !== null && i.stock <= 0);
      return `<button class="tile ${out ? 'out' : ''}" data-add="${i.id}" style="--cc:${cc}" ${out ? 'disabled' : ''}><div class="ph">${pic(i)}</div><div class="bd"><div class="nm">${diet(i.diet)}<span>${esc(i.name)}</span></div><div class="pr">${money(i.price)}</div></div>
        ${n ? `<span class="qty">${n}</span>` : ''}${i.stock !== null ? `<span class="stk">${out ? 'Out' : i.stock + ' left'}</span>` : ''}</button>`; };
    // under All, dishes from a menu that is not on now (e.g. breakfast after 11) are left out; tapping that category or searching still finds them
    const visible = () => { const q = S.q.trim().toLowerCase(), off = catsOff(); return ITEMS.filter(i => (!S.cat || i.cat === S.cat) && (!q || i.name.toLowerCase().includes(q)) && (S.cat || q || !off[i.cat])); };
    // under "All", dishes are grouped under a coloured heading for each category
    const drawTiles = () => { const vis = visible(), off = catsOff(); let last = null;
      $('#tiles').innerHTML = (S.cat && off[S.cat] ? `<p class="banner warn" style="grid-column:1/-1;margin:0">Not on the menu now: ${esc(off[S.cat])}. You can still bill these dishes.</p>` : '') + vis.map(i => { const h = !S.cat && !S.q.trim() && i.cat !== last ? `<div class="cat-head" style="--cc:${catColor(i.cat)}"><i></i>${esc(i.cat)}</div>` : ''; last = i.cat; return h + tileHtml(i); }).join('') || '<div class="empty" style="grid-column:1/-1">No dishes found. Add them in Menu.</div>'; };
    const drawTicket = () => {
      const o = S.order, sent = o ? o.items : [];
      const newLines = [...S.cart].map(([id, v]) => cartLine(id, v));
      const sub = sent.reduce((s, l) => s + l.price * l.qty, 0) + newLines.reduce((s, l) => s + l.price * l.qty, 0);
      const disc = S.discType === 'pct' ? Math.round(sub * Math.min(100, S.discVal) / 100 * 100) / 100 : Math.min(S.discVal, sub);
      const gr = o ? o.gst_rate : S.gstRate, pk = o ? o.kind : S.kind;
      const all = [...sent, ...newLines], pCust = o ? o.parcel_amt : S.parcelAmt, pLbl = o ? o.parcel_label : S.parcelLbl;
      const pAmt = parcelOn(pk, all, pCust, o ? Number(o.parcel_off) || 0 : 0), pAuto = parcelFor(pk, all), pCan = all.length && (!o || canPay);
      const P = ME.parcel || { amount: 0, mode: 'bill', label: 'Parcel charge' };
      const pTick = pAmt > 0 || !!S.pShow; S._p = { pAmt, pAuto, pCust };
      const pRule = P.on && P.amount > 0 ? `Setup: ${money2(P.amount)} ${P.mode === 'item' ? 'per item' : 'per bill'}${pAuto ? '' : ' (not on this order type)'}` : 'Type an amount to add it to this bill';
      const c = calcLines([...sent, ...newLines, ...pLine(pAmt, pLbl)], disc, gr);
      $('#ticket').innerHTML = `
        <div id="runbar"></div>
        ${S.last ? `<div class="lastbill"><span>✓ Bill #${S.last.order.number} paid · <b>${money2(S.last.order.total)}</b>${S.last.change ? ` · give back <b>${money2(S.last.change)}</b>` : ''}</span><span class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-lastp>${icon('print')} Print again</button>${S.last.order.phone ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(waLink(S.last.order))}">WhatsApp</a>` : ''}<button class="btn sm ghost" data-lastx aria-label="Hide">✕</button></span></div>` : ''}
        <div class="seg kinds" role="group" aria-label="Order type">${[...(canQuick ? ['quick'] : []), 'dine_in', 'takeaway', 'delivery', ...(canOnline ? ['online'] : [])].map(k => `<button data-kind="${k}" class="${S.kind === k ? 'on' : ''}" ${o ? 'disabled' : ''}>${k === 'quick' ? '⚡ Quick' : k === 'online' ? '🛵 Online' : kindLabel(k)}</button>`).join('')}</div>
        ${S.kind === 'online' && !o ? `<div class="seg plat">${ME.aggregators.map(a => `<button data-plat="${esc(a.name)}" class="${S.platform === a.name ? 'on' : ''}">${esc(a.name)}</button>`).join('')}</div><label>${esc(S.platform || 'Platform')} order ID<input id="pext" maxlength="40" value="${esc(S.ext || '')}" placeholder="e.g. 1234 (from the partner app)"></label>` : ''}
        ${o && o.kind === 'online' ? `<div class="banner info">${esc(whereOf(o))}</div>` : ''}
        ${S.kind === 'dine_in' ? `<label>Table<select id="ptable" ${o && o.source === 'pos' && !tables.length ? 'disabled' : ''}>${tableOpts()}</select></label>` : ''}
        ${(() => { const ords = S.kind === 'dine_in' ? (tables.find(t => t.label === S.table)?.orders || []) : []; if (!ords.length) return '';
          return `<label>Bill on this table<select id="pbill">${ords.map(x => `<option value="${x.id}" ${!S.newGroup && o?.id === x.id ? 'selected' : ''}>Bill #${x.number}${x.party > 1 || ords.length > 1 ? ' · Group ' + x.party : ''} · ${money(x.total)}</option>`).join('')}<option value="new" ${S.newGroup ? 'selected' : ''}>+ New guests (separate bill)</option></select></label>`; })()}
        ${S.kind === 'quick' && !o ? '<p class="hint" style="margin:0">⚡ Quick bill: no kitchen ticket. Add items, take payment, and the bill prints straight away.</p>' : ''}
        <div class="g2 adv"><label>Customer phone<input id="pphone" inputmode="tel" maxlength="14" value="${esc(o ? o.phone : S.phone)}" placeholder="For WhatsApp bill & points"></label><label>Name<input id="pname" maxlength="80" value="${esc(o ? o.customer : S.customer)}"></label></div>
        <div id="custHint" class="hint adv"></div>
        ${!o && S.kind === 'quick' ? '' : !o ? `<label>${S.kind === 'delivery' ? 'Delivery address' : 'Note for the kitchen'}<input id="pnote" maxlength="200" value="${esc(S.note)}" placeholder="${S.kind === 'delivery' ? 'House, street, landmark' : 'e.g. birthday, serve together'}"></label>` : o.note ? `<div class="banner info">📝 ${esc(o.note)}</div>` : ''}
        ${o ? `<div class="banner info">${o.kind === 'quick' ? `Quick bill #${o.number} · not paid yet` : `Running bill #${o.number} · ${o.items.length} item(s) sent to the kitchen`}</div>` : ''}
        <div class="lines">
          ${sent.map((l, idx) => `<div class="line sent"><div><div class="nm">${esc(l.name)}</div><div class="sub">${o.kind === 'quick' ? '' : `KOT ${l.kot || 1} · `}${money(l.price)} each</div></div>${canPay ? `<button class="ldel" data-sdel="${idx}" title="Remove from the bill" aria-label="Remove ${esc(l.name)}">${icon('trash')}</button>` : '<span></span>'}<span class="step"><button data-sq="${idx}" data-d="-1" aria-label="Less">−</button><span>${l.qty}</span><button data-sq="${idx}" data-d="1" aria-label="More">+</button></span><b class="num">${money(l.price * l.qty)}</b></div>`).join('')}
          ${newLines.map(l => `<div class="line"><div><div class="nm">${esc(l.name)} <span class="chip new">new</span></div><div class="sub">${money(l.price)} each${l.note ? ' · ' + esc(l.note) : ''} · <a href="#" data-note="${l.id}">${l.note ? 'edit note' : 'add note'}</a></div></div><button class="ldel" data-ndel="${l.id}" title="Remove" aria-label="Remove ${esc(l.name)}">${icon('trash')}</button><span class="step"><button data-nq="${l.id}" data-d="-1" aria-label="Less">−</button><span>${l.qty}</span><button data-nq="${l.id}" data-d="1" aria-label="More">+</button></span><b class="num">${money(l.price * l.qty)}</b></div>`).join('')}
          ${pCan ? `<div class="pbox${pTick ? ' on' : ''}"><div class="pbox-h"><label class="pchk"><input type="checkbox" id="ppchk" ${pTick ? 'checked' : ''}> <b>📦 Parcel charge</b></label>${pTick ? `<span class="faint">${pCust != null ? `amount typed for this bill${pAuto ? ' · <a href="#" data-preset>use Setup</a>' : ''}` : esc(pRule)}</span>` : pAmt ? '' : ''}</div>
            ${pTick ? `<div class="pbox-r"><input id="pplbl" maxlength="30" value="${esc(pLbl || '')}" placeholder="${esc(P.label || 'Parcel charge')}" aria-label="Description on the bill"><label class="pamt"><span>${esc(cur)}</span><input id="ppamt" type="number" min="0" max="1000" step="any" inputmode="decimal" value="${pAmt ? pAmt : pCust != null ? 0 : ''}" placeholder="0" aria-label="Parcel charge amount"></label></div>` : ''}</div>`
          : pAmt ? `<div class="line parcel"><div><div class="nm">📦 ${esc((pLbl || '').trim() || P.label)}</div></div><span></span><span></span><b class="num">${money(pAmt)}</b></div>` : ''}
          ${!sent.length && !newLines.length ? '<div class="empty">Tap dishes to add them to the bill.</div>' : ''}
        </div>
        ${canPay && gstOn() && !simple() ? `<label class="row" style="grid-auto-flow:column;justify-content:start;gap:8px">GST for this bill<select id="pgst" style="width:auto">${[['', 'Normal (as per menu)'], ['0', 'No GST'], ['5', '5%'], ['12', '12%'], ['18', '18%'], ['28', '28%']].map(([v, l]) => `<option value="${v}" ${String(gr ?? '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        ${canPay ? `<div class="row"><div class="seg"><button data-dt="pct" class="${S.discType === 'pct' ? 'on' : ''}">%</button><button data-dt="amt" class="${S.discType === 'amt' ? 'on' : ''}">${esc(cur)}</button></div><input id="pdisc" type="number" min="0" step="any" value="${S.discVal || ''}" placeholder="Discount" style="width:120px;flex:1"></div>${ME.disc_limit != null ? `<div class="hint" style="margin-top:-4px">Your discount limit: ${ME.disc_limit}%. More needs a manager.</div>` : ''}` : ''}
        <div class="totals"><div><span>Subtotal</span><span class="num">${money2(c.sub)}</span></div>${c.discount ? `<div><span>Discount</span><span class="num">−${money2(c.discount)}</span></div>` : ''}
          ${gstOn() ? `<div class="muted"><span>${gstLabel(c.by)}${ME.gst.mode === 'inclusive' ? ' (included)' : ''}</span><span class="num">${money2(c.tax)}</span></div>` : ''}<div class="grand"><span>Total</span><span class="num">${money2(c.total)}</span></div></div>
        ${(canPay || canQuick) && S.kind === 'quick' ? `<button class="btn primary lg" id="payBtn" ${sent.length || newLines.length ? '' : 'disabled'}>${icon('print')} Pay &amp; print bill · ${money(c.total)}</button>`
          : canPay ? `<div class="g2"><button class="btn violet lg" id="kotBtn" ${newLines.length ? '' : 'disabled'}>${icon('kitchen')} Send KOT</button><button class="btn primary lg" id="payBtn" ${sent.length || newLines.length ? '' : 'disabled'}>Settle ${money(c.total)}</button></div>`
          : `<button class="btn primary lg" id="kotBtn" ${newLines.length ? '' : 'disabled'}>${icon('kitchen')} Send to kitchen (KOT)</button><p class="hint" style="margin:0">The cashier settles the bill.</p>`}
        <div class="row">${o ? `<button class="btn sm" id="pPrint">${icon('print')} Print bill</button>${o.kind === 'quick' ? '' : `<button class="btn sm" id="pKot">${icon('print')} Reprint KOT</button>`}` : ''}<button class="btn sm ghost" id="pClear">${o ? 'Start a new bill' : 'Clear'}</button>${canPay && prn().bill.drawer && prn().bill.mode !== 'browser' ? `<button class="btn sm ghost" id="pDrawer" title="Open the cash drawer (no sale)">💰 Drawer</button>` : ''}${canPay && cdChan && innerWidth > 900 ? `<button class="btn sm ghost" id="pCd" title="Open the customer-facing screen (drag it to the second monitor)">🖥 Customer display</button>` : ''}</div>`;
      if (canPay) cdSend(!o && !S.cart.size ? { t: 'idle' } : { t: 'bill', lines: [...sent, ...newLines, ...pLine(pAmt, pLbl)].map(l => ({ name: l.name, qty: l.qty, amt: Math.round(l.price * l.qty * 100) / 100 })), sub: c.sub, discount: c.discount, tax: c.tax, total: c.total });
      S._disc = disc; drawRun();
      const n = sent.length + newLines.reduce((a, l) => a + l.qty, 0), jb = $('#jumpBill');
      if (jb) { jb.hidden = !n; jb.innerHTML = `<span>${newLines.length ? newLines.reduce((a, l) => a + l.qty, 0) + ' new item(s)' : 'Bill #' + (o?.number || '')}</span><span>${money2(c.total)} · View bill ↓</span>`; }
    };
    async function setParcel(amt, label) {
      label = (label || '').trim();
      if (!S.order) { S.parcelAmt = amt; S.parcelLbl = label; drawTicket(); return; }
      S.order = await api('order_parcel', { id: S.order.id, parcel_amt: amt, parcel_label: label }); drawTicket();
      toast(amt == null ? 'Parcel charge back to the Setup amount' : amt > 0 ? `${label || ME.parcel.label}: ${money2(amt)} on bill #${S.order.number}` : 'No parcel charge on this bill', 'ok');
    }
    const sendKot = async ({ silent } = {}) => {
      if (!S.cart.size) return S.order;
      const body = { kind: S.kind, table: S.table, platform: S.platform, ext_ref: S.ext || '', items: [...S.cart].map(([id, v]) => ({ id, qty: v.qty, note: v.note || '', weight: v.weight })), phone: $('#pphone').value, customer: $('#pname').value, note: S.note, gst_rate: S.order ? undefined : S.gstRate, new_group: !!S.newGroup && !S.order, order_id: S.order?.id || null, parcel_amt: S.order || S.parcelAmt == null ? undefined : S.parcelAmt, parcel_label: S.order ? undefined : S.parcelLbl || undefined };
      const o = await api('pos_order', body);
      if ((body.phone || body.customer) && (o.phone !== body.phone.replace(/\D/g, '').slice(-10) || o.customer !== body.customer)) await api('order_customer', { id: o.id, phone: body.phone, customer: body.customer }).catch(() => {});
      S.order = o; S.newGroup = false; S.cart.clear();
      if (!silent) { toast(`KOT ${o.kot} sent to the kitchen · Bill #${o.number}`, 'ok'); if (prn().auto.kot) printKot(o, o.kot, { auto: true }); }
      ITEMS = await api('items').catch(() => ITEMS); refreshOrders().catch(() => {});
      return o;
    };
    // the server can't be reached: take the payment, print the bill, keep it on this device and send it when the server is back
    function offlineBill() {
      const lines = [...S.cart].map(([id, v]) => { const l = cartLine(id, v); return { id, name: l.name, price: l.price, qty: l.qty, note: v.note || '', gst: l.gst ?? null, kot: 1 }; });
      const pAmt = parcelOn(S.kind, lines, S.parcelAmt), disc = S._disc || 0, c = calcLines([...lines, ...pLine(pAmt, S.parcelLbl)], disc, S.gstRate), PM = UI().pay_methods || ['Cash', 'UPI', 'Card'];
      let mode = PM.includes('Cash') ? 'Cash' : PM[0];
      const m = modal(`<h2>Server not reachable</h2><p class="banner warn" style="margin:0">The internet or the server is down. Take this bill <b>offline</b>: it prints now, is kept on this device, and is sent to the server by itself when the connection is back (the invoice number is given then).</p>
        <div class="totals"><div class="grand"><span>To collect</span><span class="num">${money2(c.total)}</span></div></div>
        <div class="pay-methods">${PM.map(k => `<button data-om="${k}" class="${k === mode ? 'on' : ''}">${k}</button>`).join('')}</div>
        <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary lg" id="offOk">${icon('print')} Paid · print offline bill</button></div>`);
      m.el.addEventListener('click', e => { const b = e.target.closest('[data-om]'); if (b) { mode = b.dataset.om; $$('[data-om]', m.el).forEach(x => x.classList.toggle('on', x === b)); } });
      $('#offOk', m.el).onclick = () => {
        const n = store.get('pb.offn', 0) + 1; store.set('pb.offn', n);
        const ref = 'off' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), at = new Date().toISOString(), num = 'OFF-' + n;
        const payments = [{ method: mode, amount: c.total }];
        const body = { kind: S.kind, table: S.table, platform: S.platform, ext_ref: S.ext || '', items: [...S.cart].map(([id, v]) => ({ id, qty: v.qty, note: v.note || '', weight: v.weight })), phone: $('#pphone')?.value || '', customer: $('#pname')?.value || '',
          note: [S.note, `Offline bill ${num} · ${fmtDate(at)}`].filter(Boolean).join(' · '), gst_rate: S.gstRate, client_ref: ref, offline_at: at, parcel_amt: S.parcelAmt ?? undefined, parcel_label: S.parcelLbl || undefined };
        store.set('pb.offq', [...offQ(), { ref, at, num, total: c.total, body, pay: { discount: disc, payments } }]);
        const o = { number: num, items: lines, parcel: pAmt, parcel_label: S.parcelLbl, sub: c.sub, discount: c.discount, tax: c.tax, total: c.total, gst_info: c.by, paid: true, payments, created_at: at, kind: S.kind, table: S.table, party: 1, customer: body.customer, phone: body.phone, offline: true };
        m.close(); printBill(o, { auto: true }); toast(`Offline bill ${num} saved on this device · ${money2(c.total)}`, 'ok');
        openPos({ kind: S.kind === 'dine_in' ? 'dine_in' : S.kind });
      };
    }
    function addItem(id) {
      S.last = null; const it = ITEMS.find(i => i.id === id); if (!it) return;
      if (it.sold_by === 'weight') return weigh(it);
      const c = S.cart.get(id) || { qty: 0, note: '' }; if (it.stock !== null && c.qty + 1 > it.stock) return toast(`Only ${it.stock} × ${it.name} left`, 'bad');
      c.qty++; S.cart.set(id, c); drawTiles(); drawTicket();
    }
    // a dish sold by weight: read the scale (or type the weight)
    function weigh(it) {
      const prev = S.cart.get(it.id)?.weight || '';
      const m = modal(`<h2>Weigh ${esc(it.name)}</h2><p class="hint" style="margin:0">${money(it.price)} per kg</p>
        <div class="scale-read"><span id="wLive">${SCALE.kg != null ? SCALE.kg.toFixed(3) : '—'}</span> kg <span class="faint" id="wSrc">${SCALE.port ? 'from the scale' : navigator.serial ? 'scale not connected' : ''}</span></div>
        <div class="g2"><label>Weight (kg)<input id="wKg" type="number" min="0" step="0.005" value="${prev}" inputmode="decimal"></label><div><div class="hint">Price</div><div id="wPr" style="font-size:22px;font-weight:800">${money2(0)}</div></div></div>
        <div class="row" style="justify-content:flex-end">${navigator.serial && !SCALE.port ? '<button class="btn" id="wConn">Connect scale</button>' : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="wOk">Add to bill</button></div>`);
      const pr = () => { $('#wPr', m.el).textContent = money2(it.price * (Number($('#wKg', m.el).value) || 0)); };
      const live = kg => { if (!m.el.isConnected) return SCALE.subs.delete(live); $('#wLive', m.el).textContent = kg.toFixed(3); $('#wSrc', m.el).textContent = 'from the scale'; if (document.activeElement !== $('#wKg', m.el)) { $('#wKg', m.el).value = kg; pr(); } };
      SCALE.subs.add(live); if (SCALE.kg != null && SCALE.port) live(SCALE.kg);
      if (!SCALE.port && scaleCfg().on) scaleConnect(false).catch(() => {});
      $('#wKg', m.el).oninput = pr; pr(); if (!SCALE.port) $('#wKg', m.el).focus();
      if ($('#wConn', m.el)) $('#wConn', m.el).onclick = guard(async () => { if (await scaleConnect(true)) { $('#wConn', m.el).remove(); toast('Scale connected', 'ok'); } });
      const ok = () => { const w = Math.round((Number($('#wKg', m.el).value) || 0) * 1000) / 1000; if (w < 0.005) return toast('Put the item on the scale or type the weight', 'bad');
        S.cart.set(it.id, { qty: 1, note: S.cart.get(it.id)?.note || '', weight: w }); SCALE.subs.delete(live); m.close(); drawTiles(); drawTicket(); };
      $('#wOk', m.el).onclick = ok; $('#wKg', m.el).onkeydown = e => { if (e.key === 'Enter') ok(); };
    }
    // barcode scanner (it types the code very fast, then Enter): add that dish
    let bcBuf = '', bcT = 0;
    const scan = e => {
      const a = document.activeElement, inInput = /input|textarea|select/i.test(a?.tagName || '') && a.id !== 'pq';
      if (inInput || $('.overlay')) { bcBuf = ''; return; }
      if (e.key === 'Enter') { const code = bcBuf; const fast = code.length >= 3 && performance.now() - bcT < 80; bcBuf = '';
        const it = fast || a?.id === 'pq' ? ITEMS.find(i => i.barcode && i.barcode === (fast ? code : a.value.trim())) : null;
        if (it) { e.preventDefault(); e.stopImmediatePropagation(); if ($('#pq')) { $('#pq').value = ''; S.q = ''; drawTiles(); } addItem(it.id); toast(`Scanned: ${it.name}`, 'ok'); }
        else if (fast && a?.id !== 'pq') toast(`No dish has the barcode ${code}. Add it in Menu → Edit dish.`, 'bad');
        return; }
      if (e.key.length === 1) { const now = performance.now(); if (now - bcT > 80) bcBuf = ''; bcBuf += e.key; bcT = now; }
    };
    document.addEventListener('keydown', scan, true); cleanup.push(() => document.removeEventListener('keydown', scan, true));
    // running (unpaid) bills: tap one to open it; the list can be minimised
    function drawRun() {
      const el = $('#runbar'); if (!el) return;
      const run = liveOrders.filter(x => !x.paid && x.status !== 'cancelled' && x.id !== S.last?.order.id), oq = offQ();
      const off = oq.length ? `<div class="offbar">⏳ <b>${oq.length} offline bill${oq.length > 1 ? 's' : ''}</b> waiting to reach the server${oq.some(x => x.err) ? ` · <span style="color:var(--bad)">${esc(oq.find(x => x.err).err)}</span>` : ''} <button class="btn sm" data-offsync>Sync now</button></div>` : '';
      if (!run.length) { el.innerHTML = off; el.className = off ? 'runbar' : ''; return; }
      el.className = 'runbar' + (S.runMin ? ' min' : '');
      el.innerHTML = off + `<div class="row between" style="flex-wrap:nowrap"><b>Running bills <span class="chip">${run.length}</span></b><button class="btn sm ghost" data-runmin>${S.runMin ? 'Show ▾' : 'Minimise ▴'}</button></div>
        ${S.runMin ? '' : `<div class="runlist">${run.map(x => `<button class="runchip ${S.order?.id === x.id ? 'on' : ''}" data-run="${x.id}"><b>#${x.number}</b> ${esc(x.kind === 'dine_in' ? x.table : kindLabel(x.kind))} <span class="num">${money(x.total)}</span></button>`).join('')}</div>`}`;
    }
    every(drawRun, 5000);
    drawTiles(); drawTicket();
    const lookup = async () => { const ph = $('#pphone').value.replace(/\D/g, ''); if (ph.length < 10) { $('#custHint').textContent = ''; return; }
      try { const [c] = await api('customers', null, { query: '&q=' + ph }); if (c) { $('#custHint').textContent = `Returning customer · ${c.visits} visit(s) · ${money(c.spent)} spent · ${c.points} points${c.notes ? ' · ' + c.notes : ''}`; if (!$('#pname').value) $('#pname').value = c.name; } else $('#custHint').textContent = 'New customer: they will be saved when the bill is paid.'; } catch { /* ignore */ } };
    const v = $('#view').firstElementChild;   // fresh element each render, so handlers never stack
    v.addEventListener('click', guard(async e => {
      const t = e.target;
      const pl = t.closest('[data-plat]'); if (pl) { S.platform = pl.dataset.plat; store.set('pb.platform', S.platform); drawTicket(); return; }
      if (t.closest('#pDrawer')) { const P = prn(); await api('drawer_open', { reason: prompt('Why open the drawer? (optional, e.g. change for a note)') || '' }); await sendTo(P.bill, new Uint8Array(ESC.drawer)); toast('Cash drawer opened (noted in the Audit log)', 'ok'); return; }
      if (t.closest('#pCd')) { window.open('admin.php#cdisplay', 'pbcd', 'popup,width=1024,height=700'); return; }
      if (t.closest('[data-offsync]')) { await syncOffline(); drawRun(); if (offQ().length) toast('Still offline: bills stay saved on this device', 'bad'); return; }
      if (t.closest('[data-runmin]')) { S.runMin = !S.runMin; store.set('pb.runMin', S.runMin); drawRun(); return; }
      const rn = t.closest('[data-run]'); if (rn) { if (S.cart.size && !confirm('Leave the items you just added (not sent yet)?')) return; openPos({ order_id: Number(rn.dataset.run) }); return; }
      if (t.closest('[data-lastp]')) { printBill(S.last.order); return; }
      if (t.closest('[data-lastx]')) { S.last = null; drawTicket(); return; }
      const nd = t.closest('[data-ndel]'); if (nd) { S.cart.delete(Number(nd.dataset.ndel)); drawTiles(); drawTicket(); return; }
      if (t.closest('[data-preset]')) { e.preventDefault(); await setParcel(null, $('#pplbl')?.value || ''); return; }
      const sd = t.closest('[data-sdel]'); if (sd) { const idx = Number(sd.dataset.sdel), l = S.order.items[idx]; if (!confirm(`Remove ${l.qty} × ${l.name} from bill #${S.order.number}?`)) return;
        S.order = await api('order_lines', { id: S.order.id, qtys: { [idx]: 0 } }); printVoid(S.order, S.order.voided); ITEMS = await api('items'); drawTiles(); drawTicket(); toast('Item removed from the bill'); return; }
      const add = t.closest('[data-add]'); if (add) { addItem(Number(add.dataset.add)); return; }
      const cat = t.closest('[data-c]'); if (cat) { S.cat = cat.dataset.c; if (S.cat && S.q) { S.q = ''; if ($('#pq')) $('#pq').value = ''; } $$('#pcats button').forEach(b => b.classList.toggle('on', b === cat)); drawTiles(); return; }
      const k = t.closest('[data-kind]'); if (k) { S.kind = k.dataset.kind; store.set('pb.posKind', S.kind); S.order = null; S.parcelAmt = null; S.parcelLbl = ''; S.pShow = false; if (S.kind === 'dine_in') S.order = tables.find(x => x.label === S.table)?.order || null; drawTicket(); return; }
      const nq = t.closest('[data-nq]'); if (nq) { const id = Number(nq.dataset.nq), c = S.cart.get(id); c.qty += Number(nq.dataset.d); if (c.qty <= 0) S.cart.delete(id); drawTiles(); drawTicket(); return; }
      const sq = t.closest('[data-sq]'); if (sq) { const idx = Number(sq.dataset.sq); const nqv = S.order.items[idx].qty + Number(sq.dataset.d); S.order = await api('order_lines', { id: S.order.id, qtys: { [idx]: nqv } }); printVoid(S.order, S.order.voided); ITEMS = await api('items'); drawTiles(); drawTicket(); if (nqv <= 0) toast('Item removed from the bill'); return; }
      const note = t.closest('[data-note]'); if (note) { e.preventDefault(); const id = Number(note.dataset.note); const c = S.cart.get(id); const m = modal(`<h2>Note for ${esc(ITEMS.find(i => i.id === id).name)}</h2><input id="nt" maxlength="80" value="${esc(c.note)}" placeholder="e.g. less spicy, no ice"><div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ntok">Save</button></div>`); $('#nt', m.el).focus(); $('#ntok', m.el).onclick = () => { c.note = $('#nt', m.el).value.trim(); m.close(); drawTicket(); }; return; }
      const dt = t.closest('[data-dt]'); if (dt) { S.discType = dt.dataset.dt; drawTicket(); return; }
      if (t.closest('#kotBtn')) { await sendKot(); drawTiles(); drawTicket(); return; }
      if (t.closest('#payBtn')) { let o;
        try { o = await sendKot({ silent: S.cart.size === 0 || S.kind === 'quick' }); } catch (err) { if (err.offline && !S.order && S.cart.size) return offlineBill(); throw err; }
        if (o) settle(o, S._disc, r2 => { const kind = S.kind; openPos({ kind: kind === 'dine_in' && o.kind !== 'dine_in' ? o.kind : kind, last: r2 }); }, { fast: true }); return; }
      if (t.closest('#pPrint')) { printBill(S.order); return; }
      if (t.closest('#pKot')) { printKot(S.order, S.order.kot); return; }
      if (t.closest('#pClear')) { openPos({ kind: S.kind }); return; }
    }));
    v.addEventListener('change', e => {
      if (e.target.id === 'ptable') { S.table = e.target.value; S.newGroup = false; S.order = tables.find(x => x.label === S.table)?.order || null; drawTicket(); }
      if (e.target.id === 'pgst') { const v = e.target.value === '' ? null : Number(e.target.value);
        if (S.order) { api('order_gst', { id: S.order.id, rate: v }).then(o2 => { S.order = o2; drawTicket(); toast(v === null ? 'GST back to normal for this bill' : v === 0 ? 'No GST on this bill' : `GST ${v}% on this bill`, 'ok'); }).catch(err => toast(err.message, 'bad')); }
        else { S.gstRate = v; drawTicket(); } }
      if (e.target.id === 'pbill') { const ords = tables.find(x => x.label === S.table)?.orders || []; S.newGroup = e.target.value === 'new'; S.order = S.newGroup ? null : ords.find(x => x.id === Number(e.target.value)) || null; drawTicket(); }
      if (e.target.id === 'pphone') { S.phone = e.target.value; lookup(); }
      if (e.target.id === 'pname') S.customer = e.target.value;
      if (e.target.id === 'pnote') S.note = e.target.value;
      if (e.target.id === 'pext') S.ext = e.target.value.trim();
      if (e.target.id === 'ppchk') { const { pAmt, pAuto, pCust } = S._p || {}, lbl = S.order ? S.order.parcel_label : S.parcelLbl, P = ME.parcel || {};
        if (e.target.checked) { S.pShow = true;   // tick: the Setup charge if this order type has one, else the Setup amount, else type one
          const go = pAuto > 0 && pCust != null ? setParcel(null, lbl) : !pAuto && P.amount > 0 ? setParcel(P.amount, lbl) : Promise.resolve(drawTicket());
          go.then(() => { const i = $('#ppamt'); if (i && !Number(i.value)) i.focus(); }).catch(err => toast(err.message, 'bad'));
        } else { S.pShow = false;   // untick: no parcel charge on this bill
          if (pAmt > 0) { if (S.order && !confirm(`Remove the parcel charge from bill #${S.order.number}?`)) { e.target.checked = true; S.pShow = true; return; } setParcel(0, lbl).catch(err => toast(err.message, 'bad')); } else drawTicket(); }
        return; }
      if (e.target.id === 'ppamt' || e.target.id === 'pplbl') { const v = $('#ppamt').value.trim();   // empty amount = the Setup rule again
        setParcel(v === '' ? null : Math.max(0, Math.min(1000, Number(v) || 0)), $('#pplbl').value).catch(err => toast(err.message, 'bad')); }
    });
    v.addEventListener('input', e => {
      if (e.target.id === 'pq') { S.q = e.target.value;   // searching looks through the whole menu: the category goes back to All
        if (S.q.trim() && S.cat) { S.cat = ''; $$('#pcats button').forEach(b => b.classList.toggle('on', b.dataset.c === '')); }
        drawTiles(); }
      if (e.target.id === 'pdisc') { S.discVal = Math.max(0, Number(e.target.value) || 0); const pos = e.target.selectionStart; drawTicket(); const d = $('#pdisc'); d.focus(); try { d.setSelectionRange(pos, pos); } catch { /* number input */ } }
    });
    $('#pq').addEventListener('keydown', e => { if (e.key === 'Enter') { const first = visible().find(i => !i.sold_out && !(i.stock !== null && i.stock <= 0)); if (first) { $(`[data-add="${first.id}"]`)?.click(); e.target.select(); } } });
    const slash = e => { if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); $('#pq')?.focus(); } };
    document.addEventListener('keydown', slash); cleanup.push(() => document.removeEventListener('keydown', slash));
    if (S.phone || S.order?.phone) lookup();
    if (!$('#pq').value) $('#pq').placeholder = 'Search or scan a barcode… (press / to focus, Enter to add)';
  }

  // ---------- settle (payment) ----------
  // Settle: one payment, split between payment methods, or split per person (equally or by what each ate)
  function settle(o, discount, done, { fast } = {}) {
    const PM = [...(o.kind === 'online' && o.platform ? [o.platform] : []), ...(UI().pay_methods || ['Cash', 'UPI', 'Card']), ...(UI().features?.khata !== false ? ['Credit'] : [])];
    const defM = o.kind === 'online' && o.platform ? o.platform : PM.includes('UPI') ? 'UPI' : PM[0];
    let disc = discount ?? o.discount ?? 0, mode = defM, how = 'one', crPhone = o.phone || '', crName = o.customer || '';
    // split per person
    let people = 2, by = 'equal', names = [], pm = [], assign = {};
    const units = o.items.flatMap((l, li) => Array.from({ length: l.qty }, (_, k) => ({ key: li + ':' + k, li, name: l.name, price: l.price, n: k + 1, of: l.qty })));
    const m = modal(`<div class="card-h"><h2>Settle bill #${o.number}${o.kind === 'dine_in' ? ' · ' + esc(o.table) : ''}</h2><button class="btn sm ghost" data-close>Close</button></div><div id="payBody"></div>`, { wide: true });
    const label = i => (names[i] || '').trim() || `Person ${i + 1}`;
    // each person's share of the bill (discount and GST shared in proportion)
    const shares = () => {
      const c = calcLines(billLines(o), disc, o.gst_rate), cents = Math.round(c.total * 100);
      let base;
      if (by === 'equal') base = Array.from({ length: people }, () => 1);
      else { base = Array(people).fill(0); units.forEach(u => { const a = assign[u.key]; if (a != null && a < people) base[a] += u.price; }); }
      const sum = base.reduce((a, x) => a + x, 0) || 1;
      const out = base.map(x => Math.floor(cents * x / sum) / 100);
      const last = base.reduce((li, x, i) => x > 0 ? i : li, people - 1);
      out[last] = Math.round((c.total - out.reduce((a, x, i) => i === last ? a : a + x, 0)) * 100) / 100;
      return { c, out, base, sum };
    };
    const unassigned = () => by === 'items' ? units.filter(u => assign[u.key] == null || assign[u.key] >= people).length : 0;
    // a bill slip for one person: their items (or an equal share) with their part of the totals
    const slip = (i, paid) => { const { c, out, base, sum } = shares(), r = c.total ? out[i] / c.total : 0;
      const items = by === 'items' ? Object.values(units.filter(u => assign[u.key] === i).reduce((acc, u) => { (acc[u.li] = acc[u.li] || { ...o.items[u.li], qty: 0 }).qty++; return acc; }, {}))
        : [{ name: `Equal share of bill #${o.number} (${people} people)`, qty: 1, price: Math.round(c.sub / people * 100) / 100 }];
      return { ...o, items, sub: Math.round(c.sub * r * 100) / 100, discount: Math.round(c.discount * r * 100) / 100, tax: Math.round(c.tax * r * 100) / 100, total: out[i], paid, parcel: 0,
        gst_info: Object.fromEntries(Object.entries(c.by).map(([k, v]) => [k, Math.round(v * r * 100) / 100])), part: `${label(i)} · ${i + 1} of ${people}`, payments: paid ? [{ method: pm[i] || defM, amount: out[i] }] : [] }; };
    // Credit (Khata): the bill goes on the customer's account, so we need who they are
    const crBox = () => `<div class="crbox"><b>On credit (Khata)</b><div class="g2"><label>Customer phone<input id="crP" inputmode="tel" maxlength="14" value="${esc(crPhone)}"></label><label>Name<input id="crN" maxlength="80" value="${esc(crName)}"></label></div><div class="hint" id="crDue"></div></div>`;
    const crLook = async () => { const ph = (crPhone || '').replace(/\D/g, ''); const h = $('#crDue', m.el); if (!h) return; if (ph.length < 10) { h.textContent = ''; return; }
      try { const [cu] = await api('customers', null, { query: '&q=' + ph }); h.textContent = cu ? `${cu.name || 'Customer'} already owes ${money2(cu.due || 0)}` : 'New customer: a Khata account is opened for them.'; if (cu && !crName) { crName = cu.name; $('#crN', m.el).value = cu.name; } } catch { /* ignore */ } };
    const draw = () => {
      const c = calcLines(billLines(o), disc, o.gst_rate);
      const head = `<div class="totals"><div><span>Subtotal</span><span class="num">${money2(c.sub)}</span></div>${c.discount ? `<div><span>Discount</span><span class="num">−${money2(c.discount)}</span></div>` : ''}${gstOn() && c.tax ? `<div class="muted"><span>${gstLabel(c.by)}</span><span class="num">${money2(c.tax)}</span></div>` : ''}<div class="grand"><span>To collect</span><span class="num">${money2(c.total)}</span></div></div>
        <div class="seg pay-how" role="tablist">${[['one', 'One payment'], ['methods', 'Split by method'], ['people', 'Split per person']].map(([k, l]) => `<button data-how="${k}" class="${how === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      let body = '';
      if (how === 'one') body = `<div class="pay-methods">${PM.map(k => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${k}</button>`).join('')}</div>
             ${mode === 'Cash' ? `<div class="g2"><label>Cash received<input id="tendered" type="number" min="0" step="any" placeholder="${c.total}"></label><div><div class="hint">Change to return</div><div id="change" style="font-size:24px;font-weight:800">${money2(0)}</div></div></div>` : ''}
             ${mode === 'Credit' ? crBox() : ''}
             ${mode === o.platform && o.kind === 'online' ? `<p class="banner info" style="margin:0">Paid to ${esc(o.platform)}: the platform pays the café later, less its commission.</p>` : ''}
             ${mode === 'UPI' ? (ME.upi_id ? `<div class="upi-box"><div class="code">${qrSvg(upiUri({ ...o, total: c.total }))}</div><div><b>Ask the customer to scan with any UPI app</b><div class="hint">Amount ${money2(c.total)} is filled in. Pays to ${esc(ME.upi_id)}. Check the payment arrived, then confirm.</div></div></div>` : '<p class="banner warn">Add your UPI ID in Setup to show a payment QR here.</p>') : ''}`;
      if (how === 'methods') body = `<div class="g3">${PM.map(k => `<label>${k === 'Credit' ? 'Credit (Khata)' : esc(k)}<input type="number" min="0" step="any" data-split="${esc(k)}" placeholder="0"></label>`).join('')}</div><p class="hint" id="splitHint"></p>${PM.includes('Credit') ? `<div id="crWrap" hidden>${crBox()}</div>` : ''}`;
      cdSend({ t: 'pay', total: c.total, upi: ME.upi_id && (how !== 'one' || mode === 'UPI') ? upiUri({ ...o, total: c.total }) : '' });
      if (how === 'people') {
        const { out } = shares(), left = unassigned();
        body = `<div class="row between"><div class="row"><span class="hint">People</span><span class="step"><button data-pp="-1" aria-label="Fewer people">−</button><span>${people}</span><button data-pp="1" aria-label="More people">+</button></span></div>
            <div class="seg">${[['equal', 'Split equally'], ['items', 'By what each ate']].map(([k, l]) => `<button data-by="${k}" class="${by === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          ${by === 'items' ? `<div class="assign"><div class="hint">Tap the person who had each item${left ? ` · <b style="color:var(--bad)">${left} item${left > 1 ? 's' : ''} not given to anyone</b>` : ' · all items given ✓'}</div>
            ${units.map(u => `<div class="arow"><span>${esc(u.name)}${u.of > 1 ? ` <span class="faint">(${u.n} of ${u.of})</span>` : ''} <span class="faint num">${money2(u.price)}</span></span><span class="who">${Array.from({ length: people }, (_, i) => `<button data-as="${u.key}" data-i="${i}" class="${assign[u.key] === i ? 'on' : ''}" title="${esc(label(i))}">${i + 1}</button>`).join('')}</span></div>`).join('')}</div>` : ''}
          <div class="people">${Array.from({ length: people }, (_, i) => `<div class="pcard">
            <div class="row between"><input data-name="${i}" value="${esc(names[i] || '')}" placeholder="Person ${i + 1}" maxlength="24" aria-label="Name of person ${i + 1}"><b class="num" style="font-size:20px">${money2(out[i])}</b></div>
            <div class="row">${PM.map(k => `<button class="btn sm ${(pm[i] || defM) === k ? 'violet' : ''}" data-pm="${i}" data-k="${k}">${k}</button>`).join('')}<button class="btn sm ghost" data-slip="${i}" title="Print this person's bill">${icon('print')}</button></div>
            ${(pm[i] || defM) === 'UPI' && ME.upi_id && out[i] > 0 ? `<details><summary class="hint" style="cursor:pointer">Show UPI QR for ${money2(out[i])}</summary><div class="upi-box" style="grid-template-columns:120px 1fr"><div class="code">${qrSvg(upiUri({ ...o, total: out[i] }))}</div><div class="hint">${esc(label(i))} scans to pay ${money2(out[i])}.</div></div></details>` : ''}</div>`).join('')}</div>`;
      }
      const blocked = how === 'people' && unassigned();
      setTimeout(crLook);
      $('#payBody', m.el).innerHTML = head + body + `<div class="row" style="justify-content:flex-end"><button class="btn lg" data-close>Cancel</button><button class="btn violet lg" id="confirmSave" data-cpay="save" ${blocked ? 'disabled' : ''}>💾 Confirm &amp; save bill</button><button class="btn primary lg" id="confirmPay" data-cpay="print" ${blocked ? 'disabled' : ''}>${icon('print')} Confirm &amp; print bill · ${money2(c.total)}</button></div>${how === 'people' ? `<p class="hint" style="margin:0;text-align:right">${people} payments</p>` : ''}`;
    };
    draw();
    m.el.addEventListener('click', guard(async e => {
      const t = e.target;
      const hw = t.closest('[data-how]'); if (hw) { how = hw.dataset.how; draw(); return; }
      const b = t.closest('[data-m]'); if (b) { mode = b.dataset.m; draw(); return; }
      const pp = t.closest('[data-pp]'); if (pp) { people = Math.max(2, Math.min(20, people + Number(pp.dataset.pp))); draw(); return; }
      const bb = t.closest('[data-by]'); if (bb) { by = bb.dataset.by; draw(); return; }
      const as = t.closest('[data-as]'); if (as) { assign[as.dataset.as] = Number(as.dataset.i); draw(); return; }
      const pmb = t.closest('[data-pm]'); if (pmb) { pm[Number(pmb.dataset.pm)] = pmb.dataset.k; draw(); return; }
      const sl = t.closest('[data-slip]'); if (sl) { printBill(slip(Number(sl.dataset.slip), false)); return; }
      const cp = t.closest('[data-cpay]');
      if (cp) {
        const doPrint = cp.dataset.cpay === 'print';
        const c = calcLines(billLines(o), disc, o.gst_rate);
        let payments;
        if (how === 'methods') payments = $$('[data-split]', m.el).map(i => ({ method: i.dataset.split, amount: Number(i.value) || 0 })).filter(p => p.amount > 0);
        else if (how === 'people') { const { out } = shares(); payments = out.map((a, i) => ({ method: pm[i] || defM, amount: a, person: label(i) })).filter(p => p.amount > 0); }
        else payments = [{ method: mode, amount: mode === 'Cash' && Number($('#tendered', m.el)?.value) > c.total ? Number($('#tendered', m.el).value) : c.total }];
        $$('[data-cpay]', m.el).forEach(b => { b.disabled = true; });
        try {
          const r = await withApproval(ap => api('pay', { id: o.id, discount: disc, payments, approver: ap || undefined, customer: payments.some(p => p.method === 'Credit') ? { phone: crPhone, name: crName } : undefined }));
          cdSend({ t: 'thanks', total: r.order.total, change: r.change });
          m.close(); refreshOrders().catch(() => {});
          const per = how === 'people';
          if (fast && !per) {   // POS: print, then straight to a new bill (the last bill stays one tap away)
            if (doPrint) printBill(r.order, { auto: true });
            toast(`Bill #${o.number} ${doPrint ? 'paid and printed' : 'paid and saved'} · ${money2(r.order.total)}${r.change ? ` · change ${money2(r.change)}` : ''}`, 'ok');
            done && done({ order: r.order, change: r.change }); return;
          }
          const done2 = modal(`<h2>Paid ✓</h2><p class="banner ok">Bill #${o.number} settled · ${money2(r.order.total)}${r.change ? ` · give back <b>${money2(r.change)}</b> change` : ''}</p>
            ${per ? `<div class="tbl"><table><tbody>${payments.map(p => `<tr><td>${esc(p.person)}</td><td>${esc(p.method)}</td><td class="r num"><b>${money2(p.amount)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
            <div class="row">${per ? `<button class="btn violet" id="dSlips">${icon('print')} Print each person's bill</button>` : ''}<button class="btn ${per ? '' : 'violet'}" id="dPrint">${icon('print')} Print ${per ? 'full ' : ''}bill</button>${r.order.phone ? `<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(r.order))}">${icon('wa')} Send on WhatsApp</a>` : `<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(r.order))}">${icon('wa')} Share on WhatsApp</a>`}<button class="btn primary" data-close>Done</button></div>`);
          $('#dPrint', done2.el).onclick = () => printBill(r.order);
          if (per) $('#dSlips', done2.el).onclick = async () => { for (let i = 0; i < people; i++) { if (shares().out[i] > 0) { await printBill(slip(i, true)); await new Promise(res => setTimeout(res, 1200)); } } };
          if (doPrint) printBill(r.order, { auto: true });
          done && done();
        } finally { $$('[data-cpay]', m.el).forEach(b => { b.disabled = false; }); }
      }
    }));
    m.el.addEventListener('input', e => {
      const c = calcLines(billLines(o), disc, o.gst_rate);
      if (e.target.id === 'tendered') $('#change', m.el).textContent = money2(Math.max(0, (Number(e.target.value) || 0) - c.total));
      if (e.target.dataset.split) { const s2 = $$('[data-split]', m.el).reduce((a, i) => a + (Number(i.value) || 0), 0); $('#splitHint', m.el).textContent = s2 >= c.total - 0.009 ? `Covered ✓ ${s2 > c.total ? '· change ' + money2(s2 - c.total) : ''}` : `Remaining: ${money2(c.total - s2)}`; }
      if (e.target.dataset.name != null) names[Number(e.target.dataset.name)] = e.target.value;
      if (e.target.id === 'crP') { crPhone = e.target.value; crLook(); }
      if (e.target.id === 'crN') crName = e.target.value;
      if (e.target.dataset.split === 'Credit' && $('#crWrap', m.el)) { $('#crWrap', m.el).hidden = !(Number(e.target.value) > 0); crLook(); }
    });
  }

  // =========================================================== TABLES (floor)
  function floor() {
    let curFloor = store.get('pb.floor', 0);
    const draw = guard(async () => {
      const f = await api('floor');
      if (curFloor && !f.floors.some(fl => fl.id === curFloor)) curFloor = 0;
      const st = (o, t) => t.pending ? ['bill', `📥 ${t.pending} QR order${t.pending > 1 ? 's' : ''} to confirm`] : (t.bill || o?.bill_requested) ? ['bill', '🧾 Bill requested'] : (t.call || o?.waiter_called) ? ['bill', '🔔 Calling waiter']
        : t.dirty ? ['dirty', '🧹 Needs cleaning'] : !o ? ['', 'Free'] : o.status === 'ready' ? ['ready', 'Food ready'] : ['busy', o.status === 'served' ? 'Served' : 'Ordered'];
      $('#view').innerHTML = `<div class="grid"><div class="card-h"><div class="legend"><span><i style="background:var(--line-2)"></i>Free</span><span><i style="background:var(--violet)"></i>Occupied</span><span><i style="background:var(--pista-2)"></i>Food ready</span><span><i style="background:var(--warn)"></i>Needs cleaning</span><span><i style="background:var(--bad)"></i>Needs attention</span></div>
        <div class="row"><button class="btn" data-new="takeaway">${icon('plus')} Takeaway</button><button class="btn" data-new="delivery">${icon('plus')} Delivery</button></div></div>
        ${f.floors.length > 1 ? `<div class="seg ftabs" role="tablist">${[{ id: 0, name: 'All floors' }, ...f.floors].map(fl => { const ts = f.tables.filter(t => !fl.id || t.floor === fl.id), busy = ts.filter(t => t.order).length;
          return `<button role="tab" data-ftab="${fl.id}" class="${curFloor === fl.id ? 'on' : ''}">${esc(fl.name)} <span class="faint">${busy}/${ts.length}</span></button>`; }).join('')}</div>` : ''}
        ${(() => { const card = t => { const [cls, label] = st(t.order, t); return `<button class="tcard ${cls}" data-t="${esc(t.label)}"><div class="row between"><span class="lb">${esc(t.label)}</span><span class="faint num">${t.cube ? `<span title="Table cube ${t.cube}" style="color:${t.cube === 'online' ? 'var(--ok)' : 'var(--faint)'}">◆</span> ` : ''}${t.order ? `${ago(t.order.created_at)}m` : ''}</span></div><div class="st">${label}</div>${t.resv ? `<div class="resv">📅 ${esc(fmtTime(t.resv.at.replace(' ', 'T')))} · ${esc(t.resv.name)} (${t.resv.people})</div>` : ''}${(t.orders || []).length > 1 ? `<div class="amt">${t.orders.length} bills · ${money(t.orders.reduce((a, x) => a + x.total, 0))}</div>` : t.order ? `<div class="amt">${money(t.order.total)} · #${t.order.number}</div>` : t.dirty ? '<div class="faint">Tap when cleaned</div>' : '<div class="faint">Tap to start a bill</div>'}</button>`; };
          const groups = f.floors.length > 1 && !curFloor ? f.floors.map(fl => [fl.name, f.tables.filter(t => t.floor === fl.id)]) : [[null, f.tables.filter(t => !curFloor || t.floor === curFloor)]];
          return groups.map(([name, ts]) => `${name ? `<h3 class="fhead">${esc(name)}</h3>` : ''}<div class="floor">${ts.map(card).join('') || '<div class="empty">No tables on this floor. Add them in QR codes.</div>'}</div>`).join(''); })()}
        <div class="card"><h2>Takeaway & delivery in progress</h2>${f.others.length ? `<div class="tbl"><table><tbody>${f.others.map(o => `<tr class="click" data-o="${o.id}"><td><b>#${o.number}</b> ${esc(kindLabel(o.kind))}</td><td>${esc(o.customer || o.phone || '')}</td><td><span class="chip ${o.status}">${o.status}</span></td><td class="r num"><b>${money(o.total)}</b></td></tr>`).join('')}</tbody></table></div>` : '<p class="faint">None right now.</p>'}</div></div>`;
      $$('[data-t]').forEach(b => b.onclick = async () => { const t = f.tables.find(x => x.label === b.dataset.t);
        if (t.call || t.bill || t.order?.waiter_called) await api('table_ack', { table: t.label }).catch(() => {});
        if (t.pending) { location.hash = 'tableorders'; return; }
        if (t.dirty && !t.order) {
          const m = modal(`<h2>Table ${esc(t.label)} needs cleaning</h2><p class="hint">The last guests paid and left. Mark it clean once it's ready for new guests.</p>
            <div class="row" style="justify-content:flex-end"><button class="btn" id="cStart">Start a bill anyway</button><button class="btn primary" id="cDone">${icon('clean')} Mark as clean</button></div>`);
          $('#cDone', m.el).onclick = guard(async () => { await api('table_clean', { table: t.label }); m.close(); toast(`Table ${t.label} is ready`, 'ok'); draw(); });
          $('#cStart', m.el).onclick = () => { m.close(); openPos({ kind: 'dine_in', table: t.label }); };
          return;
        }
        openPos({ kind: 'dine_in', table: t.label }); });
      $$('[data-new]').forEach(b => b.onclick = () => openPos({ kind: b.dataset.new }));
      $$('[data-ftab]').forEach(b => b.onclick = () => { curFloor = Number(b.dataset.ftab); store.set('pb.floor', curFloor); draw(); });
      $$('[data-o]').forEach(r => r.onclick = () => openPos({ order_id: Number(r.dataset.o) }));
    });
    draw(); every(draw, 8000);
  }

  // =========================================================== KITCHEN
  function kitchen() {
    $('#view').innerHTML = `<div class="row between" style="margin-bottom:12px"><p class="hint" style="margin:0">Each round of items is its own ticket (KOT). Tickets older than ${ME.late_min} min turn red. New tickets chime (tap the page once to allow sound).</p><label class="check"><input type="checkbox" id="autoKot" ${prn().auto.kot_incoming ? 'checked' : ''}> Print new KOTs on this device</label></div>${soundBar('kitchen')}<div class="board" id="kb"></div>`;
    $('#autoKot').onchange = e => { const v = prn(); v.auto.kot_incoming = e.target.checked; prnSave(v); if (e.target.checked) kotMark(tickets(liveOrders).map(x => x.o.id + ':' + x.kot)); toast(e.target.checked ? 'New KOTs will print on this device (set the printer in Printer setup)' : 'Automatic KOT printing off', 'ok'); };
    const draw = guard(async () => {
      const ts = tickets(await refreshOrders());
      const mins = x => Math.max(0, Math.floor((Date.now() / 1000 - x.t) / 60));
      const col = (st, label, next, btn) => { const list = ts.filter(x => x.st === st).sort((a, b) => a.t - b.t);
        return `<div><div class="colh"><span>${label}</span><span>${list.length}</span></div>${list.map(x => { const o = x.o; return `<div class="ticket ${st} ${st !== 'ready' && mins(x) >= ME.late_min ? 'late' : ''}">
          <div class="row between"><span class="where">${esc(whereOf(o))}</span><span class="faint num">#${o.number} · KOT ${x.kot} · ${mins(x)}m</span></div>
          ${o.customer || (o.paid && o.kind !== 'dine_in') ? `<div class="muted">${esc(o.customer || '')} ${o.paid && o.kind !== 'dine_in' ? '<span class="chip ok">Paid online</span>' : ''}</div>` : ''}
          <ul>${x.lines.map(l => `<li><b>${l.qty}×</b> ${esc(l.name)}${l.note ? ` <span class="note">— ${esc(l.note)}</span>` : ''}</li>`).join('')}</ul>${o.note && x.kot === 1 ? `<div class="note">“${esc(o.note)}”</div>` : ''}
          <div class="row"><button class="btn sm" data-print="${o.id}" data-k="${x.kot}" aria-label="Print KOT">${icon('print')}</button>${st !== 'new' ? `<button class="btn sm" data-id="${o.id}" data-k="${x.kot}" data-st="${st === 'ready' ? 'preparing' : 'new'}" aria-label="Move back">↩</button>` : ''}<button class="btn primary" style="flex:1" data-id="${o.id}" data-k="${x.kot}" data-st="${next}">${btn}</button></div></div>`; }).join('') || `<div class="empty">${st === 'new' ? 'Waiting for orders…' : 'Nothing here'}</div>`}</div>`; };
      const now = Date.now() / 1000, vs = liveOrders.flatMap(o => (o.voids || []).filter(v => now - v.at < 1200).map(v => ({ ...v, o }))).sort((a, b) => b.at - a.at);
      $('#kb').innerHTML = (vs.length ? `<div class="voids"><b>✕ Cancelled: do not prepare</b>${vs.slice(0, 8).map(v => `<span class="vchip">${esc(v.o.kind === 'dine_in' ? v.o.table : kindLabel(v.o.kind))} · #${v.o.number}${v.kot ? ' · KOT ' + v.kot : ''}: <b>${v.qty}× ${esc(v.name)}</b> <span class="faint">${Math.floor((now - v.at) / 60)}m ago</span></span>`).join('')}${vs.length > 8 ? `<span class="faint">+${vs.length - 8} more</span>` : ''}</div>` : '')
        + col('new', 'New', 'preparing', 'Start') + col('preparing', 'Preparing', 'ready', 'Ready') + col('ready', 'Ready to serve', 'served', 'Served');
    });
    $('#kb').onclick = guard(async e => {
      const p = e.target.closest('[data-print]'); if (p) { const o = liveOrders.find(x => x.id === Number(p.dataset.print)); printKot(o, Number(p.dataset.k)); return; }
      const b = e.target.closest('[data-st]'); if (!b) return; b.disabled = true; await api('order_status', { id: Number(b.dataset.id), kot: Number(b.dataset.k), status: b.dataset.st }); draw();
    });
    draw(); every(draw, 6000);
  }

  // =========================================================== RESERVATIONS
  async function reservations() {
    let day = ME.today, tables = [];
    try { tables = (await api('floor')).tables.map(t => t.label); } catch { /* ignore */ }
    const ST = { booked: ['Booked', 'new'], seated: ['Seated', 'ok'], cancelled: ['Cancelled', 'cancelled'], no_show: ['No-show', 'alert'] };
    $('#view').innerHTML = `<div class="split"><div class="card"><div class="card-h"><h2>Bookings</h2><div class="row" style="flex-wrap:nowrap;gap:6px"><button class="btn sm" id="rvPrev" aria-label="Day before">‹</button><input type="date" id="rvDay" value="${day}" style="width:auto"><button class="btn sm" id="rvNext" aria-label="Next day">›</button></div></div><div id="rvList"></div></div>
      <form class="card" id="rvf"><h2 id="rvT">New booking</h2><input type="hidden" id="rvId">
        <div class="g2"><label>Guest name<input id="rvN" required maxlength="80"></label><label>Phone<input id="rvP" inputmode="tel" maxlength="14"></label></div>
        <div class="g3"><label>Date<input id="rvD" type="date" required value="${day}" min="${ME.today}"></label><label>Time<input id="rvH" type="time" required value="19:30"></label><label>People<input id="rvC" type="number" min="1" max="100" value="2"></label></div>
        <label>Table (optional)<select id="rvTb"><option value="">Choose later</option>${tables.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
        <label>Note<input id="rvO" maxlength="200" placeholder="e.g. birthday, window seat, high chair"></label>
        <div class="row"><button class="btn primary" id="rvSave">Save booking</button><button class="btn" type="button" id="rvCancel" hidden>Cancel edit</button></div>
        <p class="hint" style="margin:0">Booked tables show the guest's name on Tables from 3 hours before. A table can't be booked twice within 90 minutes.</p></form></div>`;
    let rows = [];
    const draw = guard(async () => {
      const r = await api('reservations', null, { query: '&day=' + day }); rows = r.rows; $('#rvDay').value = day;
      $('#rvList').innerHTML = rows.length ? `<div class="tbl"><table><tbody>${rows.map(x => `<tr class="${x.status !== 'booked' ? 'muted' : ''}"><td class="num"><b>${esc(fmtTime(x.at.replace(' ', 'T')))}</b></td><td><b>${esc(x.name)}</b> <span class="faint">· ${x.people} people${x.phone ? ' · ' + esc(x.phone) : ''}</span>${x.note ? `<div class="faint">${esc(x.note)}</div>` : ''}</td>
        <td>${x.table ? `<span class="chip">${esc(x.table)}</span>` : '<span class="faint">no table</span>'}</td><td><span class="chip ${ST[x.status][1]}">${ST[x.status][0]}</span></td>
        <td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap">${x.status === 'booked' ? `<button class="btn sm primary" data-seat="${x.id}">Seat</button><button class="btn sm" data-rs="no_show" data-id="${x.id}">No-show</button><button class="btn sm" data-ed="${x.id}">Edit</button><button class="btn sm danger" data-rs="cancelled" data-id="${x.id}">Cancel</button>` : `<button class="btn sm ghost" data-rs="booked" data-id="${x.id}">Undo</button>`}${x.phone ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/91${esc(x.phone)}?text=${encodeURIComponent(`Hello ${x.name}, your table for ${x.people} at ${ME.cafe} is booked for ${new Date(x.at.replace(' ', 'T')).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. See you soon!`)}">${icon('wa')}</a>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No bookings for this day.</div>';
    });
    const reset = () => { $('#rvf').reset(); $('#rvId').value = ''; $('#rvD').value = day; $('#rvT').textContent = 'New booking'; $('#rvCancel').hidden = true; };
    const shift = n => { const d = new Date(day + 'T12:00'); d.setDate(d.getDate() + n); day = d.toLocaleDateString('en-CA'); draw(); };
    $('#rvPrev').onclick = () => shift(-1); $('#rvNext').onclick = () => shift(1); $('#rvDay').onchange = e => { day = e.target.value || ME.today; draw(); };
    $('#rvCancel').onclick = reset;
    $('#rvf').onsubmit = guard(async e => { e.preventDefault();
      await api('reservation_save', { id: Number($('#rvId').value) || null, name: $('#rvN').value, phone: $('#rvP').value, people: Number($('#rvC').value), at: $('#rvD').value + ' ' + $('#rvH').value + ':00', table: $('#rvTb').value, note: $('#rvO').value });
      toast('Booking saved', 'ok'); day = $('#rvD').value; reset(); draw(); });
    $('#rvList').onclick = guard(async e => {
      const st = e.target.closest('[data-rs]'); if (st) { await api('reservation_status', { id: Number(st.dataset.id), status: st.dataset.rs }); draw(); return; }
      const ed = e.target.closest('[data-ed]'); if (ed) { const x = rows.find(y => y.id === Number(ed.dataset.ed)); $('#rvId').value = x.id; $('#rvN').value = x.name; $('#rvP').value = x.phone; $('#rvC').value = x.people; $('#rvD').value = x.at.slice(0, 10); $('#rvH').value = x.at.slice(11, 16); $('#rvTb').value = x.table || ''; $('#rvO').value = x.note; $('#rvT').textContent = 'Edit booking'; $('#rvCancel').hidden = false; return; }
      const se = e.target.closest('[data-seat]'); if (se) { const x = rows.find(y => y.id === Number(se.dataset.seat)); let tb = x.table;
        if (!tb) { tb = prompt(`Which table for ${x.name} (${x.people})?\n${tables.join(', ')}`, tables[0] || ''); if (!tb) return; if (!tables.includes(tb)) return toast('Unknown table', 'bad'); }
        await api('reservation_status', { id: x.id, status: 'seated', table: tb }); toast(`${x.name} seated at ${tb}`, 'ok'); openPos({ kind: 'dine_in', table: tb, customer: x.name, phone: x.phone, note: x.note }); }
    });
    draw(); every(draw, 30000);
  }

  // =========================================================== TOKEN DISPLAY (TV for takeaway customers, with voice)
  const voiceCfg = () => ({ on: true, repeat: 2, lang: 'en-IN', text: 'please collect your order', ...store.get('pb.voice', {}) });
  function say(n) {
    const v = voiceCfg(); if (!v.on || !('speechSynthesis' in window)) return;
    try { play('call'); } catch { /* ignore */ }
    for (let i = 0; i < Math.max(1, Math.min(3, v.repeat)); i++) { const u = new SpeechSynthesisUtterance(`Token number ${n}, ${v.text}`); u.lang = v.lang; u.rate = 0.9;
      const vo = speechSynthesis.getVoices().find(x => x.lang === v.lang) || speechSynthesis.getVoices().find(x => x.lang.startsWith(v.lang.slice(0, 2))); if (vo) u.voice = vo; speechSynthesis.speak(u); }
  }
  function tokens() {
    const said = new Set(JSON.parse(sessionStorage.getItem('pb.said') || '[]')); let first = true;
    const start = () => { document.body.classList.add('kiosk', 'kiosk-on'); document.documentElement.requestFullscreen?.().catch(() => {}); say.warm = true; draw(); };
    cleanup.push(() => document.body.classList.remove('kiosk', 'kiosk-on'));
    const v = voiceCfg();
    $('#view').innerHTML = `<div class="tokens"><div class="tk-head"><b>${esc(ME.cafe)}</b><span class="tk-clock" id="tkClock"></span><span class="row" style="gap:6px"><button class="btn sm" id="tkVoice">${v.on ? '🔊 Voice on' : '🔇 Voice off'}</button><button class="btn sm" id="tkTest">Test voice</button><button class="btn sm" id="tkFull">⛶ Full screen</button><button class="btn sm ghost" id="tkExit">Exit</button></span></div>
      <div class="tk-cols"><div class="tk-col prep"><h2>Preparing</h2><div id="tkPrep" class="tk-list"></div></div><div class="tk-col ready"><h2>Ready · please collect</h2><div id="tkReady" class="tk-list"></div></div></div>
      <p class="hint tk-help">Shows takeaway orders by bill number. When the kitchen marks one <b>Ready</b>, it moves across and is called out. Open this on a TV or tablet near the counter; tap a ready number to call it again.</p></div>`;
    const draw = guard(async () => {
      const os = (await refreshOrders()).filter(o => o.kind === 'takeaway' && o.status !== 'cancelled' && o.created_at && Date.now() - Date.parse(o.created_at) < 6 * 3600e3);
      const prep = os.filter(o => ['new', 'preparing'].includes(o.status)), ready = os.filter(o => o.status === 'ready');
      $('#tkPrep').innerHTML = prep.map(o => `<div class="tk">${o.number}</div>`).join('') || '<div class="faint">—</div>';
      $('#tkReady').innerHTML = ready.map(o => `<button class="tk on ${said.has(o.id) ? '' : 'new'}" data-say="${o.number}">${o.number}</button>`).join('') || '<div class="faint">—</div>';
      ready.filter(o => !said.has(o.id)).forEach(o => { said.add(o.id); if (!first) say(o.number); });
      first = false; sessionStorage.setItem('pb.said', JSON.stringify([...said].slice(-200)));
      $('#tkClock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });
    $('#view').onclick = e => { const b = e.target.closest('[data-say]'); if (b) say(b.dataset.say); };
    $('#tkVoice').onclick = () => { const c = voiceCfg(); c.on = !c.on; store.set('pb.voice', c); $('#tkVoice').textContent = c.on ? '🔊 Voice on' : '🔇 Voice off'; };
    $('#tkTest').onclick = () => say(42);
    $('#tkFull').onclick = start;
    $('#tkExit').onclick = () => { document.body.classList.remove('kiosk', 'kiosk-on'); document.fullscreenElement && document.exitFullscreen().catch(() => {}); };
    draw(); every(draw, 4000);
  }

  // =========================================================== CUSTOMER DISPLAY (second screen facing the customer)
  function cdisplay() {
    document.body.classList.add('kiosk'); cleanup.push(() => document.body.classList.remove('kiosk'));
    const logo = ME.bill?.logo ? `<img src="${esc(ME.bill.logo)}" alt="">` : '';
    const show = msg => {
      const el = $('#cdv'); if (!el) return;
      if (!msg || msg.t === 'idle') { el.innerHTML = `<div class="cd-idle">${logo}<h1>${esc(ME.cafe)}</h1><p>Welcome!</p></div>`; return; }
      if (msg.t === 'thanks') { el.innerHTML = `<div class="cd-idle">${logo}<h1>Thank you!</h1><p>Paid ${money2(msg.total)}${msg.change ? ` · your change ${money2(msg.change)}` : ''}</p></div>`; setTimeout(() => show({ t: 'idle' }), 8000); return; }
      if (msg.t === 'pay') { el.innerHTML = `<div class="cd-pay"><div><div class="l">To pay</div><div class="big">${money2(msg.total)}</div>${msg.upi ? `<p>Scan with any UPI app</p>` : ''}</div>${msg.upi ? `<div class="qr">${qrSvg(msg.upi)}</div>` : ''}</div>`; return; }
      el.innerHTML = `<div class="cd-bill"><div class="cd-lines">${msg.lines.map(l => `<div class="row between"><span>${l.qty} × ${esc(l.name)}</span><span class="num">${money2(l.amt)}</span></div>`).join('')}</div>
        <div class="cd-tot">${msg.discount ? `<div class="row between"><span>Discount</span><span>−${money2(msg.discount)}</span></div>` : ''}${msg.tax ? `<div class="row between"><span>GST</span><span>${money2(msg.tax)}</span></div>` : ''}<div class="row between big"><span>Total</span><span>${money2(msg.total)}</span></div></div></div>`;
    };
    $('#view').innerHTML = `<div class="cdisp" id="cdv"></div>`;
    show(store.get('pb.cd', null));
    const on = e => show(e.data); cdChan && cdChan.addEventListener('message', on); cleanup.push(() => cdChan && cdChan.removeEventListener('message', on));
    const st = e => { if (e.key === 'pb.cd') try { show(JSON.parse(e.newValue)); } catch { /* ignore */ } }; addEventListener('storage', st); cleanup.push(() => removeEventListener('storage', st));
  }

  // =========================================================== TABLE ORDERS (guest QR orders waiting for a waiter)
  function tableorders() {
    $('#view').innerHTML = `<div class="grid"><p class="banner info">Guest QR orders wait here. Check them, then press <b>Confirm</b>: the order goes to the kitchen as a KOT and is added to that table's bill.</p>${soundBar('waiter')}
      <div class="qo-list" id="tqp"></div><div class="card"><h2>Handled today</h2><div class="tbl" id="tqd"></div></div></div>`;
    let rows = [];
    const card = q => `<div class="card qo"><div class="card-h"><div><span class="where">${q.kind === 'takeaway' ? 'Takeaway' : 'Table ' + esc(q.table)}</span> <span class="faint">QR order #${q.number} · ${ago(q.created_at)} min ago</span></div>${q.kind === 'takeaway' ? '<span class="chip ok">Paid online</span>' : ''}</div>
      <ul class="qo-items">${q.items.map(l => `<li><b>${l.qty}×</b> ${esc(l.name)}${l.note ? ` <span class="note">— ${esc(l.note)}</span>` : ''}<span class="num">${money(l.qty * l.price)}</span></li>`).join('')}</ul>
      ${q.note ? `<div class="note">“${esc(q.note)}”</div>` : ''}
      <div class="row between"><span class="muted">${esc([q.customer, q.phone, q.distance_m != null ? q.distance_m + ' m from café' : ''].filter(Boolean).join(' · '))}</span><b class="num" style="font-size:18px">${money2(q.total)}</b></div>
      ${q.kind === 'takeaway' ? `<p class="banner warn" style="margin:0">Before confirming, check that <b>${money2(q.total)}</b> arrived in your UPI / bank app with transaction ID <b>${esc(q.utr)}</b>.</p>` : ''}
      ${tableCtx(q)}
      ${(q.bills || []).length ? `<div class="row qo-acts">${q.bills.map(b => `<button class="btn lg grow ${q.suggest === b.id ? 'primary' : 'violet-o'}" data-acc="${q.id}" data-target="${b.id}">✓ Same guests: add to Bill #${b.number}${q.bills.length > 1 ? ' (Group ' + b.party + ')' : ''}</button>`).join('')}
          <button class="btn lg grow ${q.suggest === 'new' ? 'primary' : 'violet-o'}" data-acc="${q.id}" data-target="new">+ New guests: separate bill</button><button class="btn danger lg" data-rej="${q.id}">Reject</button></div>`
        : `<div class="row"><button class="btn primary lg grow" data-acc="${q.id}">✓ Confirm &amp; send to kitchen</button><button class="btn danger lg" data-rej="${q.id}">Reject</button></div>`}</div>`;
    const last4 = ph => ph ? '…' + String(ph).slice(-4) : '';
    // the waiter checks: is this order from the guests already at the table, or from new guests in the free seats?
    function tableCtx(q) {
      if (q.kind !== 'dine_in' || !(q.bills || []).length) return q.other_pending ? `<p class="banner warn" style="margin:0">Another phone also ordered for Table ${esc(q.table)} just now. Check whether it's the same group.</p>` : '';
      const same = q.bills.find(b => b.same_device || b.same_phone);
      return `<div class="qctx ${same ? 'same' : 'diff'}">
        <b>${same ? `✓ Same ${same.same_device ? 'phone' : 'phone number'} as the earlier order on Bill #${same.number}` : `⚠ Table ${esc(q.table)} already has a bill, and this order is from a different phone`}</b>
        <span>${same ? 'Most likely the same guests ordering more. Add it to their bill.' : 'Please check at the table: are these the guests already sitting there, or new guests in the free seats?'}</span>
        ${q.bills.map(b => `<div class="row between qb"><span>Bill #${b.number}${q.bills.length > 1 ? ' · Group ' + b.party : ''} · ${b.rounds} round${b.rounds > 1 ? 's' : ''} · started ${ago(b.created_at)} min ago${b.phones.length ? ' · 📱 ' + b.phones.map(last4).join(', ') : ''}${b.devices ? ` · ordered from ${b.devices} phone${b.devices > 1 ? 's' : ''}` : ''}</span><b class="num">${money(b.total)}</b></div>`).join('')}
        ${q.phone ? `<span class="hint">This order's phone number: ${last4(q.phone)}</span>` : ''}
        ${q.other_pending ? `<span class="hint">Another phone also ordered for this table just now.</span>` : ''}</div>`;
    }
    const draw = guard(async () => {
      const d = await api('qr_orders'); rows = d.pending;
      $('#tqp').innerHTML = d.pending.length ? d.pending.map(card).join('') : '<div class="card empty">No QR orders waiting. New ones appear here with a chime.</div>';
      $('#tqd').innerHTML = d.done.length ? `<table><tbody>${d.done.map(q => `<tr><td class="muted">${fmtTime(q.created_at)}</td><td><b>${q.kind === 'takeaway' ? 'Takeaway' : esc(q.table)}</b></td><td>${q.items.map(l => `${l.qty}× ${esc(l.name)}`).join(', ')}</td><td class="r num">${money(q.total)}</td>
        <td>${q.status === 'accepted' ? `<span class="chip ok">Confirmed${q.bill ? ' · Bill #' + q.bill : ''}</span>` : `<span class="chip alert">Rejected${q.reason ? ': ' + esc(q.reason) : ''}</span>`}</td></tr>`).join('')}</tbody></table>` : '<p class="faint">Nothing yet today.</p>';
      setB('tableorders', d.pending.length); lastQr = d.pending.length;
    });
    $('#tqp').onclick = guard(async e => {
      const a = e.target.closest('[data-acc]'), r = e.target.closest('[data-rej]');
      if (a) { a.disabled = true; try { const res = await api('qr_decide', { id: Number(a.dataset.acc), accept: true, target: a.dataset.target || null }); toast(`Sent to the kitchen · KOT ${res.kot} · Bill #${res.order.number}`, 'ok'); if (prn().auto.kot_confirm) printKot(res.order, res.kot, { auto: true }); refreshOrders().catch(() => {}); } finally { draw(); } }
      if (r) {
        const q = rows.find(x => x.id === Number(r.dataset.rej));
        const reasons = ['Item not available', 'Guest changed their mind', 'Duplicate order', 'Wrong table'].concat(q?.kind === 'takeaway' ? ['Payment not received'] : []);
        const m = modal(`<h2>Reject QR order #${q.number}?</h2>${q.kind === 'takeaway' ? '<p class="banner warn" style="margin:0">If the guest already paid, refund them from your UPI app.</p>' : ''}
          <div class="row">${reasons.map(x => `<button class="btn sm" data-r="${esc(x)}">${esc(x)}</button>`).join('')}</div><label>Reason shown to the guest<input id="rr" maxlength="120"></label>
          <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Back</button><button class="btn danger" id="rgo">Reject order</button></div>`);
        m.el.addEventListener('click', ev => { const b = ev.target.closest('[data-r]'); if (b) $('#rr', m.el).value = b.dataset.r; });
        $('#rgo', m.el).onclick = guard(async () => { await api('qr_decide', { id: q.id, accept: false, reason: $('#rr', m.el).value }); m.close(); toast('Order rejected'); draw(); });
      }
    });
    draw(); every(draw, 5000);
  }

  // =========================================================== BILLS
  function bills() {
    const today = ME.today;
    $('#view').innerHTML = `<div class="card"><div class="row"><a class="btn sm ghost" href="offline.html" title="Today's orders saved on this device, for when the server is down">${icon('bills')} Today's backup on this device</a></div><div class="row"><label class="check"><input type="checkbox" id="bopen" ${location.hash.includes('?open') ? 'checked' : ''}> Pending bills only (any day)</label><label>From<input type="date" id="bf" value="${today}" max="${today}"></label><label>To<input type="date" id="bt" value="${today}" max="${today}"></label><label class="grow">Search<input id="bq" placeholder="Bill no., phone, name or table"></label></div>
      <div class="seg bst" id="bst" role="group" aria-label="Show">${[['', 'All'], ['paid', 'Paid'], ['open', 'Open'], ['cancelled', 'Cancelled']].map(([k, l]) => `<button data-st="${k}" class="${k ? '' : 'on'}">${l}</button>`).join('')}</div>
      <div class="bsum" id="bsum"></div><div class="tbl" id="bl"></div></div>`;
    let rows = [], st = '';
    const stOf = o => o.status === 'cancelled' ? 'cancelled' : o.paid ? 'paid' : 'open';
    const stChip = o => ({ cancelled: '<span class="chip cancelled">Cancelled</span>', paid: '<span class="chip paid">✓ Paid</span>', open: '<span class="chip preparing">● Open</span>' })[stOf(o)];
    const paint = () => {
      const by = k => rows.filter(o => stOf(o) === k), sum = a => a.reduce((s, o) => s + Number(o.total), 0);
      const P = by('paid'), O = by('open'), C = by('cancelled');
      $('#bsum').innerHTML = `<div class="bs"><span>Bills</span><b>${rows.length}</b></div><div class="bs ok"><span>Paid · ${P.length}</span><b>${money(sum(P))}</b></div><div class="bs warn"><span>Open · ${O.length}</span><b>${money(sum(O))}</b></div><div class="bs bad"><span>Cancelled · ${C.length}</span><b>${money(sum(C))}</b></div>`;
      const list = st ? rows.filter(o => stOf(o) === st) : rows;
      $('#bl').innerHTML = list.length ? `<table class="btable"><thead><tr><th>Bill</th><th>When</th><th>Type</th><th>Customer</th><th>Status</th><th>Paid by</th><th class="r">Total</th></tr></thead><tbody>${list.map(o => `<tr class="click st-${stOf(o)}" data-o="${o.id}" tabindex="0">
        <td><b class="bno">#${o.number}</b>${o.inv_no ? `<div class="faint" style="font-size:11px">${esc(o.inv_no)}</div>` : ''}</td><td class="muted">${fmtDate(o.created_at)}</td><td>${esc(kindLabel(o.kind))}${o.kind === 'dine_in' ? ' · ' + esc(o.table) : ''} <span class="chip">${o.source === 'qr' ? 'QR' : 'POS'}</span></td>
        <td>${esc(o.customer || '')} <span class="faint">${esc(o.phone || '')}</span></td><td>${stChip(o)}</td>
        <td>${esc(o.method || '')}</td><td class="r num"><b>${money2(o.total)}</b> <span class="open-arr" aria-hidden="true">›</span></td></tr>`).join('')}</tbody></table>` : `<div class="empty">${$('#bopen').checked ? 'No pending bills. Everything is settled.' : st ? 'No bills like that in this range.' : 'No bills in this range.'}</div>`;
    };
    const draw = guard(async () => {
      rows = await api('bills', null, { query: `&from=${$('#bf').value}&to=${$('#bt').value}&q=${encodeURIComponent($('#bq').value.trim())}${$('#bopen').checked ? '&open=1' : ''}` });
      paint();
    });
    const open = r => { const o = rows.find(x => x.id === Number(r.dataset.o)); if (!o) return; billModal(o, draw, { list: st ? rows.filter(x => stOf(x) === st) : rows }); };
    $('#bl').onclick = e => { const r = e.target.closest('[data-o]'); if (r) open(r); };
    $('#bl').onkeydown = e => { const r = e.target.closest('[data-o]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(r); } };
    $('#bst').onclick = e => { const b = e.target.closest('[data-st]'); if (!b) return; st = b.dataset.st; $$('#bst button').forEach(x => x.classList.toggle('on', x === b)); paint(); };
    $('#bf').onchange = draw; $('#bt').onchange = draw; $('#bopen').onchange = draw;
    let t; $('#bq').oninput = () => { clearTimeout(t); t = setTimeout(draw, 300); };
    draw();
  }
  function billModal(o, after, { list } = {}) {
    const stv = o.status === 'cancelled' ? 'cancelled' : o.paid ? 'paid' : 'open';
    const stTxt = { cancelled: 'Cancelled', paid: 'Paid', open: 'Not paid yet' }[stv];
    const lines = billLines(o), pays = o.payments || [], paidSum = pays.reduce((s, p) => s + Number(p.amount), 0);
    const change = o.paid && paidSum > o.total + 0.009 ? paidSum - o.total : 0;
    const qtyN = (o.items || []).reduce((s, l) => s + Number(l.qty), 0);
    const where = o.kind === 'dine_in' ? `Table ${esc(o.table)}${o.party > 1 ? ' · group ' + o.party : ''}` : o.kind === 'online' ? esc(o.platform || o.table) + (o.ext_ref ? ' · #' + esc(o.ext_ref) : '') : esc(kindLabel(o.kind));
    const fact = (k, v) => v ? `<div class="bm-f"><span>${k}</span><b>${v}</b></div>` : '';
    const idx = list ? list.findIndex(x => x.id === o.id) : -1;
    const m = modal(`<div class="bm st-${stv}">
      <div class="bm-head">
        <div class="bm-id"><div class="bm-no">Bill <b>#${o.number}</b>${o.source === 'offline' ? ' <span class="chip new">Offline bill</span>' : ''}${o.edited_at ? ` <span class="chip preparing" title="Changed after payment on ${fmtDate(o.edited_at)}">✎ Edited</span>` : ''}</div>
          <div class="bm-meta">${fmtDate(o.created_at)} · ${where}</div>${o.inv_no ? `<div class="bm-inv">${esc(o.inv_no)}</div>` : ''}</div>
        <div class="bm-amt"><span class="bm-badge">${stv === 'paid' ? '✓ ' : stv === 'open' ? '● ' : '✕ '}${stTxt}${o.paid && o.method ? ' · ' + esc(o.method) : ''}</span><b class="num">${money2(o.total)}</b></div>
        <button class="bm-x" data-close aria-label="Close">✕</button>
      </div>
      <div class="bm-facts">${fact('Order type', esc(kindLabel(o.kind)))}${fact('Customer', esc(o.customer || ''))}${fact('Phone', esc(o.phone || ''))}${fact('Taken by', o.source === 'qr' ? 'Guest QR order' : o.source === 'offline' ? 'POS (offline)' : 'Staff POS')}${fact('Paid at', o.paid_at ? fmtDate(o.paid_at) : '')}${fact('Ordered from', o.distance_m != null ? o.distance_m + ' m away' : '')}${o.gst_rate != null ? fact('GST on this bill', o.gst_rate + '%') : ''}</div>
      ${o.note ? `<div class="banner info">📝 ${esc(o.note)}</div>` : ''}
      <div class="bm-items"><div class="bm-ih"><span>Item</span><span class="r">Qty</span><span class="r">Rate</span><span class="r">Amount</span></div>
        ${lines.map(l => `<div class="bm-i${l.charge ? ' chg' : ''}"><span>${l.charge ? '📦 ' : ''}${esc(l.name)}${l.note ? ` <span class="note">${esc(l.note)}</span>` : ''}</span><span class="r num">${l.qty}</span><span class="r num faint">${money2(l.price)}</span><b class="r num">${money2(l.qty * l.price)}</b></div>`).join('')}
        <div class="bm-cnt faint">${(o.items || []).length} dish${(o.items || []).length === 1 ? '' : 'es'} · ${qtyN} item${qtyN === 1 ? '' : 's'}</div></div>
      ${(o.voids || []).length ? `<details class="bm-void"><summary>${o.voids.length} item(s) removed from this bill</summary>${o.voids.map(v => `<div><s>${v.qty} × ${esc(v.name)}</s> <span class="faint">· ${esc(v.by || '')}${v.at ? ' · ' + fmtDate(new Date(v.at * 1000).toISOString()) : ''}</span></div>`).join('')}</details>` : ''}
      <div class="bm-tot">
        <div><span>Subtotal</span><span class="num">${money2(o.sub)}</span></div>
        ${o.discount ? `<div class="disc"><span>Discount</span><span class="num">−${money2(o.discount)}</span></div>` : ''}
        ${o.tax ? `<div class="muted"><span>${gstLabel(o.gst_info)}${ME.gst.mode === 'inclusive' ? ' (included)' : ''}</span><span class="num">${money2(o.tax)}</span></div>` : ''}
        <div class="grand"><span>Total</span><span class="num">${money2(o.total)}</span></div>
        ${pays.length ? `<div class="bm-pays">${pays.map(p => `<span class="bm-pay"><i>${esc(p.method)}</i>${p.person ? esc(p.person) + ' · ' : ''}<b class="num">${money2(p.amount)}</b></span>`).join('')}${change ? `<span class="bm-pay chg"><i>Change</i><b class="num">${money2(change)}</b></span>` : ''}</div>` : stv === 'open' ? '<div class="bm-due"><span>To collect</span><b class="num">' + money2(o.total) + '</b></div>' : ''}
      </div>
      <div class="bm-act">
        <div class="row" style="gap:8px"><button class="btn" id="mPrint">${icon('print')} Print bill</button>${o.kind === 'quick' ? '' : `<button class="btn" id="mKot">${icon('print')} KOT</button>`}<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(o))}">${icon('wa')} WhatsApp</a></div>
        ${stv === 'paid' && ME.areas.includes('setup') ? `<button class="btn violet" id="mFix">✎ Edit bill</button>` : ''}
        ${stv === 'open' ? `<div class="row" style="gap:8px"><button class="btn danger" id="mCancel">Cancel bill</button><button class="btn violet" id="mEdit">✎ Edit in POS</button><button class="btn primary lg" id="mPay">Settle ${money(o.total)}</button></div>` : ''}
      </div>
      ${list && list.length > 1 ? `<div class="bm-nav"><button class="btn sm ghost" id="mPrev" ${idx <= 0 ? 'disabled' : ''}>‹ Newer</button><span class="faint">${idx + 1} of ${list.length}</span><button class="btn sm ghost" id="mNext" ${idx < 0 || idx >= list.length - 1 ? 'disabled' : ''}>Older ›</button></div>` : ''}
    </div>`, { wide: true });
    m.el.classList.add('bmodal');
    const go = d => { const n = list && list[idx + d]; if (n) { m.close(); billModal(n, after, { list }); } };
    if ($('#mPrev', m.el)) { $('#mPrev', m.el).onclick = () => go(-1); $('#mNext', m.el).onclick = () => go(1); }
    const keys = e => { if (!m.el.isConnected) return document.removeEventListener('keydown', keys); if (e.target.closest('input, textarea, select')) return; if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    document.addEventListener('keydown', keys);
    $('#mPrint', m.el).onclick = () => printBill(o);
    if ($('#mKot', m.el)) $('#mKot', m.el).onclick = () => printKot(o, null);
    if ($('#mEdit', m.el)) $('#mEdit', m.el).onclick = () => { m.close(); openPos({ order_id: o.id }); };
    if ($('#mFix', m.el)) $('#mFix', m.el).onclick = () => { m.close(); editBill(o, after, list); };
    if ($('#mPay', m.el)) $('#mPay', m.el).onclick = () => { m.close(); settle(o, o.discount, after); };
    let arm = false;
    if ($('#mCancel', m.el)) $('#mCancel', m.el).onclick = guard(async e => { if (!arm) { arm = true; e.target.textContent = 'Tap again to cancel'; return; } const r = await api('cancel', { id: o.id }); printVoid(r.order || o, r.voided, true); m.close(); toast('Bill cancelled. Stock was put back.'); after && after(); });
  }

  // ---- change a paid bill: items, discount, parcel, customer, payment (always logged for the owner)
  async function editBill(o, after, list) {
    const menuItems = await api('items').catch(() => []);
    const E = { lines: o.items.map((l, i) => ({ i, name: l.name, price: l.price, qty: l.qty, w: !!l.w, gst: l.gst ?? null })), add: [], disc: o.discount || 0,
      pOn: (o.parcel || 0) > 0, pAmt: o.parcel || ME.parcel?.amount || 0, pLbl: o.parcel_label || '', cust: o.customer || '', phone: o.phone || '',
      pays: (o.payments || []).map(p => ({ method: p.method, amount: p.amount })), reason: '' };
    if (!E.pays.length) E.pays = [{ method: o.method || 'Cash', amount: o.total }];
    const PM = [...new Set([...(o.kind === 'online' && o.platform ? [o.platform] : []), ...(UI().pay_methods || ['Cash', 'UPI', 'Card']), ...(UI().features?.khata !== false ? ['Credit'] : []), ...E.pays.map(p => p.method)])];
    const m = modal(`<div class="card-h"><h2>✎ Edit bill #${o.number}${o.inv_no ? ` <span class="chip">${esc(o.inv_no)}</span>` : ''}</h2><button class="btn sm ghost" data-close>Close</button></div><div id="ebBody" class="eb"></div>`, { wide: true });
    const lines = () => [...E.lines.filter(l => l.qty > 0), ...E.add.map(a => ({ ...a }))];
    const totals = () => calcLines([...lines(), ...pLine(E.pOn ? Number(E.pAmt) || 0 : 0, E.pLbl)], Number(E.disc) || 0, o.gst_rate);
    const draw = () => {
      const c = totals(), paid = E.pays.reduce((s, p) => s + (Number(p.amount) || 0), 0), diff = Math.round((c.total - o.total) * 100) / 100;
      const short = Math.round((c.total - paid) * 100) / 100;
      $('#ebBody', m.el).innerHTML = `
        <div class="eb-sec"><h3>Items</h3>
          ${E.lines.map((l, k) => `<div class="eb-l ${l.qty ? '' : 'gone'}"><div><b>${esc(l.name)}</b><div class="faint">${money2(l.price)} each</div></div>
            ${l.w ? `<span></span>` : `<span class="step"><button data-lq="${k}" data-d="-1" aria-label="Less">−</button><span>${l.qty}</span><button data-lq="${k}" data-d="1" aria-label="More">+</button></span>`}
            <b class="num">${money2(l.price * l.qty)}</b><button class="btn sm ${l.qty ? 'danger' : ''}" data-lx="${k}">${l.qty ? 'Remove' : 'Undo'}</button></div>`).join('')}
          ${E.add.map((l, k) => `<div class="eb-l new"><div><b>${esc(l.name)}</b> <span class="chip new">added</span><div class="faint">${money2(l.price)} each</div></div>
            <span class="step"><button data-aq="${k}" data-d="-1" aria-label="Less">−</button><span>${l.qty}</span><button data-aq="${k}" data-d="1" aria-label="More">+</button></span><b class="num">${money2(l.price * l.qty)}</b><button class="btn sm danger" data-ax="${k}">Remove</button></div>`).join('')}
          <div class="eb-add"><input id="ebq" placeholder="+ Add a dish: type its name" autocomplete="off"><div id="ebr" class="eb-res"></div></div></div>
        <div class="eb-sec g2"><label>Discount (${esc(cur)})<input id="ebd" type="number" min="0" step="any" value="${E.disc || ''}" placeholder="0"></label>
          <div><label class="pchk" style="margin-top:22px"><input type="checkbox" id="ebpOn" ${E.pOn ? 'checked' : ''}> <b>📦 Parcel charge</b></label>
          ${E.pOn ? `<div class="pbox-r" style="margin-top:6px"><input id="ebpL" maxlength="30" value="${esc(E.pLbl)}" placeholder="${esc(ME.parcel?.label || 'Parcel charge')}"><label class="pamt"><span>${esc(cur)}</span><input id="ebpA" type="number" min="0" max="1000" step="any" value="${E.pAmt}"></label></div>` : ''}</div></div>
        <div class="eb-sec g2"><label>Customer name<input id="ebn" maxlength="80" value="${esc(E.cust)}"></label><label>Phone<input id="ebp" inputmode="tel" maxlength="14" value="${esc(E.phone)}"></label></div>
        <div class="eb-sec"><h3>Payment</h3>
          ${E.pays.map((p, k) => `<div class="eb-pay"><select data-pm="${k}">${PM.map(x => `<option ${x === p.method ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><label class="pamt"><span>${esc(cur)}</span><input data-pa="${k}" type="number" min="0" step="any" value="${p.amount}"></label>${E.pays.length > 1 ? `<button class="btn sm ghost" data-px="${k}" aria-label="Remove payment">✕</button>` : ''}</div>`).join('')}
          <div class="row" style="gap:8px"><button class="btn sm" id="ebAddPay">+ Split payment</button>${Math.abs(short) > 0.009 ? `<button class="btn sm violet" id="ebFill">Make payments = ${money2(c.total)}</button>` : ''}</div>
          ${short > 0.009 ? `<div class="banner bad">Payments are ${money2(short)} short of the new total.</div>` : short < -0.009 ? `<div class="banner info">${money2(-short)} more than the total: it is recorded as change given back${E.pays.some(p => p.method === 'Cash') ? ' (from cash)' : ''}.</div>` : ''}</div>
        <div class="eb-tot"><div><span>Old total</span><span class="num">${money2(o.total)}</span></div><div><span>Subtotal</span><span class="num">${money2(c.sub)}</span></div>${c.discount ? `<div><span>Discount</span><span class="num">−${money2(c.discount)}</span></div>` : ''}${c.tax ? `<div class="muted"><span>${gstLabel(c.by)}</span><span class="num">${money2(c.tax)}</span></div>` : ''}
          <div class="grand"><span>New total</span><span class="num">${money2(c.total)}</span></div>${Math.abs(diff) > 0.009 ? `<div class="eb-diff ${diff > 0 ? 'up' : 'down'}"><span>${diff > 0 ? 'Collect more from the customer' : 'Give back to the customer'}</span><b class="num">${money2(Math.abs(diff))}</b></div>` : ''}</div>
        <label>Why is this bill being changed? <span class="faint">(required, saved in the Audit log)</span><input id="ebw" maxlength="120" value="${esc(E.reason)}" placeholder="e.g. wrong item billed, customer paid by UPI not cash"></label>
        <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary lg" id="ebSave" ${short > 0.009 ? 'disabled' : ''}>Save changes</button></div>`;
    };
    const keepFocus = fn => { const a = document.activeElement, id = a?.id, ds = a && Object.entries(a.dataset || {})[0], pos = a?.selectionStart; fn(); const el = id ? $('#' + id, m.el) : ds ? $(`[data-${ds[0]}="${ds[1]}"]`, m.el) : null; if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch { /* number inputs */ } } };
    const autoPay = () => { if (E.pays.length === 1) E.pays[0].amount = totals().total; };
    const redraw = (fix = true) => { if (fix) autoPay(); keepFocus(draw); };
    const showRes = () => { const q = ($('#ebq', m.el)?.value || '').trim().toLowerCase(), r = $('#ebr', m.el); if (!r) return;
      const hits = q ? menuItems.filter(i => i.name.toLowerCase().includes(q) && i.sold_by !== 'weight').slice(0, 8) : [];
      r.innerHTML = hits.map(i => `<button data-add="${i.id}"><span>${diet(i.diet)} ${esc(i.name)}</span><b>${money(i.price)}</b></button>`).join('') || (q ? '<div class="faint" style="padding:8px">No dish found</div>' : ''); };
    draw();
    m.el.addEventListener('click', guard(async e => {
      const t = e.target;
      const lq = t.closest('[data-lq]'); if (lq) { const l = E.lines[+lq.dataset.lq]; l.qty = Math.max(0, Math.min(50, l.qty + +lq.dataset.d)); return redraw(); }
      const lx = t.closest('[data-lx]'); if (lx) { const l = E.lines[+lx.dataset.lx]; l.qty = l.qty ? 0 : o.items[l.i].qty; return redraw(); }
      const aq = t.closest('[data-aq]'); if (aq) { const l = E.add[+aq.dataset.aq]; l.qty = Math.max(1, Math.min(50, l.qty + +aq.dataset.d)); return redraw(); }
      const ax = t.closest('[data-ax]'); if (ax) { E.add.splice(+ax.dataset.ax, 1); return redraw(); }
      const ad = t.closest('[data-add]'); if (ad) { const it = menuItems.find(i => i.id === +ad.dataset.add); const ex = E.add.find(a => a.id === it.id);
        if (ex) ex.qty++; else E.add.push({ id: it.id, name: it.name, price: it.price, qty: 1, gst: it.gst ?? null }); redraw(); $('#ebq', m.el).value = ''; $('#ebq', m.el).focus(); return; }
      const px = t.closest('[data-px]'); if (px) { E.pays.splice(+px.dataset.px, 1); return redraw(); }
      if (t.id === 'ebAddPay') { const c = totals().total, p0 = E.pays.reduce((s, p) => s + (Number(p.amount) || 0), 0); E.pays.push({ method: PM.find(x => !E.pays.some(p => p.method === x)) || PM[0], amount: Math.max(0, Math.round((c - p0) * 100) / 100) }); return redraw(false); }
      if (t.id === 'ebFill') { const c = totals().total, rest = E.pays.slice(0, -1).reduce((s, p) => s + (Number(p.amount) || 0), 0); E.pays[E.pays.length - 1].amount = Math.max(0, Math.round((c - rest) * 100) / 100); return redraw(false); }
      if (t.id === 'ebSave') {
        if (!E.reason.trim()) { toast('Write why the bill is being changed', 'bad'); $('#ebw', m.el).focus(); return; }
        if (!lines().length) return toast('A bill needs at least one item', 'bad');
        t.disabled = true;
        try {
          const r = await withApproval(ap => api('bill_edit', { id: o.id, items: E.lines.map(l => ({ i: l.i, qty: l.qty })), add: E.add.map(a => ({ id: a.id, qty: a.qty })), discount: Number(E.disc) || 0,
            parcel_amt: E.pOn ? Number(E.pAmt) || 0 : 0, parcel_label: E.pLbl, customer: E.cust, phone: E.phone, payments: E.pays.map(p => ({ method: p.method, amount: Number(p.amount) || 0 })), reason: E.reason, approver: ap || undefined }));
          m.close(); const d = Math.round((r.order.total - r.old_total) * 100) / 100;
          toast(`Bill #${o.number} updated · ${money2(r.order.total)}${Math.abs(d) > 0.009 ? ` (${d > 0 ? 'collect' : 'give back'} ${money2(Math.abs(d))})` : ''}`, 'ok');
          after && after(); billModal(r.order, after, { list: list ? list.map(x => x.id === r.order.id ? r.order : x) : undefined });
        } finally { t.disabled = false; }
      }
    }));
    m.el.addEventListener('input', e => { const t = e.target;
      if (t.id === 'ebq') return showRes();
      if (t.id === 'ebw') { E.reason = t.value; return; }
      if (t.id === 'ebn') { E.cust = t.value; return; }
      if (t.id === 'ebp') { E.phone = t.value; return; }
      if (t.id === 'ebpL') { E.pLbl = t.value; return redraw(); }
      if (t.id === 'ebd') { E.disc = t.value; return redraw(); }
      if (t.id === 'ebpA') { E.pAmt = t.value; return redraw(); }
      if (t.dataset.pa != null) { E.pays[+t.dataset.pa].amount = t.value; return redraw(false); }
    });
    m.el.addEventListener('change', e => { const t = e.target;
      if (t.id === 'ebpOn') { E.pOn = t.checked; if (E.pOn && !(Number(E.pAmt) > 0)) E.pAmt = ME.parcel?.amount || 0; return redraw(); }
      if (t.dataset.pm != null) { E.pays[+t.dataset.pm].method = t.value; return redraw(false); }
    });
  }

  // =========================================================== MENU
  function menu() {
    const mtab = new URLSearchParams(location.hash.split('?')[1] || '').get('t') || 'bill';
    const tabs = `<div class="card"><div class="seg" id="mTab"><button data-t="bill" class="${mtab === 'bill' ? 'on' : ''}">Billing menu</button><button data-t="qr" class="${mtab === 'qr' ? 'on' : ''}">QR menu (guests)</button><button data-t="times" class="${mtab === 'times' ? 'on' : ''}">Menu timings</button></div></div>`;
    if (mtab === 'qr') return qrMenu(tabs);
    if (mtab === 'times') return menuTimes(tabs);
    $('#view').innerHTML = tabs + `<div class="split"><div class="card"><div class="card-h"><h2>Dishes</h2><div class="row mfind" style="gap:8px;flex-wrap:nowrap"><select id="mcf" aria-label="Category" style="max-width:200px"><option value="">All categories</option></select><input id="mq" placeholder="Search…" style="max-width:200px"></div></div><div class="cats mcats" id="mchips"></div><div class="tbl" id="ml"></div></div>
      <div class="grid"><form class="card" id="mf"><h2 id="mt">Add a dish</h2><input type="hidden" id="mid">
        <label>Name<input id="mname" required maxlength="80"></label><label>Description<input id="mdesc" maxlength="200" placeholder="Shown on the guest menu"></label>
        <div class="g2"><label>Price (${esc(cur)})<input id="mprice" type="number" min="0" step="0.01" required></label><label>Category<select id="mcatSel"><option value="__new">+ New category…</option></select><input id="mcat" maxlength="40" placeholder="New category name, e.g. Coffee" hidden style="margin-top:6px"></label></div>
        <div class="g2"><label>Type<select id="mdiet"><option value="veg">Veg</option><option value="egg">Contains egg</option><option value="nonveg">Non-veg</option></select></label>${ME.stock_track ? '<label>Stock count<input id="mstock" type="number" min="0" placeholder="Leave empty: not tracked"></label>' : '<input type="hidden" id="mstock">'}</div>
        <div class="g2"><label>Barcode<input id="mbar" maxlength="40" placeholder="Scan or type (optional)" autocomplete="off"></label><label>Sold<select id="msold"><option value="unit">by piece / plate</option><option value="weight">by weight (price is per kg)</option></select></label></div>
        ${gstOn() ? `<label>GST for this dish<select id="mgst"><option value="">Normal rate (${ME.gst.rate}%)</option>${[0, 5, 12, 18, 28].map(r => `<option value="${r}">${r === 0 ? 'No GST (exempt)' : r + '%'}</option>`).join('')}</select></label>` : ''}
        <div class="row" id="photoRow" hidden><span class="pic lg" id="mpic"></span><div class="grid" style="gap:6px"><label>Photo (JPG, PNG or WebP)<input type="file" id="mphoto" accept="image/jpeg,image/png,image/webp"></label><button class="btn sm" type="button" id="mphotoDel">Remove photo</button></div></div>
        <p class="hint" id="photoHint">Save the dish, then you can add its photo.</p>
        <div class="row"><button class="btn primary" id="msave">Add dish</button><button class="btn" type="button" id="mcancel" hidden>Cancel</button></div></form>
        <div class="card"><h2>Import many dishes at once</h2><p class="hint">Paste from Excel or Google Sheets: one dish per line as <b>name, price, category, veg/egg/nonveg, description</b>. Existing dishes with the same name and category are updated.</p>
          <textarea id="imp" placeholder="Cappuccino, 160, Coffee, veg, Double shot&#10;Chicken sandwich, 220, Food, nonveg"></textarea><button class="btn violet" id="impBtn">Import</button></div></div></div>`;
    $$('#mTab button').forEach(b => b.onclick = () => { location.hash = 'menu?t=' + b.dataset.t; });
    let items = [], q = '', fc = store.get('pb.menuCat', '');
    const draw = guard(async () => {
      items = await api('items');
      if (!$('#mcatSel')) return;
      const cats = [...new Set(items.map(i => i.cat))], cnt = c => items.filter(i => i.cat === c).length;
      if (fc && !cats.includes(fc)) fc = '';
      const keep = $('#mcat').value;
      $('#mcatSel').innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') + '<option value="__new">+ New category…</option>';
      setCat(keep || fc || cats[0] || '');
      $('#mcf').innerHTML = `<option value="">All categories (${items.length})</option>` + cats.map(c => `<option value="${esc(c)}" ${c === fc ? 'selected' : ''}>${esc(c)} (${cnt(c)})</option>`).join('');
      $('#mchips').innerHTML = cats.length > 1 ? `<button data-fc="" class="${fc ? '' : 'on'}">All <span class="n">${items.length}</span></button>` + cats.map(c => `<button data-fc="${esc(c)}" class="${c === fc ? 'on' : ''}" style="--cc:${catColor(c)}"><i></i>${esc(c)} <span class="n">${cnt(c)}</span></button>`).join('') : '';
      const list = items.filter(i => (!fc || i.cat === fc) && (!q || (i.name + ' ' + i.cat).toLowerCase().includes(q)));
      $('#ml').innerHTML = list.length ? `<table><thead><tr><th>Dish</th><th>Category</th><th class="r">Price</th><th></th></tr></thead><tbody>${list.map(i => `<tr>
        <td><div class="row" style="flex-wrap:nowrap"><span class="pic">${pic(i)}</span><span>${diet(i.diet)} <b>${esc(i.name)}</b>${gstOn() && i.gst != null ? ` <span class="chip">GST ${Number(i.gst)}%</span>` : ''}${i.sold_out ? ' <span class="chip alert">Sold out</span>' : ''}${i.stock !== null ? ` <span class="chip">${i.stock} in stock</span>` : ''}</span></div></td>
        <td><a href="#" class="catlink" data-fc="${esc(i.cat)}" style="--cc:${catColor(i.cat)}" title="Show only ${esc(i.cat)}">${esc(i.cat)}</a></td><td class="r num">${money(i.price)}</td>
        <td><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-edit="${i.id}">Edit</button><button class="btn sm danger" data-del="${i.id}" aria-label="Delete">✕</button></div></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${items.length ? 'No dishes match.' : 'No dishes yet. Add one, or paste your whole menu into Import.'}</div>`;
      const on = $('#mchips .on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    const pickCat = c => { fc = c; store.set('pb.menuCat', fc); draw(); };
    $('#mcf').onchange = e => pickCat(e.target.value);
    $('#mchips').onclick = e => { const b = e.target.closest('[data-fc]'); if (b) pickCat(b.dataset.fc); };
    slideBar($('#mchips'));
    // category: pick one from the list, or "+ New category…" to type a new name
    const setCat = c => { const sel = $('#mcatSel'), has = [...sel.options].some(o => o.value === c && c !== '__new');
      sel.value = has ? c : '__new'; $('#mcat').value = has ? c : c; $('#mcat').hidden = has; };
    $('#mcatSel').onchange = e => { const v = e.target.value; if (v === '__new') { $('#mcat').value = ''; $('#mcat').hidden = false; $('#mcat').focus(); } else { $('#mcat').value = v; $('#mcat').hidden = true; } };
    const reset = () => { $('#mf').reset(); { const o0 = $('#mcatSel').options[0]; setCat(fc || (o0 && o0.value !== '__new' ? o0.value : '')); } $('#mid').value = ''; $('#mt').textContent = 'Add a dish'; $('#msave').textContent = 'Add dish'; $('#mcancel').hidden = true; $('#photoRow').hidden = true; $('#photoHint').hidden = false; };
    const edit = i => { $('#mid').value = i.id; $('#mname').value = i.name; $('#mdesc').value = i.desc; $('#mprice').value = i.price; setCat(i.cat); $('#mdiet').value = i.diet; $('#mstock').value = i.stock ?? ''; if ($('#mgst')) $('#mgst').value = i.gst == null ? '' : String(Number(i.gst));
      $('#mbar').value = i.barcode || ''; $('#msold').value = i.sold_by || 'unit';
      $('#mt').textContent = 'Edit dish'; $('#msave').textContent = 'Save changes'; $('#mcancel').hidden = false; $('#photoRow').hidden = false; $('#photoHint').hidden = true; $('#mpic').innerHTML = pic(i); $('#mphotoDel').hidden = !i.photo; $('#mname').focus(); };
    let arm = null;
    $('#mq').oninput = e => { q = e.target.value.trim().toLowerCase(); if (q && fc) { fc = ''; store.set('pb.menuCat', fc); } draw(); };   // searching looks through all categories
    $('#ml').onclick = guard(async e => {
      const fcl = e.target.closest('[data-fc]'); if (fcl) { e.preventDefault(); pickCat(fcl.dataset.fc); $('#mcf').focus(); return; }
      const s = e.target.closest('[data-sold]'), ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]');
      if (s) { const i = items.find(x => x.id === Number(s.dataset.sold)); await api('item_soldout', { id: i.id, sold_out: !i.sold_out }); draw(); }
      if (ed) edit(items.find(x => x.id === Number(ed.dataset.edit)));
      if (dl) { if (arm !== dl.dataset.del) { arm = dl.dataset.del; dl.textContent = 'Sure?'; return; } arm = null; await api('item_delete', { id: Number(dl.dataset.del) }); toast('Dish deleted'); reset(); draw(); }
    });
    $('#mcancel').onclick = reset;
    $('#mbar').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
    $('#mf').onsubmit = guard(async e => {
      e.preventDefault();
      const prev = items.find(i => i.id === Number($('#mid').value));
      const r = await api('item_save', { barcode: $('#mbar').value.trim(), sold_by: $('#msold').value, id: prev?.id || null, name: $('#mname').value, desc: $('#mdesc').value, price: Number($('#mprice').value), cat: $('#mcat').value, diet: $('#mdiet').value, stock: ME.stock_track ? $('#mstock').value : (prev ? prev.stock ?? '' : ''), gst: $('#mgst') ? $('#mgst').value : (prev?.gst ?? ''), low_stock: prev?.low_stock ?? 5, sold_out: prev?.sold_out || false });
      toast(prev ? 'Dish saved' : 'Dish added. You can add a photo now.', 'ok'); await draw(); edit(r);
    });
    $('#mphoto').onchange = guard(async () => {
      const f = $('#mphoto').files[0]; if (!f) return;
      const fd = new FormData(); fd.append('id', $('#mid').value); fd.append('photo', f);
      $('#mpic').innerHTML = '<span class="faint" style="font-size:12px;padding:8px;display:block">Uploading…</span>';
      await api('item_photo', null, { form: fd }); $('#mphoto').value = ''; await draw(); edit(items.find(i => i.id === Number($('#mid').value))); toast('Photo saved', 'ok');
    });
    $('#mphotoDel').onclick = guard(async () => { const fd = new FormData(); fd.append('id', $('#mid').value); fd.append('remove', '1'); await api('item_photo', null, { form: fd }); await draw(); edit(items.find(i => i.id === Number($('#mid').value))); });
    $('#impBtn').onclick = guard(async () => { const r = await api('items_import', { csv: $('#imp').value }); toast(`Imported: ${r.added} new, ${r.updated} updated`, 'ok'); if (r.errors.length) toast(r.errors.join(' · '), 'bad'); if (r.added || r.updated) $('#imp').value = ''; draw(); });
    draw();
  }

  // Menu timings: breakfast 7–11, snacks 4–7 … the POS and the QR menu switch by themselves
  function menuTimes(tabs) {
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const PRESETS = [['Breakfast', '07:00', '11:00'], ['Lunch', '12:00', '15:30'], ['Snacks', '16:00', '19:00'], ['Dinner', '19:00', '23:00']];
    let L = JSON.parse(JSON.stringify(ME.menu_times || [])), CATS = [], dirty = false;
    const draw = () => {
      const off = catsOff();
      $('#view').innerHTML = tabs + `<div class="grid"><div class="card"><div class="card-h"><div><h2>Menu timings</h2><p class="hint" style="margin:0">Serve some categories only at certain times, e.g. <b>Breakfast 7–11 am</b> or <b>Snacks 4–7 pm</b>. Outside those times the QR menu hides them and the POS leaves them out of <b>All</b> (staff can still tap the category to bill them). Categories not in any timed menu are always served.</p></div>
          <span class="row" style="gap:6px">${PRESETS.map(([n]) => `<button class="btn sm" data-mtadd="${n}">${icon('plus')} ${n}</button>`).join('')}<button class="btn sm" data-mtadd="">${icon('plus')} Other</button></span></div></div>
        ${L.map((M, i) => `<div class="card" data-mi="${i}"><div class="card-h"><h2>${esc(M.name || 'New menu')}</h2><span class="row" style="gap:6px">${M.from && M.to && M.cats?.length ? (menuOn(M) ? '<span class="chip ok">On now</span>' : '<span class="chip">Off now</span>') : ''}<button class="btn sm danger" data-mtdel="1">Remove</button></span></div>
          <div class="g2"><label>Menu name<input data-mf="name" maxlength="30" value="${esc(M.name)}" placeholder="e.g. Breakfast"></label>
            <div class="g2"><label>From<input type="time" data-mf="from" value="${esc(M.from)}"></label><label>Till<input type="time" data-mf="to" value="${esc(M.to)}"></label></div></div>
          <div><div class="hint" style="margin-bottom:6px">Days (none ticked = every day)</div><div class="row" style="gap:6px">${DAYS.map((d, k) => `<label class="chipck mt-day"><input type="checkbox" data-md="${k}" ${(M.days || []).includes(k) ? 'checked' : ''}> ${d}</label>`).join('')}</div></div>
          <div><div class="hint" style="margin-bottom:6px">Categories in this menu</div><div class="row" style="gap:6px">${CATS.map(c => `<label class="chipck"><input type="checkbox" data-mc="${esc(c)}" ${(M.cats || []).includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('') || '<span class="faint">Add dishes with categories first.</span>'}</div></div></div>`).join('')}
        ${L.length ? '' : '<p class="empty">No timed menus yet: every dish is served all day. Add Breakfast, Lunch, Snacks or Dinner above.</p>'}
        <div class="row"><button class="btn violet" id="mtSave" ${dirty ? '' : 'disabled'}>Save menu timings</button>${Object.keys(off).length ? `<span class="hint">Not served now: ${Object.keys(off).map(esc).join(', ')}</span>` : ''}</div></div>`;
    };
    api('items').then(r => { CATS = [...new Set(r.map(i => i.cat))]; draw(); }).catch(() => draw());
    draw();
    const at = e => L[Number(e.target.closest('[data-mi]')?.dataset.mi)];
    cleanup.push(() => { $('#view').onclick = null; $('#view').onchange = null; $('#view').oninput = null; });
    $('#view').oninput = e => { const M = at(e), f = e.target.dataset.mf; if (!M || !f) return; M[f] = e.target.value; dirty = true; $('#mtSave').disabled = false; };
    $('#view').onchange = e => { const M = at(e); if (!M) return; const t = e.target;
      if (t.dataset.md !== undefined) { const k = Number(t.dataset.md); M.days = t.checked ? [...new Set([...(M.days || []), k])].sort() : (M.days || []).filter(x => x !== k); }
      else if (t.dataset.mc !== undefined) { const c = t.dataset.mc; M.cats = t.checked ? [...new Set([...(M.cats || []), c])] : (M.cats || []).filter(x => x !== c); }
      else if (t.dataset.mf) M[t.dataset.mf] = t.value;
      dirty = true; draw(); };
    $('#view').onclick = guard(async e => {
      const t = e.target.closest('[data-t]'); if (t && t.closest('#mTab')) { if (dirty && !confirm('Leave without saving the menu timings?')) return; location.hash = 'menu?t=' + t.dataset.t; return; }
      const a = e.target.closest('[data-mtadd]'); if (a) { const p = PRESETS.find(x => x[0] === a.dataset.mtadd) || ['', '', '']; L.push({ name: p[0], from: p[1], to: p[2], days: [], cats: CATS.filter(c => p[0] && c.toLowerCase().includes(p[0].toLowerCase())) }); dirty = true; draw(); return; }
      if (e.target.closest('[data-mtdel]')) { const M = at(e); if (!confirm(`Remove the ${M.name || 'new'} menu? Its dishes will be served all day.`)) return; L.splice(L.indexOf(M), 1); dirty = true; draw(); return; }
      if (e.target.closest('#mtSave')) { const r = await api('menu_times_save', { menus: L }); ME.menu_times = L = r.menu_times; dirty = false; toast('Menu timings saved. The POS and QR menu switch by themselves.', 'ok'); draw(); }
    });
  }

  // QR menu: what guests see. Billing is not affected: a dish can be off the QR menu but still billed at the counter.
  function qrMenu(tabs) {
    $('#view').innerHTML = tabs + `<div class="card"><div class="card-h"><div><h2>QR menu</h2><p class="hint" style="margin:0">Guests see only <b>In stock</b> or <b>Out of stock</b> (never counts). Hidden dishes don't appear on the QR menu at all.</p></div>
      <input id="qq" placeholder="Search…" style="max-width:220px"></div><div class="row" style="gap:6px"><button class="btn sm" data-qall="on">All in stock</button><button class="btn sm" data-qall="out">All out of stock</button></div><div class="tbl" id="ql"></div></div>`;
    let items = [], q = '';
    const draw = guard(async () => {
      items = await api('items'); const el = $('#ql'); if (!el) return;
      const list = items.filter(i => !q || (i.name + ' ' + i.cat).toLowerCase().includes(q));
      const state = i => i.qr === 'hidden' ? 'hidden' : i.qr === 'out' || i.sold_out || (i.stock !== null && i.stock <= 0) ? 'out' : 'on';
      el.innerHTML = `<table><thead><tr><th>Dish</th><th>Category</th><th class="r">Guests see</th></tr></thead><tbody>${list.map(i => `<tr><td>${diet(i.diet)} <b>${esc(i.name)}</b>${i.sold_out || (i.stock !== null && i.stock <= 0) ? ' <span class="chip alert" title="Sold out for billing too">Sold out</span>' : ''}</td><td class="muted">${esc(i.cat)}</td>
        <td class="r"><div class="seg sm">${[['on', 'In stock'], ['out', 'Out of stock'], ['hidden', 'Hidden']].map(([k, l]) => `<button data-qs="${i.id}" data-v="${k}" class="${i.qr === k ? 'on' : ''} ${k === 'out' && state(i) === 'out' && i.qr !== 'out' ? 'faint' : ''}">${l}</button>`).join('')}</div></td></tr>`).join('')}</tbody></table>`;
    });
    $('#qq').oninput = e => { q = e.target.value.trim().toLowerCase(); draw(); };
    $('#view').onclick = guard(async e => {
      const t = e.target.closest('[data-t]'); if (t && t.closest('#mTab')) { location.hash = 'menu?t=' + t.dataset.t; return; }
      const b = e.target.closest('[data-qs]'); if (b) { await api('item_qr', { id: Number(b.dataset.qs), state: b.dataset.v }); draw(); return; }
      const all = e.target.closest('[data-qall]'); if (all) { if (!confirm(all.dataset.qall === 'on' ? 'Show every dish as in stock on the QR menu?' : 'Show every dish as out of stock on the QR menu?')) return;
        await api('item_qr', { ids: items.filter(i => i.qr !== 'hidden').map(i => i.id), state: all.dataset.qall }); draw(); }
    });
    cleanup.push(() => { $('#view').onclick = null; });
    draw();
  }

  // =========================================================== STOCK
  function stock() {
    const soldOn = UI().features.sold_out !== false;
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row between"><div><h2 style="margin:0">Stock tracking</h2><p class="hint" style="margin:4px 0 0">${ME.stock_track ? 'On: dishes you track count down with every sale and turn sold out at zero.' : `Off: no counts. ${soldOn ? 'Just mark dishes in stock or out of stock.' : 'Every dish can always be billed.'}`}</p></div>
      <label class="switch"><input type="checkbox" id="stOn" ${ME.stock_track ? 'checked' : ''} ${ME.areas.includes('menu') ? '' : 'disabled'}><span></span><b>${ME.stock_track ? 'On' : 'Off'}</b></label></div></div><div class="card" id="sv"></div></div>`;
    $('#stOn').onchange = guard(async e => { await api('stock_mode', { on: e.target.checked }); ME = await api('me'); toast(e.target.checked ? 'Stock tracking on' : 'Stock tracking off', 'ok'); stock(); });
    const draw = guard(async () => {
      const items = await api('items');
      if (!ME.stock_track) {   // no counts: a simple in stock / out of stock list
        $('#sv').innerHTML = !soldOn ? '<p class="faint" style="margin:0">Sold out is switched off by your software provider, so every dish is always available.</p>'
          : `<div class="card-h"><h2>In stock / out of stock</h2><span class="muted">${items.filter(i => i.sold_out).length} out of stock</span></div><div class="tbl"><table><tbody>${items.map(i => `<tr><td><b>${esc(i.name)}</b> <span class="faint">${esc(i.cat)}</span></td>
            <td class="r"><div class="seg sm"><button data-ins="${i.id}" data-v="0" class="${i.sold_out ? '' : 'on'}">In stock</button><button data-ins="${i.id}" data-v="1" class="${i.sold_out ? 'on bad' : ''}">Out of stock</button></div></td></tr>`).join('')}</tbody></table></div>`;
        $$('[data-ins]').forEach(b => b.onclick = guard(async () => { await api('item_soldout', { id: Number(b.dataset.ins), sold_out: b.dataset.v === '1' }); draw(); }));
        return;
      }
      const tracked = items.filter(i => i.stock !== null), not = items.filter(i => i.stock === null);
      $('#sv').innerHTML = `<div class="card-h"><h2>Tracked dishes</h2><span class="muted">${tracked.filter(i => i.stock <= i.low_stock).length} running low</span></div>
        ${tracked.length ? `<div class="tbl"><table><thead><tr><th>Dish</th><th>In stock</th><th>Adjust</th><th></th></tr></thead><tbody>${tracked.map(i => `<tr>
          <td><b>${esc(i.name)}</b> ${i.stock <= i.low_stock ? '<span class="chip alert">Low</span>' : ''}</td><td><input type="number" min="0" value="${i.stock}" data-set="${i.id}" style="width:100px"></td>
          <td><div class="row" style="flex-wrap:nowrap"><button class="btn sm" data-adj="${i.id}" data-d="-1">−1</button><button class="btn sm" data-adj="${i.id}" data-d="10">+10</button><button class="btn sm" data-adj="${i.id}" data-d="25">+25</button></div></td>
          <td class="r"><button class="btn sm ghost" data-untrack="${i.id}">Stop tracking</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="faint">No dishes tracked yet.</p>'}
        ${not.length ? `<h3 style="margin-top:6px">Start tracking</h3><div class="row">${not.map(i => `<button class="btn sm" data-track="${i.id}">${icon('plus')} ${esc(i.name)}</button>`).join('')}</div>` : ''}`;
      const set = async (id, v) => { await api('stock_set', { id, stock: v }); draw(); };
      $$('[data-set]').forEach(inp => inp.onchange = guard(() => set(Number(inp.dataset.set), Math.max(0, Number(inp.value) || 0))));
      $$('[data-adj]').forEach(b => b.onclick = guard(() => { const i = tracked.find(x => x.id === Number(b.dataset.adj)); return set(i.id, Math.max(0, i.stock + Number(b.dataset.d))); }));
      $$('[data-track]').forEach(b => b.onclick = guard(() => set(Number(b.dataset.track), 0)));
      $$('[data-untrack]').forEach(b => b.onclick = guard(() => set(Number(b.dataset.untrack), null)));
    });
    draw();
  }

  // =========================================================== INGREDIENTS & RECIPES
  // cost is stored per base unit (1 g, 1 ml, 1 pc …) but typed per kg / litre / piece, which is how suppliers quote it
  const BIG = { g: ['kg', 1000], ml: ['L', 1000], kg: ['kg', 1], L: ['L', 1], pc: ['piece', 1] };
  const perBig = i => (i.cost || 0) * BIG[i.unit][1];
  const qtyTxt = (q, u) => `${Number(q).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${u}`;
  function inventory() {
    const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('t') || 'ing';
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row"><div class="seg" id="invTab"><button data-t="ing" class="${tab === 'ing' ? 'on' : ''}">Ingredients</button><button data-t="rec" class="${tab === 'rec' ? 'on' : ''}">Recipes & food cost</button></div>
      <span class="grow"></span><button class="btn violet" id="ingNew">${icon('plus')} Add ingredient</button></div></div><div id="iv" class="grid"></div></div>`;
    $$('#invTab button').forEach(b => b.onclick = () => { location.hash = 'inventory?t=' + b.dataset.t; });
    let ING = [];
    const ingForm = (i = null) => {
      const m = modal(`<h2>${i ? 'Edit ingredient' : 'Add ingredient'}</h2><div class="grid">
        <label>Name<input id="inN" maxlength="60" placeholder="e.g. Milk, Coffee beans, Burger bun" value="${esc(i?.name || '')}"></label>
        <div class="g2"><label>Unit<select id="inU">${['g', 'ml', 'pc', 'kg', 'L'].map(u => `<option value="${u}" ${i?.unit === u ? 'selected' : ''}>${{ g: 'grams (g)', ml: 'millilitres (ml)', pc: 'pieces', kg: 'kilograms (kg)', L: 'litres (L)' }[u]}</option>`).join('')}</select></label>
          <label><span id="inCl">Cost per kg (₹)</span><input id="inC" type="number" min="0" step="0.01" value="${i ? +perBig(i).toFixed(2) : ''}" placeholder="what you pay"></label></div>
        <div class="g2">${i ? '' : `<label>Stock now<input id="inS" type="number" step="any" placeholder="0"></label>`}<label>Warn me below<input id="inL" type="number" min="0" step="any" value="${i ? i.low : ''}" placeholder="e.g. 2000"></label></div>
        <p class="hint">Use small units (g, ml) for things measured in recipes. A cappuccino might use 18 g coffee and 150 ml milk.</p>
        <div class="row"><button class="btn primary" id="inSave">Save</button>${i ? `<button class="btn ghost danger" id="inDel">Remove</button>` : ''}<span class="grow"></span><button class="btn" data-close>Close</button></div></div>`);
      const lbl = () => { const u = $('#inU', m.el).value; $('#inCl', m.el).textContent = `Cost per ${BIG[u][0]} (₹)`; $$('#inS, #inL', m.el).forEach(x => x.placeholder = u === 'pc' ? 'pieces' : u); };
      $('#inU', m.el).onchange = lbl; lbl();
      $('#inSave', m.el).onclick = guard(async () => {
        const u = $('#inU', m.el).value;
        await api('ingredient_save', { id: i?.id || null, name: $('#inN', m.el).value, unit: u, cost: (Number($('#inC', m.el).value) || 0) / BIG[u][1], low: Number($('#inL', m.el).value) || 0, stock: Number($('#inS', m.el)?.value) || 0 });
        m.close(); toast('Saved'); draw();
      });
      if (i) $('#inDel', m.el).onclick = guard(async () => { if (!confirm(`Remove ${i.name}?`)) return; await api('ingredient_delete', { id: i.id }); m.close(); draw(); });
    };
    const moveForm = (i, kind) => {
      const t = { waste: ['Record waste', 'How much was thrown away?', 'e.g. milk spoiled, dropped tray'], count: ['Stock count', 'How much is there now (counted)?', 'e.g. weekly count'], adjust: ['Add or remove', 'Change (+ or −)', 'reason'] }[kind];
      const m = modal(`<h2>${t[0]}: ${esc(i.name)}</h2><div class="grid"><p class="muted">The system has <b>${qtyTxt(i.stock, i.unit)}</b>.</p>
        <label>${t[1]} (${i.unit})<input id="mvQ" type="number" step="any" ${kind === 'count' ? `value="${i.stock}"` : ''}></label><label>Note<input id="mvN" maxlength="120" placeholder="${t[2]}"></label>
        <div class="row"><button class="btn primary" id="mvSave">Save</button><span class="grow"></span><button class="btn" data-close>Close</button></div></div>`);
      $('#mvQ', m.el).focus();
      $('#mvSave', m.el).onclick = guard(async () => { const r = await api('ingredient_move', { id: i.id, kind, qty: Number($('#mvQ', m.el).value), note: $('#mvN', m.el).value }); m.close(); toast(kind === 'count' ? `Stock set · difference ${qtyTxt(r.change, i.unit)}` : 'Saved'); draw(); });
    };
    const history = guard(async i => {
      const h = await api('ingredient_history', null, { query: '&id=' + i.id });
      const K = { sale: 'Sold', return: 'Returned', purchase: 'Purchase', waste: 'Waste', count: 'Count', adjust: 'Change' };
      modal(`<div class="card-h"><h2>${esc(i.name)} · history</h2><button class="btn" data-close>Close</button></div><div class="tbl"><table><thead><tr><th>When</th><th>What</th><th class="r">Change</th><th>By</th><th>Note</th></tr></thead><tbody>
        ${h.map(r => `<tr><td>${fmtDate(r.at)}</td><td>${K[r.kind] || r.kind}${r.ref ? ` <span class="faint">${esc(r.ref)}</span>` : ''}</td><td class="r num" style="color:${r.qty < 0 ? 'var(--bad)' : 'var(--ok)'}">${r.qty > 0 ? '+' : ''}${qtyTxt(r.qty, i.unit)}</td><td>${esc(r.staff || '')}</td><td>${esc(r.note)}</td></tr>`).join('') || '<tr><td colspan="5" class="faint">Nothing yet.</td></tr>'}</tbody></table></div>`, { wide: true });
    });
    const recipeForm = (d) => {
      let rows = d.rows.map(r => ({ ing: r.ing, qty: r.qty }));
      const m = modal(`<h2>Recipe: ${esc(d.name)}</h2><p class="muted">What one portion uses. Each sale takes this off ingredient stock.</p><div id="rcR" class="grid"></div>
        <div class="row"><button class="btn sm" id="rcAdd">${icon('plus')} Add ingredient</button><span class="grow"></span><span id="rcT"></span></div>
        <div class="row" style="margin-top:12px"><button class="btn primary" id="rcSave">Save recipe</button><span class="grow"></span><button class="btn" data-close>Close</button></div>`, { wide: true });
      const paint = () => {
        $('#rcR', m.el).innerHTML = rows.map((r, k) => { const i = ING.find(x => x.id === r.ing);
          return `<div class="row" style="flex-wrap:nowrap"><select data-ri="${k}" style="flex:2">${ING.map(x => `<option value="${x.id}" ${x.id === r.ing ? 'selected' : ''}>${esc(x.name)} (${x.unit})</option>`).join('')}</select>
            <input data-rq="${k}" type="number" min="0" step="any" value="${r.qty || ''}" placeholder="qty" style="width:110px"><span class="muted" style="width:90px">${i ? i.unit + ' · ' + money2((r.qty || 0) * i.cost) : ''}</span><button class="btn sm ghost" data-rx="${k}" aria-label="Remove">✕</button></div>`; }).join('') || '<p class="faint">No ingredients yet.</p>';
        const cost = rows.reduce((s, r) => s + (r.qty || 0) * (ING.find(x => x.id === r.ing)?.cost || 0), 0);
        $('#rcT', m.el).innerHTML = `Cost <b>${money2(cost)}</b> · price ${money(d.price)} · margin <b>${d.price ? Math.round((d.price - cost) / d.price * 100) : 0}%</b>`;
        $$('[data-ri]', m.el).forEach(s => s.onchange = () => { rows[s.dataset.ri].ing = Number(s.value); paint(); });
        $$('[data-rq]', m.el).forEach(s => s.oninput = () => { rows[s.dataset.rq].qty = Number(s.value); const c = rows.reduce((t, r) => t + (r.qty || 0) * (ING.find(x => x.id === r.ing)?.cost || 0), 0); $('#rcT', m.el).innerHTML = `Cost <b>${money2(c)}</b> · price ${money(d.price)} · margin <b>${d.price ? Math.round((d.price - c) / d.price * 100) : 0}%</b>`; });
        $$('[data-rx]', m.el).forEach(s => s.onclick = () => { rows.splice(Number(s.dataset.rx), 1); paint(); });
      };
      $('#rcAdd', m.el).onclick = () => { if (!ING.length) return toast('Add ingredients first (Ingredients tab).', 'bad'); rows.push({ ing: ING[0].id, qty: 0 }); paint(); $$('[data-rq]', m.el).at(-1)?.focus(); };
      $('#rcSave', m.el).onclick = guard(async () => { await api('recipe_save', { item_id: d.id, rows }); m.close(); toast('Recipe saved'); draw(); });
      paint();
    };
    const draw = guard(async () => {
      ING = await api('ingredients');
      if (tab === 'ing') {
        const low = ING.filter(i => i.stock <= i.low), value = ING.reduce((s, i) => s + i.value, 0);
        $('#iv').innerHTML = `<div class="kpis"><div class="kpi"><div class="l">Ingredients</div><div class="v">${ING.length}</div></div><div class="kpi"><div class="l">Stock value</div><div class="v">${money(value)}</div></div>
          <div class="kpi"><div class="l">Running low</div><div class="v" style="color:${low.length ? 'var(--bad)' : 'inherit'}">${low.length}</div></div></div>
          <div class="card">${ING.length ? `<div class="tbl"><table><thead><tr><th>Ingredient</th><th class="r">In stock</th><th class="r">Cost</th><th class="r">Value</th><th class="r">Lasts</th><th></th></tr></thead><tbody>${ING.map(i => `<tr>
            <td><b>${esc(i.name)}</b> ${i.stock <= i.low ? '<span class="chip alert">Low</span>' : ''} ${i.dishes ? `<span class="faint">· in ${i.dishes} dish${i.dishes > 1 ? 'es' : ''}</span>` : '<span class="faint">· no recipe uses it</span>'}</td>
            <td class="r num" style="${i.stock < 0 ? 'color:var(--bad)' : ''}">${qtyTxt(i.stock, i.unit)}</td><td class="r num">${money2(perBig(i))}/${BIG[i.unit][0]}</td><td class="r num">${money(i.value)}</td>
            <td class="r">${i.days_left === null ? '<span class="faint">–</span>' : i.days_left <= 2 ? `<span class="chip alert">${i.days_left} days</span>` : i.days_left + ' days'}</td>
            <td class="r"><div class="row" style="flex-wrap:nowrap;justify-content:flex-end"><button class="btn sm" data-w="${i.id}">Waste</button><button class="btn sm" data-c="${i.id}">Count</button><button class="btn sm ghost" data-h="${i.id}">History</button><button class="btn sm ghost" data-e="${i.id}">Edit</button></div></td></tr>`).join('')}</tbody></table></div>
            <p class="hint">"Lasts" is worked out from the last 7 days of sales. Purchases add stock (Purchases screen); sales take it off by recipe.</p>`
            : `<div class="empty">No ingredients yet. Add what you buy (milk, coffee, buns, cheese…), then give each dish a recipe in <b>Recipes & food cost</b>.</div>`}</div>`;
        const by = id => ING.find(i => i.id === Number(id));
        $$('[data-w]').forEach(b => b.onclick = () => moveForm(by(b.dataset.w), 'waste'));
        $$('[data-c]').forEach(b => b.onclick = () => moveForm(by(b.dataset.c), 'count'));
        $$('[data-h]').forEach(b => b.onclick = () => history(by(b.dataset.h)));
        $$('[data-e]').forEach(b => b.onclick = () => ingForm(by(b.dataset.e)));
      } else {
        const R = await api('recipes'), withR = R.filter(d => d.rows.length);
        const tot = withR.reduce((a, d) => [a[0] + d.cost, a[1] + d.price], [0, 0]);
        const mchip = m => m === null ? '<span class="faint">no recipe</span>' : `<span class="chip ${m >= 65 ? 'ok' : m >= 50 ? 'warn' : 'alert'}">${m}%</span>`;
        $('#iv').innerHTML = `<div class="kpis"><div class="kpi"><div class="l">Dishes with a recipe</div><div class="v">${withR.length} / ${R.length}</div></div>
          <div class="kpi"><div class="l">Average food cost</div><div class="v">${tot[1] ? Math.round(tot[0] / tot[1] * 100) : 0}%</div><div class="d">Cafés usually aim for 25–35%</div></div>
          <div class="kpi"><div class="l">Low-margin dishes</div><div class="v">${withR.filter(d => d.margin < 50).length}</div><div class="d">margin under 50%</div></div></div>
          <div class="card"><div class="tbl"><table><thead><tr><th>Dish</th><th>Recipe</th><th class="r">Price</th><th class="r">Cost</th><th class="r">Margin</th><th></th></tr></thead><tbody>${R.map(d => `<tr>
            <td><b>${esc(d.name)}</b> <span class="faint">${esc(d.cat)}</span></td><td class="muted" style="max-width:340px">${d.rows.map(r => `${esc(r.name)} ${qtyTxt(r.qty, r.unit)}`).join(', ') || '–'}</td>
            <td class="r num">${money(d.price)}</td><td class="r num">${d.rows.length ? money2(d.cost) : ''}</td><td class="r">${mchip(d.margin)}</td><td class="r"><button class="btn sm" data-r="${d.id}">${d.rows.length ? 'Edit' : 'Add'} recipe</button></td></tr>`).join('')}</tbody></table></div></div>`;
        $$('[data-r]').forEach(b => b.onclick = () => recipeForm(R.find(d => d.id === Number(b.dataset.r))));
      }
    });
    $('#ingNew').onclick = () => ingForm();
    draw();
  }

  // =========================================================== PURCHASES & SUPPLIERS
  function purchases() {
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const td = new Date(ME.today + 'T12:00');
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row"><div class="seg" id="puR"><button data-d="7">7 days</button><button data-d="30" class="on">30 days</button><button data-d="90">90 days</button></div>
      <span class="grow"></span><button class="btn" id="puSup">${icon('customers')} Suppliers</button><button class="btn violet" id="puNew">${icon('plus')} New purchase</button></div></div><div id="pv" class="grid"></div></div>`;
    let days = 30, SUP = [], ING = [];
    const supForm = () => {
      const m = modal(`<div class="card-h"><h2>Suppliers</h2><button class="btn" data-close>Close</button></div><div id="spL"></div>
        <h3>Add / edit</h3><input type="hidden" id="spI"><div class="g2"><label>Name<input id="spN" maxlength="80"></label><label>Phone<input id="spP" inputmode="tel"></label></div>
        <div class="g2"><label>GSTIN<input id="spG" maxlength="20"></label><label>Notes<input id="spO" maxlength="200" placeholder="what they supply, credit days"></label></div>
        <div class="row"><button class="btn primary" id="spS">Save supplier</button><button class="btn ghost" id="spC">Clear</button></div>`, { wide: true });
      const list = () => { $('#spL', m.el).innerHTML = SUP.length ? `<div class="tbl"><table><thead><tr><th>Supplier</th><th>Phone</th><th class="r">Due</th><th></th></tr></thead><tbody>${SUP.map(s => `<tr><td><b>${esc(s.name)}</b> <span class="faint">${esc(s.notes)}</span></td><td>${esc(s.phone)}</td>
          <td class="r num" style="${s.due ? 'color:var(--bad);font-weight:700' : ''}">${s.due ? money(s.due) : '–'}</td><td class="r"><button class="btn sm ghost" data-se="${s.id}">Edit</button><button class="btn sm ghost" data-sd="${s.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="faint">No suppliers yet.</p>';
        $$('[data-se]', m.el).forEach(b => b.onclick = () => { const s = SUP.find(x => x.id === Number(b.dataset.se)); $('#spI', m.el).value = s.id; $('#spN', m.el).value = s.name; $('#spP', m.el).value = s.phone; $('#spG', m.el).value = s.gstin; $('#spO', m.el).value = s.notes; });
        $$('[data-sd]', m.el).forEach(b => b.onclick = guard(async () => { if (!confirm('Remove this supplier? Their past purchases stay.')) return; await api('supplier_delete', { id: Number(b.dataset.sd) }); SUP = await api('suppliers'); list(); })); };
      const clear = () => $$('#spI, #spN, #spP, #spG, #spO', m.el).forEach(x => x.value = '');
      $('#spC', m.el).onclick = clear;
      $('#spS', m.el).onclick = guard(async () => { await api('supplier_save', { id: Number($('#spI', m.el).value) || null, name: $('#spN', m.el).value, phone: $('#spP', m.el).value, gstin: $('#spG', m.el).value, notes: $('#spO', m.el).value }); clear(); SUP = await api('suppliers'); list(); toast('Supplier saved'); });
      list();
    };
    const buyForm = () => {
      if (!ING.length) return toast('Add your ingredients first (Ingredients & recipes).', 'bad');
      let rows = [{ ing: ING[0].id, qty: '', amount: '' }];
      const m = modal(`<h2>New purchase</h2><div class="g3"><label>Supplier<select id="buS"><option value="">No supplier</option>${SUP.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
        <label>Bill no.<input id="buB" maxlength="40"></label><label>Date<input id="buD" type="date" max="${ME.today}" value="${ME.today}"></label></div>
        <div id="buR" class="grid" style="margin-top:10px"></div><div class="row"><button class="btn sm" id="buA">${icon('plus')} Add line</button><span class="grow"></span><b id="buT"></b></div>
        <label class="row" style="margin-top:8px"><input type="checkbox" id="buP" checked style="width:auto"> Paid now (untick if on credit)</label><label>Note<input id="buN" maxlength="200"></label>
        <div class="row" style="margin-top:12px"><button class="btn primary" id="buSave">Save purchase</button><span class="grow"></span><button class="btn" data-close>Close</button></div>`, { wide: true });
      const total = () => { $('#buT', m.el).textContent = 'Total ' + money2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)); };
      const paint = () => {
        $('#buR', m.el).innerHTML = rows.map((r, k) => `<div class="row" style="flex-wrap:nowrap"><select data-bi="${k}" style="flex:2">${ING.map(x => `<option value="${x.id}" ${x.id === r.ing ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
          <input data-bq="${k}" type="number" min="0" step="any" placeholder="qty (${ING.find(x => x.id === r.ing)?.unit})" value="${r.qty}" style="width:130px"><input data-ba="${k}" type="number" min="0" step="0.01" placeholder="amount ₹" value="${r.amount}" style="width:120px"><button class="btn sm ghost" data-bx="${k}" aria-label="Remove">✕</button></div>`).join('');
        $$('[data-bi]', m.el).forEach(s => s.onchange = () => { rows[s.dataset.bi].ing = Number(s.value); paint(); });
        $$('[data-bq]', m.el).forEach(s => s.oninput = () => { rows[s.dataset.bq].qty = s.value; });
        $$('[data-ba]', m.el).forEach(s => s.oninput = () => { rows[s.dataset.ba].amount = s.value; total(); });
        $$('[data-bx]', m.el).forEach(s => s.onclick = () => { rows.splice(Number(s.dataset.bx), 1); paint(); });
        total();
      };
      $('#buA', m.el).onclick = () => { rows.push({ ing: ING[0].id, qty: '', amount: '' }); paint(); };
      $('#buSave', m.el).onclick = guard(async () => {
        await api('purchase_save', { supplier_id: Number($('#buS', m.el).value) || null, bill_no: $('#buB', m.el).value, day: $('#buD', m.el).value, paid: $('#buP', m.el).checked, note: $('#buN', m.el).value,
          items: rows.map(r => ({ ing: r.ing, qty: Number(r.qty), amount: Number(r.amount) || 0 })) });
        m.close(); toast('Purchase saved · stock added'); draw();
      });
      paint();
    };
    const draw = guard(async () => {
      [SUP, ING] = await Promise.all([api('suppliers'), api('ingredients')]);
      const r = await api('purchases', null, { query: `&from=${iso(new Date(td - (days - 1) * 864e5))}&to=${ME.today}` });
      $('#pv').innerHTML = `<div class="kpis"><div class="kpi hero"><div class="l">Bought in ${days} days</div><div class="v">${money(r.spent)}</div></div><div class="kpi"><div class="l">Owed to suppliers</div><div class="v" style="color:${r.due ? 'var(--bad)' : 'inherit'}">${money(r.due)}</div></div><div class="kpi"><div class="l">Suppliers</div><div class="v">${SUP.length}</div></div></div>
        <div class="card">${r.rows.length ? `<div class="tbl"><table><thead><tr><th>Date</th><th>Supplier</th><th>Items</th><th class="r">Amount</th><th>Status</th><th></th></tr></thead><tbody>${r.rows.map(p => `<tr>
          <td>${new Date(p.day + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'short' })}</td><td><b>${esc(p.supplier)}</b>${p.bill_no ? ` <span class="faint">#${esc(p.bill_no)}</span>` : ''}</td>
          <td class="muted" style="max-width:340px">${p.items.map(l => `${esc(l.name)} ${qtyTxt(l.qty, l.unit)}`).join(', ')}</td><td class="r num">${money2(p.total)}</td>
          <td>${p.paid ? '<span class="chip ok">Paid</span>' : `<span class="chip alert">Due</span> <button class="btn sm" data-pp="${p.id}">Mark paid</button>`}</td>
          <td class="r">${ME.areas.includes('setup') ? `<button class="btn sm ghost" data-pd="${p.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty">No purchases yet. Record goods as they arrive: stock goes up and ingredient costs stay current.</div>'}</div>`;
      $$('[data-pp]').forEach(b => b.onclick = guard(async () => { await api('purchase_pay', { id: Number(b.dataset.pp) }); draw(); }));
      $$('[data-pd]').forEach(b => b.onclick = guard(async () => { if (!confirm('Delete this purchase? Its stock is taken back off.')) return; await api('purchase_delete', { id: Number(b.dataset.pd) }); draw(); }));
    });
    $$('#puR button').forEach(b => b.onclick = () => { $$('#puR button').forEach(x => x.classList.toggle('on', x === b)); days = Number(b.dataset.d); draw(); });
    $('#puNew').onclick = buyForm; $('#puSup').onclick = supForm;
    draw();
  }

  // =========================================================== AUDIT LOG
  const AUDIT = { license_activated: 'Licence activated', bill_edited: 'Paid bill edited', login: 'Signed in', login_failed: 'Failed sign-in', bill_cancelled: 'Bill cancelled', items_removed: 'Items removed', discount: 'Discount', gst_changed: 'GST changed', qr_rejected: 'QR order rejected',
    price_changed: 'Price changed', dish_added: 'Dish added', dish_deleted: 'Dish deleted', dish_stock: 'Dish stock', staff_added: 'Staff added', staff_changed: 'Staff changed', staff_removed: 'Staff removed',
    settings_changed: 'Settings changed', qr_regenerated: 'New QR code', waste: 'Waste', stock_count: 'Stock count', stock_adjust: 'Stock change', purchase: 'Purchase', purchase_deleted: 'Purchase deleted',
    supplier_paid: 'Supplier paid', shift_edited: 'Shift edited', shift_added: 'Shift added', shift_deleted: 'Shift deleted', clock_blocked: 'Clock-in blocked (location)', clock_device_trusted: 'Device trusted for clock-in', clock_device_removed: 'Clock-in device removed', license_end: 'Subscription ended' };
  // =========================================================== LOGIN HISTORY
  const uaText = ua => { ua = ua || ''; const app = /PixberryApp/.test(ua) ? 'PIXBN app' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return app + (os ? ' · ' + os : ''); };
  function logins() {
    const today = ME.today;
    $('#view').innerHTML = `<div class="card"><div class="row"><label>From<input type="date" id="lgf" value="${today}" max="${today}"></label><label>To<input type="date" id="lgt" value="${today}" max="${today}"></label>
      <label>Staff<select id="lgs"><option value="">Everyone</option></select></label><label class="check"><input type="checkbox" id="lgx"> Failed sign-ins only</label></div>
      <div class="bsum" id="lgsum"></div><div class="tbl" id="lgl"></div>
      <p class="hint" style="margin:0">Every sign-in to PIXBN, with the device and network address it came from. Wrong passwords are shown in red.${isDev() ? '' : ' Developer sign-ins are not shown here.'}</p></div>`;
    let first = true;
    const draw = guard(async () => {
      const r = await api('logins', null, { query: `&from=${$('#lgf').value}&to=${$('#lgt').value}${$('#lgs').value ? '&staff=' + $('#lgs').value : ''}${$('#lgx').checked ? '&failed=1' : ''}` });
      if (first) { first = false; $('#lgs').innerHTML = '<option value="">Everyone</option>' + r.staff.map(s => `<option value="${s.id}">${esc(s.name)} (${esc(s.role)})</option>`).join(''); }
      const ok = r.rows.filter(x => x.ok), bad = r.rows.length - ok.length, people = new Set(ok.map(x => x.username)).size;
      $('#lgsum').innerHTML = `<div class="bs ok"><span>Sign-ins</span><b>${ok.length}</b></div><div class="bs"><span>People</span><b>${people}</b></div><div class="bs bad"><span>Failed</span><b>${bad}</b></div>`;
      const dur = x => { if (!x.out_at) return x.current ? '<span class="chip ok">This session</span>' : '<span class="faint">—</span>'; const m = Math.round((new Date(x.out_at) - new Date(x.at)) / 60000); return `${fmtDate(x.out_at)} <span class="faint">(${m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'})</span>`; };
      $('#lgl').innerHTML = r.rows.length ? `<table class="btable"><thead><tr><th>When</th><th>Staff</th><th>Result</th><th>Device</th><th>Network address</th><th>Signed out</th></tr></thead><tbody>${r.rows.map(x => `<tr class="${x.ok ? 'st-paid' : 'st-cancelled'}">
        <td>${fmtDate(x.at)}</td><td><b>${esc(x.name || x.username)}</b>${x.role ? ` <span class="chip">${esc(x.role)}</span>` : ''}${x.name && x.name !== x.username ? `<div class="faint" style="font-size:12px">${esc(x.username)}</div>` : ''}</td>
        <td>${x.ok ? '<span class="chip paid">✓ Signed in</span>' : '<span class="chip cancelled">✕ Wrong password</span>'}</td><td title="${esc(x.ua || '')}">${esc(uaText(x.ua))}</td><td class="muted num">${esc(x.ip || '')}</td><td>${x.ok ? dur(x) : ''}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">No sign-ins in this range.</div>';
    });
    ['#lgf', '#lgt', '#lgs', '#lgx'].forEach(s => { $(s).onchange = draw; });
    draw();
  }

  // =========================================================== SHOP (pixberry.in)
  // ---------- AI assistant: NVIDIA Nemotron 3 Ultra answers the owner's questions with the café's own numbers ----------
  const aiChat = [];   // this sign-in's conversation (kept while you move between screens)
  const aiMd = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4} (.+)$/gm, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^\s*[-*•] (.+)$/gm, '<li>$1</li>').replace(/^\s*\d+[.)] (.+)$/gm, '<li class="n">$1</li>').replace(/(<li( class="n")?>.*<\/li>\n?)+/g, m => `<ul>${m.replace(/\n/g, '')}</ul>`).replace(/\n/g, '<br>');
  const AI_IDEAS = ['How were sales this week compared with last week?', 'Which dishes sell the least? Should I remove any?', 'What are my busiest hours and days?',
    'Suggest 3 combo offers from my menu', 'Which items or ingredients should I reorder?', 'Write an Instagram post for my best-selling dish'];
  function ai() { return guard(aiView)(); }
  async function aiView() {
    const cfg = await api('ai_cfg');
    const ready = cfg.on && cfg.has_key;
    $('#view').innerHTML = `<div class="grid ai-wrap">
      <div class="card ai-hero"><div class="ai-badge">${icon('ai')}</div><div><h2 style="margin:0">AI assistant</h2><p class="hint" style="margin:2px 0 0">Powered by <b>NVIDIA Nemotron 3 Ultra</b>. Ask about your sales, dishes, busy hours and stock, or get help writing offers and posts.</p></div>
        <span class="grow"></span><span class="chip ${ready ? 'ok' : ''}">${ready ? '● Ready' : cfg.has_key ? 'Off' : 'Not set up'}</span></div>
      ${ready ? `<div class="card ai-chat"><div class="ai-log" id="aiLog"></div>
        <div class="ai-ideas" id="aiIdeas">${AI_IDEAS.map(q => `<button class="btn sm ghost" data-aiq="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        <form class="ai-ask" id="aiForm"><textarea id="aiQ" rows="2" maxlength="2000" placeholder="Ask anything about your café… (Enter to send, Shift+Enter for a new line)"></textarea>
          <div class="row" style="gap:6px"><button class="btn primary" id="aiSend" type="submit">${icon('ai')} Ask</button><button class="btn ghost sm" type="button" id="aiNew">New chat</button></div></form>
        <p class="hint" style="margin:0">The assistant sees your totals, dish sales, busy hours, menu and stock from the last 30 days. Customer names and phone numbers are never sent. AI can make mistakes: check important numbers in Reports.</p></div>` : ''}
      <details class="card" id="aiSet" ${ready ? '' : 'open'}><summary><b>Settings</b> <span class="hint">· NVIDIA API key and model</span></summary>
        <div class="grid" style="gap:10px;margin-top:10px">
          ${cfg.has_key ? '' : `<ol class="hint" style="margin:0;padding-left:18px;display:grid;gap:3px"><li>Open <a href="https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b" target="_blank" rel="noopener">build.nvidia.com ↗</a> and sign in (free).</li><li>Press <b>Get API Key</b> and copy the key (it starts with <code>nvapi-</code>).</li><li>Paste it below, tick <b>Turn on</b> and press Save.</li></ol>`}
          <label class="row" style="grid-auto-flow:column;justify-content:start;gap:8px"><input type="checkbox" id="aiOn" ${cfg.on ? 'checked' : ''}> Turn on the AI assistant</label>
          <label>NVIDIA API key<input id="aiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${cfg.has_key ? 'Saved (ends in ' + esc(cfg.key_tail) + '). Paste a new key to replace it' : 'nvapi-…'}"></label>
          <div class="g2"><label>Model<input id="aiModel" value="${esc(cfg.model)}" placeholder="${esc(cfg.default_model)}"></label><label>API address<input id="aiBase" value="${esc(cfg.base)}" placeholder="${esc(cfg.default_base)}"></label></div>
          <div class="row" style="gap:8px"><button class="btn primary" id="aiSave">Save</button><button class="btn" id="aiTest" ${cfg.has_key ? '' : 'disabled'}>Test connection</button>${cfg.has_key ? '<button class="btn ghost danger sm" id="aiDel">Remove key</button>' : ''}<span class="hint" id="aiMsg"></span></div>
          <p class="hint" style="margin:0">The key is kept on your website only and is never shown again or put in backups. Only admins can use the assistant. NVIDIA's free tier has a request limit; heavy use needs a paid NVIDIA plan.</p></div></details></div>`;
    const save = guard(async extra => { const r = await api('ai_cfg_save', { on: $('#aiOn').checked, key: $('#aiKey').value, model: $('#aiModel').value, base: $('#aiBase').value, ...extra }); toast(r.on ? 'AI assistant is on ✓' : 'AI settings saved', 'ok'); ai(); });
    $('#aiSave').onclick = () => save();
    if ($('#aiDel')) $('#aiDel').onclick = () => { if (confirm('Remove the NVIDIA API key? The assistant turns off.')) save({ clear_key: true, on: false }); };
    $('#aiTest').onclick = guard(async e => { const b = e.target; b.disabled = true; $('#aiMsg').textContent = 'Asking NVIDIA…';
      try { const r = await api('ai_test', {}); $('#aiMsg').innerHTML = `<b style="color:var(--ok, #16a34a)">✓ Connected</b> · ${esc(r.model)} · ${(r.ms / 1000).toFixed(1)} s`; }
      catch (err) { $('#aiMsg').innerHTML = `<b style="color:#dc2626">✕</b> ${esc(err.message)}`; } finally { b.disabled = false; } });
    if (!ready) return;
    const log = $('#aiLog');
    const draw = () => {
      log.innerHTML = aiChat.length ? aiChat.map(m => `<div class="ai-m ${m.role === 'user' ? 'me' : m.error ? 'bot err' : 'bot'}">${m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : m.pending ? '<span class="ai-dots"><i></i><i></i><i></i></span> Thinking…' : aiMd(m.content)}${m.ms ? `<small>${(m.ms / 1000).toFixed(1)} s · Nemotron</small>` : ''}${m.role !== 'user' && !m.pending && !m.error ? `<button class="ai-copy" data-aicopy="${aiChat.indexOf(m)}" title="Copy">Copy</button>` : ''}</div>`).join('')
        : `<div class="ai-empty">${icon('ai')}<b>Ask me about ${esc(ME.cafe)}</b><span class="hint">Try one of the questions below.</span></div>`;
      $('#aiIdeas').hidden = aiChat.length > 0; log.scrollTop = log.scrollHeight;
    };
    const ask = guard(async q => {
      q = (q || '').trim(); if (!q || aiChat.some(m => m.pending)) return;
      aiChat.push({ role: 'user', content: q }); const bot = { role: 'assistant', pending: true, content: '' }; aiChat.push(bot);
      $('#aiQ').value = ''; $('#aiSend').disabled = true; draw();
      try { const r = await api('ai_ask', { messages: aiChat.filter(m => !m.pending && !m.error).map(m => ({ role: m.role, content: m.content })) }); Object.assign(bot, { pending: false, content: r.answer, ms: r.ms }); }
      catch (err) { Object.assign(bot, { pending: false, error: true, content: err.message }); }
      finally { if ($('#aiSend')) { $('#aiSend').disabled = false; draw(); $('#aiQ').focus(); } }
    });
    $('#aiForm').onsubmit = e => { e.preventDefault(); ask($('#aiQ').value); };
    $('#aiQ').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask($('#aiQ').value); } };
    $('#aiNew').onclick = () => { aiChat.length = 0; draw(); };
    $('.ai-chat').onclick = e => { const q = e.target.closest('[data-aiq]'); if (q) ask(q.dataset.aiq);
      const c = e.target.closest('[data-aicopy]'); if (c) { navigator.clipboard?.writeText(aiChat[Number(c.dataset.aicopy)].content).then(() => toast('Copied', 'ok')).catch(() => {}); } };
    draw();
  }
  function shop() {
    const url = 'https://pixberry.in';
    const items = [['Table cubes', 'Call-waiter and bill buttons for every table'], ['Receipt printers', 'USB, LAN and Wi-Fi printers for bills and KOTs'], ['Barcode scanners', 'Scan packed items into the bill'],
      ['Weighing scales', 'Sell sweets, nuts and bakery by weight'], ['Cash drawers', 'Opens from the bill screen'], ['Customer displays', 'Show the bill and UPI QR to the guest']];
    $('#view').innerHTML = `<div class="card shop-hero"><div><span class="chip new">Pixberry shop</span><h2>Café gadgets and add-ons for PIXBN</h2><p class="hint" style="margin:0">Hardware that works with your PIXBN out of the box, plus software customisation for your café.</p></div>
      <div class="row" style="gap:8px"><a class="btn primary lg" href="${url}" target="_blank" rel="noopener">${icon('shop')} Open pixberry.in ↗</a><a class="btn lg" href="https://wa.me/919207608672" target="_blank" rel="noopener">${icon('wa')} WhatsApp us</a></div></div>
      <div class="shop-grid">${items.map(([t, d]) => `<a class="card shop-item" href="${url}" target="_blank" rel="noopener"><b>${t}</b><span class="hint">${d}</span><span class="shop-go">View on pixberry.in ↗</span></a>`).join('')}</div>`;
  }

  function audit() {
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const td = new Date(ME.today + 'T12:00');
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row"><div class="seg" id="auR"><button data-d="1" class="on">Today</button><button data-d="7">7 days</button><button data-d="30">30 days</button></div>
      <select id="auA" style="max-width:200px"><option value="">All actions</option>${Object.entries(AUDIT).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><select id="auS" style="max-width:180px"><option value="">All staff</option></select>
      <label class="row" style="gap:6px"><input type="checkbox" id="auF" style="width:auto"> Only ⚑ flagged</label><span class="grow"></span><button class="btn ghost sm" id="auSet">Flag rules</button></div></div><div id="av" class="grid"></div></div>`;
    let days = 1, first = true;
    const draw = guard(async () => {
      const qs = `&from=${iso(new Date(td - (days - 1) * 864e5))}&to=${ME.today}&action=${$('#auA').value}&staff=${$('#auS').value}${$('#auF').checked ? '&flag=1' : ''}`;
      const r = await api('audit', null, { query: qs });
      if (first) { $('#auS').innerHTML += r.staff.map(s => `<option value="${s.id}">${esc(s.name)} (${s.role})</option>`).join(''); first = false; }
      $('#auSet').onclick = () => { const m = modal(`<h2>Flag rules</h2><p class="muted">⚑ marks entries the owner should look at: cancelled bills or removed items after the kitchen started, a changed UPI ID, role changes, big waste, repeated failed sign-ins and large discounts.</p>
        <label>Flag discounts of at least (%)<input id="auP" type="number" min="1" max="100" value="${r.disc_pct}"></label><div class="row" style="margin-top:12px"><button class="btn primary" id="auPS">Save</button><span class="grow"></span><button class="btn" data-close>Close</button></div>`);
        $('#auPS', m.el).onclick = guard(async () => { await api('audit_settings', { disc_pct: Number($('#auP', m.el).value) }); m.close(); toast('Saved'); }); };
      const s = r.summary, chip = (k, l) => s[k] ? `<div class="kpi"><div class="l">${l}</div><div class="v">${s[k].n}</div>${s[k].amount ? `<div class="d">${money(s[k].amount)}</div>` : ''}</div>` : '';
      const flagged = r.rows.filter(x => x.flag).length;
      $('#av').innerHTML = `<div class="kpis"><div class="kpi ${flagged ? 'hero' : ''}"><div class="l">Flagged ⚑</div><div class="v">${flagged}</div><div class="d">${r.rows.length} entries</div></div>${chip('bill_cancelled', 'Bills cancelled')}${chip('items_removed', 'Items removed')}${chip('discount', 'Discounts')}${chip('waste', 'Waste')}</div>
        <div class="card">${r.rows.length ? `<div class="tbl"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th><th class="r">Amount</th></tr></thead><tbody>${r.rows.map(x => `<tr style="${x.flag ? 'background:var(--bad-soft)' : ''}">
          <td style="white-space:nowrap">${fmtDate(x.at)}</td><td>${esc(x.staff)}</td><td style="white-space:nowrap">${x.flag ? '⚑ ' : ''}<b>${esc(AUDIT[x.action] || x.action)}</b><div class="faint">${esc(x.ref)}</div></td>
          <td>${esc(x.detail)}</td><td class="r num">${x.amount != null ? money2(x.amount) : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nothing recorded for this filter.</div>'}
        <p class="hint">The log can't be edited or deleted from PIXBN. Only owners (admin) can see it.</p></div>`;
    });
    $$('#auR button').forEach(b => b.onclick = () => { $$('#auR button').forEach(x => x.classList.toggle('on', x === b)); days = Number(b.dataset.d); draw(); });
    ['#auA', '#auS', '#auF'].forEach(k => $(k).onchange = draw);
    draw();
  }

  // =========================================================== ATTENDANCE: clock in / out with a PIN
  const hm = m => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
  const tm = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dtLocal = iso => { const x = new Date(iso); return new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  async function refreshOnShift() { try { const on = await api('on_shift'); const n = $('#clockN'); n.textContent = on.length; n.hidden = !on.length; return on; } catch { return []; } }
  function clockPad() {
    let pin = '', busy = false;
    const m = modal(`<div class="pad-w"><div class="card-h"><div><h2>Clock in / out</h2><div class="muted">Type your PIN. The same PIN clocks you in and out.</div></div><button class="btn ghost sm" data-close aria-label="Close">✕</button></div>
      ${ME.clock_geo ? '<div style="text-align:center;margin-bottom:-6px"><span class="chip">📍 Works only at the café</span></div>' : ''}<div class="pin-dots" id="pdots">${'<i></i>'.repeat(6)}</div><div class="pmsg" id="pmsg" role="status"></div>
      <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '⌫'].map(k => `<button type="button" data-k="${k}" class="${typeof k === 'number' ? '' : 'fn'}">${k}</button>`).join('')}</div>
      <button class="btn primary lg block" id="pgo" disabled>Clock in / out</button>
      <div class="onshift"><div class="muted">On shift now</div><div class="row" id="pon"><span class="faint">…</span></div></div></div>`);
    const paint = () => { $$('#pdots i', m.el).forEach((d, i) => d.classList.toggle('on', i < pin.length)); $('#pgo', m.el).disabled = pin.length < 4 || busy; };
    const showOn = async () => { const on = await refreshOnShift(); if (!m.el.isConnected) return;
      $('#pon', m.el).innerHTML = on.length ? on.map(o => `<span class="chip ok">${esc(o.name)} · since ${tm(o.since)}</span>`).join('') : '<span class="faint">Nobody yet</span>'; };
    const key = k => { if (busy) return; $('#pmsg', m.el).textContent = ''; $('#pmsg', m.el).className = 'pmsg';
      if (k === 'C') pin = ''; else if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k; paint(); };
    const go = async () => {
      if (pin.length < 4 || busy) return; busy = true; paint();
      try {
        const body = { pin }, dev = (() => { try { return localStorage.getItem('pb_clock_dev') || ''; } catch { return ''; } })();
        if (dev) body.device = dev;
        if (ME.clock_geo && !dev) {   // only at the café: send where this phone is
          $('#pmsg', m.el).textContent = '📍 Checking you are at the café…'; $('#pmsg', m.el).className = 'pmsg';
          body.location = navigator.geolocation ? await bestFix().catch(() => null) : null;
        }
        const r = await api('clock', body);
        const msg = r.action === 'in' ? `✓ ${r.name} clocked in at ${tm(r.at)}` : `✓ ${r.name} clocked out at ${tm(r.at)} · worked ${hm(r.minutes)}`;
        $('#pmsg', m.el).textContent = msg; $('#pmsg', m.el).className = 'pmsg ok'; toast(msg, 'ok'); pin = ''; showOn();
        setTimeout(() => { if (m.el.isConnected) m.close(); }, 2600);
      } catch (e) { $('#pmsg', m.el).textContent = e.message; $('#pmsg', m.el).className = 'pmsg bad'; pin = ''; m.el.querySelector('.pin-dots').classList.add('shake'); setTimeout(() => m.el.querySelector('.pin-dots')?.classList.remove('shake'), 500); }
      busy = false; paint();
    };
    $$('[data-k]', m.el).forEach(b => b.onclick = () => key(isNaN(b.dataset.k) ? b.dataset.k : b.dataset.k));
    $('#pgo', m.el).onclick = go;
    const onKey = e => { if (!m.el.isConnected) return document.removeEventListener('keydown', onKey);
      if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫'); else if (e.key === 'Enter') { e.preventDefault(); go(); } };
    document.addEventListener('keydown', onKey);
    paint(); showOn();
  }
  $('#clockBtn').onclick = () => clockPad();

  function attendance() {
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const td = new Date(ME.today + 'T12:00');
    const R = { today: [td, td], week: [new Date(td - 6 * 864e5), td], month: [new Date(td.getFullYear(), td.getMonth(), 1, 12), td], d30: [new Date(td - 29 * 864e5), td] };
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row"><div class="seg" id="atR"><button data-r="today" class="on">Today</button><button data-r="week">7 days</button><button data-r="month">This month</button><button data-r="d30">30 days</button></div>
      <span class="grow"></span><a class="btn" id="atCsv">${icon('import')} Download CSV</a><button class="btn" id="atPad">${icon('attendance')} Clock in/out</button><button class="btn violet" id="atAdd">${icon('plus')} Add shift</button></div></div><div id="atv" class="grid"></div></div>`;
    let range = 'today', D = null;
    const place = d => d == null ? '' : d < 0 ? ' <span class="chip" title="Trusted café device">🖥 Café PC</span>' : ` <span class="chip ${d > 300 ? 'alert' : ''}" title="Distance from the café when clocking">📍 ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : d + ' m'}</span>`;
    const shiftForm = (s = null) => {
      const m = modal(`<h2>${s ? 'Edit shift' : 'Add a missed shift'}</h2><div class="grid">
        <label>Staff<select id="shS">${D.people.map(p => `<option value="${p.id}" ${s?.staff_id == p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}</select></label>
        <div class="g2"><label>Clocked in<input id="shI" type="datetime-local" value="${s ? dtLocal(s.in) : ''}"></label><label>Clocked out<input id="shO" type="datetime-local" value="${s?.out ? dtLocal(s.out) : ''}"></label></div>
        <p class="hint">Leave "Clocked out" empty if they're still on shift. Changes are marked as edited and recorded in the audit log.</p>
        <div class="row"><button class="btn primary" id="shSave">Save</button>${s ? '<button class="btn danger" id="shDel">Delete shift</button>' : ''}<span class="grow"></span><button class="btn" data-close>Close</button></div></div>`);
      $('#shSave', m.el).onclick = guard(async () => { await api('shift_save', { id: s?.id || null, staff_id: Number($('#shS', m.el).value), in: $('#shI', m.el).value ? new Date($('#shI', m.el).value).toISOString() : '', out: $('#shO', m.el).value ? new Date($('#shO', m.el).value).toISOString() : '' }); m.close(); toast('Shift saved', 'ok'); draw(); });
      if (s) $('#shDel', m.el).onclick = guard(async () => { if (!confirm('Delete this shift?')) return; await api('shift_delete', { id: s.id }); m.close(); draw(); });
    };
    const draw = guard(async () => {
      const [a, b] = R[range]; const qs = `&from=${iso(a)}&to=${iso(b)}`;
      $('#atCsv').href = 'api.php?a=attendance&csv=1' + qs;
      D = await api('attendance', null, { query: qs }); const on = await refreshOnShift();
      const total = D.staff.reduce((t, p) => t + p.minutes, 0), forgot = D.shifts.filter(s => s.forgot).length, noPin = D.people.filter(p => !Number(p.has_pin));
      $('#atv').innerHTML = `${noPin.length ? `<p class="banner info" style="margin:0">${noPin.length} staff member${noPin.length > 1 ? 's have' : ' has'} no clock-in PIN yet (${noPin.slice(0, 4).map(p => esc(p.name)).join(', ')}${noPin.length > 4 ? '…' : ''}). Give each one a PIN in <a href="#setup">Setup → Staff logins</a>.</p>` : ''}
        <div class="kpis"><div class="kpi hero"><div class="l">On shift now</div><div class="v">${on.length}</div><div class="d">${on.map(o => esc(o.name)).join(', ') || 'Nobody clocked in'}</div></div>
          <div class="kpi"><div class="l">Hours worked</div><div class="v">${hm(total)}</div><div class="d">${D.staff.length} staff · ${D.shifts.length} shift${D.shifts.length === 1 ? '' : 's'}</div></div>
          <div class="kpi"><div class="l">Forgot to clock out</div><div class="v" style="${forgot ? 'color:var(--bad)' : ''}">${forgot}</div><div class="d">${forgot ? 'Fix these below' : 'All good'}</div></div></div>
        ${on.length ? `<div class="card"><h2>On shift now</h2><div class="row">${on.map(o => `<span class="chip ok">● ${esc(o.name)} · since ${tm(o.since)} · ${hm((Date.now() - new Date(o.since)) / 6e4)}</span>`).join('')}</div></div>` : ''}
        <div class="card"><h2>Hours by staff member</h2>${D.staff.length ? `<div class="tbl"><table><thead><tr><th>Staff</th><th class="r">Days</th><th class="r">Shifts</th><th class="r">Hours</th><th class="r">Per day</th><th>Status</th></tr></thead><tbody>${D.staff.map(p => `<tr>
          <td><b>${esc(p.name)}</b> <span class="faint">${esc(p.role)}</span></td><td class="r num">${p.days}</td><td class="r num">${p.shifts}</td><td class="r num"><b>${hm(p.minutes)}</b></td><td class="r num">${p.days ? hm(p.minutes / p.days) : '–'}</td>
          <td>${p.open ? '<span class="chip ok">On shift</span>' : ''}${p.forgot ? ` <span class="chip alert">${p.forgot} forgot to clock out</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No shifts in this period. Staff clock in with the <b>Clock in/out</b> button at the top of any screen.</div>'}</div>
        ${D.shifts.length ? `<div class="card"><h2>Every shift</h2><div class="tbl"><table><thead><tr><th>Date</th><th>Staff</th><th>In</th><th>Out</th><th class="r">Hours</th><th></th><th></th></tr></thead><tbody>${D.shifts.map(s => `<tr style="${s.forgot ? 'background:var(--bad-soft)' : ''}">
          <td>${new Date(s.in).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}</td><td><b>${esc(s.name)}</b></td><td class="num">${tm(s.in)}${place(s.in_dist)}</td><td class="num">${s.out ? tm(s.out) + place(s.out_dist) : '–'}</td>
          <td class="r num">${s.forgot ? '–' : hm(s.minutes)}</td><td>${s.forgot ? '<span class="chip alert">Forgot to clock out</span>' : s.open ? '<span class="chip ok">On shift</span>' : ''}${s.edited ? ' <span class="chip">Edited</span>' : ''}</td>
          <td class="r"><button class="btn sm ghost" data-sh="${s.id}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
      $$('[data-sh]').forEach(b => b.onclick = () => shiftForm(D.shifts.find(s => s.id === Number(b.dataset.sh))));
    });
    $$('#atR button').forEach(b => b.onclick = () => { $$('#atR button').forEach(x => x.classList.toggle('on', x === b)); range = b.dataset.r; draw(); });
    $('#atAdd').onclick = () => D && shiftForm();
    $('#atPad').onclick = () => clockPad();
    draw(); every(draw, 60000);
  }

  // =========================================================== CUSTOMERS
  function customers() {
    $('#view').innerHTML = `<div class="card"><div class="card-h"><div class="row"><input id="cq" placeholder="Search by phone or name" style="max-width:320px">${UI().features?.khata !== false ? `<label class="check"><input type="checkbox" id="cdue" ${location.hash.includes('due') ? 'checked' : ''}> Only who owe (Khata)</label>` : ''}</div><button class="btn violet" id="cnew">${icon('plus')} Add customer</button></div><div id="ckh"></div><div class="tbl" id="cl"></div>
      <p class="hint">Customers are saved automatically when a bill with their phone number is paid. They earn loyalty points on every ₹100.</p></div>`;
    let rows = [];
    const draw = guard(async () => {
      const dueOnly = $('#cdue')?.checked;
      rows = await api('customers', null, { query: '&q=' + encodeURIComponent($('#cq').value.trim()) + (dueOnly ? '&due=1' : '') });
      const owed = rows.reduce((a, c) => a + (c.due || 0), 0);
      $('#ckh').innerHTML = dueOnly ? `<p class="banner ${owed ? 'warn' : 'ok'}">${rows.length} customer${rows.length === 1 ? ' owes' : 's owe'} <b>${money2(owed)}</b> in total.</p>` : '';
      $('#cl').innerHTML = rows.length ? `<table><thead><tr><th>Customer</th><th class="r">Visits</th><th class="r">Spent</th><th class="r">Points</th><th class="r">Owes</th><th>Last visit</th><th></th></tr></thead><tbody>${rows.map((c, i) => `<tr>
        <td><b>${esc(c.name || 'Guest')}</b><div class="faint">${esc(c.phone)}${c.notes ? ' · ' + esc(c.notes) : ''}</div></td><td class="r num">${c.visits}</td><td class="r num">${money(c.spent)}</td><td class="r num">${c.points}</td><td class="r num">${c.due ? `<b style="color:var(--bad)">${money2(c.due)}</b>` : '<span class="faint">—</span>'}</td>
        <td class="muted">${c.last_visit ? fmtDate(c.last_visit) : '—'}</td><td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/91${esc(c.phone)}">${icon('wa')}</a>${UI().features?.khata !== false ? `<button class="btn sm ${c.due ? 'violet' : ''}" data-kh="${i}">Khata</button>` : ''}<button class="btn sm" data-e="${i}">Edit</button></div></td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">No customers yet.</div>';
    });
    const edit = c => { const m = modal(`<h2>${c ? 'Edit customer' : 'Add customer'}</h2><div class="g2"><label>Phone<input id="ep" value="${esc(c?.phone || '')}" ${c ? 'readonly' : ''} inputmode="tel"></label><label>Name<input id="en" value="${esc(c?.name || '')}"></label></div>
      <label>Notes<input id="eo" maxlength="200" value="${esc(c?.notes || '')}" placeholder="e.g. birthday 12 Mar, likes oat milk"></label>${c ? `<label>Loyalty points<input id="ept" type="number" min="0" value="${c.points}"></label>` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="esave">Save</button></div>`);
      $('#esave', m.el).onclick = guard(async () => { await api('customer_save', { phone: $('#ep', m.el).value, name: $('#en', m.el).value, notes: $('#eo', m.el).value, ...(c ? { points: Number($('#ept', m.el).value) } : {}) }); m.close(); toast('Customer saved', 'ok'); draw(); }); };
    // Khata: what the customer owes, every credit bill and payment, take a payment, send a reminder
    const khata = async c => {
      const k = await api('khata', null, { query: '&phone=' + c.phone }), PMs = UI().pay_methods || ['Cash', 'UPI', 'Card'];
      const remind = `Hello ${k.name || ''}, this is ${ME.cafe}. Your pending amount is ${money2(k.due)}.${ME.upi_id ? ` You can pay by UPI to ${ME.upi_id}.` : ''} Thank you!`;
      const m = modal(`<div class="card-h"><h2>Khata · ${esc(k.name || k.phone)}</h2><button class="btn sm ghost" data-close>Close</button></div>
        <div class="kpis"><div class="kpi ${k.due ? 'hero' : ''}"><div class="l">Owes</div><div class="v">${money2(k.due)}</div><div class="d">${esc(k.phone)}</div></div></div>
        ${k.due ? `<div class="card" style="box-shadow:none"><h3 style="margin:0 0 6px;font-size:14px">Payment received</h3><div class="g3"><label>Amount<input id="kAmt" type="number" min="0" step="any" value="${k.due}"></label><label>Method<select id="kM">${PMs.map(x => `<option>${esc(x)}</option>`).join('')}</select></label><label>Note<input id="kN" maxlength="200" placeholder="optional"></label></div>
          <div class="row"><button class="btn primary" id="kPay">Save payment</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/91${esc(k.phone)}?text=${encodeURIComponent(remind)}">${icon('wa')} Send reminder</a></div></div>` : '<p class="banner ok">Nothing owed.</p>'}
        <div class="tbl"><table><thead><tr><th>When</th><th>What</th><th>By</th><th class="r">Amount</th></tr></thead><tbody>${k.rows.map(r => `<tr><td class="muted">${fmtDate(r.at)}</td><td>${r.amount > 0 ? 'Credit bill' : 'Paid · ' + esc(r.method)} <span class="faint">${esc(r.note || '')}</span></td><td class="muted">${esc(r.staff || '')}</td><td class="r num" style="color:${r.amount > 0 ? 'var(--bad)' : 'var(--ok)'}">${r.amount > 0 ? '+' : '−'}${money2(Math.abs(r.amount))}</td></tr>`).join('') || '<tr><td colspan="4" class="faint">No entries yet.</td></tr>'}</tbody></table></div>`, { wide: true });
      if ($('#kPay', m.el)) $('#kPay', m.el).onclick = guard(async () => { const r = await api('khata_pay', { phone: k.phone, amount: Number($('#kAmt', m.el).value), method: $('#kM', m.el).value, note: $('#kN', m.el).value }); m.close(); toast(`Payment saved · still owes ${money2(r.due)}`, 'ok'); draw(); });
    };
    $('#cl').onclick = e => { const b = e.target.closest('[data-e]'); if (b) edit(rows[Number(b.dataset.e)]); const kb = e.target.closest('[data-kh]'); if (kb) khata(rows[Number(kb.dataset.kh)]).catch(err => toast(err.message, 'bad')); };
    if ($('#cdue')) $('#cdue').onchange = draw;
    $('#cnew').onclick = () => edit(null);
    let t; $('#cq').oninput = () => { clearTimeout(t); t = setTimeout(draw, 300); };
    draw();
  }

  // =========================================================== REPORTS
  function reports() {
    const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const td = new Date(ME.today + 'T12:00');
    const presets = { today: [td, td], yesterday: [new Date(td - 864e5), new Date(td - 864e5)], week: [new Date(td - 6 * 864e5), td], month: [new Date(td.getFullYear(), td.getMonth(), 1, 12), td] };
    $('#view').innerHTML = `<div class="grid"><div class="card"><div class="row"><div class="seg" id="rp">${[['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month']].map(([k, l]) => `<button data-p="${k}" class="${k === 'week' ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label>From<input type="date" id="rf" max="${ME.today}"></label><label>To<input type="date" id="rt" max="${ME.today}"></label><span class="grow"></span><a class="btn violet" id="csv">Download CSV (for your accountant)</a></div></div><div id="rv" class="grid"></div></div>`;
    const setRange = k => { const [a, b] = presets[k]; $('#rf').value = iso(a); $('#rt').value = iso(b); };
    setRange('week');
    const draw = guard(async () => {
      const qs = `&from=${$('#rf').value}&to=${$('#rt').value}`;
      $('#csv').href = 'api.php?a=report&csv=1' + qs;
      const r = await api('report', null, { query: qs });
      const days = Object.entries(r.by.day).map(([d, v]) => ({ label: new Date(d + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'short' }), value: v }));
      const hours = r.by.hour.map((v, i) => ({ label: i % 3 === 0 ? `${(i % 12) || 12}${i < 12 ? 'a' : 'p'}` : '', value: Math.round(v) })).slice(7, 24);
      $('#rv').innerHTML = `<div class="kpis"><div class="kpi hero"><div class="l">Net sales</div><div class="v">${money(r.gross)}</div><div class="d">${r.orders} paid bills</div></div><div class="kpi"><div class="l">Average bill</div><div class="v">${money(r.avg)}</div></div>
        <div class="kpi"><div class="l">GST collected</div><div class="v">${money(r.tax)}</div><div class="d">CGST ${money(halves(r.tax)[0])} + SGST ${money(halves(r.tax)[1])}</div></div><div class="kpi"><div class="l">Discounts given</div><div class="v">${money(r.discount)}</div></div>
        <div class="kpi"><div class="l">Cancelled</div><div class="v">${r.cancelled}</div><div class="d">${money(r.cancelled_value)} value</div></div></div>
        ${r.costed_sales ? `<div class="kpis"><div class="kpi"><div class="l">Food cost (by recipe)</div><div class="v">${money(r.food_cost)}</div><div class="d">${Math.round(r.food_cost / r.costed_sales * 100)}% of ${money(r.costed_sales)} costed sales</div></div>
          <div class="kpi"><div class="l">Gross profit on costed dishes</div><div class="v" style="color:var(--ok)">${money(r.costed_sales - r.food_cost)}</div></div>
          <div class="kpi"><div class="l">Purchases</div><div class="v">${money(r.purchases)}</div></div><div class="kpi"><div class="l">Waste</div><div class="v" style="${r.waste ? 'color:var(--bad)' : ''}">${money(r.waste)}</div></div></div>` : ''}
        ${Object.keys(r.by.platform || {}).length ? `<div class="card"><h2>Online platforms</h2><div class="tbl"><table><thead><tr><th>Platform</th><th class="r">Orders</th><th class="r">Sales</th><th class="r">Commission</th><th class="r">Reaches the café</th></tr></thead><tbody>${Object.entries(r.by.platform).map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td class="r num">${v.orders}</td><td class="r num">${money2(v.sales)}</td><td class="r num" style="color:var(--bad)">−${money2(v.commission)}</td><td class="r num"><b>${money2(v.net)}</b></td></tr>`).join('')}</tbody></table></div><p class="hint">Commission rates are set in Setup → Online orders.</p></div>` : ''}
        ${r.khata && (r.khata.given || r.khata.received || r.khata.outstanding) ? `<div class="kpis"><div class="kpi"><div class="l">Given on credit (Khata)</div><div class="v">${money(r.khata.given)}</div></div><div class="kpi"><div class="l">Credit paid back</div><div class="v" style="color:var(--ok)">${money(r.khata.received)}</div></div><a class="kpi" href="#customers?due" style="text-decoration:none;color:inherit"><div class="l">Owed to you now</div><div class="v" style="color:var(--bad)">${money(r.khata.outstanding)}</div><div class="d">See who owes →</div></a></div>` : ''}
        <div class="card"><h2>Sales by day</h2>${days.length ? bars(days, { fmt: money }) : '<p class="faint">No paid bills in this range.</p>'}</div>
        <div class="g3"><div class="card"><h2>Payment methods</h2>${hbars(Object.entries(r.by.method), money)}</div><div class="card"><h2>By category</h2>${hbars(Object.entries(r.by.cat), money)}</div>
          <div class="card"><h2>Order type & source</h2>${hbars(Object.entries(r.by.kind).map(([k, v]) => [kindLabel(k), v]), money)}<hr style="border:0;border-top:1px solid var(--line)">${hbars(Object.entries(r.by.source).map(([k, v]) => [k === 'qr' ? 'Guest QR menu' : k === 'offline' ? 'Offline bills' : k === 'pos' ? 'Staff POS' : k[0].toUpperCase() + k.slice(1), v]), money)}</div></div>
        <div class="split"><div class="card"><h2>Dish-wise sales</h2><div class="tbl"><table><thead><tr><th>Dish</th><th class="r">Qty</th><th class="r">Sales</th></tr></thead><tbody>${Object.entries(r.by.item).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r num">${v.qty}</td><td class="r num">${money(v.sales)}</td></tr>`).join('') || '<tr><td colspan="3" class="faint">Nothing sold.</td></tr>'}</tbody></table></div></div>
          <div class="card"><h2>Busy hours</h2>${bars(hours, { h: 150, fmt: money })}<p class="hint">Plan staff shifts around your peak hours.</p></div></div>
        ${(() => { const H = r.heat || [], max = Math.max(1, ...H.flat()), hrs = [...Array(24).keys()].filter(h => H.some(d => d[h])); if (!hrs.length) return '';
          const lo = Math.min(...hrs), hi = Math.max(...hrs), cols = [...Array(hi - lo + 1).keys()].map(i => i + lo);
          return `<div class="card"><h2>Busy hours by day of the week</h2><div class="tbl"><table class="heat"><thead><tr><th></th>${cols.map(h => `<th>${(h % 12) || 12}${h < 12 ? 'a' : 'p'}</th>`).join('')}</tr></thead><tbody>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((dn, d) => `<tr><th>${dn}</th>${cols.map(h => { const n = H[d][h]; return `<td title="${dn} ${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}: ${n} bills" style="--a:${n ? 0.15 + 0.85 * n / max : 0}">${n || ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div><p class="hint">Number of bills. Darker = busier: put more staff on these hours.</p></div>`; })()}
        ${(() => { const rows = Object.entries(r.by.item).filter(([, v]) => v.cost != null).map(([k, v]) => [k, v.sales, v.cost, v.sales - v.cost]).sort((a, b) => b[3] - a[3]); if (!rows.length) return '';
          return `<div class="card"><h2>Profit by dish</h2><div class="tbl"><table><thead><tr><th>Dish</th><th class="r">Sales</th><th class="r">Food cost</th><th class="r">Profit</th><th class="r">Margin</th></tr></thead><tbody>${rows.map(([k, s2, c2, p2]) => `<tr><td>${esc(k)}</td><td class="r num">${money(s2)}</td><td class="r num">${money(c2)}</td><td class="r num" style="color:${p2 >= 0 ? 'var(--ok)' : 'var(--bad)'}"><b>${money(p2)}</b></td><td class="r num">${s2 ? Math.round(p2 / s2 * 100) : 0}%</td></tr>`).join('')}</tbody></table></div><p class="hint">Dishes with a recipe (Ingredients &amp; recipes). Sales are before GST and discount.</p></div>`; })()}`;
    });
    $('#rp').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; $$('#rp button').forEach(x => x.classList.toggle('on', x === b)); setRange(b.dataset.p); draw(); };
    $('#rf').onchange = $('#rt').onchange = () => { $$('#rp button').forEach(x => x.classList.remove('on')); draw(); };
    draw();
  }

  // =========================================================== QR CODES
  function qr() {
    const base = location.href.replace(/admin\.php.*$/, '').replace(/#.*$/, '');
    $('#view').innerHTML = `<div class="card"><div class="card-h"><h2>Floors &amp; tables</h2><button class="btn primary" id="qprint">${icon('print')} Print all QR codes</button></div>
      <div class="tbl"><table><thead><tr><th>Floor / area</th><th>Table letters</th><th>Tables</th><th></th></tr></thead><tbody id="flist"></tbody></table></div>
      <p class="hint" style="margin:0">Tables are named with the floor's letters: letters <b>F</b> and 6 tables make F1 … F6. Every floor needs different letters.</p>
      ${location.protocol !== 'https:' ? '<p class="banner bad">This site is not on https yet. Turn on SSL before printing: phones only share location on https links.</p>' : ''}
      <p class="hint">Each table has its own QR code. “New code” makes an old printed QR stop working. The Takeaway code is for counter / pickup orders.</p></div>
      <div class="card" style="margin-top:14px"><div class="card-h"><h2>Table cubes</h2><span class="hint">Cubes talk by radio to your hub; the hub connects to this website.</span></div><div class="tbl" id="cubes"></div></div>
      <div id="qrs" style="margin-top:14px;display:grid;gap:22px"></div>`;
    let rows = [], floors = [];
    const fname = id => floors.find(f => f.id === id)?.name || '';
    const card = r => `<div class="qr"><strong>${esc(ME.cafe)}</strong><div class="code">${qrSvg(`${base}menu.php?t=${r.token}`)}</div><b>${r.kind === 'counter' ? 'Takeaway' : 'Table ' + esc(r.label)}</b>${r.kind === 'table' && fname(r.floor_id) ? `<span class="fl">${esc(fname(r.floor_id))}</span>` : ''}<span>Scan to view menu &amp; order</span>
        <small>${esc(base)}menu.php?t=${esc(r.token)}</small><div class="row"><a class="btn sm" href="menu.php?t=${encodeURIComponent(r.token)}" target="_blank" rel="noopener">Open</a><button class="btn sm" data-regen="${r.id}">New code</button></div></div>`;
    const draw = guard(async () => {
      [rows, floors] = await Promise.all([api('tables'), api('floors')]);
      $('#flist').innerHTML = floors.map((f, i) => `<tr data-f="${f.id}"><td><input data-fn value="${esc(f.name)}" maxlength="30" aria-label="Floor name"></td><td><input data-fp value="${esc(f.prefix)}" maxlength="4" style="width:80px;text-transform:uppercase" aria-label="Table letters"></td>
          <td><input data-fc type="number" min="0" max="60" value="${f.tables}" style="width:80px" aria-label="Number of tables"></td>
          <td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-fup="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="btn sm violet" data-fsave="${f.id}">Save</button><button class="btn sm" data-fprint="${f.id}">${icon('print')} Print</button>${floors.length > 1 ? `<button class="btn sm danger" data-fdel="${f.id}" aria-label="Remove floor">✕</button>` : ''}</div></td></tr>`).join('')
        + `<tr class="fadd"><td><input id="nfn" maxlength="30" placeholder="New floor, e.g. First floor"></td><td><input id="nfp" maxlength="4" placeholder="F" style="width:80px;text-transform:uppercase"></td><td><input id="nfc" type="number" min="0" max="60" value="4" style="width:80px"></td>
          <td class="r"><button class="btn sm primary" id="nfadd">${icon('plus')} Add floor</button></td></tr>`;
      const counter = rows.filter(r => r.kind === 'counter');
      $('#qrs').innerHTML = floors.map(f => { const ts = rows.filter(r => r.kind === 'table' && r.floor_id === f.id);
          return `<div class="qr-floor"><h3>${esc(f.name)} <span class="faint">· ${ts.length} table${ts.length === 1 ? '' : 's'}</span></h3><div class="qrs">${ts.map(card).join('') || '<p class="faint">No tables on this floor.</p>'}</div></div>`; }).join('')
        + (counter.length ? `<div class="qr-floor"><h3>Takeaway counter</h3><div class="qrs">${counter.map(card).join('')}</div></div>` : '');
    });
    let farm = null;
    $('#flist').onclick = guard(async e => {
      const row = e.target.closest('[data-f]'), val = (sel) => $(sel, row)?.value;
      const sv = e.target.closest('[data-fsave]'), del = e.target.closest('[data-fdel]'), up = e.target.closest('[data-fup]'), pr = e.target.closest('[data-fprint]');
      if (sv) { await api('floor_save', { id: Number(sv.dataset.fsave), name: val('[data-fn]'), prefix: val('[data-fp]'), count: Number(val('[data-fc]')) }); toast('Floor saved', 'ok'); draw(); }
      if (del) { if (farm !== del.dataset.fdel) { farm = del.dataset.fdel; del.textContent = 'Remove floor?'; return; } farm = null; await api('floor_delete', { id: Number(del.dataset.fdel) }); toast('Floor removed. Its old QR codes stop working.'); draw(); }
      if (up) { const i = Number(up.dataset.fup), ids = floors.map(f => f.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await api('floor_move', { order: ids }); draw(); }
      if (pr) printQrs(rows.filter(r => r.kind === 'table' && r.floor_id === Number(pr.dataset.fprint)));
      if (e.target.closest('#nfadd')) { await api('floor_save', { name: $('#nfn').value, prefix: $('#nfp').value, count: Number($('#nfc').value) }); toast('Floor added with its QR codes', 'ok'); draw(); }
    });
    $('#qrs').onclick = e => {
      const b = e.target.closest('[data-regen]'); if (!b) return;
      const r = rows.find(x => x.id === Number(b.dataset.regen)), label = r.kind === 'counter' ? 'Takeaway' : 'Table ' + r.label;
      const dev = UI().dev_contact.replace(/\D/g, ''), waNo = dev.length === 10 ? '91' + dev : dev;
      const ask = `Hello, this is ${ME.cafe}. Please send the developer passcode so I can make a new QR code for ${label}.`;
      const m = modal(`<h2>New QR code for ${esc(label)}</h2><p class="hint">The old printed QR code stops working at once, so print the new one straight away.</p>
        ${isDev() ? '' : `<label>Developer passcode<input id="dpc" type="password" autocomplete="off" inputmode="text"></label>
          <div class="row"><span class="hint">Don't have it?</span>${waNo ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${waNo}?text=${encodeURIComponent(ask)}">${icon('wa')} Request passcode on WhatsApp</a>` : '<span class="hint">Ask your software provider for the developer passcode.</span>'}</div>`}
        <p class="hint" id="dpe" role="alert" style="color:var(--bad);margin:0"></p>
        <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="dgo">Make new QR code</button></div>`);
      $('#dpc', m.el)?.focus();
      $('#dgo', m.el).onclick = async () => {
        $('#dpe', m.el).textContent = '';
        try { await api('table_regen', { id: r.id, passcode: $('#dpc', m.el)?.value || '' }); m.close(); toast('New QR code made. Print it now.', 'ok'); draw(); }
        catch (err) { $('#dpe', m.el).textContent = err.message; }
      };
    };
    const ago2 = x => x < 60 ? 'just now' : x < 3600 ? Math.round(x / 60) + ' min ago' : x < 172800 ? Math.round(x / 3600) + ' h ago' : Math.round(x / 86400) + ' days ago';
    const batt = mv => mv == null || mv === 0 ? '' : mv >= 4500 ? 'USB' : `${Math.max(0, Math.min(100, Math.round((mv - 3300) / 9)))}%`;
    const drawCubes = guard(async () => {
      if (document.activeElement?.matches?.('#cubes select')) return;   // don't redraw while someone is choosing
      const d = await api('cubes'), h = d.hub;
      const hubSt = !h.key ? '<span class="faint">Not set up</span>' : h.seen === null ? '<span class="chip">Waiting for hub</span>' : h.seen < 30 ? '<span class="chip ok">Hub online</span>' : `<span class="chip alert">Hub offline · ${ago2(h.seen)}</span>`;
      const opts = sel => `<option value="">Choose table…</option>${d.tables.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}`;
      $('#cubes').innerHTML = `
        <div class="row between" style="padding:10px 0 14px;border-bottom:1px solid var(--line);flex-wrap:wrap;gap:10px">
          <div><b>Hub</b> ${hubSt}<div class="hint" style="margin-top:6px">Website address for the hub: <code style="user-select:all">${esc(base.replace(/[/]$/, ''))}</code></div>
            ${h.key ? `<div class="hint">Hub key: <code style="user-select:all">${esc(h.key)}</code></div>` : ''}</div>
          <div class="row">${h.key ? `<button class="btn sm" data-copy="${esc(h.key)}">Copy hub key</button><button class="btn sm ghost" id="hubNew">New hub key</button>` : `<button class="btn sm violet" id="hubNew">Set up hub</button>`}</div>
        </div>
        ${d.cubes.length ? `<table><thead><tr><th>Cube</th><th>Table</th><th>Status</th><th>Battery</th><th></th></tr></thead><tbody>${d.cubes.map(c => `<tr ${c.pressed !== null && c.pressed < 20 ? 'style="background:var(--violet-soft)"' : ''}>
          <td><code>${c.mac.slice(-4)}</code>${c.pressed !== null && c.pressed < 20 ? ' <span class="chip new">Pressed now</span>' : ''}</td>
          <td><select data-tab="${c.mac}" style="min-width:130px">${opts(c.table_id)}</select></td>
          <td>${c.seen < 60 ? '<span class="chip ok">Online</span>' : `<span class="chip alert">Offline · ${ago2(c.seen)}</span>`}</td>
          <td class="num">${batt(c.batt)}</td>
          <td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-test="${c.mac}">Flash</button><button class="btn sm danger" data-forget="${c.mac}" aria-label="Forget cube">✕</button></div></td></tr>`).join('')}</tbody></table>`
          : `<p class="muted" style="margin:14px 0 0">${h.key ? 'No cubes yet. Switch on a cube near the hub and it appears here within a few seconds.' : 'Press <b>Set up hub</b> first.'}</p>`}
        <p class="hint">To find which cube is which, press its button: it shows <b>Pressed now</b> here. Then choose its table. The hub needs normal hosting such as Hostinger (free hosts like InfinityFree block devices that aren't web browsers).</p>`;
    });
    let karm = null;
    $('#cubes').onchange = guard(async e => { const sel = e.target.closest('[data-tab]'); if (!sel) return; await api('cube_set', { mac: sel.dataset.tab, table_id: sel.value || null }); toast(sel.value ? 'Cube linked to ' + sel.selectedOptions[0].text : 'Cube unlinked', 'ok'); sel.blur(); drawCubes(); });
    $('#cubes').onclick = guard(async e => {
      const c = e.target.closest('[data-copy]'), t = e.target.closest('[data-test]'), f = e.target.closest('[data-forget]'), hn = e.target.closest('#hubNew');
      if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); toast('Hub key copied', 'ok'); } catch { toast('Select the key and copy it'); } }
      if (t) { await api('cube_set', { mac: t.dataset.test, test: true }); toast('The cube will flash rainbow for about 10 seconds'); }
      if (f) { if (karm !== f.dataset.forget) { karm = f.dataset.forget; f.textContent = 'Sure?'; return; } karm = null; await api('cube_set', { mac: f.dataset.forget, forget: true }); drawCubes(); }
      if (hn) { if (hn.textContent.includes('New') && karm !== 'hub') { karm = 'hub'; hn.textContent = 'Tap again: the old hub stops'; return; } karm = null; await api('hub_key', {}); toast('Hub key ready. Enter it in the hub setup page', 'ok'); drawCubes(); }
    });
    drawCubes(); every(drawCubes, 4000);
    const printQrs = list => { const f = $('#printFrame'), d = f.contentDocument; d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:sans-serif;margin:0}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm;padding:8mm}.q{border:2px solid #2563eb;border-radius:6mm;padding:5mm;text-align:center;break-inside:avoid}.q svg{width:45mm;height:45mm}b{font-size:18px;display:block}i{font-style:normal;color:#2563eb;font-weight:700;display:block}small{color:#555}</style></head><body><div class="g">${list.map(r => `<div class="q"><div>${esc(ME.cafe)}</div>${qrSvg(`${base}menu.php?t=${r.token}`)}<b>${r.kind === 'counter' ? 'Takeaway' : 'Table ' + esc(r.label)}</b>${r.kind === 'table' && fname(r.floor_id) ? `<i>${esc(fname(r.floor_id))}</i>` : ''}<small>Scan to view menu & order</small></div>`).join('')}</div></body></html>`); d.close(); setTimeout(() => framePrint(f), 300); };
    $('#qprint').onclick = () => printQrs([...floors.flatMap(fl => rows.filter(r => r.kind === 'table' && r.floor_id === fl.id)), ...rows.filter(r => r.kind === 'counter')]);
    draw();
  }

  // =========================================================== SETUP
  function setup() {
    (guard(async () => {
      const s = await api('settings'), staff = await api('staff');
      $('#view').innerHTML = `<div class="split">
        <div class="grid">
          <div class="card"><h2>📍 Café location &amp; ordering radius</h2>
            <p class="banner info">Guests can browse the menu anywhere, but QR orders (and waiter / bill requests) are accepted only inside this radius. The server checks it on every order.</p>
            <div class="g2"><label>Latitude<input id="slat" type="number" step="any" value="${s.lat ?? ''}"></label><label>Longitude<input id="slng" type="number" step="any" value="${s.lng ?? ''}"></label></div>
            <div class="row"><button class="btn" id="here">📍 Use my current location</button><button class="btn" id="test">Test from where I am</button></div><p class="hint" id="geomsg">Stand at the café entrance when you use your location.</p>
            <div class="g2"><label>Ordering radius (m)<input id="srad" type="number" min="10" max="50000" value="${s.radius_m}"></label><label>GPS error allowance (m)<input id="stol" type="number" min="0" max="500" value="${s.tolerance_m}"></label>
              <label>Reject fixes less precise than (m)<input id="smax" type="number" min="20" max="10000" value="${s.max_accuracy_m}"></label><label>Kitchen: flag tickets after (min)<input id="slate" type="number" min="1" max="120" value="${s.late_min}"></label></div>
            <label class="check"><input type="checkbox" id="sgeo" ${s.geofence ? 'checked' : ''}> Only accept QR orders within the radius</label></div>
          <div class="card" id="clockGeo"><h2>⏱ Staff clock-in location</h2>
            <p class="banner info">When on, staff can clock in and out only while they are at the café (it uses the café location above). Phones send their GPS position; the server checks it every time.</p>
            <label class="check"><input type="checkbox" id="scgeo" ${s.clock_geo ? 'checked' : ''}> Staff can clock in / out only at the café</label>
            <div class="g2"><label>Clock-in radius (m)<input id="scrad" type="number" min="10" max="5000" value="${s.clock_radius_m}"></label><p class="hint" style="align-self:end;margin:0 0 8px">150 m suits most cafés. The GPS allowance and precision limit above apply too.</p></div>
            <h3 style="margin:6px 0 0;font-size:14px">Trusted café devices</h3>
            <p class="hint" style="margin:0">Counter PCs often can't tell where they are. Trust a device that stays inside the café and staff can clock in on it without a location check.</p>
            <div id="cdevs" class="grid" style="gap:6px">${(s.clock_devices || []).length ? s.clock_devices.map(d => `<div class="row between"><span>🖥 <b>${esc(d.name)}</b> <span class="faint">since ${esc(d.at)}</span></span><button class="btn sm danger" data-cdev="${esc(d.id)}">Remove</button></div>`).join('') : '<span class="faint">No trusted devices.</span>'}</div>
            <div class="row"><button class="btn" id="ctrust" type="button">🖥 Trust this device</button><span class="hint" id="ctrustMsg"></span></div></div>
          <div class="card"><h2>Billing &amp; payments</h2>
            <label class="check"><input type="checkbox" id="sgston" ${s.gst_on !== false ? 'checked' : ''}> Charge GST on bills <span class="hint">(untick if the shop is not GST-registered: bills print without GST and GSTIN)</span></label>
            <div class="g2"><label>Normal GST rate<select id="sgst">${[...new Set([0, 5, 12, 18, 28, Number(s.gst)])].sort((a, b) => a - b).map(r => `<option value="${r}" ${Number(s.gst) === r ? 'selected' : ''}>${r === 0 ? '0% (no GST)' : r + '%'}</option>`).join('')}</select></label><label>Menu prices are<select id="smode"><option value="exclusive" ${s.gst_mode === 'exclusive' ? 'selected' : ''}>before GST (GST added)</option><option value="inclusive" ${s.gst_mode === 'inclusive' ? 'selected' : ''}>including GST</option></select></label>
              <label>UPI ID (for payment QR)<input id="supi" value="${esc(s.upi_id)}" placeholder="yourcafe@okaxis"></label><label>Loyalty points per ₹100<input id="sloy" type="number" min="0" max="100" value="${s.loyalty_per_100}"></label>
              <label>GSTIN (printed on bill)<input id="sgstin" maxlength="20" value="${esc(s.gstin)}"></label><label>Phone (printed on bill)<input id="sphone" maxlength="20" value="${esc(s.phone)}"></label></div>
            <label>Address (printed on bill)<input id="saddr" maxlength="200" value="${esc(s.address)}"></label><label>Bill footer<input id="sfoot" maxlength="120" value="${esc(s.bill_footer)}"></label>
            <h3 style="margin:6px 0 0;font-size:14px">Parcel charge (packing)</h3>
            ${(() => { const p = s.parcel || {}, k = p.kinds || ['takeaway']; return `<label class="row" style="grid-auto-flow:column;justify-content:start;gap:8px"><input type="checkbox" id="spOn" ${p.on ? 'checked' : ''}> Add a parcel charge to takeaway bills</label>
            <div class="g2"><label>Charge (${esc(ME.currency || '₹')})<input id="spAmt" type="number" min="0" max="1000" step="any" value="${p.amount ?? 10}"></label><label>Charged<select id="spMode"><option value="bill" ${p.mode !== 'item' ? 'selected' : ''}>Once per bill</option><option value="item" ${p.mode === 'item' ? 'selected' : ''}>Per item (× quantity)</option></select></label></div>
            <div class="g2"><label>Name on the bill<input id="spLbl" maxlength="30" value="${esc(p.label || 'Parcel charge')}"></label><div><div class="hint">Charge it on</div><div class="row" style="gap:12px">${[['takeaway', 'Takeaway'], ['delivery', 'Delivery'], ['quick', 'Quick bills'], ['online', 'Online (Swiggy …)']].map(([v, l]) => `<label class="row" style="grid-auto-flow:column;gap:4px;font-weight:500"><input type="checkbox" data-pk="${v}" ${k.includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div></div>
            <p class="hint" style="margin:0">GST is added at the bill's normal rate. It never goes to the kitchen. On the Billing screen every bill has a 📦 Parcel charge box: type the amount and a description for that bill (0 = no charge, e.g. the customer brought their own box), even when the automatic charge is off. Leave it empty to use the amount set here.</p>`; })()}
            <h3 style="margin:6px 0 0;font-size:14px">⚡ Quick billing</h3>
            ${(() => { const qb = s.quick_bill || { on: true, roles: ['admin', 'cashier', 'waiter'] }; return `<label class="row" style="grid-auto-flow:column;justify-content:start;gap:8px"><input type="checkbox" id="sqOn" ${qb.on !== false ? 'checked' : ''}> Quick bill on the Billing screen (no kitchen ticket: add items, take payment, print)</label>
            <div><div class="hint">Staff who can use it</div><div class="row" style="gap:14px">${[['admin', 'Admin'], ['cashier', 'Cashier'], ['waiter', 'Waiter']].map(([k, l]) => `<label class="check"><input type="checkbox" data-qr="${k}" ${(qb.roles || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
            <p class="hint" style="margin:0">A waiter with quick billing can take the payment for a quick bill. Discounts above their limit still need a manager.</p>`; })()}
            <h3 style="margin:6px 0 0;font-size:14px">Invoice numbers</h3>
            <div class="g2"><label>Invoice prefix<input id="sinv" maxlength="12" value="${esc(s.inv_prefix ?? 'INV')}" placeholder="INV"></label><label>Financial year starts in<select id="sfy">${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((mn, i) => `<option value="${i + 1}" ${Number(s.fy_start ?? 4) === i + 1 ? 'selected' : ''}>${mn}</option>`).join('')}</select></label></div>
            <p class="hint" style="margin:0">Every paid bill gets the next number of the financial year, with no gaps: <b id="invEx"></b>. Numbering starts again at 00001 each new year.</p>
            <label>Owner's WhatsApp (for the day summary)<input id="sowa" inputmode="tel" maxlength="14" value="${esc(s.owner_wa || '')}" placeholder="10-digit number"></label>
            <h3 style="margin:6px 0 0;font-size:14px">Online orders (Swiggy, Zomato …)</h3>
            <div id="aggs" class="grid" style="gap:6px">${[...(s.aggregators || []), { name: '', commission: '' }].map((a, i) => `<div class="g2"><input data-agn="${i}" maxlength="20" value="${esc(a.name)}" placeholder="Platform name"><input data-agc="${i}" type="number" min="0" max="60" step="0.5" value="${a.commission}" placeholder="Commission %"></div>`).join('')}</div>
            <p class="hint" style="margin:0">Staff take these orders in POS with <b>🛵 Online</b> and the platform's order ID. Reports show each platform's sales, its commission and what reaches you. (Orders are typed in from the partner app: an automatic link needs the platform's partner approval.)</p>
            <h3 style="margin:6px 0 0;font-size:14px">Discount limits</h3>
            <div class="g2"><label>Cashier may give up to (%)<input id="sdc" type="number" min="0" max="100" value="${s.disc_limits?.cashier ?? 10}"></label><label>Waiter may give up to (%)<input id="sdw" type="number" min="0" max="100" value="${s.disc_limits?.waiter ?? 0}"></label></div>
            <p class="hint" style="margin:0">A bigger discount needs an Admin to type their username and password on that screen. Every approval is in the Audit log.</p>
            <p class="hint">Dishes with a different GST (for example 18% on packaged items) can be set in <b>Menu → Edit dish → GST for this dish</b>. You can also change the GST for one bill in POS.</p>
            <p class="hint">UPI payments go straight to your bank: no payment-gateway fees. The guest scans the QR with any UPI app, and you confirm when it arrives.</p></div>
        </div>
        <div class="grid">
          ${inApp() ? '' : `<a class="card" href="#apps" style="text-decoration:none;color:inherit"><div class="card-h"><h2>Download app</h2><span class="chip new">Windows · Android</span></div><div class="row between"><span class="hint">Install PIXBN on counter PCs and waiter phones as an app.</span><span class="btn sm">Open →</span></div></a>`}
          <a class="card" href="#subscription" style="text-decoration:none;color:inherit"><div class="card-h"><h2>Subscription</h2><span class="chip ${['active'].includes(ME.license.status) ? 'ok' : ME.license.status === 'trial' ? 'new' : 'alert'}">${esc(ME.license.plan)}</span></div><div class="row between"><span>${esc(licText(ME.license))}</span><span class="btn sm">Manage →</span></div></a>
          <div class="card"><h2>Guest QR menu page</h2>
            <div class="row"><span class="pic lg" style="background:#fff">${s.logo_url ? `<img src="${esc(s.logo_url)}" alt="Logo" style="object-fit:contain">` : '<span class="faint" style="display:grid;place-items:center;height:100%;font-size:12px">No logo</span>'}</span><label class="grow">Café logo<input type="file" id="slogo" accept="image/jpeg,image/png,image/webp"></label></div>
            <label>Café name<input id="sname" maxlength="80" value="${esc(s.cafe_name)}"></label>
            <div class="g2"><label>Big title<input id="stitle" maxlength="40" value="${esc(s.title)}"></label><label>Accent colour<input id="saccent" type="color" value="${esc(s.accent)}"></label></div>
            <label>Welcome line ({cafe} = café name)<input id="swel" maxlength="120" value="${esc(s.welcome)}"></label><label>Tagline<input id="stag" maxlength="200" value="${esc(s.tagline)}"></label>
            <label>Instagram handle (optional)<input id="sig" maxlength="60" value="${esc(s.instagram)}"></label></div>
          <div class="card"><h2>Staff logins</h2><div class="tbl"><table><tbody>${staff.map(u => `<tr><td><b>${esc(u.name)}</b><div class="faint">@${esc(u.username)}</div></td><td><span class="chip">${esc(u.role)}</span>${Number(u.has_pin) ? ' <span class="chip ok">PIN</span>' : ''}${Number(u.active) ? '' : ' <span class="chip alert">disabled</span>'}</td><td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-u="${u.id}">Edit</button>${u.id != ME.user.id ? `<button class="btn sm danger" data-udel="${u.id}">Remove</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>
            <form class="grid" id="uf" style="gap:10px"><input type="hidden" id="uid"><div class="g2"><label>Name<input id="uname" required maxlength="100"></label><label>Username<input id="uuser" maxlength="40" autocomplete="off"></label>
              <label>Role<select id="urole"><option value="cashier">Cashier (billing, payments, tables, kitchen, sales)</option><option value="waiter">Waiter (take orders, confirm QR orders, tables)</option><option value="kitchen">Kitchen only</option><option value="helper">Helper (no sign-in: only clocks in and out with a PIN)</option><option value="admin">Admin (everything)</option>${isDev() || !ME.dev_exists ? '<option value="developer">Developer (software provider: customise the app)</option>' : ''}</select></label><label>Password<input id="upass" type="password" autocomplete="new-password" placeholder="8+ characters"></label></div>
              <div class="g2"><label>Clock-in PIN<input id="upin" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" placeholder="4–6 digits"></label><p class="hint" style="align-self:end;margin:0 0 8px">Staff type this PIN on <b>Clock in/out</b> to start and end their shift. Helpers don't need a username or password.</p></div>
              <label class="check" id="uactiveRow" hidden><input type="checkbox" id="uactive" checked> Account active</label>
              <div class="row"><button class="btn violet" id="usave">Add staff login</button><button class="btn" type="button" id="ucancel" hidden>Cancel</button></div></form>
              ${!ME.dev_exists ? '<p class="hint">For your software provider: add one login with the role <b>Developer</b> to unlock the Customize screen and the QR passcode. Once it exists, only the developer can see or change it.</p>' : ''}</div>
        </div></div>
        <div class="row" style="position:sticky;bottom:14px;margin-top:14px"><button class="btn primary lg" id="ssave">Save setup</button></div>`;
      const pos2 = () => new Promise((res, rej) => { if (!navigator.geolocation) return rej(new Error('This browser cannot share location.')); bestFix().then(res, e => rej(new Error(e.code === 1 ? 'Location permission denied. Allow it for this site (needs https).' : 'Could not get your location.'))); });
      $('#here').onclick = async () => { $('#geomsg').textContent = 'Getting your location (up to 15 s while GPS locks on)…'; try { const p = await pos2(); $('#slat').value = p.lat.toFixed(6); $('#slng').value = p.lng.toFixed(6); $('#geomsg').textContent = `Filled in (±${Math.round(p.accuracy)} m). Press Save setup.`; } catch (e) { $('#geomsg').textContent = e.message; } };
      $('#test').onclick = async () => { $('#geomsg').textContent = 'Checking… (up to 15 s while GPS locks on)'; try { const r = await api('geofence_test', await pos2()); $('#geomsg').textContent = r.allowed ? `✅ An order from here would be accepted${r.distance_m != null ? ` (${r.distance_m} m away)` : ''}.` : `🚫 Blocked: ${r.reason}`; } catch (e) { $('#geomsg').textContent = e.message; } };
      const myDev = (() => { try { return localStorage.getItem('pb_clock_dev_id') || ''; } catch { return ''; } })();
      if (myDev && (s.clock_devices || []).some(d => d.id === myDev)) { $('#ctrust').disabled = true; $('#ctrustMsg').textContent = '✓ This device is trusted.'; }
      $('#ctrust').onclick = guard(async () => {
        const name = prompt('Name this device (e.g. "Counter PC")', 'Counter PC'); if (name === null) return;
        const r = await api('clock_trust', { name });
        try { localStorage.setItem('pb_clock_dev', r.token); localStorage.setItem('pb_clock_dev_id', r.id); } catch { toast('This browser cannot store the device key (private window?).', 'bad'); }
        toast('This device is trusted for clock-in', 'ok'); setup();
      });
      $$('[data-cdev]').forEach(b => b.onclick = guard(async () => { if (!confirm('Stop trusting this device for clock-in?')) return; await api('clock_untrust', { id: b.dataset.cdev });
        try { if (localStorage.getItem('pb_clock_dev_id') === b.dataset.cdev) { localStorage.removeItem('pb_clock_dev'); localStorage.removeItem('pb_clock_dev_id'); } } catch {} setup(); }));
      const invEx = () => { const p = $('#sinv').value.trim().toUpperCase(); $('#invEx').textContent = (p ? p + '/' : '') + (ME.fy || '26-27') + '/00001'; };
      $('#sinv').oninput = invEx; invEx();
      $('#slogo').onchange = guard(async () => { const f = $('#slogo').files[0]; if (!f) return; const fd = new FormData(); fd.append('logo', f); await api('logo', null, { form: fd }); toast('Logo saved', 'ok'); ME = await api('me'); setup(); });
      $('#ssave').onclick = guard(async () => {
        await api('settings_save', { lat: $('#slat').value, lng: $('#slng').value, radius_m: $('#srad').value, tolerance_m: $('#stol').value, max_accuracy_m: $('#smax').value, late_min: $('#slate').value, geofence: $('#sgeo').checked, clock_geo: $('#scgeo').checked, clock_radius_m: $('#scrad').value,
          gst: $('#sgst').value, gst_on: $('#sgston').checked, gst_mode: $('#smode').value, upi_id: $('#supi').value, loyalty_per_100: $('#sloy').value, gstin: $('#sgstin').value, phone: $('#sphone').value, address: $('#saddr').value, bill_footer: $('#sfoot').value,
          aggregators: $$('[data-agn]').map(x => ({ name: x.value.trim(), commission: Number($(`[data-agc="${x.dataset.agn}"]`).value) || 0 })).filter(a => a.name),
          quick_bill: { on: $('#sqOn').checked, roles: $$('[data-qr]').filter(x => x.checked).map(x => x.dataset.qr) },
          parcel: { on: $('#spOn').checked, amount: Number($('#spAmt').value) || 0, mode: $('#spMode').value, label: $('#spLbl').value, kinds: $$('[data-pk]').filter(x => x.checked).map(x => x.dataset.pk) },
          inv_prefix: $('#sinv').value, owner_wa: $('#sowa').value, fy_start: Number($('#sfy').value), disc_limits: { cashier: Number($('#sdc').value), waiter: Number($('#sdw').value) },
          cafe_name: $('#sname').value, title: $('#stitle').value, accent: $('#saccent').value, welcome: $('#swel').value, tagline: $('#stag').value, instagram: $('#sig').value });
        ME = await api('me'); $('#cafeName').textContent = ME.cafe; toast('Setup saved', 'ok');
      });
      const ureset = () => { $('#uf').reset(); $('#upin').placeholder = '4–6 digits'; $('#uid').value = ''; $('#uuser').disabled = false; $('#usave').textContent = 'Add staff login'; $('#ucancel').hidden = true; $('#uactiveRow').hidden = true; };
      $$('[data-u]').forEach(b => b.onclick = () => { const u = staff.find(x => x.id == b.dataset.u); $('#uid').value = u.id; $('#uname').value = u.name; $('#uuser').value = u.username; $('#uuser').disabled = true; $('#urole').value = u.role; $('#upass').value = ''; $('#upass').placeholder = 'Leave blank to keep'; $('#upin').value = ''; $('#upin').placeholder = Number(u.has_pin) ? 'PIN set · type a new one to change' : '4–6 digits'; $('#uactive').checked = !!Number(u.active); $('#uactiveRow').hidden = false; $('#usave').textContent = 'Save login'; $('#ucancel').hidden = false; });
      $('#ucancel').onclick = ureset;
      let uArm = null;
      $$('[data-udel]').forEach(b => b.onclick = guard(async () => { const u = staff.find(x => x.id == b.dataset.udel);
        if (uArm !== b.dataset.udel) { uArm = b.dataset.udel; b.textContent = `Remove ${u.name}?`; return; }
        await api('staff_delete', { id: Number(b.dataset.udel) }); toast(`${u.name}'s login removed. Their past bills are kept.`, 'ok'); setup(); }));
      $('#uf').onsubmit = guard(async e => { e.preventDefault(); await api('staff_save', { id: Number($('#uid').value) || null, name: $('#uname').value, username: $('#uuser').value, role: $('#urole').value, password: $('#upass').value, pin: $('#upin').value, active: $('#uactive').checked }); toast('Staff login saved', 'ok'); setup(); });
    }))();
  }

  // =========================================================== PRINTER SETUP (this device)
  function printers() {
    const v = prn(), canUsb = !!navigator.usb || appUsb(), canSerial = !!navigator.serial, canBt = !!navigator.bluetooth || appBt(), admin = ME.areas.includes('setup');
    let canShare = !!ME.print_shared && !isStation();
    const sample = { number: 128, created_at: new Date().toISOString(), kind: 'dine_in', table: 'T4', customer: 'Test print', phone: '', paid: false, kot: 1, discount: 0, note: 'Printer test',
      items: [{ name: 'Cappuccino', qty: 2, price: 160, kot: 1, note: 'less sugar' }, { name: 'Paneer tikka wrap', qty: 1, price: 199, kot: 1 }], payments: [] };
    { const c = calcLines(sample.items, 0); Object.assign(sample, { sub: c.sub, tax: c.tax, total: c.total, gst_info: c.by }); }
    let usbList = [], serialList = [], CATS = [];
    const cfgOf = k => k[0] === 'x' ? v.extra[Number(k.slice(1))] : v[k];
    const devName = d => d ? (d.name || `USB device ${d.vendorId?.toString(16)}:${d.productId?.toString(16)}`) : '';
    const box = kind => { const c = cfgOf(kind), x = kind[0] === 'x', title = kind === 'bill' ? 'Bill printer' : x ? `KOT printer: ${esc(c.name)}` : v.extra.length ? 'Main KOT printer (all other items)' : 'KOT printer (kitchen tickets)';
      const devs = c.mode === 'usb' ? usbList : serialList;
      return `<div class="card" data-pk="${kind}"><div class="card-h"><h2>${title}</h2><span class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-ptest="${kind}">${icon('print')} Print test</button>${x ? '<button class="btn sm danger" data-pxdel="1">Remove</button>' : ''}</span></div>
        ${x ? `<label>Section name<input data-pf="name" maxlength="30" value="${esc(c.name)}" placeholder="e.g. Bar, Cold drinks, Hot drinks"></label>
          <div><div class="hint" style="margin-bottom:6px">Menu categories printed here</div><div class="row" style="gap:6px">${CATS.map(ct => `<label class="chipck"><input type="checkbox" data-pcat="${esc(ct)}" ${(c.cats || []).includes(ct) ? 'checked' : ''}> ${esc(ct)}</label>`).join('') || '<span class="faint">Add dishes with categories in Menu first.</span>'}</div></div>` : ''}
        <div class="row" style="gap:8px;align-items:flex-end"><label class="grow">Default printer<select data-puse="1"><option value="">${c.mode === 'shared' ? 'Café printer (shared)' : 'Set up here (below)'}</option>${v.lib.map(L => `<option value="${esc(L.id)}" ${c.use === L.id ? 'selected' : ''}>${esc(L.name)} · ${PM_NAME[L.mode] || L.mode}</option>`).join('')}</select></label>
          ${c.mode !== 'browser' && c.mode !== 'shared' && !c.use ? '<button class="btn sm" data-psave="1">Save as printer</button>' : ''}</div>
        <div class="seg" role="group" aria-label="How to print">${[...(canShare && !x ? [['shared', 'Café printer']] : []), ['browser', 'Browser print'], ['usb', 'USB direct'], ['wifi', 'Network (LAN / Wi-Fi)'], ['bt', 'Bluetooth'], ['serial', 'USB serial']].map(([k, l]) => `<button data-pm="${k}" class="${c.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${c.mode === 'shared' ? `<p class="hint" style="margin:0">Prints on the café's ${kind === 'bill' ? 'bill' : 'kitchen'} printer${ME.print_shared[kind].mode === 'wifi' ? ' (Wi-Fi)' : ` connected to <b>${esc(stationName())}</b>. Keep PIXBN open on ${esc(stationName())}`}. Nothing to set up on this device.${kind === 'kot' && ME.print_shared.extra.length ? ` Items for ${ME.print_shared.extra.map(e => esc(e.name)).join(', ')} go to their own printers.` : ''}</p>` : c.mode === 'browser' ? `<p class="hint" style="margin:0">Uses the computer's print dialog with the installed printer driver. The bill layout comes from Customize. Works on every browser and printer.</p>` : `
          ${c.mode === 'wifi' ? `<label>Printer's network address<input data-pf="ip" value="${esc(c.ip || '')}" placeholder="192.168.1.50:9100" inputmode="decimal" autocomplete="off"></label>
            <p class="hint" style="margin:0">Hold the printer's FEED button while switching it on to print its self-test page: it shows the IP address. Port is usually 9100. Works for printers on a LAN cable or Wi-Fi. ${window.PixberryApp && window.PixberryApp.netPrint ? '<b>In this Android app, tickets go straight to the printer: no print agent needed.</b>' : 'From a browser, a print agent in the café sends the tickets (see below). In the PIXBN Android app, no agent is needed.'}</p>`
          : (c.mode === 'usb' ? canUsb : c.mode === 'bt' ? canBt : canSerial) ? `${c.mode === 'bt' ? `<p class="hint" style="margin:0">${appBt() ? 'First pair the printer in Android <b>Settings → Bluetooth</b> (PIN is often 0000 or 1234), then press Connect printer and pick it.' : 'For Bluetooth LE (BLE) thermal printers. Switch the printer on, press Connect printer and pick it. After the page reloads, press Connect once more. Classic Bluetooth printers work in the PIXBN Android app.'}</p>` : ''}<div class="row"><span class="grow"><b>${cdev(c) ? esc(devName(c.dev)) : 'No printer chosen'}</b>${cdev(c) && c.mode === 'bt' ? (appBt() || btDevs[c.dev.id] ? ' <span class="chip ok">Ready</span>' : ' <span class="chip alert">Press Connect after reload</span>') : cdev(c) ? (devs.some(d => devKey(d) === devKey(c.dev)) ? ' <span class="chip ok">Allowed</span>' : ' <span class="chip alert">Not plugged in / not allowed</span>') : ''}</span>
            <button class="btn sm violet" data-pconn="1">${cdev(c) ? 'Change printer' : 'Connect printer'}</button></div>` : c.mode === 'bt' && window.PixberryApp && !appBt() ? `<div class="banner warn" style="margin:0;display:grid;gap:8px"><b>Update the PIXBN app on this device to print by Bluetooth.</b>
            <span>This tablet has an older PIXBN app without Bluetooth printing. Download the new app (4.4 or later), then: open <b>Settings → Apps → PIXBN → Uninstall</b>, open <b>Downloads → PIXBN.apk</b> to install it, and sign in again. Then set up the printer here once more (uninstalling clears this device's printer settings).</span>
            <span><a class="btn sm violet" href="PIXBN.apk" download="PIXBN.apk">${icon('import')} Download new PIXBN app</a></span></div>`
          : `<p class="banner warn" style="margin:0">${c.mode === 'bt' ? 'Bluetooth printing needs Chrome or Edge (Android, Windows, Mac), or the PIXBN Android app. In the Windows app, pair the printer in Windows Settings and use Browser print.' : c.mode === 'usb' ? 'Direct USB needs Chrome or Edge, or the PIXBN Android app (update it from Setup → Download app).' : 'USB serial needs Chrome or Edge on a computer.'}</p>`}
          ${c.mode === 'serial' ? `<label>Speed (baud)<select data-pf="baud">${[9600, 19200, 38400, 57600, 115200].map(b => `<option ${Number(c.baud) === b ? 'selected' : ''}>${b}</option>`).join('')}</select></label>` : ''}
          <div class="g2"><label>Paper<select data-pf="cols"><option value="32" ${Number(c.cols) === 32 ? 'selected' : ''}>58 mm (32 letters a line)</option><option value="42" ${Number(c.cols) === 42 ? 'selected' : ''}>80 mm small font (42)</option><option value="48" ${Number(c.cols) === 48 ? 'selected' : ''}>80 mm (48 letters a line)</option></select></label>
            <label>Copies<select data-pf="copies">${[1, 2, 3].map(n => `<option ${Number(c.copies) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            <label>Rupee sign prints as<select data-pf="rupee">${['Rs.', 'Rs', 'INR', ''].map(r => `<option value="${r}" ${c.rupee === r ? 'selected' : ''}>${r || '(nothing)'}</option>`).join('')}</select></label></div>
          <label class="check"><input type="checkbox" data-pc2="cut" ${c.cut ? 'checked' : ''}> Cut the paper after printing</label>
          ${kind === 'bill' ? `<label class="check"><input type="checkbox" data-pc2="drawer" ${c.drawer ? 'checked' : ''}> Open the cash drawer when a paid bill prints</label>
            <label class="check"><input type="checkbox" data-pc2="qr" ${c.qr ? 'checked' : ''}> Print the UPI pay QR on unpaid bills</label>` : `<label class="check"><input type="checkbox" data-pc2="big" ${c.big ? 'checked' : ''}> Big item text (easy to read in the kitchen)</label>`}`}
      </div>`; };
    const usedBy = id => [['bill', 'Bill'], ['kot', 'KOT'], ...v.extra.map((e, i) => ['x' + i, e.name])].filter(([k]) => cfgOf(k).use === id).map(([, l]) => l);
    const libCard = () => `<div class="card"><div class="card-h"><div><h2>My printers</h2><p class="hint" style="margin:0">Save each printer once (USB direct, network, USB serial or Bluetooth), then pick it as the <b>Default printer</b> for the bill, the KOT or a food section. Changing a saved printer updates everywhere it is used.</p></div></div>
      ${v.lib.length ? `<div class="tbl"><table><tbody>${v.lib.map(L => { const u = usedBy(L.id); return `<tr><td><b>${esc(L.name)}</b></td><td class="muted">${PM_NAME[L.mode] || L.mode}${L.mode === 'wifi' ? ' · ' + esc(L.ip || '') : L.dev ? ' · ' + esc(devName(L.dev)) : ''}</td>
        <td>${u.length ? u.map(x => `<span class="chip ok">Default: ${esc(x)}</span>`).join(' ') : '<span class="faint">Not used</span>'}</td><td class="r"><button class="btn sm ghost" data-plren="${esc(L.id)}">Rename</button> <button class="btn sm danger" data-pldel="${esc(L.id)}">Remove</button></td></tr>`; }).join('')}</tbody></table></div>`
        : '<p class="hint" style="margin:0">No saved printers yet. Set up a printer in the Bill or KOT card below and press <b>Save as printer</b>.</p>'}</div>`;
    const draw = () => {
      canShare = !!ME.print_shared && !isStation();
      const sh = ME.print_shared, here = isStation();
      $('#view').innerHTML = `<div class="grid"><p class="banner info">These settings are saved on <b>this computer or tablet only</b>, so each counter and the kitchen can use its own printer.</p>
        <div class="card" id="shareCard"><div class="card-h"><div><h2>Café printers for all staff</h2><p class="hint" style="margin:0">Let every waiter's phone, tablet and PC print KOTs and bills on the café printers, without setting up a printer on each device.</p></div>${sh ? '<span class="chip" id="stSt">Checking…</span>' : ''}</div>
          ${!sh ? (admin ? `<p class="hint" style="margin:0">Set up the printers on this counter computer first (below) and press <b>Print test</b>. Then share them: all staff devices print here. Keep PIXBN open on this computer during service.</p>
              <div class="row"><label class="grow">Name of this device<input id="stName" maxlength="40" placeholder="e.g. Counter PC" value="Counter PC"></label><button class="btn violet" id="shOn">${icon('print')} Share this device's printers with all staff</button></div>`
            : '<p class="hint" style="margin:0">Not set up yet. Ask the admin to share the counter printers from Printer setup on the counter computer.</p>')
          : here ? `<p class="banner ok" style="margin:0"><b>This device is the café print station (${esc(sh.station_name)}).</b> Tickets from all staff devices print on the printers set below. Keep PIXBN open here (any screen).</p>
              ${admin ? `<div class="row"><button class="btn violet" id="shUpd">Share my printer changes</button><button class="btn danger" id="shOff">Stop sharing</button></div><p class="hint" style="margin:0">After changing a printer below, press <b>Share my printer changes</b> so other devices know about new Wi-Fi addresses or food sections.</p>` : ''}`
          : `<p class="hint" style="margin:0">The café printers are on <b>${esc(sh.station_name)}</b>. Choose <b>Café printer</b> for the bill and KOT below to print there from this device.</p>
              ${admin ? `<div class="row"><button class="btn" id="shMove">Make this device the print station</button><button class="btn danger" id="shOff">Stop sharing</button></div>` : ''}`}</div>
        ${libCard()}
        <div class="g2">${box('bill')}${box('kot')}</div>
        ${v.kot.mode === 'shared' ? '' : `<div class="card"><div class="card-h"><div><h2>More KOT printers by food section</h2><p class="hint" style="margin:0">e.g. food to the kitchen printer, cold drinks to printer B, hot drinks to printer C. Each section gets only its own items; everything else goes to the main KOT printer.</p></div><button class="btn violet" id="pxadd">${icon('plus')} Add KOT printer</button></div></div>
        ${v.extra.length ? `<div class="g2">${v.extra.map((_, i) => box('x' + i)).join('')}</div>` : ''}`}
        <div class="card"><h2>Automatic printing on this device</h2>
          <label class="check"><input type="checkbox" data-pa="kot" ${v.auto.kot ? 'checked' : ''}> Print the KOT when staff send items to the kitchen from POS here</label>
          <label class="check"><input type="checkbox" data-pa="kot_confirm" ${v.auto.kot_confirm ? 'checked' : ''}> Print the KOT when a QR order is confirmed here</label>
          <label class="check"><input type="checkbox" data-pa="kot_incoming" ${v.auto.kot_incoming ? 'checked' : ''}> Print every new KOT that reaches this kitchen screen (use on the kitchen computer; keep the Kitchen screen open)</label>
          <label class="check"><input type="checkbox" data-pa="bill" ${v.auto.bill ? 'checked' : ''}> Print the bill as soon as it is paid</label>
          <p class="hint" style="margin:0">Use only one way for KOTs, or the kitchen gets two copies.</p></div>
        <div class="card"><div class="card-h"><h2>Weighing scale</h2><span class="chip ${SCALE.port ? 'ok' : ''}" id="scSt">${SCALE.port ? 'Connected' : 'Not connected'}</span></div>
          <p class="hint" style="margin:0">For dishes sold by weight (Menu → Edit dish → Sold by weight). Plug the scale's USB / serial cable into this PC and connect it here (Chrome or Edge). Without a scale, staff type the weight.</p>
          <div class="g2"><label>Speed (baud)<select id="scBaud">${[2400, 4800, 9600, 19200, 38400, 115200].map(x => `<option ${Number(scaleCfg().baud) === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
            <label>Weight is sent<select id="scAsk">${[['', 'all the time (most scales)'], ['W', 'when asked with W'], ['P', 'when asked with P'], ['ENQ', 'when asked with ENQ']].map(([k, l]) => `<option value="${k}" ${scaleCfg().ask === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <div class="row"><button class="btn violet" id="scConn" ${navigator.serial ? '' : 'disabled'}>Connect scale</button><span class="scale-read sm"><span id="scKg">${SCALE.kg != null ? SCALE.kg.toFixed(3) : '—'}</span> kg</span></div></div>
        ${v.bill.mode === 'wifi' || v.kot.mode === 'wifi' || v.extra.some(e => e.mode === 'wifi') ? `<div class="card" id="agentCard"><h2>Wi-Fi print agent</h2><p class="hint" style="margin:0">Loading…</p></div>` : ''}
        <div class="card"><h2>Help</h2><div class="hint" style="display:grid;gap:8px">
          <div><b>Browser print:</b> install the printer's driver, and set its paper size to 58 or 80 mm in the printer settings. To skip the print dialog on Windows, open Chrome from a shortcut ending with <code>--kiosk-printing</code>.</div>
          <div><b>USB direct (fastest, no dialog):</b> for ESC/POS thermal printers (most 58/80 mm receipt printers). Plug the printer in, press <b>Connect printer</b> and pick it. Works on Android tablets with a USB-OTG cable. Needs the site on https.</div>
          <div><b>Windows says the printer is busy / can't be claimed?</b> Windows' own driver is holding it. Either use Browser print, or switch that printer to the WinUSB driver with the free tool Zadig (then only the browser uses it).</div>
          <div><b>USB serial (COM):</b> for printers that appear as a COM port (CH340 / Prolific cables). Pick the port and the speed printed on the printer's self-test page (often 9600 or 115200).</div>
          <div><b>Wi-Fi printer:</b> works from any phone, tablet or PC. A browser can't reach a network printer by itself, so one small helper in the café sends the tickets: the <b>PIXBN hub</b> (if you use table cubes) or the free <b>Windows print bridge</b> on the counter PC. Both need your PIXBN site on normal paid hosting.</div>
          <div><b>Bluetooth printers:</b> choose <b>Bluetooth</b>. In the PIXBN Android app, pair the printer in Android Settings → Bluetooth first, then Connect printer: works with almost every 58/80 mm Bluetooth thermal printer. In Chrome or Edge, Bluetooth LE (BLE) printers connect directly. On Windows you can also pair the printer in Windows and use Browser print.</div></div></div></div>`;
      if ($('#agentCard')) drawAgent();
      if ($('#stSt')) drawStation();
      $('#scBaud').onchange = $('#scAsk').onchange = () => store.set('pb.scale', { ...scaleCfg(), baud: Number($('#scBaud').value), ask: $('#scAsk').value });
      $('#scConn').onclick = guard(async () => { if (await scaleConnect(true)) { $('#scSt').textContent = 'Connected'; $('#scSt').className = 'chip ok'; toast('Scale connected', 'ok'); } });
      const scLive = kg => { if (!$('#scKg')) return SCALE.subs.delete(scLive); $('#scKg').textContent = kg.toFixed(3); }; SCALE.subs.add(scLive);
    };
    const drawStation = guard(async () => {
      const st = await api('print_status'), el = $('#stSt'); if (!el) return;
      const on = isStation() || (st.station_seen !== null && st.station_seen < 20);
      el.className = 'chip ' + (on ? 'ok' : 'alert'); el.textContent = on ? 'Print station online' : 'Print station offline';
    });
    const share = async body => { const r = await api('print_shared_save', body); ME.print_shared = r.print_shared;
      store.set('pb.station', r.print_shared ? r.print_shared.station : ''); return r; };
    const shareBody = extra => ({ on: true, bill: v.bill, kot: v.kot, extra: v.extra, station_name: ($('#stName') && $('#stName').value.trim()) || (ME.print_shared && ME.print_shared.station_name) || 'Counter PC', ...extra });
    const drawAgent = guard(async () => {
      const st = await api('print_status');
      const key = admin ? await api('print_key') : null, el = $('#agentCard'); if (!el) return;
      const on = st.agent_seen !== null && st.agent_seen < 30;
      el.innerHTML = `<div class="card-h"><h2>Wi-Fi print agent</h2>${on ? '<span class="chip ok">Agent online</span>' : `<span class="chip alert">${st.agent_seen === null ? 'No agent yet' : 'Agent offline'}</span>`}</div>
        <p class="hint" style="margin:0">The agent runs inside the café, collects tickets from PIXBN and sends them to the Wi-Fi printer. Use one of these:</p>
        <div class="g2"><div class="card flat" style="gap:6px"><b>PIXBN hub (ESP32 or ESP8266)</b><span class="hint">If you have the table-cube hub, update it with the latest hub program. It prints automatically using its hub key${key?.hub_key_set ? ' (set ✓)' : ''}.</span></div>
          <div class="card flat" style="gap:6px"><b>Windows print bridge</b><span class="hint">On a PC that stays on in the café: download both files into one folder and double-click <b>pixberry-print-bridge.bat</b>. Enter the website address and the print key once.</span>
            <div class="row"><a class="btn sm" href="pixberry-print-bridge.bat" download>${icon('import')} .bat</a><a class="btn sm" href="pixberry-print-bridge.ps1" download>${icon('import')} .ps1</a></div></div></div>
        ${admin ? `<div class="row"><span class="hint">Print key:</span>${key.key ? `<code style="user-select:all">${esc(key.key)}</code><button class="btn sm" data-copykey="${esc(key.key)}">Copy</button><button class="btn sm ghost" id="pkNew">New key</button>` : '<button class="btn sm violet" id="pkNew">Make a print key</button>'}</div>`
          : '<p class="hint" style="margin:0">Ask the admin for the print key.</p>'}
        ${st.recent.length ? `<div class="tbl"><table><tbody>${st.recent.map(j => `<tr><td>${esc(j.label || 'Ticket')}</td><td class="muted">${esc(j.printer)}</td><td>${j.status === 'done' ? '<span class="chip ok">Printed</span>' : j.status === 'failed' ? `<span class="chip alert">Failed${j.error ? ': ' + esc(j.error) : ''}</span>` : j.status === 'expired' ? '<span class="chip">Expired</span>' : '<span class="chip new">Waiting</span>'}</td><td class="r muted">${j.ago < 60 ? 'just now' : Math.round(j.ago / 60) + ' min ago'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    });
    const refresh = async () => { try { usbList = appUsb() ? JSON.parse(window.PixberryApp.usbList()).map(d => ({ ...d, serialNumber: '' })) : navigator.usb ? (await navigator.usb.getDevices()).map(d => ({ vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber || '', name: d.productName || '' })) : []; } catch { usbList = []; }
      try { CATS = [...new Set((await api('items')).map(i => i.cat))]; } catch { /* keep */ }
      try { serialList = navigator.serial ? (await navigator.serial.getPorts()).map(p => { const i = p.getInfo(); return { vendorId: i.usbVendorId, productId: i.usbProductId, serialNumber: '', name: 'COM port' }; }) : []; } catch { serialList = []; }
      draw(); };
    const CONN = ['mode', 'dev', 'ip', 'baud', 'cols', 'cut', 'copies', 'rupee'];
    const allCfg = () => [v.bill, v.kot, ...v.extra];
    // a box that uses a saved printer: copy its connection changes to the saved printer and to every other box using it
    const sync = c => { const L = c.use && v.lib.find(x => x.id === c.use); if (!L) return; CONN.forEach(k => { L[k] = c[k]; }); allCfg().forEach(o => { if (o !== c && o.use === L.id) CONN.forEach(k => { o[k] = L[k]; }); }); };
    const save = () => { allCfg().forEach(o => { if (o.use && !v.lib.some(x => x.id === o.use)) o.use = ''; }); prnSave(v); };
    refresh();
    every(() => { if ($('#agentCard')) drawAgent(); if ($('#stSt')) drawStation(); }, 10000);
    cleanup.push(() => { $('#view').onclick = null; $('#view').onchange = null; });
    $('#view').onchange = e => {
      const box = e.target.closest('[data-pk]'), f = e.target;
      if (f.dataset.pa) { v.auto[f.dataset.pa] = f.checked; if (f.dataset.pa === 'kot_incoming' && f.checked) kotMark(tickets(liveOrders).map(x => x.o.id + ':' + x.kot)); save(); toast('Saved on this device', 'ok'); return; }
      if (!box) return; const c = cfgOf(box.dataset.pk);
      if (f.dataset.pcat) { const ct = f.dataset.pcat; c.cats = f.checked ? [...new Set([...(c.cats || []), ct])] : (c.cats || []).filter(z => z !== ct);
        v.extra.forEach(e => { if (e !== c && f.checked) e.cats = (e.cats || []).filter(z => z !== ct); }); save(); draw(); toast('Saved on this device', 'ok'); return; }
      if (f.dataset.pf === 'name') { c.name = f.value.trim() || 'KOT printer'; save(); draw(); return; }
      if (f.dataset.puse !== undefined) { const L = v.lib.find(x => x.id === f.value);
        if (L) { CONN.forEach(k => { c[k] = L[k]; }); c.use = L.id; toast(`${L.name} is now the default ${box.dataset.pk === 'bill' ? 'bill' : box.dataset.pk === 'kot' ? 'KOT' : c.name} printer`, 'ok'); } else c.use = '';
        save(); draw(); return; }
      if (f.dataset.pf) { c[f.dataset.pf] = ['cols', 'copies', 'baud'].includes(f.dataset.pf) ? Number(f.value) : f.value.trim(); save(); if (f.dataset.pf === 'ip') toast('Printer address saved on this device', 'ok'); }
      if (f.dataset.pc2) { c[f.dataset.pc2] = f.checked; }
      sync(c); save();
    };
    let kArm = false;
    $('#view').onclick = guard(async e => {
      const ck = e.target.closest('[data-copykey]'); if (ck) { try { await navigator.clipboard.writeText(ck.dataset.copykey); toast('Print key copied', 'ok'); } catch { toast('Select the key and copy it'); } return; }
      if (e.target.closest('#pkNew')) { const b2 = e.target.closest('#pkNew'); if (b2.textContent.includes('New') && !kArm) { kArm = true; b2.textContent = 'Tap again: the old key stops'; return; } kArm = false; await api('print_key', {}); toast('Print key ready. Enter it in the print bridge.', 'ok'); drawAgent(); return; }
      if (e.target.closest('#shOn') || e.target.closest('#shMove')) { await share(shareBody({})); for (const k of ['bill', 'kot']) if (v[k].mode === 'shared') v[k].mode = 'browser'; save(); toast(`Shared. All staff devices now print on ${stationName()}.`, 'ok'); draw(); return; }
      if (e.target.closest('#shUpd')) { await share(shareBody({ keep_station: true })); toast('Printer changes shared with all staff devices', 'ok'); draw(); return; }
      if (e.target.closest('#shOff')) { if (!confirm('Stop sharing the café printers? Staff devices go back to their own printer settings (browser print).')) return; await share({ on: false }); for (const k of ['bill', 'kot']) if (v[k].mode === 'shared') v[k].mode = 'browser'; save(); toast('Stopped sharing', 'ok'); draw(); return; }
      const pl = e.target.closest('[data-pldel],[data-plren]');
      if (pl) { const L = v.lib.find(x => x.id === (pl.dataset.pldel || pl.dataset.plren)); if (!L) return;
        if (pl.dataset.plren) { const nm = (prompt('New name', L.name) || '').trim().slice(0, 30); if (nm) L.name = nm; }
        else { if (!confirm(`Remove ${L.name}? Printers using it keep its settings.`)) return; v.lib = v.lib.filter(x => x !== L); allCfg().forEach(o => { if (o.use === L.id) o.use = ''; }); }
        save(); draw(); return; }
      if (e.target.closest('#pxadd')) { v.extra.push({ ...PRN_DEFAULT.kot, name: `KOT printer ${String.fromCharCode(66 + v.extra.length)}`, cats: [] }); save(); draw(); return; }
      const box = e.target.closest('[data-pk]'); if (!box) return; const kind = box.dataset.pk, c = cfgOf(kind);
      if (e.target.closest('[data-pxdel]')) { if (!confirm(`Remove ${c.name}? Its items will print on the main KOT printer.`)) return; v.extra.splice(Number(kind.slice(1)), 1); save(); draw(); return; }
      const m = e.target.closest('[data-pm]'); if (m) { if (c.mode !== m.dataset.pm) c.use = ''; c.mode = m.dataset.pm; save(); draw(); return; }
      if (e.target.closest('[data-psave]')) { const nm = (prompt('Name this printer (e.g. Counter Bluetooth, Kitchen Wi-Fi)', `${kind === 'bill' ? 'Bill' : kind === 'kot' ? 'Kitchen' : c.name} ${PM_NAME[c.mode] || ''}`.trim()) || '').trim().slice(0, 30); if (!nm) return;
        const L = { id: 'p' + Date.now().toString(36), name: nm }; CONN.forEach(k => { L[k] = c[k]; }); v.lib.push(L); c.use = L.id; save(); draw(); toast(`Saved ${nm}. Pick it as the Default printer for the bill, KOT or a section.`, 'ok'); return; }
      if (e.target.closest('[data-pconn]')) {
        try {
          if (c.mode === 'bt' && appBt()) {   // Android app: printers paired in Android's Bluetooth settings
            const list = JSON.parse(window.PixberryApp.btList());
            if (list.error) { toast(list.error, 'bad'); return; }
            if (!list.length) { toast('No paired Bluetooth printer. Pair it in Android Settings → Bluetooth first (PIN is often 0000 or 1234).', 'bad'); return; }
            list.sort((a, b) => b.printer - a.printer);
            const pick = list.length === 1 ? list[0] : await new Promise(res => { const m = modal(`<h2>Choose the Bluetooth printer</h2><div class="grid">${list.map((d, i) => `<button class="btn lg" data-pk2="${i}">${esc(d.name)} <span class="faint">${d.printer ? '(printer)' : esc(d.address)}</span></button>`).join('')}</div><button class="btn ghost" data-close>Cancel</button>`);
              m.el.addEventListener('click', ev => { const b2 = ev.target.closest('[data-pk2]'); if (b2) { m.close(); res(list[Number(b2.dataset.pk2)]); } }); });
            if (!pick) return;
            c.dev = { via: 'bt', address: pick.address, name: pick.name };
          } else if (c.mode === 'bt') {
            const d = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
            btDevs[d.id] = d; await btChar(d);
            c.dev = { via: 'bt', id: d.id, name: d.name || 'Bluetooth printer' };
          } else if (c.mode === 'usb' && appUsb()) {   // Android app: pick from what is plugged in
            const list = JSON.parse(window.PixberryApp.usbList());
            if (!list.length) { toast('No USB device found. Plug in the printer (on a phone, with a USB-OTG cable) and try again.', 'bad'); return; }
            const pick = list.length === 1 ? list[0] : await new Promise(res => { const m = modal(`<h2>Choose the printer</h2><div class="grid">${list.map((d, i) => `<button class="btn lg" data-pk2="${i}">${esc(d.name)} <span class="faint">(${d.vendorId.toString(16)}:${d.productId.toString(16)})</span></button>`).join('')}</div><button class="btn ghost" data-close>Cancel</button>`);
              m.el.addEventListener('click', ev => { const b2 = ev.target.closest('[data-pk2]'); if (b2) { m.close(); res(list[Number(b2.dataset.pk2)]); } }); });
            c.dev = { via: 'usb', vendorId: pick.vendorId, productId: pick.productId, serialNumber: '', name: pick.name };
          } else if (c.mode === 'usb') { const d = await navigator.usb.requestDevice({ filters: [] }); c.dev = { via: 'usb', vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber || '', name: d.productName || '' }; }
          else { const p2 = await navigator.serial.requestPort(); const i = p2.getInfo(); c.dev = { via: 'serial', vendorId: i.usbVendorId, productId: i.usbProductId, serialNumber: '', name: 'COM port' + (i.usbVendorId ? ` (${i.usbVendorId.toString(16)}:${i.usbProductId.toString(16)})` : '') }; }
          sync(c); save(); toast('Printer connected. Press Print test.', 'ok');
        } catch (err) { if (!/No device selected|No port selected|cancel/i.test(err.message)) toast(err.message, 'bad'); }
        refresh(); return;
      }
      if (e.target.closest('[data-ptest]')) { kind === 'bill' ? await printBill(sample) : kind === 'kot' ? await printKotTo(c.mode === 'shared' ? { mode: 'shared', role: 'kot' } : c, sample, 1, false, '') : await printKotTo(c, { ...sample, section: c.name }, 1, false, c.name); }
    });
  }

  // =========================================================== IMPORT (Petpooja, RenovaERP, Excel …)
  const FIELDS = {
    menu: [['name', 'Dish name', true, 'itemname item name product productname dish dishname menuitem title particulars'], ['price', 'Price', true, 'price rate itemprice saleprice sellingprice mrp baseprice dineinprice unitprice amount'],
      ['cat', 'Category', false, 'category categoryname itemcategory group menugroup section menucategory parentcategory'], ['diet', 'Veg / non-veg', false, 'type itemtype foodtype vegnonveg veg dietary attributes attribute dishtype vegnveg'],
      ['desc', 'Description', false, 'description itemdescription details desc shortdescription']],
    customers: [['phone', 'Phone', true, 'phone mobile mobileno mobilenumber phonenumber contact contactno customerphone customermobile number'], ['name', 'Name', false, 'name customername fullname customer guestname'],
      ['visits', 'Visits', false, 'visits totalvisits orders totalorders noofvisits noofbills visitcount ordercount'], ['spent', 'Total spent', false, 'totalspent spent totalamount amountspent lifetimevalue totalsales revenue totalbill'],
      ['points', 'Loyalty points', false, 'points loyaltypoints rewardpoints wallet'], ['notes', 'Notes', false, 'notes remarks email address birthday dob']],
  };
  const norm = h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function parseCsv(text) {
    const tab = text.split('\n', 1)[0].includes('\t'), d = tab ? '\t' : ',', rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) { const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
      else if (c === '"') q = true; else if (c === d) { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
  }
  const loadXlsx = () => window.XLSX ? Promise.resolve() : new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; sc.onload = res; sc.onerror = () => rej(new Error("Couldn't load the Excel reader. Check the internet, or save the file as CSV and try again.")); document.head.append(sc); });
  function imports() {
    const HELP = {
      petpooja: { menu: 'In Petpooja, export your item list to Excel (from the menu / items section, use <b>Export</b>), then choose that file here.', customers: 'In Petpooja, export your customer list (CRM / customers report) to Excel, then choose that file here.' },
      renova: { menu: 'In RenovaERP / RPOS, export the item or product list to Excel (Inventory or Reports), then choose that file here.', customers: 'In RenovaERP / RPOS, export the customer report to Excel, then choose that file here.' },
      other: { menu: 'Any Excel or CSV file with a column for the dish name and the price works. Category, veg/non-veg and description are optional.', customers: 'Any Excel or CSV file with a phone-number column works. Name, visits, total spent and points are optional.' },
    };
    $('#view').innerHTML = `<div class="split"><div class="grid">
      <div class="card"><h2>Bring your data from another software</h2>
        <div class="g2"><label>Coming from<select id="isrc"><option value="petpooja">Petpooja</option><option value="renova">RenovaERP / RPOS</option><option value="other">Other software / Excel</option></select></label>
          <label>What to import<select id="itype"><option value="menu">Menu (dishes &amp; prices)</option><option value="customers">Customers</option></select></label></div>
        <p class="banner info" id="ihelp" style="margin:0"></p>
        <label>Excel or CSV file<input type="file" id="ifile" accept=".xlsx,.xls,.csv,.txt"></label>
        <details><summary class="hint" style="cursor:pointer">…or paste rows copied from Excel</summary><textarea id="ipaste" placeholder="Copy the rows including the heading row, then paste here"></textarea><button class="btn sm" id="ipasteBtn">Read pasted rows</button></details></div>
      <div class="card" id="imap" hidden></div></div>
      <div class="grid"><div class="card"><h2>Safe to use</h2><ul class="hint" style="margin:0;padding-left:18px;display:grid;gap:6px">
        <li>Nothing is deleted. Dishes with the same name and category get the new price; new ones are added.</li><li>Customers are matched by phone number. Running the same file twice doesn't double their visits or points.</li>
        <li>You see a preview and choose which column is which before anything is saved.</li><li>Sales history from old software stays there: keep its reports for past years.</li></ul></div></div></div>`;
    let table = [];
    const help = () => { $('#ihelp').innerHTML = HELP[$('#isrc').value][$('#itype').value]; if (table.length) mapper(); };
    $('#isrc').onchange = help; $('#itype').onchange = help; help();
    const take = rows => { if (rows.length < 2) return toast('No rows found in that file.', 'bad'); table = rows.map(r => r.map(c => String(c ?? '').trim())); mapper(); };
    $('#ifile').onchange = guard(async () => {
      const f = $('#ifile').files[0]; if (!f) return;
      if (/\.(xlsx|xls)$/i.test(f.name)) { await loadXlsx(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); take(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' })); }
      else take(parseCsv(await f.text()));
    });
    $('#ipasteBtn').onclick = () => take(parseCsv($('#ipaste').value));
    function mapper() {
      const type = $('#itype').value, F = FIELDS[type];
      // heading row: the first of the top 10 rows that names at least two of our columns
      const score = r => F.filter(([, , , syn]) => r.some(c => syn.split(' ').includes(norm(c)))).length;
      let hi = 0; for (let i = 0; i < Math.min(10, table.length); i++) if (score(table[i]) >= 2) { hi = i; break; }
      const head = table[hi], body = table.slice(hi + 1);
      const guess = syn => { const ws = syn.split(' '); let i = head.findIndex(h => ws.includes(norm(h))); if (i < 0) i = head.findIndex(h => ws.some(w => w.length > 3 && norm(h).includes(w))); return i; };
      const map = Object.fromEntries(F.map(([k, , , syn]) => [k, guess(syn)]));
      const box = $('#imap'); box.hidden = false;
      const draw = () => {
        const rows = body.map(r => Object.fromEntries(F.map(([k]) => [k, map[k] >= 0 ? r[map[k]] ?? '' : '']))).filter(r => F.filter(f => f[2]).every(([k]) => String(r[k]).trim() !== ''));
        box.innerHTML = `<div class="card-h"><h2>Match the columns</h2><span class="muted">${body.length} rows in the file</span></div>
          <div class="g2">${F.map(([k, label, req]) => `<label>${label}${req ? ' *' : ''}<select data-map="${k}"><option value="-1">— not in file —</option>${head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`).join('')}</div>
          <div class="tbl"><table><thead><tr>${F.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 6).map(r => `<tr>${F.map(([k]) => `<td>${esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
          ${rows.length ? `<button class="btn primary lg" id="igo">Import ${rows.length} ${type === 'menu' ? 'dishes' : 'customers'}</button>` : `<p class="banner warn" style="margin:0">Choose the ${F.filter(f => f[2]).map(f => f[1]).join(' and ')} column${F.filter(f => f[2]).length > 1 ? 's' : ''} above.</p>`}`;
        $$('[data-map]', box).forEach(sel => sel.onchange = () => { map[sel.dataset.map] = Number(sel.value); draw(); });
        const go = $('#igo', box); if (go) go.onclick = guard(async () => {
          go.disabled = true; let a = 0, u = 0, sk = 0;
          for (let i = 0; i < rows.length; i += 500) { go.textContent = `Importing… ${Math.min(i + 500, rows.length)} / ${rows.length}`; const r = await api('import_rows', { type, rows: rows.slice(i, i + 500) }); a += r.added; u += r.updated; sk += r.skipped; }
          toast(`Imported: ${a} new, ${u} updated${sk ? `, ${sk} skipped (missing ${type === 'menu' ? 'name or price' : 'phone'})` : ''}`, 'ok');
          box.innerHTML = `<h2>Done ✓</h2><p>${a} new and ${u} updated ${type === 'menu' ? 'dishes' : 'customers'}${sk ? `; ${sk} rows skipped` : ''}.</p><div class="row"><a class="btn primary" href="#${type === 'menu' ? 'menu' : 'customers'}">Open ${type === 'menu' ? 'Menu' : 'Customers'}</a></div>`;
          table = []; $('#ifile').value = '';
        });
      };
      draw();
    }
  }

  // =========================================================== CUSTOMIZE (developer)
  function customize() {
    const u = JSON.parse(JSON.stringify(UI()));
    u.nav = Array.isArray(u.nav) ? {} : (u.nav || {}); u.links = u.links || [];
    let apps = Array.isArray(u.apps) && u.apps.length ? [...u.apps] : [...DEFAULT_APPS];
    const pr = { bill: printCfg('bill', u.print || {}), kot: printCfg('kot', u.print || {}) };
    let ptab = 'bill';
    const sample = { number: 128, created_at: new Date().toISOString(), kind: 'dine_in', table: 'T4', customer: 'Riya', phone: '9876543210', paid: false, kot: 2, discount: 20, note: 'Birthday table',
      items: [{ name: 'Cappuccino', qty: 2, price: 160, kot: 1 }, { name: 'Paneer tikka wrap', qty: 1, price: 199, kot: 2, note: 'Less spicy' }, { name: 'Walnut brownie', qty: 1, price: 140, kot: 2 }], payments: [] };
    { const c = calcLines(sample.items, 20); Object.assign(sample, { sub: c.sub, tax: c.tax, total: c.total, gst_info: c.by }); }
    const printCard = () => { const c = pr[ptab], secs = SECTIONS[ptab];
      return `<div class="card-h"><h2>Bills &amp; KOT printing</h2><div class="seg">${[['bill', 'Bill'], ['kot', 'KOT']].map(([k, l]) => `<button data-ptab="${k}" class="${ptab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="g2"><label>Paper size<select data-pc="paper">${Object.entries(PAPERS).map(([k, [l]]) => `<option value="${k}" ${String(c.paper) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${c.paper === 'custom' ? `<label>Printable width (mm)<input data-pc="width" type="number" min="30" max="200" value="${c.width}"></label>` : `<label>Margin (mm)<input data-pc="margin" type="number" min="0" max="15" value="${c.margin}"></label>`}
          ${c.paper === 'custom' ? `<label>Margin (mm)<input data-pc="margin" type="number" min="0" max="15" value="${c.margin}"></label>` : ''}
          <label>Text size (px)<input data-pc="size" type="number" min="8" max="20" value="${c.size}"></label>
          <label>${ptab === 'bill' ? 'Title (e.g. TAX INVOICE)' : 'Ticket title'}<input data-pc="title" maxlength="30" value="${esc(c.title)}"></label>
          ${ptab === 'bill' ? `<label>Item layout<select data-pc="item_style"><option value="two_line" ${c.item_style === 'two_line' ? 'selected' : ''}>Name, then qty × rate (narrow paper)</option><option value="one_line" ${c.item_style === 'one_line' ? 'selected' : ''}>Columns: item · qty · rate · amount</option></select></label>`
            : `<label>Item text size (px)<input data-pc="item_size" type="number" min="10" max="28" value="${c.item_size}"></label>`}</div>
        <div><div class="hint" style="margin-bottom:6px">Layout theme</div><div class="seg">${[['classic', 'Classic'], ['modern', 'Modern'], ['compact', 'Compact']].map(([k, l]) => `<button data-ptheme="${k}" class="${c.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        ${ptab === 'bill' ? `<label class="check"><input type="checkbox" data-pc="gst_split" ${c.gst_split ? 'checked' : ''}> Split GST into CGST + SGST</label>` : `<label class="check"><input type="checkbox" data-pc="prices" ${c.prices ? 'checked' : ''}> Show prices on the KOT</label>`}
        <div class="psplit"><div><div class="hint" style="margin-bottom:6px">Sections: tick to print, arrows to arrange</div><div class="psecs">${c.sections.map((k, i) => `<div class="psec"><label class="check"><input type="checkbox" data-psh="${k}" ${(c.hidden || []).includes(k) ? '' : 'checked'}> ${esc((secs.find(x => x[0] === k) || [k, k])[1])}</label><span><button class="btn sm" data-pup="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-pdn="${i}" aria-label="Move down" ${i < c.sections.length - 1 ? '' : 'disabled'}>↓</button></span></div>`).join('')}</div>
          <button class="btn sm ghost" data-preset="1" style="margin-top:6px">Reset ${ptab === 'bill' ? 'bill' : 'KOT'} to default</button></div>
          <div><div class="row between"><span class="hint">Preview</span><button class="btn sm" data-ptest="1">${icon('print')} Print test</button></div><div class="pprev"><iframe id="pframe" title="Print preview"></iframe></div></div></div>`; };
    const preview = () => { const f = $('#pframe'); if (!f) return; const over = { [ptab]: pr[ptab] };
      const body = ptab === 'bill' ? billHtml(sample, over) : kotHtml(sample, 2, over), c = pr[ptab];
      const w = c.paper === 'custom' ? c.width : PAPERS[c.paper][1];
      f.style.width = `calc(${w + 2 * c.margin}mm + 24px)`; f.srcdoc = printDoc(body, c).replace('<body>', '<body style="padding:12px;box-sizing:content-box">'); };
    const drawPrint = () => { const el = $('#printCard'); if (el) { el.innerHTML = printCard(); preview(); } };
    const ROLE_NAMES = ['admin', 'cashier', 'waiter', 'kitchen'];
    const FEAT = [['qr_ordering', 'Guests can order from the QR menu'], ['qr_takeaway', 'Takeaway QR orders (paid online by UPI first)'], ['qr_confirm', 'A waiter confirms QR orders before they reach the kitchen'],
      ['loyalty', 'Loyalty points for customers'], ['cleaning', 'Show "needs cleaning" after a table pays'], ['sold_out', 'Sold out: staff can mark dishes sold out (off: every dish can always be billed)']];
    const screens = VIEWS.filter(v => v[0] !== 'customize');
    const appChoices = () => [...screens.filter(v => v[0] !== 'dashboard').map(v => [v[0], viewLabel(v[0])]), ['pending', 'Pending bills'], ...u.links.map((l, i) => ['link:' + i, '🔗 ' + l.label])];
    const draw = () => {
      $('#view').innerHTML = `<div class="grid"><p class="banner info">Only developer logins see this screen. Changes here rearrange the app; they never delete menus, bills or customers.</p>
        <div class="split"><div class="grid">
          <div class="card"><h2>Screens &amp; menu buttons</h2><div class="tbl"><table><thead><tr><th>Screen</th><th>Name shown</th><th>Order</th><th>Show</th><th>Hide for</th></tr></thead><tbody>${screens.map(([k, label]) => { const c = u.nav[k] || {}; return `<tr>
            <td>${icon(k, 'ti')} ${esc(label)}</td><td><input data-nl="${k}" value="${esc(c.label || '')}" placeholder="${esc(label)}" maxlength="30" style="min-width:140px"></td>
            <td><input data-no="${k}" type="number" min="0" max="99" value="${c.order || ''}" style="width:70px"></td><td><input type="checkbox" data-ns="${k}" ${c.hidden ? '' : 'checked'}></td>
            <td><div class="row" style="flex-wrap:nowrap">${ROLE_NAMES.map(r => `<label class="check" style="font-size:12px"><input type="checkbox" data-nr="${k}" value="${r}" ${(c.roles_hidden || []).includes(r) ? 'checked' : ''}>${r}</label>`).join('')}</div></td></tr>`; }).join('')}</tbody></table></div>
            <p class="hint">Order: lower numbers come first (empty = default). Developers always see every screen.</p></div>
          <div class="card"><h2>Home screen app buttons</h2><div class="apps mini">${apps.map((k, i) => { const c = appChoices().find(x => x[0] === k); return c ? `<div class="app ${APP_COLORS[k] || (k.startsWith('link:') ? 'slate' : 'pink')}"><span class="ic">${icon(k.startsWith('link:') ? 'link' : k === 'pending' ? 'bills' : k)}</span><span class="lb">${esc(c[1])}</span><span class="row" style="justify-content:center;gap:4px"><button class="btn sm" data-al="${i}" aria-label="Move left">←</button><button class="btn sm" data-ar="${i}" aria-label="Move right">→</button><button class="btn sm danger" data-ax="${i}" aria-label="Remove">✕</button></span></div>` : ''; }).join('')}</div>
            <div class="row"><select id="aadd" style="max-width:260px">${appChoices().filter(c => !apps.includes(c[0])).map(c => `<option value="${esc(c[0])}">${esc(c[1])}</option>`).join('')}</select><button class="btn sm" id="aaddBtn">${icon('plus')} Add button</button><button class="btn sm ghost" id="areset">Reset to default</button></div></div>
          <div class="card"><h2>Extra link buttons</h2>${u.links.map((l, i) => `<div class="g2"><label>Label<input data-ll="${i}" value="${esc(l.label)}" maxlength="30"></label><label>Link (https://…)<input data-lu="${i}" value="${esc(l.url)}"></label></div><button class="btn sm danger" data-lx="${i}" style="justify-self:start">Remove link</button>`).join('')}
            <button class="btn sm" id="ladd" style="justify-self:start">${icon('plus')} Add a link (e.g. Google Sheet, supplier order form)</button></div>
        </div><div class="grid">
          <div class="card"><h2>Interface</h2><div class="seg" id="umode"><button type="button" data-umode="simple" class="${u.mode === 'simple' ? 'on' : ''}">Simple</button><button type="button" data-umode="advanced" class="${u.mode !== 'simple' ? 'on' : ''}">Advanced</button></div>
            <p class="hint" style="margin:0"><b>Simple</b>: billing, tables, kitchen, menu, stock, reports and setup only. Hides ingredients, purchases, attendance, audit log, customers and import, plus customer details and per-bill GST in POS. <b>Advanced</b>: everything. You (developer) always see every screen.</p></div>
          <div class="card"><h2>Features</h2>${FEAT.map(([k, l]) => `<label class="check"><input type="checkbox" data-f="${k}" ${u.features[k] !== false ? 'checked' : ''}> ${l}</label>`).join('')}</div>
          <div class="card"><h2>Payment methods</h2><label>One per line (shown when settling a bill)<textarea id="pm" style="min-height:110px">${esc((u.pay_methods || []).join('\n'))}</textarea></label><p class="hint">e.g. Cash, UPI, Card, Zomato, Swiggy, Credit.</p></div>
          <div class="card"><h2>Developer passcode</h2><p class="hint">Staff need this passcode to make a new table QR code. Set a new one any time.</p>
            <label>WhatsApp number for passcode requests<input id="dcon" inputmode="tel" value="${esc(u.dev_contact || '')}" placeholder="98765 43210"></label>
            <div class="row"><input id="dpass" type="password" autocomplete="new-password" placeholder="${ME.dev_pass_set ? 'New passcode (6+ characters)' : 'Set a passcode (6+ characters)'}" style="flex:1"><button class="btn" id="dpassBtn">${ME.dev_pass_set ? 'Change' : 'Set'} passcode</button></div></div>
          <div class="card"><h2>Data safety</h2><p class="hint">Download every menu item, bill, customer and setting as one file before big changes.</p><a class="btn violet" href="api.php?a=backup">${icon('import')} Download full backup</a></div>
        </div></div>
        <div class="card" id="printCard"></div>
        <div class="row" style="position:sticky;bottom:14px"><button class="btn primary lg" id="csave">Save customisation</button></div></div>`;
    };
    const collect = () => {
      $$('[data-nl]').forEach(i => { const k = i.dataset.nl; u.nav[k] = { ...(u.nav[k] || {}), label: i.value.trim() }; });
      $$('[data-no]').forEach(i => { u.nav[i.dataset.no].order = Number(i.value) || 0; });
      $$('[data-ns]').forEach(i => { u.nav[i.dataset.ns].hidden = !i.checked; });
      Object.keys(u.nav).forEach(k => { u.nav[k].roles_hidden = $$(`[data-nr="${k}"]`).filter(i => i.checked).map(i => i.value); });
      $$('[data-ll]').forEach(i => { u.links[Number(i.dataset.ll)].label = i.value.trim(); });
      $$('[data-lu]').forEach(i => { u.links[Number(i.dataset.lu)].url = i.value.trim(); });
      $$('[data-f]').forEach(i => { u.features[i.dataset.f] = i.checked; });
      u.mode = $('[data-umode].on')?.dataset.umode || 'advanced';
      u.pay_methods = $('#pm').value.split('\n').map(x => x.trim()).filter(Boolean);
      u.dev_contact = $('#dcon').value.trim();
    };
    const _draw = draw;
    const drawAll = () => { _draw(); drawPrint(); };
    drawAll();
    // print settings update the preview as you type
    $('#view').oninput = e => { const f = e.target.closest('[data-pc]'); if (!f || f.type === 'checkbox' || f.tagName === 'SELECT') return; const c = pr[ptab], k = f.dataset.pc; c[k] = f.type === 'number' ? Number(f.value) || 0 : f.value; preview(); };
    $('#view').onchange = e => { const f = e.target.closest('[data-pc], [data-psh]'); if (!f) return; const c = pr[ptab];
      if (f.dataset.psh) { const k = f.dataset.psh; c.hidden = f.checked ? c.hidden.filter(x => x !== k) : [...c.hidden, k]; preview(); return; }
      const k = f.dataset.pc; c[k] = f.type === 'checkbox' ? f.checked : f.type === 'number' ? Number(f.value) || 0 : f.value; if (f.tagName === 'SELECT') drawPrint(); else preview(); };
    cleanup.push(() => { $('#view').onclick = null; $('#view').oninput = null; $('#view').onchange = null; });
    $('#view').onclick = guard(async e => {
      const t = e.target, idx = k => Number(t.closest(`[${k}]`).getAttribute(k));
      const um = t.closest('[data-umode]'); if (um) { $$('[data-umode]').forEach(b => b.classList.toggle('on', b === um)); return; }
      const c = pr[ptab], mv = (i, d) => { const a = c.sections; [a[i], a[i + d]] = [a[i + d], a[i]]; drawPrint(); };
      if (t.closest('[data-ptab]')) { ptab = t.closest('[data-ptab]').dataset.ptab; drawPrint(); return; }
      if (t.closest('[data-ptheme]')) { c.theme = t.closest('[data-ptheme]').dataset.ptheme; drawPrint(); return; }
      if (t.closest('[data-pup]')) { mv(idx('data-pup'), -1); return; }
      if (t.closest('[data-pdn]')) { mv(idx('data-pdn'), 1); return; }
      if (t.closest('[data-preset]')) { pr[ptab] = JSON.parse(JSON.stringify(PRINT_DEFAULT[ptab])); drawPrint(); return; }
      if (t.closest('[data-ptest]')) { const f = $('#printFrame'), d = f.contentDocument, over = { [ptab]: pr[ptab] }; d.open(); d.write(printDoc(ptab === 'bill' ? billHtml(sample, over) : kotHtml(sample, 2, over), pr[ptab])); d.close(); setTimeout(() => framePrint(f), 250); return; }
      if (t.closest('[data-al]')) { collect(); const i = idx('data-al'); if (i > 0) [apps[i - 1], apps[i]] = [apps[i], apps[i - 1]]; drawAll(); }
      else if (t.closest('[data-ar]')) { collect(); const i = idx('data-ar'); if (i < apps.length - 1) [apps[i + 1], apps[i]] = [apps[i], apps[i + 1]]; drawAll(); }
      else if (t.closest('[data-ax]')) { collect(); apps.splice(idx('data-ax'), 1); drawAll(); }
      else if (t.id === 'aaddBtn' || t.closest('#aaddBtn')) { collect(); const v = $('#aadd').value; if (v) apps.push(v); drawAll(); }
      else if (t.id === 'areset') { collect(); apps = [...DEFAULT_APPS]; drawAll(); }
      else if (t.closest('#ladd')) { collect(); u.links.push({ label: 'New link', url: 'https://' }); drawAll(); }
      else if (t.closest('[data-lx]')) { collect(); const i = idx('data-lx'); u.links.splice(i, 1); apps = apps.filter(a => a !== 'link:' + i).map(a => a.startsWith('link:') && Number(a.slice(5)) > i ? 'link:' + (Number(a.slice(5)) - 1) : a); drawAll(); }
      else if (t.id === 'dpassBtn') { await api('dev_passcode', { passcode: $('#dpass').value }); ME = await api('me'); toast('Developer passcode saved', 'ok'); $('#dpass').value = ''; }
      else if (t.id === 'csave') {
        collect();
        await api('ui_save', { mode: u.mode, nav: u.nav, apps, links: u.links.filter(l => l.label && /^https?:\/\//i.test(l.url)), features: u.features, pay_methods: u.pay_methods, dev_contact: u.dev_contact, print: pr });
        ME = await api('me'); applyMode(); renderNav(); route(); toast('Customisation saved for everyone', 'ok');
      }
    });
  }

  // =========================================================== DOWNLOAD APP (Windows + Android)
  function apps() {
    const base = location.href.replace(/admin\.php.*$/, '').replace(/#.*$/, '');
    const ua = navigator.userAgent, android = /Android/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua);
    const inApp = !!window.PixberryApp || /PixberryApp/.test(ua) || isApp();
    const mb = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
    $('#view').innerHTML = '<div class="empty">Loading…</div>';
    (guard(async () => {
      const a = await api('app_info');
      const connect = 'pixberry://connect?c=' + a.code;
      $('#view').innerHTML = `<div class="grid">
        ${inApp ? '<p class="banner ok" style="margin:0">✓ You are using the PIXBN app on this device.</p>' : ''}
        <p class="banner info" style="margin:0">The apps open straight into <b>${esc(ME.cafe)}</b>'s PIXBN, full screen with their own icon. There's no browser and no address bar, and the website address is never shown or typed.</p>
        <div class="g2">
          <div class="card"><div class="card-h"><h2>🪟 Windows app (.exe)</h2><img src="app-icon-192.png" alt="" width="40" height="40" style="border-radius:10px"></div>
            ${a.exe ? `<a class="btn violet lg" href="api.php?a=app_exe" download style="justify-self:start">${icon('import')} Download PIXBN for Windows</a><span class="hint">${mb(a.exe_size)} · Windows 10 or 11 · this café is already set inside it</span>
              <ol class="hint" style="margin:0;padding-left:18px;display:grid;gap:4px"><li>Open the downloaded <b>PIXBN-….exe</b>. You can move it to the desktop first.</li><li>If Windows shows <i>"Windows protected your PC"</i>, click <b>More info → Run anyway</b>. This happens because the app isn't code-signed.</li><li>Sign in once. Right-click its taskbar icon → <b>Pin to taskbar</b>.</li></ol>`
              : `<p class="banner warn" style="margin:0">The Windows app file isn't on this website yet. Upload the full PIXBN zip again.</p><a class="btn lg" href="api.php?a=app_windows" download style="justify-self:start">${icon('import')} Download desktop shortcut instead</a>`}</div>
          <div class="card"><div class="card-h"><h2>🤖 Android app (.apk)</h2><img src="app-icon-192.png" alt="" width="40" height="40" style="border-radius:10px"></div>
            ${a.apk ? `<div class="row" style="gap:16px;align-items:flex-start">
                <div style="display:grid;gap:6px;justify-items:center"><div class="app-qr">${qrSvg(base + 'PIXBN.apk')}</div><b class="hint">① Scan to download</b></div>
                <div style="display:grid;gap:6px;justify-items:center"><div class="app-qr">${qrSvg(connect)}</div><b class="hint">② Scan to connect</b></div></div>
              <ol class="hint" style="margin:0;padding-left:18px;display:grid;gap:4px"><li>Scan code ① with the phone camera. It downloads <b>PIXBN.apk</b> (${mb(a.apk_size)}). Open it and allow <b>Install unknown apps</b> for Chrome when asked.</li>
                <li>Scan code ② with the phone camera and choose <b>Open with PIXBN</b>. The app connects to ${esc(ME.cafe)}.</li><li>Sign in once.</li></ol>
              ${android ? `<div class="row"><a class="btn violet" href="PIXBN.apk" download>${icon('import')} Download .apk</a><a class="btn primary" href="${esc(connect)}">Connect the Android app</a></div>` : ''}`
              : `<p class="banner warn" style="margin:0">The Android app file isn't on this website yet. Upload the full PIXBN zip again.</p>`}</div>
        </div>
        <details class="card"><summary style="cursor:pointer"><b>Connect code</b> <span class="hint">(if an app asks for it)</span></summary>
          <p class="hint">Paste this into the PIXBN app's <b>Connect</b> screen. It holds this café's address in a form people can't read.</p>
          <div class="row"><code style="user-select:all;word-break:break-all;font-size:12px;flex:1">${esc(a.code)}</code><button class="btn sm" id="copyCode">Copy</button></div></details>
        <details class="card"><summary style="cursor:pointer"><b>Other ways to install</b> <span class="hint">(no download)</span></summary>
          <p class="hint">${installEvt ? '' : ''}Chrome or Edge on Windows: click the <b>install icon</b> in the address bar. Android Chrome: <b>⋮ → Install app</b>. iPhone Safari: <b>Share → Add to Home Screen</b>.</p>
          ${installEvt ? `<button class="btn" id="instNow">${icon('import')} Install from this browser</button>` : ''}</details>
      </div>`;
      $('#copyCode').onclick = async () => { try { await navigator.clipboard.writeText(a.code); toast('Connect code copied', 'ok'); } catch { toast('Select the code and copy it'); } };
      const b = $('#instNow'); if (b) b.onclick = async () => { const ev = installEvt; if (!ev) return; ev.prompt(); installEvt = null; };
    }))();
  }

  // =========================================================== SUBSCRIPTION
  function subscription() {
    (guard(async () => {
      const l = ME.license = await api('license');
      const fmt = d => d ? new Date(d + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
      const total = l.start && l.exp ? Math.max(1, Math.round((new Date(l.exp) - new Date(l.start)) / 864e5) + 1) : 0;
      const used = total ? Math.min(100, Math.max(0, Math.round((total - Math.max(0, l.days_left)) / total * 100))) : 100;
      const tone = l.status === 'active' ? 'ok' : l.status === 'trial' ? 'new' : 'alert';
      const keyed = !['trial', 'ended'].includes(l.status) && l.id;
      $('#view').innerHTML = `<div class="split">
        <div class="grid">
          <p class="hint" style="margin:0">PIXBN checks in with Pixberry once a day with this website's address, café name, PIXBN version and subscription status, so renewals and updates can be arranged on time. Bills, customers and sales are never sent.</p>
          <div class="card"><div class="card-h"><h2>Subscription details</h2><span class="chip ${tone}">${esc(l.status === 'expiring' ? 'Renew soon' : l.status === 'grace' ? 'Grace period' : l.status[0].toUpperCase() + l.status.slice(1))}</span></div>
            <div class="kpis">
              <div class="kpi hero"><div class="l">${l.status === 'trial' ? 'Trial days left' : 'Days left'}</div><div class="v">${['ended', 'expired'].includes(l.status) ? 0 : Math.max(0, l.days_left)}</div><div class="d">${esc(licText(l))}</div></div>
            </div>
            ${total ? `<div><div class="row between hint"><span>${fmt(l.start)}</span><span>${fmt(l.exp)}</span></div><div class="hbar" style="grid-template-columns:1fr"><div class="t"><i style="width:${used}%;background:${used > 92 ? 'var(--bad)' : 'var(--pista-2)'}"></i></div></div><div class="hint">${used}% of this period used</div></div>` : ''}
            <dl class="lic-status">
              <dt>Plan</dt><dd>${esc(l.plan)}</dd>
              ${l.cafe ? `<dt>Licensed to</dt><dd>${esc(l.cafe)}</dd>` : ''}
              <dt>Website</dt><dd>${esc(l.domain)}</dd>
              ${l.id ? `<dt>Licence number</dt><dd>${esc(l.id)}</dd>` : ''}
              ${l.start ? `<dt>${l.status === 'trial' ? 'Trial started' : 'Started'}</dt><dd>${fmt(l.start)}</dd>` : ''}
              ${l.exp ? `<dt>${l.status === 'trial' ? 'Trial ends' : 'Ends'}</dt><dd>${fmt(l.exp)}</dd>` : ''}
              ${l.status === 'grace' || l.status === 'expiring' ? `<dt>Locks on</dt><dd>${fmt(new Date(new Date(l.exp + 'T12:00').getTime() + l.grace_days * 864e5).toISOString().slice(0, 10))}</dd>` : ''}
            </dl>
            ${l.error ? `<p class="banner warn" style="margin:0">${esc(l.error)}</p>` : ''}
            <p class="hint">Reminders start 30 days before the end date. After it ends you get ${l.grace_days} grace days, then billing and QR ordering pause until a renewal key is activated. Your data is always kept.</p></div>
        </div>
        <div class="grid">
          <div class="card"><h2>${l.status === 'trial' || l.status === 'ended' ? 'Activate a licence' : 'Renew'}</h2>
            <p class="hint">Paste the licence key you received from your software provider (it starts with <b>PBX1.</b>).</p>
            <textarea id="lkey2" class="lic-key" placeholder="PBX1.…" spellcheck="false"></textarea>
            <button class="btn primary lg" id="lact2">Activate key</button></div>
          <div class="card" style="border-color:color-mix(in srgb, var(--bad) 45%, var(--line))"><h2 style="color:var(--bad)">End subscription</h2>
            ${keyed || l.status === 'trial' ? `<p class="hint">Stops PIXBN on this website now: billing, the kitchen screen and guest QR ordering pause, and only the activation screen remains. Use this if the café is closing or moving to another website. Your menu, bills and reports are kept, and everything comes back when a licence key is activated again.</p>
            <label><span>Type <b>END</b> to confirm</span><input id="endConfirm" autocomplete="off" placeholder="END"></label>
            <button class="btn danger" id="endBtn" disabled>End subscription now</button>` : '<p class="hint">The subscription is not running on this website.</p>'}</div>
        </div></div>`;
      $('#lact2').onclick = guard(async () => { await activate($('#lkey2').value); licBanner(); subscription(); });
      const ec = $('#endConfirm');
      if (ec) {
        ec.oninput = () => { $('#endBtn').disabled = ec.value.trim().toUpperCase() !== 'END'; };
        $('#endBtn').onclick = guard(async () => { await api('license_end', { confirm: ec.value }); ME = await api('me'); toast('Subscription ended on this website'); showLicense(); });
      }
    }))();
  }

  boot();
})();
