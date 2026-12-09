'use strict';
// Sign-up and login with a mobile number + one-time code. The page's <body> says which:
// data-role="customer|owner" data-mode="signup|login".
(async () => {
  const { $, esc, api, me } = PC;
  const role = document.body.dataset.role, mode = document.body.dataset.mode;
  const params = new URLSearchParams(location.search);
  const next = params.get('next');
  const home = role === 'owner' ? '/partner/dashboard' : (next && next.startsWith('/') && !next.startsWith('//') ? next : '/wallet');

  const { user } = await me();
  if (user && user.role === role) { location.replace(home); return; }

  const step1 = $('#step1'), step2 = $('#step2'), msg = $('#msg');
  const say = (text, kind = 'err') => { msg.hidden = !text; msg.className = 'msg ' + kind; msg.innerHTML = text; };
  let phone = '', timer;

  function details() {
    if (mode !== 'signup') return {};
    const d = { name: $('#name').value.trim() };
    if (role === 'owner') d.cafe = { name: $('#cafe-name').value.trim(), type: $('#cafe-type').value, area: $('#cafe-area').value.trim(), city: $('#cafe-city').value.trim() };
    return d;
  }

  async function sendCode() {
    const btn = $('button[type=submit]', step1);
    btn.disabled = true; say('');
    try {
      const d = details();
      if (mode === 'signup' && !d.name) throw new Error('Please tell us your name.');
      if (role === 'owner' && mode === 'signup' && (!d.cafe.name || !d.cafe.type)) throw new Error('Please fill in your café name and type.');
      const out = await api('/auth/otp', { body: { phone: $('#phone').value, role, mode } });
      phone = out.phone;
      step1.hidden = true; step2.hidden = false;
      $('#sent-to').textContent = phone;
      if (out.testMode) say(`<span>Test mode: WhatsApp codes are not switched on yet, so here is your code</span><b>${esc(out.testCode)}</b>`, 'test');
      else if (out.channel === 'whatsapp') say(`We sent a 6-digit code to your WhatsApp on ${esc(phone)}.`, 'ok');
      else say(`We sent a 6-digit code by SMS to ${esc(phone)}.`, 'ok');
      $('#code').value = ''; $('#code').focus();
      startResend();
    } catch (e) {
      say(esc(e.message) + (e.status === 404 ? ` <a class="link-btn" href="${role === 'owner' ? '/partner/signup' : '/signup'}${location.search}">Sign up</a>` :
        e.status === 409 ? ` <a class="link-btn" href="${role === 'owner' ? '/partner/login' : '/login'}${location.search}">Log in</a>` : ''));
    } finally { btn.disabled = false; }
  }

  function startResend() {
    const r = $('#resend'); let left = 30;
    r.disabled = true; clearInterval(timer);
    timer = setInterval(() => { left--; r.textContent = left > 0 ? `Resend code in ${left}s` : 'Resend code'; if (left <= 0) { r.disabled = false; clearInterval(timer); } }, 1000);
    r.textContent = `Resend code in ${left}s`;
  }

  step1.addEventListener('submit', e => { e.preventDefault(); sendCode(); });
  $('#resend').addEventListener('click', () => { step1.hidden = false; step2.hidden = true; sendCode(); });
  $('#change').addEventListener('click', () => { step2.hidden = true; step1.hidden = false; say(''); $('#phone').focus(); });
  $('#code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6) step2.requestSubmit(); });

  step2.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', step2);
    btn.disabled = true;
    try {
      await api('/auth/verify', { body: { phone, role, mode, code: $('#code').value, ...details() } });
      say(mode === 'signup' ? 'Account created. Taking you in…' : 'Logged in. Taking you in…', 'ok');
      location.href = home;
    } catch (err) { say(esc(err.message)); btn.disabled = false; }
  });
})();
