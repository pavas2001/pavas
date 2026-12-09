<?php require __DIR__ . '/lib.php'; header('Cache-Control: no-store'); if ($pbMissing = pb_missing_files()) pb_files_page($pbMissing); $s = settings(); ?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#07142a"><title><?= h($s['cafe_name']) ?> — Menu</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="guest.css?v=<?= @filemtime(__DIR__ . '/guest.css') ?>"></head>
<body><div id="app"><div class="boot skel" aria-label="Loading menu…"><i class="h"></i><i class="c"></i><i class="r"></i><i class="r"></i></div></div><div id="toasts" aria-live="polite"></div>
<script src="art.js?v=<?= @filemtime(__DIR__ . '/art.js') ?>"></script><script src="guest.js?v=<?= @filemtime(__DIR__ . '/guest.js') ?>"></script></body></html>
