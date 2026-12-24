<?php require __DIR__ . '/lib.php'; header('Cache-Control: no-store'); header('X-Robots-Tag: noindex, nofollow');
if (!pp_installed()) { header('Location: install.php'); exit; } ?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0b1b33"><title>Pixberry partners</title><link rel="stylesheet" href="portal.css?v=<?= PP_VERSION ?>"></head><body>
<div id="login" class="login" hidden><form id="lf" class="card"><div class="brand"><span class="mark">P</span><div><b>Pixberry partners</b><small>PIXBN Plus cafés, licences and renewals</small></div></div>
  <label>Username<input id="lu" autocomplete="username" required></label><label>Password<input id="lp" type="password" autocomplete="current-password" required></label>
  <p class="err" id="le"></p><button class="btn primary lg">Sign in</button></form></div>
<div id="app" hidden><header class="top"><div class="brand"><span class="mark">P</span><div><b>Pixberry partners</b><small id="who"></small></div></div><button class="btn ghost sm" id="out">Sign out</button></header>
  <nav class="tabs" id="tabs"></nav><main id="view"></main></div>
<div id="toast" class="toast" hidden></div>
<script src="portal.js?v=<?= PP_VERSION ?>"></script></body></html>
