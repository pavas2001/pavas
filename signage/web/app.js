'use strict';
/* Signage Work Manager — single-page app for PHP web hosting (no build step). */

const S = { token: localStorage.getItem('sg_token'), meta: null, rates: null };
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const label = s => String(s || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const cur = () => (S.meta && S.meta.settings.currency) || '₹';
const money = n => { const v = Math.round((Number(n) || 0) * 100) / 100; return cur() + ' ' + v.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }); };
const num = n => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const fdate = d => { if (!d) return ''; const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}/${m}/${y}`; };
const isManager = () => ['admin', 'manager'].includes(S.meta?.user.role);
const isAdmin = () => S.meta?.user.role === 'admin';
const pill = s => `<span class="pill" style="background:var(--s-${esc(s)})">${esc(label(s))}</span>`;
const opts = (list, sel, fmt = label) => list.map(v => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(fmt(v))}</option>`).join('');
const userOpts = sel => `<option value="">—</option>` + S.meta.users.map(u => `<option value="${u.id}" ${String(u.id) === String(sel ?? '') ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
const RATE_LABEL = { sqft: 'per sq.ft', rft: 'per running ft', piece: 'per piece', lumpsum: 'lump sum' };

function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.style.display = 'none'; }, err ? 5000 : 2500);
}
async function api(path, opt = {}) {
  const m = opt.method || 'GET';
  const [p0, qs] = path.split('?');
  let url = 'api.php?r=' + encodeURIComponent(p0) + (qs ? '&' + qs : '');
  if (m === 'PUT' || m === 'DELETE') url += '&_m=' + m; // shared hosts often block PUT/DELETE
  const o = { method: m === 'GET' ? 'GET' : 'POST', headers: { 'X-Auth-Token': S.token || '' } };
  if (opt.body !== undefined) { o.body = JSON.stringify(opt.body); o.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, o);
  if (r.status === 401 && path !== '/login') { logout(true); throw new Error('Please sign in'); }
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch {
    const detail = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    throw new Error(`Server error ${r.status}${detail ? ': ' + detail : ''}. Open check.php on your site to see what to fix.`);
  }
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const post = (p, body) => api(p, { method: 'POST', body });
const put = (p, body) => api(p, { method: 'PUT', body });
const del = p => api(p, { method: 'DELETE' });
function formData(form) {
  const o = {};
  for (const el of form.elements) if (el.name) o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  return o;
}
// run an async action with error toast
const act = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

// ---------- modal ----------
function modal(html, { wide } = {}) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg'; bg.id = 'modal';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg) closeModal(); });
  document.body.appendChild(bg);
  const f = $('input, select, textarea', bg); if (f) f.focus();
  return $('.modal', bg);
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
function confirmBox(msg) {
  return new Promise(res => {
    const m = modal(`<h2>Please confirm</h2><p>${esc(msg)}</p><div class="foot"><button class="btn" data-n>Cancel</button><button class="btn danger" data-y>Yes, continue</button></div>`);
    $('[data-n]', m).onclick = () => { closeModal(); res(false); };
    $('[data-y]', m).onclick = () => { closeModal(); res(true); };
  });
}

// ---------- auth ----------
function loginView() {
  $('#app').innerHTML = `<div class="login card"><h1>Signage Work Manager</h1><p class="muted">Sign in to continue</p>
    <form id="lf"><div class="field"><label>Username</label><input name="username" autocomplete="username" required></div>
    <div class="field"><label>Password</label><input name="password" type="password" autocomplete="current-password" required></div>
    <button class="btn primary" style="width:100%;justify-content:center">Sign in</button></form></div>`;
  $('#lf').onsubmit = act(async e => {
    e.preventDefault();
    const r = await post('/login', formData(e.target));
    S.token = r.token; localStorage.setItem('sg_token', r.token);
    await boot();
  });
}
async function setupView() {
  $('#app').innerHTML = `<div class="login card"><h1>Welcome 👋</h1><p class="muted">First-time setup: create the admin login for your signage business.</p>
    <form id="su"><div class="field"><label>Business name</label><input name="company_name" placeholder="e.g. Pixberry Signs" required></div>
    <div class="field"><label>Your name</label><input name="name" required></div>
    <div class="field"><label>Admin username</label><input name="username" autocomplete="username" required></div>
    <div class="field"><label>Password (6+ characters)</label><input name="password" type="password" minlength="6" autocomplete="new-password" required></div>
    <button class="btn primary" style="width:100%;justify-content:center">Create account &amp; start</button></form></div>`;
  $('#su').onsubmit = act(async e => {
    e.preventDefault();
    const r = await post('/setup', formData(e.target));
    S.token = r.token; localStorage.setItem('sg_token', r.token);
    await boot();
  });
}
function logout(silent) {
  if (!silent && S.token) post('/logout').catch(() => {});
  S.token = null; S.meta = null; localStorage.removeItem('sg_token'); loginView();
}

// ---------- shell & routing ----------
const NAV = [
  ['dashboard', '📊', 'Dashboard'], ['jobs', '📋', 'Jobs'], ['board', '🗂️', 'Work board'], ['schedule', '📅', 'Schedule'],
  ['clients', '👥', 'Clients'], ['payments', '💰', 'Payments', true], ['expenses', '🧾', 'Expenses'], ['rates', '🏷️', 'Rate card'],
  ['reports', '📈', 'Reports', true], ['excel', '📥', 'Excel import / export', true], ['settings', '⚙️', 'Settings'],
];
function shell() {
  const s = S.meta.settings;
  $('#app').innerHTML = `<div class="shell"><nav class="side" id="side"><div class="logo">${esc(s.company_name)}<small>Signage work manager</small></div>
    ${NAV.filter(n => !n[3] || isManager()).map(([k, i, t]) => `<a href="#/${k}" data-nav="${k}"><span>${i}</span>${t}</a>`).join('')}
    <div class="who">${esc(S.meta.user.name)} · ${esc(label(S.meta.user.role))}<br><a href="#" id="lo" style="padding:4px 0;color:#cfe0f3">Sign out</a></div></nav>
    <main class="main"><div class="topbar"><button class="btn menu-btn" id="mb">☰</button><h1 id="ttl"></h1><div class="grow"></div><div id="tact" class="inline"></div></div><div id="view"></div></main></div>`;
  $('#lo').onclick = e => { e.preventDefault(); logout(); };
  $('#mb').onclick = () => $('#side').classList.toggle('open');
}
function setTitle(t, actions = '') { $('#ttl').textContent = t; $('#tact').innerHTML = actions; document.title = t + ' · ' + S.meta.settings.company_name; }
const view = () => $('#view');

async function route() {
  if (!S.meta) return;
  const [name, a, b] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  const r = name || 'dashboard';
  $$('[data-nav]').forEach(x => x.classList.toggle('on', x.dataset.nav === r || (r === 'job' && x.dataset.nav === 'jobs') || (r === 'client' && x.dataset.nav === 'clients')));
  $('#side')?.classList.remove('open');
  closeModal();
  view().innerHTML = '<div class="empty">Loading…</div>';
  const views = { dashboard: dashboardView, jobs: jobsView, job: jobView, board: boardView, schedule: scheduleView, clients: clientsView, client: clientView, payments: paymentsView, expenses: expensesView, rates: ratesView, reports: reportsView, excel: excelView, settings: settingsView, print: printView };
  try { await (views[r] || dashboardView)(a, b); } catch (e) { view().innerHTML = `<div class="card bad">${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

async function boot() {
  if (!S.token) {
    try { if ((await api('/setup')).needed) return setupView(); } catch (e) { $('#app').innerHTML = `<div class="login card"><h1>Can't reach the server</h1><p class="bad">${esc(e.message)}</p><p><a class="btn primary" href="check.php">Run the hosting check</a></p><p class="small muted">It shows exactly what to switch on in your hosting panel (PHP version, SQLite, folder permissions).</p></div>`; return; }
    return loginView();
  }
  try { S.meta = await api('/meta'); } catch { return loginView(); }
  shell(); route();
}
async function refreshMeta() { S.meta = await api('/meta'); }

// ---------- shared bits ----------
function jobRows(jobs, { showClient = true } = {}) {
  if (!jobs.length) return '<div class="empty">No jobs here yet.</div>';
  return `<div class="tbl-wrap"><table><thead><tr><th>Job</th>${showClient ? '<th>Client</th>' : ''}<th>Work</th><th>Status</th><th>Due</th><th class="num">Total</th><th class="num">Balance</th></tr></thead><tbody>
  ${jobs.map(j => `<tr class="click" data-job="${j.id}"><td class="nowrap"><b>${esc(j.job_no)}</b><div class="small muted">${fdate(j.enquiry_date)}</div></td>
    ${showClient ? `<td>${esc(j.client_name || '—')}<div class="small muted">${esc(j.client_phone || '')}</div></td>` : ''}
    <td>${esc(j.title)} ${j.priority === 'urgent' || j.priority === 'high' ? `<span class="tag ${j.priority}">${label(j.priority)}</span>` : ''}<div class="small muted">${esc([j.job_type, j.site_location].filter(Boolean).join(' · '))}</div></td>
    <td>${pill(j.status)}${j.assigned_name ? `<div class="small muted">${esc(j.assigned_name)}</div>` : ''}</td>
    <td class="nowrap">${fdate(j.due_date)} ${j.overdue ? '<span class="tag late">Late</span>' : ''}</td>
    <td class="num">${money(j.total)}</td><td class="num ${j.balance > 0.5 ? 'bad' : 'ok'}">${money(j.balance)}</td></tr>`).join('')}</tbody></table></div>`;
}
function bindJobRows(el) { $$('[data-job]', el).forEach(tr => { tr.onclick = () => { location.hash = '#/job/' + tr.dataset.job; }; }); }

// ---------- dashboard ----------
async function dashboardView() {
  setTitle('Dashboard', `<button class="btn primary" id="nj">+ New job</button>`);
  $('#nj').onclick = () => jobForm();
  const d = await api('/dashboard');
  const c = d.counts;
  view().innerHTML = `
  <div class="kpis">
    <a class="kpi" href="#/jobs?status=open"><div class="l">Open jobs</div><div class="v">${d.open_jobs}</div><div class="small muted">${money(d.open_value)} confirmed work</div></a>
    <a class="kpi" href="#/jobs?status=quoted"><div class="l">Enquiries & quotes</div><div class="v">${c.enquiry + c.site_visit + c.quoted}</div><div class="small muted">${money(d.pipeline_value)} in quotes</div></a>
    <a class="kpi" href="#/jobs?unpaid=1"><div class="l">To collect</div><div class="v bad">${money(d.receivable)}</div></a>
    <div class="kpi"><div class="l">Collected this month</div><div class="v ok">${money(d.collected_month)}</div><div class="small muted">Expenses ${money(d.expenses_month)}</div></div>
    <div class="kpi"><div class="l">Completed this month</div><div class="v">${d.completed_month}</div></div>
  </div>
  <div class="card"><h2>Jobs by stage</h2><div class="steps">${S.meta.statuses.map(s => `<a class="pill" style="background:var(--s-${s});padding:5px 12px" href="#/jobs?status=${s}">${label(s)} · ${c[s]}</a>`).join(' ')}</div></div>
  <div class="grid g2">
    <div class="card"><h2>Today's work & pending tasks</h2>${d.today_tasks.length ? `<table><tbody>${d.today_tasks.map(t => `<tr class="click" data-job="${t.job_id}"><td class="nowrap">${t.date < today() ? `<span class="tag late">${fdate(t.date)}</span>` : 'Today'} ${esc(t.time || '')}</td><td><b>${esc(label(t.kind))}</b> · ${esc(t.job_no)}<div class="small muted">${esc([t.client_name, t.site_location].filter(Boolean).join(' · '))}</div></td><td>${esc(t.assigned_name || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing scheduled for today.</div>'}</div>
    <div class="card"><h2>Overdue jobs</h2>${jobRows(d.overdue)}</div>
    <div class="card"><h2>Due in the next 7 days</h2>${jobRows(d.due_soon)}</div>
    <div class="card"><h2>Biggest balances to collect</h2>${jobRows(d.top_receivable)}</div>
  </div>
  <div class="card"><h2>Latest jobs</h2>${jobRows(d.recent)}</div>`;
  bindJobRows(view());
}

// ---------- jobs list ----------
function hashQuery() { return new URLSearchParams(location.hash.split('?')[1] || ''); }
async function jobsView() {
  setTitle('Jobs', `<button class="btn primary" id="nj">+ New job</button>`);
  $('#nj').onclick = () => jobForm();
  const q = hashQuery();
  view().innerHTML = `<div class="card"><form class="inline" id="jf">
    <input name="q" placeholder="Search job no, client, phone, work, site…" value="${esc(q.get('q') || '')}" style="min-width:260px;flex:1">
    <select name="status"><option value="">All statuses</option><option value="open" ${q.get('status') === 'open' ? 'selected' : ''}>All open jobs</option>${opts(S.meta.statuses, q.get('status'))}</select>
    <select name="assigned_to"><option value="">Anyone</option>${S.meta.users.map(u => `<option value="${u.id}" ${q.get('assigned_to') === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" name="overdue" ${q.get('overdue') ? 'checked' : ''}> Overdue</label>
    <label class="check"><input type="checkbox" name="unpaid" ${q.get('unpaid') ? 'checked' : ''}> Balance due</label>
    </form></div><div class="card" id="jl"></div>`;
  const load = act(async () => {
    const f = formData($('#jf'));
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v && v !== false) p.set(k, v === true ? '1' : v);
    history.replaceState(null, '', '#/jobs' + (p.toString() ? '?' + p : ''));
    const jobs = await api('/jobs?' + p);
    const tot = jobs.reduce((s, j) => ({ t: s.t + j.total, b: s.b + Math.max(0, j.balance), sq: s.sq + j.sqft }), { t: 0, b: 0, sq: 0 });
    $('#jl').innerHTML = `<div class="small muted" style="margin-bottom:8px">${jobs.length} jobs · ${num(tot.sq)} sq.ft · total ${money(tot.t)} · balance ${money(tot.b)}</div>` + jobRows(jobs);
    bindJobRows($('#jl'));
  });
  let t; $('#jf').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  $('#jf').onsubmit = e => { e.preventDefault(); load(); };
  load();
}

// ---------- job form (create / edit) ----------
async function loadRates() { if (!S.rates) S.rates = await api('/rates'); return S.rates; }
async function jobForm(job, preset = {}) {
  const [clients, rates] = await Promise.all([api('/clients'), loadRates()]);
  const s = S.meta.settings;
  const j = job || { status: 'enquiry', priority: 'normal', enquiry_date: today(), gst_rate: s.gst_rate, discount: 0, items: [{ unit: s.default_unit, qty: 1, rate_type: 'sqft' }], ...preset };
  const m = modal(`<h2>${job ? 'Edit job ' + esc(job.job_no) : 'New job'}</h2><form id="jobf">
  <div class="row">
    <div class="field"><label>Client</label><select name="client_id" id="csel"><option value="">— choose —</option><option value="new">+ New client…</option>${clients.map(c => `<option value="${c.id}" ${c.id === j.client_id ? 'selected' : ''}>${esc(c.name)}${c.phone ? ' · ' + esc(c.phone) : ''}</option>`).join('')}</select></div>
    <div class="field"><label>Work / job title *</label><input name="title" value="${esc(j.title || '')}" required placeholder="e.g. Shop front ACP board with LED letters"></div>
  </div>
  <div class="row" id="newc" style="display:none;background:#f6f9fd;padding:10px;border-radius:8px;margin-bottom:12px">
    <div><label>New client name</label><input name="nc_name"></div><div><label>Phone</label><input name="nc_phone"></div><div><label>Company / shop</label><input name="nc_company"></div><div><label>Address</label><input name="nc_address"></div>
  </div>
  <div class="row">
    <div class="field"><label>Sign type</label><input name="job_type" list="stypes" value="${esc(j.job_type || '')}"></div>
    <div class="field"><label>Site / location</label><input name="site_location" value="${esc(j.site_location || '')}"></div>
    <div class="field"><label>Status</label><select name="status">${opts(S.meta.statuses, j.status)}</select></div>
    <div class="field"><label>Priority</label><select name="priority">${opts(S.meta.priorities, j.priority)}</select></div>
  </div>
  <div class="row">
    <div class="field"><label>Enquiry / order date</label><input type="date" name="enquiry_date" value="${esc(j.enquiry_date || '')}"></div>
    <div class="field"><label>Due / delivery date</label><input type="date" name="due_date" value="${esc(j.due_date || '')}"></div>
    <div class="field"><label>Assigned to</label><select name="assigned_to">${userOpts(j.assigned_to)}</select></div>
    <div class="field"><label>Lead source</label><input name="source" value="${esc(j.source || '')}" placeholder="Walk-in, WhatsApp, referral…"></div>
  </div>
  <h3 style="margin-top:6px">Items &amp; measurements</h3>
  <div class="tbl-wrap"><table class="items-tbl"><thead><tr><th style="min-width:180px">Description</th><th>Sign type</th><th>Material</th><th>W</th><th>H</th><th>Unit</th><th>Qty</th><th>Rate per</th><th>Rate</th><th class="num">Sq.ft</th><th class="num">Amount</th><th></th></tr></thead><tbody id="items"></tbody></table></div>
  <div class="inline" style="margin:8px 0 14px"><button type="button" class="btn sm" id="addit">+ Add item</button>
    ${rates.length ? `<select id="rpick" style="width:auto"><option value="">+ Add from rate card…</option>${rates.map(r => `<option value="${r.id}">${esc(r.name)} — ${money(r.rate)} ${RATE_LABEL[r.rate_type]}</option>`).join('')}</select>` : ''}</div>
  <div class="row">
    <div class="field"><label>Discount (${esc(cur())})</label><input type="number" step="any" name="discount" value="${esc(j.discount || 0)}"></div>
    <div class="field"><label>GST %</label><input type="number" step="any" name="gst_rate" value="${esc(j.gst_rate ?? s.gst_rate)}"></div>
    <div class="field" style="grid-column:span 2"><table class="totals" id="tot"></table></div>
  </div>
  <div class="field"><label>Notes (design details, colours, fixing instructions…)</label><textarea name="notes">${esc(j.notes || '')}</textarea></div>
  <datalist id="stypes">${(s.sign_types || []).map(t => `<option value="${esc(t)}">`).join('')}</datalist>
  <div class="foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">${job ? 'Save changes' : 'Create job'}</button></div></form>`, { wide: true });

  const UNIT = { ft: 1, in: 1 / 12, cm: 1 / 30.48, mm: 1 / 304.8, m: 3.280839895 };
  const itemRow = it => `<tr>
    <td><input data-k="description" value="${esc(it.description || '')}"></td>
    <td><input data-k="sign_type" list="stypes" value="${esc(it.sign_type || '')}" style="width:120px"></td>
    <td><input data-k="material" value="${esc(it.material || '')}" style="width:120px"></td>
    <td><input data-k="width" type="number" step="any" value="${esc(it.width ?? '')}" style="width:70px"></td>
    <td><input data-k="height" type="number" step="any" value="${esc(it.height ?? '')}" style="width:70px"></td>
    <td><select data-k="unit">${opts(S.meta.units, it.unit || s.default_unit, x => x)}</select></td>
    <td><input data-k="qty" type="number" step="any" value="${esc(it.qty ?? 1)}" style="width:60px"></td>
    <td><select data-k="rate_type">${opts(S.meta.rate_types, it.rate_type || 'sqft', x => RATE_LABEL[x])}</select></td>
    <td><input data-k="rate" type="number" step="any" value="${esc(it.rate ?? '')}" style="width:85px"></td>
    <td class="num" data-sq></td><td class="num" data-amt></td><td><button type="button" class="btn sm ghost" data-rm title="Remove">✕</button></td></tr>`;
  const tbody = $('#items', m);
  const readItems = () => $$('tr', tbody).map(tr => Object.fromEntries($$('[data-k]', tr).map(i => [i.dataset.k, i.value])));
  const recalc = () => {
    let sub = 0;
    $$('tr', tbody).forEach(tr => {
      const it = Object.fromEntries($$('[data-k]', tr).map(i => [i.dataset.k, i.value]));
      const f = UNIT[it.unit] || 1, sq = (+it.width || 0) * f * (+it.height || 0) * f, q = +it.qty || 0, r = +it.rate || 0;
      const amt = it.rate_type === 'piece' ? q * r : it.rate_type === 'lumpsum' ? r : it.rate_type === 'rft' ? (+it.width || 0) * f * q * r : sq * q * r;
      $('[data-sq]', tr).textContent = sq ? num(sq * q) : '';
      $('[data-amt]', tr).textContent = num(amt); sub += Math.round(amt * 100) / 100;
    });
    const f = $('#jobf', m), disc = Math.min(+f.discount.value || 0, sub), tax = (sub - disc) * (+f.gst_rate.value || 0) / 100;
    $('#tot', m).innerHTML = `<tr><td>Subtotal</td><td class="num">${money(sub)}</td></tr><tr><td>Discount</td><td class="num">− ${money(disc)}</td></tr><tr><td>GST ${esc(f.gst_rate.value || 0)}%</td><td class="num">${money(tax)}</td></tr><tr><td><b>Total</b></td><td class="num"><b>${money(sub - disc + tax)}</b></td></tr>`;
  };
  const addItem = it => { tbody.insertAdjacentHTML('beforeend', itemRow(it)); recalc(); };
  (j.items && j.items.length ? j.items : [{}]).forEach(addItem);
  tbody.oninput = recalc; $('#jobf', m).oninput = recalc;
  tbody.onclick = e => { if (e.target.closest('[data-rm]')) { e.target.closest('tr').remove(); recalc(); } };
  $('#addit', m).onclick = () => addItem({ unit: s.default_unit, qty: 1, rate_type: 'sqft' });
  if ($('#rpick', m)) $('#rpick', m).onchange = e => {
    const r = rates.find(x => String(x.id) === e.target.value); e.target.value = '';
    if (!r) return;
    const rows = readItems(); const last = $$('tr', tbody).pop();
    const blank = last && rows.length && !rows[rows.length - 1].description && !rows[rows.length - 1].rate;
    if (blank) last.remove();
    addItem({ description: r.name, sign_type: r.sign_type, material: r.material, rate_type: r.rate_type, rate: r.rate, unit: s.default_unit, qty: 1 });
  };
  $('#csel', m).onchange = e => { $('#newc', m).style.display = e.target.value === 'new' ? 'grid' : 'none'; };
  $('#jobf', m).onsubmit = act(async e => {
    e.preventDefault();
    const f = formData(e.target);
    const body = { ...f, items: readItems() };
    if (f.client_id === 'new') {
      if (!f.nc_name) throw new Error('Enter the new client name');
      body.client_id = null; body.new_client = { name: f.nc_name, phone: f.nc_phone, company: f.nc_company, address: f.nc_address };
    }
    const saved = job ? await put('/jobs/' + job.id, body) : await post('/jobs', body);
    closeModal(); toast(job ? 'Job saved' : 'Job created');
    if (location.hash === '#/job/' + saved.id) route(); else location.hash = '#/job/' + saved.id;
  });
}

// ---------- job detail ----------
async function jobView(id) {
  const j = await api('/jobs/' + id);
  setTitle(`${j.job_no} · ${j.title}`, `<button class="btn" id="ed">✏️ Edit</button>
    <select id="docsel" class="btn" style="width:auto"><option value="">🖨️ Print…</option><option value="quotation">Quotation</option><option value="invoice">Invoice</option><option value="workorder">Work order (no prices)</option><option value="receipt">Payment receipt</option></select>`);
  const statuses = S.meta.statuses.filter(x => !['on_hold', 'cancelled'].includes(x));
  const ci = statuses.indexOf(j.status);
  const phone = (j.client?.phone || '').replace(/\D/g, '');
  const wa = phone ? `https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(`Hello ${j.client.name}, regarding your signage work ${j.job_no} (${j.title}): status is ${label(j.status)}. Total ${money(j.total)}, paid ${money(j.paid)}, balance ${money(j.balance)}. — ${S.meta.settings.company_name}`)}` : '';
  view().innerHTML = `
  <div class="card"><div class="jhead"><div class="grow">
    <div>${pill(j.status)} ${j.priority !== 'normal' ? `<span class="tag ${j.priority}">${label(j.priority)}</span>` : ''} ${j.overdue ? '<span class="tag late">Overdue</span>' : ''}</div>
    <div style="margin-top:8px">${j.client ? `<a href="#/client/${j.client.id}"><b>${esc(j.client.name)}</b></a>${j.client.company ? ' · ' + esc(j.client.company) : ''} ${j.client.phone ? `· <a href="tel:${esc(j.client.phone)}">${esc(j.client.phone)}</a>` : ''} ${wa ? `· <a href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}` : '<span class="muted">No client</span>'}</div>
    <div class="small muted" style="margin-top:4px">${esc([j.job_type, j.site_location].filter(Boolean).join(' · '))}</div>
    <div class="small" style="margin-top:6px">Enquiry ${fdate(j.enquiry_date) || '—'} · Due <b>${fdate(j.due_date) || '—'}</b>${j.completed_date ? ' · Completed ' + fdate(j.completed_date) : ''} · Assigned: ${esc(j.assigned_name || '—')}${j.source ? ' · Source: ' + esc(j.source) : ''}</div>
  </div><div><table class="totals">
    <tr><td>Total (${num(j.sqft)} sq.ft)</td><td class="num"><b>${money(j.total)}</b></td></tr>
    <tr><td>Paid</td><td class="num ok">${money(j.paid)}</td></tr>
    <tr><td>Balance</td><td class="num ${j.balance > 0.5 ? 'bad' : 'ok'}"><b>${money(j.balance)}</b></td></tr>
    ${isManager() ? `<tr><td class="small muted">Expenses / profit</td><td class="num small muted">${money(j.expense_total)} / ${money(j.profit)}</td></tr>` : ''}
  </table></div></div>
  <div class="steps">${statuses.map((s, i) => `<button data-st="${s}" class="${s === j.status ? 'cur' : i < ci ? 'done' : ''}" ${s === j.status ? `style="background:var(--s-${s});border-color:var(--s-${s})"` : ''}>${i + 1}. ${label(s)}</button>`).join('')}
    <button data-st="on_hold" class="${j.status === 'on_hold' ? 'cur' : ''}" ${j.status === 'on_hold' ? 'style="background:var(--s-on_hold)"' : ''}>On hold</button>
    <button data-st="cancelled" class="${j.status === 'cancelled' ? 'cur' : ''}" ${j.status === 'cancelled' ? 'style="background:var(--s-cancelled)"' : ''}>Cancelled</button></div>
  </div>
  <div class="card"><h2>Items &amp; measurements</h2><div class="tbl-wrap"><table><thead><tr><th>#</th><th>Description</th><th>Type / material</th><th>Size</th><th class="num">Qty</th><th class="num">Sq.ft</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead><tbody>
    ${j.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}</td><td>${esc([it.sign_type, it.material].filter(Boolean).join(' · '))}</td><td class="nowrap">${it.width && it.height ? `${num(it.width)} × ${num(it.height)} ${esc(it.unit)}` : ''}</td><td class="num">${num(it.qty)}</td><td class="num">${it.total_sqft ? num(it.total_sqft) : ''}</td><td class="num">${money(it.rate)} <span class="small muted">${RATE_LABEL[it.rate_type]}</span></td><td class="num">${money(it.amount)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No items yet. Use Edit to add measurements and rates.</td></tr>'}
    </tbody><tfoot><tr><td colspan="7" class="right">Subtotal${j.discount ? ` − discount ${money(j.discount)}` : ''} + GST ${num(j.gst_rate)}% (${money(j.gst)})</td><td class="num">${money(j.total)}</td></tr></tfoot></table></div>
    ${j.notes ? `<p style="white-space:pre-wrap;margin-bottom:0"><b>Notes:</b> ${esc(j.notes)}</p>` : ''}</div>
  <div class="grid g2">
    <div class="card"><div class="inline"><h2 style="flex:1">Payments</h2><button class="btn sm primary" id="addpay">+ Record payment</button></div>
      ${j.payments.length ? `<table><tbody>${j.payments.map(p => `<tr><td>${fdate(p.date)}</td><td>${esc(label(p.mode))}${p.reference ? ` <span class="small muted">${esc(p.reference)}</span>` : ''}${p.notes ? `<div class="small muted">${esc(p.notes)}</div>` : ''}</td><td class="num">${money(p.amount)}</td><td>${isManager() ? `<button class="btn sm ghost" data-delpay="${p.id}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No payments yet.</div>'}</div>
    <div class="card"><div class="inline"><h2 style="flex:1">Schedule</h2><button class="btn sm primary" id="addtask">+ Schedule</button></div>
      ${j.tasks.length ? `<table><tbody>${j.tasks.map(t => `<tr><td><input type="checkbox" data-done="${t.id}" ${t.done ? 'checked' : ''} style="width:auto"></td><td class="nowrap">${fdate(t.date) || 'No date'} ${esc(t.time || '')}</td><td><b style="${t.done ? 'text-decoration:line-through' : ''}">${esc(label(t.kind))}</b>${t.notes ? `<div class="small muted">${esc(t.notes)}</div>` : ''}</td><td>${esc(t.assigned_name || '')}</td><td class="nowrap"><button class="btn sm ghost" data-edtask="${t.id}">✏️</button><button class="btn sm ghost" data-deltask="${t.id}">✕</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Plan site visits, printing, fabrication and installation here.</div>'}</div>
    <div class="card"><div class="inline"><h2 style="flex:1">Job expenses</h2><button class="btn sm primary" id="addexp">+ Add expense</button></div>
      ${j.expenses.length ? `<table><tbody>${j.expenses.map(e => `<tr><td>${fdate(e.date)}</td><td>${esc(label(e.category))}<div class="small muted">${esc([e.description, e.vendor].filter(Boolean).join(' · '))}</div></td><td class="num">${money(e.amount)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="2">Total</td><td class="num">${money(j.expense_total)}</td></tr></tfoot></table>` : '<div class="empty">Material, printing, labour, transport… costs for this job.</div>'}</div>
    <div class="card"><h2>Activity &amp; notes</h2><form id="nf" class="inline" style="margin-bottom:8px"><input name="text" placeholder="Add a note (client called, design sent…)" style="flex:1"><button class="btn sm">Add</button></form>
      <ul class="timeline">${j.activity.map(a => `<li>${esc(a.text)}<div class="small muted">${esc(a.user_name || '')} · ${new Date(a.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div></li>`).join('')}</ul></div>
  </div>
  <div class="inline noprint"><button class="btn" id="dup">Duplicate job</button>${isManager() ? '<button class="btn danger" id="deljob">Delete job</button>' : ''}</div>`;

  const reload = () => route();
  $('#ed').onclick = act(() => jobForm(j));
  $('#docsel').onchange = e => { if (e.target.value) { location.hash = `#/print/${j.id}/${e.target.value}`; } };
  $$('[data-st]').forEach(b => { b.onclick = act(async () => { if (b.dataset.st === j.status) return; await put('/jobs/' + j.id, { status: b.dataset.st }); toast('Status updated'); reload(); }); });
  $('#addpay').onclick = () => paymentForm(j, reload);
  $('#addtask').onclick = () => taskForm(j.id, null, reload);
  $('#addexp').onclick = () => expenseForm(null, reload, j.id);
  $$('[data-delpay]').forEach(b => { b.onclick = act(async () => { if (await confirmBox('Delete this payment?')) { await del('/payments/' + b.dataset.delpay); reload(); } }); });
  $$('[data-done]').forEach(b => { b.onchange = act(async () => { await put('/tasks/' + b.dataset.done, { done: b.checked }); reload(); }); });
  $$('[data-edtask]').forEach(b => { b.onclick = () => taskForm(j.id, j.tasks.find(t => String(t.id) === b.dataset.edtask), reload); });
  $$('[data-deltask]').forEach(b => { b.onclick = act(async () => { if (await confirmBox('Delete this scheduled task?')) { await del('/tasks/' + b.dataset.deltask); reload(); } }); });
  $('#nf').onsubmit = act(async e => { e.preventDefault(); await post(`/jobs/${j.id}/notes`, formData(e.target)); reload(); });
  $('#dup').onclick = act(async () => { const n = await post(`/jobs/${j.id}/duplicate`); toast('Copied as ' + n.job_no); location.hash = '#/job/' + n.id; });
  if ($('#deljob')) $('#deljob').onclick = act(async () => { if (await confirmBox(`Delete job ${j.job_no} with its payments and schedule? This cannot be undone.`)) { await del('/jobs/' + j.id); toast('Job deleted'); location.hash = '#/jobs'; } });
}

function paymentForm(j, done) {
  const m = modal(`<h2>Record payment · ${esc(j.job_no)}</h2><form><div class="row">
    <div class="field"><label>Amount *</label><input name="amount" type="number" step="any" value="${j.balance > 0 ? j.balance : ''}" required></div>
    <div class="field"><label>Date</label><input name="date" type="date" value="${today()}"></div>
    <div class="field"><label>Mode</label><select name="mode">${opts(S.meta.pay_modes, 'upi', x => x === 'upi' ? 'UPI' : label(x))}</select></div></div>
    <div class="row"><div class="field"><label>Reference (UTR / cheque no.)</label><input name="reference"></div><div class="field"><label>Notes</label><input name="notes" placeholder="Advance, final payment…"></div></div>
    <div class="foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save payment</button></div></form>`);
  $('form', m).onsubmit = act(async e => { e.preventDefault(); await post(`/jobs/${j.id}/payments`, formData(e.target)); closeModal(); toast('Payment saved'); done(); });
}
function taskForm(jobId, t, done) {
  const x = t || { kind: 'installation', date: today() };
  const m = modal(`<h2>${t ? 'Edit' : 'Schedule'} task</h2><form><div class="row">
    <div class="field"><label>Task</label><select name="kind">${opts(S.meta.task_kinds, x.kind)}</select></div>
    <div class="field"><label>Date</label><input name="date" type="date" value="${esc(x.date || '')}"></div>
    <div class="field"><label>Time</label><input name="time" type="time" value="${esc(x.time || '')}"></div>
    <div class="field"><label>Assigned to</label><select name="assigned_to">${userOpts(x.assigned_to)}</select></div></div>
    <div class="field"><label>Notes</label><textarea name="notes" placeholder="Ladder / crane needed, take drill & anchors, contact person at site…">${esc(x.notes || '')}</textarea></div>
    <label class="check"><input type="checkbox" name="done" ${x.done ? 'checked' : ''}> Done</label>
    <div class="foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('form', m).onsubmit = act(async e => { e.preventDefault(); const f = formData(e.target); t ? await put('/tasks/' + t.id, f) : await post(`/jobs/${jobId}/tasks`, f); closeModal(); toast('Saved'); done(); });
}
async function expenseForm(x, done, jobId) {
  const e0 = x || { date: today(), category: 'material', job_id: jobId };
  const jobs = await api('/jobs?status=open');
  if (e0.job_id && !jobs.some(j => j.id === e0.job_id)) jobs.unshift({ id: e0.job_id, job_no: e0.job_no || 'This job', title: e0.job_title || '' });
  const m = modal(`<h2>${x ? 'Edit' : 'Add'} expense</h2><form><div class="row">
    <div class="field"><label>Amount *</label><input name="amount" type="number" step="any" value="${esc(e0.amount ?? '')}" required></div>
    <div class="field"><label>Date</label><input name="date" type="date" value="${esc(e0.date)}"></div>
    <div class="field"><label>Category</label><select name="category">${opts(S.meta.expense_categories, e0.category)}</select></div></div>
    <div class="row"><div class="field"><label>Description</label><input name="description" value="${esc(e0.description || '')}" placeholder="10 sheets ACP, flex printing…"></div>
    <div class="field"><label>Vendor / paid to</label><input name="vendor" value="${esc(e0.vendor || '')}"></div></div>
    <div class="field"><label>For job (optional)</label><select name="job_id"><option value="">General / shop expense</option>${jobs.map(j => `<option value="${j.id}" ${j.id === e0.job_id ? 'selected' : ''}>${esc(j.job_no)} · ${esc(j.title)}</option>`).join('')}</select></div>
    <div class="foot">${x && isManager() ? '<button type="button" class="btn danger" id="dx" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('form', m).onsubmit = act(async e => { e.preventDefault(); const f = formData(e.target); x ? await put('/expenses/' + x.id, f) : await post('/expenses', f); closeModal(); toast('Expense saved'); done(); });
  if ($('#dx', m)) $('#dx', m).onclick = act(async () => { await del('/expenses/' + x.id); closeModal(); toast('Deleted'); done(); });
}

// ---------- board ----------
async function boardView() {
  setTitle('Work board', `<span class="small muted">Drag a card to move it to the next stage</span><button class="btn primary" id="nj">+ New job</button>`);
  $('#nj').onclick = () => jobForm();
  const jobs = await api('/jobs?status=open');
  const cols = S.meta.open_statuses;
  view().innerHTML = `<div class="board">${cols.map(s => {
    const js = jobs.filter(j => j.status === s);
    return `<div class="col" data-col="${s}"><h3><span>${pill(s)}</span><span class="muted">${js.length}</span></h3>
      ${js.map(j => `<div class="jcard" draggable="true" data-id="${j.id}" style="border-left-color:var(--s-${s})"><div class="t">${esc(j.title)}</div>
        <div class="m">${esc(j.job_no)} · ${esc(j.client_name || '')}</div>
        <div class="m">${j.due_date ? `Due ${fdate(j.due_date)}` : ''} ${j.overdue ? '<span class="tag late">Late</span>' : ''} ${j.priority === 'urgent' || j.priority === 'high' ? `<span class="tag ${j.priority}">${label(j.priority)}</span>` : ''}</div>
        <div class="m">${money(j.total)}${j.assigned_name ? ' · ' + esc(j.assigned_name) : ''}</div></div>`).join('')}</div>`;
  }).join('')}</div>`;
  let dragId = null, moved = false;
  $$('.jcard').forEach(c => {
    c.ondragstart = e => { dragId = c.dataset.id; moved = true; e.dataTransfer.setData('text/plain', dragId); };
    c.ondragend = () => setTimeout(() => { moved = false; }, 50);
    c.onclick = () => { if (!moved) location.hash = '#/job/' + c.dataset.id; };
  });
  $$('.col').forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('drop'); };
    col.ondragleave = () => col.classList.remove('drop');
    col.ondrop = act(async e => { e.preventDefault(); col.classList.remove('drop'); if (!dragId) return; await put('/jobs/' + dragId, { status: col.dataset.col }); toast('Moved to ' + label(col.dataset.col)); boardView(); });
  });
}

// ---------- schedule ----------
async function scheduleView() {
  setTitle('Schedule');
  const q = hashQuery();
  view().innerHTML = `<div class="card"><form class="inline" id="sf">
    <select name="range">${opts(['upcoming', 'today', 'week', 'overdue', 'all'], q.get('range') || 'upcoming', x => ({ upcoming: 'Pending (all dates)', today: 'Today', week: 'Next 7 days', overdue: 'Overdue', all: 'Everything incl. done' })[x])}</select>
    <select name="assigned_to"><option value="">Everyone</option>${S.meta.users.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
    </form></div><div id="sl"></div>`;
  const load = act(async () => {
    const f = formData($('#sf')), p = new URLSearchParams(), t = today();
    if (f.assigned_to) p.set('assigned_to', f.assigned_to);
    if (f.range !== 'all') p.set('done', '0');
    if (f.range === 'today') { p.set('from', t); p.set('to', t); }
    if (f.range === 'week') { p.set('from', t); p.set('to', addDays(t, 7)); }
    if (f.range === 'overdue') p.set('to', addDays(t, -1));
    const tasks = await api('/tasks?' + p);
    const groups = new Map();
    for (const x of tasks) { const k = x.date || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    $('#sl').innerHTML = tasks.length ? [...groups].map(([d, ts]) => `<div class="card"><h2 class="${d && d < t ? 'bad' : ''}">${d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }) : 'No date set'}${d === t ? ' · Today' : ''}</h2>
      <table><tbody>${ts.map(x => `<tr><td style="width:30px"><input type="checkbox" data-done="${x.id}" ${x.done ? 'checked' : ''} style="width:auto"></td><td class="nowrap" style="width:60px">${esc(x.time || '')}</td>
      <td><b>${esc(label(x.kind))}</b> · <a href="#/job/${x.job_id}">${esc(x.job_no)} ${esc(x.title)}</a><div class="small muted">${esc([x.client_name, x.client_phone, x.site_location].filter(Boolean).join(' · '))}</div>${x.notes ? `<div class="small">${esc(x.notes)}</div>` : ''}</td>
      <td>${esc(x.assigned_name || '')}</td><td>${pill(x.job_status)}</td></tr>`).join('')}</tbody></table></div>`).join('') : '<div class="card empty">Nothing scheduled. Open a job and use “+ Schedule” to plan site visits and installations.</div>';
    $$('[data-done]').forEach(b => { b.onchange = act(async () => { await put('/tasks/' + b.dataset.done, { done: b.checked }); toast(b.checked ? 'Marked done' : 'Reopened'); }); });
  });
  $('#sf').onchange = load; load();
}

// ---------- clients ----------
async function clientsView() {
  setTitle('Clients', `<button class="btn primary" id="nc">+ New client</button>`);
  $('#nc').onclick = () => clientForm(null, id => { location.hash = '#/client/' + id; });
  view().innerHTML = `<div class="card"><input id="cq" placeholder="Search name, company or phone…"></div><div class="card" id="cl"></div>`;
  const load = act(async () => {
    const cs = await api('/clients?q=' + encodeURIComponent($('#cq').value));
    $('#cl').innerHTML = cs.length ? `<div class="tbl-wrap"><table><thead><tr><th>Client</th><th>Phone</th><th class="num">Jobs</th><th class="num">Open</th><th>Last job</th><th class="num">Billed</th><th class="num">Balance</th></tr></thead><tbody>
      ${cs.map(c => `<tr class="click" data-c="${c.id}"><td><b>${esc(c.name)}</b><div class="small muted">${esc(c.company)}</div></td><td>${esc(c.phone)}</td><td class="num">${c.jobs}</td><td class="num">${c.open_jobs}</td><td>${fdate(c.last_job)}</td><td class="num">${money(c.billed)}</td><td class="num ${c.balance > 0.5 ? 'bad' : ''}">${money(c.balance)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No clients found.</div>';
    $$('[data-c]').forEach(tr => { tr.onclick = () => { location.hash = '#/client/' + tr.dataset.c; }; });
  });
  let t; $('#cq').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  load();
}
function clientForm(c, done) {
  const x = c || {};
  const m = modal(`<h2>${c ? 'Edit client' : 'New client'}</h2><form><div class="row">
    <div class="field"><label>Name *</label><input name="name" value="${esc(x.name || '')}" required></div>
    <div class="field"><label>Company / shop</label><input name="company" value="${esc(x.company || '')}"></div></div>
    <div class="row"><div class="field"><label>Phone</label><input name="phone" value="${esc(x.phone || '')}"></div>
    <div class="field"><label>Email</label><input name="email" type="email" value="${esc(x.email || '')}"></div>
    <div class="field"><label>GSTIN</label><input name="gstin" value="${esc(x.gstin || '')}"></div></div>
    <div class="field"><label>Address</label><textarea name="address">${esc(x.address || '')}</textarea></div>
    <div class="field"><label>Notes</label><textarea name="notes">${esc(x.notes || '')}</textarea></div>
    <div class="foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save</button></div></form>`);
  $('form', m).onsubmit = act(async e => { e.preventDefault(); const f = formData(e.target); let id = x.id; if (c) await put('/clients/' + c.id, f); else id = (await post('/clients', f)).id; closeModal(); toast('Client saved'); done(id); });
}
async function clientView(id) {
  const c = await api('/clients/' + id);
  setTitle(c.name, `<button class="btn" id="ec">✏️ Edit</button><button class="btn primary" id="nj">+ New job for client</button>`);
  $('#ec').onclick = () => clientForm(c, () => route());
  $('#nj').onclick = () => jobForm(null, { client_id: c.id });
  const live = c.jobs.filter(j => j.status !== 'cancelled');
  const bal = live.filter(j => !['enquiry', 'site_visit', 'quoted'].includes(j.status)).reduce((s, j) => s + j.balance, 0);
  view().innerHTML = `<div class="kpis"><div class="kpi"><div class="l">Jobs</div><div class="v">${c.jobs.length}</div></div><div class="kpi"><div class="l">Billed</div><div class="v">${money(live.reduce((s, j) => s + j.total, 0))}</div></div><div class="kpi"><div class="l">Paid</div><div class="v ok">${money(live.reduce((s, j) => s + j.paid, 0))}</div></div><div class="kpi"><div class="l">Balance</div><div class="v ${bal > 0.5 ? 'bad' : ''}">${money(bal)}</div></div></div>
    <div class="card"><div class="row"><div><label>Company</label>${esc(c.company || '—')}</div><div><label>Phone</label>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</div><div><label>Email</label>${esc(c.email || '—')}</div><div><label>GSTIN</label>${esc(c.gstin || '—')}</div></div>
    ${c.address ? `<p style="white-space:pre-wrap"><b>Address:</b> ${esc(c.address)}</p>` : ''}${c.notes ? `<p style="white-space:pre-wrap"><b>Notes:</b> ${esc(c.notes)}</p>` : ''}
    ${isManager() && !c.jobs.length ? '<button class="btn danger sm" id="dc">Delete client</button>' : ''}</div>
    <div class="card"><h2>Jobs</h2>${jobRows(c.jobs, { showClient: false })}</div>`;
  bindJobRows(view());
  if ($('#dc')) $('#dc').onclick = act(async () => { if (await confirmBox('Delete this client?')) { await del('/clients/' + c.id); location.hash = '#/clients'; } });
}

// ---------- payments & expenses lists ----------
function rangeForm(id, q) {
  const t = today(), m0 = t.slice(0, 8) + '01';
  return `<form class="inline" id="${id}"><label class="check">From <input type="date" name="from" value="${esc(q.get('from') || m0)}"></label><label class="check">To <input type="date" name="to" value="${esc(q.get('to') || t)}"></label>
    <button type="button" class="btn sm" data-r="month">This month</button><button type="button" class="btn sm" data-r="last">Last month</button><button type="button" class="btn sm" data-r="year">This year</button></form>`;
}
function bindRange(id, load) {
  const f = $('#' + id);
  f.onchange = load;
  $$('[data-r]', f).forEach(b => { b.onclick = () => {
    const d = new Date(), y = d.getFullYear(), mo = d.getMonth();
    const iso = x => new Date(x - x.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
    if (b.dataset.r === 'month') { f.from.value = iso(new Date(y, mo, 1)); f.to.value = iso(new Date(y, mo + 1, 0)); }
    if (b.dataset.r === 'last') { f.from.value = iso(new Date(y, mo - 1, 1)); f.to.value = iso(new Date(y, mo, 0)); }
    if (b.dataset.r === 'year') { f.from.value = `${y}-01-01`; f.to.value = `${y}-12-31`; }
    load();
  }; });
}
async function paymentsView() {
  setTitle('Payments received');
  view().innerHTML = `<div class="card">${rangeForm('pf', hashQuery())}</div><div class="card" id="pl"></div>`;
  const load = act(async () => {
    const f = formData($('#pf'));
    const ps = await api(`/payments?from=${f.from}&to=${f.to}`);
    const by = {}; ps.forEach(p => { by[p.mode] = (by[p.mode] || 0) + p.amount; });
    $('#pl').innerHTML = `<div class="small muted" style="margin-bottom:8px">${ps.length} payments · <b>${money(ps.reduce((s, p) => s + p.amount, 0))}</b> · ${Object.entries(by).map(([k, v]) => `${label(k)} ${money(v)}`).join(' · ')}</div>` +
      (ps.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Job</th><th>Client</th><th>Mode</th><th>Reference</th><th class="num">Amount</th></tr></thead><tbody>${ps.map(p => `<tr class="click" data-job="${p.job_id}"><td>${fdate(p.date)}</td><td>${esc(p.job_no)} <span class="small muted">${esc(p.title)}</span></td><td>${esc(p.client_name || '')}</td><td>${esc(label(p.mode))}</td><td>${esc(p.reference || p.notes || '')}</td><td class="num">${money(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No payments in this period.</div>');
    bindJobRows($('#pl'));
  });
  bindRange('pf', load); load();
}
async function expensesView() {
  setTitle('Expenses', `<button class="btn primary" id="ne">+ Add expense</button>`);
  view().innerHTML = `<div class="card">${rangeForm('ef', hashQuery())}</div><div class="card" id="el"></div>`;
  let list = [];
  const load = act(async () => {
    const f = formData($('#ef'));
    list = await api(`/expenses?from=${f.from}&to=${f.to}`);
    const by = {}; list.forEach(e => { by[e.category] = (by[e.category] || 0) + e.amount; });
    $('#el').innerHTML = `<div class="small muted" style="margin-bottom:8px">${list.length} expenses · <b>${money(list.reduce((s, e) => s + e.amount, 0))}</b> · ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${label(k)} ${money(v)}`).join(' · ')}</div>` +
      (list.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Vendor</th><th>Job</th><th class="num">Amount</th></tr></thead><tbody>${list.map(e => `<tr class="click" data-e="${e.id}"><td>${fdate(e.date)}</td><td>${esc(label(e.category))}</td><td>${esc(e.description)}</td><td>${esc(e.vendor)}</td><td>${e.job_no ? esc(e.job_no) : '<span class="muted">General</span>'}</td><td class="num">${money(e.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No expenses in this period.</div>');
    $$('[data-e]').forEach(tr => { tr.onclick = () => expenseForm(list.find(e => String(e.id) === tr.dataset.e), load); });
  });
  $('#ne').onclick = () => expenseForm(null, load);
  bindRange('ef', load); load();
}

// ---------- rate card ----------
async function ratesView() {
  setTitle('Rate card', isManager() ? `<button class="btn primary" id="nr">+ Add rate</button>` : '');
  S.rates = await api('/rates');
  view().innerHTML = `<div class="card"><p class="muted small" style="margin-top:0">Your standard prices. When adding items to a job, pick from this list to fill in the description, material and rate.</p>
    ${S.rates.length ? `<div class="tbl-wrap"><table><thead><tr><th>Name</th><th>Sign type</th><th>Material</th><th class="num">Rate</th><th>Per</th><th>Notes</th></tr></thead><tbody>${S.rates.map(r => `<tr class="${isManager() ? 'click' : ''}" data-r="${r.id}"><td><b>${esc(r.name)}</b></td><td>${esc(r.sign_type)}</td><td>${esc(r.material)}</td><td class="num">${money(r.rate)}</td><td>${RATE_LABEL[r.rate_type]}</td><td class="small">${esc(r.notes)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No rates yet.</div>'}</div>`;
  const form = r => {
    const x = r || { rate_type: 'sqft' };
    const m = modal(`<h2>${r ? 'Edit' : 'Add'} rate</h2><form><div class="field"><label>Name *</label><input name="name" value="${esc(x.name || '')}" required placeholder="e.g. Star flex printing with frame"></div>
      <div class="row"><div class="field"><label>Sign type</label><input name="sign_type" list="st2" value="${esc(x.sign_type || '')}"></div><div class="field"><label>Material</label><input name="material" value="${esc(x.material || '')}"></div></div>
      <div class="row"><div class="field"><label>Rate</label><input name="rate" type="number" step="any" value="${esc(x.rate ?? '')}"></div><div class="field"><label>Per</label><select name="rate_type">${opts(S.meta.rate_types, x.rate_type, y => RATE_LABEL[y])}</select></div></div>
      <div class="field"><label>Notes</label><input name="notes" value="${esc(x.notes || '')}"></div>
      <datalist id="st2">${(S.meta.settings.sign_types || []).map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      <div class="foot">${r ? '<button type="button" class="btn danger" id="dr" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save</button></div></form>`);
    $('form', m).onsubmit = act(async e => { e.preventDefault(); const f = formData(e.target); r ? await put('/rates/' + r.id, f) : await post('/rates', f); closeModal(); ratesView(); });
    if ($('#dr', m)) $('#dr', m).onclick = act(async () => { await del('/rates/' + r.id); closeModal(); ratesView(); });
  };
  if ($('#nr')) $('#nr').onclick = () => form();
  if (isManager()) $$('[data-r]').forEach(tr => { tr.onclick = () => form(S.rates.find(r => String(r.id) === tr.dataset.r)); });
}

// ---------- reports ----------
async function reportsView() {
  setTitle('Reports');
  const y = new Date().getFullYear();
  view().innerHTML = `<div class="card"><form class="inline" id="rf"><label class="check">From <input type="date" name="from" value="${y}-01-01"></label><label class="check">To <input type="date" name="to" value="${y}-12-31"></label>
    <button type="button" class="btn sm" data-r="month">This month</button><button type="button" class="btn sm" data-r="last">Last month</button><button type="button" class="btn sm" data-r="year">This year</button></form></div><div id="rv"></div>`;
  const load = act(async () => {
    const f = formData($('#rf'));
    const r = await api(`/reports?from=${f.from}&to=${f.to}`);
    const s = r.summary;
    const max = Math.max(1, ...r.monthly.map(m => Math.max(m.collected, m.expenses, m.completed_value)));
    const maxT = Math.max(1, ...r.by_sign_type.map(x => x.value));
    $('#rv').innerHTML = `<div class="kpis">
      <div class="kpi"><div class="l">Jobs booked</div><div class="v">${s.jobs_booked}</div><div class="small muted">${money(s.booked_value)}</div></div>
      <div class="kpi"><div class="l">Jobs completed</div><div class="v">${s.jobs_completed}</div><div class="small muted">${money(s.completed_value)} · ${num(s.sqft_completed)} sq.ft</div></div>
      <div class="kpi"><div class="l">Collected</div><div class="v ok">${money(s.collected)}</div></div>
      <div class="kpi"><div class="l">Expenses</div><div class="v">${money(s.expenses)}</div></div>
      <div class="kpi"><div class="l">Net cash</div><div class="v ${s.net_cash < 0 ? 'bad' : 'ok'}">${money(s.net_cash)}</div></div></div>
    <div class="card"><h2>Month by month</h2><div class="small muted"><span style="color:var(--brand-2)">■</span> Collected <span style="color:var(--accent)">■</span> Expenses</div>
      <div class="chart">${r.monthly.map(m => `<div class="c" title="${m.month}: collected ${money(m.collected)}, expenses ${money(m.expenses)}"><div class="b"><i style="height:${m.collected / max * 100}%"></i><i class="e" style="height:${m.expenses / max * 100}%"></i></div><span>${m.month.slice(5)}/${m.month.slice(2, 4)}</span></div>`).join('') || '<div class="empty" style="width:100%">No data in this period.</div>'}</div>
      <div class="tbl-wrap"><table><thead><tr><th>Month</th><th class="num">Jobs completed</th><th class="num">Sq.ft</th><th class="num">Completed value</th><th class="num">Collected</th><th class="num">Expenses</th><th class="num">Net cash</th></tr></thead><tbody>
      ${r.monthly.map(m => `<tr><td>${m.month}</td><td class="num">${m.jobs_completed}</td><td class="num">${num(m.sqft)}</td><td class="num">${money(m.completed_value)}</td><td class="num">${money(m.collected)}</td><td class="num">${money(m.expenses)}</td><td class="num ${m.net_cash < 0 ? 'bad' : ''}">${money(m.net_cash)}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="grid g2">
      <div class="card"><h2>Work by sign type (booked jobs)</h2>${r.by_sign_type.map(x => `<div style="margin-bottom:8px"><div class="inline"><b style="flex:1">${esc(x.sign_type)}</b><span class="small muted">${x.items} items · ${num(x.sqft)} sq.ft</span> <b>${money(x.value)}</b></div><div class="bar"><i style="width:${x.value / maxT * 100}%"></i></div></div>`).join('') || '<div class="empty">No data.</div>'}</div>
      <div class="card"><h2>Expenses by category</h2><table><tbody>${r.expenses_by_category.map(x => `<tr><td>${esc(label(x.category))}</td><td class="num">${money(x.amount)}</td></tr>`).join('') || '<tr><td class="muted">No expenses.</td></tr>'}</tbody></table>
        <h2 style="margin-top:16px">Payments by mode</h2><table><tbody>${r.payments_by_mode.map(x => `<tr><td>${x.mode === 'upi' ? 'UPI' : esc(label(x.mode))}</td><td class="num">${money(x.amount)}</td></tr>`).join('') || '<tr><td class="muted">No payments.</td></tr>'}</tbody></table></div>
    </div>
    <div class="card"><h2>Outstanding by client (all time)</h2>${r.outstanding.length ? `<table><thead><tr><th>Client</th><th>Phone</th><th class="num">Jobs</th><th class="num">Balance</th></tr></thead><tbody>${r.outstanding.map(o => `<tr ${o.client_id ? `class="click" onclick="location.hash='#/client/${o.client_id}'"` : ''}><td>${esc(o.client_name)}</td><td>${esc(o.client_phone)}</td><td class="num">${o.jobs}</td><td class="num bad">${money(o.balance)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="num">${money(r.outstanding.reduce((a, o) => a + o.balance, 0))}</td></tr></tfoot></table>` : '<div class="empty">Nothing outstanding. 🎉</div>'}</div>`;
  });
  bindRange('rf', load); load();
}

// ---------- Excel import / export (read & written in the browser with SheetJS) ----------
const IMPORT_FIELDS = [
  ['job_no', 'Job / order no.', /^(job|order|work|wo|sl|s\.?\s*no|sr|serial|ref|bill|invoice)\s*(no|number|#|id)?\.?$|^(job|order)\s*(no|number|id)|^no\.?$/i],
  ['date', 'Date (enquiry / order)', /^(order\s*|enquiry\s*|job\s*|booking\s*|received\s*)?date$|^dt$|date of order/i],
  ['client_name', 'Client name', /client|customer|party|name of (client|customer|party)|^name$|shop|firm/i],
  ['client_phone', 'Client phone', /phone|mobile|contact\s*(no|number)?|whatsapp|ph\.?\s*no|^mob/i],
  ['client_company', 'Client company / shop', /company|business|brand/i],
  ['client_address', 'Client address', /^address|client address|customer address/i],
  ['title', 'Work / job description', /work|job|description|particular|details|item|subject|title|requirement/i],
  ['sign_type', 'Sign type / category', /type|category|product|board/i],
  ['material', 'Material', /material|media|substrate|finish/i],
  ['size', 'Size (e.g. 10x4)', /^size|dimension|measurement|w\s*x\s*h/i],
  ['width', 'Width', /^width|^w$|^length|^l$/i],
  ['height', 'Height', /^height|^h$|^breadth|^b$/i],
  ['unit', 'Unit (ft / in / cm / mm / m)', /^unit|^uom/i],
  ['qty', 'Quantity', /^qty|quantity|nos|pcs|no\.? of/i],
  ['rate', 'Rate', /rate|price|per\s*sq|unit price/i],
  ['sqft', 'Area (sq.ft)', /sq\.?\s*f|sqft|area|square/i],
  ['amount', 'Amount / total', /amount|total|value|bill amt|net/i],
  ['paid', 'Paid / advance received', /advance|paid|received|payment|adv/i],
  ['balance', 'Balance due', /balance|due amount|pending amount|outstanding/i],
  ['status', 'Status', /status|stage|progress/i],
  ['due_date', 'Delivery / due date', /due|delivery|deadline|target|install(ation)?\s*date|completion/i],
  ['completed_date', 'Completed date', /completed|finished|done date|delivered on/i],
  ['site_location', 'Site / location', /site|location|place|area name|city|venue|where/i],
  ['assigned', 'Assigned staff', /assigned|staff|technician|fitter|team|handled|employee|by$/i],
  ['notes', 'Notes / remarks', /note|remark|comment|instruction/i],
];
function guessMapping(headers) {
  const mapping = {}, used = new Set();
  for (const [key, , re] of IMPORT_FIELDS) {
    const idx = headers.findIndex((h, i) => !used.has(i) && h && re.test(String(h).trim()));
    if (idx >= 0) { mapping[key] = idx; used.add(idx); }
  }
  return mapping;
}
const isoDate = d => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
function sheetFromRows(name, raw) {
  let hi = raw.findIndex((r, i) => i < 15 && r.filter(c => typeof c === 'string' && c.trim() && isNaN(Number(c))).length >= 2);
  if (hi < 0) hi = 0;
  const width = Math.max(0, ...raw.map(r => r.length));
  const headers = Array.from({ length: width }, (_, i) => String((raw[hi] || [])[i] ?? '').trim() || `Column ${i + 1}`);
  const rows = raw.slice(hi + 1).filter(r => r.some(c => c !== '' && c != null))
    .map(r => headers.map((_, i) => { const v = r[i]; return v instanceof Date ? isoDate(v) : typeof v === 'string' ? v.trim() : v ?? ''; }));
  return { name, headers, rows, mapping: guessMapping(headers) };
}
async function readWorkbook(file) {
  if (!window.XLSX) throw new Error('The Excel reader did not load (xlsx.full.min.js). Upload all the files again.');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheets = wb.SheetNames.filter(n => !(wb.Workbook?.Sheets || []).find(s => s.name === n && s.Hidden))
    .map(n => sheetFromRows(n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: true }).slice(0, 20000)))
    .filter(s => s.rows.length);
  if (!sheets.length) throw new Error('No rows found in that file');
  return { sheets, fields: IMPORT_FIELDS.map(([key, lbl]) => ({ key, label: lbl })) };
}
function addSheet(wb, name, cols, rows) {
  const data = [cols.map(c => c[0]), ...rows.map(r => cols.map(c => (typeof c[1] === 'function' ? c[1](r) : r[c[1]]) ?? ''))];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = cols.map(c => ({ wch: c[2] || 14 }));
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: cols.length - 1, r: Math.max(0, rows.length) } }) };
  XLSX.utils.book_append_sheet(wb, ws, name);
}
async function exportExcel() {
  const d = await api('/export'), L = x => label(x);
  const wb = XLSX.utils.book_new();
  addSheet(wb, 'Jobs', [['Job No', 'job_no', 15], ['Date', 'enquiry_date', 12], ['Client', 'client_name', 24], ['Phone', 'client_phone'], ['Work', 'title', 32], ['Type', 'job_type', 16],
    ['Site / Location', 'site_location', 22], ['Status', r => L(r.status)], ['Priority', r => L(r.priority), 10], ['Assigned', 'assigned_name'], ['Due Date', 'due_date', 12],
    ['Completed', 'completed_date', 12], ['Sq.ft', 'sqft', 9], ['Subtotal', 'subtotal', 12], ['Discount', 'discount', 10], ['GST %', 'gst_rate', 7], ['GST', 'gst', 10],
    ['Total', 'total', 12], ['Paid', 'paid', 12], ['Balance', 'balance', 12], ['Notes', 'notes', 30]], d.jobs);
  addSheet(wb, 'Job items', [['Job No', 'job_no', 15], ['Description', 'description', 32], ['Sign type', 'sign_type', 16], ['Material', 'material', 18], ['Width', 'width', 8],
    ['Height', 'height', 8], ['Unit', 'unit', 6], ['Qty', 'qty', 6], ['Sq.ft (total)', 'total_sqft', 11], ['Rate per', 'rate_type', 9], ['Rate', 'rate', 10], ['Amount', 'amount', 12]], d.items);
  addSheet(wb, 'Clients', ['name', 'company', 'phone', 'email', 'address', 'gstin', 'notes'].map(k => [L(k), k, k === 'address' || k === 'notes' ? 30 : 18]), d.clients);
  addSheet(wb, 'Payments', [['Date', 'date', 12], ['Job No', 'job_no', 15], ['Client', 'client_name', 22], ['Amount', 'amount', 12], ['Mode', r => L(r.mode), 9], ['Reference', 'reference', 16], ['Notes', 'notes', 24]], d.payments);
  addSheet(wb, 'Expenses', [['Date', 'date', 12], ['Category', r => L(r.category), 13], ['Description', 'description', 30], ['Vendor', 'vendor', 18], ['Job No', 'job_no', 15], ['Amount', 'amount', 12]], d.expenses);
  addSheet(wb, 'Schedule', [['Date', 'date', 12], ['Time', 'time', 7], ['Task', r => L(r.kind), 13], ['Job No', 'job_no', 15], ['Site', 'site_location', 22], ['Assigned', 'assigned_name'], ['Done', r => (r.done ? 'Yes' : 'No'), 6], ['Notes', 'notes', 30]], d.tasks);
  XLSX.writeFile(wb, `signage-${today()}.xlsx`);
}
function templateExcel() {
  const h = ['Job No', 'Date', 'Client', 'Phone', 'Work', 'Type', 'Material', 'Size', 'Qty', 'Rate', 'Amount', 'Advance', 'Status', 'Due Date', 'Site', 'Remarks'];
  const ws = XLSX.utils.aoa_to_sheet([h, ['SG-001', '05/12/2026', 'Sample Traders', '9876543210', 'Shop front board', 'ACP board', 'ACP + 3D acrylic letters', '12x3', 1, 450, 16200, 8000, 'Production', '15/12/2026', 'MG Road', 'Night lit'],
    ['SG-001', '', '', '', 'Side flex', 'Flex board', 'Star flex', '6x4', 2, 28, 1344]]);
  ws['!cols'] = h.map(x => ({ wch: Math.max(10, x.length + 4) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Jobs');
  XLSX.writeFile(wb, 'signage-import-template.xlsx');
}
async function excelView() {
  setTitle('Excel import / export');
  view().innerHTML = `<div class="grid g2">
    <div class="card"><h2>Export everything to Excel</h2><p class="muted">One workbook with sheets for Jobs, Job items, Clients, Payments, Expenses and Schedule. Good for backups, your accountant, or working in Excel.</p>
      <button class="btn primary" id="ex">⬇️ Download Excel (.xlsx)</button></div>
    <div class="card"><h2>Import from your Excel sheet</h2><p class="muted">Bring in your existing signage register: any column layout works. You choose which column is the client, work, size, rate, amount, advance and so on. Rows with the same job number become one job with several items.</p>
      <div class="inline"><input type="file" id="xf" accept=".xlsx,.xls,.xlsm,.csv,.ods,.txt" style="width:auto"><button class="btn sm" id="tpl">Download sample template</button></div>
      <p class="small muted">Works with .xlsx, .xls, .csv and .ods. From OneDrive / Excel online: File › Save a copy / Download.</p></div></div>
    <div id="imp"></div>`;
  $('#ex').onclick = act(exportExcel);
  $('#tpl').onclick = act(templateExcel);
  $('#xf').onchange = act(async e => {
    const file = e.target.files[0]; if (!file) return;
    $('#imp').innerHTML = '<div class="card empty">Reading file…</div>';
    try { mappingUi(await readWorkbook(file)); } catch (err) { $('#imp').innerHTML = ''; throw err; }
  });
}
function mappingUi(data) {
  let sheet = data.sheets[0];
  const render = () => {
    const col = k => sheet.mapping[k];
    $('#imp').innerHTML = `<div class="card"><h2>Match your columns</h2>
      ${data.sheets.length > 1 ? `<div class="field"><label>Sheet</label><select id="shs" style="width:auto">${data.sheets.map((s, i) => `<option value="${i}" ${s === sheet ? 'selected' : ''}>${esc(s.name)} (${s.rows.length} rows)</option>`).join('')}</select></div>` : `<p class="muted">Sheet “${esc(sheet.name)}” · ${sheet.rows.length} rows</p>`}
      <p class="small muted">We guessed the matches from your headings. Check each one; leave “— not in my sheet —” for anything you don't have.</p>
      <div class="tbl-wrap"><table class="map-tbl"><thead><tr><th>Field</th><th>Your column</th><th>First rows</th></tr></thead><tbody>
      ${data.fields.map(f => `<tr><td><b>${esc(f.label)}</b></td><td><select data-f="${f.key}"><option value="">— not in my sheet —</option>${sheet.headers.map((h, i) => `<option value="${i}" ${col(f.key) === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td>
        <td class="small muted">${col(f.key) !== undefined ? sheet.rows.slice(0, 3).map(r => esc(String(r[col(f.key)] ?? ''))).filter(Boolean).join(' · ') : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <h3 style="margin-top:14px">For rows that don't say</h3>
      <div class="row"><div class="field"><label>Status when blank</label><select id="dst">${opts(S.meta.statuses, 'completed')}</select></div>
        <div class="field"><label>GST % to add on top</label><input id="dgst" type="number" step="any" value="0"><div class="small muted">Use 0 if your amounts already include GST.</div></div>
        <div class="field"><label>Size unit when blank</label><select id="dun">${opts(S.meta.units, S.meta.settings.default_unit, x => x)}</select></div></div>
      <div class="inline"><button class="btn primary" id="go">Import ${sheet.rows.length} rows</button><span class="small muted">Rows whose job number already exists are skipped, so importing the same file twice is safe.</span></div></div>`;
    if ($('#shs')) $('#shs').onchange = e => { sheet = data.sheets[+e.target.value]; render(); };
    $$('[data-f]').forEach(s => { s.onchange = () => { if (s.value === '') delete sheet.mapping[s.dataset.f]; else sheet.mapping[s.dataset.f] = +s.value; render(); }; });
    $('#go').onclick = act(async () => {
      if (sheet.mapping.client_name === undefined && sheet.mapping.title === undefined) throw new Error('Match at least the client or the work column');
      $('#go').disabled = true;
      const defaults = { status: $('#dst').value, gst_rate: $('#dgst').value, unit: $('#dun').value };
      const r = { jobs: 0, items: 0, clients: 0, payments: 0, skipped: 0, duplicates: 0, errors: [] };
      // send in chunks so big registers stay under the host's upload limit; never split one job number across chunks
      const jn = sheet.mapping.job_no;
      for (let i = 0; i < sheet.rows.length;) {
        let j = Math.min(i + 300, sheet.rows.length);
        while (jn !== undefined && j < sheet.rows.length && String(sheet.rows[j][jn] ?? '') !== '' && String(sheet.rows[j][jn]) === String(sheet.rows[j - 1][jn])) j++;
        $('#go').textContent = `Importing… ${i}/${sheet.rows.length}`;
        const part = await post('/import/commit', { rows: sheet.rows.slice(i, j), mapping: sheet.mapping, defaults });
        for (const k of ['jobs', 'items', 'clients', 'payments', 'skipped', 'duplicates']) r[k] += part[k];
        r.errors.push(...part.errors.map(x => x.replace(/^Row (\d+)/, (_, n) => 'Row ' + (Number(n) + i))));
        i = j;
      }
      $('#imp').innerHTML = `<div class="card"><h2>Import finished ✅</h2><p>${r.jobs} jobs (${r.items} items), ${r.clients} new clients, ${r.payments} payments imported. ${r.duplicates ? `${r.duplicates} rows skipped because the job number already exists.` : ''} ${r.skipped ? `${r.skipped} empty rows skipped.` : ''}</p>
        ${r.errors.length ? `<details><summary class="bad">${r.errors.length} rows had problems</summary><ul>${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}<a class="btn primary" href="#/jobs">See jobs</a></div>`;
      S.rates = null;
    });
  };
  render();
}

// ---------- settings ----------
async function settingsView() {
  setTitle('Settings');
  const s = S.meta.settings;
  view().innerHTML = `
  ${isAdmin() ? `<div class="card"><h2>Business details</h2><form id="sf">
    <div class="row"><div class="field"><label>Business name</label><input name="company_name" value="${esc(s.company_name)}"></div><div class="field"><label>Phone</label><input name="phone" value="${esc(s.phone)}"></div><div class="field"><label>Email</label><input name="email" value="${esc(s.email)}"></div><div class="field"><label>GSTIN</label><input name="gstin" value="${esc(s.gstin)}"></div></div>
    <div class="field"><label>Address</label><textarea name="address">${esc(s.address)}</textarea></div>
    <div class="row"><div class="field"><label>Currency symbol</label><input name="currency" value="${esc(s.currency)}"></div><div class="field"><label>Default GST %</label><input name="gst_rate" type="number" step="any" value="${esc(s.gst_rate)}"></div><div class="field"><label>Job number prefix</label><input name="job_prefix" value="${esc(s.job_prefix)}"></div><div class="field"><label>Default size unit</label><select name="default_unit">${opts(S.meta.units, s.default_unit, x => x)}</select></div></div>
    <div class="row"><div class="field"><label>Bank / UPI details (printed on invoices)</label><textarea name="bank_details">${esc(s.bank_details)}</textarea></div><div class="field"><label>Terms (printed on quotations)</label><textarea name="quote_terms">${esc(s.quote_terms)}</textarea></div></div>
    <div class="field"><label>Sign types (one per line)</label><textarea name="sign_types" style="min-height:140px">${esc((s.sign_types || []).join('\n'))}</textarea></div>
    <button class="btn primary">Save settings</button></form></div>` : ''}
  ${isManager() ? `<div class="card"><div class="inline"><h2 style="flex:1">Staff &amp; logins</h2>${isAdmin() ? '<button class="btn sm primary" id="nu">+ Add user</button>' : ''}</div><div id="ul"></div>
    <p class="small muted">Admin: everything. Manager: everything except settings and logins. Staff: jobs, clients, schedule and expenses; cannot see reports, payments list or delete records.</p></div>` : ''}
  <div class="card"><h2>My password</h2><form id="pw" class="row"><div><label>Current password</label><input type="password" name="current" required></div><div><label>New password</label><input type="password" name="password" minlength="6" required></div><div style="align-self:end"><button class="btn">Change password</button></div></form></div>`;
  if ($('#sf')) $('#sf').onsubmit = act(async e => { e.preventDefault(); await put('/settings', formData(e.target)); await refreshMeta(); toast('Settings saved'); shell(); route(); });
  $('#pw').onsubmit = act(async e => { e.preventDefault(); await post('/password', formData(e.target)); e.target.reset(); toast('Password changed'); });
  if (!isManager()) return;
  const users = await api('/users');
  $('#ul').innerHTML = `<table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Phone</th><th></th></tr></thead><tbody>${users.map(u => `<tr class="${isAdmin() ? 'click' : ''}" data-u="${u.id}"><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(label(u.role))}</td><td>${esc(u.phone)}</td><td>${u.active ? '' : '<span class="tag">Disabled</span>'}</td></tr>`).join('')}</tbody></table>`;
  const uform = u => {
    const x = u || { role: 'staff', active: 1 };
    const m = modal(`<h2>${u ? 'Edit user' : 'Add user'}</h2><form><div class="row"><div class="field"><label>Name *</label><input name="name" value="${esc(x.name || '')}" required></div>
      <div class="field"><label>Username *</label><input name="username" value="${esc(x.username || '')}" ${u ? 'disabled' : 'required'}></div></div>
      <div class="row"><div class="field"><label>Role</label><select name="role">${opts(S.meta.roles, x.role)}</select></div><div class="field"><label>Phone</label><input name="phone" value="${esc(x.phone || '')}"></div></div>
      <div class="field"><label>${u ? 'New password (leave blank to keep)' : 'Password *'}</label><input name="password" type="password" ${u ? '' : 'required minlength="6"'}></div>
      ${u ? `<label class="check"><input type="checkbox" name="active" ${x.active ? 'checked' : ''}> Active (untick to block sign-in)</label>` : ''}
      <div class="foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary">Save</button></div></form>`);
    $('form', m).onsubmit = act(async e => { e.preventDefault(); const f = formData(e.target); u ? await put('/users/' + u.id, f) : await post('/users', f); closeModal(); await refreshMeta(); toast('Saved'); settingsView(); });
  };
  if ($('#nu')) $('#nu').onclick = () => uform();
  if (isAdmin()) $$('[data-u]').forEach(tr => { tr.onclick = () => uform(users.find(u => String(u.id) === tr.dataset.u)); });
}

// ---------- printable documents ----------
async function printView(id, type) {
  const j = await api('/jobs/' + id);
  const s = S.meta.settings;
  const TITLES = { quotation: 'Quotation', invoice: s.gstin ? 'Tax Invoice' : 'Invoice', workorder: 'Work Order', receipt: 'Payment Receipt' };
  setTitle(`${TITLES[type] || 'Document'} · ${j.job_no}`, `<a class="btn" href="#/job/${j.id}">← Back to job</a><button class="btn primary" onclick="window.print()">🖨️ Print / Save PDF</button>`);
  const prices = type !== 'workorder';
  const c = j.client || {};
  const lastPay = j.payments[j.payments.length - 1];
  const body = type === 'receipt' ? (lastPay ? `<p style="font-size:16px">Received with thanks from <b>${esc(c.name || '')}</b> the sum of <b>${money(lastPay.amount)}</b> by ${esc(label(lastPay.mode))}${lastPay.reference ? ' (ref ' + esc(lastPay.reference) + ')' : ''} on ${fdate(lastPay.date)} towards job <b>${esc(j.job_no)}</b> — ${esc(j.title)}.</p>
      <table class="totals" style="width:auto;margin-left:auto"><tr><td>Job total</td><td class="num">${money(j.total)}</td></tr><tr><td>Total paid to date</td><td class="num">${money(j.paid)}</td></tr><tr><td><b>Balance</b></td><td class="num"><b>${money(j.balance)}</b></td></tr></table>` : '<p>No payments recorded yet.</p>') : `
    <table><thead><tr><th>#</th><th>Description</th><th>Size</th><th class="num">Qty</th><th class="num">Sq.ft</th>${prices ? '<th class="num">Rate</th><th class="num">Amount</th>' : ''}</tr></thead><tbody>
    ${j.items.map((it, i) => `<tr><td>${i + 1}</td><td><b>${esc(it.description)}</b><div class="small muted">${esc([it.sign_type, it.material].filter(Boolean).join(' · '))}</div></td><td class="nowrap">${it.width && it.height ? `${num(it.width)} × ${num(it.height)} ${esc(it.unit)}` : ''}</td><td class="num">${num(it.qty)}</td><td class="num">${it.total_sqft ? num(it.total_sqft) : ''}</td>${prices ? `<td class="num">${money(it.rate)}<div class="small muted">${RATE_LABEL[it.rate_type]}</div></td><td class="num">${money(it.amount)}</td>` : ''}</tr>`).join('')}</tbody></table>
    ${prices ? `<table class="totals" style="width:auto;margin:10px 0 0 auto"><tr><td>Subtotal</td><td class="num">${money(j.subtotal)}</td></tr>${j.discount ? `<tr><td>Discount</td><td class="num">− ${money(j.discount)}</td></tr>` : ''}
      ${j.gst_rate ? `<tr><td>CGST ${num(j.gst_rate / 2)}%</td><td class="num">${money(j.gst / 2)}</td></tr><tr><td>SGST ${num(j.gst_rate / 2)}%</td><td class="num">${money(j.gst / 2)}</td></tr>` : ''}
      <tr><td><b>Total</b></td><td class="num"><b>${money(j.total)}</b></td></tr>${type === 'invoice' ? `<tr><td>Paid</td><td class="num">${money(j.paid)}</td></tr><tr><td><b>Balance due</b></td><td class="num"><b>${money(j.balance)}</b></td></tr>` : ''}</table>` : ''}
    ${type === 'workorder' ? `<p><b>Due:</b> ${fdate(j.due_date) || '—'} · <b>Assigned:</b> ${esc(j.assigned_name || '—')}</p>${j.notes ? `<p style="white-space:pre-wrap"><b>Instructions:</b> ${esc(j.notes)}</p>` : ''}
      ${j.tasks.length ? `<h3>Schedule</h3><ul>${j.tasks.map(t => `<li>${fdate(t.date)} ${esc(t.time || '')} — ${esc(label(t.kind))} ${esc(t.assigned_name ? '(' + t.assigned_name + ')' : '')} ${esc(t.notes || '')}</li>`).join('')}</ul>` : ''}` : ''}
    ${type === 'quotation' && s.quote_terms ? `<h3 style="margin-top:20px">Terms</h3><div class="terms">${esc(s.quote_terms)}</div>` : ''}
    ${type === 'invoice' && s.bank_details ? `<h3 style="margin-top:20px">Payment details</h3><div class="terms">${esc(s.bank_details)}</div>` : ''}`;
  view().innerHTML = `<div class="doc"><div class="dh"><div><div class="co">${esc(s.company_name)}</div><div class="small" style="white-space:pre-wrap">${esc(s.address)}</div><div class="small">${esc([s.phone, s.email].filter(Boolean).join(' · '))}</div>${s.gstin ? `<div class="small">GSTIN: ${esc(s.gstin)}</div>` : ''}</div>
    <div><div class="dt">${esc(TITLES[type] || '')}</div><div class="small right">No. <b>${esc(j.job_no)}${type === 'receipt' && lastPay ? '/R' + lastPay.id : ''}</b><br>Date: ${fdate(type === 'receipt' && lastPay ? lastPay.date : today())}</div></div></div>
    <div class="row" style="margin-bottom:14px"><div><label>${type === 'workorder' ? 'Client' : 'To'}</label><b>${esc(c.name || '')}</b>${c.company ? '<br>' + esc(c.company) : ''}<div class="small" style="white-space:pre-wrap">${esc(c.address || '')}</div>${c.phone ? `<div class="small">${esc(c.phone)}</div>` : ''}${c.gstin ? `<div class="small">GSTIN: ${esc(c.gstin)}</div>` : ''}</div>
      <div><label>Work</label><b>${esc(j.title)}</b>${j.site_location ? `<div class="small">Site: ${esc(j.site_location)}</div>` : ''}</div></div>
    ${body}
    <div class="sign"><div class="small muted">${type === 'quotation' ? 'Accepted by client' : type === 'workorder' ? 'Completed by' : ''}</div><div class="small">For <b>${esc(s.company_name)}</b><br><br><br>Authorised signatory</div></div></div>`;
}

window.closeModal = closeModal;
boot();
