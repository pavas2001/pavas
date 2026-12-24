(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, 3500); };
  const rs = n => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  const PHONE = '+91 92076 08672';
  let ME = null, tab = 'cafes', filter = 'all', q = '', DATA = null, REQS = [];
  async function api(a, body) {
    const o = { credentials: 'same-origin', headers: {} };
    if (body) { o.method = 'POST'; o.headers['Content-Type'] = 'application/json'; o.headers['X-CSRF'] = ME?.csrf || ''; o.body = JSON.stringify(body); }
    let r; try { r = await fetch('api.php?a=' + a, o); } catch { throw new Error("Can't reach the portal. Check the internet."); }
    const d = await r.json().catch(() => ({ error: 'Unexpected reply from the portal.' }));
    if (r.status === 401 && a !== 'login' && a !== 'me') { showLogin(); throw new Error('Please sign in again.'); }
    if (!r.ok) throw new Error(d.error || 'Request failed');
    return d;
  }
  const guard = fn => async (...x) => { try { await fn(...x); } catch (e) { toast(e.message); } };
  const copy = async t => { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { prompt('Copy this:', t); } };
  const wa = (phone, text) => `https://wa.me/91${String(phone || '').replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(text)}`;
  const own = () => ME?.user.role === 'owner';
  const ago = s => s == null ? 'never' : s < 3600 ? 'just now' : s < 86400 ? 'today' : `${Math.round(s / 86400)} days ago`;
  function modal(html) { const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="card">${html}</div>`; document.body.append(m);
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); }); return m; }

  // ---------- sign in ----------
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#lu').focus(); }
  $('#lf').onsubmit = async e => { e.preventDefault(); $('#le').textContent = '';
    try { await api('login', { username: $('#lu').value, password: $('#lp').value }); $('#lp').value = ''; boot(); } catch (err) { $('#le').textContent = err.message; } };
  $('#out').onclick = async () => { await api('logout', {}).catch(() => {}); location.reload(); };
  async function boot() {
    try { ME = await api('me'); } catch { return showLogin(); }
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = `${ME.user.name} · ${own() ? 'Pixberry' : 'Reseller' + (ME.user.area ? ' · ' + ME.user.area : '')}`;
    load();
  }
  async function load() { [DATA, REQS] = await Promise.all([api('cafes'), api('requests')]).catch(e => { toast(e.message); return [DATA, REQS]; }); draw(); }
  function drawTabs() {
    const pend = REQS.filter(r => r.status === 'pending').length;
    const T = [['cafes', 'Cafés'], ['requests', 'Sales & renewals' + (pend ? `<span class="n">${pend}</span>` : '')], ...(own() ? [['resellers', 'Resellers'], ['settings', 'Settings']] : [])];
    $('#tabs').innerHTML = T.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('');
  }
  $('#tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); load(); } };   // show at once, then refresh
  function draw() { if (!DATA) return; drawTabs(); ({ cafes, requests, resellers, settings })[tab](); }

  // ---------- cafés ----------
  const status = c => {
    if (!c.lid) return c.trial_left != null ? `<span class="chip new">Trial · ${c.trial_left < 0 ? 'ended' : c.trial_left + ' days left'}</span>` : '<span class="chip new">No licence yet</span>';
    const d = c.days_left; return d < 0 ? `<span class="chip bad">Ended ${-d} days ago</span>` : d <= 30 ? `<span class="chip warn">${d} days left</span>` : `<span class="chip ok">${d} days left</span>`;
  };
  const remindText = c => c.days_left < 0
    ? `Hello ${c.cafe}! Your PIXBN Plus subscription ended on ${c.exp}. Renew today to keep billing, KOTs and your QR menu running. Reply here or call Pixberry: ${PHONE}.`
    : `Hello ${c.cafe}! Your PIXBN Plus subscription ends on ${c.exp} (${c.days_left} days left). Renew now to keep billing without a break. Reply here or call Pixberry: ${PHONE}.`;
  function cafes() {
    const k = DATA.kpi, all = DATA.cafes;
    const pick = { all: () => true, due: c => c.lid && c.days_left >= 0 && c.days_left <= 30, ended: c => c.lid && c.days_left < 0, trials: c => !c.lid, active: c => c.lid && c.days_left >= 0 }[filter];
    const rows = all.filter(pick).filter(c => !q || `${c.cafe} ${c.domain} ${c.city} ${c.reseller || ''} ${c.phone}`.toLowerCase().includes(q));
    $('#view').innerHTML = `<div class="kpis"><div class="kpi"><span>Licensed cafés</span><b>${k.cafes}</b></div><div class="kpi"><span>Active</span><b>${k.active}</b></div>
        <div class="kpi"><span>Renew within 30 days</span><b>${k.due}</b></div><div class="kpi"><span>Ended</span><b>${k.ended}</b></div><div class="kpi"><span>Trials (leads)</span><b>${k.trials}</b></div>
        <div class="kpi"><span>Sales in ${k.year}</span><b>${rs(k.received)}</b></div>${!own() || k.commission ? `<div class="kpi"><span>${own() ? 'Reseller commission' : 'Your commission'} ${k.year}</span><b>${rs(k.commission)}</b></div>` : ''}</div>
      <div class="card"><div class="row"><div class="seg" id="flt">${[['all', 'All'], ['due', 'Renew soon'], ['ended', 'Ended'], ['trials', 'Trials'], ['active', 'Active']].map(([x, l]) => `<button data-f="${x}" class="${filter === x ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input class="grow" id="q" placeholder="Search café, website, city, reseller…" value="${esc(q)}"><button class="btn primary" data-sell="">+ New café sale</button></div></div>
      ${own() && DATA.by_reseller.length ? `<div class="card"><b>Sales by reseller in ${k.year}</b><div class="tbl"><table><thead><tr><th>Reseller</th><th>Sales</th><th>Amount</th><th>Commission</th></tr></thead><tbody>${DATA.by_reseller.map(r => `<tr><td>${esc(r.name)}</td><td>${r.sales}</td><td>${rs(r.amount)}</td><td>${rs(r.commission)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      <div class="list">${rows.map(c => `<div class="card cafe"><div class="row" style="justify-content:space-between"><h3>${esc(c.cafe || c.domain)}</h3>${status(c)}</div>
          <div class="meta">${esc(c.domain)}${c.city ? ' · ' + esc(c.city) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</div>
          <div class="hint">${c.lid ? `${esc(c.plan)} · ends <b>${esc(c.exp)}</b> · ${esc(c.lid)}` : 'Using PIXBN without a licence key'}${own() ? ` · ${c.reseller ? 'Reseller: ' + esc(c.reseller) : 'Direct'}` : ''}</div>
          <div class="hint">Last check-in: ${c.seen_ago == null ? 'not yet' : ago(c.seen_ago)}${c.version ? ' · PIXBN ' + esc(c.version) : ''}${c.seen_ago > 3 * 86400 ? ' <span class="chip warn">not seen lately</span>' : ''}</div>
          ${c.notes ? `<div class="meta">📝 ${esc(c.notes)}</div>` : ''}
          <div class="row">${c.lid ? `<button class="btn sm primary" data-renew="${c.id}">Renew</button>` : `<button class="btn sm primary" data-sell="${c.id}">Sell licence</button>`}
            ${c.phone && c.lid ? `<a class="btn sm ok" target="_blank" rel="noopener" href="${wa(c.phone, remindText(c))}">WhatsApp reminder</a>` : ''}
            ${c.key ? `<button class="btn sm" data-ck="${c.id}">Copy key</button>` : ''}<button class="btn sm ghost" data-edit="${c.id}">Edit</button></div></div>`).join('') || '<p class="empty">No cafés here yet.</p>'}</div>`;
    $('#q').oninput = e => { q = e.target.value.trim().toLowerCase(); const p = e.target.selectionStart; cafes(); $('#q').focus(); $('#q').setSelectionRange(p, p); };
  }
  $('#view').addEventListener('click', guard(async e => {
    const t = e.target;
    const f = t.closest('[data-f]'); if (f) { filter = f.dataset.f; cafes(); return; }
    const ck = t.closest('[data-ck]'); if (ck) return copy(DATA.cafes.find(c => c.id === Number(ck.dataset.ck)).key);
    const ed = t.closest('[data-edit]'); if (ed) return editCafe(DATA.cafes.find(c => c.id === Number(ed.dataset.edit)));
    const rn = t.closest('[data-renew]'); if (rn) return saleForm(DATA.cafes.find(c => c.id === Number(rn.dataset.renew)), 'renew');
    const sl = t.closest('[data-sell]'); if (sl) return saleForm(sl.dataset.sell ? DATA.cafes.find(c => c.id === Number(sl.dataset.sell)) : null, 'new');
    const dn = t.closest('[data-done]'); if (dn) { const r = await api('request_done', { id: Number(dn.dataset.done), key: $(`[data-key="${dn.dataset.done}"]`).value }); toast(`Done. Licence until ${r.exp}.`); return load(); }
    const cn = t.closest('[data-cancel]'); if (cn) { if (!confirm('Cancel this request?')) return; await api('request_cancel', { id: Number(cn.dataset.cancel) }); return load(); }
    const rk = t.closest('[data-rkey]'); if (rk) return copy(REQS.find(r => r.id === Number(rk.dataset.rkey)).key);
    const us = t.closest('[data-user]'); if (us) return userForm(us.dataset.user ? USERS.find(u => u.id === Number(us.dataset.user)) : null);
  }));
  function editCafe(c) {
    const m = modal(`<h3 style="margin:0">${esc(c.cafe || c.domain)}</h3>${!c.lid && own() ? `<label>Café name<input id="ec" value="${esc(c.cafe)}"></label>` : ''}
      <div class="g2"><label>Owner's WhatsApp<input id="ep" value="${esc(c.phone)}" inputmode="tel"></label><label>City / area<input id="ecity" value="${esc(c.city)}"></label></div>
      ${own() ? `<label>Reseller<select id="er"><option value="">Pixberry (direct)</option>${ME.resellers.map(r => `<option value="${r.id}" ${c.reseller_id === r.id ? 'selected' : ''}>${esc(r.name)}${r.area ? ' · ' + esc(r.area) : ''}</option>`).join('')}</select></label>` : ''}
      <label>Notes<textarea id="en" maxlength="300" style="font-family:inherit;font-size:14px">${esc(c.notes)}</textarea></label>
      <div class="row"><button class="btn primary" id="es">Save</button><button class="btn ghost" data-close>Close</button>${own() ? '<button class="btn danger" id="ex" style="margin-left:auto">Remove from portal</button>' : ''}</div>`);
    m.querySelector('#es').onclick = guard(async () => { await api('cafe_save', { id: c.id, cafe: m.querySelector('#ec')?.value, phone: m.querySelector('#ep').value, city: m.querySelector('#ecity').value, notes: m.querySelector('#en').value,
      ...(own() ? { reseller_id: m.querySelector('#er').value || null } : {}) }); m.remove(); toast('Saved'); load(); });
    const x = m.querySelector('#ex'); if (x) x.onclick = guard(async () => { if (!confirm('Remove this café from the portal? Its licence keeps working.')) return; await api('cafe_delete', { id: c.id }); m.remove(); load(); });
  }
  function saleForm(c, kind) {
    const m = modal(`<h3 style="margin:0">${kind === 'renew' ? 'Renewal for ' + esc(c.cafe) : 'New café sale'}</h3>
      <p class="hint">${kind === 'renew' ? `Current licence ends ${esc(c.exp)}. The renewal starts the day after.` : 'Pixberry makes the licence key and it appears here, ready to send to the café on WhatsApp.'}</p>
      ${kind === 'new' ? `<label>Café name<input id="sc" value="${esc(c?.cafe || '')}" required></label><label>PIXBN website of the café<input id="sd" value="${esc(c?.domain || '')}" placeholder="cafename.pixberry.in"></label>` : ''}
      <div class="g2"><label>Owner's WhatsApp<input id="sp" value="${esc(c?.phone || '')}" inputmode="tel"></label><label>City / area<input id="sct" value="${esc(c?.city || '')}"></label>
        <label>Plan<select id="spl">${['Yearly', 'Monthly', 'Lifetime offer'].map(p => `<option ${(c?.plan || 'Yearly') === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label>Length<select id="sm">${[[12, '1 year'], [24, '2 years'], [6, '6 months'], [3, '3 months'], [1, '1 month']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label>Amount received (₹)<input id="sa" type="number" min="0" step="1" inputmode="numeric"></label><label>UPI / payment reference<input id="sr" maxlength="60"></label></div>
      ${own() && kind === 'new' ? `<label>Reseller<select id="srs"><option value="">Pixberry (direct)</option>${ME.resellers.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label>` : ''}
      <label>Note for Pixberry<input id="sn" maxlength="300"></label>
      <div class="row"><button class="btn primary" id="ss">Send to Pixberry</button><button class="btn ghost" data-close>Cancel</button></div>`);
    m.querySelector('#ss').onclick = guard(async () => {
      await api('request_new', { kind, cafe_id: c?.id, cafe: m.querySelector('#sc')?.value, domain: m.querySelector('#sd')?.value, phone: m.querySelector('#sp').value, city: m.querySelector('#sct').value,
        plan: m.querySelector('#spl').value, months: Number(m.querySelector('#sm').value), amount: Number(m.querySelector('#sa').value) || 0, pay_ref: m.querySelector('#sr').value, note: m.querySelector('#sn').value, reseller_id: m.querySelector('#srs')?.value || null });
      m.remove(); toast(own() ? 'Request added. Make the key in the License Manager.' : 'Sent to Pixberry. The key will appear under Sales & renewals.'); tab = 'requests'; load(); });
  }

  // ---------- sales & renewals ----------
  const keyMsg = r => `Hello ${r.cafe}! Your PIXBN Plus ERP & POS ${r.plan} subscription is active until ${r.exp}.\n\nOpen your admin page → Setup → Subscription, paste this licence key and press Activate:\n\n${r.key}\n\nHelp: Pixberry ${PHONE}`;
  function requests() {
    $('#view').innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><div><b>Sales & renewals</b><p class="hint">${own() ? 'Make each key in your License Manager (or press Sync there), then paste it here.' : 'After you collect the payment, send it here. Pixberry makes the licence key.'}</p></div><button class="btn primary" data-sell="">+ New café sale</button></div></div>
      <div class="list">${REQS.map(r => `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0;font-size:16px">${esc(r.cafe)}</h3>${r.status === 'pending' ? '<span class="chip warn">Waiting for key</span>' : r.status === 'done' ? '<span class="chip ok">Key ready</span>' : '<span class="chip">Cancelled</span>'}</div>
        <div class="meta">${r.kind === 'renew' ? 'Renewal' : 'New café'} · ${esc(r.domain)} · ${esc(r.plan)} · ${r.months >= 12 ? r.months / 12 + ' year' + (r.months > 12 ? 's' : '') : r.months + ' months'}</div>
        <div class="hint">${rs(r.amount)}${r.pay_ref ? ' · ref ' + esc(r.pay_ref) : ''} · ${esc(r.created_at)}${own() ? ' · ' + (r.reseller ? esc(r.reseller) : 'Direct') : ''}${r.note ? ' · ' + esc(r.note) : ''}</div>
        ${r.status === 'pending' ? (own() ? `<textarea data-key="${r.id}" placeholder="Paste the licence key from the License Manager (PBX1…)"></textarea><div class="row"><button class="btn primary sm" data-done="${r.id}">Save key</button><button class="btn sm danger" data-cancel="${r.id}">Cancel</button></div>`
            : `<div class="row"><button class="btn sm danger" data-cancel="${r.id}">Cancel</button></div>`)
          : r.status === 'done' ? `<div class="hint">Valid until <b>${esc(r.exp)}</b></div><div class="row"><button class="btn sm" data-rkey="${r.id}">Copy key</button>${r.phone ? `<a class="btn sm ok" target="_blank" rel="noopener" href="${wa(r.phone, keyMsg(r))}">Send key on WhatsApp</a>` : ''}</div>` : ''}</div>`).join('') || '<p class="empty">No sales or renewals yet.</p>'}</div>`;
  }

  // ---------- resellers (Pixberry only) ----------
  let USERS = [];
  async function resellers() {
    USERS = await api('users');
    $('#view').innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><div><b>Resellers</b><p class="hint">Each reseller signs in here and sees only their own cafés.</p></div><button class="btn primary" data-user="">+ Add reseller</button></div>
      <div class="tbl"><table><thead><tr><th>Name</th><th>Area</th><th>Username</th><th>Commission</th><th>Cafés</th><th>Last sign-in</th><th></th></tr></thead><tbody>${USERS.map(u => `<tr><td><b>${esc(u.name)}</b>${u.role === 'owner' ? ' <span class="chip new">Pixberry</span>' : ''}${!Number(u.active) ? ' <span class="chip bad">Off</span>' : ''}<div class="hint">${esc(u.phone)}</div></td>
        <td>${esc(u.area)}</td><td>${esc(u.username)}</td><td>${u.role === 'owner' ? '' : Number(u.commission) + '%'}</td><td>${DATA.cafes.filter(c => c.reseller_id === Number(u.id)).length}</td><td class="hint">${u.last_login ? new Date(u.last_login * 1000).toLocaleDateString('en-IN') : 'never'}</td>
        <td><button class="btn sm" data-user="${u.id}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  function userForm(u) {
    const m = modal(`<h3 style="margin:0">${u ? esc(u.name) : 'Add reseller'}</h3>
      <div class="g2"><label>Name<input id="un" value="${esc(u?.name || '')}"></label><label>WhatsApp<input id="up" value="${esc(u?.phone || '')}" inputmode="tel"></label>
        <label>Area<input id="ua" value="${esc(u?.area || '')}" placeholder="e.g. Kochi, Thrissur"></label>${u?.role === 'owner' ? '' : `<label>Commission %<input id="uc" type="number" min="0" max="90" step="0.5" value="${esc(u ? Number(u.commission) : 20)}"></label>`}
        ${u ? '' : '<label>Username<input id="uu" autocomplete="off"></label>'}<label>${u ? 'New password (leave empty to keep)' : 'Password (8+ letters)'}<input id="upw" type="text" autocomplete="new-password"></label></div>
      ${u && u.role !== 'owner' ? `<label class="row" style="font-weight:600"><input type="checkbox" id="uact" style="width:auto" ${Number(u.active) ? 'checked' : ''}> Can sign in</label>` : ''}
      <div class="row"><button class="btn primary" id="us">Save</button><button class="btn ghost" data-close>Cancel</button></div>`);
    m.querySelector('#us').onclick = guard(async () => { await api('user_save', { id: u?.id, name: m.querySelector('#un').value, phone: m.querySelector('#up').value, area: m.querySelector('#ua').value,
      commission: Number(m.querySelector('#uc')?.value || 0), username: m.querySelector('#uu')?.value, password: m.querySelector('#upw').value, active: m.querySelector('#uact') ? m.querySelector('#uact').checked : true });
      m.remove(); toast('Saved'); ME = await api('me'); resellers(); });
  }

  // ---------- settings (Pixberry only) ----------
  async function settings() {
    const s = await api('settings');
    $('#view').innerHTML = `<div class="card"><b>1. Your public key</b><p class="hint">Open <b>license_key.php</b> (from your License Manager) in Notepad, copy everything and paste it here. It can only <b>check</b> keys; the key that makes licences stays on your computer.</p>
        ${s.pubkey_set ? '<span class="chip ok">Public key saved</span>' : '<span class="chip warn">Not set yet</span>'}<textarea id="pk" placeholder="-----BEGIN PUBLIC KEY----- …"></textarea><div class="row"><button class="btn primary" id="pks">Save public key</button></div></div>
      <div class="card"><b>2. Connect your License Manager</b><p class="hint">In the License Manager, open <b>Partner portal</b>, paste the address and the sync code, and press <b>Sync</b>. It sends your café list here and collects the waiting sales and renewals.</p>
        <label>Portal address<input readonly value="${esc(s.portal_url)}"></label>
        <label>Sync code (secret)<input readonly id="tok" value="${esc(s.sync_token || '')}" placeholder="Press Make sync code"></label>
        <div class="row">${s.sync_token ? '<button class="btn" id="tokc">Copy sync code</button>' : ''}<button class="btn" id="tokn">${s.sync_token ? 'Make a new code (the old one stops)' : 'Make sync code'}</button></div></div>
      <div class="card"><b>3. Add cafés from licence keys</b><p class="hint">Paste one or more licence keys (PBX1…), one per line.</p><textarea id="ks"></textarea>
        <label>Reseller for these cafés<select id="ksr"><option value="">Pixberry (direct)</option>${ME.resellers.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label><div class="row"><button class="btn primary" id="ksa">Add cafés</button></div></div>
      <div class="card"><b>How cafés appear here</b><p class="hint">Every PIXBN Plus website (version 4.9 or later) checks in once a day with its website, café name, version and licence status. No bills, customers or sales figures are sent. Trial sites show under <b>Trials</b>: they are your sales leads.</p></div>`;
    $('#pks').onclick = guard(async () => { await api('settings', { pubkey: $('#pk').value }); toast('Public key saved'); ME = await api('me'); settings(); });
    $('#tokn').onclick = guard(async () => { if ($('#tok').value && !confirm('Make a new sync code? The License Manager needs the new one.')) return; await api('settings', { new_sync: true }); settings(); });
    $('#tokc') && ($('#tokc').onclick = () => copy($('#tok').value));
    $('#ksa').onclick = guard(async () => { const r = await api('keys_add', { keys: $('#ks').value, reseller_id: $('#ksr').value || null }); toast(`${r.added} café(s) added${r.errors.length ? '. Problem: ' + r.errors[0] : ''}`); load(); });
  }
  boot();
})();
