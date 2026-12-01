/* SIGNBAY app helper, loaded by every project page.
 * Inside the Android app it:
 *  - turns file downloads (PDFs, backups) into "saved to Documents/SIGNBAY" plus the Android share sheet
 *    (WhatsApp, Gmail, Drive, …), because an app's web view cannot download files by itself;
 *  - replaces window.print(), which Android web views do not support;
 *  - adds a Home button that goes back to the SIGNBAY project list.
 * In a normal browser it does nothing except the Home button.
 */
(function () {
  'use strict';
  var cap = window.Capacitor;
  var NATIVE = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  var root = document.documentElement;
  root.classList.add('signbay-app');
  if (NATIVE) root.classList.add('signbay-native');

  var css = document.createElement('style');
  css.textContent =
    '.signbay-native #btnPrint,.signbay-native [data-signbay-print]{display:none!important}' +
    '.signbay-home{display:inline-flex;align-items:center;gap:6px;border:1px solid #3a414c;background:#2b313a;color:#fff;border-radius:7px;padding:6px 10px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none;line-height:1.3}' +
    '.signbay-home.float{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;box-shadow:0 4px 16px rgba(0,0,0,.3)}' +
    '#signbay-toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:10000;background:#1a1e24;color:#fff;border-left:4px solid #f1920e;border-radius:8px;padding:10px 14px;max-width:calc(100vw - 32px);font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3)}';
  (document.head || root).appendChild(css);

  function toast(msg) {
    var t = document.getElementById('signbay-toast');
    if (!t) { t = document.createElement('div'); t.id = 'signbay-toast'; document.body.appendChild(t); }
    t.textContent = msg;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.remove(); }, 4000);
  }

  /* ---- Home button */
  var home = /\/projects\//.test(location.pathname) ? '../index.html' : null;
  function addHome() {
    if (!home || document.querySelector('.signbay-home')) return;
    var b = document.createElement('a');
    b.className = 'signbay-home';
    b.href = home;
    b.title = 'Back to SIGNBAY projects';
    b.textContent = '⌂ Home';
    var bar = document.querySelector('[data-signbay-home], .topbar, header');
    if (bar) bar.insertBefore(b, bar.firstChild); else { b.classList.add('float'); document.body.appendChild(b); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addHome); else addHome();

  if (!NATIVE) return;
  var Filesystem = cap.Plugins.Filesystem;
  var Share = cap.Plugins.Share;

  /* ---- Files: save a copy in Documents/SIGNBAY, then open the share sheet */
  function toBase64(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { rej(r.error); };
      r.readAsDataURL(blob);
    });
  }
  async function saveFile(name, blob) {
    name = String(name || 'file').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'file';
    var data = await toBase64(blob);
    var kept = false;
    try {
      await Filesystem.writeFile({ path: 'SIGNBAY/' + name, data: data, directory: 'DOCUMENTS', recursive: true });
      kept = true;
    } catch (e) { console.warn('Could not save to Documents', e); }
    var tmp = await Filesystem.writeFile({ path: name, data: data, directory: 'CACHE' });
    toast(kept ? 'Saved to Documents/SIGNBAY/' + name : 'Ready to send ' + name);
    try { await Share.share({ title: name, files: [tmp.uri], dialogTitle: 'Send or save ' + name }); }
    catch (e) { /* closed the share sheet */ }
  }
  window.SignbayApp = { native: true, saveFile: saveFile, toast: toast };

  function handleDownload(a) {
    var href = a.href, name = a.getAttribute('download') || 'file';
    fetch(href).then(function (r) { return r.blob(); })
      .then(function (b) { return saveFile(name, b); })
      .catch(function (e) { toast('Could not save the file: ' + (e && e.message || e)); });
  }
  var isDownload = function (a) { return a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:)/.test(a.href || ''); };

  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isDownload(this)) return handleDownload(this);
    return click.apply(this, arguments);
  };
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a');
    if (isDownload(a)) { ev.preventDefault(); handleDownload(a); }
  }, true);

  /* ---- Printing is not available in an Android web view */
  window.print = function () { toast('Printing is not available in the app. Use "Save as PDF", then print the PDF.'); };
})();
