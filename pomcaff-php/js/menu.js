'use strict';
// QR menu: offer items + combos → cart → confirm order (with a won PomCaff code) → live order
// status, spin & win and rating. Orders work only from the café's own table QR link (?k=…) and
// while the café is open; other visitors can look at the menu.
(async () => {
  const { $, esc, api, me, toast, safeImg, stars } = PC;
  const qs = new URLSearchParams(location.search);
  const cafeId = parseInt(qs.get('c'), 10);
  const table = (qs.get('t') || '').slice(0, 12);
  const qrKey = (qs.get('k') || '').slice(0, 20);
  const KEY = 'pc_cart_' + cafeId, OKEY = 'pc_order_' + cafeId;
  const rupee = n => '₹' + Number(n).toLocaleString('en-IN');

  let menu, cart = JSON.parse(sessionStorage.getItem(KEY) || '{}'); // key "item:3" / "combo:7" -> qty
  let promo = '', quote = null, poll;
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(cart));
  const lines = () => Object.entries(cart).filter(([, q]) => q > 0).map(([k, qty]) => { const [type, id] = k.split(':'); return { type, id: +id, qty }; });
  const find = (type, id) => type === 'combo' ? menu.combos.find(c => c.id === id) : menu.items.find(i => i.id === id);
  const priceOf = (type, id) => { const x = find(type, id); return x ? x.price : 0; };
  const nameOf = (type, id) => { const x = find(type, id); return x ? (type === 'combo' ? x.title : x.name) : ''; };

  function view(v) {
    for (const id of ['v-menu', 'v-confirm', 'v-done']) $('#' + id).hidden = id !== 'v-' + v;
    $('#cartbar').hidden = v !== 'menu' || !lines().length || !canOrder;
    scrollTo({ top: v === 'menu' ? 0 : $('.m-main').offsetTop - 70 });
  }

  // ---------- load ----------
  if (!cafeId) { $('#m-name').textContent = 'Scan the QR code on your table'; return; }
  const menuUrl = '/menu/' + cafeId + '?' + new URLSearchParams({ t: table, k: qrKey });
  try { menu = await api(menuUrl); }
  catch (e) { $('#m-name').textContent = e.message; return; }
  const c = menu.cafe;
  document.title = c.name + ' · Menu · PomCaff';
  $('#m-name').textContent = c.name;
  $('#m-where').textContent = [c.area, c.city].filter(Boolean).join(', ');
  if (c.photo) $('#m-photo').src = safeImg(c.photo);
  const ord = menu.ordering;
  const canOrder = ord.qr && ord.open;
  const minSpin = menu.spinMinOrder;
  if (ord.table) { $('#m-table').hidden = false; $('#m-table').textContent = 'Table ' + ord.table; $('#o-table').value = ord.table; $('#o-table').readOnly = true; }
  if (ord.hours) $('#m-where').textContent += ' · ' + ord.hours;
  const status = $('#m-status');
  if (!ord.qr) { status.hidden = false; status.className = 'msg'; status.innerHTML = `<b>To order, scan the QR code on your table at ${esc(c.name)}.</b> Orders are taken only from the café's table QR codes. You can look at the menu here.<br><a class="btn btn-gold btn-sm" href="/scan" style="margin-top:10px">Scan table QR</a>`; }
  else if (!ord.open) { status.hidden = false; status.className = 'msg err'; status.innerHTML = `<b>${esc(c.name)} is closed right now.</b> ${ord.hours ? 'Hours: ' + esc(ord.hours) + '. ' : ''}Please order when it opens.`; }
  if (menu.promos.length) {
    $('#m-promos').hidden = false;
    $('#m-promos').innerHTML = `<p class="m-win-h">Order <b>${rupee(minSpin)}+</b> to spin and win one of these:</p>` +
      menu.promos.map(p => `<div class="m-promo"><b>${esc(p.label)}</b>${p.minBill ? ` on ₹${p.minBill}+` : ''}<small>code lasts ${p.validDays} day${p.validDays > 1 ? 's' : ''}</small></div>`).join('');
  }
  // A won code from My account (?v=PC-…) is used at checkout.
  const useCode = code => { promo = code; $('#promo').value = code; };
  const v = (qs.get('v') || '').toUpperCase();
  if (/^PC-[0-9A-F]{4}-[0-9A-F]{4}$/.test(v)) { useCode(v); if (canOrder) toast('Your code will be applied when you confirm the order'); }
  const { user } = await me();
  if (!user || user.role !== 'customer') $('#login-tip').hidden = false;
  $('#login-tip a')?.setAttribute('href', '/login?next=' + encodeURIComponent(location.pathname + location.search));
  // drop cart lines that are no longer on the menu
  for (const k of Object.keys(cart)) { const [t, id] = k.split(':'); if (!find(t, +id)) delete cart[k]; }

  const stepper = (key, qty) => !canOrder ? '' : qty > 0
    ? `<span class="step"><button type="button" data-dec="${key}" aria-label="Less">−</button><span>${qty}</span><button type="button" data-inc="${key}" aria-label="More">+</button></span>`
    : `<button type="button" class="add-btn" data-inc="${key}">Add</button>`;

  function drawMenu() {
    $('#sec-items').hidden = !menu.items.length;
    $('#g-items').innerHTML = menu.items.map(i => `<div class="m-card"><img loading="lazy" src="${safeImg(i.photo || c.photo)}" alt="">
      <div><h3>${esc(i.name)}</h3><p class="d">${esc(i.description)}</p><div class="row"><span class="pr"><b>${rupee(i.price)}</b>${i.originalPrice ? `<s>${rupee(i.originalPrice)}</s>` : ''}</span>
      <span data-slot="item:${i.id}">${stepper('item:' + i.id, cart['item:' + i.id] || 0)}</span></div></div></div>`).join('');
    $('#sec-combos').hidden = !menu.combos.length;
    $('#g-combos').innerHTML = menu.combos.map(o => `<div class="m-card"><img loading="lazy" src="${safeImg(o.photo)}" alt="">
      <div><h3>${esc(o.title)}</h3><p class="d">${esc(o.items)}</p><div class="row"><span class="pr"><b>${rupee(o.price)}</b>${o.originalPrice > o.price ? `<s>${rupee(o.originalPrice)}</s>` : ''}</span>
      <span data-slot="combo:${o.id}">${stepper('combo:' + o.id, cart['combo:' + o.id] || 0)}</span></div></div></div>`).join('');
    if (!menu.items.length && !menu.combos.length) $('#g-items').parentElement.insertAdjacentHTML('beforebegin', '<p class="empty">This café has no offer items or combos right now. Please ask the staff.</p>');
    drawBar();
  }
  function drawBar() {
    const ls = lines();
    const n = ls.reduce((a, l) => a + l.qty, 0);
    const total = ls.reduce((a, l) => a + priceOf(l.type, l.id) * l.qty, 0);
    $('#cb-count').textContent = `${n} item${n === 1 ? '' : 's'}`;
    $('#cb-total').textContent = rupee(total);
    $('#cb-spin').textContent = menu.promos.length ? (total >= minSpin ? '✦ Earns a spin' : `Add ${rupee(minSpin - total)} more for a spin`) : '';
    $('#cartbar').hidden = $('#v-menu').hidden || !n || !canOrder;
  }
  function change(key, d) {
    cart[key] = Math.max(0, Math.min(20, (cart[key] || 0) + d));
    if (!cart[key]) delete cart[key];
    save();
    for (const slot of document.querySelectorAll(`[data-slot="${key}"]`)) slot.innerHTML = stepper(key, cart[key] || 0);
    drawBar();
    if (!$('#v-confirm').hidden) { if (!lines().length) { view('menu'); return; } drawConfirm(); }
  }
  document.addEventListener('click', e => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    if (inc) change(inc.dataset.inc, 1);
    if (dec) change(dec.dataset.dec, -1);
  });

  // ---------- confirm order ----------
  function billHtml(q) {
    return `<div><span>Subtotal</span><span>${rupee(q.subtotal)}</span></div>` +
      (q.discount ? `<div class="disc"><span>Promo ${esc(q.promo?.code || q.promoCode || '')}${q.promo?.label || q.promoLabel ? ' · ' + esc(q.promo?.label || q.promoLabel) : ''}</span><span>− ${rupee(q.discount)}</span></div>` : '') +
      `<div class="tot"><span>To pay</span><span>${q.discount ? `<span class="was">${rupee(q.subtotal)}</span>` : ''}<b>${rupee(q.total)}</b></span></div>`;
  }
  async function drawConfirm() {
    $('#c-lines').innerHTML = lines().map(l => { const key = `${l.type}:${l.id}`; const p = priceOf(l.type, l.id);
      return `<div class="c-line"><div><b>${esc(nameOf(l.type, l.id))}</b><small>${l.type === 'combo' ? 'Combo' : 'Offer item'} · ${rupee(p)} each</small></div>
      <span data-slot="${key}">${stepper(key, l.qty)}</span><span class="amt">${rupee(p * l.qty)}</span></div>`; }).join('');
    try {
      quote = await api(`/menu/${cafeId}/quote`, { body: { lines: lines(), promo } });
      $('#bill').innerHTML = billHtml(quote) + (menu.promos.length ? `<p class="spin-hint ${quote.total >= minSpin ? 'ok' : ''}">${quote.total >= minSpin ? `✦ This order earns a spin to win a ${esc(c.name)} coupon.` : `Orders of ${rupee(minSpin)} or more earn a spin. Add ${rupee(minSpin - quote.total)} more.`}</p>` : '');
      const m = $('#promo-msg');
      if (quote.promo.code) { m.hidden = false; m.className = 'msg ' + (quote.promo.ok ? 'ok' : 'err'); m.textContent = quote.promo.message; }
      else m.hidden = true;
    } catch (e) { toast(e.message); if (e.status === 409) { menu = await api('/menu/' + cafeId); drawMenu(); view('menu'); } }
  }
  $('#to-confirm').onclick = () => { view('confirm'); drawConfirm(); };
  $('#back-menu').onclick = () => { drawMenu(); view('menu'); };
  $('#c-promo').onsubmit = e => { e.preventDefault(); promo = $('#promo').value.trim(); drawConfirm(); };

  $('#c-form').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#place'), msg = $('#o-msg');
    msg.hidden = true; btn.disabled = true;
    try {
      const out = await api(`/menu/${cafeId}/order`, { body: { lines: lines(), promo: quote?.promo?.ok ? promo : '', name: $('#o-name').value, table: $('#o-table').value, phone: $('#o-phone').value, note: $('#o-note').value, qrTable: table, qrKey } });
      localStorage.setItem(OKEY, out.token);
      // Remember recent orders on this phone so /spin can find an unspun one later.
      try { const t = JSON.parse(localStorage.getItem('pc_orders') || '[]').filter(x => x !== out.token); t.unshift(out.token); localStorage.setItem('pc_orders', JSON.stringify(t.slice(0, 10))); } catch {}
      cart = {}; save(); promo = ''; $('#promo').value = '';
      showOrder(out.token, out.order, out.spin);
    } catch (err) { msg.textContent = err.message; msg.hidden = false; }
    finally { btn.disabled = false; }
  };

  // ---------- order status, spin and rating ----------
  let orderToken = '';
  function drawSpin(o, sp) {
    const el = $('#d-spin');
    if (!sp || ['nowheel', 'cancelled'].includes(sp.state) || o.status === 'cancelled') { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = {
      ready: `<p><b>You earned a spin!</b>Spin ${esc(c.name)}'s wheel to win one of their coupons. It also enters you in the lucky draw.</p><a class="btn btn-gold btn-sm" href="/spin?o=${orderToken}">Spin &amp; win <span class="arr">→</span></a>`,
      waiting: `<p><b>Spin &amp; win</b>This order earns a spin. It unlocks when the café accepts your order.</p>`,
      small: `<p><b>Spin &amp; win</b>Orders of ${rupee(sp.minOrder)} or more earn a spin to win a ${esc(c.name)} coupon. This one was ${rupee(sp.short)} short.</p>`,
      spun: `<p><b>Spun</b>You have used the spin for this order. <a href="/wallet">See My account</a>.</p>`,
      expired: `<p><b>Spin expired</b>The spin for this order was not used in time.</p>`,
      other: `<p><b>Spin &amp; win</b>This order's spin belongs to another account.</p>`,
    }[sp.state] || '';
  }
  let rated = false;
  function drawRate(r) {
    const el = $('#d-rate');
    if (r.rating) { el.hidden = false; el.innerHTML = `<p>You rated this order <span class="stars">${stars(r.rating.stars)}</span>. Thank you!</p>`; rated = true; return; }
    if (!r.canRate || rated) { el.hidden = !rated; return; }
    if (el.dataset.on) return;
    el.dataset.on = '1'; el.hidden = false;
    el.innerHTML = `<form id="rate-form"><p><b>How was it?</b> Rate ${esc(c.name)}</p>
      <div class="star-pick" role="radiogroup" aria-label="Stars">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
      <input class="input" id="rate-text" maxlength="300" placeholder="Tell others what you liked (optional)"><button class="btn btn-gold btn-sm" type="submit" disabled>Send rating</button></form>`;
    let pick = 0;
    el.querySelectorAll('[data-star]').forEach(b => b.onclick = () => {
      pick = +b.dataset.star;
      el.querySelectorAll('[data-star]').forEach(x => x.classList.toggle('on', +x.dataset.star <= pick));
      el.querySelector('[type=submit]').disabled = false;
    });
    $('#rate-form').onsubmit = async e => {
      e.preventDefault();
      try { await api(`/order/${orderToken}/rate`, { body: { stars: pick, comment: $('#rate-text').value } }); drawRate({ rating: { stars: pick } }); toast('Thanks for rating!'); }
      catch (err) { toast(err.message); }
    };
  }
  function drawOrder(o, sp) {
    drawSpin(o, sp);
    $('#d-num').textContent = '#' + o.number;
    $('#d-where').textContent = `${c.name} · Table ${o.table} · ${o.name}`;
    const steps = ['new', 'accepted', 'ready', 'done'], at = steps.indexOf(o.status);
    document.querySelectorAll('#d-track li').forEach((li, i) => li.classList.toggle('on', at >= i));
    $('#d-cancel').hidden = o.status !== 'cancelled';
    $('#d-bill').innerHTML = o.lines.map(l => `<div><span>${l.qty} × ${esc(l.name)}</span><span>${rupee(l.amount)}</span></div>`).join('') + billHtml(o);
  }
  function showOrder(token, order, sp) {
    orderToken = token; rated = false; delete $('#d-rate').dataset.on; $('#d-rate').hidden = true;
    view('done');
    if (order) drawOrder(order, sp);
    clearInterval(poll);
    const tick = async () => {
      try {
        const r = await api('/order/' + token);
        drawOrder(r.order, r.spin); drawRate(r);
        if (r.order.status === 'cancelled' || (r.order.status === 'done' && r.spin.state !== 'ready' && r.spin.state !== 'waiting')) clearInterval(poll);
      } catch { clearInterval(poll); }
    };
    tick();
    poll = setInterval(tick, 8000);
  }
  $('#new-order').onclick = () => { clearInterval(poll); localStorage.removeItem(OKEY); drawMenu(); view('menu'); };

  drawMenu();
  const open = localStorage.getItem(OKEY);
  if (open && !promo) { // arriving with a coupon to use: go straight to the menu (the open order stays saved)
    try { const r = await api('/order/' + open); if (!['done', 'cancelled'].includes(r.order.status) && Date.now() - r.order.createdAt < 6 * 3600e3) { showOrder(open, r.order); return; } } catch {}
    localStorage.removeItem(OKEY);
  }
  view('menu');
})();
