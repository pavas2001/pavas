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
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL CHECK (role IN ('customer','owner')), name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cafes (id INTEGER PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('cafe','resto','hotel','bakery')), area TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', photo TEXT NOT NULL DEFAULT '', rating REAL, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS offers (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('coupon','combo')), title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', badge TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT 'OFF', items TEXT NOT NULL DEFAULT '', price INTEGER, original_price INTEGER, terms TEXT NOT NULL DEFAULT '', valid_until TEXT, photo TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, ai INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS offers_live ON offers (active, created_at);
CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_attempts (id INTEGER PRIMARY KEY, ip TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claims (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE, code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','redeemed')), created_at INTEGER NOT NULL, redeemed_at INTEGER, expires_on TEXT, spin_order_id INTEGER, redeemed_order_id INTEGER);
CREATE TABLE IF NOT EXISTS menu_items (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL, original_price INTEGER, photo TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS menu_items_cafe ON menu_items (cafe_id, active);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', table_no TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', lines TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, promo_code TEXT NOT NULL DEFAULT '', promo_label TEXT NOT NULL DEFAULT '', claim_id INTEGER, status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','accepted','ready','done','cancelled')), ip TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS orders_cafe ON orders (cafe_id, created_at);
CREATE INDEX IF NOT EXISTS orders_ip ON orders (ip, created_at);
CREATE TABLE IF NOT EXISTS spins (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE, prize_id INTEGER, label TEXT NOT NULL DEFAULT '', claim_id INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS spins_user ON spins (user_id, created_at);
CREATE TABLE IF NOT EXISTS draws (id INTEGER PRIMARY KEY, title TEXT NOT NULL, prize TEXT NOT NULL, cafe_id INTEGER REFERENCES cafes(id) ON DELETE SET NULL, photo TEXT NOT NULL DEFAULT '', ends_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','drawn')), winner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, winner_name TEXT NOT NULL DEFAULT '', drawn_at INTEGER, sample INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ratings (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE, cafe_id INTEGER NOT NULL REFERENCES cafes(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL DEFAULT '', stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5), comment TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ratings_cafe ON ratings (cafe_id, created_at);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS draw_entries (id INTEGER PRIMARY KEY, draw_id INTEGER NOT NULL REFERENCES draws(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, UNIQUE (draw_id, order_id));
SQL);
    // Columns added after the first release: promo codes, machine-readable discounts on coupons,
    // 'prize' = an old wheel coupon (kept out of the public lists). Version 3: café portals (slug, phone, opening hours), per-café spin settings, coupon
    // validity (valid_days for won codes, stock, chance weight), diner order history and ratings.
    $add = [
        'offers' => ['promo_code' => "TEXT NOT NULL DEFAULT ''", 'discount_type' => "TEXT NOT NULL DEFAULT ''", 'discount_value' => 'INTEGER', 'min_bill' => 'INTEGER',
            'prize' => 'INTEGER NOT NULL DEFAULT 0', 'valid_days' => 'INTEGER', 'stock' => 'INTEGER', 'weight' => 'INTEGER NOT NULL DEFAULT 10'],
        'cafes' => ['slug' => "TEXT NOT NULL DEFAULT ''", 'phone' => "TEXT NOT NULL DEFAULT ''", 'hours' => "TEXT NOT NULL DEFAULT ''",
            'win_rate' => 'INTEGER', 'daily_win_cap' => 'INTEGER', 'rating_count' => 'INTEGER NOT NULL DEFAULT 0'],
        'orders' => ['user_id' => 'INTEGER'],
        'spins' => ['offer_id' => 'INTEGER', 'cafe_id' => 'INTEGER'],
    ];
    // Upgrades run once, inside one write lock, so two first visits at the same moment cannot
    // both try to change the tables.
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 3) {
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $ver = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
            if ($ver < 3) {
                foreach ($add as $table => $defs) {
                    $cols = array_column($pdo->query("PRAGMA table_info($table)")->fetchAll(), 'name');
                    foreach ($defs as $col => $def) if (!in_array($col, $cols, true)) $pdo->exec("ALTER TABLE $table ADD COLUMN $col $def");
                }
                $pdo->exec("CREATE UNIQUE INDEX IF NOT EXISTS cafes_slug ON cafes (slug) WHERE slug != '';
                    CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, created_at);");
                if ($ver < 2 && function_exists('migrate_vouchers')) migrate_vouchers($pdo);
                migrate_v3($pdo);
                $pdo->exec('CREATE INDEX IF NOT EXISTS claims_user ON claims (user_id, created_at); PRAGMA user_version = 3');
            }
            $pdo->exec('COMMIT');
        } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
    }
    // Version 4: log in with an email address (codes sent by email through Brevo). The users table
    // is rebuilt so the mobile number becomes optional. Foreign keys are paused while the table is
    // swapped, so sessions, cafés and codes that point at a user are kept.
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 4) {
        $pdo->exec('PRAGMA foreign_keys = OFF');
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() < 4) {
                migrate_v4($pdo);
                $pdo->exec('PRAGMA user_version = 4');
            }
            $pdo->exec('COMMIT');
        } catch (Throwable $e) { $pdo->exec('ROLLBACK'); $pdo->exec('PRAGMA foreign_keys = ON'); throw $e; }
        $pdo->exec('PRAGMA foreign_keys = ON');
    }
    return $pdo;
}
function migrate_v4(PDO $pdo): void
{
    $cols = array_column($pdo->query('PRAGMA table_info(users)')->fetchAll(), 'name');
    if (!in_array('email', $cols, true)) {
        $pdo->exec("CREATE TABLE users_new (id INTEGER PRIMARY KEY, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', role TEXT NOT NULL CHECK (role IN ('customer','owner')), name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
            INSERT INTO users_new (id, phone, role, name, created_at) SELECT id, phone, role, name, created_at FROM users;
            DROP TABLE users;
            ALTER TABLE users_new RENAME TO users;");
    }
    // Old mobile-number codes are useless now: start the codes table afresh.
    $pdo->exec("DROP TABLE IF EXISTS otps;
        CREATE TABLE otps (id INTEGER PRIMARY KEY, email TEXT NOT NULL, role TEXT NOT NULL, code_hash TEXT NOT NULL, ip TEXT, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
        CREATE INDEX otps_email ON otps (email, role, created_at);
        CREATE INDEX otps_ip ON otps (ip, created_at);
        CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email, role) WHERE email != '';");
    $bad = $pdo->query('PRAGMA foreign_key_check')->fetchAll();
    if ($bad) throw new RuntimeException('Upgrade stopped: ' . count($bad) . ' broken links between tables.');
}
/** One-time update to version 3. Coupon codes are now won on the spin wheel only: the old
 *  "one code per diner per coupon" rule goes, every code gets an end date, and every coupon
 *  gets an end date (30 days from now if it had none). Cafés get a web address (slug). */
function migrate_v3(PDO $pdo): void
{
    $cols = array_column($pdo->query('PRAGMA table_info(claims)')->fetchAll(), 'name');
    if (!in_array('expires_on', $cols, true)) {
        $pdo->exec("CREATE TABLE claims_new (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE, code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','redeemed')), created_at INTEGER NOT NULL, redeemed_at INTEGER, expires_on TEXT, spin_order_id INTEGER, redeemed_order_id INTEGER);
            INSERT INTO claims_new (id, user_id, offer_id, code, status, created_at, redeemed_at) SELECT id, user_id, offer_id, code, status, created_at, redeemed_at FROM claims;
            DROP TABLE claims;
            ALTER TABLE claims_new RENAME TO claims;
            CREATE INDEX IF NOT EXISTS claims_user ON claims (user_id, created_at);");
    }
    $pdo->exec('DROP TABLE IF EXISTS wheel_prizes');   // the old site-wide wheel: each café's own coupons are the wheel now
    $in30 = gmdate('Y-m-d', time() + 19800 + 30 * 86400);
    $pdo->prepare("UPDATE offers SET valid_until = ? WHERE kind = 'coupon' AND valid_until IS NULL")->execute([$in30]);
    $pdo->exec("UPDATE offers SET valid_days = 7 WHERE kind = 'coupon' AND valid_days IS NULL");
    // Codes made before: they last until their coupon ends, at most 30 days from now.
    $pdo->prepare('UPDATE claims SET expires_on = (SELECT MIN(COALESCE(o.valid_until, ?), ?) FROM offers o WHERE o.id = claims.offer_id) WHERE expires_on IS NULL')->execute([$in30, $in30]);
    $pdo->exec('UPDATE claims SET spin_order_id = (SELECT s.order_id FROM spins s WHERE s.claim_id = claims.id) WHERE spin_order_id IS NULL');
    $pdo->exec("UPDATE claims SET redeemed_order_id = (SELECT MIN(o.id) FROM orders o WHERE o.claim_id = claims.id) WHERE status = 'redeemed' AND redeemed_order_id IS NULL");
    foreach ($pdo->query("SELECT id, name FROM cafes WHERE slug = ''")->fetchAll() as $c)
        $pdo->prepare('UPDATE cafes SET slug = ? WHERE id = ?')->execute([unique_slug($c['name'], (int) $c['id'], $pdo), $c['id']]);
}

// ---------- café web addresses: name.osbo.info and /c/name ----------
const RESERVED_SLUGS = ['www', 'mail', 'email', 'admin', 'api', 'app', 'ftp', 'cpanel', 'webmail', 'smtp', 'pop', 'imap', 'ns1', 'ns2', 'blog', 'shop', 'help', 'support', 'static', 'cdn', 'login', 'partner', 'pomcaff', 'test', 'dev', 'staging', 'm'];
function slugify(string $name): string
{
    $s = strtolower(trim((string) preg_replace('/[^A-Za-z0-9]+/', '-', iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $name) ?: $name), '-'));
    return substr(trim($s, '-'), 0, 30) ?: 'cafe';
}
function valid_slug(string $s): bool { return (bool) preg_match('/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/', $s) && !in_array($s, RESERVED_SLUGS, true); }
function unique_slug(string $name, int $exceptId = 0, ?PDO $pdo = null): string
{
    $pdo ??= db();
    $base = rtrim(substr(slugify($name), 0, 26), '-');
    if (!valid_slug($base)) $base = 'cafe-' . $base;
    $base = rtrim(substr($base, 0, 26), '-');
    for ($i = 1; ; $i++) {
        $s = $i === 1 ? $base : "$base-$i";
        $st = $pdo->prepare('SELECT id FROM cafes WHERE slug = ? AND id != ?');
        $st->execute([$s, $exceptId]);
        if (!$st->fetch()) return $s;
    }
}

// ---------- settings the website admin can change (defaults come from config.php) ----------
const SETTINGS = [
    // key => [config.php default, lowest, highest]
    'spin_min_order' => [1000, 0, 100000],     // ₹ an order must reach to earn a spin
    'spin_win_rate' => [40, 0, 100],           // % of spins that win a coupon (the rest: better luck next time)
    'spins_per_day' => [5, 1, 50],             // spins one diner can use in 24 hours
    'spin_window_hours' => [48, 1, 720],       // hours after ordering that the spin can be used
    'code_valid_days' => [7, 1, 90],           // days a won code lasts when the coupon does not say
];
function setting(string $key, bool $reload = false): int
{
    static $cache = null;
    if ($cache === null || $reload) $cache = array_column(all('SELECT key, value FROM settings'), 'value', 'key');
    [$def, $lo, $hi] = SETTINGS[$key];
    $v = $cache[$key] ?? cfg($key, $def);
    return max($lo, min($hi, is_numeric($v) ? (int) $v : $def));
}
function all_settings(): array { setting('spin_min_order', true); $r = []; foreach (SETTINGS as $k => [$def, $lo, $hi]) $r[$k] = ['value' => setting($k), 'default' => max($lo, min($hi, (int) cfg($k, $def))), 'min' => $lo, 'max' => $hi]; return $r; }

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

// Login codes go by email through Brevo (brevo.com). Until the Brevo key and sender are set in
// config.php the site runs in TEST MODE: the code is shown on screen instead of emailed.
function email_configured(): bool { return cfg('brevo_api_key') !== '' && filter_var((string) cfg('brevo_sender_email'), FILTER_VALIDATE_EMAIL) !== false; }
function test_mode(): bool { return !email_configured(); }
function otp_channel(): string { return email_configured() ? 'email' : 'test'; }

function norm_email($input): ?string
{
    $e = strtolower(trim(is_scalar($input) ? (string) $input : ''));
    return strlen($e) <= 254 && filter_var($e, FILTER_VALIDATE_EMAIL) ? $e : null;
}

// Mobile numbers are still used for café phones and order contact numbers (never for login).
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

/** Send one email through Brevo's transactional email API. */
function send_brevo_email(string $to, string $subject, string $html, string $text): bool
{
    $payload = [
        'sender' => ['email' => (string) cfg('brevo_sender_email'), 'name' => (string) cfg('brevo_sender_name', 'PomCaff')],
        'to' => [['email' => $to]],
        'subject' => $subject,
        'htmlContent' => $html,
        'textContent' => $text,
        'tags' => ['login-code'],
    ];
    $ch = curl_init('https://api.brevo.com/v3/smtp/email');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['api-key: ' . cfg('brevo_api_key'), 'Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
    ]);
    $res = curl_exec($ch);
    $http = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    if ($http >= 200 && $http < 300) return true;
    error_log('PomCaff Brevo email failed (' . $http . '): ' . substr((string) $res, 0, 500));
    return false;
}

function send_code_email(string $to, string $code, string $role): void
{
    $who = $role === 'owner' ? 'café dashboard' : 'PomCaff account';
    $html = '<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1b1410">'
        . '<h2 style="margin:0 0 8px;color:#6b1f2a">PomCaff</h2>'
        . '<p style="margin:0 0 16px">Here is your code to log in to your ' . $who . ':</p>'
        . '<p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:0 0 16px;color:#1b1410">' . $code . '</p>'
        . '<p style="margin:0 0 8px;color:#555">It expires in 10 minutes. Do not share it with anyone, PomCaff staff included.</p>'
        . '<p style="margin:0;color:#888;font-size:12px">If you did not ask for this code, you can ignore this email.</p></div>';
    $text = "$code is your PomCaff login code. It expires in 10 minutes. Do not share it.\n\nIf you did not ask for this code, you can ignore this email.";
    if (!send_brevo_email($to, "$code is your PomCaff login code", $html, $text))
        throw new HttpError(502, 'We could not send the email right now. Please try again in a minute.');
}

function request_otp($emailIn, $role): array
{
    $email = norm_email($emailIn);
    if (!$email) throw new HttpError(400, 'Enter a valid email address.');
    if (!in_array($role, ['customer', 'owner'], true)) throw new HttpError(400, 'Unknown account type.');
    $existing = one('SELECT id FROM users WHERE email = ? AND role = ?', [$email, $role]);
    // Diners: a new email gets an account when the code is checked. Café owners are added by the
    // website admin only, so an unknown owner email is refused here.
    if ($role === 'owner' && !$existing) throw new HttpError(404, 'This email is not listed as a café owner. Contact PomCaff to list your café.');
    $isNew = !$existing;

    $hourAgo = now_ms() - 3600000;
    if (one('SELECT COUNT(*) n FROM otps WHERE email = ? AND created_at > ?', [$email, $hourAgo])['n'] >= 5)
        throw new HttpError(429, 'Too many codes requested for this email. Try again in an hour.');
    if (one('SELECT COUNT(*) n FROM otps WHERE ip = ? AND created_at > ?', [client_ip(), $hourAgo])['n'] >= 30)
        throw new HttpError(429, 'Too many codes requested. Try again later.');

    $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    run('UPDATE otps SET used = 1 WHERE email = ? AND role = ? AND used = 0', [$email, $role]);
    run('INSERT INTO otps (email, role, code_hash, ip, expires_at, created_at) VALUES (?,?,?,?,?,?)',
        [$email, $role, hmac("$email|$role|$code"), client_ip(), now_ms() + OTP_TTL_MS, now_ms()]);

    if (test_mode()) return ['email' => $email, 'isNew' => $isNew, 'testMode' => true, 'testCode' => $code, 'channel' => 'test'];
    send_code_email($email, $code, $role);
    return ['email' => $email, 'isNew' => $isNew, 'testMode' => false, 'channel' => 'email'];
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

function check_otp(string $email, string $role, $code): void
{
    $row = one('SELECT * FROM otps WHERE email = ? AND role = ? AND used = 0 ORDER BY id DESC LIMIT 1', [$email, $role]);
    if (!$row || $row['expires_at'] < now_ms()) throw new HttpError(400, 'This code has expired. Request a new one.');
    if ($row['attempts'] >= OTP_MAX_ATTEMPTS) throw new HttpError(429, 'Too many wrong attempts. Request a new code.');
    $given = trim(is_scalar($code) ? (string) $code : '');
    if (!hash_equals($row['code_hash'], hmac("$email|$role|$given"))) {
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
        $row = one('SELECT u.id, u.email, u.phone, u.role, u.name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', [hmac($token)]);
        if ($row && $row['expires_at'] > now_ms()) $u = ['id' => (int) $row['id'], 'email' => $row['email'], 'phone' => $row['phone'], 'role' => $row['role'], 'name' => $row['name']];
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
