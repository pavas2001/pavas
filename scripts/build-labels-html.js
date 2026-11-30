// Builds labels-app/pixberry-labels.html: the one-file Pixberry Labels app with the Inter font embedded.
// Usage: node scripts/build-labels-html.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const font = fs.readFileSync(path.join(root, 'public', 'assets', 'fonts', 'inter-latin.woff2')).toString('base64');
const html = fs.readFileSync(path.join(root, 'labels-app', 'template.html'), 'utf8').replace('__INTER_WOFF2__', font);
const out = path.join(root, 'labels-app', 'pixberry-labels.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${path.relative(root, out)} (${Math.round(html.length / 1024)} KB)`);
