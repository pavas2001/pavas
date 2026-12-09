{
// ---------- sample data (replace with your API) ----------
const heroDeals = [
  { dish: 'd-latte',     l1: 'Morning', l2: 'Kick combo',   desc: 'A cappuccino and a warm butter croissant, every day before 11 am.', venue: 'The Brew Room', kind: 'Café · Bandra West', rate: '4.7', price: '₹249', was: '₹340' },
  { dish: 'd-mocktail',  l1: '1+1',     l2: 'Mocktails',    desc: 'Buy one mocktail, get one free at the lounge from 5 to 8 pm.', venue: 'Hotel Sapphire Lounge', kind: 'Hotel · Indiranagar', rate: '4.8', price: '₹299', was: '₹598' },
  { dish: 'd-pasta',     l1: 'Lunch',   l2: 'for two',      desc: 'Two pastas, two iced teas and a tiramisu to share on weekdays.', venue: 'Olive & Ember', kind: 'Resto-café · Koregaon Park', rate: '4.6', price: '₹899', was: '₹1,260' },
  { dish: 'd-cake',      l1: 'Flat 20%', l2: 'on cakes',    desc: 'Twenty per cent off every cake and pastry, all week long.', venue: 'Crumb & Co.', kind: 'Bakery · Powai', rate: '4.7', price: '20% off', was: '' },
  { dish: 'd-pancake',   l1: 'Weekend', l2: 'brunch',       desc: 'The full weekend brunch buffet with pancakes, waffles and juices.', venue: 'The Grand Palm Hotel', kind: 'Hotel · Juhu', rate: '4.9', price: '₹1,499', was: '₹1,999' },
  { dish: 'd-icedcoffee', l1: 'Cold brew', l2: '+ sandwich', desc: 'A large cold brew and a grilled club sandwich until noon.', venue: 'Monsoon Bean', kind: 'Café · Hauz Khas', rate: '4.5', price: '₹279', was: '₹380' },
];

const coupons = [
  { type: 'cafe',   tone: '',      off: '30%',  unit: 'OFF',  title: '30% off hot coffees',      venue: 'The Brew Room · Bandra West',          ends: 'Ends in 2 days', code: 'BREW30' },
  { type: 'resto',  tone: 'tg',  off: '₹150', unit: 'OFF',  title: '₹150 off bills over ₹799',  venue: 'Olive & Ember · Koregaon Park',        ends: 'Weekdays only',  code: 'EMBER150' },
  { type: 'hotel',  tone: 'green', off: '1+1',  unit: 'FREE', title: 'Buy 1 mocktail, get 1',     venue: 'Hotel Sapphire Lounge · Indiranagar',  ends: '5–8 pm daily',   code: 'SAPPH11' },
  { type: 'bakery', tone: '',      off: '20%',  unit: 'OFF',  title: '20% off cakes & pastries',  venue: 'Crumb & Co. · Powai',                  ends: 'Ends Sunday',    code: 'CRUMB20' },
  { type: 'cafe',   tone: 'tg',  off: '₹99',  unit: 'DEAL', title: 'Any cold brew for ₹99',     venue: 'Monsoon Bean · Hauz Khas',             ends: 'Till 12 pm',     code: 'BEAN99' },
  { type: 'hotel',  tone: 'green', off: '25%',  unit: 'OFF',  title: '25% off weekend brunch',    venue: 'The Grand Palm Hotel · Juhu',          ends: 'Sat & Sun',      code: 'PALM25' },
];

const venues = [
  { id: 'brew', name: 'The Brew Room', kind: 'Café · Bandra West', min: 3, pct: 20, items: [
    { id: 'cap',  name: 'Cappuccino',       desc: 'Double shot, silky foam, a dusting of cocoa.', price: 180, dish: 'd-latte', veg: true },
    { id: 'cro',  name: 'Butter croissant', desc: 'Forty-eight layers, baked every morning.',      price: 160, dish: 'd-croissant', veg: true },
    { id: 'cb',   name: 'Cold brew',        desc: 'Steeped for 18 hours, served over ice.',        price: 210, dish: 'd-icedcoffee', veg: true },
    { id: 'club', name: 'Club sandwich',    desc: 'Grilled chicken, egg, lettuce and tomato.',     price: 290, dish: 'd-sandwich', veg: false },
    { id: 'tir',  name: 'Chocolate cake',   desc: 'Dark chocolate layers with a cherry on top.',   price: 240, dish: 'd-cake', veg: true },
  ]},
  { id: 'ember', name: 'Olive & Ember', kind: 'Resto-café · Koregaon Park', min: 3, pct: 15, items: [
    { id: 'pas',  name: 'Arrabbiata pasta', desc: 'Penne in a smoky tomato and chilli sauce.',     price: 380, dish: 'd-pasta', veg: true },
    { id: 'sal',  name: 'Garden salad',     desc: 'Greens, cherry tomatoes, corn and feta.',       price: 320, dish: 'd-salad', veg: true },
    { id: 'pan',  name: 'Pancake stack',    desc: 'Three pancakes, butter, berries and syrup.',    price: 340, dish: 'd-pancake', veg: true },
    { id: 'moj',  name: 'Berry cooler',     desc: 'Strawberry, lime and soda over crushed ice.',   price: 220, dish: 'd-mocktail', veg: true },
    { id: 'sw',   name: 'Chicken panini',   desc: 'Pesto chicken, mozzarella, toasted ciabatta.',  price: 360, dish: 'd-sandwich', veg: false },
  ]},
  { id: 'sapph', name: 'Hotel Sapphire', kind: 'Hotel lounge · Indiranagar', min: 4, pct: 25, items: [
    { id: 'tea',  name: 'High-tea latte',   desc: 'Vanilla latte served in the lounge.',            price: 260, dish: 'd-latte', veg: true },
    { id: 'scn',  name: 'Croissant basket', desc: 'Two croissants with butter and jam.',           price: 280, dish: 'd-croissant', veg: true },
    { id: 'fin',  name: 'Finger sandwiches', desc: 'Cucumber, egg and smoked chicken.',            price: 420, dish: 'd-sandwich', veg: false },
    { id: 'gat',  name: 'Opera cake',       desc: 'Coffee, almond sponge and ganache.',            price: 350, dish: 'd-cake', veg: true },
    { id: 'mck',  name: 'Sapphire spritz',  desc: 'Our signature berry and basil mocktail.',       price: 310, dish: 'd-mocktail', veg: true },
  ]},
];

const combos = [
  { tag: 'Café pick',   cat: 'Coffee',  rate: '4.7', votes: '1.2K', name: 'Morning Kick',  items: 'Cappuccino · butter croissant', price: 249, was: 340, venue: 'The Brew Room', kind: 'Café · Bandra West', av: '#B3123A', bg: 'radial-gradient(circle at 50% 60%, #7A3A1C, #2A120A)', dishes: [['d-latte', 12, 22, 130], ['d-croissant', 52, 10, 150]] },
  { tag: 'Signature',   cat: 'Lunch',   rate: '4.6', votes: '860',  name: 'Lunch for Two', items: '2 pastas · 2 iced teas · tiramisu', price: 899, was: 1260, venue: 'Olive & Ember', kind: 'Resto-café · Koregaon Park', av: '#1F8A4C', bg: 'radial-gradient(circle at 50% 60%, #4E5A22, #1E1A0A)', dishes: [['d-pasta', 4, 18, 150], ['d-salad', 58, 6, 120], ['d-mocktail', 60, 52, 90]] },
  { tag: 'Date night',  cat: 'Lounge',  rate: '4.8', votes: '640',  name: 'High Tea',      items: 'Tea · scones · finger sandwiches', price: 699, was: 1050, venue: 'Hotel Sapphire', kind: 'Hotel · Indiranagar', av: '#5E0A1E', bg: 'radial-gradient(circle at 50% 60%, #7A1E3A, #2A0610)', dishes: [['d-sandwich', 6, 14, 140], ['d-cake', 56, 30, 120], ['d-latte', 50, -6, 90]] },
  { tag: 'Group',       cat: 'Bakery',  rate: '4.7', votes: '1.5K', name: 'Sweet Box',     items: '4 pastries · 2 cold brews', price: 599, was: 820, venue: 'Crumb & Co.', kind: 'Bakery · Powai', av: '#F5A800', bg: 'radial-gradient(circle at 50% 60%, #8A5A1C, #2A1A0A)', dishes: [['d-cake', 8, 20, 130], ['d-croissant', 50, 4, 120], ['d-icedcoffee', 56, 52, 100]] },
];

const places = [
  { label: 'Cafés',         title: 'Cafés',         desc: 'Coffee, cold brew and fresh bakes, with morning combos and happy-hour coupons.', count: '86 deals · 24 combos', bg: 'linear-gradient(160deg,#7A3A1C,#2A120A)', dish: 'd-latte' },
  { label: 'Resto-cafés',   title: 'Resto-cafés',   desc: 'Pastas, salads and all-day breakfasts, with lunch-for-two combos.', count: '54 deals · 31 combos', bg: 'linear-gradient(160deg,#5A6A22,#1E1A0A)', dish: 'd-pasta' },
  { label: 'Hotels',        title: 'Hotels',        desc: 'Lounges, high tea and weekend brunch buffets at a better price.', count: '32 deals · 18 combos', bg: 'linear-gradient(160deg,#8E0E2E,#2A0610)', dish: 'd-pancake' },
  { label: 'Bakeries',      title: 'Bakeries',      desc: 'Cakes, croissants and pastry boxes, with mid-week discounts.', count: '41 deals · 12 combos', bg: 'linear-gradient(160deg,#B0702A,#3A1A0A)', dish: 'd-cake' },
  { label: 'Lounges',       title: 'Lounges',       desc: '1+1 mocktails and evening sharing plates.', count: '19 deals · 9 combos', bg: 'linear-gradient(160deg,#C2163F,#3A0614)', dish: 'd-mocktail' },
  { label: 'Brunch spots',  title: 'Brunch spots',  desc: 'Pancakes, eggs and juices, with weekend brunch coupons.', count: '27 deals · 14 combos', bg: 'linear-gradient(160deg,#D98A3A,#5A2A0A)', dish: 'd-croissant' },
  { label: 'Healthy bowls', title: 'Healthy bowls', desc: 'Salads, smoothie bowls and light lunches.', count: '22 deals · 8 combos', bg: 'linear-gradient(160deg,#2E7D32,#0E2A12)', dish: 'd-salad' },
  { label: 'Late night',    title: 'Late night',    desc: 'Cold brew, sandwiches and desserts after 10 pm.', count: '15 deals · 6 combos', bg: 'linear-gradient(160deg,#2A2A4A,#0A0A1A)', dish: 'd-icedcoffee' },
];

const promos = [
  { s1: 'Weekend', h1: 'Brunch', h2: 'Buffet', s2: 'Saturday & Sunday', st: ['Up to', 'Save 25%', 'Off'], dish: 'd-pancake', where: 'at The Grand Palm Hotel, Juhu', code: 'PALM25' },
  { s1: 'Every evening', h1: 'Happy', h2: 'Hours', s2: '5 pm to 8 pm', st: ['Buy one', '1+1', 'Free'], dish: 'd-mocktail', where: 'at Hotel Sapphire Lounge, Indiranagar', code: 'SAPPH11' },
  { s1: 'Fresh from the oven', h1: 'Cake', h2: 'Wednesdays', s2: 'Every Wednesday', st: ['Flat', '20%', 'Off'], dish: 'd-cake', where: 'at Crumb & Co., Powai', code: 'CRUMB20' },
];

const moods = [
  { tag: 'Morning', title: 'Morning brew', when: '7–11 am', best: 'Coffee & bakes', desc: 'Coffee and croissant combos from ₹199.', bg: 'linear-gradient(160deg,#F7B23B,#E2401F)', dishes: [['d-latte', 10, 20, 150], ['d-croissant', 56, 30, 130]], r: '-3deg' },
  { tag: 'Lunch', title: 'Lunch combos', when: '12–3 pm', best: 'Mains for two', desc: 'Two mains and two drinks, up to 30% off.', bg: 'linear-gradient(160deg,#7FB85A,#2E7D32)', dishes: [['d-pasta', 8, 24, 150], ['d-salad', 58, 30, 120]], r: '2deg' },
  { tag: 'Signature', title: 'Happy hour', when: '5–8 pm', best: '1+1 drinks', desc: 'Buy one mocktail, get one free at lounges.', bg: 'linear-gradient(160deg,#FF6B81,#B3123A)', dishes: [['d-mocktail', 10, 18, 150], ['d-mocktail', 60, 40, 110]], r: '0deg' },
  { tag: 'Weekends', title: 'Brunch', when: 'Sat & Sun', best: 'Buffets', desc: 'Hotel brunch buffets up to 25% off.', bg: 'linear-gradient(160deg,#FFD23F,#D98A3A)', dishes: [['d-pancake', 12, 22, 150], ['d-icedcoffee', 60, 36, 110]], r: '-2deg' },
  { tag: 'Late', title: 'Late night', when: 'After 10 pm', best: 'Desserts', desc: 'Cold brew and cake for ₹249.', bg: 'linear-gradient(160deg,#3A3A6A,#0E0E24)', dishes: [['d-cake', 10, 22, 140], ['d-icedcoffee', 58, 34, 120]], r: '3deg' },
];

const tickerItems = ['Flat 30% off hot coffees at The Brew Room', '1+1 mocktails 5–8 pm at Hotel Sapphire', 'Lunch for two ₹899 at Olive & Ember', 'Cake Wednesdays at Crumb & Co.', 'Weekend brunch 25% off at The Grand Palm', 'New: build your own combo'];

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const dish = (id, cls = '') => `<svg class="dish ${cls}" viewBox="0 0 100 100"><use href="#${id}"/></svg>`;
const rupee = n => '₹' + n.toLocaleString('en-IN');
const initials = s => s.replace(/&/g, '').split(/\s+/).filter(w => /^[A-Z]/.test(w)).slice(0, 2).map(w => w[0]).join('');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const toastEl = $('#toast');
let toastT;
const toast = msg => { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2600); };
const copy = async text => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

// ---------- hero: spin the table ----------
const table = $('#table');
const step = 360 / heroDeals.length;
table.insertAdjacentHTML('beforeend', heroDeals.map((d, i) =>
  `<div class="seat" data-i="${i}" style="--a:${180 + i * step}deg">${dish(d.dish)}</div>`).join(''));
$('#hDots').innerHTML = heroDeals.map((_, i) => `<button aria-label="Deal ${i + 1}"></button>`).join('');
$('#hTot').textContent = String(heroDeals.length).padStart(2, '0');
let cur = 0;
function showDeal(i) {
  cur = (i + heroDeals.length) % heroDeals.length;
  const d = heroDeals[cur];
  table.style.transform = `rotate(${-cur * step}deg)`;
  table.querySelectorAll('.seat').forEach((s, k) => s.classList.toggle('on', k === cur));
  document.querySelectorAll('#hDots button').forEach((b, k) => b.classList.toggle('on', k === cur));
  $('#hNum').textContent = String(cur + 1).padStart(2, '0');
  $('#hTitle').innerHTML = `${d.l1}<span class="l2">${d.l2}</span>`;
  $('#hDesc').textContent = d.desc;
  $('#hVenue').innerHTML = `<span class="av">${initials(d.venue)}</span>Offered by <em>${d.venue}</em> · ${d.kind} · ★ ${d.rate}`;
  $('#hPrice').innerHTML = `${d.price}${d.was ? `<s>${d.was}</s>` : ''}`;
}
let auto;
const startAuto = () => { if (!reduce) { clearInterval(auto); auto = setInterval(() => showDeal(cur + 1), 6000); } };
$('#hPrev').addEventListener('click', () => { showDeal(cur - 1); startAuto(); });
$('#hNext').addEventListener('click', () => { showDeal(cur + 1); startAuto(); });
$('#hDots').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { showDeal([...b.parentNode.children].indexOf(b)); startAuto(); } });
table.addEventListener('click', e => { const s = e.target.closest('.seat'); if (s) { showDeal(+s.dataset.i); startAuto(); } });
$('.hero').addEventListener('mouseenter', () => clearInterval(auto));
$('.hero').addEventListener('mouseleave', startAuto);
// drag the table sideways to spin it
let dragX = null;
table.parentElement.style.pointerEvents = 'auto';
table.addEventListener('pointerdown', e => { dragX = e.clientX; });
addEventListener('pointerup', e => { if (dragX === null) return; const dx = e.clientX - dragX; dragX = null; if (Math.abs(dx) > 40) { showDeal(cur + (dx < 0 ? 1 : -1)); startAuto(); } });
showDeal(0); startAuto();

// ---------- coupons ----------
$('#couponGrid').innerHTML = coupons.map(c => `
  <article class="ticket ${c.tone}" data-type="${c.type}">
    <div class="stub"><b>${c.off}</b><small>${c.unit}</small></div>
    <div class="body">
      <h3>${c.title}</h3>
      <span class="at">${c.venue}</span>
      <div class="meta"><span class="ok">✓ Verified</span><span>${c.ends}</span></div>
      <button class="code" data-code="${c.code}">Get code</button>
    </div>
  </article>`).join('');
$('#cTabs').addEventListener('click', e => {
  const t = e.target.closest('.tab'); if (!t) return;
  document.querySelectorAll('#cTabs .tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('#couponGrid .ticket').forEach(k => { k.hidden = t.dataset.f !== 'all' && k.dataset.type !== t.dataset.f; });
});
$('#couponGrid').addEventListener('click', async e => {
  const b = e.target.closest('.code'); if (!b) return;
  b.textContent = b.dataset.code; b.classList.add('shown');
  toast((await copy(b.dataset.code)) ? `Code ${b.dataset.code} copied. Show it at the counter.` : `Your code: ${b.dataset.code}. Show it at the counter.`);
});

// ---------- build your own combo ----------
const picks = {}; venues.forEach(v => picks[v.id] = {});
let vi = 0;
const slots = [[50, 23], [77, 40], [68, 74], [32, 74], [23, 40], [50, 52]];
$('#vTabs').innerHTML = venues.map((v, i) => `<button class="tab${i ? '' : ' on'}" data-i="${i}">${v.name}</button>`).join('');
$('#vTabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (!t) return; vi = +t.dataset.i; document.querySelectorAll('#vTabs .tab').forEach(x => x.classList.toggle('on', x === t)); renderBuilder(); });
$('#menuList').addEventListener('click', e => { const b = e.target.closest('.add'); if (!b) return; const p = picks[venues[vi].id]; p[b.dataset.id] = (p[b.dataset.id] || 0) + 1; renderBuilder(); });
$('#rLines').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const p = picks[venues[vi].id]; if (--p[b.dataset.id] <= 0) delete p[b.dataset.id]; renderBuilder(); });
$('#rClear').addEventListener('click', () => { picks[venues[vi].id] = {}; renderBuilder(); });
$('#rFoot').addEventListener('click', async e => {
  if (!e.target.closest('.claim')) return;
  const v = venues[vi];
  const code = `PC-${v.id.toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
  $('#rFoot').innerHTML = `<div class="claimed"><small>Show this at ${v.name}</small><b>${code}</b><small>Valid today · one use</small></div>`;
  toast((await copy(code)) ? `Combo code ${code} copied.` : `Your combo code: ${code}`);
});
function renderBuilder() {
  const v = venues[vi], p = picks[v.id];
  const chosen = v.items.filter(it => p[it.id]);
  const count = chosen.reduce((n, it) => n + p[it.id], 0);
  const sub = chosen.reduce((n, it) => n + p[it.id] * it.price, 0);
  const disc = count >= v.min ? Math.round(sub * v.pct / 100) : 0;
  $('#vRule').innerHTML = `Combo deal: any <b>${v.min}+</b> items · <b>${v.pct}% off</b>`;
  $('#menuList').innerHTML = v.items.map(it => `
    <div class="item">
      <div class="pic">${dish(it.dish)}${p[it.id] ? `<b>${p[it.id]}</b>` : ''}</div>
      <div><h4>${it.name}<i class="${it.veg ? '' : 'nv'}" title="${it.veg ? 'Veg' : 'Non-veg'}"></i></h4><p>${it.desc}</p></div>
      <span class="pr">${rupee(it.price)}</span>
      <button class="add" data-id="${it.id}" aria-label="Add ${it.name}">+</button>
    </div>`).join('');
  $('#roundTable').innerHTML = chosen.length
    ? chosen.slice(0, 6).map((it, k) => `<div class="slot" style="left:${slots[k][0]}%;top:${slots[k][1]}%">${dish(it.dish)}<span class="qty">× ${p[it.id]}</span></div>`).join('')
    : `<div class="empty">Tap + to put dishes on your table</div>`;
  $('#rCount').textContent = `${count} item${count === 1 ? '' : 's'}`;
  $('#rFrom').innerHTML = `From <b>${v.name}</b> · ${v.kind}`;
  $('#rLines').innerHTML = chosen.length
    ? chosen.map(it => `<div class="line"><span><small>${p[it.id]}×</small>${it.name}</span><span class="p">${rupee(p[it.id] * it.price)}</span><button data-id="${it.id}" aria-label="Remove one ${it.name}">−</button></div>`).join('')
    : `<p class="none">Nothing yet. Add dishes from the menu.</p>`;
  $('#rSums').innerHTML = `
    <div><span>Subtotal</span><span>${rupee(sub)}</span></div>
    ${disc ? `<div class="disc"><span>Combo discount (${v.pct}%)</span><span>−${rupee(disc)}</span></div>` : ''}
    <div class="total"><span>Total</span><b>${rupee(sub - disc)}</b></div>`;
  const need = v.min - count;
  $('#rFoot').innerHTML = `${need > 0 ? `<p class="nudge">Add ${need} more item${need === 1 ? '' : 's'} to unlock ${v.pct}% off.</p>` : `<p class="nudge">You save ${rupee(disc)} with this combo.</p>`}
    <button class="btn btn-gold claim" ${need > 0 ? 'disabled' : ''}>Claim this combo <span class="arr">→</span></button>`;
}
renderBuilder();

// ---------- combo cards ----------
$('#comboCards').innerHTML = combos.map(c => `
  <article class="combo">
    <div class="vis" style="background:${c.bg}">
      ${c.dishes.map(([id, x, y, s]) => `<svg class="dish d" viewBox="0 0 100 100" style="left:${x}%;top:${y}%;width:${s}px;height:${s}px"><use href="#${id}"/></svg>`).join('')}
      <span class="pill pill-gold t">${c.tag}</span>
      <span class="pill pill-dark c">${c.cat}</span>
      <span class="pill pill-white r">${c.rate} ★ <small>${c.votes}</small></span>
    </div>
    <div class="info">
      <h3>${c.name}</h3>
      <p class="items">${c.items}</p>
      <div class="row"><s>${rupee(c.was)}</s><b>${rupee(c.price)}</b><span class="save">Save ${rupee(c.was - c.price)}</span></div>
    </div>
    <div class="by"><span class="av" style="background:${c.av}">${initials(c.venue)}</span><span>Offered by <b>${c.venue}</b><small>${c.kind}</small></span></div>
  </article>`).join('');

// ---------- explore accordion ----------
$('#acc').innerHTML = places.map((p, i) => `
  <div class="panel${i ? '' : ' on'}" role="button" tabindex="0" aria-expanded="${!i}" style="background:${p.bg}">
    <div class="art">
      <svg class="dish" viewBox="0 0 100 100" style="width:520px;height:520px;right:-60px;top:-40px;opacity:.95"><use href="#${p.dish}"/></svg>
    </div>
    <span class="vlabel">${p.label}</span>
    <div class="content">
      <span class="eyebrow">PomCaff</span>
      <h3>${p.title}</h3>
      <p>${p.desc}</p>
      <span class="pill pill-gold">${p.count}</span>
    </div>
  </div>`).join('');
const openPanel = el => document.querySelectorAll('#acc .panel').forEach(p => { p.classList.toggle('on', p === el); p.setAttribute('aria-expanded', p === el); });
$('#acc').addEventListener('click', e => { const p = e.target.closest('.panel'); if (p) openPanel(p); });
$('#acc').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('panel')) { e.preventDefault(); openPanel(e.target); } });
if (matchMedia('(hover: hover) and (min-width: 961px)').matches) $('#acc').addEventListener('mouseover', e => { const p = e.target.closest('.panel'); if (p && !p.classList.contains('on')) openPanel(p); });

// ---------- promo carousel ----------
const promoBox = $('#promos');
promoBox.innerHTML = promos.map(p => `
  <div class="promo">
    <div class="mark">PomCaff<small>Deal of the week</small></div>
    <div>
      <span class="s1">${p.s1}</span>
      <div class="h1">${p.h1}</div>
      <div class="h2">${p.h2}</div>
      <span class="s2">${p.s2}</span><br>
      <button class="btn btn-gold" data-code="${p.code}">Get coupon <span class="arr">→</span></button>
      <p class="where">${p.where}</p>
    </div>
    <div class="plate">${dish(p.dish)}</div>
    <div class="stamp"><span>${p.st[0]}<b>${p.st[1]}</b>${p.st[2]}</span></div>
  </div>`).join('');
$('#pDots').innerHTML = promos.map((_, i) => `<button aria-label="Offer ${i + 1}"${i ? '' : ' class="on"'}></button>`).join('');
const goPromo = i => promoBox.scrollTo({ left: i * promoBox.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
const promoIdx = () => Math.round(promoBox.scrollLeft / promoBox.clientWidth);
$('#pPrev').addEventListener('click', () => goPromo(Math.max(0, promoIdx() - 1)));
$('#pNext').addEventListener('click', () => goPromo((promoIdx() + 1) % promos.length));
$('#pDots').addEventListener('click', e => { const b = e.target.closest('button'); if (b) goPromo([...b.parentNode.children].indexOf(b)); });
promoBox.addEventListener('scroll', () => { const i = promoIdx(); document.querySelectorAll('#pDots button').forEach((b, k) => b.classList.toggle('on', k === i)); }, { passive: true });
promoBox.addEventListener('click', async e => { const b = e.target.closest('[data-code]'); if (b) toast((await copy(b.dataset.code)) ? `Code ${b.dataset.code} copied.` : `Your code: ${b.dataset.code}`); });
promoBox.setAttribute('tabindex', '0');
promoBox.addEventListener('keydown', e => { if (e.key === 'ArrowRight') goPromo(Math.min(promos.length - 1, promoIdx() + 1)); if (e.key === 'ArrowLeft') goPromo(Math.max(0, promoIdx() - 1)); });

// ---------- mood cards ----------
$('#moodRow').innerHTML = moods.map(m => `
  <article class="mcard" style="--r:${m.r}">
    <div class="vis" style="background:${m.bg}">
      ${m.dishes.map(([id, x, y, s]) => `<svg class="dish d" viewBox="0 0 100 100" style="left:${x}%;top:${y}%;width:${s}px;height:${s}px"><use href="#${id}"/></svg>`).join('')}
      <span class="pill pill-gold">${m.tag}</span>
    </div>
    <div class="bottom"><h3>${m.title}</h3><a class="go" href="#coupons" aria-label="See ${m.title} deals">↗</a></div>
    <div class="when"><span>When · ${m.when}</span><b>${m.best}</b></div>
    <p>${m.desc}</p>
  </article>`).join('');

// ---------- ticker ----------
const tick = tickerItems.map(t => `<span>${t}</span>`).join('');
$('#ticker').innerHTML = tick + tick;

// ---------- nav: highlight the section in view ----------
const links = [...document.querySelectorAll('.nav-links a')];
const spy = new IntersectionObserver(entries => entries.forEach(en => {
  if (!en.isIntersecting) return;
  links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id));
}), { rootMargin: '-45% 0px -50% 0px' });
['top', 'coupons', 'build', 'combos', 'explore'].forEach(id => spy.observe(document.getElementById(id)));
}
