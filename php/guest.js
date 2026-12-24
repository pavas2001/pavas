// Guest QR menu (PHP edition). The server re-checks the guest's location on every order.
(() => {
  const T = new URLSearchParams(location.search).get('t') || '';
  const API = (a, extra = '') => `api.php?a=${a}&t=${encodeURIComponent(T)}${extra}`;
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } } };
  const toast = (m, bad) => { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = m; $('#toasts').append(t); setTimeout(() => t.remove(), 4000); };
  async function api(a, body, extra) {
    const r = await fetch(API(a, extra), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin' });
    const d = await r.json().catch(() => ({ error: 'Unexpected response. Reload the page.' }));
    if (!r.ok) { const e = new Error(d.error || 'Request failed'); e.data = d; e.status = r.status; throw e; }
    return d;
  }
  const S = { ctx: null, cart: new Map(ls.get('pbg.cart.' + T, [])), q: '', loc: { state: 'idle' }, coords: null, mine: ls.get('pbg.mine.' + T, []), orders: [], view: 'menu', busy: false };
  let cur = '₹';
  const money = n => cur + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const saveCart = () => ls.set('pbg.cart.' + T, [...S.cart]);
  const item = id => S.ctx.items.find(i => i.id === id);
  const count = () => [...S.cart.values()].reduce((a, b) => a + b, 0);
  const subtotal = () => [...S.cart].reduce((s, [id, q]) => s + (item(id)?.price || 0) * q, 0);
  const ICON = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    dine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1-3 3.5-3 7h3v11"/></svg>',
    ig: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
    cart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 3h3.2l2.6 11.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.4-1.1L21 7H6.6L6 4.6A2 2 0 0 0 4.1 3H2z"/><circle cx="9.5" cy="19.5" r="1.7"/><circle cx="17.5" cy="19.5" r="1.7"/></svg>',
  };

  // ---------- location ----------
  // the first fix is often a rough network guess (±400 m) while GPS locks on: listen up to 15 s and keep the most precise one
  const bestFix = (wait = 15000, good = 30) => new Promise((res, rej) => {
    let best = null, id = null, done = false;
    const finish = err => { if (done) return; done = true; if (id !== null) navigator.geolocation.clearWatch(id); clearTimeout(tm); best ? res(best) : rej(err || { code: 3 }); };
    const tm = setTimeout(() => finish(), wait);
    id = navigator.geolocation.watchPosition(p => { const f = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
      if (!best || f.accuracy < best.accuracy) best = f; if (f.accuracy <= good) finish(); },
      e => { if (e.code === 1 || !best) finish(e); }, { enableHighAccuracy: true, timeout: wait, maximumAge: 0 });
  });
  function position() {
    if (!window.isSecureContext) return Promise.reject({ code: 'insecure' });
    if (!navigator.geolocation) return Promise.reject({ code: 'unsupported' });
    return bestFix().catch(e => { throw { code: e.code === 1 ? 'denied' : 'unavailable' }; });
  }
  async function checkLocation() {
    const g = S.ctx.geofence;
    if (!g.enabled) { S.loc = { state: 'off' }; drawLoc(); return true; }
    if (!g.configured) { S.loc = { state: 'unset' }; drawLoc(); return false; }
    S.loc = { state: S.loc.state === 'in' ? 'in' : 'checking', res: S.loc.res }; drawLoc();
    try {
      S.coords = await position();
      const r = await api('locate', S.coords);
      S.loc = { state: r.code, res: r }; drawLoc(); drawCartBar();
      return r.allowed;
    } catch (e) { S.loc = { state: e.code || 'error', res: e.data }; drawLoc(); return false; }
  }
  function drawLoc() {
    const r = S.loc.res || {}, rad = S.ctx.geofence.radius_m, again = '<button class="btn line" data-act="loc">Check again</button>';
    const V = {
      idle: ['idle', 'Checking your location…', `We accept orders from guests at the café (within ${rad} m).`, ''],
      checking: ['idle', 'Checking your location…', `We accept orders from guests at the café (within ${rad} m).`, ''],
      in: ['ok', "You're at the café: ordering is on", r.distance_m != null ? `About ${r.distance_m} m from the café.` : '', ''],
      off: null,
      out: ['bad', 'Ordering is only available at the café', esc(r.reason || '') + ' You can still browse the menu.', again],
      rough: ['warn', 'Your location is not precise enough', esc(r.reason || ''), again],
      none: ['bad', 'Location needed', 'Allow location access so we can confirm you are at the café.', again],
      denied: ['bad', 'Location permission is off', 'Allow location for this site in your browser settings, then tap Check again.', again],
      insecure: ['bad', 'This link must start with https://', 'Ask the café to turn on SSL for the website.', ''],
      unsupported: ['bad', "Your browser can't share location", 'Please order with the staff.', ''],
      unavailable: ['warn', "We couldn't get your location", 'Turn on GPS / location and try again.', again],
      unset: ['bad', 'Online ordering is not set up yet', 'Please order with the staff.', ''],
      error: ['warn', "Couldn't check your location", 'Check your connection and try again.', again],
    }[S.loc.state];
    $('#loc').innerHTML = V ? `<div class="loc ${V[0]}"><div class="t"><b>${V[1]}</b>${V[2]}</div>${V[3]}</div>` : '';
  }
  const canOrder = () => ['in', 'off'].includes(S.loc.state);

  // ---------- render ----------
  function shell() {
    const c = S.ctx, p = c.page;
    if (/^#[0-9a-f]{6}$/i.test(p.accent)) document.documentElement.style.setProperty('--menu-accent', p.accent);
    const initials = c.cafe.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    document.title = `${c.cafe.name} — Menu`;
    $('#app').innerHTML = `
      <header class="bar"><div class="wrap"><div class="mini">${c.cafe.logo ? `<img src="${esc(c.cafe.logo)}" alt="">` : esc(initials)}</div>
        <div class="name"><b>${esc(c.cafe.name)}</b><small>${c.table.kind === 'counter' ? 'Takeaway · pickup at counter' : `Table ${esc(c.table.label)} · Dine-in`}</small></div>
        <button class="round" data-act="search" aria-label="Search the menu">${ICON.search}</button>
        <button class="round" data-act="cart" aria-label="View cart">${ICON.cart}<span class="count" id="count" hidden></span></button></div></header>
      <section class="wrap hero"><div class="hero-card">
        <div class="logo-card">${c.cafe.logo ? `<img src="${esc(c.cafe.logo)}" alt="${esc(c.cafe.name)} logo">` : `<span class="initials">${esc(initials)}</span>`}</div>
        <div class="title">${esc(p.title || 'Menu')}</div>
        <h1 class="welcome">${esc((p.welcome || 'Welcome to {cafe}').replace('{cafe}', c.cafe.name))}</h1>
        ${p.tagline ? `<p class="tagline">${esc(p.tagline)}</p>` : ''}
        ${(c.menus_now || []).length ? `<p class="tagline"><b>Now serving:</b> ${c.menus_now.map(m => `${esc(m.name)} menu (till ${esc(m.to)})`).join(' · ')}</p>` : ''}
        <div class="chips"><span>${c.table.kind === 'counter' ? ICON.bag + 'Takeaway' : ICON.pin + `Table ${esc(c.table.label)}`}</span>${c.table.floor && c.table.kind !== 'counter' ? `<span>${esc(c.table.floor)}</span>` : ''}<span>${c.table.kind === 'counter' ? 'Pickup at counter' : ICON.dine + 'Dine-in'}</span>${p.instagram ? `<a class="ig" href="https://instagram.com/${esc(String(p.instagram).replace(/^@/, '').replace(/[^\w.]/g, ''))}" target="_blank" rel="noopener">${ICON.ig}${esc(p.instagram)}</a>` : ''}</div></div>
        ${!c.ordering.enabled ? `<div class="loc bad" style="width:100%"><div class="t"><b>Ordering here is not available</b>${esc(c.ordering.why)} You can still browse the menu.</div></div>` : ''}
        ${c.ordering.prepay && c.ordering.enabled ? '<div class="loc idle" style="width:100%"><div class="t"><b>Takeaway is paid online</b>Pay by UPI when you place the order. No cash on delivery.</div></div>' : ''}
        <div id="loc" style="width:100%"></div><div id="mine" style="width:100%"></div>
      </section>
      <main class="wrap" id="main"></main><div class="cartbar" id="cartbar"></div>`;
    drawLoc();
  }
  // on a computer the category strip scrolls with the mouse wheel and can be dragged sideways
  function slide(bar) {
    if (!bar) return;
    bar.addEventListener('wheel', e => { if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); bar.scrollLeft += e.deltaY; }, { passive: false });
    let x0 = null, s0 = 0, moved = false;
    bar.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button !== 0) return; x0 = e.clientX; s0 = bar.scrollLeft; moved = false; });
    bar.addEventListener('pointermove', e => { if (x0 === null) return; const dx = e.clientX - x0; if (Math.abs(dx) > 5) moved = true; if (moved) bar.scrollLeft = s0 - dx; });
    const end = () => { x0 = null; }; bar.addEventListener('pointerup', end); bar.addEventListener('pointerleave', end);
    bar.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
  function drawMenu() {
    const q = S.q.trim().toLowerCase();
    const items = S.ctx.items.filter(i => (!q || i.name.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q)) && (!S.veg || i.diet === 'veg'));
    const cats = [...new Set(S.ctx.items.map(i => i.cat))], keep = $('#gcats')?.scrollLeft || 0, hasVeg = S.ctx.items.some(i => i.diet !== 'veg');
    $('#main').innerHTML = `<div class="sticky"><div class="search" id="sbox" ${S.q || S.searchOpen ? '' : 'hidden'}>${ICON.search}<input id="q" type="search" placeholder="Search dishes…" value="${esc(S.q)}" aria-label="Search the menu"></div>
      <div class="catrow"><nav class="cats" id="gcats">${cats.map((c, i) => { const k = items.filter(x => x.cat === c).length; return k ? `<button data-cat="${i}" class="${S.cat === i ? 'on' : ''}">${esc(c)}<i>${k}</i></button>` : ''; }).join('')}</nav>
      ${hasVeg ? `<button class="vegsw ${S.veg ? 'on' : ''}" data-act="veg" aria-pressed="${!!S.veg}"><span class="diet veg"></span>Veg</button>` : ''}</div></div>
      ${cats.map((c, i) => { const list = items.filter(x => x.cat === c); return list.length ? `<section class="sec" id="cat${i}" data-sec="${i}"><h2>${esc(c)}<span>${list.length} item${list.length > 1 ? 's' : ''}</span></h2><div class="list">${list.map(row).join('')}</div></section>` : ''; }).join('') || `<p class="empty">${S.ctx.items.length ? (S.veg ? 'No veg dishes match.' : 'No dishes match your search.') : 'The menu is being prepared. Please ask the staff.'}</p>`}
      <p class="foot">Prices ${S.ctx.gst && S.ctx.gst.on !== false ? (S.ctx.gst.mode === 'inclusive' ? 'include' : 'are before') + ' GST' : 'are final'} · Powered by <b>PIXBN Plus</b></p>`;
    $('#gcats').scrollLeft = keep;
    slide($('#gcats')); spy();
    $('#q')?.addEventListener('input', e => { S.q = e.target.value; const pos = e.target.selectionStart; drawMenu(); const i = $('#q'); i.focus(); i.setSelectionRange(pos, pos); });
    drawCartBar();
  }
  // highlight the category being read, and keep its chip in view
  let spyObs = null;
  function spy() {
    if (!('IntersectionObserver' in window)) return; spyObs?.disconnect();
    spyObs = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) setCat(Number(e.target.dataset.sec)); }, { rootMargin: '-150px 0px -60% 0px' });
    document.querySelectorAll('.sec').forEach(s => spyObs.observe(s));
  }
  function setCat(i) { if (S.cat === i) return; S.cat = i; const bar = $('#gcats'); if (!bar) return;
    bar.querySelectorAll('button').forEach(b => { const on = Number(b.dataset.cat) === i; b.classList.toggle('on', on); if (on) bar.scrollTo({ left: b.offsetLeft - bar.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }); }); }
  function row(i) {
    const n = S.cart.get(i.id) || 0;
    const ctl = i.sold_out ? '<button class="add" disabled>SOLD OUT</button>' : n ? `<span class="step"><button data-dec="${i.id}" aria-label="Remove one">−</button><span>${n}</span><button data-inc="${i.id}" aria-label="Add one">+</button></span>` : `<button class="add" data-inc="${i.id}">ADD</button>`;
    return `<article class="item ${i.sold_out ? 'soldout' : ''} ${n ? 'in' : ''}"><div class="info"><div class="nm"><span class="diet ${esc(i.diet)}" title="${i.diet === 'veg' ? 'Veg' : i.diet === 'egg' ? 'Contains egg' : 'Non-veg'}"></span><span>${esc(i.name)}</span></div>
      <div class="pr">${money(i.price)}</div>${i.desc ? `<div class="ds">${esc(i.desc)}</div>` : ''}</div>
      <div class="pic"><div class="ph">${i.photo ? `<img src="${esc(i.photo)}" alt="" loading="lazy" data-art="${i.id}">` : PBArt.svg(i)}</div><div class="ctl">${ctl}</div></div></article>`;
  }
  function drawCartBar() {
    const n = count(); const c = $('#count'); c.hidden = !n; c.textContent = n;
    $('#cartbar').innerHTML = n ? `<button class="btn primary lg" data-act="cart"><span class="cb-l"><span class="cb-n">${n}</span><span><b>${money(subtotal())}</b><small>${n} item${n > 1 ? 's' : ''} added</small></span></span><span class="cb-r">View cart ${ICON.cart}</span></button>` : '';
    if (n !== S.lastN) { const b = $('#cartbar .btn'); if (b && S.lastN != null && n > S.lastN) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); } S.lastN = n; }
  }
  // GST per dish (or off for the whole shop), same rules as the bill
  // takeaway (counter QR) orders carry the café's parcel charge, per order or per item
  const parcel = () => { const p = S.ctx.parcel; if (!p || !count()) return 0; return p.mode === 'item' ? Math.round(p.amount * count() * 100) / 100 : p.amount; };
  function bill() { const g = S.ctx.gst; let tax = 0, sub = 0;
    const lines = [...S.cart].map(([id, q]) => { const it = item(id); return it && { amt: it.price * q, gst: it.gst }; }).filter(Boolean);
    const pc = parcel(); if (pc) lines.push({ amt: pc, gst: null });
    for (const l of lines) { const amt = l.amt; sub += amt; const r = g.on === false ? 0 : (l.gst != null ? l.gst : g.rate) / 100; tax += g.mode === 'inclusive' ? amt - amt / (1 + r) : amt * r; }
    tax = Math.round(tax * 100) / 100; return { tax, parcel: pc, total: g.mode === 'inclusive' ? Math.round(sub * 100) / 100 : Math.round((sub + tax) * 100) / 100 }; }

  // ---------- cart sheet ----------
  function openCart() {
    if (!count()) { toast('Your cart is empty. Tap ADD on any dish.'); return; }
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    const counter = S.ctx.table.kind === 'counter';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><div class="row"><h2>Your order</h2><button class="round sm" data-x aria-label="Close">${ICON.x}</button></div><div id="lines"></div>
      ${counter ? `<label>Your name (for pickup)<input id="cn" maxlength="80" autocomplete="name" value="${esc(ls.get('pbg.name', ''))}"></label>` : ''}
      <label>Phone (optional): for your bill on WhatsApp &amp; loyalty points<input id="ph" type="tel" inputmode="tel" maxlength="14" autocomplete="tel" value="${esc(ls.get('pbg.phone', ''))}"></label>
      <label>Note for the kitchen<input id="note" maxlength="200" placeholder="e.g. less spicy, no onion"></label>
      <div id="sum"></div>
      ${counter && S.ctx.upi ? `<div class="card pay-step"><b>Pay online first (no cash on delivery)</b>
        <a class="btn primary lg" id="upiPay" style="display:flex;align-items:center;justify-content:center;text-decoration:none">Pay by UPI</a>
        <div class="muted">Opens GPay, PhonePe, Paytm or any UPI app. After paying, copy the <b>UPI transaction ID</b> (12-digit UTR / reference number) from the app.</div>
        <label>UPI transaction ID<input id="utr" inputmode="numeric" autocomplete="off" maxlength="30" placeholder="e.g. 412345678901"></label></div>` : ''}
      <div id="sloc"></div><button class="btn primary lg" id="place">Place order</button>
      <p class="muted" style="text-align:center;margin:0">${S.ctx.geofence.enabled ? `Orders are accepted only within ${S.ctx.geofence.radius_m} m of the café.` : ''}</p></div>`;
    document.body.append(bg);
    const draw = () => {
      if (!count()) { bg.remove(); drawMenu(); return; }
      bg.querySelector('#lines').innerHTML = [...S.cart].map(([id, q]) => { const i = item(id); return `<div class="line"><div class="grow"><b>${esc(i.name)}</b><div class="muted">${money(i.price)} each</div></div><span class="step"><button data-dec="${id}">−</button><span>${q}</span><button data-inc="${id}">+</button></span><b>${money(i.price * q)}</b></div>`; }).join('');
      const sub = subtotal(), b = bill(), g = S.ctx.gst;
      bg.querySelector('#sum').innerHTML = `<div class="row muted"><span>Items</span><span>${money(sub)}</span></div>${b.parcel ? `<div class="row muted"><span>📦 ${esc(S.ctx.parcel.label)}</span><span>${money(b.parcel)}</span></div>` : ''}${g.on !== false && b.tax > 0 ? `<div class="row muted"><span>GST${g.mode === 'inclusive' ? ' (included)' : ''}</span><span>${money(b.tax)}</span></div>` : ''}<div class="row tot"><span>Total</span><span>${money(b.total)}</span></div>`;
      bg.querySelector('#sloc').innerHTML = !S.ctx.ordering.enabled ? `<div class="loc bad"><div class="t">${esc(S.ctx.ordering.why)}</div></div>` : canOrder() ? '' : $('#loc').innerHTML;
      const up = bg.querySelector('#upiPay');
      if (up) { up.href = `upi://pay?pa=${encodeURIComponent(S.ctx.upi.id)}&pn=${encodeURIComponent(S.ctx.upi.name)}&am=${b.total.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Takeaway order')}`; up.textContent = `Pay ${money(b.total)} by UPI`; }
      const btn = bg.querySelector('#place'); btn.disabled = S.busy || !S.ctx.ordering.enabled;
      btn.textContent = S.busy ? 'Placing order…' : !S.ctx.ordering.enabled ? 'Ordering not available' : canOrder() ? (counter ? `I've paid · place order` : `Place order · ${money(b.total)}`) : 'Check location & place order';
    };
    bg.addEventListener('click', async e => {
      if (e.target === bg || e.target.closest('[data-x]')) return bg.remove();
      const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
      if (inc || dec) { e.stopPropagation(); change(Number((inc || dec).dataset.inc || (inc || dec).dataset.dec), inc ? 1 : -1); draw(); }
      if (e.target.closest('[data-act="loc"]')) { await checkLocation(); draw(); }
      if (e.target.id === 'place') {
        const name = bg.querySelector('#cn')?.value.trim() || '';
        if (counter && !name) { toast('Please enter your name for the pickup order.', true); return; }
        if (counter) ls.set('pbg.name', name);
        const phone = bg.querySelector('#ph').value.trim(); ls.set('pbg.phone', phone);
        const utr = (bg.querySelector('#utr')?.value || '').replace(/\s+/g, '');
        if (counter && !/^[A-Za-z0-9]{10,30}$/.test(utr)) { toast('Pay by UPI first, then type the UPI transaction ID from your payment app.', true); bg.querySelector('#utr')?.focus(); return; }
        S.busy = true; draw();
        try {
          if (!(await checkLocation())) { toast(S.loc.res?.reason || 'We could not confirm you are at the café.', true); return; }
          const ref = ls.get('pbg.pending.' + T, null) || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
          ls.set('pbg.pending.' + T, ref);
          // a random id kept on this phone, so the waiter can see whether a later order comes from the same phone
          let dev = ls.get('pbg.dev', null); if (!dev) { dev = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9-]/g, '').slice(0, 36); ls.set('pbg.dev', dev); }
          const r = await api('order', { items: [...S.cart].map(([id, qty]) => ({ id, qty })), note: bg.querySelector('#note').value, customer: name, phone, utr, device: dev, location: S.coords, client_ref: ref });
          ls.set('pbg.pending.' + T, null);
          S.cart.clear(); saveCart(); S.mine = [r.order.key, ...S.mine.filter(k => k !== r.order.key)].slice(0, 10); ls.set('pbg.mine.' + T, S.mine);
          bg.remove(); drawMenu(); await loadMine(); toast(r.order.state === 'pending' ? `Order #${r.order.number} sent! A waiter will confirm it shortly.` : `Order #${r.order.number} sent to the kitchen!`); $('#mine').scrollIntoView({ behavior: 'smooth' });
        } catch (err) {
          if (err.status) { ls.set('pbg.pending.' + T, null); toast(err.message, true); if (err.data?.geofence) { S.loc = { state: err.data.geofence.code, res: err.data.geofence }; drawLoc(); } if (err.status === 409) reloadMenu(); }
          else toast("You seem to be offline. Your cart is saved; tap Place order again when you're back online.", true);
        } finally { S.busy = false; if (document.body.contains(bg)) draw(); }
      }
    });
    draw();
  }
  function change(id, d) { const n = (S.cart.get(id) || 0) + d; if (n > 0) S.cart.set(id, Math.min(50, n)); else S.cart.delete(id); saveCart(); drawMenu(); }
  async function reloadMenu() { try { S.ctx = await api('menu'); drawMenu(); } catch { /* offline */ } }

  // ---------- my orders ----------
  const FINAL = ['rejected', 'cancelled', 'paid', 'served'];
  async function loadMine() {
    if (!S.mine.length) { $('#mine').innerHTML = ''; return; }
    try { S.orders = await api('status', null, '&keys=' + S.mine.join(',')); } catch { return; }
    const today = new Date().toDateString();
    const list = S.orders.filter(o => new Date(o.created_at).toDateString() === today);
    const label = o => ({ pending: ['Waiting for the waiter to confirm', 'warn'], rejected: ['Not accepted' + (o.reason ? ': ' + o.reason : ''), 'bad'], cancelled: ['Cancelled', 'bad'],
      new: ['Confirmed · sent to the kitchen', ''], preparing: ['Preparing', 'warn'], ready: [o.kind === 'takeaway' ? 'Ready: collect at the counter' : 'Ready', 'ok'], served: [o.kind === 'takeaway' ? 'Collected' : 'Served', 'ok'], paid: ['Paid · thank you!', 'ok'] })[o.state] || [o.state, ''];
    const active = list.some(o => !['rejected', 'cancelled'].includes(o.state));
    $('#mine').innerHTML = list.length ? `<div class="card" style="text-align:left"><b>Your orders today</b>${list.map(o => { const [l, c] = label(o); return `<div class="line"><div class="grow">Order #${o.number} · ${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}<div class="muted">${money(o.total)}${o.prepaid ? ' · paid online' : ''}</div></div><span class="chip ${c}">${esc(l)}</span></div>`; }).join('')}
      ${active && S.ctx.table.kind === 'table' ? `<div class="row"><button class="btn" style="flex:1" data-req="waiter">🙋 Call waiter</button><button class="btn" style="flex:1" data-req="bill">🧾 Ask for bill</button></div><div class="muted" style="text-align:center">Pay at the table or the counter when you're done.</div>` : ''}</div>` : '';
  }

  // ---------- events ----------
  document.addEventListener('click', async e => {
    if (e.target.closest('.sheet-bg')) return;
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), cat = e.target.closest('[data-cat]'), act = e.target.closest('[data-act]')?.dataset.act, rq = e.target.closest('[data-req]');
    if (inc) change(Number(inc.dataset.inc), 1);
    if (dec) change(Number(dec.dataset.dec), -1);
    if (cat) { setCat(Number(cat.dataset.cat)); document.getElementById('cat' + cat.dataset.cat)?.scrollIntoView({ behavior: 'smooth' }); }
    if (act === 'cart') openCart();
    if (act === 'veg') { S.veg = !S.veg; S.cat = null; drawMenu(); }
    if (act === 'loc') checkLocation();
    if (act === 'search') { S.searchOpen = true; const b = $('#sbox'); b.hidden = false; $('#q').focus(); b.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    if (rq) {
      if (!(await checkLocation())) { toast(S.loc.res?.reason || 'We could not confirm you are at the café.', true); return; }
      try { await api('request', { type: rq.dataset.req, location: S.coords }); toast(rq.dataset.req === 'bill' ? 'Bill requested. Someone will bring it shortly.' : 'A staff member is on the way.'); }
      catch (err) { toast(err.message, true); }
    }
  });

  document.addEventListener('error', e => { const img = e.target; if (img.tagName === 'IMG' && img.dataset.art && S.ctx) { const it = item(Number(img.dataset.art)); if (it) img.outerHTML = PBArt.svg(it); } }, true);
  (async () => {
    try { S.ctx = await api('menu'); }
    catch (e) { $('#app').innerHTML = `<div class="wrap"><div class="card" style="text-align:center;margin-top:40px"><h2>Sorry!</h2><p>${esc(e.status ? e.message : "We couldn't load the menu. Check your internet and try again.")}</p><button class="btn primary" onclick="location.reload()">Try again</button></div></div>`; return; }
    cur = S.ctx.currency || '₹';
    for (const id of [...S.cart.keys()]) if (!item(id) || item(id).sold_out) S.cart.delete(id);
    shell(); drawMenu(); checkLocation(); loadMine();
    setInterval(() => { if (!document.hidden && S.orders.some(o => !FINAL.includes(o.state))) loadMine(); }, 8000);
  })();
})();
