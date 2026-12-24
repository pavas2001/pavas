<?php
require __DIR__ . '/lib.php';
header('Cache-Control: no-store'); header('X-Robots-Tag: noindex, nofollow');
if (!pp_installed()) fail('The partner portal is not set up yet. Open install.php.', 503);
$a = (string)($_GET['a'] ?? '');
$method = $_SERVER['REQUEST_METHOD'];
$b = json_decode(file_get_contents('php://input') ?: '[]', true); if (!is_array($b)) $b = [];

// ---------- calls from outside the portal: PIXBN cafés checking in, and the License Manager on Pixberry's computer ----------
if ($a === 'ping' || $a === 'sync') {
    header('Access-Control-Allow-Origin: *'); header('Access-Control-Allow-Headers: Content-Type, Authorization'); header('Access-Control-Allow-Methods: POST, OPTIONS');
    if ($method === 'OPTIONS') exit;
    if ($method !== 'POST') fail('POST only', 405);
}
if ($a === 'ping') {   // a PIXBN café, once a day: website, version and licence status (never sales or customer data)
    throttle('ping', 20, 3600);
    $dom = clean_domain((string)($b['domain'] ?? ''));
    if (!preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $dom) && $dom !== 'localhost') fail('domain');
    $ver = mb_substr(preg_replace('/[^0-9A-Za-z.\-]/', '', (string)($b['version'] ?? '')), 0, 20);
    $status = in_array($b['status'] ?? '', ['trial', 'active', 'expiring', 'grace', 'expired', 'ended'], true) ? $b['status'] : '';
    $id = null;
    if (!empty($b['key'])) { [$d] = key_decode((string)$b['key']); if ($d && clean_domain((string)$d['domain']) === $dom) $id = store_key((string)$b['key'], $d); }
    if (!$id) {   // trial (or a key we can't check yet): track by website, unverified
        $row = q('SELECT id FROM pp_cafes WHERE domain = ? ORDER BY lid IS NULL LIMIT 1', [$dom])->fetch();
        if ($row) $id = (int)$row['id'];
        else { q('INSERT INTO pp_cafes (cafe, domain, created_at) VALUES (?, ?, ?)', [mb_substr(trim((string)($b['cafe'] ?? '')), 0, 120), $dom, time()]); $id = (int)db()->lastInsertId(); }
        if (trim((string)($b['cafe'] ?? '')) !== '') q("UPDATE pp_cafes SET cafe = ? WHERE id = ? AND (cafe = '' OR lid IS NULL)", [mb_substr(trim((string)$b['cafe']), 0, 120), $id]);
    }
    q('UPDATE pp_cafes SET last_seen = ?, version = ?, status = ?, trial_left = ? WHERE id = ?', [time(), $ver, $status, $status === 'trial' ? (int)($b['days_left'] ?? 0) : null, $id]);
    out(['ok' => true]);
}
if ($a === 'sync') {   // the License Manager: send its customer list, collect waiting requests, hand back the keys it made
    $tok = setting('sync_token'); $got = preg_replace('/^Bearer\s+/i', '', (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
    if ($tok === '' || !hash_equals($tok, $got)) { throttle('syncbad', 10, 600); fail('The portal sync code is wrong. Copy it again from the portal: Settings.', 401); }
    $n = 0; $bad = 0;
    foreach (array_slice(is_array($b['licences'] ?? null) ? $b['licences'] : [], 0, 2000) as $l) {
        [$d] = key_decode((string)($l['key'] ?? '')); if (!$d) { $bad++; continue; }
        store_key((string)$l['key'], $d, ['phone' => mb_substr(preg_replace('/[^0-9+ ]/', '', (string)($l['phone'] ?? '')), 0, 20)]); $n++;
    }
    $done = 0;
    foreach (array_slice(is_array($b['done'] ?? null) ? $b['done'] : [], 0, 200) as $x) {
        $r = q("SELECT * FROM pp_requests WHERE id = ? AND status = 'pending'", [(int)($x['id'] ?? 0)])->fetch(); if (!$r) continue;
        [$d] = key_decode((string)($x['key'] ?? '')); if (!$d) continue;
        $cid = store_key((string)$x['key'], $d, ['phone' => $r['phone'], 'city' => $r['city'], 'reseller_id' => $r['reseller_id']]);
        q("UPDATE pp_requests SET status = 'done', lkey = ?, exp = ?, cafe_id = ?, done_at = ? WHERE id = ?", [preg_replace('/\s+/', '', (string)$x['key']), $d['exp'], $cid, time(), $r['id']]); $done++;
    }
    $pend = q("SELECT r.*, c.lid FROM pp_requests r LEFT JOIN pp_cafes c ON c.id = r.cafe_id WHERE r.status = 'pending' ORDER BY r.id")->fetchAll();
    out(['saved' => $n, 'bad' => $bad, 'done' => $done, 'requests' => array_map(fn($r) => ['id' => (int)$r['id'], 'kind' => $r['kind'], 'lid' => $r['lid'], 'cafe' => $r['cafe'], 'domain' => $r['domain'],
        'phone' => $r['phone'], 'plan' => $r['plan'], 'months' => (int)$r['months'], 'amount' => (float)$r['amount'], 'pay_ref' => $r['pay_ref'], 'note' => $r['note']], $pend)]);
}

// ---------- the portal itself ----------
start_session();
if ($method === 'POST' && $a !== 'login' && !hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_SERVER['HTTP_X_CSRF'] ?? ''))) fail('Reload the page and try again.', 419);
$today = date('Y-m-d');
$days = fn($exp) => $exp ? (int)round((strtotime($exp) - strtotime($today)) / 86400) : null;
$cafeOut = fn($c) => ['id' => (int)$c['id'], 'lid' => $c['lid'], 'cafe' => $c['cafe'], 'domain' => $c['domain'], 'phone' => $c['phone'], 'city' => $c['city'],
    'reseller_id' => $c['reseller_id'] !== null ? (int)$c['reseller_id'] : null, 'reseller' => $c['rname'] ?? null, 'plan' => $c['plan'], 'start' => $c['start'], 'exp' => $c['exp'], 'days_left' => $days($c['exp']),
    'key' => $c['lkey'], 'notes' => $c['notes'], 'status' => $c['status'], 'version' => $c['version'], 'trial_left' => $c['trial_left'] !== null ? (int)$c['trial_left'] : null,
    'seen_ago' => $c['last_seen'] ? time() - (int)$c['last_seen'] : null];

switch ($a) {
case 'login':
    if ($method !== 'POST') fail('POST only', 405);
    throttle('login', 8, 300);
    $u = q('SELECT * FROM pp_users WHERE username = ?', [strtolower(trim((string)($b['username'] ?? '')))])->fetch();
    if (!$u || !$u['active'] || !password_verify((string)($b['password'] ?? ''), $u['pass'])) fail('Wrong username or password.', 401);
    session_regenerate_id(true); $_SESSION['uid'] = (int)$u['id']; $_SESSION['csrf'] = bin2hex(random_bytes(16));
    q('UPDATE pp_users SET last_login = ? WHERE id = ?', [time(), $u['id']]);
    out(['ok' => true]);
case 'logout':
    $_SESSION = []; session_destroy(); out(['ok' => true]);
case 'me':
    $u = need(); if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
    out(['user' => $u, 'csrf' => $_SESSION['csrf'], 'has_pubkey' => pubkey() !== '', 'version' => PP_VERSION,
         'resellers' => $u['role'] === 'owner' ? q("SELECT id, name, area FROM pp_users WHERE role = 'reseller' ORDER BY name")->fetchAll() : []]);

case 'cafes':
    $u = need();
    $own = $u['role'] === 'owner';
    $rows = q('SELECT c.*, u.name rname FROM pp_cafes c LEFT JOIN pp_users u ON u.id = c.reseller_id' . ($own ? '' : ' WHERE c.reseller_id = ?') . ' ORDER BY c.exp IS NULL, c.exp, c.cafe', $own ? [] : [$u['id']])->fetchAll();
    $cs = array_map($cafeOut, $rows);
    $year = date('Y');
    $rq = q("SELECT r.*, u.name rname, u.commission FROM pp_requests r LEFT JOIN pp_users u ON u.id = r.reseller_id WHERE r.status = 'done' AND r.done_at >= ?" . ($own ? '' : ' AND r.reseller_id = ?'), $own ? [strtotime("$year-01-01")] : [strtotime("$year-01-01"), $u['id']])->fetchAll();
    $by = [];
    foreach ($rq as $r) { $k = $r['rname'] ?? 'Pixberry (direct)'; $by[$k] ??= ['name' => $k, 'sales' => 0, 'amount' => 0, 'commission' => 0]; $by[$k]['sales']++; $by[$k]['amount'] += (float)$r['amount']; $by[$k]['commission'] += (float)$r['amount'] * (float)($r['commission'] ?? 0) / 100; }
    $lic = array_filter($cs, fn($c) => $c['lid']);
    out(['cafes' => $cs, 'kpi' => ['cafes' => count($lic), 'active' => count(array_filter($lic, fn($c) => $c['days_left'] >= 0)), 'due' => count(array_filter($lic, fn($c) => $c['days_left'] >= 0 && $c['days_left'] <= 30)),
        'ended' => count(array_filter($lic, fn($c) => $c['days_left'] < 0)), 'trials' => count(array_filter($cs, fn($c) => !$c['lid'])),
        'pending' => (int)q("SELECT COUNT(*) FROM pp_requests WHERE status = 'pending'" . ($own ? '' : ' AND reseller_id = ?'), $own ? [] : [$u['id']])->fetchColumn(),
        'year' => (int)$year, 'received' => array_sum(array_column($by, 'amount')), 'commission' => array_sum(array_column($by, 'commission'))], 'by_reseller' => array_values($by)]);

case 'cafe_save':
    $u = need(); if ($method !== 'POST') fail('POST only', 405);
    $c = q('SELECT * FROM pp_cafes WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch(); if (!$c) fail('Café not found', 404);
    if ($u['role'] !== 'owner' && (int)$c['reseller_id'] !== (int)$u['id']) fail('This café is not yours.', 403);
    $f = ['phone' => mb_substr(preg_replace('/[^0-9+ ]/', '', (string)($b['phone'] ?? $c['phone'])), 0, 20), 'city' => mb_substr(trim((string)($b['city'] ?? $c['city'])), 0, 60), 'notes' => mb_substr(trim((string)($b['notes'] ?? $c['notes'])), 0, 300)];
    if ($u['role'] === 'owner' && array_key_exists('reseller_id', $b)) $f['reseller_id'] = $b['reseller_id'] ? (int)$b['reseller_id'] : null;
    if ($u['role'] === 'owner' && !$c['lid'] && trim((string)($b['cafe'] ?? '')) !== '') $f['cafe'] = mb_substr(trim((string)$b['cafe']), 0, 120);
    q('UPDATE pp_cafes SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $c['id']]);
    out(['ok' => true]);
case 'cafe_delete':
    need(true); if ($method !== 'POST') fail('POST only', 405);
    q('DELETE FROM pp_cafes WHERE id = ?', [(int)($b['id'] ?? 0)]); out(['ok' => true]);

case 'requests':
    $u = need(); $own = $u['role'] === 'owner';
    $rows = q('SELECT r.*, u.name rname FROM pp_requests r LEFT JOIN pp_users u ON u.id = r.reseller_id' . ($own ? '' : ' WHERE r.reseller_id = ?') . " ORDER BY r.status = 'pending' DESC, r.id DESC LIMIT 300", $own ? [] : [$u['id']])->fetchAll();
    out(array_map(fn($r) => ['id' => (int)$r['id'], 'kind' => $r['kind'], 'cafe_id' => $r['cafe_id'] ? (int)$r['cafe_id'] : null, 'cafe' => $r['cafe'], 'domain' => $r['domain'], 'phone' => $r['phone'], 'city' => $r['city'],
        'plan' => $r['plan'], 'months' => (int)$r['months'], 'amount' => (float)$r['amount'], 'pay_ref' => $r['pay_ref'], 'note' => $r['note'], 'status' => $r['status'], 'key' => $r['lkey'], 'exp' => $r['exp'],
        'reseller' => $r['rname'], 'created_at' => date('Y-m-d H:i', (int)$r['created_at']), 'done_at' => $r['done_at'] ? date('Y-m-d', (int)$r['done_at']) : null], $rows));
case 'request_new':   // a reseller (or Pixberry) sold a new café or collected a renewal
    $u = need(); if ($method !== 'POST') fail('POST only', 405);
    $kind = ($b['kind'] ?? '') === 'renew' ? 'renew' : 'new';
    $c = null;
    if ($kind === 'renew') { $c = q('SELECT * FROM pp_cafes WHERE id = ?', [(int)($b['cafe_id'] ?? 0)])->fetch(); if (!$c) fail('Choose the café to renew.');
        if ($u['role'] !== 'owner' && (int)$c['reseller_id'] !== (int)$u['id']) fail('This café is not yours.', 403); }
    $dom = clean_domain((string)($c['domain'] ?? $b['domain'] ?? ''));
    if (!$c && !preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $dom)) fail("Enter the café's PIXBN website, like cafename.pixberry.in.");
    $cafe = mb_substr(trim((string)($c['cafe'] ?? '') ?: (string)($b['cafe'] ?? '')), 0, 120); if ($cafe === '') fail('Enter the café name.');
    if ($kind === 'new' && q('SELECT 1 FROM pp_cafes WHERE domain = ? AND lid IS NOT NULL', [$dom])->fetchColumn()) fail('This website already has a licence. Use Renew on that café.');
    if (q("SELECT 1 FROM pp_requests WHERE domain = ? AND status = 'pending'", [$dom])->fetchColumn()) fail('There is already a waiting request for this website.');
    $months = in_array((int)($b['months'] ?? 12), [1, 3, 6, 12, 24], true) ? (int)$b['months'] : 12;
    q('INSERT INTO pp_requests (kind, cafe_id, reseller_id, cafe, domain, phone, city, plan, months, amount, pay_ref, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [
        $kind, $c['id'] ?? null, $u['role'] === 'owner' ? (($b['reseller_id'] ?? null) ? (int)$b['reseller_id'] : ($c['reseller_id'] ?? null)) : (int)$u['id'], $cafe, $dom,
        mb_substr(preg_replace('/[^0-9+ ]/', '', (string)($b['phone'] ?? $c['phone'] ?? '')), 0, 20), mb_substr(trim((string)($b['city'] ?? $c['city'] ?? '')), 0, 60),
        mb_substr(trim((string)($b['plan'] ?? 'Yearly')), 0, 40) ?: 'Yearly', $months, max(0, round((float)($b['amount'] ?? 0), 2)), mb_substr(trim((string)($b['pay_ref'] ?? '')), 0, 60), mb_substr(trim((string)($b['note'] ?? '')), 0, 300), time()]);
    out(['id' => (int)db()->lastInsertId()], 201);
case 'request_done':   // Pixberry pastes the key the License Manager made
    need(true); if ($method !== 'POST') fail('POST only', 405);
    $r = q("SELECT * FROM pp_requests WHERE id = ? AND status = 'pending'", [(int)($b['id'] ?? 0)])->fetch(); if (!$r) fail('This request is already finished.');
    [$d, $err] = key_decode((string)($b['key'] ?? '')); if (!$d) fail($err);
    if (clean_domain((string)$d['domain']) !== $r['domain']) fail("This key is for {$d['domain']}, but the request is for {$r['domain']}.");
    $cid = store_key((string)$b['key'], $d, ['phone' => $r['phone'], 'city' => $r['city'], 'reseller_id' => $r['reseller_id']]);
    q("UPDATE pp_requests SET status = 'done', lkey = ?, exp = ?, cafe_id = ?, done_at = ? WHERE id = ?", [preg_replace('/\s+/', '', (string)$b['key']), $d['exp'], $cid, time(), $r['id']]);
    out(['ok' => true, 'exp' => $d['exp']]);
case 'request_cancel':
    $u = need(); if ($method !== 'POST') fail('POST only', 405);
    $r = q("SELECT * FROM pp_requests WHERE id = ? AND status = 'pending'", [(int)($b['id'] ?? 0)])->fetch(); if (!$r) fail('This request is already finished.');
    if ($u['role'] !== 'owner' && (int)$r['reseller_id'] !== (int)$u['id']) fail('This request is not yours.', 403);
    q("UPDATE pp_requests SET status = 'cancelled', done_at = ? WHERE id = ?", [time(), $r['id']]); out(['ok' => true]);

case 'keys_add':   // Pixberry: paste licence keys (one per line) to add cafés to the portal
    need(true); if ($method !== 'POST') fail('POST only', 405);
    $ok = 0; $errs = [];
    foreach (array_slice(preg_split('/[\s,]+/', (string)($b['keys'] ?? ''), -1, PREG_SPLIT_NO_EMPTY), 0, 500) as $k) {
        [$d, $err] = key_decode($k); if (!$d) { $errs[] = $err; continue; }
        store_key($k, $d, ['reseller_id' => ($b['reseller_id'] ?? null) ? (int)$b['reseller_id'] : null]); $ok++;
    }
    out(['added' => $ok, 'errors' => array_values(array_unique($errs))]);

case 'users':
    need(true);
    out(q('SELECT id, username, name, phone, area, role, commission, active, last_login FROM pp_users ORDER BY role, name')->fetchAll());
case 'user_save':
    $me = need(true); if ($method !== 'POST') fail('POST only', 405);
    $id = (int)($b['id'] ?? 0);
    $name = mb_substr(trim((string)($b['name'] ?? '')), 0, 80); if ($name === '') fail('Enter the reseller\'s name.');
    $f = ['name' => $name, 'phone' => mb_substr(preg_replace('/[^0-9+ ]/', '', (string)($b['phone'] ?? '')), 0, 20), 'area' => mb_substr(trim((string)($b['area'] ?? '')), 0, 80),
          'commission' => max(0, min(90, round((float)($b['commission'] ?? 0), 2))), 'active' => !empty($b['active']) || !$id ? 1 : 0];
    $pass = (string)($b['password'] ?? '');
    if ($pass !== '' && strlen($pass) < 8) fail('The password needs at least 8 letters.');
    if ($pass !== '') $f['pass'] = password_hash($pass, PASSWORD_DEFAULT);
    if ($id) {
        if ($id === (int)$me['id']) { unset($f['active'], $f['commission']); }
        q('UPDATE pp_users SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
    } else {
        $un = strtolower(trim((string)($b['username'] ?? ''))); if (!preg_match('/^[a-z0-9._-]{3,40}$/', $un)) fail('Username: 3–40 letters or numbers.');
        if ($pass === '') fail('Set a password for the reseller.');
        if (q('SELECT 1 FROM pp_users WHERE username = ?', [$un])->fetchColumn()) fail('That username is taken.');
        q('INSERT INTO pp_users (username, pass, name, phone, area, role, commission, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [$un, $f['pass'], $f['name'], $f['phone'], $f['area'], 'reseller', $f['commission'], 1, time()]);
    }
    out(['ok' => true]);

case 'settings':
    need(true);
    if ($method === 'POST') {
        if (isset($b['pubkey'])) { $p = (string)$b['pubkey']; if (!preg_match('/-----BEGIN PUBLIC KEY-----.+-----END PUBLIC KEY-----/s', $p, $m) || !@openssl_pkey_get_public($m[0])) fail('Paste the whole license_key.php file, or the part from -----BEGIN PUBLIC KEY----- to -----END PUBLIC KEY-----.'); set_setting('pubkey', $m[0]); }
        if (!empty($b['new_sync'])) set_setting('sync_token', bin2hex(random_bytes(20)));
    }
    out(['pubkey_set' => pubkey() !== '', 'sync_token' => setting('sync_token'), 'portal_url' => (!empty($_SERVER['HTTPS']) ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? '') . rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/api.php']);

default:
    fail('Unknown action', 404);
}
