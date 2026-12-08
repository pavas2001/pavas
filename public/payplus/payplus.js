// Pixberry PayPlus — counter screen: speaks every payment aloud and shows today's takings.
import { esc, $, toast, store, money, fmtTime } from '/assets/lib.js';
import { session, api, loadMe, renderLogin, connectEvents, can } from '/assets/staff.js';
import { announce, unlockAudio, audioReady, chime, voices } from '/payplus/speak.js';

const COLORS = { upi: '#2fd27a', card: '#4f8cff', wallet: '#b06bff', netbanking: '#11b5e4', cash: '#ffb547', other: '#8aa397' };
const LANG_NAMES = { en: 'English', hi: 'हिन्दी', ml: 'മലയാളം' };
const S = {
  tab: store.get('pb.pp.tab', 'live'), data: null, setup: null, devices: [], live: true, latest: null, newKey: null,
  voice: store.get('pb.pp.voice', true), sound: store.get('pb.pp.sound', true), lang: store.get('pb.pp.lang', null),
};
const lang = () => S.lang || S.data?.settings.language || 'en';

async function start() {
  if (!session.token) return renderLogin($('#login'), 'PayPlus · payment announcements', start);
  try { await loadMe(); } catch { return renderLogin($('#login'), 'PayPlus · payment announcements', start); }
  if (!can('payments.take') && !can('reports.view')) { document.body.innerHTML = '<div class="empty" style="margin:40px">PayPlus needs the "Take payments" or "Reports" permission. Ask a manager.</div>'; return; }
  $('#app').hidden = false;
  $('#hint').hidden = false;
  addEventListener('pointerdown', () => { unlockAudio(); $('#hint').hidden = true; }, { once: true });
  keepAwake();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(); load(); } });
  document.addEventListener('payplus-voices', () => S.tab === 'live' || render());
  connectEvents((type, data) => {
    if (type === 'payplus.payment') onPayment(data.event);
    else if (type === 'payplus.updated' || type === 'order.updated') load();
  }, ok => { S.live = ok; drawTools(); if (ok) load(); });
  setInterval(load, 60000); // safety refresh
  await load();
  if (S.tab === 'setup') await loadSetup();
  render();
}

let wakeLock = null;
async function keepAwake() {
  try {
    const K = window.Capacitor?.Plugins?.KeepAwake;
    if (K) { await K.keepAwake(); return; }
    if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
  } catch { /* tried again when the page is shown */ }
}

async function load() {
  try {
    S.data = await api('GET', '/payplus/feed');
    if (!S.latest) S.latest = S.data.events[0] || null;
    render();
  } catch (e) { toast(e.message, 'bad'); }
}
async function loadSetup() {
  try {
    if (can('settings.manage')) S.setup = await api('GET', '/payplus/settings');
    S.devices = await api('GET', '/payplus/devices');
  } catch (e) { toast(e.message, 'bad'); }
}

function onPayment(e) {
  if (S.data?.settings.enabled !== false) announce(e, { lang: lang(), voice: S.voice, sound: S.sound });
  if (!audioReady() && (S.voice || S.sound)) $('#hint').hidden = false;
  S.latest = e;
  if (S.data && !S.data.events.some(x => x.id === e.id)) {
    S.data.events.unshift(e);
    if (!e.test) { S.data.totals.amount += e.amount; S.data.totals.count++; S.data.totals.by_method[e.method] = (S.data.totals.by_method[e.method] || 0) + e.amount; }
  }
  if (S.tab === 'live') { render(); const h = $('.hero'); if (h) { h.classList.remove('flash'); void h.offsetWidth; h.classList.add('flash'); } }
  setTimeout(load, 1500); // pick up server totals (and the bill number once it's applied)
}

function drawTools() {
  if (!S.data) return;
  $('#tools').innerHTML = `<span title="${S.live ? 'Live' : 'Reconnecting…'}"><span class="dot ${S.live ? '' : 'off'}"></span></span>
    <button class="tool" data-a="voice" aria-pressed="${S.voice}">${S.voice ? '🔊 Voice on' : '🔈 Voice off'}</button>
    <button class="tool" data-a="sound" aria-pressed="${S.sound}">${S.sound ? 'Chime on' : 'Chime off'}</button>
    <button class="tool" data-a="test">Test</button>
    <a class="tool" href="/admin">Back office</a>`;
}

function render() {
  if (!S.data) return;
  document.documentElement.lang = lang();
  const tabs = [['live', 'Live'], ['setup', 'Setup']];
  $('#nav').innerHTML = tabs.map(([k, n]) => `<button data-a="tab" data-v="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  drawTools();
  $('#main').innerHTML = S.tab === 'setup' ? setupTab() : liveTab();
  drawDialog();
}

const methodTile = m => `<span class="m" style="background:${COLORS[m] || COLORS.other}">${esc((m || 'other').slice(0, 4).toUpperCase())}</span>`;
function who(e) { return S.data.settings.show_payer && e.payer ? esc(e.payer) : ''; }

function liveTab() {
  const d = S.data, e = S.latest, t = d.totals;
  const hero = e ? `<section class="hero" aria-live="polite">
      <span class="pill ${e.test ? 'test' : ''}">${e.test ? 'TEST' : 'RECEIVED'}</span>
      <span class="amt">${money(e.amount)}</span>
      <span class="sub"><b>${esc(e.method_label)}</b>${who(e) ? ` · from <b>${who(e)}</b>` : ''}${e.order_number ? ` · bill #${e.order_number}` : ''} · ${fmtTime(e.created_at)}</span>
    </section>` : `<section class="hero"><span class="wait">Waiting for payments…<br><small>Each one is announced here as it arrives.</small></span></section>`;
  const methods = Object.entries(t.by_method).sort((a, b) => b[1] - a[1]);
  const split = t.amount ? `<div class="split">${methods.map(([m, a]) => `<i style="width:${a / t.amount * 100}%;background:${COLORS[m] || COLORS.other}"></i>`).join('')}</div>
      <div class="legend">${methods.map(([m, a]) => `<span><i style="background:${COLORS[m] || COLORS.other}"></i>${esc(m.toUpperCase())} ${money(a)}</span>`).join('')}</div>` : '';
  const today = `<div class="today">
      <div class="stat wide"><small>Received today</small><b>${money(t.amount)}</b>${split}</div>
      <div class="stat"><small>Payments</small><b>${t.count}</b></div>
      <div class="stat"><small>QR payments not on a bill</small><b style="${t.unapplied ? 'color:var(--x-warn)' : ''}">${t.unapplied}</b></div>
    </div>`;
  const rows = d.events.length ? d.events.map(ev => `<div class="row ${ev.test ? 'test' : ''}">${methodTile(ev.method)}
      <span><b>${money(ev.amount)}</b><small>${ev.test ? 'Test announcement' : ev.source === 'pos' ? `POS${ev.order_number ? ` · bill #${ev.order_number}` : ''}` : `${esc(ev.provider || 'Gateway')}${ev.order_number ? ` · bill #${ev.order_number}` : ' · not on a bill yet'}`}${who(ev) ? ` · ${who(ev)}` : ''}</small></span>
      <span class="r">${fmtTime(ev.created_at)}
        ${ev.source === 'gateway' && !ev.order_id && can('payments.take') ? `<button class="act ghost" data-a="apply" data-id="${ev.id}">Add to bill</button>` : ''}
        <button class="act ghost" data-a="replay" data-id="${ev.id}" aria-label="Say it again">↻ Say again</button></span></div>`).join('')
    : '<div class="empty">No payments yet today.</div>';
  return `<div class="live"><div style="display:grid;gap:16px">${hero}${today}</div>
    <div style="display:grid;gap:8px"><div class="sec">Today</div><div class="feed">${rows}</div></div></div>`;
}

function setupTab() {
  const v = voices(), cur = lang();
  let h = `<div class="sec">This screen</div><div class="card">
    <div class="item"><span><b>Voice language on this screen</b><small>${v.hi && v.ml ? 'All languages have a voice here.' : `No ${[!v.hi && 'Hindi', !v.ml && 'Malayalam'].filter(Boolean).join(' or ')} voice on this device: it will speak English instead. Install the voice in the device's text-to-speech settings.`}</small></span>
      <span class="chips"><button data-a="lang" data-v="" aria-pressed="${!S.lang}">Default</button>${Object.entries(LANG_NAMES).map(([k, n]) => `<button data-a="lang" data-v="${k}" aria-pressed="${S.lang === k}">${n}</button>`).join('')}</span></div>
    <div class="item"><span><b>Say a test payment</b><small>Check the volume. Every PayPlus screen, phone and soundbox in this branch will hear it. Tests aren't counted in the totals.</small></span><button class="act" data-a="test">Say ₹250 now</button></div>
    <div class="item"><span><b>Using: ${LANG_NAMES[cur]}</b><small>Voice ${S.voice ? 'on' : 'off'} · chime ${S.sound ? 'on' : 'off'}</small></span></div>
  </div>`;
  const st = S.setup;
  if (st) {
    const c = st.settings;
    h += `<div class="sec">Announcements · all screens and soundboxes</div><div class="card">
      <div class="item"><span><b>PayPlus announcements</b><small>Turn off to keep recording payments silently</small></span><button class="sw" role="switch" aria-label="Announcements" aria-checked="${c.enabled}" data-a="set" data-k="enabled"></button></div>
      <div class="item"><span><b>Default language</b><small>For soundboxes and screens without their own choice</small></span><span class="chips">${st.languages.map(k => `<button data-a="deflang" data-v="${k}" aria-pressed="${c.language === k}">${LANG_NAMES[k]}</button>`).join('')}</span></div>
      <div class="item"><span><b>Announce POS payments by</b><small>Payments taken on the POS with these methods are spoken</small></span><span class="chips">${['upi', 'card', 'wallet', 'cash'].map(m => `<button data-a="posm" data-v="${m}" aria-pressed="${c.announce_pos.includes(m)}">${m.toUpperCase()}</button>`).join('')}</span></div>
      <div class="item"><span><b>Announce gateway payments</b><small>UPI QR and online payments from the gateways below</small></span><button class="sw" role="switch" aria-label="Gateway payments" aria-checked="${c.announce_gateway}" data-a="set" data-k="announce_gateway"></button></div>
      <div class="item"><span><b>Show the payer's first name</b><small>Only a first name and a masked UPI ID are ever kept</small></span><button class="sw" role="switch" aria-label="Show payer" aria-checked="${c.show_payer}" data-a="set" data-k="show_payer"></button></div>
      <div class="item"><span><b>Don't announce below (₹)</b><small>0 announces everything</small></span><input class="inp" type="number" min="0" step="1" inputmode="decimal" id="minamt" value="${c.min_amount / 100}" style="width:110px"></div>
    </div>
    <div class="sec">Payment gateways</div><div class="card">${Object.entries(st.gateways).map(([p, g]) => `<div class="item"><span><b>${{ razorpay: 'Razorpay', cashfree: 'Cashfree', generic: 'Other (PayPlus webhook)' }[p]}</b>
        <small>${g.enabled ? 'On' : 'Off'}${g.from_env ? ' · secret set on the server' : ''}. In the gateway's dashboard add a webhook to this address${p === 'razorpay' ? ' for <b>payment.captured</b>' : p === 'cashfree' ? ' for <b>payment success</b>' : ''}:</small>
        <code class="url">${esc(st.webhook_urls[p])}</code></span>
        <div class="gw">${g.from_env ? '' : `<input class="inp" type="password" autocomplete="off" placeholder="${g.has_secret ? 'Secret saved · type to replace' : p === 'cashfree' ? 'Client secret' : 'Webhook secret'}" data-secret="${p}"><button class="act ghost" data-a="savesecret" data-v="${p}">Save</button>`}
        <span>${g.has_secret ? '' : '<small>Save the secret first</small>'}</span><button class="sw" role="switch" aria-label="${p} on" aria-checked="${g.enabled}" data-a="gw" data-v="${p}" ${g.has_secret ? '' : 'disabled'}></button></div></div>`).join('')}
    </div>`;
  }
  if (S.data.can_devices) {
    h += `<div class="sec">Soundboxes</div><div class="card">
      <div class="item"><span><b>Pair a soundbox</b><small>You'll get a key to type into the soundbox during setup. It's shown once.</small></span><span class="chips"><input class="inp" id="boxname" placeholder="Name, e.g. Counter" maxlength="60"><button class="act" data-a="pair">Pair</button></span></div>
      ${S.devices.map(d => `<div class="item"><span><b>${esc(d.name || 'Soundbox')}</b><small>${d.offline ? '<span style="color:var(--x-bad)">Offline</span>' : 'Online'}${d.rssi != null ? ` · Wi-Fi ${d.rssi} dBm` : ''}${d.firmware ? ` · v${esc(d.firmware)}` : ''}</small></span>
        <span class="chips"><select class="inp" data-a="boxlang" data-id="${d.id}" aria-label="Language"><option value="">Default language</option>${Object.entries(LANG_NAMES).map(([k, n]) => `<option value="${k}" ${d.language === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input class="inp" type="range" min="0" max="100" step="5" value="${d.volume}" data-a="boxvol" data-id="${d.id}" aria-label="Volume" style="width:120px">
        <button class="act danger" data-a="unpair" data-id="${d.id}">Remove</button></span></div>`).join('') || '<div class="item"><small>No soundboxes paired yet.</small></div>'}
    </div>`;
  }
  if (!st && !S.data.can_devices) h += '<p style="color:var(--x-mut)">A manager can change gateways and soundboxes here.</p>';
  return h;
}

function drawDialog() {
  const o = $('#overlay');
  if (S.newKey) {
    o.innerHTML = `<div class="mask"><div class="dlg"><h2>Soundbox paired</h2><p style="margin:0;color:var(--x-mut)">Type this key into the soundbox's setup (<code>key …</code> over USB). It is shown only once.</p>
      <div class="key" id="keytxt">${esc(S.newKey)}</div><div class="chips"><button class="act ghost" data-a="copykey">Copy</button><button class="act ok" data-a="closekey">Done</button></div></div></div>`;
  } else if (S.applying) {
    const e = S.data.events.find(x => x.id === S.applying);
    o.innerHTML = `<div class="mask"><form class="dlg" id="applyf"><h2>Add ${e ? money(e.amount) : 'payment'} to a bill</h2>
      <label>Bill number <input class="inp" id="billno" inputmode="numeric" required autofocus style="width:100%"></label>
      <div class="chips"><button type="button" class="act ghost" data-a="closeapply">Cancel</button><button class="act ok">Add to bill</button></div></form></div>`;
    $('#billno')?.focus();
  } else o.innerHTML = '';
}

async function act(fn) { try { await fn(); } catch (e) { toast(e.message, 'bad'); } }
async function saveSettings(patch) { await act(async () => { await api('PUT', '/payplus/settings', patch); await loadSetup(); await load(); }); }

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
  const a = b.dataset.a;
  if (a === 'tab') { S.tab = b.dataset.v; store.set('pb.pp.tab', S.tab); if (S.tab === 'setup') await loadSetup(); render(); }
  else if (a === 'voice') { S.voice = !S.voice; store.set('pb.pp.voice', S.voice); unlockAudio(); render(); }
  else if (a === 'sound') { S.sound = !S.sound; store.set('pb.pp.sound', S.sound); if (S.sound) chime(); render(); }
  else if (a === 'test') { unlockAudio(); await act(() => api('POST', '/payplus/test', { amount: 250, method: 'upi' })); }
  else if (a === 'replay') { unlockAudio(); const ev = S.data.events.find(x => x.id === Number(b.dataset.id)); if (ev) announce(ev, { lang: lang(), voice: true, sound: S.sound }); }
  else if (a === 'lang') { S.lang = b.dataset.v || null; store.set('pb.pp.lang', S.lang); render(); }
  else if (a === 'deflang') await saveSettings({ language: b.dataset.v });
  else if (a === 'set') await saveSettings({ [b.dataset.k]: !S.setup.settings[b.dataset.k] });
  else if (a === 'posm') { const cur = new Set(S.setup.settings.announce_pos); cur.has(b.dataset.v) ? cur.delete(b.dataset.v) : cur.add(b.dataset.v); await saveSettings({ announce_pos: [...cur] }); }
  else if (a === 'savesecret') {
    const v = document.querySelector(`[data-secret="${b.dataset.v}"]`).value.trim();
    if (!v) return toast('Paste the secret first', 'bad');
    await act(async () => { await api('PUT', `/payplus/gateways/${b.dataset.v}`, { secret: v }); toast('Secret saved', 'ok'); await loadSetup(); render(); });
  }
  else if (a === 'gw') await act(async () => { await api('PUT', `/payplus/gateways/${b.dataset.v}`, { enabled: b.getAttribute('aria-checked') !== 'true' }); await loadSetup(); render(); });
  else if (a === 'pair') await act(async () => { const r = await api('POST', '/payplus/devices', { name: $('#boxname').value }); S.newKey = r.key; await loadSetup(); render(); });
  else if (a === 'unpair') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to remove'; return; }
    await act(async () => { await api('DELETE', `/payplus/devices/${b.dataset.id}`); await loadSetup(); render(); });
  }
  else if (a === 'copykey') { try { await navigator.clipboard.writeText(S.newKey); toast('Key copied', 'ok'); } catch { toast('Select the key and copy it'); } }
  else if (a === 'closekey') { S.newKey = null; drawDialog(); }
  else if (a === 'apply') { S.applying = Number(b.dataset.id); drawDialog(); }
  else if (a === 'closeapply') { S.applying = null; drawDialog(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'applyf') return;
  e.preventDefault();
  await act(async () => {
    const r = await api('POST', `/payplus/events/${S.applying}/apply`, { order_number: Number($('#billno').value) });
    toast(`Added to bill #${r.order.number}${r.order.status === 'paid' ? ' · bill paid' : ` · ${money(r.order.balance)} still due`}`, 'ok');
    S.applying = null; drawDialog(); await load();
  });
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'minamt') await saveSettings({ min_amount: Number(t.value) || 0 });
  else if (t.dataset.a === 'boxlang') await act(() => api('PUT', `/payplus/devices/${t.dataset.id}`, { language: t.value || null }));
  else if (t.dataset.a === 'boxvol') await act(() => api('PUT', `/payplus/devices/${t.dataset.id}`, { volume: Number(t.value) }));
});

start();
