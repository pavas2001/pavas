<?php
// PomCaff core: settings, SQLite database, JSON helpers, mobile-number login and sessions.
declare(strict_types=1);

const ROOT = __DIR__ . '/..';
define('DATA_DIR', getenv('POMCAFF_DATA_DIR') ?: ROOT . '/data');
define('UPLOAD_DIR', ROOT . '/uploads');

final class HttpError extends Exception
{
    public function __construct(public int $status, string $msg) { parent::__construct($msg); }
}

function cfg(string $key, $default = '')
{
    static $c = null;
    if ($c === null) $c = is_file(ROOT . '/config.php') ? (require ROOT . '/config.php') : [];
    $env = getenv(strtoupper($key));
    if ($env !== false && $env !== '') return $env;
    return $c[$key] ?? $default;
}

// ---------- database ----------
function db(): PDO
{
    static $pdo = null;
    if ($pdo) return $pdo;
    if (!extension_loaded('pdo_sqlite'))
        throw new HttpError(500, 'The server needs the PHP extension "pdo_sqlite". In hPanel open Advanced → PHP Configuration → PHP extensions and tick pdo_sqlite.');
    if (!is_dir(DATA_DIR)) mkdir(DATA_DIR, 0750, true);
    $pdo = new PDO('sqlite:' . DATA_DIR . '/pomcaff.db', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
    $pdo->exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    $pdo->exec(<<<SQL
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, phone TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('customer','owner')), name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE (phone, role));
CREATE TABLE IF NOT EXISTS otps (id INTEGER PRIMARY KEY, phone TEXT NOT NULL, role TEXT NOT NULL, code_hash TEXT NOT NULL, ip TEXT, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS otps_phone ON otps (phone, role, created_at);
CREATE INDEX IF NOT EXISTS otps_ip ON otps (ip, created_at);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cafes (id INTEGER PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('cafe','resto','hotel','bakery')), area TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT '', rating REAL, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS offers (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('coupon','combo')), title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', badge TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'OFF', items TEXT NOT NULL DEFAULT '', price INTEGER, original_price INTEGER, terms TEXT NOT NULL DEFAULT '', valid_until TEXT, photo TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, ai INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS offers_live ON offers (active, created_at);
CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_attempts (id INTEGER PRIMARY KEY, ip TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claims (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE, code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','redeemed')), created_at INTEGER NOT NULL, redeemed_at INTEGER, UNIQUE (user_id, offer_id));
CREATE TABLE IF NOT EXISTS menu_items (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL, original_price INTEGER, photo TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS menu_items_cafe ON menu_items (cafe_id, active);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', table_no TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', lines TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, promo_code TEXT NOT NULL DEFAULT '', promo_label TEXT NOT NULL DEFAULT '', claim_id INTEGER, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','accepted','ready','done','cancelled')), ip TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS orders_cafe ON orders (cafe_id, created_at);
CREATE INDEX IF NOT EXISTS orders_ip ON orders (ip, created_at);
CREATE TABLE IF NOT EXISTS wheel_prizes (id INTEGER PRIMARY KEY, cafe_id INTEGER REFERENCES cafes(id) ON DELETE CASCADE, discount_type TEXT NOT NULL DEFAULT '', discount_value INTEGER, min_bill INTEGER, valid_days INTEGER NOT NULL DEFAULT 14, weight INTEGER NOT NULL DEFAULT 10, active INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS spins (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE, prize_id INTEGER, label TEXT NOT NULL DEFAULT '', claim_id INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS spins_user ON spins (user_id, created_at);
CREATE TABLE IF NOT EXISTS draws (id INTEGER PRIMARY KEY, title TEXT NOT NULL, prize TEXT NOT NULL, cafe_id INTEGER REFERENCES cafes(id) ON DELETE SET NULL, photo TEXT NOT NULL DEFAULT '', ends_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','drawn')), winner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, winner_name TEXT NOT NULL DEFAULT '', drawn_at INTEGER, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS draw_entries (id INTEGER PRIMARY KEY, draw_id INTEGER NOT NULL REFERENCES draws(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, UNIQUE (draw_id, order_id));
SQL);
    // Columns added after the first release: promo codes, machine-readable discounts on coupons,
    // and 'prize' = a coupon won on the spin wheel (kept out of the public lists).
    $cols = array_column($pdo->query('PRAGMA table_info(offers)')->fetchAll(), 'name');
    foreach (['promo_code' => "TEXT NOT NULL DEFAULT ''", 'discount_type' => "TEXT NOT NULL DEFAULT ''", 'discount_value' => 'INTEGER', 'min_bill' => 'INTEGER', 'prize' => 'INTEGER NOT NULL DEFAULT 0'] as $col => $def)
        if (!in_array($col, $cols, true)) $pdo->exec("ALTER TABLE offers ADD COLUMN $col $def");
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 2 && function_exists('migrate_vouchers')) {
        migrate_vouchers($pdo);
        $pdo->exec('PRAGMA user_version = 2');
    }
    return $pdo;
}
function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }
function all(string $sql, array $p = []): array { return q($sql, $p)->fetchAll(); }
function one(string $sql, array $p = []): ?array { $r = q($sql, $p)->fetch(); return $r === false ? null : $r; }
function run(string $sql, array $p = []): int { q($sql, $p); return (int) db()->lastInsertId(); }
function tx(callable $fn)
{
    db()->beginTransaction();
    try { $r = $fn(); db()->commit(); return $r; } catch (Throwable $e) { db()->rollBack(); throw $e; }
}
function now_ms(): int { return (int) floor(microtime(true) * 1000); }

// ---------- request helpers ----------
function body(): array
{
    static $b = null;
    if ($b === null) {
        $raw = file_get_contents('php://input') ?: '';
        if (strlen($raw) > 8 * 1024 * 1024) throw new HttpError(413, 'That upload is too large.');
        $b = $raw === '' ? [] : json_decode($raw, true);
        if (!is_array($b)) throw new HttpError(400, 'Bad request.');
    }
    return $b;
}
function str($v, int $max): string { return mb_substr(trim(is_scalar($v) ? (string) $v : ''), 0, $max); }
function int_or_null($v): ?int
{
    if (is_int($v)) $n = $v; elseif (is_string($v) && preg_match('/^\d+$/', trim($v))) $n = (int) trim($v); else return null;
    return $n >= 0 && $n < 10000000 ? $n : null;
}
function client_ip(): string { return $_SERVER['REMOTE_ADDR'] ?? ''; }

// ---------- login codes & sessions ----------
const OTP_TTL_MS = 600000;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_DAYS = 30;
const COOKIE = 'pc_session';

function secret(): string
{
    static $s = null;
    if ($s) return $s;
    $f = DATA_DIR . '/secret.key';
    if (!is_dir(DATA_DIR)) mkdir(DATA_DIR, 0750, true);
    if (is_file($f)) return $s = trim(file_get_contents($f));
    $s = bin2hex(random_bytes(32));
    file_put_contents($f, $s);
    @chmod($f, 0600);
    return $s;
}
function hmac(string $v): string { return hash_hmac('sha256', $v, secret()); }

function whatsapp_configured(): bool { return cfg('whatsapp_token') !== '' && cfg('whatsapp_phone_number_id') !== '' && cfg('whatsapp_template') !== ''; }
function sms_configured(): bool { return cfg('twilio_account_sid') !== '' && cfg('twilio_auth_token') !== '' && cfg('twilio_from') !== ''; }
function test_mode(): bool { return !whatsapp_configured() && !sms_configured(); }
function otp_channel(): string { return whatsapp_configured() ? 'whatsapp' : (sms_configured() ? 'sms' : 'test'); }

function norm_phone($input): ?string
{
    $raw = trim(is_scalar($input) ? (string) $input : '');
    $d = preg_replace('/\D/', '', $raw);
    if (preg_match('/^[6-9]\d{9}$/', $d)) return '+91' . $d;
    if (preg_match('/^0[6-9]\d{9}$/', $d)) return '+91' . substr($d, 1);
    if (preg_match('/^91[6-9]\d{9}$/', $d)) return '+' . $d;
    if (str_starts_with($raw, '+') && preg_match('/^\d{8,15}$/', $d) && !str_starts_with($d, '91')) return '+' . $d;
    return null;
}

function send_sms(string $to, string $text): void
{
    $sid = (string) cfg('twilio_account_sid');
    $ch = curl_init('https://api.twilio.com/2010-04-01/Accounts/' . rawurlencode($sid) . '/Messages.json');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_USERPWD => $sid . ':' . cfg('twilio_auth_token'),
        CURLOPT_POSTFIELDS => http_build_query(['To' => $to, 'From' => cfg('twilio_from'), 'Body' => $text]),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
    ]);
    curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($code < 200 || $code >= 300) throw new HttpError(502, 'Could not send the SMS right now. Please try again.');
}

// WhatsApp Cloud API (Meta). Sends an approved "Authentication" template whose body is
// "{{1}} is your verification code" and which has a Copy code button.
function send_whatsapp(string $to, string $code): bool
{
    $ver = (string) cfg('whatsapp_api_version', 'v23.0');
    $url = 'https://graph.facebook.com/' . rawurlencode($ver) . '/' . rawurlencode((string) cfg('whatsapp_phone_number_id')) . '/messages';
    $payload = [
        'messaging_product' => 'whatsapp',
        'to' => ltrim($to, '+'),
        'type' => 'template',
        'template' => [
            'name' => (string) cfg('whatsapp_template'),
            'language' => ['code' => (string) cfg('whatsapp_template_lang', 'en')],
            'components' => [
                ['type' => 'body', 'parameters' => [['type' => 'text', 'text' => $code]]],
                ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [['type' => 'text', 'text' => $code]]],
            ],
        ],
    ];
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . cfg('whatsapp_token'), 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($payload),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
    ]);
    $res = curl_exec($ch);
    $http = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($http >= 200 && $http < 300) return true;
    error_log('PomCaff WhatsApp send failed (' . $http . '): ' . substr((string) $res, 0, 500));
    return false;
}

function request_otp($phoneIn, $role): array
{
    $phone = norm_phone($phoneIn);
    if (!$phone) throw new HttpError(400, 'Enter a valid mobile number.');
    if (!in_array($role, ['customer', 'owner'], true)) throw new HttpError(400, 'Unknown account type.');
    $existing = one('SELECT id FROM users WHERE phone = ? AND role = ?', [$phone, $role]);
    // Diners: a new number gets an account when the code is checked. Café owners are added by the
    // website admin only, so an unknown owner number is refused here.
    if ($role === 'owner' && !$existing) throw new HttpError(404, 'This number is not listed as a café owner. Contact PomCaff to list your café.');
    $isNew = !$existing;

    $hourAgo = now_ms() - 3600000;
    if (one('SELECT COUNT(*) n FROM otps WHERE phone = ? AND created_at > ?', [$phone, $hourAgo])['n'] >= 5)
        throw new HttpError(429, 'Too many codes requested for this number. Try again in an hour.');
    if (one('SELECT COUNT(*) n FROM otps WHERE ip = ? AND created_at > ?', [client_ip(), $hourAgo])['n'] >= 30)
        throw new HttpError(429, 'Too many codes requested. Try again later.');

    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    run('UPDATE otps SET used = 1 WHERE phone = ? AND role = ? AND used = 0', [$phone, $role]);
    run('INSERT INTO otps (phone, role, code_hash, ip, expires_at, created_at) VALUES (?,?,?,?,?,?)',
        [$phone, $role, hmac("$phone|$role|$code"), client_ip(), now_ms() + OTP_TTL_MS, now_ms()]);

    if (test_mode()) return ['phone' => $phone, 'isNew' => $isNew, 'testMode' => true, 'testCode' => $code, 'channel' => 'test'];
    if (whatsapp_configured()) {
        if (send_whatsapp($phone, $code)) return ['phone' => $phone, 'isNew' => $isNew, 'testMode' => false, 'channel' => 'whatsapp'];
        if (!sms_configured()) throw new HttpError(502, 'Could not send the WhatsApp code. Check that this number uses WhatsApp, then try again.');
    }
    send_sms($phone, "$code is your PomCaff code. It expires in 10 minutes. Do not share it.");
    return ['phone' => $phone, 'isNew' => $isNew, 'testMode' => false, 'channel' => 'sms'];
}

// How cafés reach the PomCaff team to get listed (set in config.php).
function contact_info(): array
{
    $digits = fn($v) => preg_replace('/\D/', '', (string) $v);
    $wa = $digits(cfg('contact_whatsapp'));
    if (strlen($wa) === 10) $wa = '91' . $wa;
    $email = trim((string) cfg('contact_email'));
    return [
        'whatsapp' => $wa,
        'phone' => trim((string) cfg('contact_phone')),
        'email' => filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : '',
    ];
}

function check_otp(string $phone, string $role, $code): void
{
    $row = one('SELECT * FROM otps WHERE phone = ? AND role = ? AND used = 0 ORDER BY id DESC LIMIT 1', [$phone, $role]);
    if (!$row || $row['expires_at'] < now_ms()) throw new HttpError(400, 'This code has expired. Request a new one.');
    if ($row['attempts'] >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong attempts. Request a new code.');
    $given = trim(is_scalar($code) ? (string) $code : '');
    if (!hash_equals($row['code_hash'], hmac("$phone|$role|$given"))) {
        run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', [$row['id']]);
        throw new HttpError(400, 'That code is not right. Check it and try again.');
    }
    run('UPDATE otps SET used = 1 WHERE id = ?', [$row['id']]);
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

function start_session(int $userId): void
{
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)', [hmac($token), $userId, now_ms() + SESSION_DAYS * 86400000]);
    setcookie(COOKIE, $token, ['expires' => time() + SESSION_DAYS * 86400, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => is_https()]);
}

function current_user(): ?array
{
    static $u = false;
    if ($u !== false) return $u;
    $u = null;
    $token = $_COOKIE[COOKIE] ?? '';
    if ($token !== '') {
        $row = one('SELECT u.id, u.phone, u.role, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', [hmac($token)]);
        if ($row && $row['expires_at'] > now_ms()) $u = ['id' => (int) $row['id'], 'phone' => $row['phone'], 'role' => $row['role'], 'name' => $row['name']];
    }
    return $u;
}

function end_session(): void
{
    $token = $_COOKIE[COOKIE] ?? '';
    if ($token !== '') run('DELETE FROM sessions WHERE token_hash = ?', [hmac($token)]);
    setcookie(COOKIE, '', ['expires' => time() - 3600, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => is_https()]);
}

function require_role(string $role): array
{
    $u = current_user();
    if (!$u) throw new HttpError(401, 'Please log in first.');
    if ($u['role'] !== $role) throw new HttpError(403, $role === 'owner' ? 'This needs a café owner account.' : 'This needs a customer account.');
    return $u;
}
