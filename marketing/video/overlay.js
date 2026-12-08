// Injected into the top page: captions, a fake cursor, click ripples, full-screen cards and a phone stage.
(() => {
  if (window.top !== window) return;
  const LOGO = (s, bg = '#fff', fg = '#2556e0') => `<svg width="${s}" height="${s}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/><path d="M21 47V31c0-6 4-10 10-10h13" fill="none" stroke="${fg}" stroke-width="10" stroke-linecap="round"/></svg>`;
  const css = `
  :host{all:initial}
  *{box-sizing:border-box;font-family:Inter,"Plus Jakarta Sans",system-ui,sans-serif}
  .cap{position:fixed;left:28px;bottom:26px;display:flex;gap:14px;align-items:center;padding:14px 22px 14px 14px;border-radius:18px;
    background:rgba(11,22,44,.92);color:#fff;box-shadow:0 18px 50px -12px rgba(5,12,30,.55),0 0 0 1px rgba(147,171,247,.18) inset;
    backdrop-filter:blur(10px);transform:translateY(30px);opacity:0;transition:transform .5s cubic-bezier(.2,.9,.3,1.2),opacity .35s;max-width:640px;z-index:5}
  .cap.on{transform:none;opacity:1}
  .cap .n{flex:none;width:46px;height:46px;border-radius:13px;background:linear-gradient(135deg,#2556e0,#5b82f0);display:grid;place-items:center;font-weight:800;font-size:18px;letter-spacing:-.02em}
  .cap .t{font-weight:800;font-size:21px;letter-spacing:-.02em;line-height:1.15}
  .cap .s{font-size:14.5px;color:#b8c8f2;margin-top:3px;line-height:1.35}
  .cap .bar{position:absolute;left:14px;right:14px;bottom:6px;height:3px;border-radius:3px;background:rgba(147,171,247,.15);overflow:hidden}
  .cap .bar i{display:block;height:100%;width:0;background:#93abf7;border-radius:3px}
  .brand{position:fixed;right:22px;bottom:22px;display:flex;gap:8px;align-items:center;padding:7px 12px 7px 7px;border-radius:12px;background:rgba(11,22,44,.82);color:#fff;font-weight:700;font-size:13px;opacity:0;transition:opacity .4s;z-index:4}
  .brand.on{opacity:1}
  .cur{position:fixed;left:0;top:0;width:26px;height:26px;z-index:20;transition:transform .7s cubic-bezier(.45,.05,.25,1);filter:drop-shadow(0 3px 5px rgba(0,0,0,.35));opacity:0}
  .cur.on{opacity:1}
  .rip{position:fixed;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;border:3px solid #2556e0;background:rgba(37,86,224,.18);z-index:19;animation:rip .6s ease-out forwards;pointer-events:none}
  @keyframes rip{from{transform:scale(.2);opacity:1}to{transform:scale(1.5);opacity:0}}
  .key{position:fixed;top:24px;left:50%;transform:translate(-50%,-20px);opacity:0;padding:10px 18px;border-radius:12px;background:rgba(11,22,44,.92);color:#fff;font-weight:800;font-size:20px;transition:.35s;z-index:6;display:flex;gap:8px}
  .key.on{opacity:1;transform:translate(-50%,0)}
  .key kbd{font:inherit;background:#2556e0;border-radius:8px;padding:2px 10px}
  .card{position:fixed;inset:0;z-index:30;display:grid;place-items:center;opacity:0;transition:opacity .6s;pointer-events:none;
    background:radial-gradient(1200px 700px at 80% -10%,#2a4fc4 0%,transparent 60%),radial-gradient(900px 600px at -10% 110%,#1b3b9e 0%,transparent 60%),#0b1630;color:#fff}
  .card.on{opacity:1}
  .card .in{text-align:center}
  .card .in>*{opacity:0;transform:translateY(24px);transition:opacity .7s,transform .8s cubic-bezier(.2,.9,.3,1.1)}
  .card.on .in>*{opacity:1;transform:none}
  .card.on .in>*:nth-child(2){transition-delay:.15s}.card.on .in>*:nth-child(3){transition-delay:.3s}.card.on .in>*:nth-child(4){transition-delay:.45s}.card.on .in>*:nth-child(5){transition-delay:.6s}.card.on .in>*:nth-child(6){transition-delay:.75s}
  .card h1{font-size:74px;margin:22px 0 6px;letter-spacing:-.04em;font-weight:900}
  .card h1 b{color:#93abf7}
  .card p{font-size:24px;color:#c4d2f7;margin:6px 0}
  .card .chips{display:flex;gap:10px;justify-content:center;margin-top:26px;flex-wrap:wrap;max-width:900px}
  .card .chips span{padding:9px 16px;border-radius:999px;background:rgba(147,171,247,.14);border:1px solid rgba(147,171,247,.3);font-weight:700;font-size:16px}
  .card .cta{display:inline-block;margin-top:30px;padding:16px 30px;border-radius:16px;background:#fff;color:#0e1a33;font-weight:900;font-size:26px}
  .card .small{font-size:17px;color:#93abf7;margin-top:22px}
  .glow{position:absolute;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,rgba(147,171,247,.25),transparent 65%);animation:fl 6s ease-in-out infinite alternate}
  @keyframes fl{to{transform:translate(60px,-40px) scale(1.15)}}
  `;
  const host = document.createElement('div');
  host.id = '__ovhost';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${css}</style>
    <div class="brand" id="brand">${LOGO(24)}<span>PIXBN Plus</span></div>
    <div class="cap" id="cap"><div class="n" id="cn"></div><div><div class="t" id="ct"></div><div class="s" id="cs"></div></div><div class="bar"><i id="cb"></i></div></div>
    <div class="key" id="key"></div>
    <div class="card" id="card"></div>
    <svg class="cur" id="cur" viewBox="0 0 26 26"><path d="M4 2l17 10.5-7.4 1.6 4.3 8.2-3.3 1.7-4.3-8.2L4.6 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  const add = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
  const boot = () => { if (!document.body) return setTimeout(boot, 5); add(); new MutationObserver(add).observe(document.documentElement, { childList: true }); };
  boot();
  const $ = (id) => root.getElementById(id);
  let cx = 640, cy = 400;
  window.__ov = {
    cap(n, t, s, dur) {
      const c = $('cap'); c.classList.remove('on');
      setTimeout(() => { $('cn').textContent = n; $('ct').textContent = t; $('cs').textContent = s || ''; const b = $('cb'); b.style.transition = 'none'; b.style.width = '0';
        c.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => { b.style.transition = `width ${dur || 8}s linear`; b.style.width = '100%'; })); }, c.classList.contains('on') ? 260 : 0);
    },
    capOff() { $('cap').classList.remove('on'); },
    brand(on) { $('brand').classList.toggle('on', on); },
    cursor(x, y, ms = 700) { const c = $('cur'); c.classList.add('on'); c.style.transitionDuration = ms + 'ms'; c.style.transform = `translate(${x - 4}px,${y - 2}px)`; cx = x; cy = y; },
    hideCursor() { $('cur').classList.remove('on'); },
    ripple(x, y) { const r = document.createElement('div'); r.className = 'rip'; r.style.left = x + 'px'; r.style.top = y + 'px'; root.appendChild(r); setTimeout(() => r.remove(), 700); },
    key(html) { const k = $('key'); if (!html) return k.classList.remove('on'); k.innerHTML = html; k.classList.add('on'); },
    card(kind) {
      const c = $('card');
      if (!kind) { c.classList.remove('on'); return; }
      c.innerHTML = kind === 'intro'
        ? `<div class="glow" style="left:10%;top:10%"></div><div class="in"><div>${LOGO(110)}</div><h1>PIXBN <b>Plus</b></h1><p>The complete café &amp; restaurant software, start to finish</p>
           <div class="chips"><span>Billing &amp; POS</span><span>Kitchen screen</span><span>QR table ordering</span><span>UPI payments</span><span>Stock &amp; recipes</span><span>Reports</span></div>
           <div class="small">A full walkthrough · real app · demo café</div></div>`
        : `<div class="glow" style="right:8%;bottom:8%"></div><div class="in"><div>${LOGO(96)}</div><h1>Run your café on <b>PIXBN Plus</b></h1><p>Billing · Kitchen · QR orders · Stock · Reports · Works offline</p>
           <div class="cta">Book a free demo · +91 92076 08672</div><div class="small">pixberry.in · 14-day free trial · Windows, Android &amp; any browser</div></div>`;
      requestAnimationFrame(() => requestAnimationFrame(() => c.classList.add('on')));
    },
    // the guest's phone, shown full screen over the back office
    stage(url) {
      let s = document.getElementById('__stage');
      if (!url) { if (s) { s.style.opacity = '0'; setTimeout(() => s.remove(), 600); } return; }
      s = document.createElement('div'); s.id = '__stage';
      s.style.cssText = 'position:fixed;inset:0;z-index:2147483640;opacity:0;transition:opacity .6s;display:flex;align-items:center;justify-content:center;gap:70px;font-family:Inter,system-ui,sans-serif;' +
        'background:radial-gradient(900px 600px at 85% 0%,#2a4fc4 0%,transparent 60%),radial-gradient(800px 500px at 0% 100%,#1b3b9e 0%,transparent 60%),#0b1630';
      s.innerHTML = `<div style="color:#fff;max-width:430px"><div style="display:inline-block;padding:7px 14px;border-radius:999px;background:rgba(147,171,247,.16);border:1px solid rgba(147,171,247,.35);font-weight:700;font-size:14px;color:#c4d2f7">Guest's phone · Table T2</div>
        <h2 style="font-size:44px;line-height:1.05;letter-spacing:-.03em;margin:16px 0 12px;font-weight:900" id="__sh">Guests scan the table QR and order</h2>
        <p style="font-size:19px;color:#c4d2f7;line-height:1.45;margin:0" id="__sp">No app to install. The menu opens in the phone's browser, with photos, prices and veg / non-veg marks.</p></div>
        <div style="width:376px;height:700px;border-radius:46px;background:#05070d;padding:10px;box-shadow:0 40px 90px -20px rgba(0,0,0,.7),0 0 0 2px #2b3550 inset;position:relative">
          
          <iframe id="__phone" src="${url}" style="width:356px;height:680px;border:0;border-radius:37px;background:#fff;display:block"></iframe></div>`;
      document.documentElement.appendChild(s);
      requestAnimationFrame(() => requestAnimationFrame(() => (s.style.opacity = '1')));
    },
    stageText(h, p) { const a = document.getElementById('__sh'), b = document.getElementById('__sp'); if (!a) return;
      for (const e of [a, b]) { e.style.transition = 'opacity .3s'; e.style.opacity = '0'; }
      setTimeout(() => { a.textContent = h; b.textContent = p; a.style.opacity = '1'; b.style.opacity = '1'; }, 320); },
  };
})();
