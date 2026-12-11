'use strict';
// QR menu: offer items + combos → cart → confirm order with a PomCaff coupon code → live order status.
(async () => {
  const { $, esc, api, toast, safeImg } = PC;
  const qs = new URLSearchParams(location.search);
  const cafeId = parseInt(qs.get('c'), 10);
  const table = (qs.get('t') || '').slice(0, 12);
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
    $('#cartbar').hidden = v !== 'menu' || !lines().length;
    scrollTo({ top: v === 'menu' ? 0 : $('.m-main').offsetTop - 70 });
  }

  // ---------- load ----------
  if (!cafeId) { $('#m-name').textContent = 'Scan the QR code on your table'; return; }
  try { menu = await api('/menu/' + cafeId); }
  catch (e) { $('#m-name').textContent = e.message; return; }
  const c = menu.cafe;
  document.title = c.name + ' · Menu · PomCaff';
  $('#m-name').textContent = c.name;
  $('#m-where').textContent = [c.area, c.city].filter(Boolean).join(', ');
  if (c.photo) $('#m-photo').src = safeImg(c.photo);
  if (table) { $('#m-table').hidden = false; $('#m-table').textContent = 'Table ' + table; $('#o-table').value = table; }
  if (menu.promos.length) {
    $('#m-promos').hidden = false;
    $('#m-promos').innerHTML = menu.promos.map(p => `<div class="m-promo"><b>${esc(p.label)}</b>${p.minBill ? ` on ₹${p.minBill}+` : ''} · <button type="button" class="link-btn" data-claim="${p.id}">Get free code</button></div>`).join('');
  }
  // A coupon code from the wallet link (?v=PC-…) or claimed right here is used at checkout.
  const useCode = code => { promo = code; $('#promo').value = code; };
  const v = (qs.get('v') || '').toUpperCase();
  if (/^PC-[0-9A-F]{4}-[0-9A-F]{4}$/.test(v)) { useCode(v); toast('Your coupon will be applied when you confirm the order'); }
  document.addEventListener('pc:claimed', e => { if (e.detail.offer.cafe.id === cafeId) useCode(e.detail.code); });
  // drop cart lines that are no longer on the menu
  for (const k of Object.keys(cart)) { const [t, id] = k.split(':'); if (!find(t, +id)) delete cart[k]; }

  const stepper = (key, qty) => qty > 0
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
    $('#cartbar').hidden = $('#v-menu').hidden || !n;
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
      $('#bill').innerHTML = billHtml(quote);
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
      const out = await api(`/menu/${cafeId}/order`, { body: { lines: lines(), promo: quote?.promo?.ok ? promo : '', name: $('#o-name').value, table: $('#o-table').value, phone: $('#o-phone').value, note: $('#o-note').value } });
      localStorage.setItem(OKEY, out.token);
      // Remember recent orders on this phone so /spin can find an unspun one later.
      try { const t = JSON.parse(localStorage.getItem('pc_orders') || '[]').filter(x => x !== out.token); t.unshift(out.token); localStorage.setItem('pc_orders', JSON.stringify(t.slice(0, 10))); } catch {}
      cart = {}; save(); promo = ''; $('#promo').value = '';
      showOrder(out.token, out.order);
    } catch (err) { msg.textContent = err.message; msg.hidden = false; }
    finally { btn.disabled = false; }
  };

  // ---------- order status ----------
  let wheelOn = null, orderToken = '';
  async function drawSpin(o) {
    if (wheelOn === null) wheelOn = await api('/games').then(g => g.wheel.length > 0).catch(() => false);
    const el = $('#d-spin');
    if (!wheelOn || o.status === 'cancelled') { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = ['accepted', 'ready', 'done'].includes(o.status)
      ? `<p><b>You earned a spin!</b>Spin the PomCaff wheel to win a coupon. It also enters you in the lucky draw.</p><a class="btn btn-gold btn-sm" href="/spin?o=${orderToken}">Spin &amp; win <span class="arr">→</span></a>`
      : `<p><b>Spin &amp; win</b>Your spin unlocks when the café accepts this order.</p>`;
  }
  function drawOrder(o) {
    drawSpin(o);
    $('#d-num').textContent = '#' + o.number;
    $('#d-where').textContent = `${c.name} · Table ${o.table} · ${o.name}`;
    const steps = ['new', 'accepted', 'ready', 'done'], at = steps.indexOf(o.status);
    document.querySelectorAll('#d-track li').forEach((li, i) => li.classList.toggle('on', at >= i));
    $('#d-cancel').hidden = o.status !== 'cancelled';
    $('#d-bill').innerHTML = o.lines.map(l => `<div><span>${l.qty} × ${esc(l.name)}</span><span>${rupee(l.amount)}</span></div>`).join('') + billHtml(o);
  }
  function showOrder(token, order) {
    orderToken = token;
    view('done');
    if (order) drawOrder(order);
    clearInterval(poll);
    const tick = async () => {
      try { const r = await api('/order/' + token); drawOrder(r.order); if (['done', 'cancelled'].includes(r.order.status)) clearInterval(poll); }
      catch { clearInterval(poll); }
    };
    if (!order) tick();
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
