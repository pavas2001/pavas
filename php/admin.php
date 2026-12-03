<?php require __DIR__ . '/lib.php'; header('Cache-Control: no-store'); if ($pbMissing = pb_missing_files()) pb_files_page($pbMissing);
try { $s = settings(); } catch (Throwable $e) {   // database down: say so (and let the offline backup take over on staff devices)
    http_response_code(503); header('Retry-After: 30');
    exit('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pixberry</title><body style="font-family:system-ui,sans-serif;background:#f5f2fb;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:24px"><h1 style="color:#5b2d9e;margin-top:0">The database isn\'t answering</h1><p>Pixberry is online but can\'t reach its MySQL database right now. Wait a minute and reload. If it keeps happening, check the database in your hosting panel.</p><p><a href="offline.html">Open today\'s backup on this device</a></p></div></body>');
} ?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#241a3d"><link rel="manifest" href="manifest.php"><link rel="icon" href="app-icon-192.png"><link rel="apple-touch-icon" href="apple-touch-icon.png"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Pixberry"><title><?= h($s['cafe_name']) ?> · Pixberry</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="admin.css?v=<?= @filemtime(__DIR__ . '/admin.css') ?>">
<script>try { const t = JSON.parse(localStorage.getItem('pb.theme') || 'null'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}</script></head>
<body>
<div id="login" class="center" hidden>
  <form class="card narrow" id="lf">
    <div class="row"><div class="mark">P</div><div><h1><?= h($s['cafe_name']) ?></h1><div class="muted">Sign in to the back office</div></div></div>
    <label>Username<input id="lu" autocomplete="username" required></label>
    <label>Password<input id="lp" type="password" autocomplete="current-password" required></label>
    <p class="hint" id="le" role="alert" style="color:var(--bad);margin:0"></p>
    <button class="btn primary lg">Sign in</button>
  </form>
</div>
<div id="app" class="shell" hidden>
  <aside class="side" id="side">
    <div class="brand"><div class="mark">P</div><div><b id="cafeName"></b><small>Pixberry café ERP · v<?= h(PB_VERSION) ?></small></div></div>
    <nav class="nav" id="nav"></nav>
    <div class="foot"><span id="who"></span><button class="btn sm" id="logout" style="background:var(--side-2);color:var(--side-ink);border-color:var(--side-2)">Sign out</button></div>
  </aside>
  <div class="main">
    <header class="top"><div class="in">
      <button class="icon-btn menu-btn" id="menuBtn" aria-label="Open menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
      <h1 id="title"></h1>
      <button class="kbd-btn" id="palBtn" aria-label="Search and jump (Ctrl+K)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="lbl">Search or jump to…</span><span class="kbd">Ctrl K</span></button>
      <button class="icon-btn" id="themeBtn" aria-label="Switch light / dark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
    </div></header>
    <div id="licBanner"></div>
    <main id="view"></main>
    <nav class="tabbar" id="tabbar" aria-label="Main screens"></nav>
  </div>
</div>
<div id="toasts" aria-live="polite"></div>
<iframe id="printFrame" title="Print" style="position:fixed;width:0;height:0;border:0;right:0;bottom:0"></iframe>
<script src="qrcode.js?v=<?= @filemtime(__DIR__ . '/qrcode.js') ?>"></script>
<script src="art.js?v=<?= @filemtime(__DIR__ . '/art.js') ?>"></script>
<script src="admin.js?v=<?= @filemtime(__DIR__ . '/admin.js') ?>"></script>
</body></html>
