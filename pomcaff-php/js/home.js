'use strict';
(async () => {
  const { $, $$, esc, api, me, header, footer, ticker, offerCard, cafeCard, cafeUrl, safeImg, TYPE_NAME } = PC;
  header('');
  footer();

  // ----- Auto-scrolling hero of the newest offers -----
  const hero = $('#hero');
  const DUR = 5500;
  function buildHero(offers) {
    if (!offers.length) return;
    const ctrl = $('.hero-ctrl', hero);
    const intro = $('.slide', hero);
    offers.forEach(o => o.kind !== 'combo' && offerCard(o));   // registers coupons for "How to win"
    const slides = offers.map((o, i) => {
      const words = o.title.split(' ');
      const cut = Math.ceil(words.length / 2);
      const price = o.kind === 'combo' && o.price
        ? `<span class="now">₹${o.price}</span>${o.originalPrice > o.price ? `<s>₹${o.originalPrice}</s>` : ''}`
        : `<span class="now">${esc(o.badge)} <small style="font-size:22px">${esc(o.unit)}</small></span>`;
      const el = document.createElement('div');
      el.className = 'slide';
      el.setAttribute('aria-roledescription', 'slide');
      el.setAttribute('aria-label', `${i + 1} of ${offers.length}`);
      el.innerHTML = `<div class="bg" style="background-image:url('${safeImg(o.cafe.photo || o.photo)}')"></div>
        <div class="slide-in"><div>
          <div class="tag"><span class="script">${o.kind === 'combo' ? 'Combo of the day' : 'Hot coupon'}</span>
            ${o.sample ? '<span class="pill pill-sample">Sample</span>' : '<span class="pill pill-gold">Just added</span>'}
            <span class="pill pill-dark">${esc(TYPE_NAME[o.cafe.type])}</span></div>
          <h2>${esc(words.slice(0, cut).join(' '))}<span class="l2">${esc(words.slice(cut).join(' '))}</span></h2>
          <p class="desc">${esc(o.description)}</p>
          <a class="venue" href="${cafeUrl(o.cafe)}"><img src="${safeImg(o.cafe.photo || o.photo)}" alt="">Served at <em>${esc(o.cafe.name)}</em> · ${esc(o.cafe.area || o.cafe.city)}</a>
          <div class="price-row">${price}${o.kind === 'combo' ? `<a class="btn btn-gold" href="${cafeUrl(o.cafe)}#menu">See the menu <span class="arr">→</span></a>` : `<button class="btn btn-gold" data-howto="${o.id}">How to win <span class="arr">→</span></button>`}</div>
        </div>
        <div class="photo"><img src="${safeImg(o.photo)}" alt="${esc(o.title)}"><div class="stamp"><b>${esc(o.badge)}</b><small>${esc(o.unit)}</small></div></div></div>`;
      return el;
    });
    intro.replaceWith(...slides);
    // First slide is the page's main heading.
    const h = $('h2', slides[0]); const h1 = document.createElement('h1'); h1.innerHTML = h.innerHTML; h.replaceWith(h1);
    slides[0].classList.add('on');
    ctrl.hidden = false;
    const dots = $('.dots', ctrl);
    dots.innerHTML = offers.map((_, i) => `<button role="tab" aria-label="Offer ${i + 1}"></button>`).join('');
    dots.style.setProperty('--dur', DUR + 'ms');
    let cur = 0, timer;
    const show = i => {
      cur = (i + slides.length) % slides.length;
      slides.forEach((s, j) => { s.classList.toggle('on', j === cur); s.inert = j !== cur; });
      $$('button', dots).forEach((d, j) => { d.classList.toggle('on', j === cur); d.setAttribute('aria-selected', j === cur); });
      // restart the progress bar animation
      const on = $$('button', dots)[cur]; on.classList.remove('on'); void on.offsetWidth; on.classList.add('on');
      $('.count', ctrl).textContent = `${String(cur + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`;
    };
    const play = () => { clearInterval(timer); if (!reduce) timer = setInterval(() => show(cur + 1), DUR); };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('[data-prev]', ctrl).onclick = () => { show(cur - 1); play(); };
    $('[data-next]', ctrl).onclick = () => { show(cur + 1); play(); };
    $$('button', dots).forEach((d, i) => d.onclick = () => { show(i); play(); });
    hero.addEventListener('mouseenter', () => { clearInterval(timer); hero.classList.add('paused'); });
    hero.addEventListener('mouseleave', () => { hero.classList.remove('paused'); play(); });
    hero.addEventListener('focusin', () => { clearInterval(timer); hero.classList.add('paused'); });
    let sx = null;
    hero.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) { show(cur + (dx < 0 ? 1 : -1)); play(); } sx = null; });
    show(0); play();
  }

  // ----- Coupons with filters -----
  let type = '', q = '';
  async function loadCoupons() {
    const p = new URLSearchParams({ kind: 'coupon' });
    if (type) p.set('type', type);
    if (q) p.set('q', q);
    const { offers } = await api('/offers?' + p);
    $('#coupon-grid').innerHTML = offers.length ? offers.map(o => offerCard(o)).join('') : '<p class="empty">No coupons here yet. Try another filter.</p>';
  }
  $$('#type-tabs .tab').forEach(t => t.addEventListener('click', () => {
    $$('#type-tabs .tab').forEach(x => x.classList.toggle('on', x === t));
    type = t.dataset.type; loadCoupons();
  }));
  let qt;
  $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { q = e.target.value.trim(); loadCoupons(); }, 250); });
  $$('[data-pick]').forEach(a => a.addEventListener('click', () => $(`#type-tabs [data-type="${a.dataset.pick}"]`).click()));

  try {
    const [featured, all, combos, cafes] = await Promise.all([
      api('/offers/featured'), api('/offers'), api('/offers?kind=combo'), api('/cafes'), loadCoupons(),
    ]);
    buildHero(featured.offers);
    ticker(all.offers);
    $('#combo-grid').innerHTML = combos.offers.length ? combos.offers.map(o => offerCard(o)).join('') : '<p class="empty">No combos yet.</p>';
    $('#cafe-grid').innerHTML = cafes.cafes.length ? cafes.cafes.map(cafeCard).join('') : '<p class="empty">No cafés yet.</p>';
  } catch (e) {
    $('#coupon-grid').innerHTML = `<p class="empty">${esc(e.message)}</p>`;
  }

  // ----- Ask PomCaff (search by mood, food or budget) -----
  async function ask(text) {
    const q = text.trim(); if (q.length < 2) return;
    const btn = $('#ask-form button'); btn.disabled = true;
    $('#ask-note').hidden = false; $('#ask-note').textContent = 'Finding deals…';
    try {
      const r = await api('/ai/search', { body: { q } });
      $('#ask-note').textContent = r.message;
      $('#ask-results').innerHTML = r.results.map(x => offerCard(x.offer, `<p class="reason">${esc(x.reason)}</p>`)).join('');
    } catch (e) { $('#ask-note').textContent = e.message; $('#ask-results').innerHTML = ''; }
    finally { btn.disabled = false; }
  }
  $('#ask-form').addEventListener('submit', e => { e.preventDefault(); ask($('#ask-q').value); });
  $$('#ask-chips button').forEach(b => b.addEventListener('click', () => { $('#ask-q').value = b.textContent; ask(b.textContent); }));

  // ----- Picked for you (signed-in diners) -----
  const { user } = await me();
  if (user?.role === 'customer') {
    try {
      const fy = await api('/for-you');
      if (fy.picks.length) {
        $('#for-you-sec').hidden = false;
        $('#for-you-note').textContent = '✦ Picked for you from today’s deals';
        $('#for-you').innerHTML = fy.picks.slice(0, 3).map(p => offerCard(p.offer, `<p class="reason">${esc(p.reason)}</p>`)).join('');
      }
    } catch {}
  }
})();

// "Contact us" for cafés that want to be listed. Details come from config.php.
(async () => {
  const box = document.getElementById('contact-btns');
  if (!box) return;
  const c = await PC.api('/contact').catch(() => ({}));
  const msg = encodeURIComponent('Hi PomCaff, I would like to list my café.');
  const btns = [];
  if (c.whatsapp) btns.push(`<a class="btn btn-gold" href="https://wa.me/${c.whatsapp}?text=${msg}" target="_blank" rel="noopener">WhatsApp us <span class="arr">→</span></a>`);
  if (c.phone) btns.push(`<a class="btn btn-line" href="tel:${PC.esc(c.phone.replace(/[^\d+]/g, ''))}">Call ${PC.esc(c.phone)}</a>`);
  if (c.email) btns.push(`<a class="btn btn-line" href="mailto:${PC.esc(c.email)}?subject=${encodeURIComponent('List my café on PomCaff')}">Email us</a>`);
  if (!btns.length) btns.push('<span class="muted">Contact details are coming soon.</span>');
  box.insertAdjacentHTML('afterbegin', btns.join(''));
})();

// Spin & win + lucky draw teaser.
(async () => {
  const sec = document.getElementById('play');
  if (!sec) return;
  const g = await PC.api('/games').catch(() => null);
  if (!g) return;
  const esc = PC.esc;
  const pt = (a, r) => [Math.sin(a * Math.PI / 180) * r, -Math.cos(a * Math.PI / 180) * r];
  const wheel = `<svg class="mini-wheel" viewBox="-102 -102 204 204" aria-hidden="true">${Array.from({ length: 8 }, (_, i) => {
    const [x0, y0] = pt(i * 45, 100), [x1, y1] = pt((i + 1) * 45, 100);
    return `<path d="M0 0 L${x0} ${y0} A100 100 0 0 1 ${x1} ${y1} Z" fill="${i % 2 ? '#1F1814' : (i % 4 ? '#B5294C' : '#8A1734')}" stroke="#D9B672" stroke-width=".8"/>`;
  }).join('')}<circle r="100" fill="none" stroke="#D9B672" stroke-width="2"/><circle r="22" fill="#D9B672"/></svg>`;
  const d = g.draws[0];
  const date = s => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  document.getElementById('play-band').innerHTML =
    `<div class="play-tile">${wheel}<span class="eyebrow" style="color:var(--gold)">QR orders of ₹${g.minOrder}+</span><h3>Spin <em>&amp; win</em></h3>
      <p>Order ₹${g.minOrder} or more from a café's table QR. Once the café accepts it, spin that café's wheel to win one of its coupons.</p>
      <div class="scan-btns" style="margin:0"><a class="btn btn-gold" href="/scan">Scan table QR <span class="arr">→</span></a><a class="btn btn-line" href="/spin">How it works</a></div></div>` +
    (d ? `<div class="play-tile"><img src="${PC.safeImg(d.photo)}" alt="" loading="lazy"><span class="eyebrow" style="color:var(--gold)">Lucky draw · ${esc(date(d.endsOn))}${d.sample ? ' · Sample' : ''}</span>
      <h3>${esc(d.title)}</h3><p>${esc(d.prize)}. Each spun order is one ticket.</p>
      <a class="btn btn-line" href="/spin#draws-sec">See the draw <span class="arr">→</span></a></div>` : '');
  sec.querySelector('.sec-head p').textContent = `Every QR order of ₹${g.minOrder} or more earns a spin once the café accepts it, and every spin is a lucky-draw ticket.`;
  sec.hidden = false;
})();
