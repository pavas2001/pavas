#!/usr/bin/env node
// Checks that every project listed in www/projects/projects.js exists and loads the SIGNBAY helper.
'use strict';
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'www', 'projects');
const window = {};
new Function('window', fs.readFileSync(path.join(dir, 'projects.js'), 'utf8'))(window);
const list = window.SIGNBAY_PROJECTS;
let bad = 0;
const ids = new Set();
for (const p of list) {
  const problems = [];
  if (!p.id || !p.name) problems.push('needs an id and a name');
  if (ids.has(p.id)) problems.push('id is used twice');
  ids.add(p.id);
  if (p.status !== 'soon') {
    const f = p.file && path.join(dir, p.file);
    if (!f || !fs.existsSync(f)) problems.push(`file www/projects/${p.file} is missing`);
    else if (!fs.readFileSync(f).includes('../signbay-native.js')) problems.push('page does not load ../signbay-native.js');
  }
  if (problems.length) { bad++; console.error(`✗ ${p.name || p.id}: ${problems.join('; ')}`); }
  else console.log(`✓ ${p.name}${p.status === 'soon' ? ' (coming soon)' : ''}`);
}
if (bad) process.exit(1);
