'use strict';
(() => {
  const DOMAIN = document.body.dataset.domain;
  const RECENT_KEY = 'pixberry.recentCafes';
  const $ = id => document.getElementById(id);
  const form = $('form'), input = $('code'), field = $('field'), errorEl = $('error'), go = $('go');

  // ----- Recently used cafés (this browser only) -----
  const loadRecent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const saveRecent = list => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 5))); } catch { /* private mode */ } };
  function remember(cafe) {
    saveRecent([{ code: cafe.code, name: cafe.name, logo_url: cafe.logo_url, url: cafe.url }, ...loadRecent().filter(c => c.code !== cafe.code)]);
  }

  function logoEl(cafe, el = document.createElement('span')) {
    el.className = 'logo';
    el.textContent = '';
    if (cafe.logo_url) {
      const img = new Image();
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => { img.remove(); el.textContent = initial(cafe); };
      img.src = cafe.logo_url;
      el.append(img);
    } else el.textContent = initial(cafe);
    return el;
  }
  const initial = cafe => (String(cafe.name || cafe.code).trim()[0] || '?').toUpperCase();

  function renderRecent() {
    const list = loadRecent();
    $('recent').hidden = !list.length;
    const ul = $('recent-list');
    ul.textContent = '';
    for (const c of list) {
      const li = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'open';
      const text = document.createElement('span');
      const b = document.createElement('b'); b.textContent = c.name || c.code;
      const small = document.createElement('small'); small.textContent = `${c.code}.${DOMAIN}`;
      text.append(b, small);
      open.append(logoEl(c), text);
      open.addEventListener('click', () => { input.value = c.code; find(c.code); });
      const forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'forget';
      forget.textContent = '×';
      forget.title = `Remove ${c.name || c.code} from this list`;
      forget.setAttribute('aria-label', forget.title);
      forget.addEventListener('click', () => { saveRecent(loadRecent().filter(x => x.code !== c.code)); renderRecent(); });
      li.append(open, forget);
      ul.append(li);
    }
  }

  // ----- Lookup -----
  function showError(msg) {
    errorEl.textContent = msg || '';
    errorEl.hidden = !msg;
    field.classList.toggle('bad', !!msg);
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }

  async function find(raw) {
    showError('');
    if (!String(raw).trim()) { showError('Enter your café code.'); input.focus(); return; }
    go.classList.add('loading');
    go.textContent = 'Finding your café…';
    try {
      const res = await fetch(`/api/lookup?cafe=${encodeURIComponent(raw)}`, { headers: { accept: 'application/json' } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { showError(body.error || 'Something went wrong. Please try again.'); $('find').hidden = false; $('found').hidden = true; input.focus(); return; }
      remember(body);
      showFound(body);
    } catch {
      showError('Couldn’t connect. Check your internet connection and try again.');
    } finally {
      go.classList.remove('loading');
      go.textContent = 'Continue';
    }
  }

  function showFound(cafe) {
    input.value = cafe.code;
    logoEl(cafe, $('cafe-logo'));
    $('cafe-name').textContent = cafe.name;
    const link = $('cafe-url');
    link.href = `${cafe.url}/admin`;
    link.textContent = cafe.url.replace(/^https?:\/\//, '');
    for (const a of $('dests').querySelectorAll('a[data-path]')) a.href = cafe.url + a.dataset.path;
    $('find').hidden = true;
    $('found').hidden = false;
    document.title = `${cafe.name} — Pixberry`;
    history.replaceState(null, '', `?cafe=${encodeURIComponent(cafe.code)}`);
    $('dests').querySelector('a').focus();
  }

  form.addEventListener('submit', e => { e.preventDefault(); find(input.value); });
  input.addEventListener('input', () => { if (!errorEl.hidden) showError(''); });
  $('change').addEventListener('click', () => {
    $('found').hidden = true;
    $('find').hidden = false;
    document.title = 'Pixberry — Find your café';
    history.replaceState(null, '', location.pathname);
    renderRecent();
    input.select();
    input.focus();
  });

  renderRecent();
  // Links like app.pixberry.com/?cafe=bluemoon open that café straight away
  const pre = new URLSearchParams(location.search).get('cafe');
  if (pre) { input.value = pre; find(pre); } else input.focus();
})();
