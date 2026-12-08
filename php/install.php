<?php
declare(strict_types=1);
// Friendly checks before anything else: PIXBN needs PHP 8.1+ with a few standard extensions.
if (PHP_VERSION_ID < 80100) { http_response_code(500); exit('<h2 style="font-family:sans-serif">PIXBN needs PHP 8.1 or newer (this server has ' . PHP_VERSION . ').</h2><p style="font-family:sans-serif">Hostinger: hPanel → Websites → Manage → Advanced → <b>PHP Configuration</b> → choose PHP 8.2 or 8.3 → Update. Then reload this page.</p>'); }
$missing = array_values(array_filter(['pdo_mysql', 'openssl', 'mbstring', 'gd'], fn($e) => !extension_loaded($e)));
require __DIR__ . '/lib.php';

$installed = is_file(__DIR__ . '/config.php');
$err = ''; $done = false; $existing = false;
$v = fn($k, $d = '') => h($_POST[$k] ?? $d);

if (!$installed && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $host = trim($_POST['db_host'] ?? ''); $name = trim($_POST['db_name'] ?? ''); $user = trim($_POST['db_user'] ?? ''); $pass = (string)($_POST['db_pass'] ?? '');
    $cafe = trim($_POST['cafe'] ?? ''); $admin = trim($_POST['admin_user'] ?? ''); $apass = (string)($_POST['admin_pass'] ?? '');
    $tables = max(1, min(60, (int)($_POST['tables'] ?? 8)));
    $dev = trim($_POST['dev_user'] ?? ''); $dpass = (string)($_POST['dev_pass'] ?? '');
    try {
        if ($host === '' || $name === '' || $user === '') throw new RuntimeException('Fill in all the database details.');
        $pdo = new PDO("mysql:host=$host;dbname=$name;charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        // this database already holds PIXBN (a reinstall, or config.php was lost): keep the café, logins and data as they are
        $existing = (bool)$pdo->query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pb_staff'")->fetchColumn()
            && (int)$pdo->query("SELECT COUNT(*) FROM pb_staff WHERE role IN ('admin', 'developer') AND active = 1")->fetchColumn() > 0;
        if (!$existing && $cafe === '') throw new RuntimeException('Enter your café name.');
        if ((!$existing || $admin !== '' && $apass !== '') && !preg_match('/^[A-Za-z0-9_.-]{3,40}$/', $admin)) throw new RuntimeException('Admin username: 3–40 letters, numbers, dots, dashes or underscores.');
        if ((!$existing || $apass !== '') && strlen($apass) < 8) throw new RuntimeException('Admin password must be at least 8 characters.');
        if ($dev !== '' && (!preg_match('/^[A-Za-z0-9_.-]{3,40}$/', $dev) || strlen($dpass) < 8 || strcasecmp($dev, $admin) === 0))
            throw new RuntimeException('Developer login: a different username (3–40 letters/numbers) and a password of 8+ characters, or leave both empty.');
        foreach (schema() as $sql) $pdo->exec($sql);
        $cfg = "<?php\n// Written by install.php. Keep this file private.\n"
             . 'const PB_DB_HOST = ' . var_export($host, true) . ";\n"
             . 'const PB_DB_NAME = ' . var_export($name, true) . ";\n"
             . 'const PB_DB_USER = ' . var_export($user, true) . ";\n"
             . 'const PB_DB_PASS = ' . var_export($pass, true) . ";\n"
             . "const PB_TZ = 'Asia/Kolkata';\n";
        if (@file_put_contents(__DIR__ . '/config.php', $cfg) === false) throw new RuntimeException('Could not write config.php. Check the folder is writable in File Manager.');
        require __DIR__ . '/config.php';
        pb_keep_safe();   // keep a safe copy outside the website files
        if (!$existing || $apass !== '') q('INSERT INTO pb_staff (username, name, pass_hash, role) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE pass_hash = VALUES(pass_hash), role = \'admin\', active = 1',
          [$admin, 'Owner', password_hash($apass, PASSWORD_DEFAULT), 'admin']);
        if ($dev !== '') q('INSERT INTO pb_staff (username, name, pass_hash, role) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE pass_hash = VALUES(pass_hash), role = \'developer\', active = 1',
            [$dev, 'Developer', password_hash($dpass, PASSWORD_DEFAULT), 'developer']);
        if ($cafe !== '') save_settings(['cafe_name' => $cafe]);
        if ((int)q('SELECT COUNT(*) FROM pb_tables')->fetchColumn() === 0) {
            for ($i = 1; $i <= $tables; $i++) q('INSERT INTO pb_tables (label, token, sort) VALUES (?, ?, ?)', ["T$i", token(), $i]);
            q('INSERT INTO pb_tables (label, token, kind, sort) VALUES (?, ?, ?, ?)', ['Counter', token(), 'counter', 999]);
        }
        $done = true;
    } catch (PDOException $e) {
        $err = 'Could not connect to the database. Check the host, name, username and password from your hosting panel (MySQL Databases). Details: ' . $e->getMessage();
    } catch (Throwable $e) { $err = $e->getMessage(); }
}
?><!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Install PIXBN Plus · Café ERP &amp; POS</title>
<link rel="stylesheet" href="admin.css?v=<?= @filemtime(__DIR__ . '/admin.css') ?>"></head>
<body class="center"><main class="card narrow">
<h1>PIXBN Plus setup</h1><p class="muted" style="margin-top:-6px">Café ERP &amp; POS Software · by Pixberry</p>
<?php if ($installed && !$done): ?>
  <p>PIXBN is already installed. <a href="admin.php">Open the back office</a>.</p>
  <p class="hint">To reinstall, delete <code>config.php</code> in File Manager first. Your data in the database is kept.</p>
<?php elseif ($done): ?>
  <p class="banner ok"><?= $existing ? 'Reconnected! Your café, logins, bills and settings are all still there.' : 'Installed! Your database is ready.' ?></p>
  <ol><li><a href="admin.php">Open the back office</a> and sign in<?= $existing && $apass === '' ? ' with your usual login' : ' as <b>' . h($admin) . '</b>' ?>.</li>
  <li>In <b>Setup</b>, stand inside your café and press <b>Use my current location</b>, then add your menu.</li>
  <li>For safety, delete <code>install.php</code> in File Manager.</li></ol>
<?php else: ?>
  <p class="muted">Enter the MySQL details from your hosting panel (Hostinger: <b>hPanel → Websites → Manage → Databases → Management</b>).</p>
  <p class="banner info"><b>Seeing this after an update?</b> Enter only the 4 database details and press Install. Your café, logins, bills and settings are kept (leave the rest empty). After this, PIXBN keeps a safe copy of these details, so updates won't ask again.</p>
  <?php $files = pb_missing_files(); if ($files): ?><p class="banner bad">Some PIXBN files didn't upload: <b><?= h(implode(', ', $files)) ?></b>. Upload the zip again and <b>Extract</b> it into this folder before installing.</p><?php endif; ?>
  <?php if (!is_file(__DIR__ . '/.htaccess')): ?><p class="banner warn">The hidden file <b>.htaccess</b> is missing (it adds https and extra security). Extract the zip in File Manager to include it, or turn on <b>Force HTTPS</b> in hPanel → Security → SSL.</p><?php endif; ?>
  <?php if ($missing): ?><p class="banner bad">This server is missing the PHP extension(s): <b><?= h(implode(', ', $missing)) ?></b>. Hostinger: hPanel → Advanced → PHP Configuration → <b>PHP Extensions</b>, tick them and save.<?= in_array('gd', $missing, true) && count($missing) === 1 ? ' (Only dish photo resizing needs gd; you can continue without it.)' : '' ?></p><?php endif; ?>
  <?php if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off'): ?><p class="banner warn">This page is not on https yet. Turn on the free SSL first (hPanel → Security → SSL) and open <b>https://</b> your-domain/install.php, so guest location and printers work.</p><?php endif; ?>
  <?php if ($err): ?><p class="banner bad"><?= h($err) ?></p><?php endif; ?>
  <form method="post" class="grid">
    <label>MySQL host name<input name="db_host" required placeholder="localhost" value="<?= $v('db_host', 'localhost') ?>"></label>
    <label>MySQL database name<input name="db_name" required placeholder="u123456789_pixberry" value="<?= $v('db_name') ?>"></label>
    <label>MySQL username<input name="db_user" required placeholder="u123456789_pixberry" value="<?= $v('db_user') ?>"></label>
    <label>MySQL password<input name="db_pass" type="password" placeholder="The password you set for this database user"></label>
    <hr>
    <label>Café name<input name="cafe" value="<?= $v('cafe') ?>"></label>
    <label>Number of tables<input name="tables" type="number" min="1" max="60" value="<?= $v('tables', '8') ?>"></label>
    <label>Admin username<input name="admin_user" value="<?= $v('admin_user', 'admin') ?>" autocomplete="username"></label>
    <label>Admin password (8+ characters)<input name="admin_pass" type="password" minlength="8" autocomplete="new-password"></label>
    <hr><p class="hint" style="margin:0">Optional, for the software provider: a <b>developer</b> login can customise screens and buttons and sets the passcode needed for new QR codes. The café's admin can't see or change it.</p>
    <label>Developer username<input name="dev_user" value="<?= $v('dev_user') ?>" autocomplete="off"></label>
    <label>Developer password (8+ characters)<input name="dev_pass" type="password" minlength="8" autocomplete="new-password"></label>
    <button class="btn primary">Install</button>
  </form>
<?php endif; ?>
</main></body></html>
