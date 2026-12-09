// Sample data — replace with your API later.
const coupons = [
  { type: 'cafe',   style: '',      off: '30%',  unit: 'OFF',   venue: 'The Brew Room',          title: '30% off all hot coffees',        area: 'Bandra West', ends: 'Ends in 2 days', code: 'BREW30' },
  { type: 'resto',  style: 'honey', off: '₹150', unit: 'OFF',   venue: 'Olive & Ember Resto-Café', title: '₹150 off on bills above ₹799',   area: 'Koregaon Park', ends: 'Weekdays only', code: 'EMBER150' },
  { type: 'hotel',  style: 'leaf',  off: '1+1',  unit: 'FREE',  venue: 'Hotel Sapphire Lounge',  title: 'Buy 1 mocktail, get 1 free',     area: 'Indiranagar', ends: '5–8 pm daily', code: 'SAPPH11' },
  { type: 'bakery', style: '',      off: '20%',  unit: 'OFF',   venue: 'Crumb & Co.',            title: '20% off cakes & pastries',       area: 'Powai', ends: 'Ends Sunday', code: 'CRUMB20' },
  { type: 'cafe',   style: 'honey', off: '₹99',  unit: 'DEAL',  venue: 'Monsoon Bean',           title: 'Any cold brew for ₹99',          area: 'Hauz Khas', ends: 'Till 12 pm', code: 'BEAN99' },
  { type: 'hotel',  style: 'leaf',  off: '25%',  unit: 'OFF',   venue: 'The Grand Palm Hotel',   title: '25% off weekend brunch buffet',  area: 'Juhu', ends: 'Sat & Sun', code: 'PALM25' },
];

const combos = [
  { name: 'Morning Kick',  items: ['Cappu-ccino', 'Butter Croissant'], desc: 'Cappuccino + butter croissant',             price: 249, was: 340, venue: 'The Brew Room',         kind: 'Café · Bandra West',         rating: '4.7', color: '#C42A1C', bg: 'linear-gradient(135deg,#FFC93C,#F7931E)' },
  { name: 'Lunch for Two', items: ['2 Pastas', '2 Iced Teas', 'Tira-misu'], desc: '2 pastas + 2 iced teas + tiramisu',  price: 899, was: 1260, venue: 'Olive & Ember',       kind: 'Resto-café · Koregaon Park', rating: '4.6', color: '#2F7A5A', bg: 'linear-gradient(135deg,#7FB89A,#2F7A5A)' },
  { name: 'High Tea',      items: ['Pot of Tea', 'Scones', 'Sand-wiches'], desc: 'Pot of tea + scones + finger sandwiches', price: 699, was: 1050, venue: 'Hotel Sapphire',      kind: 'Hotel lounge · Indiranagar', rating: '4.8', color: '#6B4A3A', bg: 'linear-gradient(135deg,#D9B99B,#6B4A3A)' },
];

const initials = s => s.split(/\s+/).filter(w => /^[A-Z]/.test(w)).slice(0, 2).map(w => w[0]).join('');

document.getElementById('coupon-grid').innerHTML = coupons.map(c => `
  <article class="ticket coupon ${c.style}" data-type="${c.type}">
    <div class="off"><b>${c.off}</b><small>${c.unit}</small></div>
    <div class="body">
      <h4>${c.title}</h4>
      <p>${c.venue} · ${c.area}</p>
      <div class="meta"><span class="tag">✓ Verified</span><span>${c.ends}</span></div>
      <button class="code-btn" data-code="${c.code}">GET CODE</button>
    </div>
  </article>`).join('');

document.getElementById('combo-grid').innerHTML = combos.map(c => `
  <article class="combo">
    <div class="visual" style="background:${c.bg}">
      <span class="badge">Save ₹${c.was - c.price}</span>
      ${c.items.map(i => `<div class="plate">${i}</div>`).join('<span class="plus">+</span>')}
    </div>
    <div class="info">
      <h3>${c.name}</h3>
      <p class="items">${c.desc}</p>
      <div class="price"><b>₹${c.price}</b><s>₹${c.was}</s></div>
    </div>
    <div class="provider">
      <div class="av" style="background:${c.color}">${initials(c.venue)}</div>
      <div class="who">Offered by <b>${c.venue}</b><small>${c.kind}</small></div>
      <span class="rate">★ ${c.rating}</span>
    </div>
  </article>`).join('');

// Category filter
document.getElementById('filters').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  document.querySelectorAll('#filters .chip').forEach(c => c.classList.toggle('active', c === chip));
  document.querySelectorAll('.coupon').forEach(card => {
    card.hidden = chip.dataset.f !== 'all' && card.dataset.type !== chip.dataset.f;
  });
});

// Reveal & copy coupon code
const toast = document.getElementById('toast');
document.getElementById('coupon-grid').addEventListener('click', async e => {
  const btn = e.target.closest('.code-btn');
  if (!btn) return;
  btn.textContent = btn.dataset.code;
  btn.classList.add('revealed');
  try { await navigator.clipboard.writeText(btn.dataset.code); } catch {}
  toast.textContent = `Code ${btn.dataset.code} copied — show it at the counter`;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
});
