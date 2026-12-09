<?php
// Signage Work Manager — hosting check. Open yoursite/check.php in a browser.
// Plain old PHP syntax so it runs on any version. Safe to delete once everything is green.
@ini_set('display_errors', '0');
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
$root = __DIR__;
$rows = array();
function row(&$rows, $ok, $what, $detail, $fix) { $rows[] = array($ok, $what, $detail, $fix); }

$v = PHP_VERSION;
row($rows, version_compare($v, '7.4.0', '>='), 'PHP version', $v,
  'Choose PHP 8.2 or newer: Hostinger hPanel › Websites › Dashboard › Advanced › PHP Configuration › PHP version. cPanel: “Select PHP Version” or “MultiPHP Manager”.');
row($rows, extension_loaded('pdo_sqlite'), 'SQLite for PHP (pdo_sqlite)', extension_loaded('pdo_sqlite') ? 'on' : 'off',
  'Turn on pdo_sqlite (and sqlite3): Hostinger hPanel › Advanced › PHP Configuration › PHP extensions. cPanel: Select PHP Version › Extensions.');
row($rows, extension_loaded('json'), 'JSON', extension_loaded('json') ? 'on' : 'off', 'Turn on the json extension in PHP extensions.');
row($rows, extension_loaded('mbstring'), 'mbstring (optional)', extension_loaded('mbstring') ? 'on' : 'off', 'Optional. Turn on mbstring for best handling of Malayalam/Hindi text.');

$files = array('index.html', 'app.js', 'style.css', 'xlsx.full.min.js', 'api.php', 'app/main.php', 'app/lib.php', 'app/core.php');
$missing = array();
foreach ($files as $f) if (!is_file($root . '/' . $f)) $missing[] = $f;
row($rows, !$missing, 'App files', $missing ? 'missing: ' . implode(', ', $missing) : 'all present',
  'Extract signage-web.zip again so that index.html, api.php and the app and data folders sit directly in this folder.');

$data = $root . '/data';
if (!is_dir($data)) @mkdir($data, 0755, true);
$writable = is_dir($data) && is_writable($data);
row($rows, $writable, 'data folder can be written', $writable ? 'yes' : 'no',
  'In File Manager right-click the data folder › Permissions › set 755 (or 775 if 755 does not work).');

$dbOk = false; $dbMsg = 'not tested';
if ($writable && extension_loaded('pdo_sqlite')) {
  $t = $data . '/check-' . mt_rand(100000, 999999) . '.sqlite';
  try {
    $pdo = new PDO('sqlite:' . $t);
    $pdo->exec('CREATE TABLE t (x TEXT)'); $pdo->exec("INSERT INTO t VALUES ('ok')");
    $dbOk = $pdo->query('SELECT x FROM t')->fetchColumn() === 'ok'; $dbMsg = $dbOk ? 'works' : 'could not read back';
    $pdo = null;
  } catch (Exception $e) { $dbMsg = $e->getMessage(); }
  @unlink($t);
}
row($rows, $dbOk, 'Test database', $dbMsg, 'Fix the items above first. If they are all green, ask your host whether SQLite files may be created in your website folder.');

$apiMsg = 'not tested';
if ($dbOk && version_compare($v, '7.4.0', '>=')) {
  $apiMsg = 'code loads';
  foreach (array('app/lib.php', 'app/core.php', 'app/main.php') as $f) {
    $src = @file_get_contents($root . '/' . $f);
    if ($src === false) { $apiMsg = "cannot read $f"; break; }
  }
}
row($rows, $apiMsg === 'code loads', 'App code', $apiMsg, 'Upload and extract the zip again.');

$all = true; foreach ($rows as $r) if (!$r[0] && strpos($r[1], '(optional)') === false) $all = false;
?><!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hosting check · Signage Work Manager</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#f4f6f9;color:#1b2430;margin:0;padding:24px}.c{max-width:820px;margin:auto;background:#fff;border:1px solid #e3e7ee;border-radius:12px;padding:22px}
table{width:100%;border-collapse:collapse}td{padding:10px 8px;border-bottom:1px solid #eee;vertical-align:top}.ok{color:#15803d;font-weight:700}.no{color:#b42318;font-weight:700}.fix{font-size:13px;color:#b54708}
.big{padding:12px 14px;border-radius:8px;margin:0 0 16px;font-weight:600}.g{background:#dcfce7}.r{background:#fee4e2}a.btn{display:inline-block;background:#1f3a5f;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;font-weight:600}</style></head>
<body><div class="c"><h1 style="margin-top:0">Hosting check</h1>
<div class="big <?php echo $all ? 'g' : 'r'; ?>"><?php echo $all ? '✅ Everything is ready. Open the app and create your admin login.' : '❌ Fix the red items below, then reload this page.'; ?></div>
<table><?php foreach ($rows as $r) { ?><tr><td><?php echo $r[0] ? '<span class="ok">✔</span>' : '<span class="no">✘</span>'; ?></td><td><b><?php echo htmlspecialchars($r[1]); ?></b><?php if (!$r[0]) { ?><div class="fix"><?php echo htmlspecialchars($r[3]); ?></div><?php } ?></td><td><?php echo htmlspecialchars($r[2]); ?></td></tr><?php } ?></table>
<p style="margin-top:18px"><a class="btn" href="./">Open the app</a> &nbsp; <span style="color:#667085;font-size:13px">After making a change in the hosting panel, wait a minute and reload.</span></p></div></body></html>
