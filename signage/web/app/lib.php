<?php
// Signage Work Manager (PHP edition) — database, helpers and calculations.

if (!defined('SG_ROOT')) { http_response_code(403); exit; }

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
  if (!is_file($file)) {
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
    if (!is_writable($dir)) throw new HttpError(500, 'The data folder is not writable. Set its permissions to 755 (or 775) in your hosting file manager.');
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
