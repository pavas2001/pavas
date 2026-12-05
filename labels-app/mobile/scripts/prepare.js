// Builds www/index.html for the Android app: the one-file label app, with a small bridge in front of it
// that hands printing to the app's native PixberryPrinter plugin (Bluetooth, USB and Android print).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..', '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-labels-html.js')], { stdio: 'inherit' });
const html = fs.readFileSync(path.join(root, 'labels-app', 'pixberry-labels.html'), 'utf8');
const bridge = `<script>
// Pixberry Labels Android bridge: window.PixberryNative → native PixberryPrinter plugin.
(function () {
  var C = window.Capacitor; if (!C) return;
  var P = C.registerPlugin ? C.registerPlugin('PixberryPrinter') : C.Plugins.PixberryPrinter;
  window.PixberryNative = {
    platform: 'android',
    listPrinters: function () { return P.listPrinters().then(function (r) { return r.printers || []; }); },
    sendBytes: function (o) { return P.sendBytes(o); },
    printImage: function (o) { return P.printImage(o); }
  };
})();
</script>`;
fs.mkdirSync(path.join(__dirname, '..', 'www'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'www', 'index.html'), html.replace('<head>', '<head>\n' + bridge));
console.log('Wrote labels-app/mobile/www/index.html');
