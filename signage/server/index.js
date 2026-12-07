'use strict';
const { createApp } = require('./app');
const { ensureAdmin } = require('./auth');

const pw = ensureAdmin();
if (pw) console.log(`\n  First start: created user "admin" with password: ${pw}\n  Sign in and change it under Settings › My password.\n`);
const port = Number(process.env.PORT) || 3100;
createApp().listen(port, () => console.log(`Signage work manager running on http://localhost:${port}`));
