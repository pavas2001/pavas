'use strict';
// Table QR scanner (/scan). Opens the back camera and reads QR codes with the browser's own
// BarcodeDetector where it exists (Chrome on Android), else with jsQR (/js/jsqr.min.js, loaded
// only when needed: iPhone Safari, Firefox). Only PomCaff table codes (/menu?c=…&k=…) are
// opened, always on this site, so a strange QR code cannot send diners somewhere else.
(async () => {
  const { $, esc, me, header, footer } = PC;
  header('scan'); footer();
  me().then(r => { if (r.spinMinOrder) document.querySelectorAll('.min-order').forEach(e => e.textContent = '₹' + r.spinMinOrder); }).catch(() => {});

  const video = $('#scan-video'), box = $('#scan-box'), msg = $('#scan-msg');
  const say = (html, kind = '') => { msg.hidden = !html; msg.className = 'msg ' + kind; msg.innerHTML = html; };
  let stream = null, detector = null, jsQR = null, busy = false, timer = 0, facing = 'environment', torchOn = false, lastBad = '';

  /** A PomCaff table link → the same link on this site; anything else → null. */
  function tableLink(text) {
    let u;
    try { u = new URL(String(text).trim(), location.origin); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || !/^\/menu(\.html)?\/?$/.test(u.pathname)) return null;
    const c = u.searchParams.get('c'), k = u.searchParams.get('k'), t = u.searchParams.get('t');
    if (!/^\d{1,9}$/.test(c || '') || !/^[a-f0-9]{6,64}$/i.test(k || '')) return null;
    const q = new URLSearchParams({ c });
    if (t) q.set('t', t.slice(0, 20));
    q.set('k', k);
    return { href: '/menu?' + q, table: t };
  }

  function found(text) {
    const link = tableLink(text);
    if (link) {
      stop();
      if (navigator.vibrate) navigator.vibrate(60);
      box.classList.add('hit');
      say(`<b>Got it!</b> Opening the menu${link.table ? ' for table ' + esc(link.table) : ''}…`, 'ok');
      location.href = link.href;
      return true;
    }
    if (text !== lastBad) {
      lastBad = text;
      say('<b>This is not a PomCaff table code.</b> Look for the QR code with the PomCaff badge on your table, or ask the café staff.', 'err');
    }
    return false;
  }

  async function makeDetector() {
    if ('BarcodeDetector' in window) {
      try {
        const formats = await BarcodeDetector.getSupportedFormats();
        if (formats.includes('qr_code')) return new BarcodeDetector({ formats: ['qr_code'] });
      } catch {}
    }
    return null;
  }
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    return new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = '/js/jsqr.min.js'; s.onload = () => ok(window.jsQR); s.onerror = () => bad(new Error('Could not load the QR reader. Check your internet and try again.'));
      document.head.appendChild(s);
    });
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  /** Read QR text from a video frame or an image, or '' when there is none. */
  async function read(src, w, h) {
    if (detector) {
      try { const codes = await detector.detect(src); return codes[0]?.rawValue || ''; } catch { detector = null; }
    }
    jsQR = jsQR || await loadJsQR();
    const scale = Math.min(1, 800 / Math.max(w, h));
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || '';
  }

  async function tick() {
    if (!stream) return;
    if (!busy && video.readyState >= 2 && video.videoWidth) {
      busy = true;
      try { const text = await read(video, video.videoWidth, video.videoHeight); if (text && found(text)) return; }
      catch (e) { say(esc(e.message), 'err'); }
      busy = false;
    }
    timer = setTimeout(tick, 180);
  }

  async function start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      say('<b>The camera only works on the secure (https) site.</b> Use <i>Scan from a photo</i>, or open your phone\'s camera app and point it at the code.', 'err');
      return;
    }
    stop();
    say('');
    $('#scan-start').disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e) {
      $('#scan-start').disabled = false;
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      say(denied
        ? '<b>Camera access is blocked.</b> Allow the camera for this site in your browser settings (the lock or camera icon next to the address), then tap <i>Open camera</i> again. Or use <i>Scan from a photo</i>.'
        : '<b>No camera found.</b> Use <i>Scan from a photo</i>, or open this page on your phone.', 'err');
      return;
    }
    detector = detector || await makeDetector();
    video.srcObject = stream;
    await video.play().catch(() => {});
    box.classList.add('live'); box.classList.remove('hit');
    $('#scan-start').disabled = false;
    $('#scan-start').innerHTML = 'Restart camera';
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    $('#scan-torch').hidden = !caps.torch; torchOn = false; $('#scan-torch').textContent = 'Torch on';
    navigator.mediaDevices.enumerateDevices().then(d => { $('#scan-flip').hidden = d.filter(x => x.kind === 'videoinput').length < 2; }).catch(() => {});
    say('Hold the QR code inside the frame…');
    busy = false; tick();
  }

  function stop() {
    clearTimeout(timer);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; video.srcObject = null;
    box.classList.remove('live');
  }

  $('#scan-start').onclick = start;
  $('#scan-flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; start(); };
  $('#scan-torch').onclick = async () => {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    try { torchOn = !torchOn; await track.applyConstraints({ advanced: [{ torch: torchOn }] }); $('#scan-torch').textContent = torchOn ? 'Torch off' : 'Torch on'; } catch { torchOn = false; }
  };
  $('#scan-file').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    say('Reading the photo…');
    try {
      const bmp = await createImageBitmap(file);
      detector = detector || await makeDetector();
      const text = await read(bmp, bmp.width, bmp.height);
      if (!text) say('<b>No QR code found in that photo.</b> Take it closer, with the whole code in view and in focus.', 'err');
      else { lastBad = ''; found(text); }
    } catch { say('<b>Could not open that photo.</b> Try another one.', 'err'); }
  };
  // Free the camera when the page is hidden; open it again when the diner comes back.
  document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stop(); box.dataset.resume = '1'; } else if (!document.hidden && box.dataset.resume) { delete box.dataset.resume; start(); } });
  window.addEventListener('pagehide', stop);

  // Open the camera straight away if the diner already allowed it before.
  try {
    const p = await navigator.permissions?.query({ name: 'camera' });
    if (p && p.state === 'granted') start();
  } catch {}
})();
