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
      validUntil: $('#f-until').value, photo, ai: aiDraft };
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
      <div><h3>${esc(x.title)}</h3><div class="meta"><span>${x.kind === 'combo' ? 'Combo' : 'Coupon'} · ${esc(x.badge)} ${esc(x.unit)}</span><span>${x.claims} claimed · ${x.redeemed} used</span>${x.active ? '' : '<span><b>Paused</b></span>'}${x.ai ? '<span class="pill pill-ai">AI</span>' : ''}</div></div>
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

  if (session.cafe) drawCafe(session.cafe);
  setKind('coupon');
  load().catch(e => toast(e.message));
})();
