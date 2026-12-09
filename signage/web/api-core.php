<?php
// Signage Work Manager — all server code. Loaded by api.php after it has checked the server.
// Opening this file directly in a browser does nothing.
if (!defined('SG_ROOT')) { http_response_code(403); exit; }

// ===== lib =====
class HttpError extends Exception {
  public int $status;
  public function __construct(int $status, string $msg) { parent::__construct($msg); $this->status = $status; }
}
function bad(string $m): HttpError { return new HttpError(400, $m); }
function sg_error_text(Throwable $e): string {
  $m = $e->getMessage();
  if ($e instanceof PDOException && stripos($m, 'could not find driver') !== false) return 'SQLite is switched off on this hosting. In your hosting panel open PHP settings › PHP extensions, tick pdo_sqlite and sqlite3, save, then reload this page.';
  if ($e instanceof PDOException && preg_match('/unable to open|readonly|read-only|disk I\/O/i', $m)) return 'The database file cannot be written. Set the data folder (and the files in it) to permission 755 or 775 in File Manager. (' . $m . ')';
  return 'Server error: ' . str_replace(SG_ROOT, '', $m) . ' [' . basename($e->getFile()) . ':' . $e->getLine() . ']';
}

// ---------- config & database ----------
function sg_config(): array {
  static $cfg = null;
  if ($cfg !== null) return $cfg;
  $dir = SG_ROOT . '/data';
  $file = $dir . '/config.php';
  if (getenv('SIGNAGE_DB')) return $cfg = ['db' => getenv('SIGNAGE_DB'), 'timezone' => getenv('SIGNAGE_TZ') ?: 'Asia/Kolkata'];
  if (!is_dir($dir)) @mkdir($dir, 0755, true);
  // keep the data folder private even if it was created by hand or its files were lost
  if (is_dir($dir) && is_writable($dir)) {
    if (!is_file("$dir/.htaccess")) @file_put_contents("$dir/.htaccess", "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
    if (!is_file("$dir/index.html")) @file_put_contents("$dir/index.html", '<!DOCTYPE html><title>403</title>');
  }
  if (!is_file($file)) {
    if (!is_dir($dir) || !is_writable($dir)) throw new HttpError(500, 'The data folder cannot be created or written. In File Manager create a folder named data next to index.html and set its permissions to 755 (or 775).');
    // random database file name: even if the host ignores .htaccess, nobody can guess the URL
    $new = ['db' => 'db-' . bin2hex(random_bytes(12)) . '.sqlite', 'timezone' => 'Asia/Kolkata'];
    file_put_contents($file, "<?php\n// Created on first run. Keep this file private.\nreturn " . var_export($new, true) . ";\n", LOCK_EX);
  }
  $cfg = require $file;
  if (strncmp((string)$cfg['db'], '/', 1) !== 0 && !preg_match('#^[A-Za-z]:[\\\\/]#', (string)$cfg['db'])) $cfg['db'] = $dir . '/' . $cfg['db'];
  return $cfg;
}

function db(): PDO {
  static $pdo = null;
  if ($pdo) return $pdo;
  $cfg = sg_config();
  date_default_timezone_set($cfg['timezone'] ?? 'Asia/Kolkata');
  $pdo = new PDO('sqlite:' . $cfg['db'], null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
  $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  try { $pdo->exec('PRAGMA journal_mode = WAL;'); } catch (Throwable $e) { /* some shared hosts disallow WAL */ }
  $now = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
  $pdo->exec("
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', phone TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT $now
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_fails (k TEXT PRIMARY KEY, count INTEGER NOT NULL, first INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, company TEXT DEFAULT '', phone TEXT DEFAULT '', email TEXT DEFAULT '',
  address TEXT DEFAULT '', gstin TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT $now
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, job_no TEXT NOT NULL UNIQUE, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  title TEXT NOT NULL, job_type TEXT DEFAULT '', site_location TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'enquiry', priority TEXT NOT NULL DEFAULT 'normal',
  enquiry_date TEXT, due_date TEXT, completed_date TEXT,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  discount REAL NOT NULL DEFAULT 0, gst_rate REAL NOT NULL DEFAULT 18, source TEXT DEFAULT '',
  notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT $now, updated_at TEXT NOT NULL DEFAULT $now
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS jobs_client ON jobs(client_id);
CREATE TABLE IF NOT EXISTS job_items (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '', sign_type TEXT DEFAULT '', material TEXT DEFAULT '',
  width REAL NOT NULL DEFAULT 0, height REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'ft',
  qty REAL NOT NULL DEFAULT 1, rate_type TEXT NOT NULL DEFAULT 'sqft', rate REAL NOT NULL DEFAULT 0, sort INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS items_job ON job_items(job_id);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  date TEXT NOT NULL, amount REAL NOT NULL, mode TEXT DEFAULT 'cash', reference TEXT DEFAULT '', notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT $now
);
CREATE INDEX IF NOT EXISTS payments_job ON payments(job_id);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  date TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'material', description TEXT DEFAULT '', vendor TEXT DEFAULT '',
  amount REAL NOT NULL, created_at TEXT NOT NULL DEFAULT $now
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'installation', date TEXT, time TEXT DEFAULT '',
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL, done INTEGER NOT NULL DEFAULT 0, notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sign_type TEXT DEFAULT '', material TEXT DEFAULT '',
  rate_type TEXT NOT NULL DEFAULT 'sqft', rate REAL NOT NULL DEFAULT 0, notes TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, job_id INTEGER REFERENCES jobs(id) ON DELETE CASCADE, user_name TEXT,
  text TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT $now
);");
  return $pdo;
}

// Numbers come back from SQLite as strings on older PHP; give the browser real numbers.
const NUM_COLS = ['id' => 1, 'job_id' => 1, 'client_id' => 1, 'user_id' => 1, 'assigned_to' => 1, 'amount' => 1, 'rate' => 1, 'width' => 1, 'height' => 1,
  'qty' => 1, 'discount' => 1, 'gst_rate' => 1, 'done' => 1, 'active' => 1, 'sort' => 1, 'paid' => 1, 'n' => 1, 's' => 1, 'count' => 1, 'first' => 1];
function typed(array $r): array {
  foreach ($r as $k => $v) if ($v !== null && isset(NUM_COLS[$k]) && is_string($v) && is_numeric($v)) $r[$k] = $v + 0;
  return $r;
}
function q(string $sql, array $p): PDOStatement { $st = db()->prepare($sql); $st->execute(array_values($p)); return $st; }
function all(string $sql, ...$p): array { return array_map('typed', q($sql, $p)->fetchAll()); }
function get(string $sql, ...$p): ?array { $r = q($sql, $p)->fetch(); return $r ? typed($r) : null; }
function run(string $sql, ...$p): int { q($sql, $p); return (int)db()->lastInsertId(); }
function tx(callable $fn) {
  db()->beginTransaction();
  try { $r = $fn(); db()->commit(); return $r; } catch (Throwable $e) { db()->rollBack(); throw $e; }
}

// ---------- settings ----------
function default_settings(): array {
  return [
    'company_name' => 'My Signage Works', 'address' => '', 'phone' => '', 'email' => '', 'gstin' => '',
    'currency' => '₹', 'gst_rate' => 18, 'job_prefix' => 'SG', 'default_unit' => 'ft',
    'bank_details' => '', 'quote_terms' => "50% advance with order. Balance on installation.\nPrices valid for 15 days.",
    'sign_types' => ['Flex board', 'ACP board', 'Glow sign box', 'LED letter board', 'Acrylic letters', 'SS letters', 'Vinyl / sticker', 'One-way vision', 'Hoarding', 'Standee', 'Name board', 'Neon sign', 'Signage pylon', 'Wall graphics', 'Other'],
  ];
}
function get_setting(string $k) {
  $r = get('SELECT value FROM settings WHERE key = ?', $k);
  return $r ? json_decode($r['value'], true) : (default_settings()[$k] ?? null);
}
function all_settings(): array {
  $out = default_settings();
  foreach (all('SELECT key, value FROM settings') as $r) $out[$r['key']] = json_decode($r['value'], true);
  return $out;
}
function set_setting(string $k, $v): void {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', $k, json_encode($v, JSON_UNESCAPED_UNICODE));
}

// ---------- small helpers ----------
function today(): string { return date('Y-m-d'); }
function cut(string $s, int $max): string { return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max); }
function str($v, int $max = 2000): string { return $v === null || is_array($v) ? '' : cut(trim((string)$v), $max); }
function num($v): float { return is_numeric(is_string($v) ? trim($v) : $v) ? (float)$v : (is_bool($v) ? (float)$v : 0.0); }
function date_or_null($v): ?string { return is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : null; }
function one_of($v, array $list, $dflt) { return in_array($v, $list, true) ? $v : $dflt; }
function r2($n): float { return round((float)$n, 2); }
function truthy($v): bool { return $v === true || $v === 1 || $v === '1' || $v === 'true' || $v === 'on'; }

// ---------- calculations ----------
const UNIT_TO_FT = ['ft' => 1, 'in' => 1 / 12, 'cm' => 1 / 30.48, 'mm' => 1 / 304.8, 'm' => 3.280839895];
const RATE_TYPES = ['sqft', 'rft', 'piece', 'lumpsum'];
const STATUSES = ['enquiry', 'site_visit', 'quoted', 'approved', 'design', 'production', 'installation', 'completed', 'on_hold', 'cancelled'];
const OPEN_STATUSES = ['enquiry', 'site_visit', 'quoted', 'approved', 'design', 'production', 'installation', 'on_hold'];
const PRE_ORDER = ['enquiry', 'site_visit', 'quoted'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const PAY_MODES = ['cash', 'upi', 'bank', 'cheque', 'card', 'other'];
const EXPENSE_CATEGORIES = ['material', 'printing', 'fabrication', 'labour', 'transport', 'installation', 'electricals', 'rent', 'salary', 'other'];
const TASK_KINDS = ['site_visit', 'measurement', 'design', 'printing', 'fabrication', 'installation', 'delivery', 'follow_up', 'other'];

function unit_f($u): float { return UNIT_TO_FT[$u] ?? 1; }
function item_sqft(array $it): float { $f = unit_f($it['unit'] ?? 'ft'); return num($it['width'] ?? 0) * $f * num($it['height'] ?? 0) * $f; }
function item_amount(array $it): float {
  $qty = num($it['qty'] ?? 0); $rate = num($it['rate'] ?? 0);
  switch ($it['rate_type'] ?? 'sqft') {
    case 'piece': return r2($qty * $rate);
    case 'lumpsum': return r2($rate);
    case 'rft': return r2(num($it['width'] ?? 0) * unit_f($it['unit'] ?? 'ft') * $qty * $rate);
    default: return r2(item_sqft($it) * $qty * $rate);
  }
}
function decorate_item(array $it): array {
  $sq = item_sqft($it);
  return $it + ['sqft' => r2($sq), 'total_sqft' => r2($sq * num($it['qty'])), 'amount' => item_amount($it)];
}
function job_totals(array $job, array $items, $paid): array {
  $sub = r2(array_sum(array_map('item_amount', $items)));
  $disc = r2(min(num($job['discount'] ?? 0), $sub));
  $taxable = r2($sub - $disc);
  $gst = r2($taxable * num($job['gst_rate'] ?? 0) / 100);
  $total = r2($taxable + $gst);
  $p = r2($paid);
  $sq = 0.0; foreach ($items as $it) $sq += item_sqft($it) * num($it['qty']);
  return ['subtotal' => $sub, 'discount' => $disc, 'taxable' => $taxable, 'gst' => $gst, 'total' => $total, 'paid' => $p, 'balance' => r2($total - $p), 'sqft' => r2($sq)];
}
// "10x4", "10 X 4 ft", "120*48 in", "3m x 1.2m" → [width, height, unit]
function parse_size($s): ?array {
  $s = strtolower((string)$s);
  $s = preg_replace(['/feet|foot|\'/', '/inch(es)?|"/'], ['ft', 'in'], $s);
  if (!preg_match('/([\d.]+)\s*(ft|in|cm|mm|m)?\s*[x×*]\s*([\d.]+)\s*(ft|in|cm|mm|m)?/u', $s, $m)) return null;
  return ['width' => (float)$m[1], 'height' => (float)$m[3], 'unit' => ($m[4] ?? '') ?: (($m[2] ?? '') ?: 'ft')];
}

// ===== core =====
function log_activity($jobId, ?array $user, string $text): void {
  run('INSERT INTO activity (job_id, user_name, text) VALUES (?, ?, ?)', $jobId, $user ? $user['name'] : 'system', $text);
}
function placeholders(array $a): string { return implode(',', array_fill(0, count($a), '?')); }

function items_for(array $ids): array {
  $map = [];
  foreach ($ids as $id) $map[$id] = [];
  if (!$ids) return $map;
  foreach (all('SELECT * FROM job_items WHERE job_id IN (' . placeholders($ids) . ') ORDER BY sort, id', ...$ids) as $it) $map[$it['job_id']][] = $it;
  return $map;
}
function paid_for(array $ids): array {
  if (!$ids) return [];
  $m = [];
  foreach (all('SELECT job_id, SUM(amount) AS paid FROM payments WHERE job_id IN (' . placeholders($ids) . ') GROUP BY job_id', ...$ids) as $r) $m[$r['job_id']] = (float)$r['paid'];
  return $m;
}
function with_totals(array $jobs): array {
  $ids = array_column($jobs, 'id');
  $items = items_for($ids); $paid = paid_for($ids); $t = today();
  return array_map(function ($j) use ($items, $paid, $t) {
    $j = array_merge($j, job_totals($j, $items[$j['id']] ?? [], $paid[$j['id']] ?? 0));
    $j['overdue'] = !empty($j['due_date']) && $j['due_date'] < $t && in_array($j['status'], OPEN_STATUSES, true);
    return $j;
  }, $jobs);
}
const JOB_SELECT = 'SELECT j.*, c.name AS client_name, c.phone AS client_phone, c.company AS client_company, u.name AS assigned_name
  FROM jobs j LEFT JOIN clients c ON c.id = j.client_id LEFT JOIN users u ON u.id = j.assigned_to';

function load_job($id): array {
  $j = get(JOB_SELECT . ' WHERE j.id = ?', $id);
  if (!$j) throw new HttpError(404, 'Job not found');
  $job = with_totals([$j])[0];
  $job['items'] = array_map('decorate_item', all('SELECT * FROM job_items WHERE job_id = ? ORDER BY sort, id', $id));
  $job['payments'] = all('SELECT * FROM payments WHERE job_id = ? ORDER BY date, id', $id);
  $job['expenses'] = all('SELECT * FROM expenses WHERE job_id = ? ORDER BY date, id', $id);
  $job['tasks'] = all('SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE job_id = ? ORDER BY date IS NULL, date, time', $id);
  $job['activity'] = all('SELECT * FROM activity WHERE job_id = ? ORDER BY id DESC LIMIT 200', $id);
  $job['client'] = $job['client_id'] ? get('SELECT * FROM clients WHERE id = ?', $job['client_id']) : null;
  $job['expense_total'] = r2(array_sum(array_column($job['expenses'], 'amount')));
  $job['profit'] = r2($job['taxable'] - $job['expense_total']);
  return $job;
}

function next_job_no(): string {
  $prefix = str(get_setting('job_prefix'), 10) ?: 'SG';
  $base = $prefix . '-' . date('Y') . '-';
  $last = get('SELECT job_no FROM jobs WHERE job_no LIKE ? ORDER BY length(job_no) DESC, job_no DESC LIMIT 1', $base . '%');
  $n = $last ? ((int)substr($last['job_no'], strlen($base))) + 1 : 1;
  return $base . str_pad((string)$n, 4, '0', STR_PAD_LEFT);
}

function clean_item(array $it, int $i): array {
  return [
    'description' => str($it['description'] ?? '', 500), 'sign_type' => str($it['sign_type'] ?? '', 100), 'material' => str($it['material'] ?? '', 200),
    'width' => num($it['width'] ?? 0), 'height' => num($it['height'] ?? 0), 'unit' => one_of($it['unit'] ?? '', array_keys(UNIT_TO_FT), 'ft'),
    'qty' => (!isset($it['qty']) || $it['qty'] === '') ? 1.0 : num($it['qty']), 'rate_type' => one_of($it['rate_type'] ?? '', RATE_TYPES, 'sqft'),
    'rate' => num($it['rate'] ?? 0), 'sort' => $i,
  ];
}
function save_items(int $jobId, $items): void {
  run('DELETE FROM job_items WHERE job_id = ?', $jobId);
  $i = 0;
  foreach ((is_array($items) ? $items : []) as $raw) {
    if (!is_array($raw)) continue;
    $it = clean_item($raw, $i);
    if ($it['description'] === '' && !$it['rate'] && !$it['width']) continue;
    run('INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      $jobId, $it['description'], $it['sign_type'], $it['material'], $it['width'], $it['height'], $it['unit'], $it['qty'], $it['rate_type'], $it['rate'], $i++);
  }
}
function job_fields(): array {
  $id = fn($v) => $v ? ((int)num($v) ?: null) : null;
  return [
    'title' => fn($v) => str($v, 300), 'job_type' => fn($v) => str($v, 100), 'site_location' => fn($v) => str($v, 500),
    'status' => fn($v) => one_of($v, STATUSES, 'enquiry'), 'priority' => fn($v) => one_of($v, PRIORITIES, 'normal'),
    'enquiry_date' => 'date_or_null', 'due_date' => 'date_or_null', 'completed_date' => 'date_or_null',
    'client_id' => $id, 'assigned_to' => $id, 'discount' => 'num', 'gst_rate' => 'num',
    'source' => fn($v) => str($v, 100), 'notes' => fn($v) => str($v, 5000),
  ];
}
function create_job(array $b, ?array $user): int {
  if (str($b['title'] ?? '', 300) === '') throw bad('Job title is required');
  if (!empty($b['client_id']) && !get('SELECT id FROM clients WHERE id = ?', $b['client_id'])) throw bad('Client not found');
  $f = [];
  foreach (job_fields() as $k => $fn) $f[$k] = $fn($b[$k] ?? null);
  if (!isset($b['gst_rate']) || $b['gst_rate'] === '') $f['gst_rate'] = num(get_setting('gst_rate'));
  $f['enquiry_date'] = $f['enquiry_date'] ?: today();
  if ($f['status'] === 'completed' && !$f['completed_date']) $f['completed_date'] = today();
  $no = str($b['job_no'] ?? '', 40);
  $jobNo = $no !== '' && !get('SELECT id FROM jobs WHERE job_no = ?', $no) ? $no : next_job_no();
  $keys = array_keys($f);
  $id = run('INSERT INTO jobs (job_no, ' . implode(', ', $keys) . ') VALUES (?, ' . placeholders($keys) . ')', $jobNo, ...array_values($f));
  save_items($id, $b['items'] ?? []);
  log_activity($id, $user, 'Job created (' . str_replace('_', ' ', $f['status']) . ')');
  return $id;
}
function update_job($id, array $b, ?array $user): void {
  $old = get('SELECT * FROM jobs WHERE id = ?', $id);
  if (!$old) throw new HttpError(404, 'Job not found');
  $f = [];
  foreach (job_fields() as $k => $fn) if (array_key_exists($k, $b)) $f[$k] = $fn($b[$k]);
  if (array_key_exists('title', $f) && $f['title'] === '') throw bad('Job title is required');
  if (isset($f['status']) && $f['status'] !== $old['status']) {
    log_activity($id, $user, 'Status: ' . str_replace('_', ' ', $old['status']) . ' → ' . str_replace('_', ' ', $f['status']));
    if ($f['status'] === 'completed' && !(array_key_exists('completed_date', $b) && $f['completed_date'])) $f['completed_date'] = $old['completed_date'] ?: today();
    if ($f['status'] !== 'completed' && !array_key_exists('completed_date', $b)) $f['completed_date'] = null;
  }
  if ($f) {
    $set = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    run("UPDATE jobs SET $set, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", ...array_merge(array_values($f), [$id]));
  }
  if (isset($b['items']) && is_array($b['items'])) save_items((int)$id, $b['items']);
}

// ---------- reports ----------
function report(string $from, string $to): array {
  $jobs = with_totals(all(JOB_SELECT . " WHERE j.status != 'cancelled'"));
  $in = fn($d) => $d && $d >= $from && $d <= $to;
  $billed = array_values(array_filter($jobs, fn($j) => $j['status'] === 'completed' && $in($j['completed_date'])));
  $booked = array_values(array_filter($jobs, fn($j) => $in($j['enquiry_date']) && !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'on_hold'], true)));
  $pays = all('SELECT p.*, j.job_no FROM payments p JOIN jobs j ON j.id = p.job_id WHERE p.date BETWEEN ? AND ?', $from, $to);
  $exps = all('SELECT * FROM expenses WHERE date BETWEEN ? AND ?', $from, $to);
  $months = [];
  $m = function ($k) use (&$months) { if (!isset($months[$k])) $months[$k] = ['month' => $k, 'completed_value' => 0, 'collected' => 0, 'expenses' => 0, 'jobs_completed' => 0, 'sqft' => 0]; };
  foreach ($billed as $j) { $k = substr($j['completed_date'], 0, 7); $m($k); $months[$k]['completed_value'] += $j['total']; $months[$k]['jobs_completed']++; $months[$k]['sqft'] += $j['sqft']; }
  foreach ($pays as $p) { $k = substr($p['date'], 0, 7); $m($k); $months[$k]['collected'] += $p['amount']; }
  foreach ($exps as $e) { $k = substr($e['date'], 0, 7); $m($k); $months[$k]['expenses'] += $e['amount']; }
  ksort($months);
  $monthly = array_map(fn($x) => array_merge($x, ['completed_value' => r2($x['completed_value']), 'collected' => r2($x['collected']), 'expenses' => r2($x['expenses']), 'sqft' => r2($x['sqft']), 'net_cash' => r2($x['collected'] - $x['expenses'])]), array_values($months));

  $byType = [];
  $items = items_for(array_column($booked, 'id'));
  foreach ($booked as $j) foreach ($items[$j['id']] as $it) {
    $k = $it['sign_type'] ?: ($j['job_type'] ?: 'Unspecified');
    $byType[$k] ??= ['sign_type' => $k, 'items' => 0, 'sqft' => 0, 'value' => 0];
    $byType[$k]['items']++; $byType[$k]['sqft'] += item_sqft($it) * num($it['qty']); $byType[$k]['value'] += item_amount($it);
  }
  $byType = array_map(fn($x) => array_merge($x, ['sqft' => r2($x['sqft']), 'value' => r2($x['value'])]), array_values($byType));
  usort($byType, fn($a, $b) => $b['value'] <=> $a['value']);
  $group = function (array $rows, string $key, string $name) {
    $g = [];
    foreach ($rows as $r) $g[$r[$key]] = ($g[$r[$key]] ?? 0) + $r['amount'];
    arsort($g);
    $out = [];
    foreach ($g as $k => $v) $out[] = [$name => $k, 'amount' => r2($v)];
    return $out;
  };
  $out = [];
  foreach ($jobs as $j) if ($j['balance'] > 0.5 && !in_array($j['status'], PRE_ORDER, true)) {
    $k = $j['client_id'] ?: 0;
    $out[$k] ??= ['client_id' => $j['client_id'], 'client_name' => $j['client_name'] ?: '(no client)', 'client_phone' => $j['client_phone'] ?: '', 'jobs' => 0, 'balance' => 0];
    $out[$k]['jobs']++; $out[$k]['balance'] += $j['balance'];
  }
  $out = array_map(fn($x) => array_merge($x, ['balance' => r2($x['balance'])]), array_values($out));
  usort($out, fn($a, $b) => $b['balance'] <=> $a['balance']);
  $sum = fn($a, $k) => r2(array_sum(array_column($a, $k)));
  $collected = $sum($pays, 'amount'); $spent = $sum($exps, 'amount');
  return [
    'from' => $from, 'to' => $to,
    'summary' => ['jobs_booked' => count($booked), 'booked_value' => $sum($booked, 'total'), 'jobs_completed' => count($billed), 'completed_value' => $sum($billed, 'total'),
      'collected' => $collected, 'expenses' => $spent, 'net_cash' => r2($collected - $spent), 'sqft_completed' => $sum($billed, 'sqft')],
    'monthly' => $monthly, 'by_sign_type' => $byType,
    'expenses_by_category' => $group($exps, 'category', 'category'), 'payments_by_mode' => $group($pays, 'mode', 'mode'),
    'outstanding' => $out,
  ];
}

// ---------- Excel import (rows already read in the browser) ----------
function parse_number($v): float {
  if (is_int($v) || is_float($v)) return (float)$v;
  $s = preg_replace('/[₹$,\s]|rs\.?|inr|\/-/iu', '', (string)$v);
  return preg_match('/^-?\d*\.?\d+/', $s, $m) ? (float)$m[0] : 0.0;
}
function parse_date($v): ?string {
  if ($v === null || $v === '') return null;
  if (is_numeric($v) && $v > 20000 && $v < 80000) return gmdate('Y-m-d', (int)round(((float)$v - 25569) * 86400)); // Excel serial
  $s = trim((string)$v);
  if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $s, $m)) return sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]);
  if (preg_match('/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/', $s, $m)) { // day first (India)
    $y = strlen($m[3]) === 2 ? '20' . $m[3] : $m[3];
    if ((int)$m[2] <= 12) return sprintf('%04d-%02d-%02d', $y, $m[2], $m[1]);
  }
  $t = strtotime($s);
  return $t ? date('Y-m-d', $t) : null;
}
function parse_status($v, string $dflt): string {
  $s = strtolower(trim((string)$v));
  if ($s === '') return $dflt;
  $rules = ['cancelled' => '/cancel|reject|lost|drop/', 'on_hold' => '/hold|wait|paus/', 'completed' => '/complet|done|finish|deliver|closed|installed|fixed/',
    'installation' => '/install|fix|fitting|mount/', 'production' => '/print|product|fabricat|progress|work|making|wip|pending/', 'design' => '/design|artwork|proof/',
    'approved' => '/approv|confirm|order/', 'quoted' => '/quot|estimate/', 'site_visit' => '/site|visit|measure/', 'enquiry' => '/enquir|inquir|lead|new/'];
  foreach ($rules as $st => $re) if (preg_match($re, $s)) return $st;
  return in_array($s, STATUSES, true) ? $s : $dflt;
}

function import_rows($rows, $mapping, array $defaults, array $user): array {
  if (!is_array($rows) || !$rows) throw bad('Nothing to import');
  $mapping = is_array($mapping) ? $mapping : [];
  $has = fn($k) => isset($mapping[$k]) && $mapping[$k] !== '' && $mapping[$k] !== null;
  $val = fn($r, $k) => $has($k) ? ($r[(int)$mapping[$k]] ?? '') : '';
  $txt = fn($r, $k) => trim((string)$val($r, $k));
  $res = ['jobs' => 0, 'items' => 0, 'clients' => 0, 'payments' => 0, 'skipped' => 0, 'duplicates' => 0, 'errors' => []];
  $created = []; $users = [];
  $defStatus = in_array($defaults['status'] ?? '', STATUSES, true) ? $defaults['status'] : 'completed';
  $gst = num($defaults['gst_rate'] ?? 0);
  $defUnit = one_of($defaults['unit'] ?? 'ft', array_keys(UNIT_TO_FT), 'ft');

  $addPayment = function (int $jobId, array $r, float $amount) use ($val, $has, &$res) {
    $paid = parse_number($val($r, 'paid'));
    if (!$paid && $has('balance') && $amount) $paid = max(0, $amount - parse_number($val($r, 'balance')));
    if ($paid > 0) {
      run('INSERT INTO payments (job_id, date, amount, mode, notes) VALUES (?, ?, ?, ?, ?)', $jobId, parse_date($val($r, 'date')) ?: today(), r2($paid), 'other', 'Imported from Excel');
      $res['payments']++;
    }
  };

  foreach ($rows as $i => $r) {
    if (!is_array($r)) { $res['skipped']++; continue; }
    try {
      $clientName = $txt($r, 'client_name'); $title = $txt($r, 'title') ?: $txt($r, 'sign_type');
      $amount = parse_number($val($r, 'amount')); $rate = parse_number($val($r, 'rate'));
      if ($clientName === '' && $title === '' && !$amount) { $res['skipped']++; continue; }
      $sheetNo = $txt($r, 'job_no');

      $w = parse_number($val($r, 'width')); $h = parse_number($val($r, 'height'));
      $unit = preg_match('/ft|in|cm|mm|m/', strtolower($txt($r, 'unit')), $um) ? $um[0] : $defUnit;
      if ((!$w || !$h) && $txt($r, 'size') !== '' && ($s = parse_size($txt($r, 'size')))) { $w = $s['width']; $h = $s['height']; if ($txt($r, 'unit') === '') $unit = $s['unit']; }
      $qty = parse_number($val($r, 'qty')) ?: 1; $sqft = parse_number($val($r, 'sqft'));
      if ((!$w || !$h) && $sqft) { $w = $sqft / $qty; $h = 1; $unit = 'ft'; }
      if ($rate && $w && $h) $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'sqft', 'rate' => $rate];
      elseif ($rate) $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'piece', 'rate' => $rate];
      else $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'lumpsum', 'rate' => $amount];
      $item['description'] = $txt($r, 'title') ?: ($txt($r, 'sign_type') ?: 'Signage work');
      $item['sign_type'] = $txt($r, 'sign_type'); $item['material'] = $txt($r, 'material');
      // when the sheet's amount disagrees with rate × size (e.g. a minimum charge), trust the amount
      if ($amount && $item['rate_type'] !== 'lumpsum' && abs(item_amount($item) - $amount) > 1) { $item['rate_type'] = 'lumpsum'; $item['rate'] = $amount; }

      if ($sheetNo !== '' && isset($created[$sheetNo])) { // another line of a job imported above
        $id = $created[$sheetNo];
        $n = get('SELECT COUNT(*) AS n FROM job_items WHERE job_id = ?', $id)['n'];
        run('INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          $id, $item['description'], $item['sign_type'], $item['material'], $item['width'] ?: 0, $item['height'] ?: 0, $item['unit'], $item['qty'], $item['rate_type'], $item['rate'], $n);
        $res['items']++;
        $addPayment($id, $r, 0);
        continue;
      }
      if ($sheetNo !== '' && get('SELECT id FROM jobs WHERE job_no = ?', $sheetNo)) { $res['duplicates']++; continue; }

      $clientId = null;
      if ($clientName !== '') {
        $phone = preg_replace('/\.0$/', '', $txt($r, 'client_phone'));
        $c = $phone !== '' ? (get('SELECT id FROM clients WHERE phone = ?', $phone) ?: get("SELECT id FROM clients WHERE name = ? COLLATE NOCASE AND phone = ''", $clientName))
          : get('SELECT id FROM clients WHERE name = ? COLLATE NOCASE', $clientName);
        if ($c) $clientId = $c['id'];
        else { $clientId = run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', $clientName, $phone, $txt($r, 'client_company'), $txt($r, 'client_address')); $res['clients']++; }
      }
      $assigned = null; $an = $txt($r, 'assigned');
      if ($an !== '') {
        $key = strtolower($an);
        if (!array_key_exists($key, $users)) $users[$key] = get('SELECT id FROM users WHERE name = ? COLLATE NOCASE OR username = ? COLLATE NOCASE', $an, $an)['id'] ?? null;
        $assigned = $users[$key];
      }
      $status = parse_status($txt($r, 'status'), $defStatus);
      $date = parse_date($val($r, 'date')) ?: today();
      $due = parse_date($val($r, 'due_date'));
      $notes = implode("\n", array_filter([$txt($r, 'notes'), $an !== '' && !$assigned ? "Assigned: $an" : '']));
      $id = create_job([
        'job_no' => $sheetNo, 'client_id' => $clientId, 'title' => $title ?: 'Signage work', 'job_type' => $txt($r, 'sign_type'), 'site_location' => $txt($r, 'site_location'),
        'status' => $status, 'enquiry_date' => $date, 'due_date' => $due,
        'completed_date' => parse_date($val($r, 'completed_date')) ?: ($status === 'completed' ? ($due ?: $date) : null),
        'assigned_to' => $assigned, 'gst_rate' => $gst, 'notes' => $notes, 'source' => 'Excel import', 'items' => [$item],
      ], $user);
      if ($sheetNo !== '') $created[$sheetNo] = $id;
      $res['jobs']++; $res['items']++;
      $addPayment($id, $r, $amount);
    } catch (Throwable $e) {
      $res['errors'][] = 'Row ' . ($i + 1) . ': ' . $e->getMessage();
    }
  }
  log_activity(null, $user, "Excel import: {$res['jobs']} jobs, {$res['clients']} new clients");
  return $res;
}

// ===== main =====
const ROLES = ['admin', 'manager', 'staff'];

function out($data, int $status = 200): void {
  http_response_code($status);
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
  exit;
}

// ---------- auth ----------
function client_ip(): string { return $_SERVER['REMOTE_ADDR'] ?? ''; }
function bearer(): string {
  $h = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? ($_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
  return strncmp($h, 'Bearer ', 7) === 0 ? substr($h, 7) : $h;
}
function new_session(int $uid): string {
  $t = bin2hex(random_bytes(32));
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', $t, $uid, gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400));
  run('DELETE FROM sessions WHERE expires_at < ?', gmdate('Y-m-d\TH:i:s\Z'));
  return $t;
}
function current_user(): ?array {
  $t = bearer();
  if ($t === '') return null;
  $s = get('SELECT * FROM sessions WHERE token = ?', $t);
  if (!$s || $s['expires_at'] < gmdate('Y-m-d\TH:i:s\Z')) return null;
  $u = get('SELECT id, name, username, role, phone, active FROM users WHERE id = ?', $s['user_id']);
  return $u && $u['active'] ? $u : null;
}
function hash_pw(string $pw): string { return password_hash($pw, PASSWORD_DEFAULT); }

// ---------- request ----------
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
// Many shared hosts block PUT/DELETE, so the page sends POST with _m=PUT|DELETE
if ($method === 'POST' && in_array($_GET['_m'] ?? '', ['PUT', 'DELETE'], true)) $method = $_GET['_m'];
$path = '/' . trim((string)($_GET['r'] ?? ''), '/');
$Q = $_GET; unset($Q['r'], $Q['_m']);
$raw = file_get_contents('php://input');
$B = $raw !== '' && $raw !== false ? json_decode($raw, true) : [];
if (!is_array($B)) $B = [];
$U = null;

function route(string $m, string $pattern, ?array &$params): bool {
  global $method, $path;
  if ($m !== $method) return false;
  $re = '#^' . preg_replace('#:(\w+)#', '(?P<$1>\d+)', $pattern) . '$#';
  if (!preg_match($re, $path, $mm)) return false;
  $params = array_filter($mm, 'is_string', ARRAY_FILTER_USE_KEY);
  return true;
}
function need(string ...$roles): void { global $U; if (!in_array($U['role'], $roles, true)) throw new HttpError(403, 'You do not have permission for this'); }
function managers(): void { need('admin', 'manager'); }
function admins(): void { need('admin'); }
function must_exist(string $table, $id, string $what): void { if (!get("SELECT id FROM $table WHERE id = ?", $id)) throw new HttpError(404, "$what not found"); }

try {
  db();
  $p = null;

  // ----- public -----
  if (route('GET', '/health', $p)) out(['ok' => true]);
  if (route('GET', '/setup', $p)) out(['needed' => !get('SELECT id FROM users LIMIT 1')]);
  if (route('POST', '/setup', $p)) {
    if (get('SELECT id FROM users LIMIT 1')) throw new HttpError(403, 'Setup is already done');
    $name = str($B['name'] ?? '', 100) ?: 'Administrator'; $username = str($B['username'] ?? '', 50); $pw = str($B['password'] ?? '', 200);
    if ($username === '' || strlen($pw) < 6) throw bad('Choose a username and a password of at least 6 characters');
    $id = run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', $name, $username, hash_pw($pw), 'admin');
    if (!empty($B['company_name'])) set_setting('company_name', str($B['company_name'], 200));
    out(['token' => new_session($id)]);
  }
  if (route('POST', '/login', $p)) {
    $username = str($B['username'] ?? '', 100);
    $key = client_ip() . '|' . strtolower($username);
    $f = get('SELECT * FROM login_fails WHERE k = ?', $key);
    if ($f && $f['count'] >= 10 && time() - $f['first'] < 900) throw new HttpError(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    $u = get('SELECT * FROM users WHERE username = ? AND active = 1', $username);
    if (!$u || !password_verify(str($B['password'] ?? '', 200), $u['password_hash'])) {
      if (!$f || time() - $f['first'] > 900) run('INSERT OR REPLACE INTO login_fails (k, count, first) VALUES (?, 1, ?)', $key, time());
      else run('UPDATE login_fails SET count = count + 1 WHERE k = ?', $key);
      throw new HttpError(401, 'Wrong username or password');
    }
    run('DELETE FROM login_fails WHERE k = ?', $key);
    out(['token' => new_session($u['id']), 'user' => ['id' => $u['id'], 'name' => $u['name'], 'username' => $u['username'], 'role' => $u['role']]]);
  }

  // ----- signed in -----
  $U = current_user();
  if (!$U) throw new HttpError(401, 'Please sign in');

  if (route('POST', '/logout', $p)) { run('DELETE FROM sessions WHERE token = ?', bearer()); out(['ok' => true]); }
  if (route('GET', '/me', $p)) out($U);
  if (route('GET', '/meta', $p)) out([
    'user' => $U, 'settings' => all_settings(), 'statuses' => STATUSES, 'open_statuses' => OPEN_STATUSES, 'priorities' => PRIORITIES,
    'units' => array_keys(UNIT_TO_FT), 'rate_types' => RATE_TYPES, 'pay_modes' => PAY_MODES, 'expense_categories' => EXPENSE_CATEGORIES, 'task_kinds' => TASK_KINDS,
    'users' => all('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name'), 'roles' => ROLES,
  ]);
  if (route('POST', '/password', $p)) {
    $u = get('SELECT * FROM users WHERE id = ?', $U['id']);
    if (!password_verify(str($B['current'] ?? '', 200), $u['password_hash'])) throw bad('Current password is wrong');
    if (strlen(str($B['password'] ?? '', 200)) < 6) throw bad('New password must be at least 6 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hash_pw((string)$B['password']), $u['id']);
    out(['ok' => true]);
  }

  // settings & users
  if (route('PUT', '/settings', $p)) {
    admins();
    foreach (array_keys(default_settings()) as $k) if (array_key_exists($k, $B)) {
      $v = $B[$k];
      if ($k === 'gst_rate') $v = num($v);
      elseif ($k === 'sign_types') $v = array_values(array_filter(array_map(fn($s) => str($s, 100), is_array($v) ? $v : explode("\n", (string)$v)), fn($s) => $s !== ''));
      else $v = str($v, 3000);
      set_setting($k, $v);
    }
    out(all_settings());
  }
  if (route('GET', '/users', $p)) { managers(); out(all('SELECT id, name, username, role, phone, active, created_at FROM users ORDER BY active DESC, name')); }
  if (route('POST', '/users', $p)) {
    admins();
    $name = str($B['name'] ?? '', 100); $username = str($B['username'] ?? '', 50); $pw = str($B['password'] ?? '', 200);
    if ($name === '' || $username === '') throw bad('Name and username are required');
    if (strlen($pw) < 6) throw bad('Password must be at least 6 characters');
    if (get('SELECT id FROM users WHERE username = ?', $username)) throw bad('That username is taken');
    out(['id' => run('INSERT INTO users (name, username, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)', $name, $username, hash_pw($pw), one_of($B['role'] ?? '', ROLES, 'staff'), str($B['phone'] ?? '', 30))]);
  }
  if (route('PUT', '/users/:id', $p)) {
    admins();
    $u = get('SELECT * FROM users WHERE id = ?', $p['id']);
    if (!$u) throw new HttpError(404, 'User not found');
    $role = one_of($B['role'] ?? '', ROLES, $u['role']);
    $active = array_key_exists('active', $B) ? (truthy($B['active']) ? 1 : 0) : $u['active'];
    if ($u['id'] === $U['id'] && ($role !== 'admin' || !$active)) throw bad('You cannot remove your own admin access');
    run('UPDATE users SET name = ?, role = ?, phone = ?, active = ? WHERE id = ?', str($B['name'] ?? '', 100) ?: $u['name'], $role, str($B['phone'] ?? $u['phone'], 30), $active, $u['id']);
    if (!empty($B['password'])) {
      if (strlen((string)$B['password']) < 6) throw bad('Password must be at least 6 characters');
      run('UPDATE users SET password_hash = ? WHERE id = ?', hash_pw((string)$B['password']), $u['id']);
      run('DELETE FROM sessions WHERE user_id = ?', $u['id']);
    }
    if (!$active) run('DELETE FROM sessions WHERE user_id = ?', $u['id']);
    out(['ok' => true]);
  }

  // clients
  $CF = ['name', 'company', 'phone', 'email', 'address', 'gstin', 'notes'];
  if (route('GET', '/clients', $p)) {
    $q = '%' . str($Q['q'] ?? '', 100) . '%';
    $clients = all('SELECT * FROM clients WHERE name LIKE ? OR company LIKE ? OR phone LIKE ? ORDER BY name', $q, $q, $q);
    $by = [];
    foreach (with_totals(all("SELECT * FROM jobs WHERE client_id IS NOT NULL AND status != 'cancelled'")) as $j) {
      $x = $by[$j['client_id']] ?? ['jobs' => 0, 'open_jobs' => 0, 'billed' => 0, 'balance' => 0, 'last_job' => null];
      $x['jobs']++; if (in_array($j['status'], OPEN_STATUSES, true)) $x['open_jobs']++;
      $x['billed'] += $j['total']; if (!in_array($j['status'], PRE_ORDER, true)) $x['balance'] += $j['balance'];
      if (!$x['last_job'] || $j['enquiry_date'] > $x['last_job']) $x['last_job'] = $j['enquiry_date'];
      $by[$j['client_id']] = $x;
    }
    out(array_map(function ($c) use ($by) {
      $x = $by[$c['id']] ?? ['jobs' => 0, 'open_jobs' => 0, 'billed' => 0, 'balance' => 0, 'last_job' => null];
      return array_merge($c, $x, ['billed' => r2($x['billed']), 'balance' => r2($x['balance'])]);
    }, $clients));
  }
  if (route('GET', '/clients/:id', $p)) {
    $c = get('SELECT * FROM clients WHERE id = ?', $p['id']);
    if (!$c) throw new HttpError(404, 'Client not found');
    $c['jobs'] = with_totals(all(JOB_SELECT . ' WHERE j.client_id = ? ORDER BY j.id DESC', $c['id']));
    out($c);
  }
  if (route('POST', '/clients', $p)) {
    if (str($B['name'] ?? '') === '') throw bad('Client name is required');
    out(['id' => run('INSERT INTO clients (' . implode(', ', $CF) . ') VALUES (' . placeholders($CF) . ')', ...array_map(fn($k) => str($B[$k] ?? ''), $CF))]);
  }
  if (route('PUT', '/clients/:id', $p)) {
    must_exist('clients', $p['id'], 'Client');
    if (str($B['name'] ?? '') === '') throw bad('Client name is required');
    run('UPDATE clients SET ' . implode(', ', array_map(fn($k) => "$k = ?", $CF)) . ' WHERE id = ?', ...array_merge(array_map(fn($k) => str($B[$k] ?? ''), $CF), [$p['id']]));
    out(['ok' => true]);
  }
  if (route('DELETE', '/clients/:id', $p)) {
    managers();
    if (get('SELECT id FROM jobs WHERE client_id = ? LIMIT 1', $p['id'])) throw bad('This client has jobs. Delete or move those jobs first.');
    run('DELETE FROM clients WHERE id = ?', $p['id']);
    out(['ok' => true]);
  }

  // jobs
  if (route('GET', '/jobs', $p)) {
    $w = []; $a = [];
    $st = $Q['status'] ?? '';
    if ($st === 'open') { $w[] = 'j.status IN (' . placeholders(OPEN_STATUSES) . ')'; array_push($a, ...OPEN_STATUSES); }
    elseif ($st !== '') { $w[] = 'j.status = ?'; $a[] = $st; }
    foreach (['client_id' => 'j.client_id = ?', 'assigned_to' => 'j.assigned_to = ?', 'from' => 'j.enquiry_date >= ?', 'to' => 'j.enquiry_date <= ?'] as $k => $cond)
      if (($Q[$k] ?? '') !== '') { $w[] = $cond; $a[] = $Q[$k]; }
    if (($Q['q'] ?? '') !== '') {
      $s = '%' . str($Q['q'], 100) . '%';
      $w[] = '(j.job_no LIKE ? OR j.title LIKE ? OR j.site_location LIKE ? OR j.job_type LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.company LIKE ?)';
      array_push($a, $s, $s, $s, $s, $s, $s, $s);
    }
    $jobs = with_totals(all(JOB_SELECT . ($w ? ' WHERE ' . implode(' AND ', $w) : '') . ' ORDER BY j.id DESC', ...$a));
    if (!empty($Q['overdue'])) $jobs = array_filter($jobs, fn($j) => $j['overdue']);
    if (!empty($Q['unpaid'])) $jobs = array_filter($jobs, fn($j) => $j['balance'] > 0.5 && !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'cancelled'], true));
    out(array_values($jobs));
  }
  if (route('GET', '/jobs/:id', $p)) out(load_job($p['id']));
  if (route('POST', '/jobs', $p)) {
    $id = tx(function () use (&$B, $U) {
      if (empty($B['client_id']) && is_array($B['new_client'] ?? null) && str($B['new_client']['name'] ?? '') !== '') {
        $nc = $B['new_client'];
        $B['client_id'] = run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', str($nc['name'], 200), str($nc['phone'] ?? '', 30), str($nc['company'] ?? '', 200), str($nc['address'] ?? '', 500));
      }
      return create_job($B, $U);
    });
    out(load_job($id));
  }
  if (route('PUT', '/jobs/:id', $p)) { tx(fn() => update_job($p['id'], $B, $U)); out(load_job($p['id'])); }
  if (route('POST', '/jobs/:id/duplicate', $p)) {
    $j = load_job($p['id']);
    $id = tx(fn() => create_job(array_merge($j, ['job_no' => '', 'status' => 'enquiry', 'enquiry_date' => today(), 'due_date' => null, 'completed_date' => null, 'title' => $j['title'] . ' (copy)']), $U));
    out(load_job($id));
  }
  if (route('POST', '/jobs/:id/notes', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $t = str($B['text'] ?? '', 2000);
    if ($t === '') throw bad('Write a note first');
    log_activity($p['id'], $U, $t);
    out(load_job($p['id']));
  }
  if (route('DELETE', '/jobs/:id', $p)) { managers(); run('DELETE FROM jobs WHERE id = ?', $p['id']); out(['ok' => true]); }

  // payments
  if (route('POST', '/jobs/:id/payments', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $amount = num($B['amount'] ?? 0);
    if (!$amount) throw bad('Enter the amount received');
    $mode = one_of($B['mode'] ?? '', PAY_MODES, 'cash');
    run('INSERT INTO payments (job_id, date, amount, mode, reference, notes) VALUES (?, ?, ?, ?, ?, ?)', $p['id'], date_or_null($B['date'] ?? null) ?: today(), $amount, $mode, str($B['reference'] ?? '', 200), str($B['notes'] ?? '', 500));
    log_activity($p['id'], $U, "Payment received: $amount ($mode)");
    out(load_job($p['id']));
  }
  if (route('GET', '/payments', $p)) {
    out(all('SELECT p.*, j.job_no, j.title, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id
      WHERE p.date BETWEEN ? AND ? ORDER BY p.date DESC, p.id DESC', date_or_null($Q['from'] ?? null) ?: '0000-01-01', date_or_null($Q['to'] ?? null) ?: '9999-12-31'));
  }
  if (route('DELETE', '/payments/:id', $p)) {
    managers();
    $pay = get('SELECT * FROM payments WHERE id = ?', $p['id']);
    if (!$pay) throw new HttpError(404, 'Payment not found');
    run('DELETE FROM payments WHERE id = ?', $pay['id']);
    log_activity($pay['job_id'], $U, "Payment of {$pay['amount']} on {$pay['date']} deleted");
    out(load_job($pay['job_id']));
  }

  // expenses
  $cleanExpense = function (array $b) {
    $amount = num($b['amount'] ?? 0);
    if (!$amount) throw bad('Enter the expense amount');
    if (!empty($b['job_id']) && !get('SELECT id FROM jobs WHERE id = ?', $b['job_id'])) throw bad('Job not found');
    return [!empty($b['job_id']) ? (int)num($b['job_id']) : null, date_or_null($b['date'] ?? null) ?: today(), one_of($b['category'] ?? '', EXPENSE_CATEGORIES, 'other'), str($b['description'] ?? '', 500), str($b['vendor'] ?? '', 200), $amount];
  };
  if (route('GET', '/expenses', $p)) {
    out(all('SELECT e.*, j.job_no, j.title AS job_title FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id WHERE e.date BETWEEN ? AND ? ORDER BY e.date DESC, e.id DESC',
      date_or_null($Q['from'] ?? null) ?: '0000-01-01', date_or_null($Q['to'] ?? null) ?: '9999-12-31'));
  }
  if (route('POST', '/expenses', $p)) {
    $v = $cleanExpense($B);
    $id = run('INSERT INTO expenses (job_id, date, category, description, vendor, amount) VALUES (?, ?, ?, ?, ?, ?)', ...$v);
    if ($v[0]) log_activity($v[0], $U, "Expense added: {$v[2]} {$v[5]}");
    out(['id' => $id]);
  }
  if (route('PUT', '/expenses/:id', $p)) {
    must_exist('expenses', $p['id'], 'Expense');
    run('UPDATE expenses SET job_id = ?, date = ?, category = ?, description = ?, vendor = ?, amount = ? WHERE id = ?', ...array_merge($cleanExpense($B), [$p['id']]));
    out(['ok' => true]);
  }
  if (route('DELETE', '/expenses/:id', $p)) { managers(); run('DELETE FROM expenses WHERE id = ?', $p['id']); out(['ok' => true]); }

  // tasks
  $cleanTask = fn(array $b) => [one_of($b['kind'] ?? '', TASK_KINDS, 'other'), date_or_null($b['date'] ?? null), str($b['time'] ?? '', 10), !empty($b['assigned_to']) ? (int)num($b['assigned_to']) : null, truthy($b['done'] ?? 0) ? 1 : 0, str($b['notes'] ?? '', 1000)];
  if (route('GET', '/tasks', $p)) {
    $w = []; $a = [];
    foreach (['from' => 't.date >= ?', 'to' => 't.date <= ?', 'assigned_to' => 't.assigned_to = ?'] as $k => $cond) if (($Q[$k] ?? '') !== '') { $w[] = $cond; $a[] = $Q[$k]; }
    if (($Q['done'] ?? '') !== '') { $w[] = 't.done = ?'; $a[] = $Q['done'] === '1' ? 1 : 0; }
    out(all('SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, j.status AS job_status, c.name AS client_name, c.phone AS client_phone
      FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id'
      . ($w ? ' WHERE ' . implode(' AND ', $w) : '') . ' ORDER BY t.date IS NULL, t.date, t.time, t.id', ...$a));
  }
  if (route('POST', '/jobs/:id/tasks', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $v = $cleanTask($B);
    run('INSERT INTO tasks (job_id, kind, date, time, assigned_to, done, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', $p['id'], ...$v);
    log_activity($p['id'], $U, 'Scheduled ' . str_replace('_', ' ', $v[0]) . ($v[1] ? ' on ' . $v[1] : ''));
    out(load_job($p['id']));
  }
  if (route('PUT', '/tasks/:id', $p)) {
    $t = get('SELECT * FROM tasks WHERE id = ?', $p['id']);
    if (!$t) throw new HttpError(404, 'Task not found');
    $v = $cleanTask(array_merge($t, $B));
    run('UPDATE tasks SET kind = ?, date = ?, time = ?, assigned_to = ?, done = ?, notes = ? WHERE id = ?', ...array_merge($v, [$t['id']]));
    if ($v[4] && !$t['done']) log_activity($t['job_id'], $U, str_replace('_', ' ', $v[0]) . ' done');
    out(load_job($t['job_id']));
  }
  if (route('DELETE', '/tasks/:id', $p)) {
    $t = get('SELECT * FROM tasks WHERE id = ?', $p['id']);
    if (!$t) throw new HttpError(404, 'Task not found');
    run('DELETE FROM tasks WHERE id = ?', $t['id']);
    out(load_job($t['job_id']));
  }

  // rate card
  $cleanRate = function (array $b) {
    if (str($b['name'] ?? '') === '') throw bad('Name is required');
    return [str($b['name'], 200), str($b['sign_type'] ?? '', 100), str($b['material'] ?? '', 200), one_of($b['rate_type'] ?? '', RATE_TYPES, 'sqft'), num($b['rate'] ?? 0), str($b['notes'] ?? '', 500)];
  };
  if (route('GET', '/rates', $p)) out(all('SELECT * FROM rates ORDER BY sign_type, name'));
  if (route('POST', '/rates', $p)) { managers(); out(['id' => run('INSERT INTO rates (name, sign_type, material, rate_type, rate, notes) VALUES (?, ?, ?, ?, ?, ?)', ...$cleanRate($B))]); }
  if (route('PUT', '/rates/:id', $p)) { managers(); run('UPDATE rates SET name = ?, sign_type = ?, material = ?, rate_type = ?, rate = ?, notes = ? WHERE id = ?', ...array_merge($cleanRate($B), [$p['id']])); out(['ok' => true]); }
  if (route('DELETE', '/rates/:id', $p)) { managers(); run('DELETE FROM rates WHERE id = ?', $p['id']); out(['ok' => true]); }

  // dashboard & reports
  if (route('GET', '/dashboard', $p)) {
    $t = today(); $month = substr($t, 0, 7) . '-01'; $weekEnd = date('Y-m-d', strtotime('+7 days'));
    $jobs = with_totals(all(JOB_SELECT . " WHERE j.status != 'cancelled'"));
    $open = array_values(array_filter($jobs, fn($j) => in_array($j['status'], OPEN_STATUSES, true)));
    $counts = array_fill_keys(STATUSES, 0);
    foreach (all('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status') as $r) $counts[$r['status']] = $r['n'];
    $recv = array_values(array_filter($jobs, fn($j) => !in_array($j['status'], PRE_ORDER, true) && $j['balance'] > 0.5));
    $sumTotal = fn($list) => r2(array_sum(array_column($list, 'total')));
    $overdue = array_values(array_filter($open, fn($j) => $j['overdue'])); usort($overdue, fn($a, $b) => strcmp($a['due_date'], $b['due_date']));
    $soon = array_values(array_filter($open, fn($j) => $j['due_date'] && $j['due_date'] >= $t && $j['due_date'] <= $weekEnd)); usort($soon, fn($a, $b) => strcmp($a['due_date'], $b['due_date']));
    $top = $recv; usort($top, fn($a, $b) => $b['balance'] <=> $a['balance']);
    $recent = $jobs; usort($recent, fn($a, $b) => $b['id'] <=> $a['id']);
    out([
      'counts' => $counts, 'open_jobs' => count($open),
      'open_value' => $sumTotal(array_filter($open, fn($j) => !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'on_hold'], true))),
      'pipeline_value' => $sumTotal(array_filter($open, fn($j) => in_array($j['status'], PRE_ORDER, true))),
      'receivable' => r2(array_sum(array_column($recv, 'balance'))),
      'collected_month' => r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE date >= ?', $month)['s']),
      'expenses_month' => r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE date >= ?', $month)['s']),
      'completed_month' => count(array_filter($jobs, fn($j) => $j['status'] === 'completed' && $j['completed_date'] >= $month)),
      'overdue' => array_slice($overdue, 0, 20), 'due_soon' => array_slice($soon, 0, 20),
      'today_tasks' => all('SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, c.name AS client_name, c.phone AS client_phone FROM tasks t JOIN jobs j ON j.id = t.job_id
        LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id WHERE t.done = 0 AND t.date <= ? ORDER BY t.date, t.time', $t),
      'top_receivable' => array_slice($top, 0, 10), 'recent' => array_slice($recent, 0, 8),
    ]);
  }
  if (route('GET', '/reports', $p)) {
    managers();
    $y = date('Y');
    out(report(date_or_null($Q['from'] ?? null) ?: "$y-01-01", date_or_null($Q['to'] ?? null) ?: "$y-12-31"));
  }

  // Excel: the browser builds and reads the .xlsx files; these give it the data
  if (route('GET', '/export', $p)) {
    managers();
    out([
      'jobs' => with_totals(all(JOB_SELECT . ' ORDER BY j.id')),
      'items' => array_map('decorate_item', all('SELECT i.*, j.job_no FROM job_items i JOIN jobs j ON j.id = i.job_id ORDER BY j.id, i.sort, i.id')),
      'clients' => all('SELECT * FROM clients ORDER BY name'),
      'payments' => all('SELECT p.*, j.job_no, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id ORDER BY p.date, p.id'),
      'expenses' => all('SELECT e.*, j.job_no FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id ORDER BY e.date, e.id'),
      'tasks' => all('SELECT t.*, j.job_no, j.site_location, u.name AS assigned_name FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to ORDER BY t.date, t.time'),
    ]);
  }
  if (route('POST', '/import/commit', $p)) {
    managers();
    @set_time_limit(300);
    out(tx(fn() => import_rows($B['rows'] ?? null, $B['mapping'] ?? [], is_array($B['defaults'] ?? null) ? $B['defaults'] : [], $U)));
  }

  throw new HttpError(404, 'Not found');
} catch (HttpError $e) {
  out(['error' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
  error_log('[signage] ' . $e);
  out(['error' => sg_error_text($e)], 500);
}
