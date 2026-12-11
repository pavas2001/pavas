'use strict';
// My account: won codes (active / redeemed / expired), order history with spins and ratings,
// and deals picked for the diner.
(async () => {
  const { $, $$, esc, api, me, header, footer, offerCard, safeImg, fmtDate, stars, cafeUrl } = PC;
  const { user, spinMinOrder = 1000 } = await me();
  if (!user) { location.replace('/login?next=/wallet'); return; }
  if (user.role !== 'customer') { location.replace('/partner/dashboard'); return; }
  header('');
  footer();
  $('#hello').textContent = `Hello, ${user.name.split(' ')[0]}!`;
  const rupee = n => '₹' + Number(n).toLocaleString('en-IN');
  const day = ms => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  // ---------- won codes ----------
  let claims = [], st = 'active';
  const BADGE = { active: ['pill-green', 'Ready to use'], redeemed: ['pill-white', 'Already redeemed'], expired: ['pill-closed', 'Expired'] };
  function drawClaims() {
    const list = claims.filter(c => !st || c.status === st);
    $('#claims').innerHTML = list.length ? list.map(c => `<div class="ticket ${c.status !== 'active' ? 'used' : ''}">
      <img src="${safeImg(c.offer.photo)}" alt="">
      <div class="t-body"><span class="pill ${BADGE[c.status][0]}" style="justify-self:start">${BADGE[c.status][1]}</span>
      <h3>${esc(c.offer.title)}</h3><a class="at" href="${cafeUrl(c.offer.cafe)}" style="color:var(--crimson);font-weight:700;font-size:14px">${esc(c.offer.cafe.name)} · ${esc(c.offer.cafe.area || c.offer.cafe.city)}</a>
      <div class="code">${esc(c.code)}</div>
      <small class="muted">${c.status === 'redeemed' ? `Redeemed on ${day(c.redeemedAt)}` : c.status === 'expired' ? `Expired on ${esc(fmtDate(c.expiresOn))}` : `Valid until ${esc(fmtDate(c.expiresOn))}`}${c.offer.minBill ? ` · Minimum bill ₹${c.offer.minBill}` : ''} · Won ${day(c.claimedAt)}</small>
      ${c.status === 'active' ? '<small class="muted">Scan the QR code on your table there and type this code when you confirm your order.</small>' : ''}</div></div>`).join('')
      : `<p class="empty">${st === 'active' || !claims.length ? `No codes to use. Order ₹${spinMinOrder}+ from a café's table QR and spin to win one.` : 'Nothing here.'}</p>`;
  }
  $$('#code-tabs .tab').forEach(t => t.onclick = () => { $$('#code-tabs .tab').forEach(x => x.classList.toggle('on', x === t)); st = t.dataset.st; drawClaims(); });

  // ---------- order history ----------
  const STATUS = { new: 'Placed', accepted: 'Accepted', ready: 'Ready', done: 'Served', cancelled: 'Cancelled' };
  function orderRow(o) {
    const sp = o.spin;
    const spin = sp.state === 'spun' ? `<span class="pill ${sp.code ? 'pill-green' : 'pill-white'}">Spun: ${esc(sp.label)}</span>`
      : sp.state === 'ready' ? `<a class="btn btn-gold btn-sm" href="/spin?o=${o.token}">Spin &amp; win</a>`
      : sp.state === 'waiting' ? '<span class="pill pill-white">Spin unlocks when accepted</span>' : '';
    const rate = o.stars ? `<span class="stars" aria-label="${o.stars} of 5">${stars(o.stars)}</span>`
      : ['ready', 'done'].includes(o.status) ? `<button class="btn btn-line btn-sm" data-rate="${o.token}">Rate</button>` : '';
    return `<div class="hist-row"><img src="${safeImg(o.cafe.photo)}" alt=""><div class="hist-main"><b>${esc(o.cafe.name)} · #${o.number}</b>
      <small>${day(o.createdAt)} · ${o.lines.map(l => `${l.qty} × ${esc(l.name)}`).join(', ')}${o.promoCode ? ` · code ${esc(o.promoCode)}` : ''}</small>
      <div class="hist-acts"><span class="pill ${o.status === 'cancelled' ? 'pill-closed' : 'pill-dark'}">${STATUS[o.status]}</span>${spin}${rate}</div></div>
      <div class="hist-amt"><b>${rupee(o.total)}</b>${o.discount ? `<s>${rupee(o.subtotal)}</s>` : ''}</div></div>`;
  }
  let orders = [];
  async function loadOrders() {
    ({ orders } = await api('/my/orders'));
    $('#s-orders').textContent = orders.length;
    $('#orders').innerHTML = orders.length ? orders.map(orderRow).join('') : '<p class="empty">No orders yet. Log in before you order from a table QR and your orders show here.</p>';
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-rate]');
    if (!b) return;
    const m = PC.modal(`<div class="in"><span class="eyebrow lines">Rate your order</span><div class="star-pick">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
      <input class="input" id="r-text" maxlength="300" placeholder="What did you like? (optional)"><div style="display:flex;gap:10px"><button class="btn btn-gold" id="r-send" disabled>Send</button><button class="btn btn-ghost" data-close>Cancel</button></div></div>`);
    let pick = 0;
    m.querySelectorAll('[data-star]').forEach(x => x.onclick = () => { pick = +x.dataset.star; m.querySelectorAll('[data-star]').forEach(y => y.classList.toggle('on', +y.dataset.star <= pick)); m.querySelector('#r-send').disabled = false; });
    m.querySelector('#r-send').onclick = async () => {
      try { await api(`/order/${b.dataset.rate}/rate`, { body: { stars: pick, comment: m.querySelector('#r-text').value } }); m.remove(); PC.toast('Thanks for rating!'); loadOrders(); }
      catch (err) { PC.toast(err.message); }
    };
  });

  try {
    [{ claims }] = await Promise.all([api('/claims'), loadOrders()]);
    $('#s-active').textContent = claims.filter(c => c.status === 'active').length;
    $('#s-used').textContent = claims.filter(c => c.status === 'redeemed').length;
    drawClaims();
  } catch (e) { $('#claims').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }

  try {
    const fy = await api('/for-you');
    $('#fy-note').textContent = '✦ Picked for you from today’s deals';
    $('#for-you').innerHTML = fy.picks.length ? fy.picks.map(p => offerCard(p.offer, `<p class="reason">${esc(p.reason)}</p>`)).join('') : '<p class="empty">Check back soon for new deals.</p>';
  } catch (e) { $('#fy-note').textContent = e.message; }
})();
