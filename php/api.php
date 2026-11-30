<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';

set_exception_handler(function (Throwable $e) {
    error_log('[pixberry] ' . $e->getMessage());
    fail('Something went wrong. Please try again.', 500);
});

$a = $_GET['a'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$b = body();
if (is_file(__DIR__ . '/config.php')) migrate();

// Subscription gate: once a licence (or the trial) has run out past the grace days, only sign-in and activation work.
$lic = license_state();
if ($lic['locked'] && !in_array($a, ['login', 'logout', 'me', 'license', 'license_activate'], true)) {
    $guest = in_array($a, ['menu', 'locate', 'order', 'status', 'request', 'hub_sync'], true);
    fail($guest ? 'Online ordering for this café is paused right now. Please order with the staff.' : 'Your Pixberry subscription has ended. Ask the owner to renew it.', 402, $guest ? [] : ['license' => $lic]);
}

function table_by_token(): array {
    $t = q('SELECT * FROM pb_tables WHERE token = ? AND active = 1', [(string)($_GET['t'] ?? '')])->fetch();
    if (!$t) fail('This QR code is not valid any more. Please ask the staff.', 404);
    return $t;
}
function throttle(string $key, int $max, int $window): void {
    start_session();
    $now = time(); $hits = array_filter($_SESSION['rl'][$key] ?? [], fn($t) => $now - $t < $window);
    if (count($hits) >= $max) fail('Too many requests — please wait a moment.', 429);
    $hits[] = $now; $_SESSION['rl'][$key] = array_values($hits);
}
function item_row(array $r): array {
    return ['id' => (int)$r['id'], 'name' => $r['name'], 'desc' => $r['descr'], 'price' => (float)$r['price'], 'cat' => $r['cat'], 'diet' => $r['diet'],
            'sold_out' => (bool)$r['sold_out'], 'photo' => $r['photo'] ? 'uploads/' . $r['photo'] : '',
            'stock' => $r['stock'] === null ? null : (int)$r['stock'], 'low_stock' => (int)$r['low_stock']];
}
function save_image(array $file, int $max = 900): string {
    if (($file['error'] ?? 1) !== UPLOAD_ERR_OK) fail('Upload failed. Try a smaller image (under 5 MB).');
    if ($file['size'] > 5 * 1024 * 1024) fail('Image must be under 5 MB.');
    $info = @getimagesize($file['tmp_name']);
    if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) fail('Upload a JPG, PNG or WebP image.');
    if (!is_dir(__DIR__ . '/uploads')) @mkdir(__DIR__ . '/uploads', 0755);
    $name = bin2hex(random_bytes(10));
    if (function_exists('imagecreatefromstring')) { // re-encode: resizes and strips anything that isn't pixels
        $src = @imagecreatefromstring(file_get_contents($file['tmp_name']));
        if (!$src) fail('That image could not be read.');
        [$w, $hgt] = [imagesx($src), imagesy($src)]; $k = min(1, $max / max($w, $hgt));
        $dst = imagecreatetruecolor((int)round($w * $k), (int)round($hgt * $k));
        imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));
        imagecopyresampled($dst, $src, 0, 0, 0, 0, imagesx($dst), imagesy($dst), $w, $hgt);
        $ok = @imagejpeg($dst, __DIR__ . "/uploads/$name.jpg", 84);
        if (!$ok || !is_file(__DIR__ . "/uploads/$name.jpg") || filesize(__DIR__ . "/uploads/$name.jpg") === 0)
            fail("The photo couldn't be saved on the server. In File Manager, check that htdocs has an 'uploads' folder.");
        return "$name.jpg";
    }
    $ext = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'][$info[2]];
    if (!@move_uploaded_file($file['tmp_name'], __DIR__ . "/uploads/$name.$ext"))
        fail("The photo couldn't be saved on the server. In File Manager, check that htdocs has an 'uploads' folder.");
    return "$name.$ext";
}
function remove_upload(string $f): void { if (preg_match('/^[a-f0-9]{20}\.(jpg|png|webp)$/', $f)) @unlink(__DIR__ . "/uploads/$f"); }
function order_or_404(int $id): array { $o = q('SELECT * FROM pb_orders WHERE id = ?', [$id])->fetch(); if (!$o) fail('Order not found', 404); return $o; }
function open_order_for(string $label): ?array {
    $o = q("SELECT * FROM pb_orders WHERE table_label = ? AND kind = 'dine_in' AND paid = 0 AND status != 'cancelled' ORDER BY id DESC LIMIT 1", [$label])->fetch();
    return $o ?: null;
}
function next_number(): array {
    $day = date('Y-m-d');
    return [$day, (int)q('SELECT COALESCE(MAX(number), 0) + 1 FROM pb_orders WHERE day = ? FOR UPDATE', [$day])->fetchColumn()];
}
/** Append priced lines to an open order as a new kitchen ticket (KOT). */
function append_lines(array $o, array $in): array {
    $kot = (int)$o['kot'] + 1;
    [$lines] = price_lines($in, $kot);
    $all = array_merge(json_decode($o['items'], true), $lines);
    $sub = array_sum(array_map(fn($l) => $l['price'] * $l['qty'], $all));
    [$sub, $tax, $total, $disc] = bill($sub, (float)$o['discount']);
    deduct_stock($lines);
    // new items go back to the kitchen
    q("UPDATE pb_orders SET items = ?, sub = ?, tax = ?, total = ?, discount = ?, kot = ?, status = 'new', updated_at = ? WHERE id = ?",
      [json_encode($all, JSON_UNESCAPED_UNICODE), $sub, $tax, $total, $disc, $kot, now(), $o['id']]);
    return order_or_404((int)$o['id']);
}
function range_days(): array {
    $re = '/^\d{4}-\d{2}-\d{2}$/';
    $to = preg_match($re, (string)($_GET['to'] ?? '')) ? $_GET['to'] : date('Y-m-d');
    $from = preg_match($re, (string)($_GET['from'] ?? '')) ? $_GET['from'] : $to;
    if ($from > $to) [$from, $to] = [$to, $from];
    if ((strtotime($to) - strtotime($from)) / 86400 > 366) fail('Choose a range of one year or less.');
    return [$from, $to];
}
function payments_of(array $o): array {
    $p = $o['payments'] ? json_decode($o['payments'], true) : [];
    return $p ?: ($o['method'] ? [['method' => $o['method'], 'amount' => (float)$o['total']]] : []);
}

switch ($a) {
// ================= Guest (QR) =================
case 'menu':
    $t = table_by_token(); $s = settings();
    $items = array_map('item_row', q('SELECT * FROM pb_items ORDER BY cat, sort, name')->fetchAll());
    foreach ($items as &$it) { unset($it['stock'], $it['low_stock']); } unset($it);
    out(['cafe' => ['name' => $s['cafe_name'], 'logo' => $s['logo'] ? 'uploads/' . $s['logo'] : ''],
         'page' => ['title' => $s['title'], 'welcome' => $s['welcome'], 'tagline' => $s['tagline'], 'accent' => $s['accent'], 'instagram' => $s['instagram']],
         'table' => ['label' => $t['label'], 'kind' => $t['kind']], 'currency' => $s['currency'], 'upi' => $s['upi_id'] ? ['id' => $s['upi_id'], 'name' => $s['cafe_name']] : null,
         'gst' => ['rate' => (float)$s['gst'], 'mode' => $s['gst_mode']],
         'geofence' => ['enabled' => (bool)$s['geofence'], 'radius_m' => (int)$s['radius_m'], 'configured' => $s['lat'] !== null],
         'items' => $items]);

case 'locate':
    table_by_token(); throttle('locate', 30, 60);
    out(geofence($b));

case 'order':
    if ($method !== 'POST') fail('POST only', 405);
    $t = table_by_token(); throttle('order', 10, 60);
    $g = geofence($b['location'] ?? null);
    if (!$g['allowed']) fail($g['reason'], 403, ['geofence' => $g]);   // the real enforcement
    $ref = isset($b['client_ref']) ? substr(preg_replace('/[^A-Za-z0-9_-]/', '', (string)$b['client_ref']), 0, 64) : null;
    if ($ref) { $dup = q('SELECT * FROM pb_orders WHERE client_ref = ?', [$ref])->fetch(); if ($dup) out(['order' => public_order($dup), 'duplicate' => true]); }
    $customer = trim(mb_substr((string)($b['customer'] ?? ''), 0, 80));
    $phone = clean_phone((string)($b['phone'] ?? ''));
    if ($t['kind'] === 'counter' && $customer === '') fail('Please enter your name for the takeaway order.');
    start_session();
    if ($ref && !empty($_SESSION['refs'][$ref])) { $dup = q('SELECT * FROM pb_orders WHERE okey = ?', [$_SESSION['refs'][$ref]])->fetch(); if ($dup) out(['order' => public_order($dup), 'duplicate' => true]); }
    $pdo = db(); $pdo->beginTransaction();
    // one running bill per table: a second guest's order is added to it as a new kitchen ticket
    $running = $t['kind'] === 'table' ? open_order_for($t['label']) : null;
    if ($running) {
        $o = append_lines($running, (array)($b['items'] ?? []));
        if ($phone !== '' && $o['phone'] === '') q('UPDATE pb_orders SET phone = ? WHERE id = ?', [$phone, $o['id']]);
        $pdo->commit();
        if ($ref) $_SESSION['refs'][$ref] = $o['okey'];
        out(['order' => public_order(order_or_404((int)$o['id']))], 201);
    }
    [$lines, $subtotal] = price_lines((array)($b['items'] ?? []));
    [$sub, $tax, $total] = bill($subtotal);
    [$day, $num] = next_number();
    $key = token(16);
    q('INSERT INTO pb_orders (day, number, okey, client_ref, table_label, kind, customer, phone, items, note, sub, tax, total, distance_m, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [$day, $num, $key, $ref ?: null, $t['label'], $t['kind'] === 'counter' ? 'takeaway' : 'dine_in', $customer, $phone, json_encode($lines, JSON_UNESCAPED_UNICODE),
       mb_substr(trim((string)($b['note'] ?? '')), 0, 200), $sub, $tax, $total, $g['distance_m'] ?? null, 'qr', now(), now()]);
    deduct_stock($lines);
    $pdo->commit();
    out(['order' => public_order(q('SELECT * FROM pb_orders WHERE okey = ?', [$key])->fetch())], 201);

case 'status':
    $keys = array_slice(array_filter(explode(',', (string)($_GET['keys'] ?? ''))), 0, 20);
    if (!$keys) out([]);
    $rows = q('SELECT * FROM pb_orders WHERE okey IN (' . implode(',', array_fill(0, count($keys), '?')) . ') ORDER BY id DESC', $keys)->fetchAll();
    out(array_map('public_order', $rows));

case 'request':
    if ($method !== 'POST') fail('POST only', 405);
    table_by_token(); throttle('request', 6, 60);
    $g = geofence($b['location'] ?? null);
    if (!$g['allowed']) fail($g['reason'], 403, ['geofence' => $g]);
    $o = q('SELECT * FROM pb_orders WHERE okey = ? AND paid = 0 AND status != \'cancelled\'', [(string)($b['key'] ?? '')])->fetch();
    if (!$o) fail('No open order found for you.');
    q('UPDATE pb_orders SET ' . (($b['type'] ?? '') === 'bill' ? 'bill_requested' : 'waiter_called') . ' = 1, updated_at = ? WHERE id = ?', [now(), $o['id']]);
    out(['ok' => true]);

// ================= Table cubes via the café hub (ESP32) =================
// Cubes have no internet: they talk by ESP-NOW radio to one hub, and only the hub calls this website.
// The hub proves itself with the café's secret hub key (?k=); one request carries every cube's news.
case 'hub_sync':
    if ($method !== 'POST') fail('POST only', 405);
    $k = (string)($_GET['k'] ?? '');
    if (!preg_match('/^[A-Za-z0-9_-]{16,40}$/', $k)) fail('Missing hub key', 401);
    if (attempts('hub', 60) >= 30) fail('Too many wrong hub keys. Wait a minute.', 429);
    $s = settings();
    if ($s['hub_key'] === '' || !hash_equals($s['hub_key'], $k)) { record_attempt('hub'); fail('Wrong hub key. Copy it again from QR codes → Table cubes.', 401); }
    $now = time();
    save_settings(['hub_seen' => $now]);
    $mac = fn($m) => preg_match('/^[0-9A-F]{12}$/', $m = strtoupper((string)$m)) ? $m : null;
    foreach (array_slice((array)($b['cubes'] ?? []), 0, 150) as $c) {
        if (!is_array($c) || !($m = $mac($c['m'] ?? ''))) continue;
        $seen = $now - max(0, min(600, (int)($c['s'] ?? 0)));
        $batt = isset($c['b']) ? max(0, min(9999, (int)$c['b'])) : null;
        q('INSERT INTO pb_cubes (mac, seen, batt, created_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE seen = GREATEST(seen, VALUES(seen)), batt = COALESCE(VALUES(batt), batt)', [$m, $seen, $batt, $now]);
    }
    foreach (array_slice((array)($b['press'] ?? []), 0, 50) as $p) {
        if (!is_array($p) || !($m = $mac($p['m'] ?? ''))) continue;
        $bill = ($p['t'] ?? '') === 'bill';
        q('INSERT INTO pb_cubes (mac, seen, pressed_at, created_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE pressed_at = VALUES(pressed_at), seen = VALUES(seen)', [$m, $now, $now, $now]);
        $t = q('SELECT t.* FROM pb_cubes c JOIN pb_tables t ON t.id = c.table_id AND t.active = 1 WHERE c.mac = ?', [$m])->fetch();
        if (!$t) continue;   // not given a table yet: the press only highlights it on the Table cubes screen
        q('UPDATE pb_tables SET ' . ($bill ? 'bill_at' : 'call_at') . ' = ?, ack_at = NULL WHERE id = ?', [$now, $t['id']]);
        if ($o = open_order_for($t['label'])) q('UPDATE pb_orders SET ' . ($bill ? 'bill_requested' : 'waiter_called') . ' = 1, updated_at = ? WHERE id = ?', [now(), $o['id']]);
    }
    // the light each cube should show
    $open = []; foreach (q("SELECT * FROM pb_orders WHERE paid = 0 AND status != 'cancelled' AND kind = 'dine_in'")->fetchAll() as $o) $open[$o['table_label']] = $o;
    $out = [];
    foreach (q('SELECT c.mac, c.ping_at AS cping, t.* FROM pb_cubes c LEFT JOIN pb_tables t ON t.id = c.table_id AND t.active = 1 WHERE c.seen > ?', [$now - 600])->fetchAll() as $r) {
        if ($r['cping'] && $now - (int)$r['cping'] < 10) { $out[$r['mac']] = 'test'; continue; }
        if (!$r['id']) { $out[$r['mac']] = 'unpaired'; continue; }
        $o = $open[$r['label']] ?? null;
        $out[$r['mac']] = $r['bill_at'] || ($o && $o['bill_requested']) ? 'bill'
            : ($r['call_at'] || ($o && $o['waiter_called']) ? 'requested'
            : ($r['ack_at'] && $now - (int)$r['ack_at'] < 8 ? 'seen'
            : ($o ? ($o['status'] === 'ready' ? 'ready' : 'active') : 'free')));
    }
    out(['cubes' => $out, 'poll' => 3]);

// ================= Staff: session =================
case 'login':
    if ($method !== 'POST') fail('POST only', 405);
    start_session();
    $uname = mb_strtolower(trim((string)($b['username'] ?? '')));
    $kU = 'login:u:' . $uname; $kIp = 'login:ip:' . ($_SERVER['REMOTE_ADDR'] ?? '');
    if (attempts($kU, 900) >= 10 || attempts($kIp, 900) >= 40) fail('Too many failed sign-ins. Wait 15 minutes and try again.', 429);
    $u = q('SELECT * FROM pb_staff WHERE username = ? AND active = 1', [$uname])->fetch();
    if (!$u || !password_verify((string)($b['password'] ?? ''), $u['pass_hash'])) { record_attempt($kU); record_attempt($kIp); fail('Incorrect username or password', 401); }
    clear_attempts($kU);
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$u['id']; $_SESSION['csrf'] = token(24);
    out(['ok' => true]);

case 'logout':
    start_session(); $_SESSION = []; session_destroy(); out(['ok' => true]);

case 'me':
    $u = staff(); if (!$u) fail('Please sign in.', 401);
    $s = settings();
    out(['user' => $u, 'areas' => PB_ROLES[$u['role']], 'csrf' => $_SESSION['csrf'], 'cafe' => $s['cafe_name'], 'currency' => $s['currency'], 'late_min' => (int)$s['late_min'],
         'gst' => ['rate' => (float)$s['gst'], 'mode' => $s['gst_mode']], 'upi_id' => $s['upi_id'], 'today' => date('Y-m-d'),
         'license' => license_state(),
         'bill' => ['address' => $s['address'], 'phone' => $s['phone'], 'gstin' => $s['gstin'], 'footer' => $s['bill_footer'], 'logo' => $s['logo'] ? 'uploads/' . $s['logo'] : '']]);

// ================= Subscription =================
case 'license':
    if (!staff()) fail('Please sign in.', 401);
    out(license_state());

case 'license_activate':
    require_staff('setup');
    [$d, $err] = license_decode((string)($b['key'] ?? ''));
    if (!$d) fail($err);
    if ((int)round((strtotime($d['exp']) - strtotime(date('Y-m-d'))) / 86400) < -PB_GRACE_DAYS) fail("This licence expired on {$d['exp']}. Ask your provider for a renewal key.");
    save_settings(['license_key' => preg_replace('/\s+/', '', (string)$b['key']), 'license_ended' => false]);
    out(['ok' => true]);

case 'license_end':   // the owner stops the subscription on this site (e.g. café closing, moving to another website)
    require_staff('setup');
    if (strtoupper(trim((string)($b['confirm'] ?? ''))) !== 'END') fail('Type END to confirm.');
    save_settings(['license_key' => '', 'license_ended' => true]);
    out(['ok' => true]);

// ================= Orders: kitchen, POS, counter =================
case 'orders':
    require_staff('kitchen');
    $rows = q("SELECT * FROM pb_orders WHERE (paid = 0 AND status != 'cancelled') OR day = ? ORDER BY id DESC LIMIT 300", [date('Y-m-d')])->fetchAll();
    out(array_map('staff_order', $rows));

case 'order_get':
    require_staff('kitchen');
    out(staff_order(order_or_404((int)($_GET['id'] ?? 0))));

case 'order_status':
    require_staff('kitchen');
    $st = (string)($b['status'] ?? '');
    if (!in_array($st, ['new', 'preparing', 'ready', 'served'], true)) fail('Invalid status');
    order_or_404((int)($b['id'] ?? 0));
    q('UPDATE pb_orders SET status = ?, updated_at = ? WHERE id = ? AND status != \'cancelled\'', [$st, now(), (int)$b['id']]);
    out(['ok' => true]);

case 'pos_order':   // staff billing: new order, or add a new KOT to the table's running bill
    $u = require_staff('counter');
    $kind = in_array($b['kind'] ?? '', ['dine_in', 'takeaway', 'delivery'], true) ? $b['kind'] : 'dine_in';
    $label = mb_substr(trim((string)($b['table'] ?? '')), 0, 40);
    if ($kind === 'dine_in' && $label === '') fail('Choose a table.');
    $pdo = db(); $pdo->beginTransaction();
    $existing = !empty($b['order_id']) ? order_or_404((int)$b['order_id']) : ($kind === 'dine_in' ? open_order_for($label) : null);
    if ($existing) {
        if ($existing['paid'] || $existing['status'] === 'cancelled') fail('That bill is already closed.', 409);
        $o = append_lines($existing, (array)($b['items'] ?? []));
    } else {
        [$lines, $subtotal] = price_lines((array)($b['items'] ?? []));
        [$sub, $tax, $total, $disc] = bill($subtotal, (float)($b['discount'] ?? 0));
        [$day, $num] = next_number();
        $key = token(16);
        q('INSERT INTO pb_orders (day, number, okey, table_label, kind, customer, phone, items, note, sub, tax, total, discount, source, staff_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [$day, $num, $key, $kind === 'dine_in' ? $label : ($kind === 'delivery' ? 'Delivery' : 'Takeaway'), $kind, mb_substr(trim((string)($b['customer'] ?? '')), 0, 80),
           clean_phone((string)($b['phone'] ?? '')), json_encode($lines, JSON_UNESCAPED_UNICODE), mb_substr(trim((string)($b['note'] ?? '')), 0, 200), $sub, $tax, $total, $disc, 'pos', $u['id'], now(), now()]);
        deduct_stock($lines);
        $o = q('SELECT * FROM pb_orders WHERE okey = ?', [$key])->fetch();
    }
    $pdo->commit();
    out(staff_order($o), 201);

case 'order_lines':  // change quantities / remove lines on an unpaid bill
    require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This bill is already closed.', 409);
    $lines = json_decode($o['items'], true); $qtys = (array)($b['qtys'] ?? []); $keep = [];
    foreach ($lines as $i => $l) {
        $nq = array_key_exists($i, $qtys) ? max(0, min(50, (int)$qtys[$i])) : $l['qty'];
        if ($nq > $l['qty']) {
            $it = q('SELECT name, stock FROM pb_items WHERE id = ?', [$l['id']])->fetch();
            if ($it && $it['stock'] !== null && (int)$it['stock'] < $nq - $l['qty']) fail("Only {$it['stock']} more × {$it['name']} in stock.", 409);
        }
        if ($nq !== $l['qty']) deduct_stock([['id' => $l['id'], 'qty' => abs($nq - $l['qty'])]], $nq < $l['qty'] ? 1 : -1);
        if ($nq > 0) { $l['qty'] = $nq; $keep[] = $l; }
    }
    if (!$keep) fail('A bill needs at least one item. Cancel the order instead.');
    [$sub, $tax, $total, $disc] = bill(array_sum(array_map(fn($l) => $l['price'] * $l['qty'], $keep)), (float)$o['discount']);
    q('UPDATE pb_orders SET items = ?, sub = ?, tax = ?, total = ?, discount = ?, updated_at = ? WHERE id = ?', [json_encode($keep, JSON_UNESCAPED_UNICODE), $sub, $tax, $total, $disc, now(), $o['id']]);
    out(staff_order(order_or_404((int)$o['id'])));

case 'order_customer':
    require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    q('UPDATE pb_orders SET customer = ?, phone = ?, updated_at = ? WHERE id = ?', [mb_substr(trim((string)($b['customer'] ?? '')), 0, 80), clean_phone((string)($b['phone'] ?? '')), now(), $o['id']]);
    out(staff_order(order_or_404((int)$o['id'])));

case 'pay':  // settle a bill: optional discount, one or more payments (split bill)
    require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This order is already closed.', 409);
    $disc = isset($b['discount']) ? (float)$b['discount'] : (float)$o['discount'];
    [$sub, $tax, $total, $disc] = bill((float)$o['sub'], $disc);
    $pays = [];
    $in = isset($b['payments']) ? (array)$b['payments'] : [['method' => (string)($b['method'] ?? ''), 'amount' => $total]];
    foreach ($in as $p) {
        $m = (string)($p['method'] ?? ''); $amt = round((float)($p['amount'] ?? 0), 2);
        if (!in_array($m, ['Cash', 'UPI', 'Card'], true)) fail('Payment method must be Cash, UPI or Card');
        if ($amt > 0) $pays[] = ['method' => $m, 'amount' => $amt];
    }
    $paid = array_sum(array_column($pays, 'amount'));
    if ($paid + 0.009 < $total) fail('Payments (' . number_format($paid, 2) . ') are less than the bill total (' . number_format($total, 2) . ').');
    // record what the café actually kept: the change handed back comes off cash first, then the last payment
    $change = round($paid - $total, 2);
    if ($change > 0) {
        $order = array_merge(array_keys(array_filter($pays, fn($p) => $p['method'] === 'Cash')), array_reverse(array_keys($pays)));
        foreach (array_unique($order) as $i) { if ($change <= 0) break; $cut = min($change, $pays[$i]['amount']); $pays[$i]['amount'] = round($pays[$i]['amount'] - $cut, 2); $change = round($change - $cut, 2); }
        $pays = array_values(array_filter($pays, fn($p) => $p['amount'] > 0));
    }
    $methodLabel = count(array_unique(array_column($pays, 'method'))) > 1 ? 'Split' : ($pays[0]['method'] ?? '');
    q("UPDATE pb_orders SET paid = 1, method = ?, payments = ?, discount = ?, tax = ?, total = ?, paid_at = ?, status = 'served', bill_requested = 0, waiter_called = 0, updated_at = ? WHERE id = ?",
      [$methodLabel, json_encode($pays), $disc, $tax, $total, now(), now(), $o['id']]);
    credit_customer($o['phone'] ?? '', $o['customer'] ?? '', $total);
    if ($o['kind'] === 'dine_in') q('UPDATE pb_tables SET call_at = NULL, bill_at = NULL, ack_at = NULL WHERE label = ?', [$o['table_label']]);
    out(['ok' => true, 'change' => round(max(0, $paid - $total), 2), 'order' => staff_order(order_or_404((int)$o['id']))]);

case 'cancel':
    require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid']) fail('Paid orders cannot be cancelled here.', 409);
    if ($o['status'] !== 'cancelled') deduct_stock(json_decode($o['items'], true), 1);
    q("UPDATE pb_orders SET status = 'cancelled', updated_at = ? WHERE id = ?", [now(), $o['id']]);
    out(['ok' => true]);

case 'waiter_done':
    require_staff('counter');
    q('UPDATE pb_orders SET waiter_called = 0, updated_at = ? WHERE id = ?', [now(), (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'floor':
    require_staff('counter');
    $tables = q("SELECT t.id, t.label, t.call_at, t.bill_at, MAX(c.seen) AS cube_seen FROM pb_tables t LEFT JOIN pb_cubes c ON c.table_id = t.id
                 WHERE t.active = 1 AND t.kind = 'table' GROUP BY t.id, t.label, t.call_at, t.bill_at, t.sort ORDER BY t.sort, t.id")->fetchAll();
    $open = q("SELECT * FROM pb_orders WHERE paid = 0 AND status != 'cancelled' AND kind = 'dine_in'")->fetchAll();
    $byT = []; foreach ($open as $o) $byT[$o['table_label']] = staff_order($o);
    out(['tables' => array_map(fn($t) => ['label' => $t['label'], 'order' => $byT[$t['label']] ?? null, 'call' => (bool)$t['call_at'], 'bill' => (bool)$t['bill_at'],
            'cube' => $t['cube_seen'] !== null ? (time() - (int)$t['cube_seen'] < 60 ? 'online' : 'offline') : null], $tables),
         'others' => array_map('staff_order', q("SELECT * FROM pb_orders WHERE paid = 0 AND status != 'cancelled' AND kind != 'dine_in' ORDER BY id")->fetchAll())]);

case 'table_ack':   // staff saw a cube / phone request on this table: clear it and blink the cube blue
    require_staff('counter');
    $t = q('SELECT * FROM pb_tables WHERE label = ? AND active = 1', [(string)($b['table'] ?? '')])->fetch();
    if (!$t) fail('Table not found', 404);
    $billToo = !empty($b['bill']);
    q('UPDATE pb_tables SET call_at = NULL' . ($billToo ? ', bill_at = NULL' : '') . ', ack_at = ? WHERE id = ?', [time(), $t['id']]);
    if ($o = open_order_for($t['label'])) q('UPDATE pb_orders SET waiter_called = 0, updated_at = ? WHERE id = ?', [now(), $o['id']]);
    out(['ok' => true]);

case 'calls':   // waiting requests, for the menu badge and chime
    require_staff('kitchen');
    out(['calls' => (int)q("SELECT COUNT(*) FROM pb_tables WHERE active = 1 AND (call_at IS NOT NULL OR bill_at IS NOT NULL)")->fetchColumn()
        + (int)q("SELECT COUNT(*) FROM pb_orders o WHERE paid = 0 AND status != 'cancelled' AND (waiter_called = 1 OR bill_requested = 1)
                  AND NOT EXISTS (SELECT 1 FROM pb_tables t WHERE t.label = o.table_label AND t.active = 1 AND (t.call_at IS NOT NULL OR t.bill_at IS NOT NULL))")->fetchColumn()]);

case 'cubes':   // hub + cube list for QR codes → Table cubes
    require_staff('tables');
    $st = settings(); $now = time();
    out(['hub' => ['key' => $st['hub_key'], 'seen' => $st['hub_seen'] ? $now - (int)$st['hub_seen'] : null],
         'tables' => array_map(fn($t) => ['id' => (int)$t['id'], 'label' => $t['label']], q("SELECT id, label FROM pb_tables WHERE active = 1 AND kind = 'table' ORDER BY sort, id")->fetchAll()),
         'cubes' => array_map(fn($c) => ['mac' => $c['mac'], 'table_id' => $c['table_id'] ? (int)$c['table_id'] : null, 'seen' => $now - (int)$c['seen'],
             'batt' => $c['batt'] !== null ? (int)$c['batt'] : null, 'pressed' => $c['pressed_at'] ? $now - (int)$c['pressed_at'] : null],
             q('SELECT * FROM pb_cubes ORDER BY table_id IS NULL DESC, created_at DESC')->fetchAll())]);

case 'hub_key':   // make (or replace) the hub's secret key
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    save_settings(['hub_key' => token(18), 'hub_seen' => 0]);
    out(['ok' => true]);

case 'cube_set':   // give a cube its table, flash it, or forget it
    require_staff('tables');
    if ($method !== 'POST') fail('POST only', 405);
    $m = strtoupper((string)($b['mac'] ?? ''));
    if (!preg_match('/^[0-9A-F]{12}$/', $m)) fail('Unknown cube');
    if (!empty($b['forget'])) { q('DELETE FROM pb_cubes WHERE mac = ?', [$m]); out(['ok' => true]); }
    if (!empty($b['test'])) { q('UPDATE pb_cubes SET ping_at = ? WHERE mac = ?', [time(), $m]); out(['ok' => true]); }
    $tid = $b['table_id'] ?? null;
    if ($tid !== null && $tid !== '' && !q("SELECT 1 FROM pb_tables WHERE id = ? AND active = 1 AND kind = 'table'", [(int)$tid])->fetchColumn()) fail('Table not found');
    q('UPDATE pb_cubes SET table_id = ? WHERE mac = ?', [$tid === null || $tid === '' ? null : (int)$tid, $m]);
    out(['ok' => true]);

case 'bills':   // bill history / reprint
    require_staff('counter');
    [$from, $to] = range_days();
    $sql = 'SELECT * FROM pb_orders WHERE day BETWEEN ? AND ?'; $p = [$from, $to];
    $qtext = trim((string)($_GET['q'] ?? ''));
    if ($qtext !== '') { $dg = preg_replace('/\D/', '', $qtext); $sql .= ' AND (number = ? OR phone LIKE ? OR customer LIKE ? OR table_label = ?)'; array_push($p, (int)$qtext, strlen($dg) >= 4 ? "%$dg%" : '-', "%$qtext%", $qtext); }
    out(array_map('staff_order', q($sql . ' ORDER BY id DESC LIMIT 500', $p)->fetchAll()));

// ================= Dashboard & reports =================
case 'dashboard':
    require_staff('sales');
    $today = date('Y-m-d'); $yday = date('Y-m-d', strtotime('-1 day'));
    $sum = fn($d) => q('SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM pb_orders WHERE day = ? AND paid = 1', [$d])->fetch();
    $t = $sum($today); $y = $sum($yday);
    $week = q('SELECT day, COALESCE(SUM(total),0) s, COUNT(*) n FROM pb_orders WHERE day >= ? AND paid = 1 GROUP BY day', [date('Y-m-d', strtotime('-6 days'))])->fetchAll();
    $wk = []; for ($i = 6; $i >= 0; $i--) { $d = date('Y-m-d', strtotime("-$i days")); $r = array_values(array_filter($week, fn($x) => $x['day'] === $d))[0] ?? null; $wk[] = ['day' => $d, 'sales' => (float)($r['s'] ?? 0), 'orders' => (int)($r['n'] ?? 0)]; }
    $todayRows = q('SELECT * FROM pb_orders WHERE day = ?', [$today])->fetchAll();
    $hours = array_fill(0, 24, 0); $items = []; $src = ['qr' => 0, 'pos' => 0];
    foreach ($todayRows as $o) {
        if ($o['status'] === 'cancelled') continue;
        $h = (int)date('G', strtotime($o['created_at'] . ' UTC')); $hours[$h]++;
        $src[$o['source']] = ($src[$o['source']] ?? 0) + 1;
        foreach (json_decode($o['items'], true) as $l) $items[$l['name']] = ($items[$l['name']] ?? 0) + $l['qty'];
    }
    arsort($items);
    $open = q("SELECT COUNT(*) n, COALESCE(SUM(total),0) s FROM pb_orders WHERE paid = 0 AND status != 'cancelled'")->fetch();
    out(['today' => ['orders' => (int)$t['n'], 'sales' => (float)$t['s'], 'avg' => $t['n'] ? round($t['s'] / $t['n'], 2) : 0],
         'yesterday' => ['orders' => (int)$y['n'], 'sales' => (float)$y['s']],
         'open' => ['orders' => (int)$open['n'], 'value' => (float)$open['s']], 'week' => $wk, 'hours' => $hours, 'source' => $src,
         'top' => array_slice($items, 0, 6, true),
         'customers' => (int)q('SELECT COUNT(*) FROM pb_customers')->fetchColumn(),
         'low_stock' => array_map('item_row', q('SELECT * FROM pb_items WHERE stock IS NOT NULL AND stock <= low_stock ORDER BY stock LIMIT 8')->fetchAll())]);

case 'report':
    require_staff('sales');
    [$from, $to] = range_days();
    $rows = q('SELECT * FROM pb_orders WHERE day BETWEEN ? AND ? ORDER BY id', [$from, $to])->fetchAll();
    $cats = array_column(q('SELECT id, cat FROM pb_items')->fetchAll(), 'cat', 'id');
    if (!empty($_GET['csv'])) {
        header('Content-Type: text/csv; charset=utf-8');
        header("Content-Disposition: attachment; filename=\"sales-$from-to-$to.csv\"");
        $f = fopen('php://output', 'w');
        fputcsv($f, ['Date', 'Bill no', 'Type', 'Table', 'Customer', 'Phone', 'Items', 'Subtotal', 'Discount', 'GST', 'Total', 'Payment', 'Status', 'Source']);
        $cell = fn($v) => is_string($v) && $v !== '' && strpos("=+-@\t\r", $v[0]) !== false ? "'" . $v : $v;
        foreach ($rows as $o) fputcsv($f, array_map($cell, [$o['day'], $o['number'], $o['kind'], $o['table_label'], $o['customer'], $o['phone'],
            implode('; ', array_map(fn($l) => $l['qty'] . 'x ' . $l['name'], json_decode($o['items'], true))), $o['sub'], $o['discount'], $o['tax'], $o['total'],
            implode(' + ', array_map(fn($p) => $p['method'] . ' ' . $p['amount'], payments_of($o))), $o['paid'] ? 'paid' : $o['status'], $o['source']]));
        exit;
    }
    $paid = array_values(array_filter($rows, fn($o) => $o['paid']));
    $by = ['day' => [], 'item' => [], 'cat' => [], 'method' => [], 'hour' => array_fill(0, 24, 0), 'kind' => [], 'source' => []];
    foreach ($paid as $o) {
        $by['day'][$o['day']] = ($by['day'][$o['day']] ?? 0) + (float)$o['total'];
        $by['kind'][$o['kind']] = ($by['kind'][$o['kind']] ?? 0) + (float)$o['total'];
        $by['source'][$o['source']] = ($by['source'][$o['source']] ?? 0) + (float)$o['total'];
        $by['hour'][(int)date('G', strtotime($o['created_at'] . ' UTC'))] += (float)$o['total'];
        foreach (payments_of($o) as $p) $by['method'][$p['method']] = ($by['method'][$p['method']] ?? 0) + (float)$p['amount'];
        foreach (json_decode($o['items'], true) as $l) {
            $k = $l['name']; $by['item'][$k] = ['qty' => ($by['item'][$k]['qty'] ?? 0) + $l['qty'], 'sales' => ($by['item'][$k]['sales'] ?? 0) + $l['qty'] * $l['price']];
            $c = $cats[$l['id']] ?? 'Other'; $by['cat'][$c] = ($by['cat'][$c] ?? 0) + $l['qty'] * $l['price'];
        }
    }
    uasort($by['item'], fn($x, $y) => $y['sales'] <=> $x['sales']); arsort($by['cat']); arsort($by['method']); ksort($by['day']);
    $sumf = fn($k) => round(array_sum(array_map(fn($o) => (float)$o[$k], $paid)), 2);
    out(['from' => $from, 'to' => $to, 'orders' => count($paid), 'gross' => $sumf('total'), 'sub' => $sumf('sub'), 'discount' => $sumf('discount'), 'tax' => $sumf('tax'),
         'avg' => $paid ? round($sumf('total') / count($paid), 2) : 0, 'cancelled' => count(array_filter($rows, fn($o) => $o['status'] === 'cancelled')),
         'cancelled_value' => round(array_sum(array_map(fn($o) => $o['status'] === 'cancelled' ? (float)$o['total'] : 0, $rows)), 2), 'by' => $by]);

// ================= Menu & stock =================
case 'items':
    require_staff('counter');
    out(array_map('item_row', q('SELECT * FROM pb_items ORDER BY cat, sort, name')->fetchAll()));

case 'item_save':
    require_staff('menu');
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 80)); $price = (float)($b['price'] ?? -1);
    if ($name === '' || $price < 0 || $price > 1000000) fail('Enter a name and a valid price.');
    $diet = in_array($b['diet'] ?? '', ['veg', 'egg', 'nonveg'], true) ? $b['diet'] : 'veg';
    $stock = ($b['stock'] ?? '') === '' || $b['stock'] === null ? null : max(0, (int)$b['stock']);
    $vals = [$name, mb_substr(trim((string)($b['desc'] ?? '')), 0, 200), round($price, 2), mb_substr(trim((string)($b['cat'] ?? '')), 0, 40) ?: 'Menu', $diet,
             $stock === 0 ? 1 : ($stock !== null && $stock > 0 ? 0 : (!empty($b['sold_out']) ? 1 : 0)), $stock, max(0, (int)($b['low_stock'] ?? 5))];
    if (!empty($b['id'])) { q('UPDATE pb_items SET name=?, descr=?, price=?, cat=?, diet=?, sold_out=?, stock=?, low_stock=? WHERE id=?', [...$vals, (int)$b['id']]); $id = (int)$b['id']; }
    else { q('INSERT INTO pb_items (name, descr, price, cat, diet, sold_out, stock, low_stock) VALUES (?,?,?,?,?,?,?,?)', $vals); $id = (int)db()->lastInsertId(); }
    out(item_row(q('SELECT * FROM pb_items WHERE id = ?', [$id])->fetch()));

case 'items_import':  // paste a menu: name, price, category, diet, description — one item per line
    require_staff('menu');
    $n = 0; $u = 0; $errors = [];
    foreach (preg_split('/\r?\n/', (string)($b['csv'] ?? '')) as $i => $line) {
        if (trim($line) === '' || ($i === 0 && preg_match('/^\s*name\s*,/i', $line))) continue;
        $c = str_contains($line, "\t") ? array_map('trim', explode("\t", $line)) : str_getcsv($line);
        // "1,200" written without quotes: price split into "1" and "200"
        if (!str_contains($line, "\t") && preg_match('/^\s*\d{1,3}\s*$/', $c[1] ?? '') && preg_match('/^\d{3}(\.\d+)?$/', trim($c[2] ?? ''))) { $c[1] = trim($c[1]) . trim($c[2]); array_splice($c, 2, 1); }
        $name = trim($c[0] ?? ''); $price = str_replace([',', '₹', 'Rs', ' '], '', (string)($c[1] ?? ''));
        if ($name === '' || !is_numeric($price)) { $errors[] = 'Line ' . ($i + 1) . ': needs a name and a price'; continue; }
        $cat = trim($c[2] ?? '') ?: 'Menu'; $diet = strtolower(trim($c[3] ?? 'veg'));
        $diet = in_array($diet, ['veg', 'egg', 'nonveg'], true) ? $diet : (str_contains($diet, 'non') ? 'nonveg' : 'veg');
        $ex = q('SELECT id FROM pb_items WHERE name = ? AND cat = ?', [$name, $cat])->fetch();
        if ($ex) { q('UPDATE pb_items SET price = ?, diet = ?, descr = IF(? = \'\', descr, ?) WHERE id = ?', [(float)$price, $diet, trim($c[4] ?? ''), trim($c[4] ?? ''), $ex['id']]); $u++; }
        else { q('INSERT INTO pb_items (name, price, cat, diet, descr) VALUES (?,?,?,?,?)', [mb_substr($name, 0, 80), (float)$price, mb_substr($cat, 0, 40), $diet, mb_substr(trim($c[4] ?? ''), 0, 200)]); $n++; }
        if ($n + $u >= 500) break;
    }
    out(['added' => $n, 'updated' => $u, 'errors' => array_slice($errors, 0, 10)]);

case 'item_soldout':
    require_staff('counter');
    q('UPDATE pb_items SET sold_out = ? WHERE id = ?', [!empty($b['sold_out']) ? 1 : 0, (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'stock_set':
    require_staff('menu');
    $st = ($b['stock'] ?? '') === '' || $b['stock'] === null ? null : max(0, (int)$b['stock']);
    q('UPDATE pb_items SET stock = ?, sold_out = IF(? IS NOT NULL AND ? <= 0, 1, IF(? IS NOT NULL, 0, sold_out)) WHERE id = ?', [$st, $st, $st, $st, (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'item_delete':
    require_staff('menu');
    $it = q('SELECT photo FROM pb_items WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch();
    if ($it) { remove_upload($it['photo']); q('DELETE FROM pb_items WHERE id = ?', [(int)$b['id']]); }
    out(['ok' => true]);

case 'item_photo':
    require_staff('menu');
    $id = (int)($_POST['id'] ?? 0);
    $it = q('SELECT photo FROM pb_items WHERE id = ?', [$id])->fetch(); if (!$it) fail('Item not found', 404);
    if (!empty($_POST['remove'])) { remove_upload($it['photo']); q("UPDATE pb_items SET photo = '' WHERE id = ?", [$id]); out(['photo' => '']); }
    $f = save_image($_FILES['photo'] ?? []);
    remove_upload($it['photo']);
    q('UPDATE pb_items SET photo = ? WHERE id = ?', [$f, $id]);
    out(['photo' => "uploads/$f"]);

// ================= Customers =================
case 'customers':
    require_staff('counter');
    $qtext = trim((string)($_GET['q'] ?? ''));
    $rows = $qtext === '' ? q('SELECT * FROM pb_customers ORDER BY last_visit DESC LIMIT 300')->fetchAll()
        : q('SELECT * FROM pb_customers WHERE phone LIKE ? OR name LIKE ? ORDER BY last_visit DESC LIMIT 50', ['%' . preg_replace('/\D/', '', $qtext) . '%', "%$qtext%"])->fetchAll();
    out(array_map(fn($c) => ['phone' => $c['phone'], 'name' => $c['name'], 'visits' => (int)$c['visits'], 'spent' => (float)$c['spent'], 'points' => (int)$c['points'], 'notes' => $c['notes'],
        'last_visit' => $c['last_visit'] ? $c['last_visit'] . 'Z' : null], $rows));

case 'customer_save':
    require_staff('counter');
    $ph = clean_phone((string)($b['phone'] ?? '')); if ($ph === '') fail('Enter a 10-digit phone number.');
    q('INSERT INTO pb_customers (phone, name, notes) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), notes = VALUES(notes)',
      [$ph, mb_substr(trim((string)($b['name'] ?? '')), 0, 80), mb_substr(trim((string)($b['notes'] ?? '')), 0, 200)]);
    if (isset($b['points'])) q('UPDATE pb_customers SET points = ? WHERE phone = ?', [max(0, (int)$b['points']), $ph]);
    out(['ok' => true]);

// ================= Tables =================
case 'tables':
    require_staff('tables');
    out(q('SELECT id, label, token, kind FROM pb_tables WHERE active = 1 ORDER BY sort, id')->fetchAll());

case 'tables_count':
    require_staff('tables');
    $n = max(1, min(60, (int)($b['count'] ?? 0)));
    $cur = q("SELECT id, label FROM pb_tables WHERE kind = 'table' AND active = 1 ORDER BY sort, id")->fetchAll();
    for ($i = count($cur) + 1; $i <= $n; $i++) q('INSERT INTO pb_tables (label, token, sort) VALUES (?, ?, ?)', ["T$i", token(), $i]);
    $busy = array_values(array_filter(array_slice($cur, $n), fn($r) => open_order_for($r['label'])));
    if ($busy) fail('Settle the open bill on ' . implode(', ', array_column($busy, 'label')) . ' before removing it.', 409);
    foreach (array_slice($cur, $n) as $r) q('UPDATE pb_tables SET active = 0, token = ? WHERE id = ?', [token(), $r['id']]);
    out(['ok' => true]);

case 'table_regen':
    require_staff('tables');
    q('UPDATE pb_tables SET token = ? WHERE id = ?', [token(), (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

// ================= Setup =================
case 'settings':
    require_staff('setup');
    $s = settings(); $s['logo_url'] = $s['logo'] ? 'uploads/' . $s['logo'] : '';
    out($s);

case 'settings_save':
    require_staff('setup');
    $p = [];
    foreach (['cafe_name' => 80, 'title' => 40, 'welcome' => 120, 'tagline' => 200, 'instagram' => 60, 'address' => 200, 'phone' => 20, 'gstin' => 20, 'bill_footer' => 120] as $k => $len)
        if (isset($b[$k])) $p[$k] = mb_substr(trim((string)$b[$k]), 0, $len);
    if (isset($b['upi_id'])) { $v = trim((string)$b['upi_id']); if ($v !== '' && !preg_match('/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/', $v)) fail('UPI ID should look like cafename@okaxis'); $p['upi_id'] = $v; }
    if (isset($b['accent'])) { if (!preg_match('/^#[0-9a-fA-F]{6}$/', (string)$b['accent'])) fail('Accent colour must look like #a8d672'); $p['accent'] = $b['accent']; }
    if (array_key_exists('lat', $b) || array_key_exists('lng', $b)) {
        $lat = $b['lat'] ?? null; $lng = $b['lng'] ?? null;
        if ($lat === null || $lat === '' || $lng === null || $lng === '') { $p['lat'] = null; $p['lng'] = null; }
        else { if (!is_numeric($lat) || abs((float)$lat) > 90 || !is_numeric($lng) || abs((float)$lng) > 180) fail('Latitude must be -90…90 and longitude -180…180'); $p['lat'] = (float)$lat; $p['lng'] = (float)$lng; }
    }
    $num = function ($k, $min, $max, $msg) use ($b, &$p) { if (isset($b[$k])) { $v = (float)$b[$k]; if ($v < $min || $v > $max) fail($msg); $p[$k] = $v; } };
    $num('radius_m', 10, 50000, 'Radius must be 10 m to 50 km'); $num('tolerance_m', 0, 500, 'GPS allowance must be 0–500 m');
    $num('max_accuracy_m', 20, 10000, 'Precision must be 20–10000 m'); $num('gst', 0, 28, 'GST must be 0–28%'); $num('late_min', 1, 120, 'Kitchen time must be 1–120 min');
    $num('loyalty_per_100', 0, 100, 'Loyalty points must be 0–100 per ₹100');
    if (isset($b['geofence'])) $p['geofence'] = (bool)$b['geofence'];
    if (isset($b['gst_mode'])) $p['gst_mode'] = $b['gst_mode'] === 'inclusive' ? 'inclusive' : 'exclusive';
    save_settings($p);
    out(['ok' => true]);

case 'geofence_test':
    require_staff('setup');
    out(geofence($b));

case 'logo':
    require_staff('setup');
    $f = save_image($_FILES['logo'] ?? [], 600);
    remove_upload((string)settings()['logo']);
    save_settings(['logo' => $f]);
    out(['logo_url' => "uploads/$f"]);

case 'staff':
    require_staff('setup');
    out(q('SELECT id, username, name, role, active FROM pb_staff ORDER BY active DESC, name')->fetchAll());

case 'staff_save':
    $me = require_staff('setup');
    $role = in_array($b['role'] ?? '', ['admin', 'cashier', 'kitchen'], true) ? $b['role'] : 'cashier';
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 100)); $pw = (string)($b['password'] ?? '');
    if ($name === '') fail('Enter a name');
    if (!empty($b['id'])) {
        $id = (int)$b['id']; $active = !empty($b['active']) ? 1 : 0;
        if ($id === (int)$me['id'] && ($active === 0 || $role !== 'admin')) fail("You can't remove your own admin access.");
        q('UPDATE pb_staff SET name = ?, role = ?, active = ? WHERE id = ?', [$name, $role, $active, $id]);
        if ($pw !== '') { if (strlen($pw) < 8) fail('Password must be at least 8 characters'); q('UPDATE pb_staff SET pass_hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $id]); }
    } else {
        $user = trim((string)($b['username'] ?? ''));
        if (!preg_match('/^[A-Za-z0-9_.-]{3,40}$/', $user)) fail('Username: 3–40 letters, numbers, dots, dashes or underscores');
        if (strlen($pw) < 8) fail('Password must be at least 8 characters');
        if (q('SELECT id FROM pb_staff WHERE username = ?', [$user])->fetch()) fail('That username is taken');
        q('INSERT INTO pb_staff (username, name, pass_hash, role) VALUES (?,?,?,?)', [$user, $name, password_hash($pw, PASSWORD_DEFAULT), $role]);
    }
    out(['ok' => true]);

default:
    fail('Unknown action', 404);
}
