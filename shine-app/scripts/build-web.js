// Copies the Shine Quotation Maker (../shine/shine-quotation.html) into www/index.html
// and adds the app helper (shine-native.js). Run after rebuilding the web page.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', '..', 'shine', 'shine-quotation.html');
const out = path.join(__dirname, '..', 'www', 'index.html');
let html = fs.readFileSync(src, 'utf8');
const tag = '<script src="shine-native.js"></script>';
if (!html.includes(tag)) {
  const i = html.search(/<head[^>]*>/i);
  if (i < 0) throw new Error('No <head> in ' + src);
  const j = html.indexOf('>', i) + 1;
  html = html.slice(0, j) + '\n' + tag + html.slice(j);
}
fs.writeFileSync(out, html);
console.log('www/index.html updated (' + Math.round(html.length / 1024) + ' KB)');
