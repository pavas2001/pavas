<?php require __DIR__ . '/lib.php'; header('Cache-Control: no-store'); if ($pbMissing = pb_missing_files()) pb_files_page($pbMissing);
try { $s = settings(); } catch (Throwable $e) {   // database down: say so (and let the offline backup take over on staff devices)
    http_response_code(503); header('Retry-After: 30');
    exit('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PIXBN</title><body style="font-family:system-ui,sans-serif;background:#f4f7fc;padding:24px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:24px"><h1 style="color:#2563eb;margin-top:0">The database isn\'t answering</h1><p>PIXBN is online but can\'t reach its MySQL database right now. Wait a minute and reload. If it keeps happening, check the database in your hosting panel.</p><p><a href="offline.html">Open today\'s backup on this device</a></p></div></body>');
} ?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0b1b33"><link rel="manifest" href="manifest.php"><link rel="icon" href="app-icon-192.png"><link rel="apple-touch-icon" href="apple-touch-icon.png"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="PIXBN"><title><?= h($s['cafe_name']) ?> · PIXBN</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="admin.css?v=<?= @filemtime(__DIR__ . '/admin.css') ?>">
<script>try { const t = JSON.parse(localStorage.getItem('pb.theme') || 'null'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}</script></head>
<body>
<div id="login" class="login" hidden>
  <section class="login-side">
    <form id="lf" class="login-form">
      <div class="login-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 22V11a6 6 0 0 1 6-6h11" fill="none" stroke="#2563eb" stroke-width="5.2"/></svg></div>
      <div class="eyebrow">Café operations</div>
      <h1>Welcome back</h1>
      <p class="muted login-sub">Sign in to <b><?= h($s['cafe_name']) ?></b> on PIXBN.</p>
      <label>Username<input id="lu" autocomplete="username" required></label>
      <label>Password<input id="lp" type="password" autocomplete="current-password" required></label>
      <p class="hint" id="le" role="alert" style="color:var(--bad);margin:0"></p>
      <button class="btn primary lg login-go"><span>Sign in</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <p class="login-foot">PIXBN v<?= h(PB_VERSION) ?> · by Pixberry</p>
    </form>
  </section>
  <aside class="login-art" aria-hidden="true">
    <svg class="login-corner" viewBox="0 0 24 24"><path d="M5 26V11a6 6 0 0 1 6-6h15" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>
    <svg class="login-corner two" viewBox="0 0 24 24"><path d="M5 26V11a6 6 0 0 1 6-6h15" fill="none" stroke="currentColor" stroke-width="1"/></svg>
    <div class="login-copy">
      <span class="pill">PIXBN · Café ERP</span>
      <h2>Every table. Every bill. <em>One flow.</em></h2>
      <p>From the first QR order to the final bill, your whole café stays in sync.</p>
      <ol class="login-points">
        <li><b>01</b><span>QR orders go to the waiter, then straight to the kitchen</span></li>
        <li><b>02</b><span>Live tables, split bills and instant printing</span></li>
        <li><b>03</b><span>Stock, recipes and an audit trail you can trust</span></li>
      </ol>
    </div>
  </aside>
</div>
<div id="app" class="shell" hidden>
  <aside class="side" id="side">
    <div class="brand"><div class="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 22V11a6 6 0 0 1 6-6h11" fill="none" stroke="#2563eb" stroke-width="5.2" stroke-linecap="butt"/></svg></div><div><b id="cafeName"></b><small><span class="wordmark">PIXBN</span> v<?= h(PB_VERSION) ?><br>by Pixberry</small></div></div>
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
