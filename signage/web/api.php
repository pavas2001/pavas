<?php
// Signage Work Manager — API entry point. The web page calls api.php?r=/path
// Written in plain, old PHP syntax on purpose: it checks the server first, so a
// wrong PHP version or a missing extension gives a clear message instead of "error 500".
define('SG_ROOT', __DIR__);
@ini_set('display_errors', '0');
@ini_set('serialize_precision', '-1');
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

function sg_fail($msg) {
  if (!headers_sent()) http_response_code(500);
  echo json_encode(array('error' => $msg, 'check' => 'check.php'));
  exit;
}
// Turn fatal errors (which PHP would show as a blank "500") into a readable reply.
function sg_shutdown() {
  $e = error_get_last();
  if ($e && in_array($e['type'], array(E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR), true)) {
    if (ob_get_length()) ob_clean();
    sg_fail('Server error: ' . str_replace(SG_ROOT, '', $e['message']) . ' [' . basename($e['file']) . ':' . $e['line'] . ']');
  }
}
register_shutdown_function('sg_shutdown');
ob_start();

if (version_compare(PHP_VERSION, '7.4.0', '<')) {
  sg_fail('This hosting runs PHP ' . PHP_VERSION . ', which is too old. In your hosting panel open PHP Configuration (Hostinger: Websites › Dashboard › Advanced › PHP Configuration), choose PHP 8.2 or newer, save, then reload this page.');
}
if (!extension_loaded('pdo_sqlite')) {
  sg_fail('SQLite is switched off on this hosting. In your hosting panel open PHP Configuration › PHP extensions, tick pdo_sqlite and sqlite3, save, then reload this page.');
}
if (!extension_loaded('json')) {
  sg_fail('The PHP json extension is switched off. Turn it on in your hosting panel under PHP extensions.');
}

try {
  require SG_ROOT . '/app/main.php';
} catch (Throwable $e) {
  error_log('[signage] ' . $e);
  sg_fail('Server error: ' . str_replace(SG_ROOT, '', $e->getMessage()) . ' [' . basename($e->getFile()) . ':' . $e->getLine() . ']');
}
