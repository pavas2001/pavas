<?php
declare(strict_types=1);
if (PHP_VERSION_ID < 80100) exit('The partner portal needs PHP 8.1 or newer.');
header('X-Robots-Tag: noindex, nofollow');
$done = is_file(__DIR__ . '/config.php'); $err = ''; $ok = false;
$h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES);
if (!$done && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $host = trim($_POST['db_host'] ?? ''); $name = trim($_POST['db_name'] ?? ''); $user = trim($_POST['db_user'] ?? ''); $pass = (string)($_POST['db_pass'] ?? '');
    $un = strtolower(trim($_POST['username'] ?? '')); $pw = (string)($_POST['password'] ?? ''); $full = trim($_POST['name'] ?? '') ?: 'Pixberry';
    try {
        if (!preg_match('/^[a-z0-9._-]{3,40}$/', $un)) throw new RuntimeException('Username: 3–40 letters or numbers.');
        if (strlen($pw) < 10) throw new RuntimeException('Use a password of at least 10 letters: this login sees every café.');
        new PDO("mysql:host=$host;dbname=$name;charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $cfg = "<?php\n// Partner portal database login (written by install.php). Keep this file private.\nconst PP_DB_HOST = " . var_export($host, true) . ";\nconst PP_DB_NAME = " . var_export($name, true) . ";\nconst PP_DB_USER = " . var_export($user, true) . ";\nconst PP_DB_PASS = " . var_export($pass, true) . ";\n";
        if (@file_put_contents(__DIR__ . '/config.php', $cfg) === false) throw new RuntimeException('Could not write config.php. Check the folder is writable.');
        require __DIR__ . '/lib.php';
        pp_schema();
        if (!q("SELECT 1 FROM pp_users WHERE role = 'owner'")->fetchColumn())
            q('INSERT INTO pp_users (username, pass, name, role, created_at) VALUES (?, ?, ?, ?, ?)', [$un, password_hash($pw, PASSWORD_DEFAULT), mb_substr($full, 0, 80), 'owner', time()]);
        $ok = true;
    } catch (Throwable $e) { if (is_file(__DIR__ . '/config.php') && !$ok) @unlink(__DIR__ . '/config.php'); $err = $e instanceof PDOException ? 'Could not connect to the database: ' . $e->getMessage() : $e->getMessage(); }
}
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Set up the partner portal</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#f4f7fc;color:#0b1b33;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
.c{background:#fff;border-radius:18px;padding:24px;width:100%;max-width:460px;box-shadow:0 10px 40px -20px #0b1b3355}h1{margin:0 0 4px;color:#2563eb;font-size:24px}p{color:#4a5a77;line-height:1.5}
label{display:grid;gap:4px;font-size:14px;font-weight:600;margin-top:10px}input{padding:11px;border:1px solid #c4d1e2;border-radius:10px;font-size:15px}button{margin-top:16px;width:100%;padding:13px;border:0;border-radius:12px;background:#2563eb;color:#fff;font-size:16px;font-weight:700}
.bad{background:#fdecec;color:#a11;padding:10px;border-radius:10px}.ok{background:#e8f7ee;color:#11633a;padding:10px;border-radius:10px}h2{font-size:15px;margin:18px 0 0}</style></head><body><div class="c">
<h1>Pixberry partner portal</h1>
<?php if ($ok): ?><p class="ok"><b>Ready.</b> Delete <b>install.php</b> from this folder, then <a href="./">sign in</a>.</p>
<?php elseif ($done): ?><p>The portal is already set up. Delete <b>install.php</b> and <a href="./">sign in</a>.</p>
<?php else: ?><p>Create a MySQL database in Hostinger (hPanel → Databases), then fill this in once.</p><?php if ($err) echo '<p class="bad">' . $h($err) . '</p>'; ?>
<form method="post"><h2>Database</h2><label>Host<input name="db_host" value="<?= $h($_POST['db_host'] ?? 'localhost') ?>" required></label><label>Database name<input name="db_name" value="<?= $h($_POST['db_name'] ?? '') ?>" required></label>
<label>Database user<input name="db_user" value="<?= $h($_POST['db_user'] ?? '') ?>" required></label><label>Database password<input type="password" name="db_pass"></label>
<h2>Your Pixberry login</h2><label>Your name<input name="name" value="<?= $h($_POST['name'] ?? 'Pixberry') ?>"></label><label>Username<input name="username" value="<?= $h($_POST['username'] ?? '') ?>" required autocomplete="username"></label>
<label>Password (10+ letters)<input type="password" name="password" required autocomplete="new-password"></label><button>Set up the portal</button></form><?php endif; ?>
</div></body></html>
