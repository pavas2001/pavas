'use strict';
// Node 22.5–22.12 only expose node:sqlite behind a flag. Hosts that start this file directly
// (e.g. Hostinger's Node.js apps) may run such a version, so restart once with the flag.
if (require.main === module && !process.env.POMCAFF_CHILD) {
  try { require('node:sqlite'); } catch {
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['--experimental-sqlite', '--no-warnings', __filename, ...process.argv.slice(2)],
      { stdio: 'inherit', env: { ...process.env, POMCAFF_CHILD: '1' } });
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
    child.on('exit', code => process.exit(code ?? 1));
    return;
  }
}
const path = require('node:path');
const express = require('express');
const { UPLOAD_DIR } = require('./db');
const { loadUser, testMode } = require('./auth');
const { aiEnabled } = require('./ai');
const { seedSamples } = require('./seed');

seedSamples();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});
app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use('/api', express.json({ limit: '8mb' }), loadUser, require('./routes'));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'], maxAge: '1h' }));
app.use((_req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`PomCaff on :${port} — SMS ${testMode() ? 'TEST MODE (codes shown on screen)' : 'live'}, AI ${aiEnabled() ? 'on' : 'off (rules)'}`));
}
module.exports = app;
