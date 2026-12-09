{
window.__loops = [];
const D = window.DATA, A = window.Art;
const $ = s => document.querySelector(s);
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = () => matchMedia('(max-width: 860px)').matches;
const canHover = matchMedia('(hover: hover)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
let toastT;
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3800); };
const visible = {};
const io = new IntersectionObserver(es => es.forEach(e => { visible[e.target.id] = e.isIntersecting; }), { rootMargin: '200px 0px' });
['home', 'kitchen', 'menu', 'cocktails', 'stations'].forEach(id => io.observe(document.getElementById(id)));

/* ---------- opening hours ---------- */
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const fmtT = s => { let [h, m] = s.split(':').map(Number); const ap = h >= 12 && h < 24 ? 'PM' : 'AM'; h = h % 12 || 12; return h + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + ap; };
function openState() {
  const now = new Date(), day = now.getDay(), min = now.getHours() * 60 + now.getMinutes();
  const prev = D.hours[(day + 6) % 7];
  if (prev && toMin(prev[1]) < toMin(prev[0]) && min < toMin(prev[1])) return [true, 'Open now · until ' + prev[1]];
  const h = D.hours[day];
  if (h) { const o = toMin(h[0]), c = toMin(h[1]) < o ? toMin(h[1]) + 1440 : toMin(h[1]);
    if (min >= o && min < c) return [true, 'Open now · until ' + h[1]];
    if (min < o) return [false, 'Closed · opens ' + h[0]]; }
  for (let k = 1; k < 8; k++) { const d = D.hours[(day + k) % 7]; if (d) return [false, 'Closed · opens ' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(day + k) % 7] + ' ' + d[0]]; }
  return [false, 'Closed'];
}
{ const [o, txt] = openState(); const el = $('#open'); el.classList.toggle('closed', !o); el.querySelector('span').textContent = txt; }

/* ---------- order state (shared by table, combos and booking) ---------- */
const order = new Map();   // key -> {name, price, qty, kind}
const orderListeners = [];
const changed = () => orderListeners.forEach(f => f());
function addItem(key, item, n) {
  const cur = order.get(key) || { ...item, qty: 0 };
  cur.qty += n;
  if (cur.qty <= 0) order.delete(key); else order.set(key, cur);
  changed();
}

/* ---------- 1. hero table ---------- */
{
  const keys = D.signature, N = keys.length, step = 360 / N;
  const table = $('#table'), stage = $('#tStage'), hero = $('#home'), props = $('#props');
  let cur = 0, rot = 0, timer = null, viewing = false;
  const base = () => isPhone() ? -90 : 180;
  table.insertAdjacentHTML('beforeend', keys.map((k, i) => `<div class="dish" data-i="${i}"><div class="up">${A.plate(D.dishes[k].kind)}</div></div>`).join(''));
  const dishes = [...table.querySelectorAll('.dish')];
  const place = () => dishes.forEach((d, i) => { const a = (base() + i * step) * Math.PI / 180; d.style.left = 50 + Math.cos(a) * 36 + '%'; d.style.top = 50 + Math.sin(a) * 36 + '%'; });
  place();
  $('#hDots').innerHTML = keys.map((k, i) => `<button aria-label="${esc(D.dishes[k].name)}"></button>`).join('');
  const dots = [...$('#hDots').children];
  const paint = () => { table.style.transform = `rotate(${rot}deg)`; dishes.forEach(d => { d.querySelector('.up').style.transform = `rotate(${-rot}deg)`; d.style.setProperty('--up', `rotate(${-rot}deg)`); }); };
  const copy = () => {
    const d = D.dishes[keys[cur]], words = d.name.split(' ');
    const first = words.length > 2 ? words.slice(0, words.length - 2).join(' ') : words[0];
    const rest = words.length > 2 ? words.slice(-2).join(' ') : words.slice(1).join(' ');
    const els = ['#hName', '#hDesc', '#hPrice'].map(s => $(s));
    els.forEach(e => { e.classList.remove('anim-in'); void e.offsetWidth; e.classList.add('anim-in'); });
    $('#hName').innerHTML = `${esc(first)} <em>${esc(rest)}</em>`;
    $('#hDesc').textContent = d.desc;
    $('#hPrice').textContent = inr(d.price);
    $('#hIdx').textContent = String(cur + 1).padStart(2, '0');
    dots.forEach((b, i) => b.classList.toggle('on', i === cur));
    dishes.forEach((el, i) => el.classList.toggle('front', i === cur));
  };
  function go(i) {
    closeView();
    let delta = ((i - cur) % N + N) % N; if (delta > N / 2) delta -= N;
    cur = ((i % N) + N) % N; rot -= delta * step; paint(); copy();
  }
  const stop = () => { clearInterval(timer); timer = null; };
  const auto = () => { if (!reduce && !timer) timer = setInterval(() => { if (visible.home && !viewing && !document.hidden) go(cur + 1); }, 5000); };
  $('#hPrev').onclick = () => { stop(); go(cur - 1); };
  $('#hNext').onclick = () => { stop(); go(cur + 1); };
  dots.forEach((b, i) => b.onclick = () => { stop(); go(i); });
  // flying ingredients
  function openView() {
    viewing = true; hero.classList.add('viewing'); $('#hView').textContent = 'Back to the table';
    const a = base() * Math.PI / 180, cx = 50 + Math.cos(a) * 36, cy = 50 + Math.sin(a) * 36;
    const ks = D.dishes[keys[cur]].props || ['chilli', 'anise', 'garlic', 'lime'];
    props.innerHTML = Array.from({ length: 8 }, (_, j) => `<span style="left:${cx}%;top:${cy}%">${A.prop(ks[j % ks.length])}</span>`).join('');
    requestAnimationFrame(() => requestAnimationFrame(() => [...props.children].forEach((s, j) => {
      const ang = (j / 8) * Math.PI * 2 + .3, d = 15 + (j % 3) * 3;
      s.style.opacity = 1; s.style.transform = `translate(${Math.cos(ang) * d * stage.offsetWidth / 100}px,${Math.sin(ang) * d * stage.offsetWidth / 100}px) rotate(${j * 47}deg)`;
    })));
  }
  function closeView() { if (!viewing) return; viewing = false; hero.classList.remove('viewing'); $('#hView').textContent = 'View the dish'; [...props.children].forEach(s => { s.style.opacity = 0; s.style.transform = 'none'; }); }
  $('#hView').onclick = () => { stop(); viewing ? closeView() : openView(); };
  // drag to rotate
  let drag = null, moved = 0;
  const ang = e => { const b = table.getBoundingClientRect(); return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180 / Math.PI; };
  table.addEventListener('pointerdown', e => { stop(); closeView(); drag = { a: ang(e), id: e.pointerId }; moved = 0; });
  table.addEventListener('pointermove', e => {
    if (!drag) return;
    let d = ang(e) - drag.a; if (d > 180) d -= 360; if (d < -180) d += 360;
    moved += Math.abs(d);
    if (moved > 3 && !table.classList.contains('drag')) { table.classList.add('drag'); table.setPointerCapture(drag.id); }
    if (table.classList.contains('drag')) { rot += d; drag.a = ang(e); paint(); }
  });
  const end = e => {
    if (!drag) return;
    const wasDrag = table.classList.contains('drag'); drag = null; table.classList.remove('drag');
    if (wasDrag) { const s = Math.round(-rot / step); rot = -s * step; cur = ((s % N) + N) % N; paint(); copy(); }
    else { const d = e.target.closest('.dish'); if (d) go(+d.dataset.i); }
  };
  table.addEventListener('pointerup', end); table.addEventListener('pointercancel', end);
  addEventListener('keydown', e => { if (!visible.home || e.target.closest('input,textarea,[role=slider]')) return; if (e.key === 'ArrowRight') { stop(); go(cur + 1); } if (e.key === 'ArrowLeft') { stop(); go(cur - 1); } });
  let wasPhone = isPhone();
  addEventListener('resize', () => { if (isPhone() !== wasPhone) { wasPhone = isPhone(); place(); } });
  paint(); copy(); auto();
  // ticker
  const items = ['Open noon to 23:30', 'Wok hei since the first flame', 'Dim sum brunch · Sat & Sun', 'Happy hour 5–7 PM', 'Live sets on Saturday', 'Book the sunset deck'];
  $('#ticker').innerHTML = [...items, ...items].map(t => `<span><b>✦</b> ${esc(t)}</span>`).join('');
}

/* ---------- 2. set your own table ---------- */
{
  let tab = 'wok';
  const slots = [[50, 50], [50, 21], [75, 35], [75, 65], [50, 79], [25, 65], [25, 35], [68, 50], [32, 50]];
  const tabs = $('#bTabs'), list = $('#bList'), bt = $('#btable');
  tabs.innerHTML = D.tableTabs.map(([k, n]) => `<button role="tab" data-k="${k}" aria-selected="${k === tab}">${esc(n)}</button>`).join('');
  const renderList = () => {
    list.innerHTML = Object.entries(D.dishes).filter(([, d]) => d.cat === tab).map(([k, d]) => {
      const q = order.get(k)?.qty;
      return `<li><span class="th">${A.plate(d.kind)}</span><div><h3><span class="veg${d.veg ? '' : ' non'}" title="${d.veg ? 'Vegetarian' : 'Non-vegetarian'}"></span>${esc(d.name)} ·<i>${esc(d.cn)}</i></h3><p>${esc(d.desc)}</p></div><span class="pr">${inr(d.price)}</span><button class="add" data-k="${k}" aria-label="Add ${esc(d.name)}"${q ? ` data-q="${q}"` : ''}>+</button></li>`;
    }).join('');
  };
  tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.k; [...tabs.children].forEach(x => x.setAttribute('aria-selected', x === b)); renderList(); });
  list.addEventListener('click', e => { const b = e.target.closest('.add'); if (!b) return; const d = D.dishes[b.dataset.k]; addItem(b.dataset.k, { name: d.name, price: d.price, kind: d.kind }, 1); });
  let shown = [];
  const renderTable = () => {
    const keys = [...order.keys()].filter(k => order.get(k).kind).slice(0, slots.length);
    bt.querySelectorAll('.bdish').forEach(el => { if (!keys.includes(el.dataset.k)) el.remove(); });
    keys.forEach((k, i) => {
      let el = bt.querySelector(`.bdish[data-k="${k}"]`);
      if (!el) { el = document.createElement('div'); el.className = 'bdish'; el.dataset.k = k; el.innerHTML = A.plate(order.get(k).kind) + '<b hidden></b>'; bt.appendChild(el); }
      el.style.left = slots[i][0] + '%'; el.style.top = slots[i][1] + '%';
      const q = order.get(k).qty, b = el.querySelector('b'); b.hidden = q < 2; b.textContent = '×' + q;
    });
    $('#bEmpty').hidden = keys.length > 0; shown = keys;
  };
  const renderTicket = () => {
    const lines = [...order.entries()];
    const n = lines.reduce((s, [, v]) => s + v.qty, 0), tot = lines.reduce((s, [, v]) => s + v.qty * v.price, 0);
    $('#tCount').textContent = n + (n === 1 ? ' dish' : ' dishes');
    $('#tTotal').textContent = inr(tot);
    $('#tOrder').disabled = !n;
    $('#tLines').innerHTML = n ? lines.map(([k, v]) => `<li><span>${esc(v.name)}</span><span class="qty"><button data-k="${esc(k)}" data-d="-1" aria-label="One less">−</button>${v.qty}<button data-k="${esc(k)}" data-d="1" aria-label="One more">+</button></span><span class="lp">${inr(v.qty * v.price)}</span></li>`).join('') : '<li class="muted">No dishes yet</li>';
  };
  $('#tLines').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) addItem(b.dataset.k, order.get(b.dataset.k), +b.dataset.d); });
  orderListeners.push(renderList, renderTable, renderTicket);
  ['kungpao', 'greens', 'xlb'].forEach(k => { const d = D.dishes[k]; order.set(k, { name: d.name, price: d.price, kind: d.kind, qty: k === 'kungpao' ? 2 : 1 }); });
  changed();
  $('#tOrder').onclick = () => { window.__preorder = true; changed(); document.getElementById('book').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); toast('Your table is added to the booking as a pre-order'); };
}

/* ---------- 3. kitchen: embers + combos ---------- */
{
  $('#combos').innerHTML = D.combos.map((c, i) => `<article class="combo"><div class="c-img">${A.plate(c.kind)}<span class="c-tag">${esc(c.tag)}</span><span class="c-rate">★ ${c.rating}</span></div><div class="c-body"><h3>${esc(c.name)}</h3><p>${esc(c.items)}</p><div class="c-price"><s>${inr(c.old)}</s><b>${inr(c.price)}</b><em>Save ${inr(c.old - c.price)}</em></div><button class="btn" data-c="${i}">Add to booking</button></div></article>`).join('');
  $('#combos').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; const c = D.combos[+b.dataset.c]; addItem('combo' + b.dataset.c, { name: c.name, price: c.price }, 1); window.__preorder = true; changed(); toast(c.name + ' added to your booking'); });
  const cv = $('#embers'), ctx = cv.getContext('2d');
  const sprite = document.createElement('canvas'); sprite.width = sprite.height = 64;
  { const g = sprite.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,220,140,1)'); gr.addColorStop(.25, 'rgba(255,140,40,.8)'); gr.addColorStop(1, 'rgba(255,60,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  let W, H, ps = [];
  const size = () => { const r = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * r; cv.height = H * r; ctx.setTransform(r, 0, 0, r, 0, 0); ps = Array.from({ length: Math.round(W / 10) }, () => spawn(true)); };
  const spawn = any => ({ x: W * (.35 + Math.random() * .65), y: any ? Math.random() * H : H + 10, v: .4 + Math.random() * 1.4, s: 4 + Math.random() * 14, w: Math.random() * 6.28, a: .3 + Math.random() * .7 });
  new ResizeObserver(size).observe(cv);
  window.__loops.push(() => {
    if (!visible.kitchen || !W) return;
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W * .78, H * 1.05, 0, W * .78, H * 1.05, H * .9); g.addColorStop(0, 'rgba(255,110,20,.55)'); g.addColorStop(1, 'rgba(255,60,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    ps.forEach((p, i) => { p.y -= p.v; p.w += .03; p.x += Math.sin(p.w) * .6; const life = p.y / H; ctx.globalAlpha = clamp(life, 0, 1) * p.a; ctx.drawImage(sprite, p.x - p.s, p.y - p.s, p.s * 2, p.s * 2); if (p.y < -20) ps[i] = spawn(false); });
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  });
}

/* ---------- 4. dining strips ---------- */
{
  const wrap = $('#strips');
  wrap.innerHTML = D.dining.map(([n, t, k, c1, c2], i) => `<button class="strip${i === 7 ? ' open' : ''}" data-i="${i}" aria-label="${esc(n)}">${A.scene(k, c1, c2, 600, 900)}<span class="s-v">${esc(n)}</span><span class="s-o"><small>${String(i + 1).padStart(2, '0')} / ${D.dining.length}</small><b>${esc(n)}</b><span>${esc(t)}</span></span></button>`).join('');
  const strips = [...wrap.children];
  const open = i => strips.forEach((s, j) => s.classList.toggle('open', j === i));
  let lockY = null;
  strips.forEach((s, i) => {
    if (canHover) s.addEventListener('pointerenter', () => { if (!isPhone()) open(i); });
    s.addEventListener('click', () => { open(i); lockY = scrollY; });
  });
  addEventListener('scroll', () => {
    if (!isPhone()) return;
    if (lockY !== null) { if (Math.abs(scrollY - lockY) < innerHeight / 3) return; lockY = null; }
    const line = innerHeight * .55;
    const hit = strips.findIndex(s => { const b = s.getBoundingClientRect(); return b.top <= line && b.bottom >= line; });
    if (hit >= 0 && !strips[hit].classList.contains('open')) open(hit);
  }, { passive: true });
}

/* ---------- 5. menu book ---------- */
{
  const ch = D.menuChapters, sec = $('#menu'), book = $('#book'), wrap = book.parentElement;
  const list = (c, n) => `<div class="pg-kick"><span>The Wok · Menu</span><span>${String(n + 1).padStart(2, '0')}</span></div><div class="pg-title"><i>${esc(c.cn)}</i><b>${esc(c.name)}</b></div><p class="pg-note">${esc(c.note)}</p><ul class="pg-list">${c.items.map(([nm, cn, p, v]) => `<li><span class="veg${v ? '' : ' non'}"></span><span>${esc(nm)}</span><span class="dots"></span><em>${inr(p)}</em><small>${esc(cn)}</small></li>`).join('')}</ul><div class="pg-foot"><span>Prices include GST</span><span>${n * 2 + 2}</span></div>`;
  const photo = (c, i) => `${A.scene(c.art, '#2a120c', i % 2 ? '#ffb02e' : '#ff6a1a', 400, 560)}<div class="ph-cap"><i>${esc(c.cn)}</i><b>${esc(c.name)}</b><span>${esc(c.note)}</span></div>`;
  const faces = [['cover', `<div><div class="c-logo"><span>The</span>WOK</div><div class="c-menu">The Menu</div><small>Chinese kitchen by the sea</small></div>`]];
  const backs = [];
  ch.forEach((c, i) => { backs.push(['photo', photo(c, i)]); faces.push(['page', list(c, i)]); });
  backs.push(['endpaper', `<div><b>Thank you</b><p>Ask about today's specials and the seven-course tasting.</p><a class="btn sun sm" href="#book">Reserve the tasting</a></div>`]);
  const L = faces.length;  // 7 leaves
  book.innerHTML = `<div class="leaf" style="z-index:0"><div class="face cover" style="filter:brightness(.8)"></div></div>` + faces.map((f, i) => `<div class="leaf" data-i="${i}"><div class="face ${f[0]}">${f[1]}</div><div class="face back ${backs[i][0]}">${backs[i][1]}</div><div class="shade"></div></div>`).join('');
  const leaves = [...book.querySelectorAll('.leaf[data-i]')];
  const chips = ['Cover', ...ch.map(c => c.name)];
  $('#bookChips').innerHTML = chips.map((c, i) => `<button data-s="${i}">${esc(c)}</button>`).join('');
  const chipEls = [...$('#bookChips').children];
  let top = 0, span = 1, p = 0, target = 0, lastP = -1;
  const measure = () => { sec.style.height = innerHeight * (1 + L * .8) + 'px'; top = sec.getBoundingClientRect().top + scrollY; span = sec.offsetHeight - innerHeight; lastP = -1; };
  measure(); addEventListener('resize', measure); addEventListener('load', measure);
  $('#bookChips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const s = +b.dataset.s; scrollTo({ top: top + (s + .12) / L * span, behavior: reduce ? 'auto' : 'smooth' }); });
  const draw = () => {
    const pw = wrap.offsetWidth / (isPhone() ? 1 : 2);
    let first = -1, last = -1;
    const ts = leaves.map((l, i) => ease(clamp((p - i - .1) / .8, 0, 1)));
    ts.forEach((t, i) => { if (t === 0 && first < 0) first = i; if (t === 1) last = i; });
    leaves.forEach((l, i) => {
      const t = ts[i], sh = l.querySelector('.shade');
      if (t === 0) { l.style.transform = 'none'; l.style.zIndex = L - i; l.style.visibility = (i === first || (i === first + 1 && ts[first] > 0)) ? 'visible' : 'hidden'; sh.style.opacity = 0; }
      else if (t === 1) { l.style.transform = 'rotateY(-180deg)'; l.style.zIndex = i; l.style.visibility = i === last || i === last - 1 ? 'visible' : 'hidden'; sh.style.opacity = 0; }
      else { const lift = Math.sin(Math.PI * t); l.style.transform = `rotateY(${-180 * t}deg) translateZ(${lift * 30}px) skewY(${lift * (t < .5 ? -1.2 : 1.2)}deg)`; l.style.zIndex = L + 2; l.style.visibility = 'visible'; sh.style.opacity = lift * .9; }
    });
    // the page under a turning leaf must stay visible
    const turning = ts.findIndex(t => t > 0 && t < 1);
    if (turning >= 0) { if (leaves[turning + 1]) leaves[turning + 1].style.visibility = 'visible'; if (leaves[turning - 1]) leaves[turning - 1].style.visibility = 'visible'; }
    const open = clamp(p / 1, 0, 1), shift = isPhone() ? 0 : Math.round(-pw / 2 * (1 - ease(open)));
    book.style.transform = `translateX(${shift}px)`;
    const s = clamp(Math.round(p - .4), 0, chips.length - 1);
    chipEls.forEach((c, i) => c.classList.toggle('on', i === s));
  };
  window.__loops.push(() => {
    if (!visible.menu && lastP >= 0) return;
    target = clamp((scrollY - top) / span, 0, 1) * L;
    p += (target - p) * (reduce ? 1 : .09);
    if (Math.abs(target - p) < .002) p = target;
    if (p === lastP) return;
    lastP = p; draw();
  });
}

/* ---------- 6. booking ---------- */
{
  const st = { date: null, time: null, zone: null, seat: '', guests: 2 };
  const days = [], now = new Date();
  for (let k = 0; k < 14; k++) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k); days.push(d); }
  const dLabel = d => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  $('#fDates').innerHTML = days.map((d, i) => `<button type="button" data-i="${i}" aria-pressed="false" ${D.hours[d.getDay()] ? '' : 'disabled title="Closed"'}><small>${i === 0 ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' })}</small>${d.getDate()}</button>`).join('');
  const renderTimes = () => {
    const d = st.date !== null ? days[st.date] : null, today = d && st.date === 0, nowM = now.getHours() * 60 + now.getMinutes();
    $('#fTimes').innerHTML = D.slots.map(t => `<button type="button" data-t="${t}" aria-pressed="${st.time === t}" ${today && toMin(t) <= nowM + 30 ? 'disabled' : ''}>${fmtT(t)}</button>`).join('');
  };
  $('#fZones').innerHTML = D.zones.map(([n, , c1, c2], i) => `<button type="button" data-z="${i}" aria-pressed="false">${A.scene(['glass', 'sun', 'neon', 'sun'][i], c1, c2, 200, 120)}<span>${esc(n)}</span></button>`).join('');
  $('#bSlides').innerHTML = D.zones.map(([, , c1, c2], i) => `<div${i === 0 ? ' class="on"' : ''}>${A.scene(['glass', 'sun', 'neon', 'table'][i], c1, c2, 500, 700)}</div>`).join('');
  const slides = [...$('#bSlides').children]; let si = 0;
  const showSlide = i => { si = i; slides.forEach((s, j) => s.classList.toggle('on', j === i)); };
  if (!reduce) setInterval(() => { if (st.zone === null && !document.hidden) showSlide((si + 1) % slides.length); }, 4200);
  const upd = () => {
    $('#btDate').textContent = st.date !== null ? dLabel(days[st.date]) : '–';
    $('#btTime').textContent = st.time ? fmtT(st.time) : '–';
    $('#btGuests').textContent = st.guests;
    $('#btSeat').textContent = st.zone !== null ? D.zones[st.zone][0] + (st.seat ? ' · ' + st.seat : '') : '–';
    $('#gOut').textContent = st.guests;
    [...$('#fDates').children].forEach((b, i) => b.setAttribute('aria-pressed', i === st.date));
    [...$('#fZones').children].forEach((b, i) => b.setAttribute('aria-pressed', i === st.zone));
    const stamp = $('#btStamp'); stamp.textContent = 'Draft'; stamp.className = '';
  };
  const firstOpen = days.findIndex((d, i) => D.hours[d.getDay()] && (i > 0 || now.getHours() < 21));
  st.date = firstOpen; st.time = '20:00'; renderTimes(); upd();
  $('#fDates').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; st.date = +b.dataset.i; if (st.date === 0) st.time = null; renderTimes(); upd(); });
  $('#fTimes').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; st.time = b.dataset.t; renderTimes(); upd(); });
  $('#fZones').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.zone = +b.dataset.z; st.seat = ''; showSlide(st.zone); upd(); });
  $('#gMinus').onclick = () => { st.guests = Math.max(1, st.guests - 1); upd(); };
  $('#gPlus').onclick = () => { st.guests = Math.min(20, st.guests + 1); upd(); };
  orderListeners.push(() => {
    const lines = [...order.values()], tot = lines.reduce((s, v) => s + v.qty * v.price, 0);
    const txt = lines.length && window.__preorder ? `Pre-order · ${inr(tot)} · ${lines.map(v => (v.qty > 1 ? v.qty + '× ' : '') + v.name).join(', ')}` : '';
    ['#fPre', '#btPre'].forEach(s => { $(s).hidden = !txt; $(s).textContent = txt; });
  });
  window.__setSeat = (z, seat) => { st.zone = z; st.seat = seat; showSlide(z); upd(); };
  $('#bookForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#fName'), phone = $('#fPhone'), digits = phone.value.replace(/\D/g, '');
    const errs = [];
    if (st.date === null) errs.push('pick a date');
    if (!st.time) errs.push('pick a time');
    if (st.zone === null) errs.push('choose a seat');
    name.setAttribute('aria-invalid', name.value.trim().length < 2); if (name.value.trim().length < 2) errs.push('add your name');
    phone.setAttribute('aria-invalid', digits.length < 10); if (digits.length < 10) errs.push('add a 10-digit phone number');
    $('#fErr').textContent = errs.length ? 'Please ' + errs.join(', ') + '.' : '';
    if (errs.length) return;
    const stamp = $('#btStamp'); stamp.textContent = 'Requested'; stamp.className = 'ok';
    toast(`Thanks, ${name.value.trim().split(' ')[0]}. Table for ${st.guests} on ${dLabel(days[st.date])} at ${fmtT(st.time)} requested.`);
  });
}

/* ---------- 7. cocktail reel ---------- */
{
  const sec = $('#cocktails'), track = $('#track');
  track.innerHTML = D.cocktails.map(([n, d, c, bg, type], i) => `<div class="cc"><span class="no">${String(i + 1).padStart(2, '0')}</span><div class="card" style="--tilt:${i % 2 ? 2 : -2}deg">${A.cocktail(c, bg, type)}<div class="nm"><b>${esc(n)}</b><span>${esc(d)}</span></div></div></div>`).join('');
  const cards = [...track.querySelectorAll('.card')];
  let top = 0, span = 1, maxX = 0, x = 0, lastP = -1, hold = 0;
  const measure = () => {
    maxX = Math.max(0, track.scrollWidth - innerWidth); hold = innerHeight * .25;
    sec.style.height = innerHeight + maxX + hold * 2 + 'px';
    top = sec.getBoundingClientRect().top + scrollY; span = sec.offsetHeight - innerHeight; lastP = -1;
  };
  measure(); addEventListener('resize', measure); addEventListener('load', measure); document.fonts?.ready.then(measure);
  window.__loops.push(() => {
    if (!visible.cocktails && lastP >= 0) return;
    const p = clamp((scrollY - top - hold) / Math.max(1, span - 2 * hold), 0, 1), tx = -p * maxX;
    x += (tx - x) * (reduce ? 1 : .1);
    if (Math.abs(tx - x) < .3) x = tx;
    track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    const wob = clamp((tx - x) * .02, -8, 8);
    cards.forEach((c, i) => c.style.setProperty('--tilt', (i % 2 ? 2 : -2) + wob + 'deg'));
    if (p !== lastP) { lastP = p; const n = Math.min(8, Math.floor(p * 7.999) + 1); $('#reelNum').textContent = String(n).padStart(2, '0') + ' / 08'; $('#reelBar').style.width = (12.5 + p * 87.5) + '%'; }
  });
  // typing headline
  const words = ['Wildly', 'Seriously', 'Dangerously', 'Much too'], el = $('#typed');
  if (!reduce) { let w = 0, n = words[0].length, dir = -1, wait = 40;
    setInterval(() => { if (!visible.cocktails) return; if (wait > 0) { wait--; return; }
      n += dir; if (n <= 0) { dir = 1; w = (w + 1) % words.length; wait = 4; } if (n >= words[w].length) { dir = -1; wait = 36; }
      el.textContent = words[w].slice(0, Math.max(0, n)) || ' '; }, 70); }
  // jelly ribbon
  const svg = $('#ribbon'), path = $('#ribPath'), band = $('#ribBand'), tp = $('#ribText');
  tp.textContent = Array(6).fill(D.cocktails.map(c => c[0]).join('  ✦  ')).join('  ✦  ');
  let mouse = null, t0 = 0;
  svg.parentElement.parentElement.addEventListener('pointermove', e => { const b = svg.getBoundingClientRect(); mouse = [e.clientX - b.left, e.clientY - b.top]; });
  svg.parentElement.parentElement.addEventListener('pointerleave', () => mouse = null);
  window.__loops.push(ts => {
    if (!visible.cocktails) return;
    t0 = ts / 1000;
    const W = svg.clientWidth, H = svg.clientHeight, mid = H / 2, pts = [];
    for (let xx = -80; xx <= W + 80; xx += 40) {
      let y = mid + Math.sin(xx * .006 + t0 * 1.1) * H * .22 + Math.sin(xx * .017 - t0 * 1.7) * 6;
      if (mouse) { const dx = xx - mouse[0], d = Math.exp(-(dx * dx) / 9000); y += (mouse[1] - y) * d * .6 + Math.sin(t0 * 9 + xx * .05) * d * 6; }
      pts.push([xx, y]);
    }
    let d = `M${pts[0][0]} ${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c2, e] = pts[i]; d += ` Q${a} ${b.toFixed(1)} ${((a + c2) / 2)} ${((b + e) / 2).toFixed(1)}`; }
    path.setAttribute('d', d); band.setAttribute('d', d);
    tp.setAttribute('startOffset', -((t0 * 70) % 1400));
  });
  $('#ribText').setAttribute('dominant-baseline', 'middle');
}

/* ---------- 8. offers ---------- */
{
  const tr = $('#oTrack');
  tr.innerHTML = D.offers.map(o => `<article class="o-slide"><div><small>${esc(o.kicker)}</small><h3>${esc(o.title)}</h3><p>${esc(o.text)}</p><a class="btn sun" href="#book">${esc(o.cta)} <b>→</b></a></div><div class="o-art">${o.kind === 'glass' ? A.scene('glass', '#7d0a1f', '#ffc21a', 360, 360).replace('<svg', '<svg style="border-radius:50%"') : A.plate(o.kind)}</div></article>`).join('');
  $('#oDots').innerHTML = D.offers.map((o, i) => `<button aria-label="Offer ${i + 1}"></button>`).join('');
  const dots = [...$('#oDots').children];
  const idx = () => Math.round(tr.scrollLeft / tr.clientWidth);
  const goTo = i => tr.scrollTo({ left: ((i + D.offers.length) % D.offers.length) * tr.clientWidth });
  const mark = () => dots.forEach((d, i) => d.classList.toggle('on', i === idx()));
  tr.addEventListener('scroll', mark, { passive: true }); mark();
  $('#oPrev').onclick = () => { held = true; goTo(idx() - 1); };
  $('#oNext').onclick = () => { held = true; goTo(idx() + 1); };
  dots.forEach((d, i) => d.onclick = () => { held = true; goTo(i); });
  let held = false; tr.addEventListener('pointerdown', () => held = true);
  $('#offers').addEventListener('keydown', e => { if (e.key === 'ArrowRight') goTo(idx() + 1); if (e.key === 'ArrowLeft') goTo(idx() - 1); });
  if (!reduce) setInterval(() => { if (!held && !document.hidden) goTo(idx() + 1); }, 5200);
}

/* ---------- 9. bar nights ---------- */
{
  const tr = $('#nTrack');
  const card = (n, i) => `<div class="nc" style="--r:${[-3, 2, -1.5, 3][i % 4]}deg"><button aria-expanded="false"><div class="ph">${A.scene(['neon', 'neon', 'glass', 'sun', 'glass', 'table', 'neon', 'glass'][i % 8], n.hue[0], n.hue[1], 250, 260)}<span class="day">${esc(n.day)}</span></div><div class="bar"><b>${esc(n.title)}</b><i>→</i></div></button><div class="det"><div><dl><dt>Category</dt><dd>${esc(n.cat)}</dd><dt>When</dt><dd>${esc(n.day)}</dd></dl><p>${esc(n.text)}</p></div></div></div>`;
  tr.innerHTML = D.nights.map(card).join('') + D.nights.map(card).join('');
  const all = [...tr.children];
  all.slice(D.nights.length).forEach(c => c.setAttribute('aria-hidden', 'true'));
  const open = el => { all.forEach(c => { const on = c === el && !c.classList.contains('open'); c.classList.toggle('open', on); c.querySelector('button').setAttribute('aria-expanded', on); }); tr.classList.toggle('paused', all.some(c => c.classList.contains('open'))); };
  tr.addEventListener('click', e => { const c = e.target.closest('.nc'); if (c) open(c); });
  if (canHover) all.forEach(c => { c.addEventListener('pointerenter', () => { if (!c.classList.contains('open')) open(c); }); c.addEventListener('pointerleave', () => { if (c.classList.contains('open')) open(c); }); });
}

/* ---------- 10. fire & steam ---------- */
{
  const wipe = $('#wipe'), top = $('#wTop'), handle = $('#wHandle');
  const fire = $('#cFire'), steam = $('#cSteam'), fx = fire.getContext('2d'), sx = steam.getContext('2d');
  const mk = (stops) => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); stops.forEach(s => gr.addColorStop(s[0], s[1])); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; };
  const flame = mk([[0, 'rgba(255,240,180,1)'], [.3, 'rgba(255,140,30,.9)'], [1, 'rgba(255,40,0,0)']]);
  const puff = mk([[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
  let W = 0, H = 0, fp = [], sp = [], pos = .5, touched = false;
  const size = () => { const r = Math.min(devicePixelRatio || 1, 2); W = wipe.clientWidth; H = wipe.clientHeight; [fire, steam].forEach(c => { c.width = W * r; c.height = H * r; c.getContext('2d').setTransform(r, 0, 0, r, 0, 0); }); fp = []; sp = []; };
  new ResizeObserver(size).observe(wipe);
  const set = v => { pos = clamp(v, .05, .95); top.style.clipPath = `inset(0 0 0 ${pos * 100}%)`; handle.style.left = pos * 100 + '%'; handle.setAttribute('aria-valuenow', Math.round(pos * 100)); };
  set(.5);
  const fromEv = e => { const b = wipe.getBoundingClientRect(); set((e.clientX - b.left) / b.width); };
  let dragging = false;
  handle.addEventListener('pointerdown', e => { touched = dragging = true; handle.setPointerCapture(e.pointerId); e.preventDefault(); });
  handle.addEventListener('pointermove', e => { if (dragging) fromEv(e); });
  handle.addEventListener('pointerup', () => dragging = false);
  handle.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { touched = true; set(pos - .05); } if (e.key === 'ArrowRight') { touched = true; set(pos + .05); } });
  wipe.addEventListener('click', e => { if (e.target.closest('a,button')) return; touched = true; fromEv(e); });
  const scenery = (c, kind) => {
    if (kind === 'fire') {
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1a0805'); g.addColorStop(1, '#3a1206'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = '#0c0706'; c.beginPath(); c.ellipse(W * .27, H * .78, W * .2, H * .08, 0, 0, 6.28); c.fill();
      c.strokeStyle = '#2a2020'; c.lineWidth = 10; c.beginPath(); c.ellipse(W * .27, H * .72, W * .17, H * .1, 0, 0, Math.PI); c.stroke();
      c.fillStyle = '#1e1614'; c.fillRect(W * .44, H * .62, W * .12, 10);
    } else {
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2a2a2c'); g.addColorStop(1, '#5a4a3a'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (let k = 0; k < 3; k++) { const x = W * (.62 + k * .12), y = H * (.62 - (k % 2) * .05); for (let j = 0; j < 3; j++) { c.fillStyle = j % 2 ? '#b98a4e' : '#a47838'; c.fillRect(x - W * .055, y + j * H * .06, W * .11, H * .055); c.fillStyle = '#7a5428'; c.fillRect(x - W * .055, y + j * H * .06, W * .11, 4); } }
    }
  };
  window.__loops.push(ts => {
    if (!visible.stations || !W) return;
    if (!touched && !reduce) set(.5 + Math.sin(ts / 1600) * .18);
    scenery(fx, 'fire'); scenery(sx, 'steam');
    if (fp.length < 140) fp.push({ x: W * (.15 + Math.random() * .24), y: H * .72, v: 1.5 + Math.random() * 3, s: 14 + Math.random() * 30, l: 1 });
    if (sp.length < 60) sp.push({ x: W * (.55 + Math.random() * .4), y: H * .62, v: .4 + Math.random() * .8, s: 30 + Math.random() * 50, l: 1, w: Math.random() * 6 });
    fx.globalCompositeOperation = 'lighter';
    fp = fp.filter(p => { p.y -= p.v; p.x += Math.sin(ts / 200 + p.y * .05) * .8; p.l -= .012; fx.globalAlpha = Math.max(0, p.l) * .8; const s = p.s * p.l; fx.drawImage(flame, p.x - s, p.y - s, s * 2, s * 2); return p.l > 0; });
    fx.globalAlpha = 1; fx.globalCompositeOperation = 'source-over';
    sp = sp.filter(p => { p.y -= p.v; p.w += .02; p.x += Math.sin(p.w) * .5; p.l -= .004; p.s += .25; sx.globalAlpha = Math.max(0, p.l) * .7; sx.drawImage(puff, p.x - p.s, p.y - p.s, p.s * 2, p.s * 2); return p.l > 0; });
    sx.globalAlpha = 1;
  });
}

/* ---------- 3D seat picker ---------- */
{
  const m = $('#m3d'), floor = $('#floor'), fw = $('#floorWrap');
  const layout = [[0, 0, 44, 46], [48, 0, 52, 46], [0, 52, 44, 48], [48, 52, 52, 48]];
  const taken = new Set(['B2', 'T1', 'L3', 'S4']);
  let pick = null, last = null;
  floor.innerHTML = D.zones.map(([n, , c1, c2], z) => { const [l, t, w, h] = layout[z], code = n[0];
    return `<div class="zone" style="left:${l}%;top:${t}%;width:${w}%;height:${h}%;background:linear-gradient(135deg,${c2},${c1})"><span>${esc(n)}</span>${[1, 2, 3, 4].map(k => `<button class="seat${taken.has(code + k) ? ' taken' : ''}" data-z="${z}" data-s="${code}${k}" ${taken.has(code + k) ? 'disabled aria-label="Taken"' : `aria-label="${esc(n)} table ${k}"`}>${code}${k}</button>`).join('')}</div>`; }).join('');
  const openM = () => { last = document.activeElement; m.hidden = false; $('#m3dX').focus(); };
  const close = () => { m.hidden = true; last?.focus?.(); };
  document.querySelectorAll('[data-open3d]').forEach(b => b.addEventListener('click', openM));
  $('#m3dX').onclick = close;
  m.addEventListener('click', e => { if (e.target === m) close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !m.hidden) close(); });
  floor.addEventListener('click', e => { const s = e.target.closest('.seat'); if (!s || s.disabled) return; floor.querySelectorAll('.seat').forEach(x => x.classList.toggle('on', x === s)); pick = [+s.dataset.z, 'Table ' + s.dataset.s]; $('#mPick').textContent = D.zones[pick[0]][0] + ' · ' + pick[1]; $('#mUse').disabled = false; });
  $('#mUse').onclick = () => { if (!pick) return; window.__setSeat(pick[0], pick[1]); close(); document.getElementById('book').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); toast('Seat chosen: ' + D.zones[pick[0]][0] + ' · ' + pick[1]); };
  let rz = -20, sx0 = null;
  fw.addEventListener('pointerdown', e => { if (e.target.closest('.seat')) return; sx0 = e.clientX; fw.setPointerCapture(e.pointerId); });
  fw.addEventListener('pointermove', e => { if (sx0 === null) return; rz += (e.clientX - sx0) * .4; sx0 = e.clientX; floor.style.setProperty('--rz', rz + 'deg'); });
  fw.addEventListener('pointerup', () => sx0 = null);
}

/* ---------- nav + footer ---------- */
{
  const links = [...document.querySelectorAll('.links a')];
  const nio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-45% 0px -50% 0px' });
  ['home', 'cocktails', 'menu', 'kitchen', 'nights'].forEach(id => nio.observe(document.getElementById(id)));
  addEventListener('scroll', () => $('#nav').classList.toggle('solid', scrollY > 40), { passive: true });
  $('#fAddr').textContent = D.address;
  $('#fTel').textContent = D.phone;
  const dn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  $('#fHours').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(i => `<li><span>${dn[i]}</span><span>${D.hours[i] ? D.hours[i][0] + '–' + D.hours[i][1] : 'Closed'}</span></li>`).join('');
  $('#yr').textContent = new Date().getFullYear();
}

/* ---------- one animation loop for everything ---------- */
const loop = ts => { window.__loops.forEach(f => f(ts)); requestAnimationFrame(loop); };
requestAnimationFrame(loop);
}
