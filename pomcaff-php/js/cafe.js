'use strict';
// A café's own page: /cafe?id=, /c/<name> or <name>.osbo.info. Shows the café, its hours, combo
// offers, the coupons you can win on its wheel and diner ratings. Ordering happens only from the
// QR code on the café's tables.
(async () => {
  const { $, $$, esc, api, header, footer, offerCard, safeImg, fmtDate, stars, TYPE_NAME } = PC;
  header('cafes'); footer();
  const p = new URLSearchParams(location.search);
  // /c/<name> → that café; <name>.osbo.info → the server reads the name from the address.
  const slug = p.get('s') || (/^\/c\/([a-z0-9-]+)\/?$/i.exec(location.pathname) || [])[1];
  const url = slug ? '/portal?s=' + encodeURIComponent(slug.toLowerCase()) : p.get('id') ? '/cafes/' + encodeURIComponent(p.get('id')) : '/portal';
  try {
    const d = await api(url);
    const c = d.cafe;
    document.title = c.name + ' · PomCaff';
    $('#c-photo').src = safeImg(c.photo);
    $('#c-name').textContent = c.name;
    $('#c-about').textContent = c.about;
    $('#c-tags').innerHTML = (c.sample ? '<span class="pill pill-sample">Sample</span>' : '') + `<span class="pill pill-gold">${esc(TYPE_NAME[c.type])}</span>` +
      (c.hours ? `<span class="pill ${c.open ? 'pill-open' : 'pill-closed'}">${c.open ? 'Open now' : 'Closed now'}</span>` : '');
    const where = [c.address, c.area, c.city].filter(Boolean).join(', ');
    $('#c-facts').innerHTML = [
      where && `<li><span>Address</span>${esc(where)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name + ', ' + where)}" target="_blank" rel="noopener">Map</a></li>`,
      c.hoursText && `<li><span>Hours</span>${esc(c.hoursText)}</li>`,
      c.phone && `<li><span>Phone</span><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></li>`,
      c.web && `<li><span>Web</span><a href="${esc(c.web)}">${esc(c.web.replace(/^https?:\/\//, ''))}</a></li>`,
    ].filter(Boolean).join('');
    $('#c-rating').textContent = c.rating ? Number(c.rating).toFixed(1) + ' ★' : 'New';
    $('#c-rating-l').textContent = c.ratingCount ? `${c.ratingCount} rating${c.ratingCount > 1 ? 's' : ''}` : 'Rating';
    $('#c-count').textContent = d.combos.length;
    $('#c-win').textContent = d.win.length;
    $$('.min-order').forEach(e => e.textContent = '₹' + d.spinMinOrder);

    $('#c-combos').innerHTML = d.combos.length ? d.combos.map(o => offerCard(o)).join('') : '<p class="empty">No combo offers right now.</p>';
    if (d.items.length) {
      $('#items-box').hidden = false;
      $('#c-items').innerHTML = d.items.map(i => `<div class="portal-item"><img src="${safeImg(i.photo)}" alt="" loading="lazy"><div><b>${esc(i.name)}</b><small>${esc(i.description)}</small></div>
        <span class="price"><b>₹${i.price}</b>${i.originalPrice > i.price ? `<s>₹${i.originalPrice}</s>` : ''}</span></div>`).join('');
    }
    $('#c-coupons').innerHTML = d.win.length ? d.win.map(w => `<div class="win-coupon"><div class="stamp"><b>${esc(w.label.replace(/ off$/, ''))}</b><small>OFF</small></div>
      <div><h3>${esc(w.label)} your QR order</h3><p>${w.minBill ? `On bills of ₹${w.minBill}+ · ` : ''}A won code lasts ${w.validDays} day${w.validDays > 1 ? 's' : ''}${w.validUntil ? ` · Can be won till ${esc(fmtDate(w.validUntil))}` : ''}${w.left !== null ? ` · ${w.left} left` : ''}</p></div></div>`).join('')
      : '<p class="empty">No coupons to win here right now.</p>';
    if (d.reviews.length) {
      $('#reviews-sec').hidden = false;
      $('#c-reviews').innerHTML = d.reviews.map(r => `<div class="review"><span class="stars" aria-label="${r.stars} of 5">${stars(r.stars)}</span><p>${esc(r.comment)}</p><small>${esc(r.name)} · ${new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</small></div>`).join('');
    }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } catch (e) { $('#c-name').textContent = e.message; }
})();
