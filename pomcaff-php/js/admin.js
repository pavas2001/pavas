'use strict';
(async () => {
  const { $, $$, esc, api, toast, safeImg, TYPE_NAME } = PC;
  const date = ms => ms ? new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
  const data = {};

  async function start() {
    const me = await api('/admin/me').catch(() => ({ admin: false, configured: false }));
    $('#login').hidden = me.admin; $('#app').hidden = !me.admin; $('#logout').hidden = !me.admin;
    if (!me.admin) {
      if (!me.configured) {
        $('#login-hint').innerHTML = '<b>Admin login is switched off.</b> Open <b>config.php</b> in Hostinger File Manager, set <b>admin_password</b> (10 or more characters) and save. Then come back here.';
      }
      $('#u').focus();
      return;
    }
    show('overview');
  }

  $('#login-form').onsubmit = async e => {
    e.preventDefault();
    const m = $('#login-msg'); m.hidden = true;
    try { await api('/admin/login', { body: { username: $('#u').value, password: $('#p').value } }); $('#p').value = ''; start(); }
    catch (err) { m.textContent = err.message; m.hidden = false; }
  };
  $('#logout').onclick = async () => { await api('/admin/logout', { body: {} }).catch(() => {}); location.reload(); };

  $$('[data-tab]').forEach(t => t.onclick = () => show(t.dataset.tab));
  async function show(tab) {
    $$('[data-tab]').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
    $$('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== tab);
    try { await loaders[tab](); } catch (err) { if (err.status === 401) location.reload(); else toast(err.message); }
  }

  const loaders = {
    async overview() {
      const s = await api('/admin/stats');
      const k = [['Diners', s.diners], ['New diners (7 days)', s.newDiners7d], ['Café owners', s.owners], ['Cafés', s.cafes], ['Live offers', s.liveOffers], ['All offers', s.offers], ['Coupons claimed', s.claims], ['Coupons used', s.redeemed]];
      $('#kpis').innerHTML = k.map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
      $('#status').innerHTML = [
        s.smsTestMode ? '<div class="msg test"><b style="font-size:14px;letter-spacing:0;display:inline">Login codes are in test mode.</b> Codes are shown on screen, so anyone can log in as any number. Add the WhatsApp settings in config.php before real launch.</div>' : '<div class="msg ok">Login codes are on (' + esc(s.otpChannel === 'whatsapp' ? 'WhatsApp' : 'SMS') + ').</div>',
        s.sampleCafes ? `<div class="msg test">${s.sampleCafes} sample cafés are showing. Remove them on the Cafés tab when real cafés have joined.</div>` : '',
      ].join('');
    },
    async offers() { data.offers = (await api('/admin/offers')).offers; drawOffers(); },
    async cafes() { data.cafes = (await api('/admin/cafes')).cafes; drawCafes(); },
    async users() { data.users = (await api('/admin/users')).users; drawUsers(); },
    async games() { data.games = await api('/admin/games'); drawGames(); },
    async claims() { data.claims = (await api('/admin/claims')).claims; drawClaims(); },
  };
  const match = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.toLowerCase());

  function drawOffers() {
    const q = $('#f-offers').value.trim();
    const rows = data.offers.filter(o => match(q, o.title, o.cafe.name, o.cafe.area, o.kind));
    $('#t-offers').innerHTML = `<tr><th></th><th>Offer</th><th>Café</th><th>Type</th><th>Claimed / used</th><th>Added</th><th></th></tr>` + (rows.map(o => `
      <tr class="${o.active ? '' : 'off'}"><td><img src="${safeImg(o.photo)}" alt=""></td>
      <td><b>${esc(o.title)}</b><br><small class="muted">${esc(o.badge)} ${esc(o.unit)}${o.sample ? ' · Sample' : ''}${o.active ? '' : ' · <b>Hidden</b>'}</small></td>
      <td>${esc(o.cafe.name)}<br><small class="muted">${esc(o.cafe.area || o.cafe.city)}</small></td><td>${o.kind === 'combo' ? 'Combo' : 'Coupon'}</td>
      <td>${o.claims} / ${o.redeemed}</td><td><small>${date(o.createdAt)}</small></td>
      <td><div class="acts"><a class="btn btn-ghost btn-sm" href="/cafe?id=${o.cafe.id}" target="_blank">View</a><button class="btn btn-ghost btn-sm" data-o-toggle="${o.id}">${o.active ? 'Hide' : 'Show'}</button><button class="btn btn-ghost btn-sm" data-o-del="${o.id}">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No offers.</td></tr>');
  }
  function drawCafes() {
    const q = $('#f-cafes').value.trim();
    const rows = data.cafes.filter(c => match(q, c.name, c.area, c.city, c.ownerName, c.ownerPhone));
    $('#t-cafes').innerHTML = `<tr><th></th><th>Café</th><th>Owner</th><th>Offers (live / all)</th><th>Joined</th><th></th></tr>` + (rows.map(c => `
      <tr><td><img src="${safeImg(c.photo)}" alt=""></td><td><b>${esc(c.name)}</b>${c.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}<br><small class="muted">${esc(TYPE_NAME[c.type])} · ${esc([c.area, c.city].filter(Boolean).join(', '))}</small></td>
      <td>${c.ownerName ? `${esc(c.ownerName)}<br><small class="mono">${esc(c.ownerPhone)}</small>` : '<small class="muted">–</small>'}</td>
      <td>${c.offers} / ${c.offersTotal}</td><td><small>${date(c.createdAt)}</small></td>
      <td><div class="acts"><a class="btn btn-ghost btn-sm" href="/cafe?id=${c.id}" target="_blank">View</a><button class="btn btn-ghost btn-sm" data-c-del="${c.id}">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No cafés.</td></tr>');
  }
  function drawUsers() {
    const q = $('#f-users').value.trim();
    const rows = data.users.filter(u => match(q, u.name, u.phone, u.cafe, u.role));
    $('#t-users').innerHTML = `<tr><th>Name</th><th>Mobile</th><th>Account</th><th>Café / coupons</th><th>Joined</th><th></th></tr>` + (rows.map(u => `
      <tr><td><b>${esc(u.name)}</b></td><td class="mono">${esc(u.phone)}</td><td>${u.role === 'owner' ? '<span class="pill pill-gold">Café owner</span>' : '<span class="pill pill-white">Diner</span>'}</td>
      <td>${u.role === 'owner' ? esc(u.cafe || '–') : `${u.claims} claimed`}</td><td><small>${date(u.createdAt)}</small></td>
      <td><div class="acts"><button class="btn btn-ghost btn-sm" data-u-del="${u.id}" data-role="${u.role}">Remove</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No users yet.</td></tr>');
  }
  function drawClaims() {
    const q = $('#f-claims').value.trim();
    const rows = data.claims.filter(c => match(q, c.code, c.diner, c.phone, c.cafe, c.offer));
    $('#t-claims').innerHTML = `<tr><th>Code</th><th>Diner</th><th>Offer</th><th>Café</th><th>Status</th><th>Claimed</th></tr>` + (rows.map(c => `
      <tr><td class="mono">${esc(c.code)}</td><td>${esc(c.diner)}<br><small class="mono">${esc(c.phone)}</small></td><td>${esc(c.offer)}</td><td>${esc(c.cafe)}</td>
      <td>${c.status === 'redeemed' ? `<span class="pill pill-white">Used</span><br><small>${date(c.redeemedAt)}</small>` : '<span class="pill pill-green">Ready</span>'}</td><td><small>${date(c.createdAt)}</small></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No claims yet.</td></tr>');
  }
  function drawGames() {
    const g = data.games;
    const total = g.prizes.filter(p => p.active).reduce((s, p) => s + p.weight, 0) || 1;
    $('#g-spins').textContent = `· ${g.spins} ${g.spins === 1 ? 'spin' : 'spins'} so far`;
    const opts = g.cafes.map(c => `<option value="${c.id}">${esc(c.name)}${c.sample ? ' (sample)' : ''}</option>`).join('');
    $('#np-cafe').innerHTML = opts; $('#nd-cafe').innerHTML = '<option value="">None</option>' + opts;
    $('#t-prizes').innerHTML = `<tr><th>Prize</th><th>Café</th><th>Rules</th><th>Chance</th><th>Won</th><th></th></tr>` + (g.prizes.map(p => `
      <tr class="${p.active ? '' : 'off'}"><td><b>${esc(p.label)}</b>${p.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}${p.active ? '' : ' · <b>Off</b>'}</td>
      <td>${esc(p.cafe || '–')}</td><td><small>${p.win ? `${p.minBill ? 'Min bill ₹' + p.minBill + ' · ' : ''}valid ${p.validDays} days` : 'No prize'}</small></td>
      <td>${p.weight} <small class="muted">(${p.active ? Math.round(p.weight * 100 / total) + '%' : 'off'})</small></td><td>${p.win ? p.wins : '–'}</td>
      <td><div class="acts"><button class="btn btn-ghost btn-sm" data-p-toggle="${p.id}">${p.active ? 'Turn off' : 'Turn on'}</button><button class="btn btn-ghost btn-sm" data-p-del="${p.id}">Delete</button></div></td></tr>`).join('')
      || '<tr><td colspan="6" class="empty">No prizes yet. The wheel shows on the site once it has at least one coupon prize.</td></tr>');
    const today = new Date().toISOString().slice(0, 10);
    $('#t-draws').innerHTML = `<tr><th>Draw</th><th>Draw date</th><th>Tickets</th><th>Winner</th><th></th></tr>` + (g.draws.map(d => `
      <tr><td><b>${esc(d.title)}</b>${d.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}<br><small class="muted">${esc(d.prize)}</small></td>
      <td><small>${esc(d.endsOn)}</small></td><td>${d.tickets}</td>
      <td>${d.status === 'drawn' ? (d.winnerFull ? `<b>${esc(d.winnerFull.name)}</b><br><small class="mono">${esc(d.winnerFull.phone)}</small>` : esc(d.winner)) : (d.endsOn < today ? '<small class="muted">Closed, pick a winner</small>' : '<small class="muted">Open</small>')}</td>
      <td><div class="acts">${d.status === 'open' ? `<button class="btn btn-gold btn-sm" data-d-pick="${d.id}">Pick winner</button>` : ''}<button class="btn btn-ghost btn-sm" data-d-del="${d.id}">Delete</button></div></td></tr>`).join('')
      || '<tr><td colspan="5" class="empty">No draws yet.</td></tr>');
  }
  const coupOnly = () => $$('#add-prize [data-coupon]').forEach(f => f.hidden = $('#np-kind').value !== 'coupon');
  $('#np-kind').onchange = coupOnly;
  const formMsg = (el, ok, text) => { el.className = 'msg ' + (ok ? 'ok' : 'err'); el.textContent = text; el.hidden = false; };
  $('#add-prize').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/admin/prizes', { body: { kind: $('#np-kind').value, cafeId: +$('#np-cafe').value, discountType: $('#np-type').value, discountValue: +$('#np-val').value,
        minBill: $('#np-min').value === '' ? null : +$('#np-min').value, validDays: +$('#np-days').value, weight: +$('#np-weight').value } });
      formMsg($('#np-msg'), true, 'Added to the wheel.'); $('#np-val').value = ''; $('#np-min').value = ''; loaders.games();
    } catch (err) { if (err.status === 401) return location.reload(); formMsg($('#np-msg'), false, err.message); }
  };
  $('#add-draw').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/admin/draws', { body: { title: $('#nd-title').value, prize: $('#nd-prize').value, endsOn: $('#nd-ends').value, cafeId: +$('#nd-cafe').value || null } });
      formMsg($('#nd-msg'), true, 'Draw started. It shows on the Spin & win page.'); e.target.reset(); loaders.games();
    } catch (err) { if (err.status === 401) return location.reload(); formMsg($('#nd-msg'), false, err.message); }
  };

  $('#add-cafe').onsubmit = async e => {
    e.preventDefault();
    const m = $('#nc-msg'); m.hidden = true;
    const v = id => $(id).value.trim();
    try {
      const out = await api('/admin/cafes', { body: { ownerName: v('#nc-owner'), phone: v('#nc-phone'), name: v('#nc-name'), type: $('#nc-type').value, area: v('#nc-area'), city: v('#nc-city') } });
      e.target.reset();
      m.className = 'msg ok'; m.innerHTML = `Café added. The owner can now log in at <b>/partner/login</b> with <b>${esc(out.phone)}</b>.`; m.hidden = false;
      loaders.cafes();
    } catch (err) { if (err.status === 401) return location.reload(); m.className = 'msg err'; m.textContent = err.message; m.hidden = false; }
  };
  $('#f-offers').oninput = drawOffers; $('#f-cafes').oninput = drawCafes; $('#f-users').oninput = drawUsers; $('#f-claims').oninput = drawClaims;

  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.oToggle) {
        const o = data.offers.find(x => x.id === +b.dataset.oToggle);
        await api('/admin/offers/' + o.id, { method: 'PATCH', body: { active: !o.active } }); toast(o.active ? 'Offer hidden from the site' : 'Offer showing again'); loaders.offers();
      } else if (b.dataset.oDel) {
        const o = data.offers.find(x => x.id === +b.dataset.oDel);
        if (confirm(`Delete the offer “${o.title}”? This cannot be undone.`)) { await api('/admin/offers/' + o.id, { method: 'DELETE' }); toast('Offer deleted'); loaders.offers(); }
      } else if (b.dataset.cDel) {
        const c = data.cafes.find(x => x.id === +b.dataset.cDel);
        if (confirm(`Delete the café “${c.name}” and all its offers? This cannot be undone.`)) { await api('/admin/cafes/' + c.id, { method: 'DELETE' }); toast('Café deleted'); loaders.cafes(); }
      } else if (b.dataset.uDel) {
        const u = data.users.find(x => x.id === +b.dataset.uDel);
        const extra = u.role === 'owner' ? ' Their café and all its offers will be deleted too.' : ' Their claimed coupons will be deleted too.';
        if (confirm(`Remove ${u.name} (${u.phone})?${extra} This cannot be undone.`)) { await api('/admin/users/' + u.id, { method: 'DELETE' }); toast('User removed'); loaders.users(); }
      } else if (b.dataset.pToggle) {
        const p = data.games.prizes.find(x => x.id === +b.dataset.pToggle);
        await api('/admin/prizes/' + p.id, { method: 'PATCH', body: { active: !p.active } }); loaders.games();
      } else if (b.dataset.pDel) {
        if (confirm('Delete this prize from the wheel? Coupons already won stay valid.')) { await api('/admin/prizes/' + b.dataset.pDel, { method: 'DELETE' }); toast('Prize deleted'); loaders.games(); }
      } else if (b.dataset.dPick) {
        const d = data.games.draws.find(x => x.id === +b.dataset.dPick);
        if (confirm(`Pick the winner of “${d.title}” now? ${d.tickets} tickets are in. This cannot be undone.`)) {
          const r = await api(`/admin/draws/${d.id}/pick`, { body: {} });
          alert(`The winner is ${r.winner.name} (${r.winner.phone}). Call them to give the prize. Their first name now shows on the site.`);
          loaders.games();
        }
      } else if (b.dataset.dDel) {
        if (confirm('Delete this draw and its tickets?')) { await api('/admin/draws/' + b.dataset.dDel, { method: 'DELETE' }); toast('Draw deleted'); loaders.games(); }
      } else if (b.id === 'rm-samples') {
        if (confirm('Remove all sample cafés and their offers from the site?')) { await api('/admin/samples', { method: 'DELETE' }); toast('Sample cafés removed'); loaders.cafes(); }
      } else if (b.id === 'add-samples') {
        await api('/admin/samples', { body: {} }); toast('Sample cafés are back'); loaders.cafes();
      }
    } catch (err) { if (err.status === 401) location.reload(); else toast(err.message); }
  });

  start();
})();
