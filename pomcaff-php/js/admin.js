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
      const k = [['Diners', s.diners], ['New diners (7 days)', s.newDiners7d], ['Café owners', s.owners], ['Cafés', s.cafes], ['Live offers', s.liveOffers], ['All offers', s.offers], ['Codes won', s.claims], ['Codes redeemed', s.redeemed]];
      $('#kpis').innerHTML = k.map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
      $('#status').innerHTML = [
        s.codeTestMode ? '<div class="msg test"><b style="font-size:14px;letter-spacing:0;display:inline">Login codes are in test mode.</b> Codes are shown on screen, so anyone can log in with any email. Add the Brevo settings (brevo_api_key, brevo_sender_email) in config.php before real launch.</div>' : '<div class="msg ok">Login codes are on: they are emailed through Brevo.</div>',
        s.sampleCafes ? `<div class="msg test">${s.sampleCafes} sample cafés are showing. Remove them on the Cafés tab when real cafés have joined.</div>` : '',
      ].join('');
    },
    async offers() { data.offers = (await api('/admin/offers')).offers; drawOffers(); },
    async cafes() { const r = await api('/admin/cafes'); data.cafes = r.cafes; data.cafeDomain = r.cafeDomain; $('#nc-dom').textContent = r.cafeDomain ? '.' + r.cafeDomain : '(page /c/…)'; drawCafes(); },
    async reports() {
      const r = await api('/admin/report?days=' + $('#rp-days').value), t = r.totals, rupee = n => '₹' + Number(n).toLocaleString('en-IN');
      $('#rp-kpis').innerHTML = [['Orders', t.orders], ['Sales', rupee(t.sales)], ['Average bill', rupee(t.avgBill)], ['Spin orders', t.bigOrders], ['Spins', t.spins], ['Codes won', t.wins],
        ['Redeemed', t.redeemed], ['Expired unused', t.expired], ['Discount given', rupee(t.discounts)], ['Cancelled', t.cancelled], ['Rating', t.rating ? t.rating + ' ★' : '–']]
        .map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join('');
      $('#rp-cafes').innerHTML = '<tr><th>Café</th><th>Orders</th><th>Sales</th><th>Spins</th><th>Won</th><th>Redeemed</th><th>Rating</th></tr>' + r.cafes.map(c =>
        `<tr><td><b>${esc(c.name)}</b>${c.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}</td><td>${c.orders}</td><td>${rupee(c.sales)}</td><td>${c.spins}</td><td>${c.wins}</td><td>${c.redeemed}</td><td>${c.rating ? c.rating + ' ★ (' + c.ratings + ')' : '–'}</td></tr>`).join('');
      $('#rp-coupons').innerHTML = '<tr><th>Coupon</th><th>Café</th><th>Won</th><th>Redeemed</th><th>Discount given</th></tr>' + (r.coupons.map(c =>
        `<tr><td>${esc(c.label)}</td><td>${esc(c.cafe)}</td><td>${c.won}</td><td>${c.used}</td><td>${rupee(c.given)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No codes won in this period.</td></tr>');
      $('#rp-daily').innerHTML = '<tr><th>Day</th><th>Orders</th><th>Sales</th><th>Spins</th><th>Won</th><th>Redeemed</th></tr>' + (r.daily.filter(d => d.orders || d.spins || d.redeemed).map(d =>
        `<tr><td>${esc(d.date)}</td><td>${d.orders}</td><td>${rupee(d.sales)}</td><td>${d.spins}</td><td>${d.wins}</td><td>${d.redeemed}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No orders in this period.</td></tr>');
    },
    async users() { data.users = (await api('/admin/users')).users; drawUsers(); },
    async games() { data.games = await api('/admin/games'); drawGames(); },
    async claims() { data.claims = (await api('/admin/claims')).claims; drawClaims(); },
  };
  const match = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.toLowerCase());

  function drawOffers() {
    const q = $('#f-offers').value.trim();
    const rows = data.offers.filter(o => match(q, o.title, o.cafe.name, o.cafe.area, o.kind));
    $('#t-offers').innerHTML = `<tr><th></th><th>Offer</th><th>Café</th><th>Type</th><th>Won / redeemed</th><th>Added</th><th></th></tr>` + (rows.map(o => `
      <tr class="${o.active ? '' : 'off'}"><td><img src="${safeImg(o.photo)}" alt=""></td>
      <td><b>${esc(o.title)}</b><br><small class="muted">${esc(o.badge)} ${esc(o.unit)}${o.sample ? ' · Sample' : ''}${o.active ? '' : ' · <b>Hidden</b>'}</small></td>
      <td>${esc(o.cafe.name)}<br><small class="muted">${esc(o.cafe.area || o.cafe.city)}</small></td><td>${o.kind === 'combo' ? 'Combo' : 'Coupon'}</td>
      <td>${o.claims} / ${o.redeemed}</td><td><small>${date(o.createdAt)}</small></td>
      <td><div class="acts"><a class="btn btn-ghost btn-sm" href="${PC.cafeUrl(o.cafe)}" target="_blank">View</a><button class="btn btn-ghost btn-sm" data-o-toggle="${o.id}">${o.active ? 'Hide' : 'Show'}</button><button class="btn btn-ghost btn-sm" data-o-del="${o.id}">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No offers.</td></tr>');
  }
  function drawCafes() {
    const q = $('#f-cafes').value.trim();
    const rows = data.cafes.filter(c => match(q, c.name, c.area, c.city, c.ownerName, c.ownerPhone));
    $('#t-cafes').innerHTML = `<tr><th></th><th>Café</th><th>Web address</th><th>Owner</th><th>Hours</th><th>Offers (live / all)</th><th>Rating</th><th></th></tr>` + (rows.map(c => `
      <tr><td><img src="${safeImg(c.photo)}" alt=""></td><td><b>${esc(c.name)}</b>${c.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}<br><small class="muted">${esc(TYPE_NAME[c.type])} · ${esc([c.area, c.city].filter(Boolean).join(', '))}</small></td>
      <td><a href="${esc(c.portal)}" target="_blank">${esc(c.portal)}</a>${c.web ? `<br><small><a href="${esc(c.web)}" target="_blank">${esc(c.web.replace(/^https?:\/\//, ''))}</a></small>` : ''}</td>
      <td>${c.ownerName ? `${esc(c.ownerName)}<br><small class="mono">${esc(c.ownerPhone)}</small>` : '<small class="muted">–</small>'}</td>
      <td><small>${esc(c.hoursText || 'Any time')}</small></td>
      <td>${c.offers} / ${c.offersTotal}</td><td>${c.rating ? Number(c.rating).toFixed(1) + ' ★' + (c.ratingCount ? ` (${c.ratingCount})` : '') : '–'}</td>
      <td><div class="acts"><button class="btn btn-ghost btn-sm" data-c-edit="${c.id}">Edit</button><button class="btn btn-ghost btn-sm" data-c-del="${c.id}">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="8" class="empty">No cafés.</td></tr>');
  }
  function drawUsers() {
    const q = $('#f-users').value.trim();
    const rows = data.users.filter(u => match(q, u.name, u.email, u.phone, u.cafe, u.role));
    $('#t-users').innerHTML = `<tr><th>Name</th><th>Email (login)</th><th>Account</th><th>Café / coupons</th><th>Joined</th><th></th></tr>` + (rows.map(u => `
      <tr><td><b>${esc(u.name)}</b></td><td class="mono">${u.email ? esc(u.email) : '<small class="muted">No email yet' + (u.phone ? ' · ' + esc(u.phone) : '') + '</small>'}</td><td>${u.role === 'owner' ? '<span class="pill pill-gold">Café owner</span>' : '<span class="pill pill-white">Diner</span>'}</td>
      <td>${u.role === 'owner' ? esc(u.cafe || '–') : `${u.claims} won`}</td><td><small>${date(u.createdAt)}</small></td>
      <td><div class="acts"><button class="btn btn-ghost btn-sm" data-u-del="${u.id}" data-role="${u.role}">Remove</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No users yet.</td></tr>');
  }
  function drawClaims() {
    const q = $('#f-claims').value.trim();
    const rows = data.claims.filter(c => match(q, c.code, c.diner, c.email, c.cafe, c.offer));
    $('#t-claims').innerHTML = `<tr><th>Code</th><th>Diner</th><th>Coupon</th><th>Café</th><th>Status</th><th>Won</th><th>Ends</th></tr>` + (rows.map(c => `
      <tr><td class="mono">${esc(c.code)}</td><td>${esc(c.diner)}<br><small class="mono">${esc(c.email || '')}</small></td><td>${esc(c.offer)}</td><td>${esc(c.cafe)}</td>
      <td>${c.status === 'redeemed' ? `<span class="pill pill-white">Redeemed</span><br><small>${date(c.redeemedAt)}</small>` : c.status === 'expired' ? '<span class="pill pill-closed">Expired</span>' : '<span class="pill pill-green">Active</span>'}</td>
      <td><small>${date(c.createdAt)}</small></td><td><small>${esc(c.expiresOn || '–')}</small></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No codes won yet.</td></tr>');
  }
  const SET_LABEL = { spin_min_order: 'Minimum order for a spin ₹', spin_win_rate: 'Win rate %', spins_per_day: 'Spins per diner per day', spin_window_hours: 'Hours to use a spin', code_valid_days: 'Won code lasts (days, if the coupon does not say)' };
  function drawGames() {
    const g = data.games;
    $('#g-spins').textContent = `· ${g.spins} ${g.spins === 1 ? 'spin' : 'spins'} so far, ${g.wins} won a coupon`;
    $('#set-fields').innerHTML = Object.entries(g.settings).map(([k, v]) => `<label class="field"><span>${SET_LABEL[k]}</span>
      <input type="number" data-set="${k}" min="${v.min}" max="${v.max}" value="${v.value}" placeholder="${v.default}"><small class="muted">Default ${v.default}</small></label>`).join('');
    const opts = g.cafes.map(c => `<option value="${c.id}">${esc(c.name)}${c.sample ? ' (sample)' : ''}</option>`).join('');
    $('#nd-cafe').innerHTML = '<option value="">None</option>' + opts;
    const rate = g.settings.spin_win_rate.value;
    $('#t-spincafes').innerHTML = `<tr><th>Café</th><th>Coupons on wheel</th><th>Win rate %</th><th>Daily cap</th><th>Spins</th><th>Won (today)</th><th></th></tr>` + g.cafes.map(c => `
      <tr><td><b>${esc(c.name)}</b>${c.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}</td><td>${c.coupons || '<small class="muted">none, no spins</small>'}</td>
      <td><input class="mini" type="number" min="0" max="100" id="wr-${c.id}" value="${c.winRate ?? ''}" placeholder="${rate}"></td>
      <td><input class="mini" type="number" min="0" id="cap-${c.id}" value="${c.dailyWinCap ?? ''}" placeholder="none"></td>
      <td>${c.spins}</td><td>${c.wins} (${c.winsToday})</td><td><div class="acts"><button class="btn btn-ghost btn-sm" data-sc-save="${c.id}">Save</button></div></td></tr>`).join('');
    const byCafe = {};
    g.coupons.forEach(c => { if (c.active && c.weight > 0) byCafe[c.cafeId] = (byCafe[c.cafeId] || 0) + c.weight; });
    $('#t-coupons').innerHTML = `<tr><th>Coupon</th><th>Café</th><th>Rules</th><th>Chance</th><th>Won / redeemed</th><th></th></tr>` + (g.coupons.map(c => `
      <tr class="${c.active ? '' : 'off'}"><td><b>${esc(c.label)}</b>${c.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}${c.active ? '' : ' · <b>Off / ended</b>'}</td><td>${esc(c.cafe)}</td>
      <td><small>${c.minBill ? 'Min bill ₹' + c.minBill + ' · ' : ''}code lasts ${c.validDays}d · win till ${esc(c.validUntil || '–')}${c.stock !== null ? ` · ${Math.max(0, c.stock - c.won)} of ${c.stock} left` : ''}</small></td>
      <td><input class="mini" type="number" min="0" max="1000" id="wt-${c.id}" value="${c.weight}"> <small class="muted">${c.active && c.weight && byCafe[c.cafeId] ? Math.round(c.weight * 100 / byCafe[c.cafeId]) + '% of wins' : ''}</small></td>
      <td>${c.won} / ${c.used}</td><td><div class="acts"><button class="btn btn-ghost btn-sm" data-cp-save="${c.id}">Save</button></div></td></tr>`).join('')
      || '<tr><td colspan="6" class="empty">No coupons yet. Cafés add coupons in their dashboard; each café\'s coupons make its wheel.</td></tr>');
    const today = new Date().toISOString().slice(0, 10);
    $('#t-draws').innerHTML = `<tr><th>Draw</th><th>Draw date</th><th>Tickets</th><th>Winner</th><th></th></tr>` + (g.draws.map(d => `
      <tr><td><b>${esc(d.title)}</b>${d.sample ? ' <span class="pill pill-sample">Sample</span>' : ''}<br><small class="muted">${esc(d.prize)}</small></td>
      <td><small>${esc(d.endsOn)}</small></td><td>${d.tickets}</td>
      <td>${d.status === 'drawn' ? (d.winnerFull ? `<b>${esc(d.winnerFull.name)}</b><br><small class="mono">${esc(d.winnerFull.email || d.winnerFull.phone)}</small>` : esc(d.winner)) : (d.endsOn < today ? '<small class="muted">Closed, pick a winner</small>' : '<small class="muted">Open</small>')}</td>
      <td><div class="acts">${d.status === 'open' ? `<button class="btn btn-gold btn-sm" data-d-pick="${d.id}">Pick winner</button>` : ''}<button class="btn btn-ghost btn-sm" data-d-del="${d.id}">Delete</button></div></td></tr>`).join('')
      || '<tr><td colspan="5" class="empty">No draws yet.</td></tr>');
  }
  const formMsg = (el, ok, text) => { el.className = 'msg ' + (ok ? 'ok' : 'err'); el.textContent = text; el.hidden = false; };
  $('#spin-settings').onsubmit = async e => {
    e.preventDefault();
    const body = {};
    $$('[data-set]').forEach(i => body[i.dataset.set] = i.value.trim());
    try { await api('/admin/settings', { method: 'PUT', body }); formMsg($('#set-msg'), true, 'Saved. New spins use these rules.'); loaders.games(); }
    catch (err) { if (err.status === 401) return location.reload(); formMsg($('#set-msg'), false, err.message); }
  };
  $('#rp-days').onchange = () => loaders.reports().catch(err => toast(err.message));
  $('#add-draw').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/admin/draws', { body: { title: $('#nd-title').value, prize: $('#nd-prize').value, endsOn: $('#nd-ends').value, cafeId: +$('#nd-cafe').value || null } });
      formMsg($('#nd-msg'), true, 'Draw started. It shows on the Spin & win page.'); e.target.reset(); loaders.games();
    } catch (err) { if (err.status === 401) return location.reload(); formMsg($('#nd-msg'), false, err.message); }
  };

  // ----- List / edit a café -----
  $('#nc-days').innerHTML = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<label><input type="checkbox" value="${i}" checked> ${d}</label>`).join('');
  let editCafe = null, ncPhoto = '';
  $('#nc-name').oninput = () => { if (!editCafe && !$('#nc-slug').dataset.touched) $('#nc-slug').value = $('#nc-name').value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30); };
  $('#nc-slug').oninput = () => { $('#nc-slug').dataset.touched = '1'; };
  $('#nc-photo').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { toast('Uploading photo…'); ncPhoto = (await api('/admin/upload', { body: { dataUrl: await PC.shrinkImage(f) } })).url; toast('Photo ready'); }
    catch (err) { toast(err.message); e.target.value = ''; }
  };
  function resetCafeForm() {
    editCafe = null; ncPhoto = ''; $('#add-cafe').reset(); delete $('#nc-slug').dataset.touched;
    $$('#nc-days input').forEach(i => i.checked = true);
    $('#nc-title').textContent = 'List a café'; $('#nc-save').innerHTML = 'Add café <span class="arr">→</span>'; $('#nc-cancel').hidden = true;
  }
  $('#nc-cancel').onclick = () => { resetCafeForm(); $('#nc-msg').hidden = true; };
  function startCafeEdit(c) {
    resetCafeForm(); editCafe = c;
    const set = (id, v) => { $(id).value = v || ''; };
    set('#nc-name', c.name); set('#nc-type', c.type); set('#nc-slug', c.slug); set('#nc-owner', c.ownerName); set('#nc-email', c.ownerEmail); set('#nc-phone', (c.ownerPhone || '').replace(/^\+91/, ''));
    set('#nc-cphone', (c.phone || '').replace(/^\+91/, '')); set('#nc-address', c.address); set('#nc-area', c.area); set('#nc-city', c.city); set('#nc-about', c.about);
    set('#nc-open', c.hours?.open); set('#nc-close', c.hours?.close);
    $$('#nc-days input').forEach(i => i.checked = !(c.hours?.closed || []).includes(+i.value));
    $('#nc-title').textContent = 'Edit ' + c.name; $('#nc-save').textContent = 'Save café'; $('#nc-cancel').hidden = false; $('#nc-msg').hidden = true;
    $('#add-cafe').scrollIntoView({ behavior: 'smooth' });
  }
  $('#add-cafe').onsubmit = async e => {
    e.preventDefault();
    const m = $('#nc-msg'); m.hidden = true;
    const v = id => $(id).value.trim();
    const body = { ownerName: v('#nc-owner'), email: v('#nc-email'), phone: v('#nc-phone'), name: v('#nc-name'), type: $('#nc-type').value, slug: v('#nc-slug').toLowerCase(), cafePhone: v('#nc-cphone'),
      address: v('#nc-address'), area: v('#nc-area'), city: v('#nc-city'), about: v('#nc-about'), photo: ncPhoto || editCafe?.photo || '',
      hours: { open: $('#nc-open').value, close: $('#nc-close').value, closed: $$('#nc-days input').filter(i => !i.checked).map(i => +i.value) } };
    try {
      const out = editCafe ? await api('/admin/cafes/' + editCafe.id, { method: 'PATCH', body }) : await api('/admin/cafes', { body });
      const where = `<a href="${esc(out.portal)}" target="_blank">${esc(location.host + out.portal)}</a>${out.web ? ` and <a href="${esc(out.web)}" target="_blank">${esc(out.web.replace(/^https?:\/\//, ''))}</a>` : ''}`;
      m.className = 'msg ok';
      m.innerHTML = editCafe ? `Saved. Café page: ${where}.` : `Café added. Its page: ${where}. The owner can now log in at <b>/partner/login</b> with <b>${esc(out.email)}</b> (a code is emailed to them).`;
      m.hidden = false; resetCafeForm(); loaders.cafes();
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
        if (confirm(`Delete the offer “${o.title}”? This cannot be undone.${o.claims ? ' It has won codes, so it will be turned off instead.' : ''}`)) { const r = await api('/admin/offers/' + o.id, { method: 'DELETE' }); toast(r.archived ? 'Turned off (it has won codes)' : 'Offer deleted'); loaders.offers(); }
      } else if (b.dataset.cDel) {
        const c = data.cafes.find(x => x.id === +b.dataset.cDel);
        if (confirm(`Delete the café “${c.name}” and all its offers? This cannot be undone.`)) { await api('/admin/cafes/' + c.id, { method: 'DELETE' }); toast('Café deleted'); loaders.cafes(); }
      } else if (b.dataset.uDel) {
        const u = data.users.find(x => x.id === +b.dataset.uDel);
        const extra = u.role === 'owner' ? ' Their café and all its offers will be deleted too.' : ' Their won codes will be deleted too.';
        if (confirm(`Remove ${u.name} (${u.email || u.phone})?${extra} This cannot be undone.`)) { await api('/admin/users/' + u.id, { method: 'DELETE' }); toast('User removed'); loaders.users(); }
      } else if (b.dataset.cEdit) {
        startCafeEdit(data.cafes.find(x => x.id === +b.dataset.cEdit));
      } else if (b.dataset.scSave) {
        const id = b.dataset.scSave;
        await api('/admin/spin-cafes/' + id, { method: 'PATCH', body: { winRate: $('#wr-' + id).value.trim(), dailyWinCap: $('#cap-' + id).value.trim() } }); toast('Saved'); loaders.games();
      } else if (b.dataset.cpSave) {
        const id = b.dataset.cpSave;
        await api('/admin/coupons/' + id, { method: 'PATCH', body: { weight: $('#wt-' + id).value.trim() } }); toast('Chance saved'); loaders.games();
      } else if (b.dataset.dPick) {
        const d = data.games.draws.find(x => x.id === +b.dataset.dPick);
        if (confirm(`Pick the winner of “${d.title}” now? ${d.tickets} tickets are in. This cannot be undone.`)) {
          const r = await api(`/admin/draws/${d.id}/pick`, { body: {} });
          alert(`The winner is ${r.winner.name} (${[r.winner.email, r.winner.phone].filter(Boolean).join(', ')}). Contact them to give the prize. Their first name now shows on the site.`);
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
