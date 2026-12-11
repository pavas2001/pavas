'use strict';
// Login with an email address + a one-time code sent by email (Brevo). The page's <body> says data-role="customer|owner".
// A diner with a new email gets an account here (we ask their name with the code).
// Café owners are added by the website admin, so an unknown owner email is refused.
(async () => {
  const { $, esc, api, me } = PC;
  const role = document.body.dataset.role;
  const params = new URLSearchParams(location.search);
  const next = params.get('next');
  const home = role === 'owner' ? '/partner/dashboard' : (next && next.startsWith('/') && !next.startsWith('//') ? next : '/wallet');

  const { user } = await me();
  if (user && user.role === role) { location.replace(home); return; }

  const step1 = $('#step1'), step2 = $('#step2'), msg = $('#msg');
  const say = (text, kind = 'err') => { msg.hidden = !text; msg.className = 'msg ' + kind; msg.innerHTML = text; };
  let email = '', isNew = false, timer;
  const nameField = $('#name-field');
  // The email box; an out-of-date cached page may still have the old mobile box instead.
  const emailBox = () => $('#email') || $('#phone') || { value: '', focus() {} };

  async function sendCode() {
    const btn = $('button[type=submit]', step1);
    btn.disabled = true; say('');
    try {
      const out = await api('/auth/otp', { body: { email: emailBox().value, role } });
      email = out.email; isNew = !!out.isNew;
      if (nameField) nameField.hidden = !isNew;
      $('#verify-label').textContent = isNew ? 'Verify & create account' : 'Verify & log in';
      step1.hidden = true; step2.hidden = false;
      $('#sent-to').textContent = email;
      if (out.testMode) say(`<span>Test mode: email codes are not switched on yet, so here is your code</span><b>${esc(out.testCode)}</b>`, 'test');
      else say(`We emailed a 6-digit code to ${esc(email)}. Check your inbox (and the spam folder).`, 'ok');
      $('#code').value = ''; (isNew ? $('#name') : $('#code')).focus();
      startResend();
    } catch (e) {
      say(esc(e.message) + (e.status === 404 && role === 'owner' ? ' <a class="link-btn" href="/#contact">Contact us</a>' : ''));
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
  $('#change').addEventListener('click', () => { step2.hidden = true; step1.hidden = false; say(''); emailBox().focus(); });
  $('#code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6 && (!isNew || $('#name').value.trim())) step2.requestSubmit(); });

  step2.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', step2);
    btn.disabled = true;
    try {
      const name = isNew ? $('#name').value.trim() : '';
      if (isNew && !name) throw new Error('Please tell us your name.');
      const out = await api('/auth/verify', { body: { email, role, code: $('#code').value, name } });
      say(out.created ? 'Welcome to PomCaff! Taking you in…' : 'Logged in. Taking you in…', 'ok');
      location.href = home;
    } catch (err) { say(esc(err.message)); btn.disabled = false; }
  });
})();
