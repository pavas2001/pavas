<?php
// Pixberry partner portal: Pixberry and its resellers see every PIXBN café, its licence end date and renewals.
// Licence keys are still created only in the License Manager on Pixberry's own computer; this portal only checks them.
declare(strict_types=1);
const PP_VERSION = '1.0.0';
date_default_timezone_set('Asia/Kolkata');
ini_set('display_errors', '0');
if (is_file(__DIR__ . '/config.php')) require __DIR__ . '/config.php';
function pp_installed(): bool { return defined('PP_DB_HOST'); }

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $pdo = new PDO('mysql:host=' . PP_DB_HOST . ';dbname=' . PP_DB_NAME . ';charset=utf8mb4', PP_DB_USER, PP_DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
    return $pdo;
}
function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }
function out($d, int $code = 200): never { http_response_code($code); header('Content-Type: application/json; charset=utf-8'); echo json_encode($d, JSON_UNESCAPED_UNICODE); exit; }
function fail(string $m, int $code = 400): never { out(['error' => $m], $code); }

function pp_schema(): void {
    db()->exec("CREATE TABLE IF NOT EXISTS pp_users (id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(40) NOT NULL UNIQUE, pass VARCHAR(255) NOT NULL,
        name VARCHAR(80) NOT NULL, phone VARCHAR(20) NOT NULL DEFAULT '', area VARCHAR(80) NOT NULL DEFAULT '', role VARCHAR(10) NOT NULL DEFAULT 'reseller',
        commission DECIMAL(5,2) NOT NULL DEFAULT 0, active TINYINT NOT NULL DEFAULT 1, created_at INT NOT NULL, last_login INT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    db()->exec("CREATE TABLE IF NOT EXISTS pp_cafes (id INT AUTO_INCREMENT PRIMARY KEY, lid VARCHAR(40) NULL UNIQUE, cafe VARCHAR(120) NOT NULL DEFAULT '', domain VARCHAR(120) NOT NULL,
        phone VARCHAR(20) NOT NULL DEFAULT '', city VARCHAR(60) NOT NULL DEFAULT '', reseller_id INT NULL, plan VARCHAR(40) NOT NULL DEFAULT '', start DATE NULL, exp DATE NULL,
        lkey TEXT NULL, notes VARCHAR(300) NOT NULL DEFAULT '', status VARCHAR(12) NOT NULL DEFAULT '', version VARCHAR(20) NOT NULL DEFAULT '', trial_left INT NULL,
        last_seen INT NULL, created_at INT NOT NULL, INDEX (domain), INDEX (reseller_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    db()->exec("CREATE TABLE IF NOT EXISTS pp_requests (id INT AUTO_INCREMENT PRIMARY KEY, kind VARCHAR(8) NOT NULL, cafe_id INT NULL, reseller_id INT NULL,
        cafe VARCHAR(120) NOT NULL, domain VARCHAR(120) NOT NULL, phone VARCHAR(20) NOT NULL DEFAULT '', city VARCHAR(60) NOT NULL DEFAULT '', plan VARCHAR(40) NOT NULL DEFAULT 'Yearly',
        months INT NOT NULL DEFAULT 12, amount DECIMAL(10,2) NOT NULL DEFAULT 0, pay_ref VARCHAR(60) NOT NULL DEFAULT '', note VARCHAR(300) NOT NULL DEFAULT '',
        status VARCHAR(10) NOT NULL DEFAULT 'pending', lkey TEXT NULL, exp DATE NULL, created_at INT NOT NULL, done_at INT NULL, INDEX (status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    db()->exec("CREATE TABLE IF NOT EXISTS pp_settings (k VARCHAR(40) PRIMARY KEY, v TEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    db()->exec("CREATE TABLE IF NOT EXISTS pp_hits (k VARCHAR(80) NOT NULL, t INT NOT NULL, INDEX (k, t)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
function setting(string $k, string $d = ''): string { $v = q('SELECT v FROM pp_settings WHERE k = ?', [$k])->fetchColumn(); return $v === false ? $d : (string)$v; }
function set_setting(string $k, string $v): void { q('INSERT INTO pp_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]); }
function throttle(string $k, int $max, int $secs): void {
    $k = $k . ':' . ($_SERVER['REMOTE_ADDR'] ?? '');
    q('DELETE FROM pp_hits WHERE t < ?', [time() - 3600]);
    if ((int)q('SELECT COUNT(*) FROM pp_hits WHERE k = ? AND t > ?', [$k, time() - $secs])->fetchColumn() >= $max) fail('Too many tries. Wait a minute.', 429);
    q('INSERT INTO pp_hits (k, t) VALUES (?, ?)', [$k, time()]);
}
function clean_domain(string $d): string { return preg_replace('/^www\./', '', strtolower(trim(preg_replace('#^https?://|/.*$#i', '', trim($d))))); }

// ---------- licence keys (PBX1.<payload>.<signature>), checked with the public key from license_key.php ----------
function b64u_dec(string $s) { return base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true); }
function ecdsa_raw_to_der(string $raw): string {
    $int = function (string $x): string { $x = ltrim($x, "\0"); if ($x === '' ) $x = "\0"; if (ord($x[0]) > 0x7f) $x = "\0" . $x; return "\x02" . chr(strlen($x)) . $x; };
    $seq = $int(substr($raw, 0, 32)) . $int(substr($raw, 32, 32));
    return "\x30" . chr(strlen($seq)) . $seq;
}
function pubkey(): string { $p = setting('pubkey'); return preg_match('/-----BEGIN PUBLIC KEY-----.+-----END PUBLIC KEY-----/s', $p, $m) ? $m[0] : ''; }
/** [payload, error] */
function key_decode(string $key): array {
    $key = preg_replace('/\s+/', '', $key); $pub = pubkey();
    if ($pub === '') return [null, 'Add your public key in Settings first (the text inside license_key.php).'];
    $p = explode('.', $key);
    if (count($p) !== 3 || $p[0] !== 'PBX1') return [null, 'That is not a PIXBN licence key (it starts with PBX1).'];
    $raw = b64u_dec($p[2]); $json = b64u_dec($p[1]);
    if ($raw === false || strlen($raw) !== 64 || $json === false) return [null, 'The licence key is incomplete.'];
    if (@openssl_verify($p[0] . '.' . $p[1], ecdsa_raw_to_der($raw), $pub, OPENSSL_ALGO_SHA256) !== 1) return [null, 'This key was not made by your License Manager (signature check failed).'];
    $d = json_decode($json, true);
    if (!is_array($d) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($d['exp'] ?? '')) || empty($d['lid'])) return [null, 'This licence key is damaged.'];
    return [$d, null];
}
/** Save a verified key on its café (made if new) and return the café id. */
function store_key(string $key, array $d, array $extra = []): int {
    $dom = clean_domain((string)($d['domain'] ?? ''));
    $row = q('SELECT id FROM pp_cafes WHERE lid = ?', [$d['lid']])->fetch() ?: q('SELECT id FROM pp_cafes WHERE lid IS NULL AND domain = ? LIMIT 1', [$dom])->fetch();
    $f = ['lid' => (string)$d['lid'], 'cafe' => mb_substr((string)($d['cafe'] ?? ''), 0, 120), 'domain' => $dom, 'plan' => mb_substr((string)($d['plan'] ?? ''), 0, 40),
          'start' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($d['start'] ?? '')) ? $d['start'] : null, 'exp' => $d['exp'], 'lkey' => preg_replace('/\s+/', '', $key)];
    foreach (['phone', 'city', 'reseller_id'] as $k) if (isset($extra[$k]) && $extra[$k] !== '' && $extra[$k] !== null) $f[$k] = $extra[$k];
    if ($row) { q('UPDATE pp_cafes SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $row['id']]); return (int)$row['id']; }
    $f['created_at'] = time();
    q('INSERT INTO pp_cafes (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    return (int)db()->lastInsertId();
}

// ---------- sign-in ----------
function start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('ppsid');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict', 'secure' => !empty($_SERVER['HTTPS'])]);
    session_start();
}
function me(): ?array {
    start_session();
    if (empty($_SESSION['uid'])) return null;
    $u = q('SELECT id, username, name, phone, area, role, commission, active FROM pp_users WHERE id = ?', [$_SESSION['uid']])->fetch();
    return $u && $u['active'] ? $u : null;
}
function need(bool $owner = false): array {
    $u = me(); if (!$u) fail('Please sign in.', 401);
    if ($owner && $u['role'] !== 'owner') fail('Only Pixberry can do this.', 403);
    return $u;
}
