// Shared by every PomCaff page: API calls, header, footer, offer cards, claiming, toasts.
'use strict';
const PC = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const safeImg = u => (/^\/(uploads|img)\/[\w.-]+$/.test(u || '') ? u : '/img/cafe-interior.jpg');
  const TYPE_NAME = { cafe: 'Café', resto: 'Resto-café', hotel: 'Hotel', bakery: 'Bakery' };

  async function api(path, opts = {}) {
    const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
    if (opts.body) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    let res;
    try { res = await fetch('/api' + path, init); } catch { throw new Error('No connection. Check your internet and try again.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = res.status; throw e; }
    return data;
  }

  let mePromise;
  const me = () => (mePromise ||= api('/me').catch(() => ({ user: null })));

  function toast(text) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = text; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200);
  }

  async function header(active) {
    const el = $('#nav');
    if (!el) return;
    const { user, codeTestMode } = await me();
    const link = (href, key, label) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
    let cta;
    if (!user) cta = `<a class="btn btn-gold" href="/login">Login</a>`;
    else if (user.role === 'owner') cta = `<span class="who">${esc(user.name)}</span><a class="btn btn-gold" href="/partner/dashboard">Dashboard</a><button class="btn btn-line btn-sm" data-logout>Logout</button>`;
    else cta = `<span class="who">Hi, ${esc(user.name.split(' ')[0])}</span><a class="btn btn-gold" href="/wallet">My account</a><button class="btn btn-line btn-sm" data-logout>Logout</button>`;
    el.innerHTML = `<a class="logo" href="/" aria-label="PomCaff home"><img src="/assets/logo-badge.svg" alt="PomCaff"></a>
      <nav class="nav-links" aria-label="Main">${link('/#coupons', 'coupons', 'Coupons')}${link('/#offers', 'offers', 'Offers')}${link('/#cafes', 'cafes', 'Cafés')}${link('/spin', 'win', 'Spin &amp; win')}${link('/scan', 'scan', 'Scan QR')}</nav>
      <div class="nav-cta">${cta}</div>`;
    $('[data-logout]', el)?.addEventListener('click', async () => { await api('/auth/logout', { body: {} }).catch(() => {}); location.href = '/'; });
    if (codeTestMode && !$('.test-banner') && document.body.dataset.banner !== 'off') {
      const b = document.createElement('div'); b.className = 'test-banner';
      b.textContent = 'Test mode: login codes are shown on screen until email codes are switched on.';
      el.after(b);
    }
  }

  function footer() {
    const el = $('#footer');
    if (!el) return;
    el.className = 'footer';
    el.innerHTML = `<div class="wrap"><div class="cols">
      <div><img class="logo" src="/assets/logo-badge.svg" alt="PomCaff"><p style="margin-top:12px;max-width:34ch">Coupons and combo offers from cafés, resto-cafés, bakeries and hotels near you.</p></div>
      <div><h4>Diners</h4><a href="/#coupons">Coupons</a><a href="/#offers">Combo offers</a><a href="/#cafes">Cafés</a><a href="/wallet">My orders &amp; coupons</a><a href="/spin">Spin &amp; win · Lucky draw</a></div>
      <div><h4>Account</h4><a href="/login">Login</a><a href="/admin">Website admin</a></div>
      <div><h4>Café owners</h4><a href="/#contact">List your café</a><a href="/partner/login">Owner login</a><a href="/partner/dashboard">Dashboard</a></div>
    </div><div class="fine"><span>© ${new Date().getFullYear()} PomCaff</span><span>Food photos from Unsplash. Offers marked “Sample” are examples, not real cafés.</span></div></div>`;
  }

  function ticker(offers) {
    const el = $('#ticker');
    if (!el || !offers.length) return;
    const words = offers.slice(0, 12).map(o => `<span>${esc(o.badge)} ${esc(o.unit)} · ${esc(o.title)} @ ${esc(o.cafe.name)}</span>`).join('');
    el.innerHTML = `<div class="track">${words}${words}</div>`;
  }

  const tags = o => [o.sample ? '<span class="pill pill-sample">Sample</span>' : '<span class="pill pill-gold">New</span>',
    `<span class="pill pill-dark">${esc(TYPE_NAME[o.cafe.type] || 'Café')}</span>`].join('');

  const cafeUrl = c => c.slug ? '/c/' + encodeURIComponent(c.slug) : '/cafe?id=' + c.id;
  const shown = new Map();   // coupons on the page, for the "How to win" box
  // Coupons are never handed out: they are won on the spin wheel after a big enough QR order.
  function offerCard(o, extra = '') {
    const at = `<a class="at" href="${cafeUrl(o.cafe)}">${esc(o.cafe.name)} <small>· ${esc(o.cafe.area || o.cafe.city)}</small></a>`;
    if (o.kind !== 'combo') shown.set(o.id, o);
    const btn = o.kind === 'combo' ? `<a class="btn btn-red btn-sm" href="${cafeUrl(o.cafe)}#menu">View menu</a>` : `<button class="btn btn-red btn-sm" data-howto="${o.id}">How to win</button>`;
    if (o.kind === 'combo') {
      const items = (o.items || '').split('+').map(s => s.trim()).filter(Boolean).map(s => `<span>${esc(s)}</span>`).join('');
      const save = o.originalPrice > o.price ? `<span class="save">SAVE ₹${o.originalPrice - o.price}</span>` : '';
      return `<article class="card combo"><div class="pic"><img loading="lazy" src="${safeImg(o.photo)}" alt="${esc(o.title)}"><div class="tl">${tags(o)}</div></div>
        <div class="body">${extra}<h3>${esc(o.title)}</h3>${at}<div class="items">${items}</div><p class="desc">${esc(o.description)}</p>
        <div class="foot"><div class="price">${o.price ? `<b>₹${o.price}</b>` : `<b>${esc(o.badge)}</b>`}${o.originalPrice > o.price ? `<s>₹${o.originalPrice}</s>` : ''} ${save}</div>${btn}</div>
        ${o.terms ? `<p class="terms">${esc(o.terms)}</p>` : ''}</div></article>`;
    }
    return `<article class="card coupon"><div class="pic"><img loading="lazy" src="${safeImg(o.photo)}" alt="${esc(o.title)}"><div class="tl">${tags(o)}</div>
      <div class="stamp"><b>${esc(o.badge)}</b><small>${esc(o.unit)}</small></div></div>
      <div class="body">${extra}<h3>${esc(o.title)}</h3>${at}<p class="desc">${esc(o.description)}</p>
      <div class="foot"><span class="terms">${esc(o.terms)}${o.validUntil ? ` · Win it till ${esc(fmtDate(o.validUntil))}` : ''}</span>${btn}</div></div></article>`;
  }

  function cafeCard(c) {
    return `<a class="card cafe-card" href="${cafeUrl(c)}"><div class="pic"><img loading="lazy" src="${safeImg(c.photo)}" alt="${esc(c.name)}">
      ${c.rating ? `<span class="pill pill-white rate">★ ${Number(c.rating).toFixed(1)}</span>` : ''}
      <div class="over"><div style="display:flex;gap:6px;margin-bottom:6px">${c.sample ? '<span class="pill pill-sample">Sample</span>' : ''}<span class="pill pill-gold">${esc(TYPE_NAME[c.type])}</span></div>
      <h3>${esc(c.name)}</h3><p>${esc([c.area, c.city].filter(Boolean).join(', '))}${c.offers ? ` · ${c.offers} offer${c.offers > 1 ? 's' : ''}` : ''}</p></div></div></a>`;
  }

  function modal(html) {
    const m = document.createElement('div');
    m.className = 'modal'; m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => m.remove();
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
    document.body.append(m);
    m.querySelector('button, a')?.focus();
    return m;
  }

  const fmtDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  async function howToWin(o) {
    const { spinMinOrder: min = 1000 } = await me();
    modal(`<img src="${safeImg(o.photo)}" alt=""><div class="in"><span class="eyebrow lines">Win this coupon</span><h3>${esc(o.title)}</h3>
      <p class="muted">PomCaff coupons are not given away. You win them on the spin wheel:</p>
      <ol class="how-win"><li>Visit <b>${esc(o.cafe.name)}</b> and scan the QR code on your table.</li>
        <li>Order <b>₹${min} or more</b> through the QR menu.</li>
        <li>When the café accepts your order, spin the wheel. You may win this or another of their coupons, or get “Better luck next time”.</li>
        <li>A won code is saved in My account and works once on your next QR order there, until its end date.</li></ol>
      <p class="muted" style="font-size:13px">${esc(o.terms)}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn btn-gold" href="${cafeUrl(o.cafe)}">See ${esc(o.cafe.name)}</a><a class="btn btn-ghost" href="/spin">About spin &amp; win</a><button class="btn btn-ghost" data-close>Close</button></div></div>`);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-howto]');
    if (b && shown.has(Number(b.dataset.howto))) { e.preventDefault(); howToWin(shown.get(Number(b.dataset.howto))); }
  });

  // Shrinks a photo in the browser before upload (max 1400px JPEG).
  function shrinkImage(file, max = 1400) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error('Please choose a JPG, PNG or WebP photo.'));
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(img.src);
        resolve(cv.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Could not read that photo.'));
      img.src = URL.createObjectURL(file);
    });
  }

  const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
  return { esc, $, $$, api, me, toast, header, footer, ticker, offerCard, cafeCard, cafeUrl, modal, howToWin, safeImg, shrinkImage, fmtDate, stars, TYPE_NAME };
})();
