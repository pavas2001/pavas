<?php
// PIXBN Café — PHP + MySQL edition (runs on standard PHP hosting such as Hostinger: PHP 8.1+, MySQL / MariaDB).
declare(strict_types=1);

// config.php (database login) and license_key.php are written once and are not in the update zip. A safe copy is kept one
// folder up, outside the website files, so deleting the old files before uploading a new version never asks for setup again.
function pb_safe_copy(string $file): string { return dirname(__DIR__) . '/.pixbn-' . substr(md5(__DIR__), 0, 10) . '-' . $file; }
function pb_keep_safe(): void {
    foreach (['config.php', 'license_key.php'] as $f) {
        $here = __DIR__ . '/' . $f; $safe = pb_safe_copy($f);
        if (!is_file($here) && is_file($safe)) @copy($safe, $here);   // the file went missing with an update: put it back
        elseif (is_file($here) && (!is_file($safe) || @filemtime($safe) < @filemtime($here))) @copy($here, $safe);
    }
}
pb_keep_safe();
if (!is_file(__DIR__ . '/config.php')) {
    if (basename($_SERVER['SCRIPT_NAME'] ?? '') !== 'install.php') { header('Location: install.php'); exit; }
} else {
    require __DIR__ . '/config.php';
}
date_default_timezone_set(defined('PB_TZ') ? PB_TZ : 'Asia/Kolkata');
if (is_file(__DIR__ . '/license_key.php')) require_once __DIR__ . '/license_key.php';   // your public key from the License Manager

const PB_DEFAULTS = [
    'cafe_name' => 'My Café', 'logo' => '', 'title' => 'MENU', 'welcome' => 'Welcome to {cafe}',
    'tagline' => 'Tap an item, place your order, and enjoy every bite with comfort & happiness ✨', 'accent' => '#60a5fa', 'instagram' => '',
    'lat' => null, 'lng' => null, 'radius_m' => 100, 'geofence' => true, 'tolerance_m' => 30, 'max_accuracy_m' => 500,
    'stock_track' => true, 'cfg_v' => 0, 'menu_v' => 0,   // stock counts on/off; change stamps so every device picks up new settings / menu at once
    'clock_geo' => false, 'clock_radius_m' => 150, 'clock_devices' => [],   // staff clock-in: only at the café, plus trusted café PCs
    'gst' => 5, 'gst_mode' => 'exclusive', 'gst_on' => true, 'late_min' => 15, 'currency' => '₹',
    'upi_id' => '', 'address' => '', 'phone' => '', 'gstin' => '', 'bill_footer' => 'Thank you! Visit again 💜',
    'loyalty_per_100' => 1, 'schema_v' => 1, 'license_key' => '', 'license_pub' => '', 'trial_start' => '', 'license_ended' => false, 'hub_key' => '', 'hub_seen' => 0, 'print_key' => '', 'print_seen' => 0,
    // café printers every staff device can use: the print station's printers, shared by the admin (null = each device prints on its own)
    'print_shared' => null, 'station_seen' => 0,
    // time-based menus: [{id, name, from 'HH:MM', to 'HH:MM', days [0 Sun … 6 Sat] (empty = every day), cats [...]}]
    'menu_times' => [],
    'partner_seen' => 0,   // last daily check-in with the Pixberry partner portal
    'inv_prefix' => 'INV', 'fy_start' => 4,   // invoice numbers run in a financial year (April–March in India): INV/26-27/00001
    'disc_limits' => ['cashier' => 10, 'waiter' => 0],
    'owner_wa' => '',   // owner's WhatsApp number for the daily summary
    // packing charge on takeaway bills: per bill, or per item (each dish counted by quantity)
    'parcel' => ['on' => false, 'mode' => 'bill', 'amount' => 10, 'label' => 'Parcel charge', 'kinds' => ['takeaway']],
    // quick bill (no KOT, pay and print at once): on/off, and which staff roles may use it
    'quick_bill' => ['on' => true, 'roles' => ['admin', 'cashier', 'waiter']],
    'ai' => ['on' => false, 'key' => '', 'model' => 'nvidia/nemotron-3-ultra-550b-a55b', 'base' => 'https://integrate.api.nvidia.com/v1'],   // AI assistant (NVIDIA Nemotron)
    'aggregators' => [['name' => 'Swiggy', 'commission' => 25], ['name' => 'Zomato', 'commission' => 25]],   // online platforms and the commission (%) each keeps   // highest discount (%) each role may give without a manager; admin has no limit
    'ui' => [], 'dev_pass' => '',   // developer customisation (screens, buttons, features) and the developer passcode hash
];
/** Feature switches the developer can turn on/off (Customize screen). */
const PB_FEATURES = ['qr_ordering' => true, 'qr_takeaway' => true, 'qr_confirm' => true, 'loyalty' => true, 'cleaning' => true, 'sold_out' => true, 'online_orders' => true, 'khata' => true];
const PB_PAY_METHODS = ['Cash', 'UPI', 'Card'];
const PB_PRODUCT = 'PIXBN Plus';   // product name shown on screens
const PB_VERSION = '4.9.0';  // shown in the back office sidebar
// every file PIXBN needs, all side by side in one folder (no sub-folders to forget)
const PB_FILES = ['admin.php', 'api.php', 'menu.php', 'lib.php', 'admin.js', 'admin.css', 'guest.js', 'guest.css', 'art.js', 'qrcode.js', 'offline.html', 'offline.js', 'sw.js', 'manifest.php'];
function pb_missing_files(): array { return array_values(array_filter(PB_FILES, fn($f) => !is_file(__DIR__ . '/' . $f))); }
/** A clear message instead of a blank page when files didn't upload. */
function pb_files_page(array $missing): never {
    http_response_code(500);
    echo '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PIXBN: files missing</title>'
       . '<body style="font-family:system-ui,sans-serif;background:#f4f7fc;color:#0b1b33;padding:24px"><div style="max-width:620px;margin:auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 6px 24px #2563eb22">'
       . '<h1 style="color:#2563eb;margin-top:0">Some PIXBN files are missing</h1><p>These files are not in this website\'s folder on the server:</p><ul>'
       . implode('', array_map(fn($f) => '<li><b>' . htmlspecialchars($f) . '</b></li>', $missing))
       . '</ul><p><b>Fix:</b> in your hosting File Manager, open this website\'s folder, upload <b>pixberry-hostinger.zip</b> again, right-click it and choose <b>Extract</b> into the same folder (overwrite when asked). Your settings and data are kept.</p>'
       . '<p style="color:#4a5a77">Uploading files one by one? Select <b>all</b> the files from the zip together. Every file goes directly in the website\'s folder.</p></div></body>';
    exit;
}
const PB_TRIAL_DAYS = 14;   // days a new install runs before it needs a licence key
const PB_GRACE_DAYS = 7;    // days after expiry before the app locks

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $pdo = new PDO('mysql:host=' . PB_DB_HOST . ';dbname=' . PB_DB_NAME . ';charset=utf8mb4', PB_DB_USER, PB_DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}
function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }

function schema(): array {
    return [
        "CREATE TABLE IF NOT EXISTS pb_settings (k VARCHAR(64) PRIMARY KEY, v TEXT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // table reservations
        "CREATE TABLE IF NOT EXISTS pb_reservations (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, phone VARCHAR(20) NOT NULL DEFAULT '', people INT NOT NULL DEFAULT 2, at DATETIME NOT NULL,
            table_label VARCHAR(40) NULL, note VARCHAR(200) NOT NULL DEFAULT '', status VARCHAR(12) NOT NULL DEFAULT 'booked', staff_id INT NULL, created_at DATETIME NOT NULL, INDEX (at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // Khata (credit): every amount a customer bought on credit (+) or paid back (−)
        "CREATE TABLE IF NOT EXISTS pb_khata (id INT AUTO_INCREMENT PRIMARY KEY, phone VARCHAR(20) NOT NULL, order_id INT NULL, amount DECIMAL(12,2) NOT NULL, method VARCHAR(20) NOT NULL DEFAULT '',
            note VARCHAR(200) NOT NULL DEFAULT '', staff_id INT NULL, at DATETIME NOT NULL, INDEX (phone), INDEX (at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_staff (id INT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(60) NOT NULL UNIQUE, name VARCHAR(100) NOT NULL,
           pass_hash VARCHAR(255) NOT NULL, role VARCHAR(20) NOT NULL DEFAULT 'cashier', active TINYINT NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_tables (id INT AUTO_INCREMENT PRIMARY KEY, label VARCHAR(40) NOT NULL, token VARCHAR(40) NOT NULL UNIQUE, kind VARCHAR(10) NOT NULL DEFAULT 'table',
           active TINYINT NOT NULL DEFAULT 1, sort INT NOT NULL DEFAULT 0, floor_id INT NULL,
           device_key VARCHAR(40) NULL UNIQUE, device_seen INT NULL, call_at INT NULL, bill_at INT NULL, ack_at INT NULL, ping_at INT NULL, dirty_at INT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_items (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, descr VARCHAR(200) NOT NULL DEFAULT '', price DECIMAL(10,2) NOT NULL,
           cat VARCHAR(40) NOT NULL DEFAULT 'Menu', diet VARCHAR(10) NOT NULL DEFAULT 'veg', sold_out TINYINT NOT NULL DEFAULT 0, photo VARCHAR(120) NOT NULL DEFAULT '', sort INT NOT NULL DEFAULT 0,
           stock INT NULL, low_stock INT NOT NULL DEFAULT 5, gst DECIMAL(5,2) NULL, qr_state VARCHAR(8) NOT NULL DEFAULT 'on') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_orders (id INT AUTO_INCREMENT PRIMARY KEY, day DATE NOT NULL, number INT NOT NULL, okey VARCHAR(40) NOT NULL UNIQUE, client_ref VARCHAR(64) NULL UNIQUE,
           table_label VARCHAR(40) NOT NULL, kind VARCHAR(10) NOT NULL DEFAULT 'dine_in', customer VARCHAR(80) NOT NULL DEFAULT '', items TEXT NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '',
           status VARCHAR(12) NOT NULL DEFAULT 'new', paid TINYINT NOT NULL DEFAULT 0, method VARCHAR(12) NOT NULL DEFAULT '', sub DECIMAL(10,2) NOT NULL, tax DECIMAL(10,2) NOT NULL, total DECIMAL(10,2) NOT NULL,
           bill_requested TINYINT NOT NULL DEFAULT 0, waiter_called TINYINT NOT NULL DEFAULT 0, distance_m INT NULL, source VARCHAR(10) NOT NULL DEFAULT 'qr',
           phone VARCHAR(20) NOT NULL DEFAULT '', discount DECIMAL(10,2) NOT NULL DEFAULT 0, payments TEXT NULL, kot INT NOT NULL DEFAULT 1, staff_id INT NULL, kots TEXT NULL, party INT NOT NULL DEFAULT 1, gst_rate DECIMAL(5,2) NULL, gst_info TEXT NULL,
           created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, paid_at DATETIME NULL, INDEX (day), INDEX (status, paid)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_logins (id INT AUTO_INCREMENT PRIMARY KEY, staff_id INT NULL, username VARCHAR(60) NOT NULL, role VARCHAR(20) NULL, ok TINYINT(1) NOT NULL DEFAULT 1, ip VARCHAR(60) NULL, ua VARCHAR(255) NULL, at DATETIME NOT NULL, out_at DATETIME NULL, INDEX (at), INDEX (staff_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_attempts (id INT AUTO_INCREMENT PRIMARY KEY, k VARCHAR(120) NOT NULL, at INT NOT NULL, INDEX (k, at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_customers (phone VARCHAR(20) PRIMARY KEY, name VARCHAR(80) NOT NULL DEFAULT '', visits INT NOT NULL DEFAULT 0, spent DECIMAL(12,2) NOT NULL DEFAULT 0,
           points INT NOT NULL DEFAULT 0, notes VARCHAR(200) NOT NULL DEFAULT '', last_visit DATETIME NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // table cubes: each cube talks by radio to the café's hub; the hub talks to this website
        "CREATE TABLE IF NOT EXISTS pb_cubes (mac CHAR(12) PRIMARY KEY, table_id INT NULL, seen INT NOT NULL DEFAULT 0, batt INT NULL,
           pressed_at INT NULL, ping_at INT NULL, created_at INT NOT NULL DEFAULT 0, INDEX (table_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // floors / areas of the café (Ground floor, First floor, Rooftop …); each table belongs to one
        "CREATE TABLE IF NOT EXISTS pb_floors (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(30) NOT NULL, prefix VARCHAR(4) NOT NULL, sort INT NOT NULL DEFAULT 0,
           active TINYINT NOT NULL DEFAULT 1) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // jobs for Wi-Fi (network) printers: a print agent in the café (PIXBN hub or the Windows print bridge) collects and prints them
        "CREATE TABLE IF NOT EXISTS pb_print_jobs (id INT AUTO_INCREMENT PRIMARY KEY, printer VARCHAR(30) NOT NULL, label VARCHAR(60) NOT NULL DEFAULT '', data MEDIUMTEXT NOT NULL,
           status VARCHAR(10) NOT NULL DEFAULT 'pending', error VARCHAR(160) NOT NULL DEFAULT '', created_at INT NOT NULL, picked_at INT NULL, done_at INT NULL, INDEX (status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // guest QR orders wait here until a waiter confirms them; only then do they reach the kitchen and the bill
        "CREATE TABLE IF NOT EXISTS pb_qr_orders (id INT AUTO_INCREMENT PRIMARY KEY, okey VARCHAR(40) NOT NULL UNIQUE, client_ref VARCHAR(64) NULL UNIQUE,
           table_label VARCHAR(40) NOT NULL, kind VARCHAR(10) NOT NULL DEFAULT 'dine_in', customer VARCHAR(80) NOT NULL DEFAULT '', phone VARCHAR(20) NOT NULL DEFAULT '',
           items TEXT NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '', total DECIMAL(10,2) NOT NULL DEFAULT 0, utr VARCHAR(40) NULL UNIQUE, distance_m INT NULL, device VARCHAR(40) NULL,
           status VARCHAR(10) NOT NULL DEFAULT 'pending', reason VARCHAR(120) NOT NULL DEFAULT '', order_id INT NULL, kot INT NULL, decided_by INT NULL,
           created_at DATETIME NOT NULL, decided_at DATETIME NULL, INDEX (status), INDEX (table_label)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // audit log: who cancelled, discounted, changed prices or staff, and when (owners only can read it)
        "CREATE TABLE IF NOT EXISTS pb_audit (id INT AUTO_INCREMENT PRIMARY KEY, at DATETIME NOT NULL, staff_id INT NULL, staff_name VARCHAR(100) NOT NULL DEFAULT '',
           action VARCHAR(30) NOT NULL, ref VARCHAR(60) NOT NULL DEFAULT '', detail VARCHAR(300) NOT NULL DEFAULT '', amount DECIMAL(12,2) NULL, flag TINYINT NOT NULL DEFAULT 0,
           INDEX (at), INDEX (action)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // raw materials (coffee beans, milk, buns …) with stock in their own unit, and the cost of one unit
        "CREATE TABLE IF NOT EXISTS pb_ingredients (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(60) NOT NULL, unit VARCHAR(6) NOT NULL DEFAULT 'g',
           stock DECIMAL(14,3) NOT NULL DEFAULT 0, low DECIMAL(14,3) NOT NULL DEFAULT 0, cost DECIMAL(12,4) NOT NULL DEFAULT 0, active TINYINT NOT NULL DEFAULT 1) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // recipe: how much of each ingredient one portion of a dish uses
        "CREATE TABLE IF NOT EXISTS pb_recipes (item_id INT NOT NULL, ingredient_id INT NOT NULL, qty DECIMAL(12,3) NOT NULL, PRIMARY KEY (item_id, ingredient_id), INDEX (ingredient_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // every change to an ingredient's stock: sale, return, purchase, waste, count
        "CREATE TABLE IF NOT EXISTS pb_stock_moves (id INT AUTO_INCREMENT PRIMARY KEY, at DATETIME NOT NULL, ingredient_id INT NOT NULL, qty DECIMAL(14,3) NOT NULL,
           kind VARCHAR(10) NOT NULL, ref VARCHAR(60) NOT NULL DEFAULT '', note VARCHAR(120) NOT NULL DEFAULT '', cost DECIMAL(12,2) NOT NULL DEFAULT 0, staff_id INT NULL,
           INDEX (ingredient_id, at), INDEX (kind, at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_suppliers (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, phone VARCHAR(20) NOT NULL DEFAULT '', gstin VARCHAR(20) NOT NULL DEFAULT '',
           notes VARCHAR(200) NOT NULL DEFAULT '', active TINYINT NOT NULL DEFAULT 1) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        "CREATE TABLE IF NOT EXISTS pb_purchases (id INT AUTO_INCREMENT PRIMARY KEY, supplier_id INT NULL, bill_no VARCHAR(40) NOT NULL DEFAULT '', day DATE NOT NULL, items TEXT NOT NULL,
           total DECIMAL(12,2) NOT NULL DEFAULT 0, paid TINYINT NOT NULL DEFAULT 0, paid_at DATETIME NULL, note VARCHAR(200) NOT NULL DEFAULT '', staff_id INT NULL, created_at DATETIME NOT NULL,
           INDEX (day), INDEX (supplier_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
        // staff attendance: one row per shift, opened and closed with the staff member's PIN
        "CREATE TABLE IF NOT EXISTS pb_shifts (id INT AUTO_INCREMENT PRIMARY KEY, staff_id INT NOT NULL, in_at DATETIME NOT NULL, out_at DATETIME NULL, edited TINYINT NOT NULL DEFAULT 0, in_dist INT NULL, out_dist INT NULL,
           INDEX (staff_id, in_at), INDEX (out_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ];
}

/** Upgrades an existing install's tables in place (safe to run many times). */
function migrate(): void {
    if ((int)(settings()['schema_v'] ?? 1) >= 23) return;
    foreach (schema() as $sql) db()->exec($sql);
    $cols = fn(string $t) => array_column(q('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [$t])->fetchAll(), 'COLUMN_NAME');
    $add = ['pb_items' => ['barcode' => 'VARCHAR(40) NULL', 'sold_by' => "VARCHAR(8) NOT NULL DEFAULT 'unit'", 'qr_state' => "VARCHAR(8) NOT NULL DEFAULT 'on'", 'stock' => 'INT NULL', 'low_stock' => 'INT NOT NULL DEFAULT 5', 'gst' => 'DECIMAL(5,2) NULL'],
            'pb_tables' => ['device_key' => 'VARCHAR(40) NULL UNIQUE', 'device_seen' => 'INT NULL', 'call_at' => 'INT NULL', 'bill_at' => 'INT NULL', 'ack_at' => 'INT NULL', 'ping_at' => 'INT NULL', 'dirty_at' => 'INT NULL', 'floor_id' => 'INT NULL'],
            'pb_orders' => ['phone' => "VARCHAR(20) NOT NULL DEFAULT ''", 'discount' => 'DECIMAL(10,2) NOT NULL DEFAULT 0', 'payments' => 'TEXT NULL', 'kot' => 'INT NOT NULL DEFAULT 1', 'staff_id' => 'INT NULL', 'kots' => 'TEXT NULL', 'party' => 'INT NOT NULL DEFAULT 1', 'gst_rate' => 'DECIMAL(5,2) NULL', 'gst_info' => 'TEXT NULL',
                            'inv_no' => 'VARCHAR(40) NULL UNIQUE', 'inv_fy' => 'VARCHAR(8) NULL', 'inv_seq' => 'INT NULL', 'voids' => 'TEXT NULL', 'client_ref' => 'VARCHAR(64) NULL UNIQUE', 'platform' => 'VARCHAR(20) NULL', 'ext_ref' => 'VARCHAR(40) NULL',
                            'parcel' => 'DECIMAL(10,2) NOT NULL DEFAULT 0', 'parcel_off' => 'TINYINT(1) NOT NULL DEFAULT 0', 'parcel_amt' => 'DECIMAL(10,2) NULL', 'parcel_label' => 'VARCHAR(30) NULL', 'edited_at' => 'DATETIME NULL'],
            'pb_customers' => ['due' => 'DECIMAL(12,2) NOT NULL DEFAULT 0'],
            'pb_qr_orders' => ['device' => 'VARCHAR(40) NULL'], 'pb_staff' => ['pin_hash' => 'VARCHAR(255) NULL'],
            'pb_shifts' => ['in_dist' => 'INT NULL', 'out_dist' => 'INT NULL']];
    foreach ($add as $t => $c) { $have = $cols($t); foreach ($c as $name => $def) if (!in_array($name, $have, true)) db()->exec("ALTER TABLE $t ADD COLUMN $name $def"); }
    // existing tables move onto a first floor, keeping their names (T1, T2 …)
    if (!q('SELECT COUNT(*) FROM pb_floors WHERE active = 1')->fetchColumn()) q("INSERT INTO pb_floors (name, prefix, sort) VALUES ('Ground floor', 'T', 1)");
    $first = (int)q('SELECT id FROM pb_floors WHERE active = 1 ORDER BY sort, id LIMIT 1')->fetchColumn();
    q("UPDATE pb_tables SET floor_id = ? WHERE floor_id IS NULL AND kind = 'table'", [$first]);
    if (strtolower((string)(settings()['accent'] ?? '')) === '#a8d672') save_settings(['accent' => '#60a5fa']);
    if ((int)(settings()['max_accuracy_m'] ?? 0) === 300) save_settings(['max_accuracy_m' => 500]);   // old default: indoor phones often only get ±400 m
    save_settings(['schema_v' => 23]);
}

// ---------- settings ----------
function settings(): array {
    static $cache = null;
    if ($cache !== null) return $cache;
    $s = PB_DEFAULTS;
    foreach (q('SELECT k, v FROM pb_settings')->fetchAll() as $r) if (array_key_exists($r['k'], $s)) $s[$r['k']] = json_decode($r['v'], true);
    return $cache = $s;
}
function save_settings(array $patch): void {
    $st = db()->prepare('INSERT INTO pb_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)');
    foreach ($patch as $k => $v) if (array_key_exists($k, PB_DEFAULTS)) $st->execute([$k, json_encode($v, JSON_UNESCAPED_UNICODE)]);
    // a real settings change: stamp it so every open screen reloads its settings within seconds (busy counters are not changes)
    if (array_diff(array_keys($patch), ['hub_seen', 'print_seen', 'station_seen', 'partner_seen', 'cfg_v', 'menu_v', 'schema_v', 'license_ended', 'trial_start']))
        $st->execute(['cfg_v', json_encode((int)round(microtime(true) * 1000))]);
}
/** The menu changed (dish, price, stock, sold out): every POS screen refreshes its dishes. */
function bump_menu(): void { save_settings(['menu_v' => (int)round(microtime(true) * 1000)]); }
/** Stamps sent with every staff reply, so screens notice new settings or menu changes straight away. */
function change_stamp(): string {
    $r = q("SELECT k, v FROM pb_settings WHERE k IN ('cfg_v', 'menu_v')")->fetchAll(PDO::FETCH_KEY_PAIR);
    return (int)json_decode($r['cfg_v'] ?? '0') . '.' . (int)json_decode($r['menu_v'] ?? '0');
}

// ---------- http ----------
function out($data, int $code = 200): never {
    http_response_code($code);
    if (!empty($GLOBALS['pb_stamp'])) { try { header('X-PB-V: ' . change_stamp()); } catch (Throwable $e) { } }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400, array $extra = []): never { out(['error' => $msg] + $extra, $code); }
function body(): array { static $b = null; if ($b === null) { $b = json_decode(file_get_contents('php://input') ?: '[]', true); if (!is_array($b)) $b = []; } return $b; }
function token(int $bytes = 12): string { return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '='); }
function now(): string { return gmdate('Y-m-d H:i:s'); }
function h(?string $s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

// ---------- staff sessions ----------
function start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('pbsess');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax', 'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off']);
    session_start();
}
function staff(): ?array {
    start_session();
    if (empty($_SESSION['uid'])) return null;
    $u = q('SELECT id, username, name, role, active FROM pb_staff WHERE id = ?', [$_SESSION['uid']])->fetch();
    return $u && $u['active'] ? $u : null;
}
// areas: waiter = take orders, confirm QR orders, tables · counter = payments, bills, customers · dev = developer customisation
const PB_ROLES = [
    'developer' => ['kitchen', 'waiter', 'counter', 'menu', 'tables', 'sales', 'setup', 'dev'],
    'admin'     => ['kitchen', 'waiter', 'counter', 'menu', 'tables', 'sales', 'setup'],
    'cashier'   => ['kitchen', 'waiter', 'counter', 'sales'],
    'waiter'    => ['waiter', 'kitchen'],
    'kitchen'   => ['kitchen'],
    'helper'    => [],   // cleaners, helpers …: no sign-in, they only clock in and out with a PIN
];
/** Quick-bill settings, checked: on, and the roles allowed to use it (the developer always can). */
function quick_cfg(): array {
    $q = settings()['quick_bill'] ?? []; $q = is_array($q) ? $q : [];
    return ['on' => (bool)($q['on'] ?? true), 'roles' => array_values(array_intersect((array)($q['roles'] ?? ['admin', 'cashier', 'waiter']), ['admin', 'cashier', 'waiter']))];
}
function can_quick(array $u): bool { $q = quick_cfg(); return $q['on'] && ($u['role'] === 'developer' || in_array($u['role'], $q['roles'], true)); }
function require_staff(string $area): array {
    $u = staff();
    if (!$u) fail('Please sign in.', 401);
    if (!in_array($area, PB_ROLES[$u['role']] ?? [], true)) fail("Your role can't do this.", 403);
    if ($_SERVER['REQUEST_METHOD'] === 'POST' && !hash_equals($_SESSION['csrf'] ?? '', $_SERVER['HTTP_X_CSRF'] ?? '')) fail('Session expired. Reload the page.', 419);
    return $u;
}

/** Failed-attempt limiter kept in the database, so dropping the session cookie doesn't reset it. */
function attempts(string $key, int $window): int {
    q('DELETE FROM pb_attempts WHERE at < ?', [time() - 86400]);
    return (int)q('SELECT COUNT(*) FROM pb_attempts WHERE k = ? AND at >= ?', [$key, time() - $window])->fetchColumn();
}
function record_attempt(string $key): void { q('INSERT INTO pb_attempts (k, at) VALUES (?, ?)', [mb_substr($key, 0, 120), time()]); }
function clear_attempts(string $key): void { q('DELETE FROM pb_attempts WHERE k = ?', [$key]); }

// ---------- distance check (enforced on the server for every guest order / request) ----------
function distance_m(float $a, float $b, float $c, float $d): float {
    $r = M_PI / 180; $R = 6371008.8;
    $h = sin(($c - $a) * $r / 2) ** 2 + cos($a * $r) * cos($c * $r) * sin(($d - $b) * $r / 2) ** 2;
    return 2 * $R * asin(min(1, sqrt($h)));
}
function geofence($loc): array {
    $s = settings();
    if (!$s['geofence']) return ['allowed' => true, 'code' => 'off', 'radius_m' => $s['radius_m']];
    if ($s['lat'] === null || $s['lng'] === null) return ['allowed' => false, 'code' => 'unset', 'radius_m' => $s['radius_m'], 'reason' => 'Online ordering is not set up yet. Please order with the staff.'];
    $lat = $loc['lat'] ?? null; $lng = $loc['lng'] ?? null; $acc = (float)($loc['accuracy'] ?? 0);
    if (!is_numeric($lat) || !is_numeric($lng) || abs((float)$lat) > 90 || abs((float)$lng) > 180)
        return ['allowed' => false, 'code' => 'none', 'radius_m' => $s['radius_m'], 'reason' => 'Please allow location access so we can confirm you are at the café.'];
    if ($acc > $s['max_accuracy_m'])
        return ['allowed' => false, 'code' => 'rough', 'radius_m' => $s['radius_m'], 'reason' => 'Your location is too imprecise (±' . round($acc) . ' m). Turn on precise location / GPS and try again.'];
    $d = distance_m((float)$lat, (float)$lng, (float)$s['lat'], (float)$s['lng']);
    $ok = $d - min($acc, (float)$s['tolerance_m']) <= $s['radius_m'];
    $far = $d >= 1000 ? number_format($d / 1000, 1) . ' km' : round($d) . ' m';
    return ['allowed' => $ok, 'code' => $ok ? 'in' : 'out', 'distance_m' => (int)round($d), 'radius_m' => $s['radius_m'],
            'reason' => $ok ? null : "You appear to be about $far from the café. Orders can only be placed within {$s['radius_m']} m of the café."];
}

/**
 * Staff clock geofence. Returns ['ok' => bool, 'dist' => metres | -1 (trusted café device) | null, 'reason' => ?string].
 * A trusted device (a café PC without GPS, trusted by the owner in Setup) skips the location check.
 */
function clock_fence(array $b): array {
    $s = settings();
    $tok = (string)($b['device'] ?? '');
    if ($tok !== '' && strlen($tok) <= 100)
        foreach ((array)$s['clock_devices'] as $d) if (hash_equals((string)($d['h'] ?? ''), hash('sha256', $tok))) return ['ok' => true, 'dist' => -1, 'reason' => null];
    $loc = is_array($b['location'] ?? null) ? $b['location'] : [];
    $lat = $loc['lat'] ?? null; $lng = $loc['lng'] ?? null; $acc = (float)($loc['accuracy'] ?? 0);
    $have = is_numeric($lat) && is_numeric($lng) && abs((float)$lat) <= 90 && abs((float)$lng) <= 180;
    $dist = ($have && $s['lat'] !== null && $s['lng'] !== null) ? (int)round(distance_m((float)$lat, (float)$lng, (float)$s['lat'], (float)$s['lng'])) : null;
    if (!$s['clock_geo']) return ['ok' => true, 'dist' => $dist, 'reason' => null];   // off: still note the distance when we have it
    if ($s['lat'] === null || $s['lng'] === null) return ['ok' => false, 'dist' => null, 'reason' => 'The café location is not set. Ask the owner to set it in Setup.'];
    if (!$have) return ['ok' => false, 'dist' => null, 'reason' => 'Allow location access on this device so we can confirm you are at the café.'];
    if ($acc > $s['max_accuracy_m']) return ['ok' => false, 'dist' => $dist, 'reason' => 'Your location is too imprecise (±' . round($acc) . ' m). Turn on precise location / GPS and try again.'];
    $r = (int)$s['clock_radius_m'];
    if ($dist - min($acc, (float)$s['tolerance_m']) <= $r) return ['ok' => true, 'dist' => $dist, 'reason' => null];
    $far = $dist >= 1000 ? number_format($dist / 1000, 1) . ' km' : $dist . ' m';
    return ['ok' => false, 'dist' => $dist, 'reason' => "You appear to be about $far from the café. You can only clock in or out within $r m of the café."];
}

// ---------- bill ----------
/**
 * [sub, tax, total, discount, gst-by-rate]. Discount comes off before GST, shared across the lines.
 * GST can be off for the whole shop, set per dish (some items 18%, the rest 5%), or overridden for one bill.
 */
function gst_rate_of(?array $line, $orderRate = null): float {
    $s = settings();
    if (!$s['gst_on']) return 0.0;
    if ($orderRate !== null && $orderRate !== '') return (float)$orderRate;
    if ($line !== null && isset($line['gst']) && $line['gst'] !== null && $line['gst'] !== '') return (float)$line['gst'];
    return (float)$s['gst'];
}
function bill(float $sub, float $discount = 0, ?array $lines = null, $orderRate = null): array {
    $s = settings();
    $lines = $lines ?? [['price' => $sub, 'qty' => 1]];
    $sub = round(array_sum(array_map(fn($l) => $l['price'] * $l['qty'], $lines)), 2);
    $discount = round(max(0, min($discount, $sub)), 2);
    $byRate = [];
    foreach ($lines as $l) {
        $amt = $l['price'] * $l['qty']; if ($amt <= 0) continue;
        $base = $amt - ($sub > 0 ? $discount * $amt / $sub : 0);
        $r = gst_rate_of($l, $orderRate) / 100;
        $tax = $s['gst_mode'] === 'inclusive' ? $base - $base / (1 + $r) : $base * $r;
        $k = rtrim(rtrim(number_format($r * 100, 2, '.', ''), '0'), '.');
        $byRate[$k] = ($byRate[$k] ?? 0) + $tax;
    }
    $byRate = array_filter(array_map(fn($t) => round($t, 2), $byRate), fn($t) => $t > 0);
    ksort($byRate, SORT_NUMERIC);
    $tax = round(array_sum($byRate), 2);
    $total = $s['gst_mode'] === 'inclusive' ? round($sub - $discount, 2) : round($sub - $discount + $tax, 2);
    return [$sub, $tax, $total, $discount, $byRate];
}
/** Parcel (packing) settings, checked: on, mode bill|item, amount, label, kinds. */
function parcel_cfg(): array {
    $p = settings()['parcel'] ?? []; $p = is_array($p) ? $p : [];
    return ['on' => (bool)($p['on'] ?? false), 'mode' => ($p['mode'] ?? 'bill') === 'item' ? 'item' : 'bill', 'amount' => max(0, round((float)($p['amount'] ?? 0), 2)),
            'label' => trim((string)($p['label'] ?? '')) ?: 'Parcel charge', 'kinds' => array_values(array_intersect((array)($p['kinds'] ?? ['takeaway']), ['takeaway', 'delivery', 'quick', 'online']))];
}
/** The parcel charge a bill of this kind carries for these dishes (0 when off or not a parcel kind).
 *  $state is the bill's own choice: 0 follow Setup, 1 removed from this bill, 2 added to this bill by the cashier. */
function parcel_charge(string $kind, array $lines, int $state = 0): float {
    $p = parcel_cfg(); if ($state === 1 || !$lines || $p['amount'] <= 0) return 0.0;
    if ($state !== 2 && (!$p['on'] || !in_array($kind, $p['kinds'], true))) return 0.0;
    return $p['mode'] === 'item' ? round($p['amount'] * array_sum(array_map(fn($l) => (int)$l['qty'], $lines)), 2) : $p['amount'];
}
/** A parcel amount and description typed on one bill: [amount or null for "as per Setup", description or null]. */
function parcel_input(array $b): array {
    $a = $b['parcel_amt'] ?? null;
    $amt = $a === null || $a === '' ? null : round((float)$a, 2);
    if ($amt !== null && ($amt < 0 || $amt > 1000)) fail('Parcel charge: 0 to 1000.');
    $lbl = trim(mb_substr((string)($b['parcel_label'] ?? ''), 0, 30));
    return [$amt, $lbl === '' ? null : $lbl];
}
/** The lines a bill is totalled on: its dishes plus the parcel charge (taxed at the bill's normal rate). */
function bill_lines(array $o, ?array $items = null): array {
    $items = $items ?? (json_decode($o['items'], true) ?: []);
    $amt = (float)($o['parcel'] ?? 0);
    $name = trim((string)($o['parcel_label'] ?? '')) ?: parcel_cfg()['label'];   // the bill's own description, else the one from Setup
    return $amt > 0 ? array_merge($items, [['id' => 0, 'name' => $name, 'price' => $amt, 'qty' => 1, 'gst' => null, 'charge' => true]]) : $items;
}
/** Recalculate a saved bill's totals and GST breakdown from its items (after any change to it). */
function retotal(int $id): void {
    $o = q('SELECT * FROM pb_orders WHERE id = ?', [$id])->fetch(); if (!$o) return;
    if (!$o['paid']) { $its = json_decode($o['items'], true) ?: []; $o['parcel'] = $o['parcel_amt'] !== null ? ($its ? round((float)$o['parcel_amt'], 2) : 0.0) : parcel_charge($o['kind'], $its, (int)$o['parcel_off']); q('UPDATE pb_orders SET parcel = ? WHERE id = ?', [$o['parcel'], $id]); }
    [$sub, $tax, $total, $disc, $by] = bill(0, (float)$o['discount'], bill_lines($o), $o['gst_rate']);
    q('UPDATE pb_orders SET sub = ?, tax = ?, total = ?, discount = ?, gst_info = ? WHERE id = ?', [$sub, $tax, $total, $disc, json_encode((object)$by), $id]);
}
/** Price cart lines from the database (never from the browser). Returns [lines, subtotal]. */
function price_lines(array $in, int $kot = 1, bool $qr = false, bool $force = false): array {   // force: an offline bill already sold, so no sold-out / stock refusal
    $track = (bool)settings()['stock_track'];
    $lines = [];
    foreach (array_slice($in, 0, 60) as $l) {
        $it = q('SELECT * FROM pb_items WHERE id = ?', [(int)($l['id'] ?? 0)])->fetch();
        if (!$it) fail('An item is no longer on the menu. Please refresh.', 409);
        if (!$force && $it['sold_out'] && feature('sold_out')) fail("{$it['name']} is sold out.", 409);
        if ($qr && ($it['qr_state'] ?? 'on') !== 'on') fail("{$it['name']} is not available on the QR menu right now.", 409);
        $qty = max(1, min(50, (int)($l['qty'] ?? 1)));
        if (($it['sold_by'] ?? 'unit') === 'weight') {   // sold by weight: the price is per kg, the line is one weighing
            $w = round((float)($l['weight'] ?? 0), 3); if ($w < 0.005 || $w > 100) fail("Weigh {$it['name']} first (0.005–100 kg).");
            $lines[] = ['id' => (int)$it['id'], 'name' => $it['name'] . ' (' . rtrim(rtrim(number_format($w, 3, '.', ''), '0'), '.') . ' kg)', 'price' => round((float)$it['price'] * $w, 2), 'qty' => 1, 'kot' => $kot,
                        'note' => mb_substr(trim((string)($l['note'] ?? '')), 0, 80), 'gst' => $it['gst'] === null ? null : (float)$it['gst'], 'w' => $w];
            continue;
        }
        if (!$force && $track && $it['stock'] !== null && (int)$it['stock'] < $qty) fail("Only {$it['stock']} × {$it['name']} left in stock.", 409);
        $lines[] = ['id' => (int)$it['id'], 'name' => $it['name'], 'price' => (float)$it['price'], 'qty' => $qty, 'kot' => $kot,
                    'note' => mb_substr(trim((string)($l['note'] ?? '')), 0, 80), 'gst' => $it['gst'] === null ? null : (float)$it['gst']];
    }
    if (!$lines) fail('Add at least one item.');
    return [$lines, array_sum(array_map(fn($l) => $l['price'] * $l['qty'], $lines))];
}
/** Take sold quantities out of tracked stock; mark sold out at zero. */
function deduct_stock(array $lines, int $dir = -1): void {
    use_ingredients($lines, $dir);
    if (!settings()['stock_track']) return;   // stock counting switched off: dishes are only "in stock" or "sold out"
    bump_menu();
    foreach ($lines as $l) {
        q('UPDATE pb_items SET stock = GREATEST(0, stock + ?) WHERE id = ? AND stock IS NOT NULL', [$dir * $l['qty'], $l['id']]);
        if ($dir < 0) q('UPDATE pb_items SET sold_out = 1 WHERE id = ? AND stock IS NOT NULL AND stock <= 0', [$l['id']]);
        else q('UPDATE pb_items SET sold_out = 0 WHERE id = ? AND stock IS NOT NULL AND stock > 0', [$l['id']]);
    }
}
/** Sales take each dish's recipe off ingredient stock (returns put it back). Stock may go below zero: that shows a count is wrong. */
function use_ingredients(array $lines, int $dir = -1, string $ref = ''): void {
    $need = [];
    foreach ($lines as $l) {
        foreach (q('SELECT ingredient_id, qty FROM pb_recipes WHERE item_id = ?', [(int)($l['id'] ?? 0)])->fetchAll() as $r)
            $need[(int)$r['ingredient_id']] = ($need[(int)$r['ingredient_id']] ?? 0) + (float)$r['qty'] * (int)$l['qty'];
    }
    $uid = staff()['id'] ?? null;
    foreach ($need as $ing => $qty) {
        $chg = round($dir * $qty, 3);
        q('UPDATE pb_ingredients SET stock = stock + ? WHERE id = ?', [$chg, $ing]);
        q('INSERT INTO pb_stock_moves (at, ingredient_id, qty, kind, ref, staff_id) VALUES (?,?,?,?,?,?)', [now(), $ing, $chg, $dir < 0 ? 'sale' : 'return', $ref, $uid]);
    }
}
/** Cost of one portion of each dish from its recipe (ingredient cost × qty). */
function dish_costs(): array {
    $c = [];
    foreach (q('SELECT r.item_id, SUM(r.qty * i.cost) c FROM pb_recipes r JOIN pb_ingredients i ON i.id = r.ingredient_id GROUP BY r.item_id')->fetchAll() as $r) $c[(int)$r['item_id']] = round((float)$r['c'], 2);
    return $c;
}
/** Write one line to the audit log. $flag = 1 marks something the owner should look at. */
function audit(string $action, string $ref = '', string $detail = '', ?float $amount = null, int $flag = 0): void {
    try {
        $u = staff();
        q('INSERT INTO pb_audit (at, staff_id, staff_name, action, ref, detail, amount, flag) VALUES (?,?,?,?,?,?,?,?)',
          [now(), $u['id'] ?? null, $u ? ($u['name'] . ' (' . $u['role'] . ')') : 'Guest / device', mb_substr($action, 0, 30), mb_substr($ref, 0, 60), mb_substr($detail, 0, 300), $amount, $flag]);
    } catch (Throwable $e) { error_log('[pixbn audit] ' . $e->getMessage()); }
}
function clean_phone(string $p): string { $d = preg_replace('/\D/', '', $p); return strlen($d) >= 10 ? substr($d, -10) : ''; }
/** Update the customer's visits, spend and loyalty points when a bill is paid. */
function credit_customer(string $phone, string $name, float $total): void {
    if ($phone === '') return;
    $pts = feature('loyalty') ? (int)floor($total / 100) * (int)settings()['loyalty_per_100'] : 0;
    q('INSERT INTO pb_customers (phone, name, visits, spent, points, last_visit) VALUES (?, ?, 1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = IF(VALUES(name) = \'\', name, VALUES(name)), visits = visits + 1, spent = spent + VALUES(spent), points = points + VALUES(points), last_visit = VALUES(last_visit)',
      [$phone, mb_substr($name, 0, 80), round($total, 2), $pts, now()]);
}
function public_order(array $o): array {
    return ['key' => $o['okey'], 'number' => (int)$o['number'], 'table' => $o['table_label'], 'items' => json_decode($o['items'], true), 'note' => $o['note'],
            'status' => $o['status'], 'paid' => (bool)$o['paid'], 'sub' => (float)$o['sub'], 'tax' => (float)$o['tax'], 'total' => (float)$o['total'],
            'bill_requested' => (bool)$o['bill_requested'], 'discount' => (float)($o['discount'] ?? 0), 'kind' => $o['kind'], 'created_at' => $o['created_at'] . 'Z'];
}
/** Staff names by id (cached for the request), for the waiter shown on bills and KOTs. */
function staff_name($id): ?string {
    static $names = null;
    if (!$id) return null;
    if ($names === null) $names = array_column(q('SELECT id, name FROM pb_staff')->fetchAll(), 'name', 'id');
    return $names[(int)$id] ?? null;
}
/** The KOT map for the screen and printers: who sent each ticket, by name. */
function kots_named(array $o): array {
    $map = kot_map($o);
    foreach ($map as &$v) { if (!empty($v['by'])) $v['w'] = staff_name($v['by']); unset($v['by']); } unset($v);
    return $map;
}
function staff_order(array $o): array {
    $kots = kots_named($o); $w = staff_name($o['staff_id'] ?? null);
    if (!$w) foreach ($kots as $v) if (!empty($v['w'])) { $w = $v['w']; break; }
    return public_order($o) + ['waiter' => $w, 'id' => (int)$o['id'], 'method' => $o['method'], 'waiter_called' => (bool)$o['waiter_called'], 'distance_m' => $o['distance_m'] === null ? null : (int)$o['distance_m'],
            'source' => $o['source'], 'customer' => $o['customer'], 'phone' => $o['phone'] ?? '', 'kot' => (int)($o['kot'] ?? 1),
            'payments' => $o['payments'] ? json_decode($o['payments'], true) : [], 'party' => (int)($o['party'] ?? 1), 'gst_rate' => isset($o['gst_rate']) && $o['gst_rate'] !== null ? (float)$o['gst_rate'] : null,
            'gst_info' => !empty($o['gst_info']) ? (json_decode($o['gst_info'], true) ?: null) : null, 'paid_at' => $o['paid_at'] ? $o['paid_at'] . 'Z' : null, 'updated_at' => $o['updated_at'] . 'Z',
            'kots' => (object)$kots, 'inv_no' => $o['inv_no'] ?? null, 'platform' => $o['platform'] ?? null, 'ext_ref' => $o['ext_ref'] ?? null,
            'parcel' => (float)($o['parcel'] ?? 0), 'parcel_off' => (int)($o['parcel_off'] ?? 0), 'parcel_amt' => isset($o['parcel_amt']) && $o['parcel_amt'] !== null ? (float)$o['parcel_amt'] : null, 'parcel_label' => (string)($o['parcel_label'] ?? ''), 'edited_at' => !empty($o['edited_at']) ? $o['edited_at'] . 'Z' : null, 'voids' => !empty($o['voids']) ? (json_decode($o['voids'], true) ?: []) : []];
}

// ---------- invoice numbers (financial year) ----------
/** The financial year a time falls in, e.g. "26-27" for April 2026 – March 2027 when the year starts in April. */
function fy_label(?int $t = null): string {
    $t = $t ?? time(); $m = (int)date('n', $t); $y = (int)date('Y', $t); $start = max(1, min(12, (int)(settings()['fy_start'] ?? 4)));
    $y0 = $m >= $start ? $y : $y - 1;
    return $start === 1 ? (string)$y0 : sprintf('%02d-%02d', $y0 % 100, ($y0 + 1) % 100);
}
/** Give a paid bill the next invoice number of the financial year (no gaps: only paid bills get one). Call inside a transaction. */
function assign_invoice(int $id): string {
    $have = q('SELECT inv_no FROM pb_orders WHERE id = ?', [$id])->fetchColumn();
    if ($have) return (string)$have;
    $fy = fy_label(); $seq = 1 + (int)q('SELECT COALESCE(MAX(inv_seq), 0) FROM pb_orders WHERE inv_fy = ? FOR UPDATE', [$fy])->fetchColumn();
    $pre = trim((string)(settings()['inv_prefix'] ?? ''));
    $no = ($pre !== '' ? $pre . '/' : '') . $fy . '/' . str_pad((string)$seq, 5, '0', STR_PAD_LEFT);
    q('UPDATE pb_orders SET inv_no = ?, inv_fy = ?, inv_seq = ? WHERE id = ?', [$no, $fy, $seq, $id]);
    return $no;
}

// ---------- discount permissions ----------
/** Highest discount (%) this role may give on its own; null = no limit (admin, developer). */
function disc_limit(string $role): ?float {
    if (in_array($role, ['admin', 'developer'], true)) return null;
    $l = settings()['disc_limits'] ?? []; return (float)(is_array($l) ? ($l[$role] ?? 0) : 0);
}
/** Refuse a discount above the person's limit unless a manager (admin) signs it off with their username and password. */
function disc_check(array $u, float $sub, float $disc, array $b, string $ref): void {
    if ($disc <= 0.009 || $sub <= 0) return;
    $lim = disc_limit($u['role']); if ($lim === null) return;
    $pct = round($disc / $sub * 100, 2); if ($pct <= $lim + 0.01) return;
    $ap = is_array($b['approver'] ?? null) ? $b['approver'] : null;
    $need = ['need_approval' => true, 'limit' => $lim, 'pct' => $pct];
    if (!$ap) fail("Your discount limit is {$lim}%. This bill has {$pct}% off: a manager must approve it.", 403, $need);
    $un = mb_strtolower(trim((string)($ap['username'] ?? ''))); $k = 'approve:' . $un;
    if (attempts($k, 900) >= 8) fail('Too many wrong manager passwords. Wait 15 minutes.', 429);
    $m = q("SELECT * FROM pb_staff WHERE username = ? AND active = 1 AND role IN ('admin', 'developer')", [$un])->fetch();
    if (!$m || !password_verify((string)($ap['password'] ?? ''), $m['pass_hash'])) { record_attempt($k); fail('Manager username or password is wrong (only an Admin can approve).', 403, $need + ['wrong' => true]); }
    clear_attempts($k);
    audit('discount_approved', $ref, "{$pct}% discount by {$u['name']} approved by {$m['name']} (limit {$lim}%)", $disc, 1);
}

// ---------- kitchen tickets (KOT) ----------
// Every round of items on a bill is its own kitchen ticket with its own status, so a second order at a table
// never changes (or seems to cancel) the first one. Stored as {"1": {"s": "served", "t": 1700000000}, ...}.
const PB_KOT_RANK = ['new' => 0, 'preparing' => 1, 'ready' => 2, 'served' => 3];
function kot_map(array $o): array {
    $saved = $o['kots'] ? (json_decode($o['kots'], true) ?: []) : [];
    $t = strtotime(($o['created_at'] ?? 'now') . ' UTC');
    $map = []; $last = (int)($o['kot'] ?? 1);
    $legacy = in_array($o['status'], ['new', 'preparing', 'ready', 'served'], true) ? $o['status'] : 'served';
    foreach (json_decode($o['items'], true) ?: [] as $l) {
        $k = (string)($l['kot'] ?? 1);
        // bills from before per-ticket status: the order's status belonged to its latest ticket
        if (!isset($map[$k])) $map[$k] = $saved[$k] ?? ['s' => (int)$k >= $last ? $legacy : 'served', 't' => $t];
    }
    ksort($map, SORT_NUMERIC);
    return $map;
}
/** Order status = the least-advanced of its tickets (served only when every ticket is served). */
function kot_status(array $map): string {
    $min = 3; foreach ($map as $k) $min = min($min, PB_KOT_RANK[$k['s']] ?? 3);
    return array_search($min, PB_KOT_RANK, true);
}
function save_kots(int $id, array $map): void {
    q('UPDATE pb_orders SET kots = ?, status = IF(status = \'cancelled\', status, ?), updated_at = ? WHERE id = ?', [json_encode($map), kot_status($map), now(), $id]);
}

// ---------- developer customisation ----------
function ui(): array { $u = settings()['ui']; return is_array($u) ? $u : []; }
function feature(string $k): bool { $f = ui()['features'] ?? []; return array_key_exists($k, $f) ? (bool)$f[$k] : (PB_FEATURES[$k] ?? true); }
function pay_methods(): array { $m = ui()['pay_methods'] ?? null; return is_array($m) && $m ? array_values($m) : PB_PAY_METHODS; }
/** Swiggy, Zomato … as set in Setup: [{name, commission}] */
function aggregators(): array { $a = settings()['aggregators'] ?? []; return is_array($a) ? array_values(array_filter($a, fn($x) => is_array($x) && ($x['name'] ?? '') !== '')) : []; }
/** Methods a bill may be paid with: the café's own, Credit (Khata) when on, and the platform for its own online orders. */
function bill_methods(array $o): array {
    $m = pay_methods(); if (feature('khata')) $m[] = 'Credit';
    if (!empty($o['platform'])) $m[] = $o['platform'];
    return $m;
}

// ---------- subscription licence ----------
// A licence key is "PBX1.<payload>.<signature>": the payload (café, website, plan, expiry) is signed with the
// provider's private key in the License Manager; this app only holds the public key, so it can check keys but not make them.
function b64u_dec(string $s): string|false { return base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true); }
/** WebCrypto signs ECDSA as raw r||s; OpenSSL wants DER. */
function ecdsa_raw_to_der(string $raw): string {
    $int = function (string $x): string { $x = ltrim($x, "\0"); if ($x === '' || ord($x[0]) > 0x7f) $x = "\0" . $x; return "\x02" . chr(strlen($x)) . $x; };
    $seq = $int(substr($raw, 0, 32)) . $int(substr($raw, 32, 32));
    return "\x30" . chr(strlen($seq)) . $seq;
}
function site_host(): string { return strtolower(preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? ''))); }
/** Returns [payload|null, error|null]. */
function license_decode(string $key): array {
    $key = preg_replace('/\s+/', '', $key);
    // the checking key: license_key.php, or the copy remembered once it verified a real licence
    // (so re-uploading or updating the files can never knock an activated café back to the trial)
    $keys = array_values(array_unique(array_filter([defined('PB_LICENSE_PUBKEY') ? (string)PB_LICENSE_PUBKEY : '', (string)(settings()['license_pub'] ?? '')])));
    if (!$keys) return [null, 'This site is missing license_key.php from your software provider.'];
    if (!function_exists('openssl_verify')) return [null, 'This server has no OpenSSL, so licences cannot be checked. Ask your host to enable it.'];
    $p = explode('.', $key);
    if (count($p) !== 3 || $p[0] !== 'PBX1') return [null, 'That is not a PIXBN licence key. Copy the whole key, starting with PBX1.'];
    $raw = b64u_dec($p[2]); $json = b64u_dec($p[1]);
    if ($raw === false || strlen($raw) !== 64 || $json === false) return [null, 'The licence key is incomplete. Copy it again.'];
    $good = null;
    foreach ($keys as $pub) if (@openssl_verify($p[0] . '.' . $p[1], ecdsa_raw_to_der($raw), $pub, OPENSSL_ALGO_SHA256) === 1) { $good = $pub; break; }
    if ($good !== null && $good !== (string)(settings()['license_pub'] ?? '')) save_settings(['license_pub' => $good]);
    if ($good === null) return [null, 'This licence key is not valid (signature check failed).'];
    $d = json_decode($json, true);
    if (!is_array($d) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($d['exp'] ?? ''))) return [null, 'This licence key is damaged.'];
    $dom = strtolower(trim((string)($d['domain'] ?? '*')));
    $host = site_host();
    if ($dom !== '*' && $host !== $dom && $host !== 'www.' . $dom) return [null, "This licence is for {$dom}, not {$host}."];
    return [$d, null];
}
function license_state(): array {
    static $st = null;
    if ($st !== null) return $st;
    $s = settings();
    $today = strtotime(date('Y-m-d'));
    [$d, $err] = $s['license_key'] !== '' ? license_decode($s['license_key']) : [null, null];
    if ($d) {
        $left = (int)round((strtotime($d['exp']) - $today) / 86400);
        $status = $left >= 0 ? ($left <= 30 ? 'expiring' : 'active') : ($left >= -PB_GRACE_DAYS ? 'grace' : 'expired');
        return $st = ['status' => $status, 'locked' => $status === 'expired', 'days_left' => $left, 'exp' => $d['exp'], 'start' => (string)($d['start'] ?? ''), 'cafe' => (string)($d['cafe'] ?? ''),
                      'plan' => (string)($d['plan'] ?? 'Yearly'), 'domain' => (string)($d['domain'] ?? '*'), 'id' => (string)($d['lid'] ?? ''), 'grace_days' => PB_GRACE_DAYS, 'error' => null];
    }
    // the owner ended the subscription: locked until a licence key is activated again
    if (!empty($s['license_ended'])) return $st = ['status' => 'ended', 'locked' => true, 'days_left' => 0, 'exp' => '', 'start' => '', 'cafe' => '', 'plan' => 'Ended',
        'domain' => site_host(), 'id' => '', 'grace_days' => PB_GRACE_DAYS, 'error' => null];
    // no (valid) licence yet: free trial from the first day the app ran
    if ($s['trial_start'] === '') { $s['trial_start'] = date('Y-m-d'); save_settings(['trial_start' => $s['trial_start']]); }
    $left = PB_TRIAL_DAYS - (int)round(($today - strtotime($s['trial_start'])) / 86400);
    return $st = ['status' => $left >= 0 ? 'trial' : 'expired', 'locked' => $left < 0, 'days_left' => $left, 'exp' => date('Y-m-d', strtotime($s['trial_start']) + PB_TRIAL_DAYS * 86400), 'start' => $s['trial_start'],
                  'cafe' => '', 'plan' => 'Free trial', 'domain' => site_host(), 'id' => '', 'grace_days' => PB_GRACE_DAYS, 'error' => $err];
}

// ---------- AI assistant: NVIDIA Nemotron 3 Ultra (OpenAI-compatible API at build.nvidia.com) ----------
const PB_AI_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
function ai_cfg(): array { return array_merge(PB_DEFAULTS['ai'], (array)(settings()['ai'] ?? [])); }
/** What the Setup screen may see: never the key itself, only its last 4 letters. */
function ai_public(): array { $c = ai_cfg(); return ['on' => (bool)$c['on'], 'model' => $c['model'], 'base' => $c['base'], 'has_key' => $c['key'] !== '', 'key_tail' => $c['key'] !== '' ? substr($c['key'], -4) : '', 'default_model' => PB_AI_MODEL, 'default_base' => PB_DEFAULTS['ai']['base']]; }
/** The café's numbers for the assistant: totals, dishes, hours and stock only. No customer names or phone numbers leave the café. */
function ai_context(): string {
    $s = settings(); $today = date('Y-m-d'); $from = date('Y-m-d', strtotime('-29 days'));
    $cur = '₹'; $L = [];
    $L[] = "Café: {$s['cafe_name']}. Today is " . date('l, j F Y, g:i A') . '. Currency: Indian rupees (₹). GST ' . (!empty($s['gst_on']) ? 'on, ' . $s['gst'] . '% normal rate, prices ' . ($s['gst_mode'] ?? 'exclusive') : 'off') . '.';
    $rows = q("SELECT day, kind, total, discount, items, payments, method, created_at, platform FROM pb_orders WHERE paid = 1 AND status != 'cancelled' AND day >= ? ORDER BY id DESC LIMIT 20000", [$from])->fetchAll();
    $byDay = []; $items = []; $hours = []; $kinds = []; $meth = []; $wd = []; $disc = 0; $plat = [];
    foreach ($rows as $o) {
        $t = (float)$o['total']; $d = $o['day'];
        $byDay[$d] ??= [0, 0]; $byDay[$d][0]++; $byDay[$d][1] += $t; $disc += (float)$o['discount'];
        $h = (int)date('G', strtotime($o['created_at'] . ' UTC')); $hours[$h] = ($hours[$h] ?? 0) + $t;
        $w = date('l', strtotime($d)); $wd[$w] = ($wd[$w] ?? 0) + $t;
        $kinds[$o['kind']] = ($kinds[$o['kind']] ?? 0) + $t;
        if (!empty($o['platform'])) $plat[$o['platform']] = ($plat[$o['platform']] ?? 0) + $t;
        foreach (payments_of($o) as $p) $meth[$p['method']] = ($meth[$p['method']] ?? 0) + (float)$p['amount'];
        foreach (json_decode($o['items'], true) ?: [] as $l) { $k = preg_replace('/ \([\d.]+ kg\)$/', '', (string)$l['name']);
            $items[$k] ??= [0, 0]; $items[$k][0] += (float)$l['qty']; $items[$k][1] += (float)$l['qty'] * (float)$l['price']; }
    }
    $m = fn($v) => $cur . number_format($v, 0);
    $sum = array_sum(array_column($byDay, 1)); $n = array_sum(array_column($byDay, 0));
    $L[] = "\nLAST 30 DAYS ($from to $today): $n paid bills, sales " . $m($sum) . ', average bill ' . ($n ? $m($sum / $n) : '-') . ', discounts given ' . $m($disc) . '.';
    $L[] = 'Sales by day (date: bills, sales): ' . ($byDay ? implode('; ', array_map(fn($d, $v) => "$d: {$v[0]}, " . $m($v[1]), array_keys($byDay), $byDay)) : 'no sales yet');
    arsort($wd); $L[] = 'Sales by weekday: ' . implode(', ', array_map(fn($k, $v) => "$k " . $m($v), array_keys($wd), $wd));
    ksort($hours); $L[] = 'Sales by hour of day: ' . implode(', ', array_map(fn($k, $v) => date('g A', mktime($k, 0)) . ' ' . $m($v), array_keys($hours), $hours));
    arsort($kinds); $L[] = 'By order type: ' . implode(', ', array_map(fn($k, $v) => "$k " . $m($v), array_keys($kinds), $kinds));
    arsort($meth); $L[] = 'By payment method: ' . implode(', ', array_map(fn($k, $v) => "$k " . $m($v), array_keys($meth), $meth));
    if ($plat) { arsort($plat); $L[] = 'Online platforms: ' . implode(', ', array_map(fn($k, $v) => "$k " . $m($v), array_keys($plat), $plat)); }
    uasort($items, fn($a, $b) => $b[1] <=> $a[1]);
    $L[] = 'Dishes sold (name: quantity, sales), best first: ' . ($items ? implode('; ', array_map(fn($k, $v) => "$k: " . round($v[0], 2) . ', ' . $m($v[1]), array_keys(array_slice($items, 0, 60, true)), array_slice($items, 0, 60, true))) : 'none');
    $td = $byDay[$today] ?? [0, 0];
    $L[] = "\nTODAY so far: {$td[0]} paid bills, sales " . $m($td[1]) . '. Open (unpaid) bills now: ' . (int)q("SELECT COUNT(*) FROM pb_orders WHERE paid = 0 AND status != 'cancelled'")->fetchColumn() . '.';
    $menu = q('SELECT name, price, cat, sold_out, stock, low_stock FROM pb_items ORDER BY cat, sort, name LIMIT 300')->fetchAll();
    $sold = array_keys($items);
    $L[] = "\nMENU (category | dish | price | notes):";
    foreach ($menu as $i) $L[] = "{$i['cat']} | {$i['name']} | " . $m((float)$i['price']) . ' |' . ($i['sold_out'] ? ' sold out' : '') . ($i['stock'] !== null ? " stock {$i['stock']}" . ((int)$i['stock'] <= (int)$i['low_stock'] ? ' (LOW)' : '') : '') . (in_array($i['name'], $sold, true) ? '' : ' no sales in 30 days');
    try {
        $ing = q('SELECT name, unit, stock, low, cost FROM pb_ingredients WHERE active = 1 ORDER BY name LIMIT 200')->fetchAll();
        if ($ing) { $L[] = "\nINGREDIENTS (name: stock, low level, cost per unit):";
            foreach ($ing as $g) $L[] = "{$g['name']}: " . (0 + $g['stock']) . " {$g['unit']}, low at " . (0 + $g['low']) . ', ' . $cur . (0 + $g['cost']) . "/{$g['unit']}" . ((float)$g['stock'] <= (float)$g['low'] ? ' (LOW)' : ''); }
    } catch (Throwable $e) { /* no ingredients table yet */ }
    return implode("\n", $L);
}
/** Ask the model. $messages: [['role' => 'user'|'assistant', 'content' => …], …]. Returns the answer text. */
function ai_call(array $messages, int $maxTokens = 1800): string {
    $c = ai_cfg();
    if ($c['key'] === '') fail('Add your NVIDIA API key first (AI assistant → Settings).');
    if (!function_exists('curl_init')) fail('This server has no PHP cURL, so it cannot reach the AI. Ask your host to enable the curl extension.');
    @set_time_limit(180);
    $ch = curl_init(rtrim($c['base'], '/') . '/chat/completions');
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_TIMEOUT => 150,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json', 'Authorization: Bearer ' . $c['key']],
        CURLOPT_POSTFIELDS => json_encode(['model' => $c['model'], 'messages' => $messages, 'temperature' => 0.6, 'top_p' => 0.95, 'max_tokens' => $maxTokens, 'stream' => false], JSON_UNESCAPED_UNICODE)]);
    $raw = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch); curl_close($ch);
    if ($raw === false) fail('Could not reach the AI service: ' . ($err ?: 'no answer') . '. Check the internet connection and try again.', 502);
    $d = json_decode((string)$raw, true);
    $msg = is_array($d) ? ($d['error']['message'] ?? (is_string($d['error'] ?? null) ? $d['error'] : null) ?? $d['detail'] ?? $d['title'] ?? '') : '';
    if (is_array($msg)) $msg = json_encode($msg);
    if ($code === 401 || $code === 403) fail('NVIDIA did not accept the API key. Check it at build.nvidia.com and save it again.', 502);
    if ($code === 404) fail('The AI model "' . $c['model'] . '" was not found. Use ' . PB_AI_MODEL . '.', 502);
    if ($code === 429) fail('The AI is busy or your free NVIDIA limit is used up. Wait a minute and ask again.', 502);
    if ($code < 200 || $code >= 300) fail('The AI service answered with an error (' . $code . ')' . ($msg ? ': ' . mb_substr((string)$msg, 0, 200) : '.'), 502);
    $text = (string)($d['choices'][0]['message']['content'] ?? '');
    $text = trim(preg_replace('/^.*?<\/think>/s', '', preg_replace('/<think>.*?<\/think>/s', '', $text)));   // hide the model's private reasoning
    if ($text === '') fail(($d['choices'][0]['finish_reason'] ?? '') === 'length' ? 'The AI ran out of room before answering. Ask a shorter question.' : 'The AI gave an empty answer. Try asking again.', 502);
    return $text;
}

/** The café printers as a staff device sees them: only an admin's device learns the station's id (it is how the station proves itself). */
function shared_printers(array $u): ?array {
    $sh = settings()['print_shared'];
    if (!is_array($sh) || empty($sh['station'])) return null;
    if (!in_array('setup', PB_ROLES[$u['role']] ?? [], true)) unset($sh['station']);
    return $sh;
}

// ---------- time-based menus: categories in a timed menu are served only while one of their menus is on ----------
function menu_on(array $m, ?int $ts = null): bool {
    $ts = $ts ?? time(); $now = (int)date('G', $ts) * 60 + (int)date('i', $ts);
    $mins = fn($t) => preg_match('/^(\d{1,2}):(\d{2})$/', (string)$t, $x) ? (int)$x[1] * 60 + (int)$x[2] : 0;
    $from = $mins($m['from'] ?? '00:00'); $to = $mins($m['to'] ?? '23:59');
    $days = array_map('intval', (array)($m['days'] ?? []));
    $today = (int)date('w', $ts); $yday = ($today + 6) % 7;
    if ($from <= $to) return (!$days || in_array($today, $days, true)) && $now >= $from && $now < $to;
    // past midnight (e.g. 22:00 – 02:00): tonight's part, or the part left over from yesterday
    return ($now >= $from && (!$days || in_array($today, $days, true))) || ($now < $to && (!$days || in_array($yday, $days, true)));
}
/** Categories not served right now => when they are served (e.g. "Breakfast 7:00 am – 11:00 am"). */
function cats_off_now(?int $ts = null): array {
    $times = (array)(settings()['menu_times'] ?? []); $on = []; $when = [];
    $fmt = fn($t) => date('g:i a', strtotime('2000-01-01 ' . $t));
    foreach ($times as $m) foreach ((array)($m['cats'] ?? []) as $c) {
        $when[$c][] = ($m['name'] ?? 'Menu') . ' ' . $fmt($m['from'] ?? '00:00') . ' – ' . $fmt($m['to'] ?? '23:59');
        if (menu_on($m, $ts)) $on[$c] = true;
    }
    $off = [];
    foreach ($when as $c => $w) if (empty($on[$c])) $off[$c] = implode(', ', $w);
    return $off;
}
function menus_now(?int $ts = null): array {
    return array_values(array_map(fn($m) => ['name' => (string)($m['name'] ?? ''), 'to' => date('g:i a', strtotime('2000-01-01 ' . ($m['to'] ?? '23:59')))],
        array_filter((array)(settings()['menu_times'] ?? []), fn($m) => menu_on($m, $ts))));
}

// ---------- daily check-in with the Pixberry partner portal: website, café name, version and licence status only ----------
// (no bills, customers or sales). Change the address in config.php with: const PB_PARTNER_URL = 'https://…/api.php';  or '' to switch it off.
function partner_url(): string { return defined('PB_PARTNER_URL') ? (string)PB_PARTNER_URL : 'https://partner.pixberry.in/api.php'; }
function partner_ping_due(): bool { $u = partner_url(); return $u !== '' && function_exists('curl_init') && time() - (int)(settings()['partner_seen'] ?? 0) > 86400; }
function partner_ping(): void {
    if (!partner_ping_due()) return;
    save_settings(['partner_seen' => time()]);   // once a day, even if the portal is down
    $s = settings(); $l = license_state();
    $body = json_encode(['domain' => site_host(), 'cafe' => $s['cafe_name'], 'version' => PB_VERSION, 'status' => $l['status'], 'days_left' => $l['days_left'], 'key' => $s['license_key']], JSON_UNESCAPED_UNICODE);
    $c = curl_init(partner_url() . '?a=ping');
    curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_HTTPHEADER => ['Content-Type: application/json'], CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 6, CURLOPT_CONNECTTIMEOUT => 4]);
    @curl_exec($c); curl_close($c);
}
