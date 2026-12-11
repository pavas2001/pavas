'use strict';
// Spin & win page. /spin?o=<order token> spins that order on its café's wheel; plain /spin finds
// an unspun order this phone placed (tokens kept by the QR menu) or explains how to earn a spin.
(async () => {
  const { $, esc, api, me, header, footer, modal } = PC;
  header('win');
  footer();
  const params = new URLSearchParams(location.search);
  const { user } = await me();
  const diner = user && user.role === 'customer' ? user : null;
  const box = $('#spin-state');
  const date = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  // ---------- which order? ----------
  let games = await api('/games').catch(() => ({ draws: [], winners: [], mySpins: [], minOrder: 1000, windowHours: 48 }));
  $('#spin-lead').textContent = `Every QR order of ₹${games.minOrder} or more earns one spin once the café accepts it. The wheel has that café's own coupons, so you can win a discount for your next visit, or get better luck next time. Every spin is also a lucky-draw ticket.`;
  $('#how-1').textContent = `Scan the QR code on your café table and order ₹${games.minOrder} or more.`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem('pc_orders') || '[]'); } catch { return []; } })();
  let token = /^[0-9a-f]{24}$/.test(params.get('o') || '') ? params.get('o') : null;
  let info = null;
  if (token) info = await api('/spin/' + token).catch(e => ({ state: 'missing', error: e.message, wheel: [] }));
  else for (const t of saved) {
    const r = await api('/spin/' + t).catch(() => null);
    if (r && (r.state === 'ready' || r.state === 'waiting')) { token = t; info = r; break; }
  }

  // ---------- wheel: the order's café coupons + "Better luck next time" ----------
  const wheel = info?.wheel || [];
  const prizes = [];
  if (wheel.length) while (prizes.length < 8 || prizes.length % wheel.length) { prizes.push(...wheel); if (prizes.length >= 12) break; }
  const COLORS = ['#8A1734', '#1F1814', '#B5294C', '#2A201A'];
  const seg = prizes.length ? 360 / prizes.length : 0;
  let turned = 0;
  const cafeName = info?.cafe?.name || '';

  function drawWheel() {
    const svg = $('#wheel');
    const pt = (a, r) => [Math.sin(a * Math.PI / 180) * r, -Math.cos(a * Math.PI / 180) * r];
    svg.innerHTML = prizes.map((p, i) => {
      const a0 = i * seg, a1 = a0 + seg, [x0, y0] = pt(a0, 100), [x1, y1] = pt(a1, 100);
      const fill = p.win ? COLORS[i % 2 ? 2 : 0] : COLORS[i % 4 === 1 ? 3 : 1];
      const mid = a0 + seg / 2;
      const big = esc(p.win ? p.label.toUpperCase() : 'TRY AGAIN');
      const small = esc(p.win ? cafeName : 'Next time');
      return `<path d="M0 0 L${x0.toFixed(2)} ${y0.toFixed(2)} A100 100 0 ${seg > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z" fill="${fill}" stroke="rgba(217,182,114,.55)" stroke-width=".8"/>
        <g transform="rotate(${(mid - 90).toFixed(2)})"><text class="w-big" x="93" y="-1.5" text-anchor="end">${big}</text><text class="w-small" x="93" y="7.5" text-anchor="end">${small.length > 15 ? small.slice(0, 14) + '…' : small}</text></g>`;
    }).join('') + '<circle r="100" fill="none" stroke="#D9B672" stroke-width="2.5"/>' +
      prizes.map((_, i) => { const [x, y] = pt(i * seg, 104); return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="2.4" fill="#F0D9A4"/>`; }).join('');
  }
  function spinTo(prizeId) {
    const spots = prizes.map((p, i) => p.id === prizeId ? i : -1).filter(i => i >= 0);
    const idx = spots.length ? spots[Math.floor(Math.random() * spots.length)] : 0;
    const jitter = (Math.random() - .5) * seg * .6;
    const target = 360 - (idx + .5) * seg + jitter;
    turned += 360 * 6 + ((target - turned % 360) + 360) % 360;
    const svg = $('#wheel');
    svg.style.transform = `rotate(${turned}deg)`;
    return new Promise(r => setTimeout(r, 5600));
  }
  if (prizes.length) { $('#wheel-box').hidden = false; drawWheel(); $('#wheel-cafe').textContent = cafeName + "'s wheel"; }
  else $('#wheel-off').hidden = false;

  const btn = $('#spin-btn');
  let poll;
  function render() {
    btn.disabled = true;
    if (!token || !info) {
      box.innerHTML = `<div class="msg">No spin waiting for you yet. Order ₹${games.minOrder} or more from a café's table QR on PomCaff to earn one.</div>`;
      return;
    }
    if (info.state === 'missing') { box.innerHTML = `<div class="msg err">${esc(info.error || 'Order not found.')}</div>`; return; }
    const where = `order #${info.order.number} at <b>${esc(info.cafe.name)}</b>`;
    const Where = where.charAt(0).toUpperCase() + where.slice(1);
    if (info.state === 'small') { box.innerHTML = `<div class="msg">${Where} was ₹${info.order.total}. Spins are for orders of ₹${info.minOrder} or more.</div>`; return; }
    if (info.state === 'nowheel') { box.innerHTML = `<div class="msg">${esc(info.cafe.name)} has no coupons to win right now, so ${where} has no spin.</div>`; return; }
    if (info.state === 'other') { box.innerHTML = `<div class="msg err">${Where} was placed from another PomCaff account. Log in with that number to spin.</div>`; return; }
    if (info.state === 'waiting') {
      box.innerHTML = `<div class="msg">Your spin for ${where} unlocks when the café accepts your order. This page will update by itself.</div>`;
      clearInterval(poll);
      poll = setInterval(async () => { const r = await api('/spin/' + token).catch(() => null); if (r && r.state !== 'waiting') { clearInterval(poll); info = r; render(); } }, 8000);
      return;
    }
    if (info.state === 'cancelled') { box.innerHTML = `<div class="msg err">The café cancelled ${where}, so it has no spin.</div>`; return; }
    if (info.state === 'expired') { box.innerHTML = `<div class="msg err">The spin for ${where} has expired. Spins must be used within ${info.windowHours} hours.</div>`; return; }
    if (info.state === 'spun') {
      const r = info.result;
      box.innerHTML = r.mine ? `<div class="msg ok">You already spun ${where}: <b>${esc(r.code ? r.label + ' at ' + r.cafe : r.label)}</b>.${r.code ? ` Your code <b class="mono">${esc(r.code)}</b> is in <a href="/wallet">My account</a>.` : ''}</div>`
        : `<div class="msg">${Where} has already been spun.</div>`;
      return;
    }
    // ready
    if (!diner) {
      box.innerHTML = `<div class="msg ok">You have a spin for ${where}! Log in with your mobile number to spin, so we can save your prize.</div>
        <a class="btn btn-gold" href="/login?next=${encodeURIComponent('/spin?o=' + token)}">Log in to spin <span class="arr">→</span></a>`;
      return;
    }
    box.innerHTML = `<div class="msg ok">You have a spin for ${where}! Tap <b>Spin</b> in the middle of the wheel.</div>`;
    btn.disabled = false;
  }
  render();

  btn.onclick = async () => {
    btn.disabled = true; btn.classList.add('going');
    let res;
    try { res = await api('/spin/' + token, { body: {} }); }
    catch (e) { box.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; btn.classList.remove('going'); return; }
    await spinTo(res.prizeId);
    btn.classList.remove('going');
    const tickets = res.tickets.length ? `<p class="muted" style="margin-top:6px">You also got a ticket in the lucky draw: ${res.tickets.map(esc).join(', ')}.</p>` : '';
    modal(res.win
      ? `<div class="win-card"><span class="script" style="color:var(--gold);font-size:26px">You won!</span>
          <h2>${esc(res.label)} <em>at ${esc(res.cafe)}</em></h2>
          <div class="code">${esc(res.code)}</div>
          <p class="muted">Use it once on your next QR order at ${esc(res.cafe)}${res.minBill ? ` (minimum bill ₹${res.minBill})` : ''}: scan the table QR and type the code when you confirm. Valid until ${date(res.validUntil)}. Saved in My account.</p>${tickets}
          <div class="win-acts"><a class="btn btn-gold" href="/wallet">My account <span class="arr">→</span></a><button class="btn btn-line" data-close>OK</button></div></div>`
      : `<div class="win-card"><span class="script" style="color:var(--gold);font-size:26px">So close!</span><h2>Better luck <em>next time</em></h2>
          <p class="muted">Every QR order of ₹${games.minOrder} or more gives you another spin.</p>${tickets}<div class="win-acts"><button class="btn btn-gold" data-close>OK</button></div></div>`);
    info = { ...info, state: 'spun', result: { mine: true, label: res.label, code: res.code, cafe: res.cafe } };
    render();
    games = await api('/games').catch(() => games);
    drawDraws(); drawMine();
  };

  // ---------- lucky draws ----------
  function drawDraws() {
    const { draws, winners } = games;
    $('#draws-sec').hidden = !draws.length && !winners.length;
    $('#draws').innerHTML = draws.length ? draws.map(d => `<article class="draw">
      <img src="${PC.safeImg(d.photo)}" alt="" loading="lazy">
      <div class="draw-body">${d.sample ? '<span class="pill pill-sample">Sample</span>' : ''}
        <span class="eyebrow" style="color:var(--gold)">Draw on ${esc(date(d.endsOn))}</span>
        <h3>${esc(d.title)}</h3><p>${esc(d.prize)}</p>
        <div class="draw-meta"><span><b>${d.tickets}</b> ${d.tickets === 1 ? 'ticket' : 'tickets'} in</span>${diner ? `<span>Yours: <b>${d.myTickets}</b></span>` : ''}</div>
      </div></article>`).join('') : '<p class="empty">No lucky draw is open right now.</p>';
    $('#winners-box').hidden = !winners.length;
    $('#winners').innerHTML = winners.map(w => `<div class="winner ${w.iWon ? 'me' : ''}"><b>${esc(w.winner)}</b><span>won ${esc(w.prize)}</span><small>${esc(w.title)} · ${esc(date(new Date(w.drawnAt).toISOString().slice(0, 10)))}</small>${w.iWon ? '<em>That\'s you! We will call you.</em>' : ''}</div>`).join('');
  }
  function drawMine() {
    const s = games.mySpins || [];
    $('#my-sec').hidden = !s.length;
    $('#my-spins').innerHTML = s.map(x => `<div class="my-spin ${x.code ? 'won' : ''}"><b>${esc(x.code ? x.label + ' at ' + x.cafe : x.label)}</b>
      <small>${new Date(x.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${x.code ? ` · <span class="mono">${esc(x.code)}</span> · ${x.status === 'redeemed' ? 'Already redeemed' : x.status === 'expired' ? 'Expired ' + esc(date(x.validUntil)) : 'Valid until ' + esc(date(x.validUntil))}` : ''}</small></div>`).join('');
  }
  drawDraws(); drawMine();
})();
