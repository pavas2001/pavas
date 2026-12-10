'use strict';
(async () => {
  const { $, $$, esc, api, me, toast, header, footer, safeImg, shrinkImage } = PC;
  const session = await me();
  if (!session.user) { location.replace('/partner/login'); return; }
  if (session.user.role !== 'owner') { location.replace('/wallet'); return; }
  header('');
  footer();

  let kind = 'coupon', photo = '', editing = null, cafePhoto = '';
  const say = (el, text, cls = 'err') => { el.hidden = !text; el.className = 'msg ' + cls; el.textContent = text; };

  function setKind(k) {
    kind = k;
    $$('.kind-switch button').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
    $$('[data-combo]').forEach(el => el.hidden = k !== 'combo');
    $$('[data-coupon]').forEach(el => el.hidden = k !== 'coupon');
    $('#notes').placeholder = k === 'combo' ? 'e.g. cappuccino + brownie for 149, usually 220, weekdays only' : 'e.g. 20% off on weekends, minimum bill 400';
  }
  $$('.kind-switch button').forEach(b => b.onclick = () => { if (!editing) setKind(b.dataset.kind); });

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

  function fill(d) {
    $('#f-title').value = d.title || ''; $('#f-desc').value = d.description || ''; $('#f-badge').value = d.badge || '';
    $('#f-unit').value = d.unit || ''; $('#f-items').value = d.items || ''; $('#f-terms').value = d.terms || '';
    $('#f-price').value = d.price || ''; $('#f-orig').value = d.originalPrice ?? d.original_price ?? '';
    $('#f-until').value = d.validUntil || '';
    $('#f-promo').value = d.promoCode || ''; $('#f-dtype').value = d.discountType || ''; $('#f-dval').value = d.discountValue || ''; $('#f-minbill').value = d.minBill || '';
  }
  let aiDraft = false;
  $('#ai-write').onclick = async () => {
    const btn = $('#ai-write');
    if (!$('#notes').value.trim() && !photo) { toast('Type a few words or add a photo first.'); return; }
    btn.disabled = true; $('#ai-state').textContent = 'Writing…';
    try {
      const { draft } = await api('/partner/ai/write', { body: { kind, notes: $('#notes').value, photo, price: $('#f-price').value, originalPrice: $('#f-orig').value } });
      fill(draft); aiDraft = true;
      $('#ai-state').textContent = draft.ai ? 'Written by AI. Check it and change anything you like.' : 'AI is not switched on yet, so this is a quick draft. Check it before publishing.';
    } catch (e) { $('#ai-state').textContent = e.message; }
    finally { btn.disabled = false; }
  };

  function resetForm() {
    editing = null; photo = ''; aiDraft = false; fill({}); $('#notes').value = ''; $('#ai-state').textContent = '';
    showPhoto($('#drop'), ''); $('#form-title').textContent = 'New offer'; $('#publish').firstChild.textContent = 'Publish offer ';
    $('#cancel-edit').hidden = true; say($('#form-msg'), '');
  }
  $('#cancel-edit').onclick = resetForm;

  $('#offer-form').onsubmit = async e => {
    e.preventDefault();
    const body = { kind, title: $('#f-title').value, description: $('#f-desc').value, badge: $('#f-badge').value, unit: $('#f-unit').value,
      items: $('#f-items').value, price: $('#f-price').value, originalPrice: $('#f-orig').value, terms: $('#f-terms').value,
      validUntil: $('#f-until').value, photo, ai: aiDraft,
      promoCode: $('#f-promo').value, discountType: $('#f-dtype').value, discountValue: $('#f-dval').value, minBill: $('#f-minbill').value };
    $('#publish').disabled = true;
    try {
      if (editing) { await api('/partner/offers/' + editing, { method: 'PATCH', body }); toast('Offer updated'); }
      else { await api('/partner/offers', { body }); toast('Published! It is now on the PomCaff front page.'); }
      resetForm(); load();
    } catch (err) { say($('#form-msg'), err.message); }
    finally { $('#publish').disabled = false; }
  };

  let offers = [];
  async function load() {
    const [o, s] = await Promise.all([api('/partner/offers'), api('/partner/stats')]);
    offers = o.offers;
    $('#s-live').textContent = s.live; $('#s-claims').textContent = s.claims; $('#s-red').textContent = s.redeemed;
    $('#my-offers').innerHTML = offers.length ? offers.map(x => `<div class="my-offer ${x.active ? '' : 'off'}">
      <img src="${safeImg(x.photo)}" alt="">
      <div><h3>${esc(x.title)}</h3><div class="meta"><span>${x.kind === 'combo' ? 'Combo' : 'Coupon'} · ${esc(x.badge)} ${esc(x.unit)}</span><span>${x.claims} claimed · ${x.redeemed} used</span>${x.promoCode ? `<span>Code <b>${esc(x.promoCode)}</b></span>` : ''}${x.active ? '' : '<span><b>Paused</b></span>'}${x.ai ? '<span class="pill pill-ai">AI</span>' : ''}</div></div>
      <div class="acts"><button class="btn btn-ghost btn-sm" data-edit="${x.id}">Edit</button><button class="btn btn-ghost btn-sm" data-toggle="${x.id}">${x.active ? 'Pause' : 'Resume'}</button><button class="btn btn-ghost btn-sm" data-del="${x.id}" aria-label="Delete">Delete</button></div></div>`).join('')
      : '<p class="hint">No offers yet. Make your first one on the left: it shows up on the front page right away.</p>';
  }
  $('#my-offers').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = Number(b.dataset.edit || b.dataset.toggle || b.dataset.del);
    const o = offers.find(x => x.id === id);
    try {
      if (b.dataset.edit) {
        editing = id; setKind(o.kind); fill(o); photo = o.photo || '';
        showPhoto($('#drop'), o.photo); $('#form-title').textContent = 'Edit offer'; $('#publish').firstChild.textContent = 'Save changes ';
        $('#cancel-edit').hidden = false; $('#offer-form').scrollIntoView({ behavior: 'smooth' });
      } else if (b.dataset.toggle) {
        await api('/partner/offers/' + id, { method: 'PATCH', body: { active: !o.active } }); load();
      } else if (b.dataset.del && confirm(`Delete “${o.title}”? Diners who claimed it can no longer use it.`)) {
        await api('/partner/offers/' + id, { method: 'DELETE' }); toast('Deleted'); load();
      }
    } catch (err) { toast(err.message); }
  };

  $('#redeem').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await api('/partner/redeem', { body: { code: $('#r-code').value } });
      say($('#r-msg'), `✓ Valid: “${r.title}” for ${r.diner}. Marked as used.`, 'ok'); $('#r-code').value = ''; load();
    } catch (err) { say($('#r-msg'), err.message); }
  };

  function drawCafe(c) {
    $('#cafe-title').textContent = c.name;
    $('#c-name').value = c.name; $('#c-type').value = c.type; $('#c-area').value = c.area || ''; $('#c-city').value = c.city || '';
    $('#c-address').value = c.address || ''; $('#c-about').value = c.about || '';
    cafePhoto = c.photo || ''; showPhoto($('#cafe-drop'), cafePhoto);
    if (cafePhoto) $('#head-photo').src = safeImg(cafePhoto);
  }
  $('#cafe-form').onsubmit = async e => {
    e.preventDefault();
    try {
      const { cafe } = await api('/partner/cafe', { method: 'PUT', body: { name: $('#c-name').value, type: $('#c-type').value, area: $('#c-area').value,
        city: $('#c-city').value, address: $('#c-address').value, about: $('#c-about').value, photo: cafePhoto } });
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
    $('#qr-open').href = `/menu?c=${cafeId}${q}`;
    $('#qr-print').href = `/partner/qr-card${t ? '?t=' + encodeURIComponent(t) : ''}`;
  }
  let qt; $('#qr-table').oninput = () => { clearTimeout(qt); qt = setTimeout(drawQr, 400); };

  // ----- Offer ideas (AI) -----
  let ideas = [];
  async function loadIdeas(refresh) {
    const btn = $('#ideas-refresh'); btn.disabled = true;
    if (refresh) $('#ideas-summary').textContent = 'Thinking of new ideas…';
    try {
      const r = await api('/partner/ai/ideas' + (refresh ? '?refresh=1' : ''));
      ideas = r.ideas;
      $('#ideas-summary').textContent = r.summary;
      $('#ideas').innerHTML = ideas.map((i, n) => `<div class="idea"><span class="pill ${i.kind === 'combo' ? 'pill-gold' : 'pill-dark'}">${i.kind === 'combo' ? 'Combo' : 'Coupon'}</span>
        <h3>${esc(i.title)}</h3><p>${esc(i.why)}</p><button type="button" class="btn btn-red btn-sm" data-idea="${n}">Use this idea</button></div>`).join('');
      $('#ideas-note').textContent = r.ai ? 'Ideas by AI from your offers, saves and QR orders.' : 'Simple ideas from your numbers. Add the Claude API key for AI ideas.';
    } catch (e) { $('#ideas-summary').textContent = e.message; }
    finally { btn.disabled = false; }
  }
  $('#ideas-refresh').onclick = () => loadIdeas(true);
  $('#ideas').onclick = e => {
    const b = e.target.closest('[data-idea]'); if (!b) return;
    const i = ideas[+b.dataset.idea];
    resetForm(); setKind(i.kind); $('#notes').value = i.notes;
    $('#offer-form').scrollIntoView({ behavior: 'smooth' });
    $('#ai-write').click();
  };
  loadIdeas(false);

  // ----- Offer items -----
  let items = [], itemPhoto = '', editingItem = null;
  const rupee = n => '₹' + Number(n).toLocaleString('en-IN');
  async function loadItems() {
    items = (await api('/partner/items')).items;
    $('#items').innerHTML = items.length ? items.map(i => `<div class="my-offer ${i.active ? '' : 'off'}"><img src="${safeImg(i.photo || session.cafe?.photo)}" alt="">
      <div><h3>${esc(i.name)}</h3><div class="meta"><span><b>${rupee(i.price)}</b>${i.originalPrice ? ` <s>${rupee(i.originalPrice)}</s>` : ''}</span>${i.active ? '' : '<span><b>Hidden</b></span>'}</div></div>
      <div class="acts"><button type="button" class="btn btn-ghost btn-sm" data-iedit="${i.id}">Edit</button><button type="button" class="btn btn-ghost btn-sm" data-itoggle="${i.id}">${i.active ? 'Hide' : 'Show'}</button><button type="button" class="btn btn-ghost btn-sm" data-idel="${i.id}">Delete</button></div></div>`).join('')
      : '<p class="hint">No offer items yet. Add your first dish above.</p>';
  }
  function resetItem() {
    editingItem = null; itemPhoto = ''; showPhoto($('#item-drop'), '');
    for (const f of ['#i-name', '#i-desc', '#i-price', '#i-orig']) $(f).value = '';
    $('#i-save').textContent = 'Add item'; $('#i-cancel').hidden = true;
  }
  $('#i-cancel').onclick = resetItem;

  // Import dishes from a photo of the paper menu (AI)
  let scanned = [];
  $('#scan-file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const st = $('#scan-state'); $('#scan-list').hidden = true;
    try {
      st.textContent = 'Uploading menu photo…';
      const dataUrl = await shrinkImage(f, 2000);
      const { url } = await api('/partner/upload', { body: { dataUrl } });
      st.textContent = 'Reading your menu… this can take up to a minute.';
      scanned = (await api('/partner/ai/menu-scan', { body: { photo: url, discount: $('#scan-pct').value } })).items;
      st.textContent = `Found ${scanned.length} dishes. Untick any you don't want, check the prices, then add them.`;
      $('#scan-list').hidden = false;
      $('#scan-list').innerHTML = `<div class="scan-rows">${scanned.map((it, n) => `<label class="scan-row"><input type="checkbox" data-n="${n}" checked>
        <span><b>${esc(it.name)}</b>${it.category ? `<small>${esc(it.category)}</small>` : ''}</span>
        <span class="muted">was <s>${rupee(it.price)}</s></span>
        <input type="number" min="1" value="${it.offerPrice}" data-p="${n}" aria-label="Offer price for ${esc(it.name)}"></label>`).join('')}</div>
        <button type="button" class="btn btn-gold btn-sm" id="scan-add">Add selected dishes</button>`;
    } catch (err) { st.textContent = err.message; }
  };
  $('#scan-list').onclick = async e => {
    if (e.target.id !== 'scan-add') return;
    const picked = $$('#scan-list input[type=checkbox]').filter(c => c.checked).map(c => {
      const it = scanned[+c.dataset.n];
      return { name: it.name, description: it.description, price: $(`#scan-list [data-p="${c.dataset.n}"]`).value, originalPrice: it.price };
    });
    if (!picked.length) { toast('Tick at least one dish.'); return; }
    e.target.disabled = true;
    try {
      const { added } = await api('/partner/items/bulk', { body: { items: picked } });
      toast(`Added ${added} dishes to your QR menu`);
      $('#scan-list').hidden = true; $('#scan-state').textContent = `Added ${added} dishes. Add photos to them with Edit below.`;
      loadItems();
    } catch (err) { toast(err.message); e.target.disabled = false; }
  };
  $('#item-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Uploading photo…'); itemPhoto = await upload(f); showPhoto($('#item-drop'), itemPhoto); toast('Photo added'); } catch (err) { toast(err.message); }
    e.target.value = '';
  };
  $('#item-form').onsubmit = async e => {
    e.preventDefault();
    const body = { name: $('#i-name').value, description: $('#i-desc').value, price: $('#i-price').value, originalPrice: $('#i-orig').value, photo: itemPhoto };
    try {
      if (editingItem) await api('/partner/items/' + editingItem, { method: 'PATCH', body }); else await api('/partner/items', { body });
      toast(editingItem ? 'Item updated' : 'Added to your QR menu'); resetItem(); loadItems();
    } catch (err) { toast(err.message); }
  };
  $('#items').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const id = +(b.dataset.iedit || b.dataset.itoggle || b.dataset.idel); const it = items.find(x => x.id === id);
    try {
      if (b.dataset.iedit) {
        editingItem = id; itemPhoto = it.photo; showPhoto($('#item-drop'), it.photo);
        $('#i-name').value = it.name; $('#i-desc').value = it.description; $('#i-price').value = it.price; $('#i-orig').value = it.originalPrice || '';
        $('#i-save').textContent = 'Save item'; $('#i-cancel').hidden = false; $('#item-form').scrollIntoView({ behavior: 'smooth' });
      } else if (b.dataset.itoggle) { await api('/partner/items/' + id, { method: 'PATCH', body: { active: !it.active } }); loadItems(); }
      else if (b.dataset.idel && confirm(`Delete “${it.name}” from your QR menu?`)) { await api('/partner/items/' + id, { method: 'DELETE' }); loadItems(); }
    } catch (err) { toast(err.message); }
  };

  // ----- Orders (refresh every 15 s) -----
  const NEXT = { new: ['accepted', 'Accept'], accepted: ['ready', 'Mark ready'], ready: ['done', 'Served'] };
  const LABEL = { new: 'New', accepted: 'Accepted', ready: 'Ready', done: 'Served', cancelled: 'Cancelled' };
  let seen = null;
  async function loadOrders() {
    const { orders, today } = await api('/partner/orders');
    const fresh = orders.filter(o => o.status === 'new');
    $('#new-count').hidden = !fresh.length; $('#new-count').textContent = fresh.length + ' new';
    $('#today').textContent = `Today: ${today.orders} order${today.orders === 1 ? '' : 's'} · ${rupee(today.sales)} sales · ${rupee(today.saved)} saved by customers with promo codes`;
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

  if (session.cafe) drawCafe(session.cafe);
  drawQr(); loadItems().catch(e => toast(e.message)); loadOrders().catch(e => toast(e.message));
  setKind('coupon');
  load().catch(e => toast(e.message));
})();
