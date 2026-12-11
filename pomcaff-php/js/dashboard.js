'use strict';
(async () => {
  const { $, $$, esc, api, me, toast, header, footer, safeImg, shrinkImage } = PC;
  const session = await me();
  if (!session.user) { location.replace('/partner/login'); return; }
  if (session.user.role !== 'owner') { location.replace('/wallet'); return; }
  header('');
  footer();

  const rupee = n => '₹' + Number(n).toLocaleString('en-IN');
  const say = (el, text, cls = 'err') => { el.hidden = !text; el.className = 'msg ' + cls; el.textContent = text; };
  const num = id => $(id).value.trim();

  // ----- Add form: offer item / combo / voucher -----
  const HINT = {
    item: 'A single dish at an offer price. It shows on your QR menu.',
    combo: 'Two or more items together at one price. It shows on the PomCaff front page and your QR menu.',
    coupon: 'A discount diners can WIN on your spin wheel (never given free). It needs an end date. A won code works once, on your QR order only.',
  };
  let kind = 'item', photo = '', editing = null, cafePhoto = '';
  function setKind(k) {
    kind = k;
    $$('.kind-switch button').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
    $$('[data-for]').forEach(el => el.hidden = !el.dataset.for.split(' ').includes(k));
    $('#kind-hint').textContent = HINT[k];
    $('#until-label').textContent = k === 'coupon' ? 'Last day it can be won' : 'Valid until (optional)';
    if (!editing) $('#publish').textContent = k === 'item' ? 'Add to QR menu' : k === 'combo' ? 'Publish combo' : 'Publish coupon';
    drawSave();
  }
  $$('.kind-switch button').forEach(b => b.onclick = () => { if (!editing) setKind(b.dataset.kind); });

  function drawSave() {
    const real = +num('#a-real'), offer = +num('#a-offer');
    $('#save-line').textContent = real > offer && offer > 0 ? `Customers save ${rupee(real - offer)} (${Math.round((real - offer) * 100 / real)}% off)` : '';
  }
  $('#a-real').oninput = $('#a-offer').oninput = drawSave;

  function showPhoto(drop, url) {
    $('img', drop)?.remove();
    if (url) { const i = document.createElement('img'); i.src = safeImg(url); i.alt = ''; drop.prepend(i); }
  }
  async function upload(file) {
    const dataUrl = await shrinkImage(file);
    return (await api('/partner/upload', { body: { dataUrl } })).url;
  }
  $('#photo-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Uploading photo…'); photo = await upload(f); showPhoto($('#drop'), photo); toast('Photo added'); }
    catch (err) { toast(err.message); }
    e.target.value = '';
  };
  $('#cafe-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Uploading photo…'); cafePhoto = await upload(f); showPhoto($('#cafe-drop'), cafePhoto); toast('Photo added. Save profile to keep it.'); }
    catch (err) { toast(err.message); }
    e.target.value = '';
  };

  function fill(d = {}) {
    $('#a-name').value = d.name || ''; $('#a-items').value = (d.items || '').replace(/ \+ /g, ' + '); $('#a-title').value = d.title || '';
    $('#a-real').value = d.real || ''; $('#a-offer').value = d.offer || ''; $('#a-until').value = d.validUntil || '';
    $('#v-type').value = d.discountType || 'percent'; $('#v-val').value = d.discountValue || ''; $('#v-min').value = d.minBill || '';
    $('#v-days').value = d.validDays || ''; $('#v-stock').value = d.stock || '';
    drawSave();
  }
  function resetForm() {
    editing = null; photo = ''; fill(); showPhoto($('#drop'), '');
    $('#form-title').textContent = 'Add to PomCaff'; $('#cancel-edit').hidden = true; say($('#form-msg'), '');
    $$('.kind-switch button').forEach(b => b.disabled = false);
    setKind(kind);
  }
  $('#cancel-edit').onclick = resetForm;
  function startEdit(k, id, data, pic) {
    editing = { kind: k, id }; setKind(k); fill(data); photo = pic || ''; showPhoto($('#drop'), pic);
    $$('.kind-switch button').forEach(b => b.disabled = b.dataset.kind !== k);
    $('#form-title').textContent = 'Edit ' + (k === 'item' ? 'offer item' : k === 'combo' ? 'combo' : 'coupon');
    $('#publish').textContent = 'Save changes'; $('#cancel-edit').hidden = false; say($('#form-msg'), '');
    $('#add-form').scrollIntoView({ behavior: 'smooth' });
  }

  $('#add-form').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#publish'); btn.disabled = true; say($('#form-msg'), '');
    try {
      if (kind === 'item') {
        const body = { name: $('#a-name').value, originalPrice: num('#a-real'), price: num('#a-offer'), photo };
        if (!body.originalPrice) throw new Error('Add the real rate.');
        if (+body.price >= +body.originalPrice) throw new Error('The offer rate must be lower than the real rate.');
        if (editing) await api('/partner/items/' + editing.id, { method: 'PATCH', body }); else await api('/partner/items', { body });
        toast(editing ? 'Item updated' : 'Added to your QR menu'); loadItems();
      } else {
        const body = kind === 'combo'
          ? { kind, items: $('#a-items').value, title: $('#a-title').value, originalPrice: num('#a-real'), price: num('#a-offer'), validUntil: $('#a-until').value, photo }
          : { kind, discountType: $('#v-type').value, discountValue: num('#v-val'), minBill: num('#v-min'), validUntil: $('#a-until').value, validDays: num('#v-days'), stock: num('#v-stock'), photo };
        if (editing) await api('/partner/offers/' + editing.id, { method: 'PATCH', body }); else await api('/partner/offers', { body });
        toast(editing ? 'Saved' : kind === 'combo' ? 'Combo is live on PomCaff' : 'Coupon is on your spin wheel'); load();
      }
      resetForm();
    } catch (err) { say($('#form-msg'), err.message); }
    finally { btn.disabled = false; }
  };

  // ----- Lists -----
  let items = [], offers = [];
  async function loadItems() {
    items = (await api('/partner/items')).items;
    $('#items').innerHTML = items.length ? items.map(i => `<div class="my-offer ${i.active ? '' : 'off'}"><img src="${safeImg(i.photo || session.cafe?.photo)}" alt="">
      <div><h3>${esc(i.name)}</h3><div class="meta"><span><b>${rupee(i.price)}</b>${i.originalPrice ? ` <s>${rupee(i.originalPrice)}</s>` : ''}</span>${i.active ? '' : '<span><b>Hidden</b></span>'}</div></div>
      <div class="acts"><button type="button" class="btn btn-ghost btn-sm" data-iedit="${i.id}">Edit</button><button type="button" class="btn btn-ghost btn-sm" data-itoggle="${i.id}">${i.active ? 'Hide' : 'Show'}</button><button type="button" class="btn btn-ghost btn-sm" data-idel="${i.id}">Delete</button></div></div>`).join('')
      : '<p class="hint">No offer items yet. Add your first dish with the form.</p>';
  }
  $('#items').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = +(b.dataset.iedit || b.dataset.itoggle || b.dataset.idel); const it = items.find(x => x.id === id);
    try {
      if (b.dataset.iedit) startEdit('item', id, { name: it.name, real: it.originalPrice, offer: it.price }, it.photo);
      else if (b.dataset.itoggle) { await api('/partner/items/' + id, { method: 'PATCH', body: { active: !it.active } }); loadItems(); }
      else if (b.dataset.idel && confirm(`Delete “${it.name}” from your QR menu?`)) { await api('/partner/items/' + id, { method: 'DELETE' }); loadItems(); }
    } catch (err) { toast(err.message); }
  };

  async function load() {
    const [o, s] = await Promise.all([api('/partner/offers'), api('/partner/stats')]);
    offers = o.offers;
    $('#s-live').textContent = s.live; $('#s-claims').textContent = s.claims; $('#s-red').textContent = s.redeemed; $('#s-spins').textContent = s.spins;
    $$('.min-order').forEach(e => e.textContent = rupee(s.minOrder));
    $('#portal-link').textContent = s.web ? s.web.replace(/^https?:\/\//, '') : location.host + s.portal;
    $('#portal-link').href = s.web || s.portal;
    $('#wheel-note').innerHTML = s.wheel ? `✦ Your spin wheel has <b>${s.wheel}</b> coupon${s.wheel > 1 ? 's' : ''}. Diners spin after a QR order of ${rupee(s.minOrder)}+ that you accept.`
      : `Add a coupon (with an end date) to switch on your spin wheel. Diners spin after a QR order of ${rupee(s.minOrder)}+.`;
    $('#my-offers').innerHTML = offers.length ? offers.map(x => {
      const meta = x.kind === 'combo'
        ? `<span>Combo · <b>${rupee(x.price)}</b>${x.originalPrice ? ` <s>${rupee(x.originalPrice)}</s>` : ''}</span><span>${esc(x.items)}</span>`
        : `<span>Coupon · <b>${esc(x.badge)} off</b>${x.minBill ? ` · min ₹${x.minBill}` : ''}${x.validDays ? ` · code lasts ${x.validDays}d` : ''}</span><span>${x.claims} won · ${x.redeemed} redeemed${x.stock ? ` · ${Math.max(0, x.stock - x.claims)} of ${x.stock} left` : ''}</span>${x.discountType ? '' : '<span><b>Needs a discount: edit it</b></span>'}${x.validUntil && x.validUntil < new Date().toISOString().slice(0, 10) ? '<span><b>Ended</b></span>' : ''}`;
      return `<div class="my-offer ${x.active ? '' : 'off'}"><img src="${safeImg(x.photo)}" alt="">
      <div><h3>${esc(x.title)}</h3><div class="meta">${meta}${x.validUntil ? `<span>Until ${esc(x.validUntil)}</span>` : ''}${x.active ? '' : '<span><b>Paused</b></span>'}</div></div>
      <div class="acts"><button class="btn btn-ghost btn-sm" data-edit="${x.id}">Edit</button><button class="btn btn-ghost btn-sm" data-toggle="${x.id}">${x.active ? 'Pause' : 'Resume'}</button><button class="btn btn-ghost btn-sm" data-del="${x.id}">Delete</button></div></div>`;
    }).join('') : '<p class="hint">No combos or coupons yet. Add one with the form: it shows up on PomCaff right away.</p>';
  }
  $('#my-offers').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = Number(b.dataset.edit || b.dataset.toggle || b.dataset.del);
    const o = offers.find(x => x.id === id);
    try {
      if (b.dataset.edit) startEdit(o.kind, id, o.kind === 'combo'
        ? { items: o.items, title: o.title, real: o.originalPrice, offer: o.price, validUntil: o.validUntil }
        : { discountType: o.discountType, discountValue: o.discountValue, minBill: o.minBill, validUntil: o.validUntil, validDays: o.validDays, stock: o.stock }, o.photo);
      else if (b.dataset.toggle) { await api('/partner/offers/' + id, { method: 'PATCH', body: { active: !o.active } }); load(); }
      else if (b.dataset.del && confirm(`Delete “${o.title}”?${o.kind === 'coupon' && o.claims ? ' It has won codes, so it will be turned off instead. Won codes keep working until they expire.' : ''}`)) {
        const r = await api('/partner/offers/' + id, { method: 'DELETE' }); toast(r.archived ? 'Turned off (it has won codes)' : 'Deleted'); load();
      }
    } catch (err) { toast(err.message); }
  };

  function drawCafe(c) {
    $('#cafe-title').textContent = c.name;
    $('#c-name').value = c.name; $('#c-type').value = c.type; $('#c-area').value = c.area || ''; $('#c-city').value = c.city || '';
    $('#c-address').value = c.address || ''; $('#c-about').value = c.about || ''; $('#c-phone').value = c.phone || '';
    $('#h-open').value = c.hours?.open || ''; $('#h-close').value = c.hours?.close || '';
    $$('#h-days input').forEach(i => i.checked = !(c.hours?.closed || []).includes(+i.value));
    cafePhoto = c.photo || ''; showPhoto($('#cafe-drop'), cafePhoto);
    if (cafePhoto) $('#head-photo').src = safeImg(cafePhoto);
  }
  $('#cafe-form').onsubmit = async e => {
    e.preventDefault();
    try {
      const { cafe } = await api('/partner/cafe', { method: 'PUT', body: { name: $('#c-name').value, type: $('#c-type').value, area: $('#c-area').value,
        city: $('#c-city').value, address: $('#c-address').value, about: $('#c-about').value, photo: cafePhoto, phone: $('#c-phone').value,
        hours: { open: $('#h-open').value, close: $('#h-close').value, closed: $$('#h-days input').filter(i => !i.checked).map(i => +i.value) } } });
      drawCafe(cafe); toast('Profile saved');
    } catch (err) { toast(err.message); }
  };

  // ----- QR menu -----
  const cafeId = session.cafe?.id;
  function drawQr() {
    const t = $('#qr-table').value.trim();
    const q = t ? '&t=' + encodeURIComponent(t) : '';
    $('#qr-img').src = '/api/partner/qr?v=' + Date.now() + q;
    $('#qr-dl').href = '/api/partner/qr?dl=1' + q;
    api('/partner/qr?format=url' + q).then(r => { $('#qr-open').href = r.url; }).catch(() => {});
    $('#qr-print').href = `/partner/qr-card${t ? '?t=' + encodeURIComponent(t) : ''}`;
  }
  let qt; $('#qr-table').oninput = () => { clearTimeout(qt); qt = setTimeout(drawQr, 400); };

  // ----- Orders (refresh every 15 s) -----
  const NEXT = { new: ['accepted', 'Accept'], accepted: ['ready', 'Mark ready'], ready: ['done', 'Served'] };
  const LABEL = { new: 'New', accepted: 'Accepted', ready: 'Ready', done: 'Served', cancelled: 'Cancelled' };
  let seen = null;
  async function loadOrders() {
    const { orders, today } = await api('/partner/orders');
    const fresh = orders.filter(o => o.status === 'new');
    $('#new-count').hidden = !fresh.length; $('#new-count').textContent = fresh.length + ' new';
    $('#today').textContent = `Today: ${today.orders} order${today.orders === 1 ? '' : 's'} · ${rupee(today.sales)} sales · ${rupee(today.saved)} saved by customers with coupons`;
    if (seen && fresh.some(o => !seen.has(o.id))) { toast('New order!'); try { navigator.vibrate?.(200); } catch {} }
    seen = new Set(orders.map(o => o.id));
    document.title = (fresh.length ? `(${fresh.length}) ` : '') + 'Café dashboard · PomCaff';
    $('#orders').innerHTML = orders.length ? orders.map(o => `<div class="order ${o.status === 'new' ? 'new' : ''}">
      <div class="top"><b>#${o.number} · Table ${esc(o.table)}</b><span class="pill ${o.status === 'new' ? 'pill-gold' : o.status === 'cancelled' ? 'pill-white' : 'pill-green'}">${LABEL[o.status]}</span></div>
      <small class="muted">${esc(o.name)}${o.phone ? ' · ' + esc(o.phone) : ''} · ${new Date(o.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small>
      <ul>${o.lines.map(l => `<li>${l.qty} × ${esc(l.name)} <span class="muted">${rupee(l.amount)}</span></li>`).join('')}</ul>
      ${o.note ? `<small><b>Note:</b> ${esc(o.note)}</small>` : ''}
      <div><b>${rupee(o.total)}</b>${o.discount ? ` <small class="muted">(${rupee(o.subtotal)} − ${rupee(o.discount)} with ${esc(o.promoCode)})</small>` : ''}</div>
      ${NEXT[o.status] ? `<div class="acts"><button class="btn btn-red btn-sm" data-ost="${o.id}" data-to="${NEXT[o.status][0]}">${NEXT[o.status][1]}</button><button class="btn btn-ghost btn-sm" data-ost="${o.id}" data-to="cancelled">Cancel</button></div>` : ''}
      </div>`).join('') : '<p class="hint">No orders yet. When customers order from your QR menu, they appear here.</p>';
  }
  $('#orders').onclick = async e => {
    const b = e.target.closest('[data-ost]'); if (!b) return;
    if (b.dataset.to === 'cancelled' && !confirm('Cancel this order?')) return;
    try { await api('/partner/orders/' + b.dataset.ost, { method: 'PATCH', body: { status: b.dataset.to } }); loadOrders(); } catch (err) { toast(err.message); }
  };
  setInterval(() => { if (!document.hidden) loadOrders().catch(() => {}); }, 15000);

  // ----- Reports -----
  const day = ms => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const ST = { active: ['pill-green', 'Active'], redeemed: ['pill-white', 'Redeemed'], expired: ['pill-closed', 'Expired'] };
  async function loadReport() {
    const r = await api('/partner/report?days=' + $('#r-days').value);
    const t = r.totals;
    $('#r-kpis').innerHTML = [['Orders', t.orders], ['Sales', rupee(t.sales)], ['Average bill', rupee(t.avgBill)], [`Orders ${rupee(s0.minOrder)}+`, t.bigOrders],
      ['Spins', t.spins], ['Codes won', t.wins], ['Redeemed', t.redeemed], ['Expired unused', t.expired], ['Discount given', rupee(t.discounts)],
      ['Rating', t.rating ? `${t.rating} ★ (${t.ratings})` : '–']].map(([k, v]) => `<div class="kpi"><b>${v}</b><span>${k}</span></div>`).join('');
    $('#r-daily').innerHTML = '<tr><th>Day</th><th>Orders</th><th>Sales</th><th>Spins</th><th>Won</th><th>Redeemed</th></tr>' +
      r.daily.filter(d => d.orders || d.spins || d.redeemed).map(d => `<tr><td>${esc(new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}</td><td>${d.orders}</td><td>${rupee(d.sales)}</td><td>${d.spins}</td><td>${d.wins}</td><td>${d.redeemed}</td></tr>`).join('') ||
      '<tr><td colspan="6">No orders in this period.</td></tr>';
    $('#r-coupons').innerHTML = '<tr><th>Coupon</th><th>Won</th><th>Redeemed</th><th>Discount given</th></tr>' +
      (r.coupons.map(c => `<tr><td>${esc(c.label)}</td><td>${c.won}</td><td>${c.used}</td><td>${rupee(c.given)}</td></tr>`).join('') || '<tr><td colspan="4">No codes won yet.</td></tr>');
    $('#r-codes').innerHTML = '<tr><th>Code</th><th>Diner</th><th>Coupon</th><th>Won</th><th>Ends</th><th>Status</th></tr>' +
      (r.codes.map(c => `<tr><td class="mono">${esc(c.code)}</td><td>${esc(c.diner)}</td><td>${esc(c.label)}</td><td>${day(c.wonAt)}</td><td>${esc(c.expiresOn || '')}</td>
        <td><span class="pill ${ST[c.status][0]}">${ST[c.status][1]}${c.order ? ' #' + c.order : ''}</span></td></tr>`).join('') || '<tr><td colspan="6">No codes won yet.</td></tr>');
    $('#r-reviews').innerHTML = r.reviews.length ? r.reviews.map(x => `<div class="review"><span class="stars">${PC.stars(x.stars)}</span>${x.comment ? `<p>${esc(x.comment)}</p>` : ''}<small>${esc(x.name)} · ${day(x.at)}</small></div>`).join('') : '<p class="hint">No ratings yet.</p>';
  }
  let s0 = { minOrder: 1000 };
  $('#r-days').onchange = () => loadReport().catch(e => toast(e.message));
  $('#h-days').innerHTML = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<label><input type="checkbox" value="${i}" checked> ${d}</label>`).join('');

  if (session.cafe) drawCafe(session.cafe);
  setKind('item');
  drawQr(); loadItems().catch(e => toast(e.message)); loadOrders().catch(e => toast(e.message));
  load().catch(e => toast(e.message));
  s0.minOrder = session.spinMinOrder || 1000;
  loadReport().catch(e => toast(e.message));
})();
