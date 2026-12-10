'use strict';
(async () => {
  const { $, $$, esc, api, me, header, footer, ticker, offerCard, safeImg } = PC;
  const { user } = await me();
  if (!user) { location.replace('/login?next=/wallet'); return; }
  if (user.role !== 'customer') { location.replace('/partner/dashboard'); return; }
  header('');
  footer();
  $('#hello').textContent = `Hello, ${user.name.split(' ')[0]}!`;

  async function loadClaims() {
    const { claims } = await api('/claims');
    $('#s-claimed').textContent = claims.length;
    $('#s-used').textContent = claims.filter(c => c.status === 'redeemed').length;
    $('#claims').innerHTML = claims.length ? claims.map(c => `<div class="ticket ${c.status === 'redeemed' ? 'used' : ''}">
      <img src="${safeImg(c.offer.photo)}" alt="">
      <div class="t-body"><span class="pill ${c.status === 'redeemed' ? 'pill-white' : 'pill-green'}" style="justify-self:start">${c.status === 'redeemed' ? 'Used' : 'Ready to use'}</span>
      <h3>${esc(c.offer.title)}</h3><a class="at" href="/cafe?id=${c.offer.cafe.id}" style="color:var(--crimson);font-weight:700;font-size:14px">${esc(c.offer.cafe.name)} · ${esc(c.offer.cafe.area || c.offer.cafe.city)}</a>
      <div class="code">${esc(c.code)}</div><small class="muted">${esc(c.offer.terms)}</small>
      ${c.status === 'redeemed' ? '' : `<a class="btn btn-red btn-sm" style="justify-self:start" href="/menu?c=${c.offer.cafe.id}&v=${encodeURIComponent(c.code)}">Use on QR order</a>`}</div></div>`).join('')
      : '<p class="empty">No coupons yet. Pick one from the deals below, it takes one tap.</p>';
  }

  let all = [], kind = '';
  const drawAll = () => {
    const list = all.filter(o => !kind || o.kind === kind);
    $('#all').innerHTML = list.length ? list.map(o => offerCard(o)).join('') : '<p class="empty">Nothing here yet.</p>';
  };
  $$('#kind-tabs .tab').forEach(t => t.onclick = () => { $$('#kind-tabs .tab').forEach(x => x.classList.toggle('on', x === t)); kind = t.dataset.kind; drawAll(); });

  try {
    const [, offers] = await Promise.all([loadClaims(), api('/offers')]);
    all = offers.offers; drawAll(); ticker(all);
    $('#s-live').textContent = all.length;
  } catch (e) { $('#claims').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }

  try {
    const fy = await api('/for-you');
    $('#fy-note').textContent = '✦ Picked for you from today’s deals';
    $('#for-you').innerHTML = fy.picks.length ? fy.picks.map(p => offerCard(p.offer, `<p class="reason">${esc(p.reason)}</p>`)).join('') : '<p class="empty">You have claimed every deal. Check back soon!</p>';
  } catch (e) { $('#fy-note').textContent = e.message; }

  // Refresh the wallet when a new coupon is claimed from this page.
  document.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target.classList.contains('modal')) loadClaims(); });
})();
