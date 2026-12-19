#!/usr/bin/env node
// Adds a new project page to the SIGNBAY app.
//   npm run add-project -- path/to/page.html "Project name" "One-line description" "🔧"
// Copies the page into www/projects/, adds the SIGNBAY helper script to it, and lists it on the home screen.
// Running it again with the same file name replaces the page (use this to update a project).
'use strict';
const fs = require('fs');
const path = require('path');

const [src, name, description = '', icon = '📁'] = process.argv.slice(2);
if (!src || !name) {
  console.log('Usage: npm run add-project -- <page.html> "<Project name>" ["<description>"] ["<emoji icon>"]');
  process.exit(1);
}
const dir = path.join(__dirname, '..', 'www', 'projects');
const file = path.basename(src).toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
if (!file.endsWith('.html')) { console.error('The page must be an .html file.'); process.exit(1); }

let html = fs.readFileSync(src);
const tag = '<script src="../signbay-native.js"></script>';
if (!html.includes(tag)) {
  const s = html.toString('latin1');
  const m = /<title[\s>]/i.exec(s) || /<\/head>/i.exec(s) || /<body[^>]*>/i.exec(s);
  const at = m ? (m[0].toLowerCase().startsWith('<body') ? m.index + m[0].length : m.index) : 0;
  html = Buffer.concat([html.subarray(0, at), Buffer.from(tag + '\n'), html.subarray(at)]);
}
fs.writeFileSync(path.join(dir, file), html);

const listFile = path.join(dir, 'projects.js');
const listSrc = fs.readFileSync(listFile, 'utf8');
const window = {};
new Function('window', listSrc)(window);
const list = window.SIGNBAY_PROJECTS;
const id = file.replace(/\.html$/, '');
const entry = { id, name, description, icon, file, status: 'ready' };
const i = list.findIndex((p) => p.id === id || p.file === file);
if (i >= 0) list[i] = { ...list[i], ...entry }; else list.push(entry);

const header = listSrc.slice(0, listSrc.indexOf('window.SIGNBAY_PROJECTS'));
fs.writeFileSync(listFile, header + 'window.SIGNBAY_PROJECTS = ' + JSON.stringify(list, null, 2) + ';\n');
console.log(`${i >= 0 ? 'Updated' : 'Added'} "${name}" (www/projects/${file}). Rebuild the app to include it.`);
