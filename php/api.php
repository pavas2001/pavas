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
if (is_file(__DIR__ . '/config.php')) { migrate(); $GLOBALS['pb_stamp'] = true; }

// Subscription gate: once a licence (or the trial) has run out past the grace days, only sign-in and activation work.
$lic = license_state();
if ($lic['locked'] && !in_array($a, ['login', 'logout', 'me', 'license', 'license_activate'], true)) {
    $guest = in_array($a, ['menu', 'locate', 'order', 'status', 'request', 'hub_sync', 'print_jobs', 'print_done'], true);
    fail($guest ? 'Online ordering for this café is paused right now. Please order with the staff.' : 'Your PIXBN subscription has ended. Ask the owner to renew it.', 402, $guest ? [] : ['license' => $lic]);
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
    $track = (bool)settings()['stock_track'];
    return ['id' => (int)$r['id'], 'name' => $r['name'], 'desc' => $r['descr'], 'price' => (float)$r['price'], 'cat' => $r['cat'], 'diet' => $r['diet'],
            'sold_out' => feature('sold_out') && (bool)$r['sold_out'], 'photo' => $r['photo'] ? 'uploads/' . $r['photo'] : '', 'qr' => $r['qr_state'] ?? 'on',
            'stock' => $r['stock'] === null || !$track ? null : (int)$r['stock'], 'low_stock' => (int)$r['low_stock'], 'gst' => isset($r['gst']) && $r['gst'] !== null ? (float)$r['gst'] : null,
            'barcode' => $r['barcode'] ?? null, 'sold_by' => $r['sold_by'] ?? 'unit'];
}
function save_image(array $file, int $max = 900): string {
    if (($file['error'] ?? 1) !== UPLOAD_ERR_OK) fail('Upload failed. Try a smaller image (under 5 MB).');
    if ($file['size'] > 5 * 1024 * 1024) fail('Image must be under 5 MB.');
    $info = @getimagesize($file['tmp_name']);
    if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)) fail('Upload a JPG, PNG or WebP image.');
    if (!is_dir(__DIR__ . '/uploads')) @mkdir(__DIR__ . '/uploads', 0755);
    if (!is_file(__DIR__ . '/uploads/.htaccess'))   // photos folder never runs scripts
        @file_put_contents(__DIR__ . '/uploads/.htaccess', "<FilesMatch \"\\.(php\\d?|phtml|phar|cgi|pl|py|sh|htaccess)$\">\n  Require all denied\n</FilesMatch>\n");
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
/** Every open bill on a table (a table can seat more than one group, each with its own bill). */
function open_orders_for(string $label): array {
    return q("SELECT * FROM pb_orders WHERE table_label = ? AND kind = 'dine_in' AND paid = 0 AND status != 'cancelled' ORDER BY id", [$label])->fetchAll();
}
function next_party(string $label): int { return 1 + (int)q("SELECT COALESCE(MAX(party), 0) FROM pb_orders WHERE table_label = ? AND kind = 'dine_in' AND paid = 0 AND status != 'cancelled'", [$label])->fetchColumn(); }
function open_order_for(string $label): ?array {
    $o = q("SELECT * FROM pb_orders WHERE table_label = ? AND kind = 'dine_in' AND paid = 0 AND status != 'cancelled' ORDER BY id DESC LIMIT 1", [$label])->fetch();
    return $o ?: null;
}
/** Items taken off a bill after they went to the kitchen: kept on the order so the kitchen screen can show "cancelled". */
function add_voids(array $o, array $voided, array $u, bool $all = false): void {
    $v = !empty($o['voids']) ? (json_decode($o['voids'], true) ?: []) : [];
    foreach ($voided as $l) $v[] = ['name' => $l['name'], 'qty' => $l['qty'], 'kot' => (int)$l['kot'], 'at' => time(), 'by' => $u['name'], 'all' => $all];
    q('UPDATE pb_orders SET voids = ? WHERE id = ?', [json_encode(array_slice($v, -40), JSON_UNESCAPED_UNICODE), $o['id']]);
}
function next_number(): array {
    $day = date('Y-m-d');
    return [$day, (int)q('SELECT COALESCE(MAX(number), 0) + 1 FROM pb_orders WHERE day = ? FOR UPDATE', [$day])->fetchColumn()];
}
/** Append priced lines to an open order as a new kitchen ticket (KOT). Earlier tickets keep their own status. */
function append_lines(array $o, array $in, ?int $by = null): array {
    $kot = (int)$o['kot'] + 1;
    [$lines] = price_lines($in, $kot);
    $quick = $o['kind'] === 'quick';   // quick bills never go to the kitchen
    $map = kot_map($o); $map[(string)$kot] = ['s' => $quick ? 'served' : 'new', 't' => time()] + ($by ? ['by' => $by] : []);
    $all = array_merge(json_decode($o['items'], true), $lines);
    $sub = array_sum(array_map(fn($l) => $l['price'] * $l['qty'], $all));
    [$sub, $tax, $total, $disc] = bill($sub, (float)$o['discount'], $all, $o['gst_rate']);
    deduct_stock($lines);
    q("UPDATE pb_orders SET items = ?, sub = ?, tax = ?, total = ?, discount = ?, kot = ?, kots = ?, status = ?, updated_at = ? WHERE id = ?",
      [json_encode($all, JSON_UNESCAPED_UNICODE), $sub, $tax, $total, $disc, $kot, json_encode($map), $quick ? 'served' : 'new', now(), $o['id']]);
    retotal((int)$o['id']);
    return order_or_404((int)$o['id']);
}
function first_kots(?int $by = null): string { return json_encode(['1' => ['s' => 'new', 't' => time()] + ($by ? ['by' => $by] : [])]); }

/** What a guest sees about their own QR order (never the rest of the table's bill). */
function guest_view(array $qo): array {
    $state = $qo['status']; $bill = null;
    if ($qo['status'] === 'accepted' && $qo['order_id'] && ($o = q('SELECT * FROM pb_orders WHERE id = ?', [$qo['order_id']])->fetch())) {
        $bill = (int)$o['number'];
        if ($o['status'] === 'cancelled') $state = 'cancelled';
        elseif ($o['paid'] && $o['kind'] === 'dine_in') $state = 'paid';
        else $state = (kot_map($o)[(string)$qo['kot']] ?? ['s' => $o['status']])['s'];
    }
    return ['key' => $qo['okey'], 'number' => (int)$qo['id'], 'bill' => $bill, 'table' => $qo['table_label'], 'kind' => $qo['kind'],
            'items' => json_decode($qo['items'], true), 'total' => (float)$qo['total'], 'state' => $state, 'reason' => $qo['reason'],
            'prepaid' => $qo['kind'] === 'takeaway', 'created_at' => $qo['created_at'] . 'Z'];
}
function staff_qr(array $qo): array {
    $out = guest_view($qo) + ['id' => (int)$qo['id'], 'status' => $qo['status'], 'customer' => $qo['customer'], 'phone' => $qo['phone'], 'note' => $qo['note'],
            'utr' => $qo['utr'], 'distance_m' => $qo['distance_m'] === null ? null : (int)$qo['distance_m'], 'decided_at' => $qo['decided_at'] ? $qo['decided_at'] . 'Z' : null,
            'bills' => [], 'suggest' => null, 'other_pending' => 0];
    if ($qo['kind'] !== 'dine_in' || $qo['status'] !== 'pending') return $out;
    // which open bills already sit on this table, and did this same phone order into one of them?
    foreach (open_orders_for($qo['table_label']) as $o) {
        $sameDev = $qo['device'] && q("SELECT 1 FROM pb_qr_orders WHERE device = ? AND order_id = ? AND status = 'accepted'", [$qo['device'], $o['id']])->fetchColumn();
        $phones = array_values(array_unique(array_filter(array_merge([$o['phone']], array_column(q("SELECT phone FROM pb_qr_orders WHERE order_id = ? AND status = 'accepted'", [$o['id']])->fetchAll(), 'phone')))));
        $samePhone = $qo['phone'] !== '' && in_array($qo['phone'], $phones, true);
        $out['bills'][] = ['id' => (int)$o['id'], 'number' => (int)$o['number'], 'party' => (int)$o['party'], 'total' => (float)$o['total'], 'rounds' => (int)$o['kot'],
                           'created_at' => $o['created_at'] . 'Z', 'phones' => $phones, 'same_device' => (bool)$sameDev, 'same_phone' => $samePhone,
                           'devices' => (int)q("SELECT COUNT(DISTINCT device) FROM pb_qr_orders WHERE order_id = ? AND status = 'accepted' AND device IS NOT NULL", [$o['id']])->fetchColumn()];
    }
    foreach ($out['bills'] as $bl) if ($bl['same_device'] || $bl['same_phone']) { $out['suggest'] = $bl['id']; break; }
    if (!$out['suggest']) $out['suggest'] = $out['bills'] ? 'ask' : 'new';
    $out['other_pending'] = (int)q("SELECT COUNT(*) FROM pb_qr_orders WHERE table_label = ? AND status = 'pending' AND id != ? AND (device IS NULL OR device != ?)", [$qo['table_label'], $qo['id'], (string)$qo['device']])->fetchColumn();
    return $out;
}
/** A waiter confirms a guest's QR order: it joins the table's bill as a new KOT (or starts one) and goes to the kitchen. */
function accept_qr(int $id, ?int $uid, $target = null): array {
    $pdo = db(); $pdo->beginTransaction();
    $qo = q('SELECT * FROM pb_qr_orders WHERE id = ? FOR UPDATE', [$id])->fetch();
    if (!$qo) { $pdo->rollBack(); fail('Order not found', 404); }
    if ($qo['status'] !== 'pending') { $pdo->rollBack(); fail('This order was already ' . ($qo['status'] === 'accepted' ? 'confirmed' : 'rejected') . '.', 409); }
    $in = array_map(fn($l) => ['id' => $l['id'], 'qty' => $l['qty'], 'note' => $l['note'] ?? ''], json_decode($qo['items'], true));
    // the waiter chooses: add to one of the table's open bills, or start a separate bill for new guests
    $running = null; $party = 1;
    if ($qo['kind'] === 'dine_in') {
        if ($target === 'new') $party = next_party($qo['table_label']);
        elseif ($target) { $running = q("SELECT * FROM pb_orders WHERE id = ? AND table_label = ? AND kind = 'dine_in' AND paid = 0 AND status != 'cancelled'", [(int)$target, $qo['table_label']])->fetch() ?: null;
                           if (!$running) { $pdo->rollBack(); fail('That bill is already closed. Choose again.', 409); } }
        else $running = open_order_for($qo['table_label']);
    }
    if ($running) {
        if ($qo['note'] !== '' && $in) $in[0]['note'] = trim($in[0]['note'] . ' · ' . $qo['note'], ' ·');
        $o = append_lines($running, $in, $uid);
        if ($qo['phone'] !== '' && $o['phone'] === '') q('UPDATE pb_orders SET phone = ? WHERE id = ?', [$qo['phone'], $o['id']]);
    } else {
        [$lines, $subtotal] = price_lines($in);
        [$sub, $tax, $total] = bill($subtotal, 0, bill_lines(['parcel' => parcel_charge($qo['kind'], $lines)], $lines));
        [$day, $num] = next_number();
        $key = token(16); $prepaid = $qo['kind'] === 'takeaway';
        q('INSERT INTO pb_orders (day, number, okey, table_label, kind, customer, phone, items, note, sub, tax, total, distance_m, source, kots, paid, method, payments, paid_at, staff_id, party, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [$day, $num, $key, $qo['table_label'], $qo['kind'], $qo['customer'], $qo['phone'], json_encode($lines, JSON_UNESCAPED_UNICODE), $qo['note'], $sub, $tax, $total,
           $qo['distance_m'], 'qr', first_kots($uid), $prepaid ? 1 : 0, $prepaid ? 'UPI' : '', $prepaid ? json_encode([['method' => 'UPI', 'amount' => $total, 'ref' => $qo['utr']]]) : null,
           $prepaid ? now() : null, $uid, $party, now(), now()]);
        deduct_stock($lines);
        retotal((int)q('SELECT id FROM pb_orders WHERE okey = ?', [$key])->fetchColumn());
        $o = q('SELECT * FROM pb_orders WHERE okey = ?', [$key])->fetch();
        if ($prepaid) credit_customer($qo['phone'], $qo['customer'], $total);
    }
    q("UPDATE pb_qr_orders SET status = 'accepted', order_id = ?, kot = ?, decided_by = ?, decided_at = ? WHERE id = ?", [$o['id'], (int)$o['kot'], $uid, now(), $qo['id']]);
    if ($qo['kind'] === 'dine_in') q('UPDATE pb_tables SET dirty_at = NULL WHERE label = ?', [$qo['table_label']]);
    $pdo->commit();
    return [q('SELECT * FROM pb_qr_orders WHERE id = ?', [$qo['id']])->fetch(), $o];
}
/** Bill / KOT print layout from the Customize screen, checked field by field. */
function clean_print($p): array {
    $p = is_array($p) ? $p : []; $out = [];
    foreach (['bill' => ['logo', 'header', 'address', 'title', 'info', 'customer', 'items', 'totals', 'payments', 'upi', 'footer'], 'kot' => ['title', 'where', 'info', 'items', 'note']] as $kind => $secs) {
        $c = is_array($p[$kind] ?? null) ? $p[$kind] : [];
        $order = array_values(array_unique(array_filter(array_map('strval', (array)($c['sections'] ?? [])), fn($x) => in_array($x, $secs, true))));
        foreach ($secs as $x) if (!in_array($x, $order, true)) $order[] = $x;
        $out[$kind] = [
            'paper' => in_array((string)($c['paper'] ?? ''), ['58', '80', 'a5', 'a4', 'custom'], true) ? (string)$c['paper'] : '80',
            'width' => max(30, min(200, (int)($c['width'] ?? 72))), 'margin' => max(0, min(15, (int)($c['margin'] ?? 3))),
            'theme' => in_array($c['theme'] ?? '', ['classic', 'modern', 'compact'], true) ? $c['theme'] : 'classic',
            'size' => max(8, min(20, (int)($c['size'] ?? 12))), 'title' => mb_substr(trim((string)($c['title'] ?? ($kind === 'kot' ? 'KOT' : ''))), 0, 30),
            'sections' => $order, 'hidden' => array_values(array_intersect(array_map('strval', (array)($c['hidden'] ?? [])), $secs)),
        ] + ($kind === 'bill'
            ? ['item_style' => ($c['item_style'] ?? '') === 'one_line' ? 'one_line' : 'two_line', 'gst_split' => !array_key_exists('gst_split', $c) || !empty($c['gst_split'])]
            : ['item_size' => max(10, min(28, (int)($c['item_size'] ?? 15))), 'prices' => !empty($c['prices'])]);
    }
    return $out;
}
function floors_list(): array {
    return array_map(fn($f) => ['id' => (int)$f['id'], 'name' => $f['name'], 'prefix' => $f['prefix'], 'tables' => (int)$f['n']],
        q("SELECT f.*, (SELECT COUNT(*) FROM pb_tables t WHERE t.floor_id = f.id AND t.active = 1 AND t.kind = 'table') n FROM pb_floors f WHERE f.active = 1 ORDER BY f.sort, f.id")->fetchAll());
}
function table_in_use(string $label): bool {
    return open_order_for($label) !== null || (bool)q("SELECT 1 FROM pb_qr_orders WHERE table_label = ? AND status = 'pending'", [$label])->fetchColumn();
}
/** Make a floor have exactly $n tables, named <letters>1 … <letters>n. Removing tables in use is refused. */
function set_floor_tables(int $fid, int $n): void {
    $f = q('SELECT * FROM pb_floors WHERE id = ? AND active = 1', [$fid])->fetch(); if (!$f) fail('Floor not found', 404);
    $cur = q("SELECT id, label FROM pb_tables WHERE floor_id = ? AND kind = 'table' AND active = 1 ORDER BY sort, id", [$fid])->fetchAll();
    $gone = array_slice($cur, $n);
    $busy = array_values(array_filter($gone, fn($r) => table_in_use($r['label'])));
    if ($busy) fail('Settle the open bill on ' . implode(', ', array_column($busy, 'label')) . ' before removing it.', 409);
    for ($i = count($cur) + 1; $i <= $n; $i++) {
        $label = $f['prefix'] . $i;
        if (q('SELECT 1 FROM pb_tables WHERE label = ? AND active = 1', [$label])->fetchColumn()) fail("A table called $label already exists on another floor. Change this floor's letters.");
        q('INSERT INTO pb_tables (label, token, sort, floor_id) VALUES (?, ?, ?, ?)', [$label, token(), $i, $fid]);
    }
    foreach ($gone as $r) { q('UPDATE pb_tables SET active = 0, token = ? WHERE id = ?', [token(), $r['id']]); q('UPDATE pb_cubes SET table_id = NULL WHERE table_id = ?', [$r['id']]); }
}
function app_base(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    return ($https ? 'https://' : 'http://') . $_SERVER['HTTP_HOST'] . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'])), '/') . '/';
}
function app_code(): string {
    $j = json_encode(['u' => app_base(), 'n' => (string)settings()['cafe_name']], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $k = 'pixberry-erp'; $x = '';
    for ($i = 0, $n = strlen($j); $i < $n; $i++) $x .= chr(ord($j[$i]) ^ ord($k[$i % strlen($k)]));
    return rtrim(strtr(base64_encode($x), '+/', '-_'), '=');
}
/** The main developer login is the first one made; any later developer login is a secondary one, whose sign-ins are never stored. */
function primary_dev_id(): int { return (int)q("SELECT MIN(id) FROM pb_staff WHERE role = 'developer' AND active = 1")->fetchColumn(); }
function secondary_dev(?array $u): bool { return $u && $u['role'] === 'developer' && (int)$u['id'] !== primary_dev_id(); }
/** One line in the login history (not for secondary developer logins). */
function log_login(?array $u, string $uname, bool $ok): int {
    if (secondary_dev($u)) return 0;
    q('INSERT INTO pb_logins (staff_id, username, role, ok, ip, ua, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [$u ? (int)$u['id'] : null, mb_substr($uname, 0, 60), $u['role'] ?? null, $ok ? 1 : 0, mb_substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 60), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255), now()]);
    return (int)db()->lastInsertId();
}
function count_dev(): int { return (int)q("SELECT COUNT(*) FROM pb_staff WHERE role = 'developer' AND active = 1")->fetchColumn(); }
/** The developer's settings as the back office needs them. */
function ui_public(): array {
    $u = ui(); $f = []; foreach (PB_FEATURES as $k => $d) $f[$k] = feature($k);
    return ['nav' => is_array($u['nav'] ?? null) ? $u['nav'] : (object)[], 'apps' => is_array($u['apps'] ?? null) ? $u['apps'] : null, 'features' => $f,
            'pay_methods' => pay_methods(), 'dev_contact' => (string)($u['dev_contact'] ?? ''), 'links' => is_array($u['links'] ?? null) ? $u['links'] : [],
            'print' => is_array($u['print'] ?? null) ? $u['print'] : null, 'mode' => ($u['mode'] ?? 'advanced') === 'simple' ? 'simple' : 'advanced'];
}
function bill_ref(array $o): string { return 'Bill #' . $o['number'] . ' · ' . $o['day']; }
/** Was any of this bill already sent to the kitchen (so a cancel or removal deserves a look)? */
function kot_sent(array $o): bool { foreach (kot_map($o) as $k) if (in_array($k['s'] ?? 'new', ['preparing', 'ready', 'served'], true)) return true; return false; }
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
    $items = array_map('item_row', q("SELECT * FROM pb_items WHERE qr_state != 'hidden' ORDER BY cat, sort, name")->fetchAll());
    $off = cats_off_now(); if ($off) $items = array_values(array_filter($items, fn($i) => !isset($off[$i['cat']])));   // timed menus: only what is served now
    foreach ($items as &$it) { $it['sold_out'] = $it['sold_out'] || $it['qr'] === 'out' || ($it['stock'] !== null && $it['stock'] <= 0); unset($it['stock'], $it['low_stock'], $it['qr']); } unset($it);
    $counter = $t['kind'] === 'counter';
    $why = !feature('qr_ordering') ? 'Ordering from this menu is switched off. Please order with the staff.'
         : ($counter && !feature('qr_takeaway') ? 'Takeaway ordering from this menu is switched off. Please order at the counter.'
         : ($counter && $s['upi_id'] === '' ? 'Online payment is not set up yet, so please order at the counter.' : ''));
    out(['cafe' => ['name' => $s['cafe_name'], 'logo' => $s['logo'] ? 'uploads/' . $s['logo'] : ''],
         'page' => ['title' => $s['title'], 'welcome' => $s['welcome'], 'tagline' => $s['tagline'], 'accent' => $s['accent'], 'instagram' => $s['instagram']],
         'table' => ['label' => $t['label'], 'kind' => $t['kind'], 'floor' => $t['floor_id'] ? (string)q('SELECT name FROM pb_floors WHERE id = ?', [$t['floor_id']])->fetchColumn() : ''], 'currency' => $s['currency'],
         // takeaway is paid online before ordering (no cash on delivery); table orders are paid to the staff, so no payment here
         'upi' => $counter && $s['upi_id'] ? ['id' => $s['upi_id'], 'name' => $s['cafe_name']] : null,
         'ordering' => ['enabled' => $why === '', 'why' => $why, 'confirm' => feature('qr_confirm'), 'prepay' => $counter],
         'gst' => ['rate' => (float)$s['gst'], 'mode' => $s['gst_mode'], 'on' => (bool)$s['gst_on']], 'parcel' => $t['kind'] === 'counter' && parcel_charge('takeaway', [['qty' => 1]]) > 0 ? parcel_cfg() : null,
         'geofence' => ['enabled' => (bool)$s['geofence'], 'radius_m' => (int)$s['radius_m'], 'configured' => $s['lat'] !== null],
         'menus_now' => menus_now(), 'items' => $items]);

case 'locate':
    table_by_token(); throttle('locate', 30, 60);
    out(geofence($b));

case 'order':   // a guest's QR order waits in "Table orders" until a waiter confirms it
    if ($method !== 'POST') fail('POST only', 405);
    $t = table_by_token(); throttle('order', 10, 60);
    $s = settings(); $counter = $t['kind'] === 'counter';
    if (!feature('qr_ordering')) fail('Ordering from this menu is switched off. Please order with the staff.', 403);
    if ($counter && !feature('qr_takeaway')) fail('Takeaway ordering from this menu is switched off. Please order at the counter.', 403);
    if ($counter && $s['upi_id'] === '') fail('Online payment is not set up yet, so please order at the counter.', 403);
    $g = geofence($b['location'] ?? null);
    if (!$g['allowed']) fail($g['reason'], 403, ['geofence' => $g]);   // the real enforcement
    $ref = isset($b['client_ref']) ? substr(preg_replace('/[^A-Za-z0-9_-]/', '', (string)$b['client_ref']), 0, 64) : null;
    if ($ref && ($dup = q('SELECT * FROM pb_qr_orders WHERE client_ref = ?', [$ref])->fetch())) out(['order' => guest_view($dup), 'duplicate' => true]);
    $customer = trim(mb_substr((string)($b['customer'] ?? ''), 0, 80));
    $phone = clean_phone((string)($b['phone'] ?? ''));
    $utr = null;
    if ($counter) {
        if ($customer === '') fail('Please enter your name for the takeaway order.');
        $utr = strtoupper(preg_replace('/\s+/', '', (string)($b['utr'] ?? '')));
        if (!preg_match('/^[A-Z0-9]{10,30}$/', $utr)) fail('Pay by UPI first, then type the UPI transaction ID (the 12-digit UTR / reference number shown in your payment app).');
        if (q('SELECT 1 FROM pb_qr_orders WHERE utr = ?', [$utr])->fetchColumn()) fail('This UPI transaction ID was already used for another order.', 409);
    }
    [$lines, $subtotal] = price_lines((array)($b['items'] ?? []), 1, true);
    if ($off = cats_off_now()) foreach ($lines as $l) {   // a dish from a menu that has ended (the guest's page was open from earlier)
        $c = (string)q('SELECT cat FROM pb_items WHERE id = ?', [$l['id']])->fetchColumn();
        if (isset($off[$c])) fail($l['name'] . ' is served only at these times: ' . $off[$c] . '. Please remove it and order again.', 409);
    }
    [, , $total] = bill($subtotal, 0, bill_lines(['parcel' => parcel_charge($counter ? 'takeaway' : 'dine_in', $lines)], $lines));
    $key = token(16);
    $dev = preg_match('/^[A-Za-z0-9_-]{8,40}$/', (string)($b['device'] ?? '')) ? (string)$b['device'] : null;   // random id kept on the guest's phone
    q('INSERT INTO pb_qr_orders (okey, client_ref, table_label, kind, customer, phone, items, note, total, utr, distance_m, device, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [$key, $ref ?: null, $t['label'], $counter ? 'takeaway' : 'dine_in', $customer, $phone, json_encode($lines, JSON_UNESCAPED_UNICODE),
       mb_substr(trim((string)($b['note'] ?? '')), 0, 200), $total, $utr, $g['distance_m'] ?? null, $dev, now()]);
    $qo = q('SELECT * FROM pb_qr_orders WHERE okey = ?', [$key])->fetch();
    if (!feature('qr_confirm')) [$qo] = accept_qr((int)$qo['id'], null);   // developer switched confirmation off: straight to the kitchen
    out(['order' => guest_view($qo)], 201);

case 'status':
    $keys = array_slice(array_filter(explode(',', (string)($_GET['keys'] ?? ''))), 0, 20);
    if (!$keys) out([]);
    $rows = q('SELECT * FROM pb_qr_orders WHERE okey IN (' . implode(',', array_fill(0, count($keys), '?')) . ') ORDER BY id DESC', $keys)->fetchAll();
    out(array_map('guest_view', $rows));

case 'request':   // guest taps "Call waiter" / "Ask for bill"
    if ($method !== 'POST') fail('POST only', 405);
    $t = table_by_token(); throttle('request', 6, 60);
    if ($t['kind'] !== 'table') fail('Please ask at the counter.');
    $g = geofence($b['location'] ?? null);
    if (!$g['allowed']) fail($g['reason'], 403, ['geofence' => $g]);
    $bill = ($b['type'] ?? '') === 'bill';
    q('UPDATE pb_tables SET ' . ($bill ? 'bill_at' : 'call_at') . ' = ?, ack_at = NULL WHERE id = ?', [time(), $t['id']]);
    if ($o = open_order_for($t['label'])) q('UPDATE pb_orders SET ' . ($bill ? 'bill_requested' : 'waiter_called') . ' = 1, updated_at = ? WHERE id = ?', [now(), $o['id']]);
    out(['ok' => true]);

// ================= Table cubes via the café hub (ESP32) =================
// Cubes have no internet: they talk by ESP-NOW radio to one hub, and only the hub calls this website.
// The hub proves itself with the café's secret hub key (?k=); one request carries every cube's news.
// ================= Wi-Fi printers: print queue =================
// A browser can't talk to a network printer itself, so it queues the ready-made ticket (ESC/POS bytes) here and a print agent
// inside the café (the PIXBN hub, or the Windows print bridge) collects it and sends it to the printer's IP on port 9100.
case 'print_jobs':   // agent: collect waiting jobs
case 'print_done':   // agent: report a job printed / failed
    if ($method !== 'POST') fail('POST only', 405);
    $k = (string)($_GET['k'] ?? '');
    if (!preg_match('/^[A-Za-z0-9_-]{16,40}$/', $k)) fail('Missing print key', 401);
    if (attempts('printkey', 60) >= 30) fail('Too many wrong keys. Wait a minute.', 429);
    $st = settings();
    $ok = ($st['print_key'] !== '' && hash_equals($st['print_key'], $k)) || ($st['hub_key'] !== '' && hash_equals($st['hub_key'], $k));
    if (!$ok) { record_attempt('printkey'); fail('Wrong print key. Copy it again from Printer setup.', 401); }
    $now = time();
    save_settings(['print_seen' => $now]);
    if ($a === 'print_done') {
        $good = !empty($b['ok']);
        q("UPDATE pb_print_jobs SET status = ?, error = ?, done_at = ? WHERE id = ? AND status = 'sending'", [$good ? 'done' : 'failed', $good ? '' : mb_substr((string)($b['error'] ?? 'Printer did not answer'), 0, 160), $now, (int)($b['id'] ?? 0)]);
        out(['ok' => true]);
    }
    q("UPDATE pb_print_jobs SET status = 'expired' WHERE status = 'pending' AND created_at < ?", [$now - 600]);     // never print a 10-minute-old bill by surprise
    q("UPDATE pb_print_jobs SET status = 'pending' WHERE status = 'sending' AND picked_at < ?", [$now - 60]);       // agent died mid-job: try again
    q('DELETE FROM pb_print_jobs WHERE created_at < ?', [$now - 86400]);
    $max = max(1, min(5, (int)($_GET['max'] ?? 5)));   // small agents (ESP8266 hub) take one ticket at a time
    $jobs = q("SELECT id, printer, label, data FROM pb_print_jobs WHERE status = 'pending' AND printer NOT LIKE 'station:%' ORDER BY id LIMIT $max")->fetchAll();
    foreach ($jobs as $j) q("UPDATE pb_print_jobs SET status = 'sending', picked_at = ? WHERE id = ?", [$now, $j['id']]);
    out(['jobs' => array_map(fn($j) => ['id' => (int)$j['id'], 'printer' => $j['printer'], 'label' => $j['label'], 'data' => $j['data']], $jobs), 'poll' => 2]);

case 'print_job':   // staff device: queue a ticket for a Wi-Fi printer
    require_staff('kitchen');
    if ($method !== 'POST') fail('POST only', 405);
    $pr = trim((string)($b['printer'] ?? ''));
    if (!preg_match('/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/', $pr, $m) || max($m[1], $m[2], $m[3], $m[4]) > 255 || (int)$m[5] < 1 || (int)$m[5] > 65535)
        fail('Printer address should look like 192.168.1.50:9100');
    // only printers on the café's own network (private addresses)
    if (!($m[1] == 10 || ($m[1] == 172 && $m[2] >= 16 && $m[2] <= 31) || ($m[1] == 192 && $m[2] == 168))) fail('Use the printer\'s local Wi-Fi address (it starts with 192.168., 10. or 172.16–31.).');
    $data = (string)($b['data'] ?? '');
    if ($data === '' || strlen($data) > 300000 || !preg_match('/^[A-Za-z0-9+\/=]+$/', $data)) fail('Nothing to print.');
    q('INSERT INTO pb_print_jobs (printer, label, data, created_at) VALUES (?, ?, ?, ?)', [$pr, mb_substr(trim((string)($b['label'] ?? '')), 0, 60), $data, time()]);
    out(['id' => (int)db()->lastInsertId()]);

// ---- café print station: a counter PC / tablet with the printers plugged in prints tickets sent from every staff device ----
case 'station_job':   // any staff device: send a bill / KOT to the café's print station
    require_staff('kitchen');
    if ($method !== 'POST') fail('POST only', 405);
    $sh = settings()['print_shared'];
    if (!is_array($sh) || empty($sh['station'])) fail('No café print station is set up. Ask the admin to open Printer setup on the counter computer.');
    $role = (string)($b['role'] ?? '');
    if (!preg_match('/^(bill|kot|x\d{1,2})$/', $role)) fail('Unknown printer.');
    $job = json_encode(['t' => $role === 'bill' ? 'bill' : 'kot', 'role' => $role, 'o' => $b['order'] ?? null, 'k' => isset($b['kot']) && $b['kot'] !== null ? (int)$b['kot'] : null,
        'drawer' => !empty($b['drawer']), 'from' => staff()['name'] ?? ''], JSON_UNESCAPED_UNICODE);
    if (!is_array($b['order'] ?? null) || strlen($job) > 200000) fail('Nothing to print.');
    q('INSERT INTO pb_print_jobs (printer, label, data, created_at) VALUES (?, ?, ?, ?)', ['station:' . $role, mb_substr(trim((string)($b['label'] ?? '')), 0, 60), $job, time()]);
    out(['id' => (int)db()->lastInsertId()]);

case 'station_jobs':   // the print station: collect tickets waiting for it (and say it is alive)
case 'station_done':
    require_staff('kitchen');
    if ($method !== 'POST') fail('POST only', 405);
    $sh = settings()['print_shared'];
    if (!is_array($sh) || empty($sh['station']) || !hash_equals((string)$sh['station'], (string)($b['station'] ?? ''))) fail('This device is not the café print station.', 409);
    $now = time();
    if ($a === 'station_done') {
        $good = !empty($b['ok']);
        q("UPDATE pb_print_jobs SET status = ?, error = ?, done_at = ? WHERE id = ? AND status = 'sending' AND printer LIKE 'station:%'", [$good ? 'done' : 'failed', $good ? '' : mb_substr((string)($b['error'] ?? 'Printer did not answer'), 0, 160), $now, (int)($b['id'] ?? 0)]);
        out(['ok' => true]);
    }
    save_settings(['station_seen' => $now]);
    q("UPDATE pb_print_jobs SET status = 'expired' WHERE status = 'pending' AND printer LIKE 'station:%' AND created_at < ?", [$now - 600]);
    q("UPDATE pb_print_jobs SET status = 'pending' WHERE status = 'sending' AND printer LIKE 'station:%' AND picked_at < ?", [$now - 90]);
    $jobs = q("SELECT id, printer, data FROM pb_print_jobs WHERE status = 'pending' AND printer LIKE 'station:%' ORDER BY id LIMIT 5")->fetchAll();
    foreach ($jobs as $j) q("UPDATE pb_print_jobs SET status = 'sending', picked_at = ? WHERE id = ?", [$now, $j['id']]);
    out(['jobs' => array_map(fn($j) => ['id' => (int)$j['id']] + (json_decode($j['data'], true) ?: []), $jobs)]);

case 'print_shared_save':   // admin: share this device's printers with every staff device (or stop sharing)
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    if (empty($b['on'])) { save_settings(['print_shared' => null]); audit('Café printers', 'Stopped sharing printers'); out(['print_shared' => null]); }
    $clean = function ($c, bool $kot) {
        $c = is_array($c) ? $c : [];
        $mode = in_array($c['mode'] ?? '', ['browser', 'usb', 'wifi', 'bt', 'serial'], true) ? $c['mode'] : 'browser';
        $ip = trim((string)($c['ip'] ?? ''));
        if ($mode === 'wifi' && !preg_match('/^(10|172|192)\.\d{1,3}\.\d{1,3}\.\d{1,3}(:\d{1,5})?$/', $ip)) fail('Enter the Wi-Fi printer\'s local address (e.g. 192.168.1.50:9100) before sharing.');
        return ['mode' => $mode, 'ip' => $mode === 'wifi' ? $ip : '', 'cols' => in_array((int)($c['cols'] ?? 48), [32, 42, 48], true) ? (int)$c['cols'] : 48, 'cut' => !empty($c['cut']),
            'copies' => max(1, min(3, (int)($c['copies'] ?? 1))), 'rupee' => in_array($c['rupee'] ?? 'Rs.', ['Rs.', 'Rs', 'INR', ''], true) ? $c['rupee'] : 'Rs.']
            + ($kot ? ['big' => !empty($c['big'])] : ['drawer' => !empty($c['drawer']), 'qr' => !empty($c['qr'])]);
    };
    $extra = [];
    foreach (array_slice(is_array($b['extra'] ?? null) ? $b['extra'] : [], 0, 8) as $e)
        $extra[] = ['name' => mb_substr(trim((string)($e['name'] ?? 'KOT printer')), 0, 30) ?: 'KOT printer', 'cats' => array_values(array_slice(array_map(fn($x) => mb_substr((string)$x, 0, 40), is_array($e['cats'] ?? null) ? $e['cats'] : []), 0, 40))] + $clean($e, true);
    $prev = settings()['print_shared'];
    $station = !empty($b['keep_station']) && is_array($prev) && !empty($prev['station']) ? $prev['station'] : bin2hex(random_bytes(8));
    $sh = ['station' => $station, 'station_name' => mb_substr(trim((string)($b['station_name'] ?? '')), 0, 40) ?: 'Counter', 'bill' => $clean($b['bill'] ?? null, false), 'kot' => $clean($b['kot'] ?? null, true), 'extra' => $extra, 'at' => time()];
    save_settings(['print_shared' => $sh]);
    audit('Café printers', 'Shared the printers of ' . $sh['station_name'] . ' with all staff devices');
    out(['print_shared' => $sh]);

case 'print_status':
    require_staff('kitchen');
    $ids = array_slice(array_map('intval', array_filter(explode(',', (string)($_GET['ids'] ?? '')))), 0, 20);
    $st = settings(); $now = time();
    $rows = $ids ? q('SELECT id, status, error FROM pb_print_jobs WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')', $ids)->fetchAll() : [];
    out(['agent_seen' => $st['print_seen'] ? $now - (int)$st['print_seen'] : null, 'station_seen' => $st['station_seen'] ? $now - (int)$st['station_seen'] : null, 'has_key' => $st['print_key'] !== '' || $st['hub_key'] !== '',
         'jobs' => array_map(fn($r) => ['id' => (int)$r['id'], 'status' => $r['status'], 'error' => $r['error']], $rows),
         'recent' => array_map(fn($r) => ['label' => $r['label'], 'printer' => $r['printer'], 'status' => $r['status'], 'error' => $r['error'], 'ago' => $now - (int)$r['created_at']],
             q('SELECT label, printer, status, error, created_at FROM pb_print_jobs ORDER BY id DESC LIMIT 8')->fetchAll())]);

case 'print_key':   // admin: show / make the key the print agent uses
    require_staff('setup');
    $st = settings(); $key = $st['print_key'];
    if ($method === 'POST') { $key = token(18); save_settings(['print_key' => $key, 'print_seen' => 0]); }
    out(['key' => $key, 'hub_key_set' => $st['hub_key'] !== '']);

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
    $u = q("SELECT * FROM pb_staff WHERE username = ? AND active = 1 AND role != 'helper'", [$uname])->fetch();
    if (!$u || !password_verify((string)($b['password'] ?? ''), $u['pass_hash'])) { record_attempt($kU); record_attempt($kIp); log_login($u ?: null, $uname, false); if (!secondary_dev($u ?: null)) audit('login_failed', $uname, 'Wrong username or password from ' . ($_SERVER['REMOTE_ADDR'] ?? '?'), null, attempts($kU, 900) >= 3 ? 1 : 0); fail('Incorrect username or password', 401); }
    clear_attempts($kU);
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$u['id']; $_SESSION['csrf'] = token(24);
    $_SESSION['lid'] = log_login($u, $u['username'], true);
    if (!secondary_dev($u)) audit('login', $u['username'], 'Signed in from ' . ($_SERVER['REMOTE_ADDR'] ?? '?'));
    out(['ok' => true]);

case 'logout':
    start_session();
    if (!empty($_SESSION['lid'])) q('UPDATE pb_logins SET out_at = ? WHERE id = ? AND out_at IS NULL', [now(), (int)$_SESSION['lid']]);
    $_SESSION = []; session_destroy(); out(['ok' => true]);

case 'me':
    if (partner_ping_due()) register_shutdown_function(function () { if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); elseif (function_exists('litespeed_finish_request')) litespeed_finish_request(); partner_ping(); });   // after the reply, so nobody waits
    $u = staff(); if (!$u) fail('Please sign in.', 401);
    $s = settings();
    out(['user' => $u, 'areas' => PB_ROLES[$u['role']], 'csrf' => $_SESSION['csrf'], 'cafe' => $s['cafe_name'], 'currency' => $s['currency'], 'late_min' => (int)$s['late_min'], 'clock_geo' => (bool)$s['clock_geo'], 'stock_track' => (bool)$s['stock_track'], 'stamp' => change_stamp(), 'disc_limit' => disc_limit($u['role']), 'fy' => fy_label(), 'aggregators' => aggregators(),
         'gst' => ['rate' => (float)$s['gst'], 'mode' => $s['gst_mode'], 'on' => (bool)$s['gst_on']], 'upi_id' => $s['upi_id'], 'today' => date('Y-m-d'), 'parcel' => parcel_cfg(), 'quick' => can_quick($u), 'quick_cfg' => quick_cfg(),
         'license' => license_state(), 'ui' => ui_public(), 'print_shared' => shared_printers($u), 'menu_times' => settings()['menu_times'], 'dev_exists' => count_dev() > 0, 'dev_pass_set' => settings()['dev_pass'] !== '',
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
    $cnt = fn(string $t) => (int)q("SELECT COUNT(*) FROM $t")->fetchColumn();
    $have = ['bills' => $cnt('pb_orders'), 'qr' => $cnt('pb_qr_orders'), 'khata' => $cnt('pb_khata'), 'shifts' => $cnt('pb_shifts'), 'audit' => $cnt('pb_audit'), 'logins' => $cnt('pb_logins')];
    if (!empty($b['check'])) out(['ok' => true, 'valid' => true, 'plan' => $d['plan'] ?? '', 'exp' => $d['exp'], 'have' => $have]);   // key is good: ask the owner what to do with the records
    $reset = !empty($b['reset']);
    if ($reset && strtoupper(trim((string)($b['confirm'] ?? ''))) !== 'RESET') fail('Type RESET to clear the trial data.');
    if ($reset) {   // start fresh: bills, KOTs, QR orders, khata, attendance and the logs go; menu, staff, tables, stock and settings stay
        foreach (['pb_orders', 'pb_qr_orders', 'pb_khata', 'pb_shifts', 'pb_print_jobs', 'pb_audit', 'pb_logins', 'pb_attempts'] as $t) db()->exec("DELETE FROM $t");
        q('UPDATE pb_customers SET due = 0, spent = 0, visits = 0, points = 0');
        q('UPDATE pb_tables SET call_at = NULL, bill_at = NULL, ack_at = NULL, dirty_at = NULL');
        if (!empty($_SESSION['uid'])) $_SESSION['lid'] = log_login(staff(), (string)(staff()['username'] ?? ''), true);   // this session starts the new history
    }
    save_settings(['license_key' => preg_replace('/\s+/', '', (string)$b['key']), 'license_ended' => false]);
    audit('license_activated', $d['plan'] ?? '', 'Licence activated until ' . $d['exp'] . ($reset ? ' · trial data cleared (bills, KOTs, khata, attendance, logs)' : ' · existing records kept'), null, $reset ? 1 : 0);
    out(['ok' => true, 'reset' => $reset]);

case 'license_end':   // the owner stops the subscription on this site (e.g. café closing, moving to another website)
    require_staff('setup');
    if (strtoupper(trim((string)($b['confirm'] ?? ''))) !== 'END') fail('Type END to confirm.');
    save_settings(['license_key' => '', 'license_ended' => true]);
    audit('license_end', '', 'Subscription ended on this website', null, 1);
    out(['ok' => true]);

// ================= Orders: kitchen, POS, counter =================
case 'orders':
    require_staff('kitchen');
    $rows = q("SELECT * FROM pb_orders WHERE (paid = 0 AND status != 'cancelled') OR day = ? ORDER BY id DESC LIMIT 300", [date('Y-m-d')])->fetchAll();
    out(array_map('staff_order', $rows));

case 'order_get':
    require_staff('kitchen');
    out(staff_order(order_or_404((int)($_GET['id'] ?? 0))));

case 'order_status':   // move one kitchen ticket (KOT), or every ticket when no KOT is given
    require_staff('kitchen');
    $st = (string)($b['status'] ?? '');
    if (!isset(PB_KOT_RANK[$st])) fail('Invalid status');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['status'] === 'cancelled') fail('This order was cancelled.', 409);
    $map = kot_map($o); $k = isset($b['kot']) ? (string)(int)$b['kot'] : null;
    if ($k !== null && !isset($map[$k])) fail('Ticket not found', 404);
    foreach ($map as $n => &$v) if ($k === null || (string)$n === $k) $v['s'] = $st; unset($v);
    save_kots((int)$o['id'], $map);
    out(['ok' => true]);

case 'pos_order':   // staff billing: new order, or add a new KOT to the table's running bill
    $u = require_staff('waiter');
    $canDiscount = in_array('counter', PB_ROLES[$u['role']] ?? [], true);
    $cref = isset($b['client_ref']) ? substr(preg_replace('/[^A-Za-z0-9_-]/', '', (string)$b['client_ref']), 0, 64) : '';
    if ($cref !== '' && ($dup = q('SELECT * FROM pb_orders WHERE client_ref = ?', [$cref])->fetch())) out(staff_order($dup) + ['duplicate' => true]);   // an offline bill synced twice
    $offline = $cref !== '' && !empty($b['offline_at']);
    $kind = in_array($b['kind'] ?? '', ['quick', 'dine_in', 'takeaway', 'delivery', 'online'], true) ? $b['kind'] : 'dine_in';
    $platform = null;
    if ($kind === 'quick' && empty($b['order_id']) && !can_quick($u)) fail('Quick billing is switched off for your role. Ask the owner (Setup → Billing).', 403);
    if ($kind === 'online' && empty($b['order_id'])) {   // an order from Swiggy, Zomato …: typed in from the partner app or tablet
        if (!feature('online_orders')) fail('Online orders are switched off.', 403);
        $names = array_column(aggregators(), 'name'); $platform = (string)($b['platform'] ?? '');
        if (!in_array($platform, $names, true)) fail('Choose the platform: ' . implode(', ', $names));
    }   // quick: counter sale, straight to the bill (no KOT)
    $label = mb_substr(trim((string)($b['table'] ?? '')), 0, 40);
    if ($kind === 'dine_in' && $label === '') fail('Choose a table.');
    $pdo = db(); $pdo->beginTransaction();
    $newGroup = $kind === 'dine_in' && !empty($b['new_group']);
    $existing = !empty($b['order_id']) ? order_or_404((int)$b['order_id']) : ($kind === 'dine_in' && !$newGroup ? open_order_for($label) : null);
    if ($existing) {
        if ($existing['paid'] || $existing['status'] === 'cancelled') fail('That bill is already closed.', 409);
        $o = append_lines($existing, (array)($b['items'] ?? []), (int)$u['id']);
    } else {
        [$lines, $subtotal] = price_lines((array)($b['items'] ?? []), 1, false, $offline);
        $gstRate = $canDiscount && isset($b['gst_rate']) && $b['gst_rate'] !== '' && $b['gst_rate'] !== null ? max(0, min(40, (float)$b['gst_rate'])) : null;
        [$sub, $tax, $total, $disc] = bill($subtotal, $canDiscount ? (float)($b['discount'] ?? 0) : 0, $lines, $gstRate);
        if ($disc > 0) disc_check($u, $sub, $disc, $b, 'New bill');
        [$day, $num] = next_number();
        $key = token(16);
        q('INSERT INTO pb_orders (day, number, okey, table_label, kind, customer, phone, items, note, sub, tax, total, discount, source, staff_id, kots, party, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [$day, $num, $key, $kind === 'dine_in' ? $label : ($kind === 'delivery' ? 'Delivery' : ($kind === 'quick' ? 'Quick' : ($kind === 'online' ? $platform : 'Takeaway'))), $kind, mb_substr(trim((string)($b['customer'] ?? '')), 0, 80),
           clean_phone((string)($b['phone'] ?? '')), json_encode($lines, JSON_UNESCAPED_UNICODE), mb_substr(trim((string)($b['note'] ?? '')), 0, 200), $sub, $tax, $total, $disc, 'pos', $u['id'], first_kots((int)$u['id']), $newGroup ? next_party($label) : 1, now(), now()]);
        deduct_stock($lines);
        $nid = (int)q('SELECT id FROM pb_orders WHERE okey = ?', [$key])->fetchColumn();
        if ($cref !== '') q('UPDATE pb_orders SET client_ref = ?, source = ? WHERE id = ?', [$cref, $offline ? 'offline' : 'pos', $nid]);
        if ($platform) q('UPDATE pb_orders SET platform = ?, ext_ref = ?, source = ? WHERE id = ?', [$platform, mb_substr(trim((string)($b['ext_ref'] ?? '')), 0, 40) ?: null, strtolower($platform), $nid]);
        if ($gstRate !== null) q('UPDATE pb_orders SET gst_rate = ? WHERE id = ?', [$gstRate, $nid]);
        if ($kind === 'quick') q("UPDATE pb_orders SET status = 'served', kots = ? WHERE id = ?", [json_encode(['1' => ['s' => 'served', 't' => time()]]), $nid]);   // nothing for the kitchen
        [$pa, $pl] = parcel_input($b);   // the parcel amount / description typed on this bill
        if ($pa !== null || $pl !== null) q('UPDATE pb_orders SET parcel_amt = ?, parcel_label = ? WHERE id = ?', [$pa, $pl, $nid]);
        retotal($nid);
        $o = order_or_404($nid);
    }
    if ($kind === 'dine_in') q('UPDATE pb_tables SET dirty_at = NULL WHERE label = ?', [$o['table_label']]);
    $pdo->commit();
    out(staff_order($o), 201);

case 'order_lines':  // change quantities / remove lines on an unpaid bill
    $u = require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This bill is already closed.', 409);
    $lines = json_decode($o['items'], true); $qtys = (array)($b['qtys'] ?? []); $keep = []; $removed = []; $voided = [];
    foreach ($lines as $i => $l) {
        $nq = array_key_exists($i, $qtys) ? max(0, min(50, (int)$qtys[$i])) : $l['qty'];
        if ($nq > $l['qty']) {
            $it = q('SELECT name, stock FROM pb_items WHERE id = ?', [$l['id']])->fetch();
            if ($it && settings()['stock_track'] && $it['stock'] !== null && (int)$it['stock'] < $nq - $l['qty']) fail("Only {$it['stock']} more × {$it['name']} in stock.", 409);
        }
        if ($nq !== $l['qty']) deduct_stock([['id' => $l['id'], 'qty' => abs($nq - $l['qty'])]], $nq < $l['qty'] ? 1 : -1);
        if ($nq < $l['qty']) { $removed[] = ($l['qty'] - $nq) . '× ' . $l['name']; $voided[] = ['id' => $l['id'], 'name' => $l['name'], 'qty' => $l['qty'] - $nq, 'price' => $l['price'], 'kot' => $l['kot'] ?? 1]; }
        if ($nq > 0) { $l['qty'] = $nq; $keep[] = $l; }
    }
    if (!$keep) fail('A bill needs at least one item. Cancel the order instead.');
    [$sub, $tax, $total, $disc] = bill(0, (float)$o['discount'], $keep, $o['gst_rate']);
    q('UPDATE pb_orders SET items = ?, sub = ?, tax = ?, total = ?, discount = ?, updated_at = ? WHERE id = ?', [json_encode($keep, JSON_UNESCAPED_UNICODE), $sub, $tax, $total, $disc, now(), $o['id']]);
    retotal((int)$o['id']);
    if ($removed) audit('items_removed', bill_ref($o), 'Removed ' . implode(', ', $removed) . ' from ' . $o['table_label'], round((float)$o['total'] - (float)order_or_404((int)$o['id'])['total'], 2), kot_sent($o) ? 1 : 0);
    $voided = $o['kind'] === 'quick' ? [] : $voided;   // a quick bill never went to the kitchen
    if ($voided) add_voids($o, $voided, $u);
    out(staff_order(order_or_404((int)$o['id'])) + ['voided' => $voided]);

case 'order_gst':   // GST for this one bill: null = normal (per dish), or a rate such as 0, 5, 12, 18
    require_staff('counter');
    if ($method !== 'POST') fail('POST only', 405);
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This bill is already closed.', 409);
    $r = $b['rate'] ?? null; $r = $r === null || $r === '' ? null : max(0, min(40, (float)$r));
    q('UPDATE pb_orders SET gst_rate = ?, updated_at = ? WHERE id = ?', [$r, now(), $o['id']]);
    audit('gst_changed', bill_ref($o), 'GST for this bill set to ' . ($r === null ? 'normal (per dish)' : $r . '%'), null, $r === 0.0 ? 1 : 0);
    retotal((int)$o['id']);
    out(staff_order(order_or_404((int)$o['id'])));

case 'order_parcel':   // type the parcel charge and its description for this bill (0 = none), or go back to the Setup amount (empty)
    $u = require_staff('counter');
    if ($method !== 'POST') fail('POST only', 405);
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This bill is already closed.', 409);
    [$pa, $pl] = parcel_input($b);
    q('UPDATE pb_orders SET parcel_amt = ?, parcel_label = ?, parcel_off = 0, updated_at = ? WHERE id = ?', [$pa, $pl, now(), $o['id']]);
    retotal((int)$o['id']);
    $after = (float)q('SELECT parcel FROM pb_orders WHERE id = ?', [$o['id']])->fetchColumn();
    if ($after + 0.009 < (float)$o['parcel']) audit('parcel_waived', bill_ref($o), 'Parcel charge on ' . $o['table_label'] . ' changed to ' . number_format($after, 2), round((float)$o['parcel'] - $after, 2), 0);
    out(staff_order(order_or_404((int)$o['id'])));

case 'bill_edit':   // change a paid bill afterwards: items, discount, parcel, customer, payment. Admin only, always logged.
    $u = require_staff('setup');   // admin (and developer) only
    if ($method !== 'POST') fail('POST only', 405);
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['status'] === 'cancelled') fail('A cancelled bill cannot be edited.', 409);
    if (!$o['paid']) fail('This bill is not paid yet: open it in POS to change it.', 409);
    $why = trim(mb_substr((string)($b['reason'] ?? ''), 0, 120)); if ($why === '') fail('Write why the bill is being changed.');
    $old = json_decode($o['items'], true) ?: [];
    $qtys = []; foreach ((array)($b['items'] ?? []) as $x) { $i = (int)($x['i'] ?? -1); if (isset($old[$i])) $qtys[$i] = max(0, min(50, (int)($x['qty'] ?? 0))); }
    $new = []; $back = []; $take = []; $chg = [];
    foreach ($old as $i => $l) {
        $q = $qtys[$i] ?? (int)$l['qty']; if (!empty($l['w'])) $q = min(1, $q);   // a weighed line is one weighing: keep it or remove it
        $d = $q - (int)$l['qty'];
        if ($d < 0) { $back[] = ['id' => $l['id'], 'qty' => -$d]; $chg[] = ($q ? "{$l['name']} {$l['qty']}→$q" : "removed {$l['qty']}× {$l['name']}"); }
        if ($d > 0) { $take[] = ['id' => $l['id'], 'qty' => $d]; $chg[] = "{$l['name']} {$l['qty']}→$q"; }
        if ($q > 0) { $l['qty'] = $q; $new[] = $l; }
    }
    if (!empty($b['add'])) {
        [$added] = price_lines((array)$b['add'], max(1, (int)$o['kot']));
        foreach ($added as $l) { $new[] = $l; $take[] = ['id' => $l['id'], 'qty' => $l['qty']]; $chg[] = "added {$l['qty']}× {$l['name']}"; }
    }
    if (!$new) fail('A bill needs at least one item.');
    [$pa, $pl] = parcel_input($b);
    $parcel = array_key_exists('parcel_amt', $b) ? ($pa ?? 0.0) : (float)$o['parcel'];
    $plabel = array_key_exists('parcel_label', $b) ? $pl : ($o['parcel_label'] ?? null);
    if (abs($parcel - (float)$o['parcel']) > 0.009) $chg[] = 'parcel ' . number_format((float)$o['parcel'], 2) . '→' . number_format($parcel, 2);
    $disc = isset($b['discount']) ? max(0, (float)$b['discount']) : (float)$o['discount'];
    [$sub, $tax, $total, $disc, $gstBy] = bill(0, $disc, bill_lines(['parcel' => $parcel, 'parcel_label' => $plabel], $new), $o['gst_rate']);
    if ($disc > (float)$o['discount'] + 0.009) disc_check($u, $sub, $disc, $b, bill_ref($o));
    if (abs($disc - (float)$o['discount']) > 0.009) $chg[] = 'discount ' . number_format((float)$o['discount'], 2) . '→' . number_format($disc, 2);
    $ph = isset($b['phone']) ? clean_phone((string)$b['phone']) : (string)$o['phone'];
    $nm = isset($b['customer']) ? trim(mb_substr((string)$b['customer'], 0, 80)) : (string)$o['customer'];
    // payments: they must cover the new total; change handed back comes off cash first
    $methods = bill_methods($o); $pays = [];
    foreach ((array)($b['payments'] ?? []) as $p) {
        $m = (string)($p['method'] ?? ''); $amt = round((float)($p['amount'] ?? 0), 2);
        if (!in_array($m, $methods, true)) fail('Payment method must be one of: ' . implode(', ', $methods));
        if ($amt > 0) $pays[] = ['method' => $m, 'amount' => $amt];
    }
    $paid = array_sum(array_column($pays, 'amount'));
    if ($paid + 0.009 < $total) fail('Payments (' . number_format($paid, 2) . ') are less than the new bill total (' . number_format($total, 2) . ').');
    $change = round($paid - $total, 2);
    if ($change > 0) {
        $ord = array_merge(array_keys(array_filter($pays, fn($p) => $p['method'] === 'Cash')), array_reverse(array_keys($pays)));
        foreach (array_unique($ord) as $i) { if ($change <= 0) break; $cut = min($change, $pays[$i]['amount']); $pays[$i]['amount'] = round($pays[$i]['amount'] - $cut, 2); $change = round($change - $cut, 2); }
        $pays = array_values(array_filter($pays, fn($p) => $p['amount'] > 0));
    }
    $oldPays = $o['payments'] ? (json_decode($o['payments'], true) ?: []) : [];
    $credOf = fn($ps) => round(array_sum(array_map(fn($p) => ($p['method'] ?? '') === 'Credit' ? (float)$p['amount'] : 0, $ps)), 2);
    $oldCr = $credOf($oldPays); $newCr = $credOf($pays);
    if ($newCr > 0 && ($ph === '' || $nm === '')) fail('Credit (Khata) needs the customer\'s name and phone number.');
    $methodLabel = count(array_unique(array_column($pays, 'method'))) > 1 ? 'Split' : ($pays[0]['method'] ?? '');
    $sig = fn($ps) => implode(',', array_map(fn($p) => $p['method'] . ':' . number_format((float)$p['amount'], 2, '.', ''), $ps));
    if ($sig($oldPays) !== $sig($pays)) $chg[] = 'payment ' . ($o['method'] ?: '-') . '→' . $methodLabel;
    if ($ph !== (string)$o['phone'] || $nm !== (string)$o['customer']) $chg[] = 'customer';
    if (!$chg) fail('Nothing was changed.');
    $oldTotal = (float)$o['total'];
    $pdo = db(); $pdo->beginTransaction();
    q('UPDATE pb_orders SET items = ?, sub = ?, tax = ?, total = ?, discount = ?, gst_info = ?, parcel = ?, parcel_amt = ?, parcel_label = ?, customer = ?, phone = ?, payments = ?, method = ?, edited_at = ?, updated_at = ? WHERE id = ?',
      [json_encode($new, JSON_UNESCAPED_UNICODE), $sub, $tax, $total, $disc, json_encode((object)$gstBy), $parcel, $parcel, $plabel, $nm, $ph, json_encode($pays), $methodLabel, now(), now(), $o['id']]);
    if ($take) deduct_stock($take);
    if ($back) deduct_stock($back, 1);
    // customer's Khata and spend follow the change
    $kh = function (string $phone, float $amt, string $note) use ($o, $u) {
        if ($phone === '' || abs($amt) < 0.005) return;
        q('INSERT INTO pb_customers (phone, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE phone = phone', [$phone, '']);
        q('UPDATE pb_customers SET due = due + ? WHERE phone = ?', [$amt, $phone]);
        q('INSERT INTO pb_khata (phone, order_id, amount, method, note, staff_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)', [$phone, $o['id'], $amt, 'Credit', bill_ref($o) . ' edited', $u['id'], now()]);
    };
    if ($ph === (string)$o['phone']) $kh($ph, $newCr - $oldCr, '');
    else { $kh((string)$o['phone'], -$oldCr, ''); $kh($ph, $newCr, ''); if ($ph !== '' && $nm !== '') q('UPDATE pb_customers SET name = IF(name = \'\', ?, name) WHERE phone = ?', [$nm, $ph]); }
    if ($ph !== '' && $ph === (string)$o['phone']) q('UPDATE pb_customers SET spent = GREATEST(0, spent + ?) WHERE phone = ?', [round($total - $oldTotal, 2), $ph]);
    elseif ($ph !== (string)$o['phone']) { if ((string)$o['phone'] !== '') q('UPDATE pb_customers SET spent = GREATEST(0, spent - ?), visits = GREATEST(0, visits - 1) WHERE phone = ?', [$oldTotal, $o['phone']]); credit_customer($ph, $nm, $total); }
    $pdo->commit();
    audit('bill_edited', bill_ref($o), 'Paid bill changed: ' . number_format($oldTotal, 2) . ' → ' . number_format($total, 2) . ' · ' . implode('; ', $chg) . ' · Reason: ' . $why, round($total - $oldTotal, 2), 1);
    out(['ok' => true, 'old_total' => $oldTotal, 'change' => round(max(0, $paid - $total), 2), 'order' => staff_order(order_or_404((int)$o['id']))]);

case 'order_customer':
    require_staff('waiter');
    $o = order_or_404((int)($b['id'] ?? 0));
    q('UPDATE pb_orders SET customer = ?, phone = ?, updated_at = ? WHERE id = ?', [mb_substr(trim((string)($b['customer'] ?? '')), 0, 80), clean_phone((string)($b['phone'] ?? '')), now(), $o['id']]);
    out(staff_order(order_or_404((int)$o['id'])));

case 'pay':  // settle a bill: optional discount, one or more payments (split bill)
    $o = order_or_404((int)($b['id'] ?? 0));
    $u = staff();   // a quick bill can be settled by any role allowed quick billing; everything else needs the counter
    $u = $u && $o['kind'] === 'quick' && can_quick($u) && !in_array('counter', PB_ROLES[$u['role']] ?? [], true) ? require_staff('waiter') : require_staff('counter');
    if ($o['paid'] || $o['status'] === 'cancelled') fail('This order is already closed.', 409);
    $disc = isset($b['discount']) ? (float)$b['discount'] : (float)$o['discount'];
    [$sub, $tax, $total, $disc, $gstBy] = bill((float)$o['sub'], $disc, bill_lines($o), $o['gst_rate']);
    if ($disc > (float)$o['discount'] + 0.009) disc_check($u, $sub, $disc, $b, bill_ref($o));
    $pays = [];
    $in = isset($b['payments']) ? (array)$b['payments'] : [['method' => (string)($b['method'] ?? ''), 'amount' => $total]];
    $methods = bill_methods($o);
    foreach ($in as $p) {
        $m = (string)($p['method'] ?? ''); $amt = round((float)($p['amount'] ?? 0), 2);
        if (!in_array($m, $methods, true)) fail('Payment method must be one of: ' . implode(', ', $methods));
        $who = mb_substr(trim((string)($p['person'] ?? '')), 0, 24);
        if ($amt > 0) $pays[] = ['method' => $m, 'amount' => $amt] + ($who !== '' ? ['person' => $who] : []);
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
    $credit = round(array_sum(array_map(fn($p) => $p['method'] === 'Credit' ? $p['amount'] : 0, $pays)), 2);
    if ($credit > 0) {   // on the customer's Khata: we must know who
        $cu = is_array($b['customer'] ?? null) ? $b['customer'] : [];
        $ph = clean_phone((string)($cu['phone'] ?? '')) ?: (string)$o['phone']; $nm = trim(mb_substr((string)($cu['name'] ?? ''), 0, 80)) ?: (string)$o['customer'];
        if ($ph === '') fail('Credit (Khata) needs the customer\'s phone number.');
        if ($nm === '') fail('Credit (Khata) needs the customer\'s name.');
        q('UPDATE pb_orders SET phone = ?, customer = ? WHERE id = ?', [$ph, $nm, $o['id']]); $o['phone'] = $ph; $o['customer'] = $nm;
    }
    // dine-in guests have eaten when they pay; takeaway / delivery paid up front still has to be cooked
    $map = kot_map($o); if ($o['kind'] === 'dine_in') { foreach ($map as &$v) $v['s'] = 'served'; unset($v); }
    $pdo = db(); $pdo->beginTransaction();
    q("UPDATE pb_orders SET paid = 1, method = ?, payments = ?, discount = ?, tax = ?, total = ?, gst_info = ?, paid_at = ?, status = ?, kots = ?, bill_requested = 0, waiter_called = 0, updated_at = ? WHERE id = ? AND paid = 0",
      [$methodLabel, json_encode($pays), $disc, $tax, $total, json_encode((object)$gstBy), now(), kot_status($map), json_encode($map), now(), $o['id']]);
    assign_invoice((int)$o['id']);   // the tax invoice number: next in this financial year
    $pdo->commit();
    if ($credit > 0) {
        q('INSERT INTO pb_customers (phone, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = IF(name = \'\', VALUES(name), name)', [$o['phone'], $o['customer']]);
        q('UPDATE pb_customers SET due = due + ? WHERE phone = ?', [$credit, $o['phone']]);
        q('INSERT INTO pb_khata (phone, order_id, amount, method, note, staff_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)', [$o['phone'], $o['id'], $credit, 'Credit', bill_ref($o), $u['id'], now()]);
        audit('khata_credit', bill_ref($o), "On credit for {$o['customer']} ({$o['phone']})", $credit);
    }
    if (!empty($b['offline_at'])) audit('offline_bill', bill_ref($o), 'Bill taken while the server was offline (' . mb_substr((string)$b['offline_at'], 0, 30) . '), synced now', $total);
    credit_customer($o['phone'] ?? '', $o['customer'] ?? '', $total);
    if ($disc > 0) { $pct = (float)$o['sub'] > 0 ? round($disc / (float)$o['sub'] * 100) : 0;
        audit('discount', bill_ref($o), "Discount of {$pct}% on {$o['table_label']}, bill " . number_format($total, 2), $disc, $pct >= (int)(settings()['audit_disc_pct'] ?? 20) ? 1 : 0); }
    // the guests have left: the table shows "needs cleaning" until a waiter marks it clean
    if ($o['kind'] === 'dine_in') {
        $others = count(open_orders_for($o['table_label']));   // another group still sitting there?
        q('UPDATE pb_tables SET call_at = NULL, bill_at = NULL, ack_at = NULL, dirty_at = ? WHERE label = ?', [feature('cleaning') && !$others ? time() : null, $o['table_label']]);
    }
    out(['ok' => true, 'change' => round(max(0, $paid - $total), 2), 'order' => staff_order(order_or_404((int)$o['id']))]);

case 'cancel':
    $u = require_staff('counter');
    $o = order_or_404((int)($b['id'] ?? 0));
    if ($o['paid']) fail('Paid orders cannot be cancelled here.', 409);
    if ($o['status'] !== 'cancelled') deduct_stock(json_decode($o['items'], true), 1);
    q("UPDATE pb_orders SET status = 'cancelled', updated_at = ? WHERE id = ?", [now(), $o['id']]);
    if ($o['status'] !== 'cancelled') audit('bill_cancelled', bill_ref($o), 'Cancelled ' . $o['table_label'] . ' · ' . implode(', ', array_map(fn($l) => $l['qty'] . '× ' . $l['name'], json_decode($o['items'], true) ?: [])), (float)$o['total'], kot_sent($o) ? 1 : 0);
    $voided = $o['status'] === 'cancelled' || $o['kind'] === 'quick' ? [] : array_map(fn($l) => ['id' => $l['id'], 'name' => $l['name'], 'qty' => $l['qty'], 'price' => $l['price'], 'kot' => $l['kot'] ?? 1], json_decode($o['items'], true) ?: []);
    if ($voided) add_voids($o, $voided, $u, true);
    out(['ok' => true, 'voided' => $voided, 'order' => staff_order(order_or_404((int)$o['id']))]);

case 'waiter_done':
    require_staff('waiter');
    q('UPDATE pb_orders SET waiter_called = 0, updated_at = ? WHERE id = ?', [now(), (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'floor':
    require_staff('waiter');
    $tables = q("SELECT t.id, t.label, t.call_at, t.bill_at, t.dirty_at, t.floor_id, MAX(c.seen) AS cube_seen FROM pb_tables t LEFT JOIN pb_cubes c ON c.table_id = t.id
                 LEFT JOIN pb_floors f ON f.id = t.floor_id
                 WHERE t.active = 1 AND t.kind = 'table' GROUP BY t.id, t.label, t.call_at, t.bill_at, t.dirty_at, t.floor_id, t.sort, f.sort ORDER BY f.sort, t.sort, t.id")->fetchAll();
    $open = q("SELECT * FROM pb_orders WHERE paid = 0 AND status != 'cancelled' AND kind = 'dine_in' ORDER BY id")->fetchAll();
    $byT = []; $allT = []; foreach ($open as $o) { $byT[$o['table_label']] = staff_order($o); $allT[$o['table_label']][] = staff_order($o); }
    $pend = array_column(q("SELECT table_label, COUNT(*) n FROM pb_qr_orders WHERE status = 'pending' GROUP BY table_label")->fetchAll(), 'n', 'table_label');
    $resv = []; foreach (q("SELECT * FROM pb_reservations WHERE status = 'booked' AND table_label IS NOT NULL AND at >= ? AND at < ? ORDER BY at", [date('Y-m-d H:i:s', time() - 1800), date('Y-m-d H:i:s', time() + 3 * 3600)])->fetchAll() as $r)
        $resv[$r['table_label']] = $resv[$r['table_label']] ?? ['id' => (int)$r['id'], 'name' => $r['name'], 'people' => (int)$r['people'], 'at' => $r['at'], 'phone' => $r['phone']];
    out(['tables' => array_map(fn($t) => ['label' => $t['label'], 'order' => $byT[$t['label']] ?? null, 'call' => (bool)$t['call_at'], 'bill' => (bool)$t['bill_at'],
            'orders' => $allT[$t['label']] ?? [], 'resv' => $resv[$t['label']] ?? null,
            'dirty' => (bool)$t['dirty_at'] && !isset($byT[$t['label']]), 'pending' => (int)($pend[$t['label']] ?? 0), 'floor' => $t['floor_id'] ? (int)$t['floor_id'] : null,
            'cube' => $t['cube_seen'] !== null ? (time() - (int)$t['cube_seen'] < 60 ? 'online' : 'offline') : null], $tables),
         'floors' => floors_list(),
         'others' => array_map('staff_order', q("SELECT * FROM pb_orders WHERE kind != 'dine_in' AND status != 'cancelled' AND (paid = 0 OR (day = ? AND status != 'served')) ORDER BY id", [date('Y-m-d')])->fetchAll())]);

case 'table_clean':   // the table has been cleaned after the guests left
    require_staff('waiter');
    q('UPDATE pb_tables SET dirty_at = NULL WHERE label = ?', [(string)($b['table'] ?? '')]);
    out(['ok' => true]);

case 'qr_orders':   // "Table orders": guest QR orders waiting for a waiter, plus today's decided ones
    require_staff('waiter');
    $pending = q("SELECT * FROM pb_qr_orders WHERE status = 'pending' ORDER BY id")->fetchAll();
    $done = q("SELECT * FROM pb_qr_orders WHERE status != 'pending' AND created_at >= ? ORDER BY id DESC LIMIT 40", [gmdate('Y-m-d H:i:s', strtotime('today'))])->fetchAll();
    out(['pending' => array_map('staff_qr', $pending), 'done' => array_map('staff_qr', $done)]);

case 'qr_decide':   // waiter confirms (→ kitchen + bill) or rejects a guest QR order
    $u = require_staff('waiter');
    if ($method !== 'POST') fail('POST only', 405);
    $id = (int)($b['id'] ?? 0);
    if (!empty($b['accept'])) { [$qo, $o] = accept_qr($id, (int)$u['id'], $b['target'] ?? null); out(['ok' => true, 'order' => staff_order(order_or_404((int)$o['id'])), 'kot' => (int)$qo['kot']]); }
    $n = q("UPDATE pb_qr_orders SET status = 'rejected', reason = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'",
           [mb_substr(trim((string)($b['reason'] ?? '')), 0, 120), $u['id'], now(), $id])->rowCount();
    if (!$n) fail('This order was already handled.', 409);
    $qo = q('SELECT table_label, total FROM pb_qr_orders WHERE id = ?', [$id])->fetch();
    audit('qr_rejected', 'QR order #' . $id, 'Rejected on ' . ($qo['table_label'] ?? '') . (trim((string)($b['reason'] ?? '')) !== '' ? ': ' . trim((string)$b['reason']) : ''), (float)($qo['total'] ?? 0));
    out(['ok' => true]);

case 'table_ack':   // staff saw a cube / phone request on this table: clear it and blink the cube blue
    require_staff('waiter');
    $t = q('SELECT * FROM pb_tables WHERE label = ? AND active = 1', [(string)($b['table'] ?? '')])->fetch();
    if (!$t) fail('Table not found', 404);
    $billToo = !empty($b['bill']) || !open_order_for($t['label']);   // no bill open: nothing to bring, so clear a bill request too
    q('UPDATE pb_tables SET call_at = NULL' . ($billToo ? ', bill_at = NULL' : '') . ', ack_at = ? WHERE id = ?', [time(), $t['id']]);
    if ($o = open_order_for($t['label'])) q('UPDATE pb_orders SET waiter_called = 0, updated_at = ? WHERE id = ?', [now(), $o['id']]);
    out(['ok' => true]);

case 'calls':   // waiting requests, for the menu badge and chime
    require_staff('kitchen');
    out(['calls' => (int)q("SELECT COUNT(*) FROM pb_tables WHERE active = 1 AND (call_at IS NOT NULL OR bill_at IS NOT NULL)")->fetchColumn()
        + (int)q("SELECT COUNT(*) FROM pb_orders o WHERE paid = 0 AND status != 'cancelled' AND (waiter_called = 1 OR bill_requested = 1)
                  AND NOT EXISTS (SELECT 1 FROM pb_tables t WHERE t.label = o.table_label AND t.active = 1 AND (t.call_at IS NOT NULL OR t.bill_at IS NOT NULL))")->fetchColumn(),
        'qr' => (int)q("SELECT COUNT(*) FROM pb_qr_orders WHERE status = 'pending'")->fetchColumn()]);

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
    if (!empty($_GET['open'])) { $sql = "SELECT * FROM pb_orders WHERE paid = 0 AND status != 'cancelled'"; $p = []; }   // pending bills, any day
    $qtext = trim((string)($_GET['q'] ?? ''));
    if ($qtext !== '') { $dg = preg_replace('/\D/', '', $qtext); $sql .= ' AND (number = ? OR phone LIKE ? OR customer LIKE ? OR table_label = ? OR inv_no = ? OR inv_no LIKE ?)'; array_push($p, (int)$qtext, strlen($dg) >= 4 ? "%$dg%" : '-', "%$qtext%", $qtext, $qtext, '%/' . str_pad(ltrim($dg, '0') ?: '-', 5, '0', STR_PAD_LEFT)); }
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
         'tables' => (function () {
             $ts = q("SELECT label, dirty_at FROM pb_tables WHERE active = 1 AND kind = 'table'")->fetchAll();
             $busy = array_flip(array_column(q("SELECT DISTINCT table_label FROM pb_orders WHERE paid = 0 AND status != 'cancelled' AND kind = 'dine_in'")->fetchAll(), 'table_label'));
             $occ = 0; $dirty = 0; foreach ($ts as $t) { if (isset($busy[$t['label']])) $occ++; elseif ($t['dirty_at']) $dirty++; }
             return ['total' => count($ts), 'occupied' => $occ, 'cleaning' => $dirty, 'free' => count($ts) - $occ - $dirty];
         })(),
         'qr_pending' => (int)q("SELECT COUNT(*) FROM pb_qr_orders WHERE status = 'pending'")->fetchColumn(),
         'low_stock' => array_map('item_row', q('SELECT * FROM pb_items WHERE stock IS NOT NULL AND stock <= low_stock ORDER BY stock LIMIT 8')->fetchAll()),
         'low_ing' => in_array('menu', PB_ROLES[staff()['role']] ?? [], true) ? array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'unit' => $r['unit'], 'stock' => (float)$r['stock']],
             q('SELECT id, name, unit, stock FROM pb_ingredients WHERE active = 1 AND stock <= low ORDER BY stock / GREATEST(low, 0.001) LIMIT 8')->fetchAll()) : [],
         'on_shift' => (int)q('SELECT COUNT(*) FROM pb_shifts WHERE out_at IS NULL AND in_at > ?', [gmdate('Y-m-d H:i:s', time() - 14 * 3600)])->fetchColumn(),
         'flags' => in_array('setup', PB_ROLES[staff()['role']] ?? [], true) ? (int)q('SELECT COUNT(*) FROM pb_audit WHERE flag = 1 AND at >= ?', [gmdate('Y-m-d H:i:s', strtotime('today'))])->fetchColumn() : 0]);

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
    $by = ['day' => [], 'item' => [], 'cat' => [], 'method' => [], 'hour' => array_fill(0, 24, 0), 'kind' => [], 'source' => [], 'platform' => []];
    $comm = array_column(aggregators(), 'commission', 'name');
    $heat = array_fill(0, 7, array_fill(0, 24, 0));   // bills by weekday (Mon = 0) and hour
    $dc = dish_costs(); $foodCost = 0.0; $costed = 0.0;
    foreach ($paid as $o) {
        $by['day'][$o['day']] = ($by['day'][$o['day']] ?? 0) + (float)$o['total'];
        $by['kind'][$o['kind']] = ($by['kind'][$o['kind']] ?? 0) + (float)$o['total'];
        $by['source'][$o['source']] = ($by['source'][$o['source']] ?? 0) + (float)$o['total'];
        if (!empty($o['platform'])) { $pl = &$by['platform'][$o['platform']]; $pl = ['orders' => ($pl['orders'] ?? 0) + 1, 'sales' => round(($pl['sales'] ?? 0) + (float)$o['total'], 2)];
            $pl['commission'] = round($pl['sales'] * (float)($comm[$o['platform']] ?? 0) / 100, 2); $pl['net'] = round($pl['sales'] - $pl['commission'], 2); unset($pl); }
        $by['hour'][(int)date('G', strtotime($o['created_at'] . ' UTC'))] += (float)$o['total'];
        $ts = strtotime($o['created_at'] . ' UTC'); $heat[(int)date('N', $ts) - 1][(int)date('G', $ts)]++;
        foreach (payments_of($o) as $p) $by['method'][$p['method']] = ($by['method'][$p['method']] ?? 0) + (float)$p['amount'];
        foreach (json_decode($o['items'], true) as $l) {
            $k = $l['name']; $by['item'][$k] = ['qty' => ($by['item'][$k]['qty'] ?? 0) + $l['qty'], 'sales' => ($by['item'][$k]['sales'] ?? 0) + $l['qty'] * $l['price']];
            $c = $cats[$l['id']] ?? 'Other'; $by['cat'][$c] = ($by['cat'][$c] ?? 0) + $l['qty'] * $l['price'];
            if (isset($dc[$l['id']])) { $foodCost += $dc[$l['id']] * $l['qty']; $costed += $l['qty'] * $l['price']; $by['item'][$k]['cost'] = round(($by['item'][$k]['cost'] ?? 0) + $dc[$l['id']] * $l['qty'], 2); }
        }
    }
    uasort($by['item'], fn($x, $y) => $y['sales'] <=> $x['sales']); arsort($by['cat']); arsort($by['method']); ksort($by['day']);
    $sumf = fn($k) => round(array_sum(array_map(fn($o) => (float)$o[$k], $paid)), 2);
    out(['from' => $from, 'to' => $to, 'orders' => count($paid), 'gross' => $sumf('total'), 'sub' => $sumf('sub'), 'discount' => $sumf('discount'), 'tax' => $sumf('tax'),
         'avg' => $paid ? round($sumf('total') / count($paid), 2) : 0, 'cancelled' => count(array_filter($rows, fn($o) => $o['status'] === 'cancelled')),
         'cancelled_value' => round(array_sum(array_map(fn($o) => $o['status'] === 'cancelled' ? (float)$o['total'] : 0, $rows)), 2), 'by' => $by,
         // recipe costing: food cost of dishes that have a recipe, and the share of sales that is covered
         'food_cost' => round($foodCost, 2), 'costed_sales' => round($costed, 2), 'heat' => $heat,
         'khata' => ['given' => round((float)q("SELECT COALESCE(SUM(amount), 0) FROM pb_khata WHERE amount > 0 AND at >= ? AND at < ?", [gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"))])->fetchColumn(), 2),
                     'received' => round(-(float)q("SELECT COALESCE(SUM(amount), 0) FROM pb_khata WHERE amount < 0 AND at >= ? AND at < ?", [gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"))])->fetchColumn(), 2),
                     'outstanding' => round((float)q('SELECT COALESCE(SUM(due), 0) FROM pb_customers')->fetchColumn(), 2)],
         'purchases' => round((float)q('SELECT COALESCE(SUM(total), 0) FROM pb_purchases WHERE day BETWEEN ? AND ?', [$from, $to])->fetchColumn(), 2),
         'waste' => round((float)q("SELECT COALESCE(SUM(cost), 0) FROM pb_stock_moves WHERE kind = 'waste' AND at >= ? AND at < ?", [gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"))])->fetchColumn(), 2)]);

// ================= Staff attendance: clock in / out with a PIN =================
case 'clock':   // any signed-in café device: the PIN says who it is; it opens or closes their shift
    require_staff('kitchen');
    if ($method !== 'POST') fail('POST only', 405);
    $kIp = 'clock:' . ($_SERVER['REMOTE_ADDR'] ?? '');
    if (attempts($kIp, 900) >= 10) fail('Too many wrong PINs. Wait 15 minutes, or ask the owner.', 429);
    $pin = preg_replace('/\s/', '', (string)($b['pin'] ?? ''));
    $who = null;
    if (preg_match('/^\d{4,6}$/', $pin))
        foreach (q('SELECT id, name, role, pin_hash FROM pb_staff WHERE active = 1 AND pin_hash IS NOT NULL')->fetchAll() as $s)
            if (password_verify($pin, $s['pin_hash'])) { $who = $s; break; }
    if (!$who) { record_attempt($kIp); fail('Wrong PIN. Try again.', 403); }
    clear_attempts($kIp);
    $open = q('SELECT * FROM pb_shifts WHERE staff_id = ? AND out_at IS NULL ORDER BY id DESC LIMIT 1', [$who['id']])->fetch();
    $g = clock_fence($b);   // geofence: only at the café (or on a trusted café device)
    if (!$g['ok']) {
        audit('clock_blocked', $who['name'], ($open ? 'Clock out' : 'Clock in') . ' refused: ' . $g['reason'], null, $g['dist'] !== null ? 1 : 0);   // flagged when they were clearly somewhere else
        fail($g['reason'], 403, ['geofence' => true]);
    }
    if ($open) {
        $mins = (time() - strtotime($open['in_at'] . ' UTC')) / 60;
        if ($mins < 1 && empty($b['force'])) fail("{$who['name']} clocked in less than a minute ago.", 409);
        q('UPDATE pb_shifts SET out_at = ?, out_dist = ? WHERE id = ?', [now(), $g['dist'], $open['id']]);
        out(['action' => 'out', 'name' => $who['name'], 'at' => now() . 'Z', 'minutes' => (int)round($mins), 'dist' => $g['dist']]);
    }
    q('INSERT INTO pb_shifts (staff_id, in_at, in_dist) VALUES (?, ?, ?)', [$who['id'], now(), $g['dist']]);
    out(['action' => 'in', 'name' => $who['name'], 'at' => now() . 'Z', 'dist' => $g['dist']]);

case 'clock_trust':   // owners: let this café PC clock staff in without GPS (desktops rarely know where they are)
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $devs = array_values((array)settings()['clock_devices']);
    if (count($devs) >= 20) fail('You can trust up to 20 devices. Remove an old one first.');
    $name = mb_substr(trim((string)($b['name'] ?? '')), 0, 40) ?: 'Café device';
    $tok = bin2hex(random_bytes(24));
    $devs[] = ['id' => bin2hex(random_bytes(4)), 'h' => hash('sha256', $tok), 'name' => $name, 'at' => date('Y-m-d H:i')];
    save_settings(['clock_devices' => $devs]);
    audit('clock_device_trusted', $name, 'This device can clock staff in without a location check', null, 1);
    out(['ok' => true, 'token' => $tok, 'id' => end($devs)['id']]);

case 'clock_untrust':
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $keep = []; $gone = null;
    foreach ((array)settings()['clock_devices'] as $d) { if (($d['id'] ?? '') === (string)($b['id'] ?? '')) $gone = $d; else $keep[] = $d; }
    if (!$gone) fail('That device is not on the list.', 404);
    save_settings(['clock_devices' => $keep]);
    audit('clock_device_removed', $gone['name'], 'No longer trusted for clock-in');
    out(['ok' => true]);

case 'on_shift':   // who is in right now
    require_staff('kitchen');
    out(array_map(fn($r) => ['id' => (int)$r['staff_id'], 'name' => $r['name'], 'role' => $r['role'], 'since' => $r['in_at'] . 'Z'],
        q('SELECT sh.staff_id, sh.in_at, s.name, s.role FROM pb_shifts sh JOIN pb_staff s ON s.id = sh.staff_id WHERE sh.out_at IS NULL AND sh.in_at > ? ORDER BY sh.in_at', [gmdate('Y-m-d H:i:s', time() - 14 * 3600)])->fetchAll()));   // older open shifts are "forgot to clock out", not on shift

case 'attendance':   // owners: hours per staff member, every shift, and forgotten clock-outs
    require_staff('setup');
    [$from, $to] = range_days();
    $a = gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")); $z = gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"));
    $rows = q('SELECT sh.*, s.name, s.role FROM pb_shifts sh JOIN pb_staff s ON s.id = sh.staff_id WHERE sh.in_at >= ? AND sh.in_at < ? ORDER BY sh.in_at DESC', [$a, $z])->fetchAll();
    $shifts = []; $per = [];
    foreach ($rows as $r) {
        $in = strtotime($r['in_at'] . ' UTC'); $outT = $r['out_at'] ? strtotime($r['out_at'] . ' UTC') : null;
        $mins = (int)round((($outT ?? time()) - $in) / 60);
        $forgot = !$outT && $mins > 14 * 60;   // still "in" after 14 hours: almost certainly forgot to clock out
        $shifts[] = ['id' => (int)$r['id'], 'staff_id' => (int)$r['staff_id'], 'name' => $r['name'], 'role' => $r['role'], 'in' => $r['in_at'] . 'Z', 'out' => $r['out_at'] ? $r['out_at'] . 'Z' : null,
                     'minutes' => $mins, 'open' => !$outT, 'forgot' => $forgot, 'edited' => (bool)$r['edited'],
                     'in_dist' => $r['in_dist'] === null ? null : (int)$r['in_dist'], 'out_dist' => $r['out_dist'] === null ? null : (int)$r['out_dist']];
        $p = &$per[(int)$r['staff_id']];
        $p ??= ['id' => (int)$r['staff_id'], 'name' => $r['name'], 'role' => $r['role'], 'minutes' => 0, 'shifts' => 0, 'days' => [], 'open' => false, 'forgot' => 0];
        if (!$forgot) $p['minutes'] += $mins;   // a forgotten clock-out doesn't count until the owner fixes it
        $p['shifts']++; $p['days'][date('Y-m-d', $in)] = 1; $p['open'] = $p['open'] || ($outT === null && !$forgot); $p['forgot'] += $forgot ? 1 : 0;
        unset($p);
    }
    $per = array_values(array_map(fn($p) => array_merge($p, ['days' => count($p['days'])]), $per));
    usort($per, fn($x, $y) => $y['minutes'] <=> $x['minutes']);
    if (!empty($_GET['csv'])) {
        header('Content-Type: text/csv; charset=utf-8'); header("Content-Disposition: attachment; filename=\"attendance-$from-to-$to.csv\"");
        $f = fopen('php://output', 'w'); fputcsv($f, ['Staff', 'Role', 'Date', 'In', 'Out', 'Hours', 'Note', 'Clock-in place', 'Clock-out place']);
        $place = fn($d) => $d === null ? '' : ($d < 0 ? 'Trusted café device' : "$d m from café");
        foreach (array_reverse($shifts) as $s) fputcsv($f, [$s['name'], $s['role'], date('Y-m-d', strtotime($s['in'])), date('H:i', strtotime($s['in'])), $s['out'] ? date('H:i', strtotime($s['out'])) : '',
            $s['forgot'] ? '' : round($s['minutes'] / 60, 2), $s['forgot'] ? 'Forgot to clock out' : ($s['open'] ? 'On shift' : ($s['edited'] ? 'Edited by owner' : '')), $place($s['in_dist']), $place($s['out_dist'])]);
        exit;
    }
    out(['from' => $from, 'to' => $to, 'staff' => $per, 'shifts' => $shifts,
         'people' => q("SELECT id, name, role, pin_hash IS NOT NULL AS has_pin FROM pb_staff WHERE active = 1 AND role != 'developer' ORDER BY name")->fetchAll()]);

case 'shift_save':   // owner adds a missed shift or fixes times (marked as edited, and logged)
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $sid = (int)($b['staff_id'] ?? 0);
    $st = q('SELECT name FROM pb_staff WHERE id = ?', [$sid])->fetchColumn(); if (!$st) fail('Choose a staff member.');
    $re = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/';   // ISO time from the browser (with its zone)
    if (!preg_match($re, (string)($b['in'] ?? ''))) fail('Enter the clock-in time.');
    $in = strtotime($b['in']); $outT = preg_match($re, (string)($b['out'] ?? '')) ? strtotime($b['out']) : null;
    if ($in > time() + 60) fail("Clock-in can't be in the future.");
    if ($outT !== null && ($outT <= $in || $outT - $in > 20 * 3600)) fail('Clock-out must be after clock-in, and a shift can be at most 20 hours.');
    $v = [$sid, gmdate('Y-m-d H:i:s', $in), $outT === null ? null : gmdate('Y-m-d H:i:s', $outT)];
    if (!empty($b['id'])) {
        $old = q('SELECT * FROM pb_shifts WHERE id = ?', [(int)$b['id']])->fetch(); if (!$old) fail('Shift not found', 404);
        q('UPDATE pb_shifts SET staff_id = ?, in_at = ?, out_at = ?, edited = 1 WHERE id = ?', [...$v, $old['id']]);
        audit('shift_edited', $st, 'Shift changed: ' . date('d M H:i', strtotime($old['in_at'] . ' UTC')) . '–' . ($old['out_at'] ? date('H:i', strtotime($old['out_at'] . ' UTC')) : 'open') . ' → ' . date('d M H:i', $in) . '–' . ($outT ? date('H:i', $outT) : 'open'), null, 1);
    } else {
        q('INSERT INTO pb_shifts (staff_id, in_at, out_at, edited) VALUES (?,?,?,1)', $v);
        audit('shift_added', $st, 'Shift added by hand: ' . date('d M H:i', $in) . '–' . ($outT ? date('H:i', $outT) : 'open'), null, 1);
    }
    out(['ok' => true]);

case 'shift_delete':
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $old = q('SELECT sh.*, s.name FROM pb_shifts sh JOIN pb_staff s ON s.id = sh.staff_id WHERE sh.id = ?', [(int)($b['id'] ?? 0)])->fetch(); if (!$old) fail('Shift not found', 404);
    q('DELETE FROM pb_shifts WHERE id = ?', [$old['id']]);
    audit('shift_deleted', $old['name'], 'Shift deleted: ' . date('d M H:i', strtotime($old['in_at'] . ' UTC')) . '–' . ($old['out_at'] ? date('H:i', strtotime($old['out_at'] . ' UTC')) : 'open'), null, 1);
    out(['ok' => true]);

// ================= Audit log, ingredients & recipes, suppliers & purchases =================
case 'logins':   // login history: admin and developer (an admin does not see developer sign-ins)
    $me = require_staff('setup');
    [$from, $to] = range_days();
    $w = ['l.at >= ?', 'l.at < ?']; $p = [gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"))];
    if ($me['role'] !== 'developer') $w[] = "(l.role IS NULL OR l.role != 'developer')";
    if (!empty($_GET['staff'])) { $w[] = 'l.staff_id = ?'; $p[] = (int)$_GET['staff']; }
    if (!empty($_GET['failed'])) $w[] = 'l.ok = 0';
    $rows = q('SELECT l.*, s.name FROM pb_logins l LEFT JOIN pb_staff s ON s.id = l.staff_id WHERE ' . implode(' AND ', $w) . ' ORDER BY l.id DESC LIMIT 1000', $p)->fetchAll();
    out(['from' => $from, 'to' => $to, 'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'at' => $r['at'] . 'Z', 'out_at' => $r['out_at'] ? $r['out_at'] . 'Z' : null, 'username' => $r['username'], 'name' => $r['name'] ?? '',
        'role' => $r['role'], 'ok' => (bool)$r['ok'], 'ip' => $r['ip'], 'ua' => $r['ua'], 'current' => (int)$r['id'] === (int)($_SESSION['lid'] ?? 0)], $rows),
        'staff' => q('SELECT id, name, role FROM pb_staff' . ($me['role'] === 'developer' ? '' : " WHERE role != 'developer'") . ' ORDER BY name')->fetchAll()]);

case 'audit':   // owners only: who did what
    require_staff('setup');
    [$from, $to] = range_days();
    $w = ['at >= ?', 'at < ?']; $p = [gmdate('Y-m-d H:i:s', strtotime("$from 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$to 00:00:00 +1 day"))];
    if (!empty($_GET['action'])) { $w[] = 'action = ?'; $p[] = (string)$_GET['action']; }
    if (!empty($_GET['staff'])) { $w[] = 'staff_id = ?'; $p[] = (int)$_GET['staff']; }
    if (!empty($_GET['flag'])) $w[] = 'flag = 1';
    $rows = q('SELECT * FROM pb_audit WHERE ' . implode(' AND ', $w) . ' ORDER BY id DESC LIMIT 1000', $p)->fetchAll();
    $sum = [];
    foreach ($rows as $r) { $k = $r['action']; $sum[$k] = ['n' => ($sum[$k]['n'] ?? 0) + 1, 'amount' => round(($sum[$k]['amount'] ?? 0) + (float)$r['amount'], 2)]; }
    out(['from' => $from, 'to' => $to, 'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'at' => $r['at'] . 'Z', 'staff' => $r['staff_name'], 'staff_id' => $r['staff_id'] === null ? null : (int)$r['staff_id'],
        'action' => $r['action'], 'ref' => $r['ref'], 'detail' => $r['detail'], 'amount' => $r['amount'] === null ? null : (float)$r['amount'], 'flag' => (bool)$r['flag']], $rows),
        'summary' => $sum, 'staff' => q('SELECT id, name, role FROM pb_staff ORDER BY name')->fetchAll(), 'disc_pct' => (int)(settings()['audit_disc_pct'] ?? 20)]);

case 'audit_settings':
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    save_settings(['audit_disc_pct' => max(1, min(100, (int)($b['disc_pct'] ?? 20)))]);
    out(['ok' => true]);

case 'ingredients':
    require_staff('menu');
    $used = array_column(q('SELECT ingredient_id, COUNT(*) n FROM pb_recipes GROUP BY ingredient_id')->fetchAll(), 'n', 'ingredient_id');
    $since = gmdate('Y-m-d H:i:s', time() - 7 * 86400);
    $week = array_column(q("SELECT ingredient_id, -SUM(qty) u FROM pb_stock_moves WHERE kind = 'sale' AND at >= ? GROUP BY ingredient_id", [$since])->fetchAll(), 'u', 'ingredient_id');
    out(array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'unit' => $r['unit'], 'stock' => (float)$r['stock'], 'low' => (float)$r['low'], 'cost' => (float)$r['cost'],
        'value' => round(max(0, (float)$r['stock']) * (float)$r['cost'], 2), 'dishes' => (int)($used[$r['id']] ?? 0), 'week_use' => round((float)($week[$r['id']] ?? 0), 3),
        'days_left' => ($week[$r['id']] ?? 0) > 0 ? round((float)$r['stock'] / ((float)$week[$r['id']] / 7), 1) : null], q('SELECT * FROM pb_ingredients WHERE active = 1 ORDER BY name')->fetchAll()));

case 'ingredient_save':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 60));
    if ($name === '') fail('Enter the ingredient name.');
    $unit = in_array($b['unit'] ?? '', ['g', 'kg', 'ml', 'L', 'pc'], true) ? $b['unit'] : 'g';
    $low = max(0, (float)($b['low'] ?? 0)); $cost = max(0, round((float)($b['cost'] ?? 0), 4));
    if (!empty($b['id'])) {
        q('UPDATE pb_ingredients SET name = ?, unit = ?, low = ?, cost = ? WHERE id = ?', [$name, $unit, $low, $cost, (int)$b['id']]); $id = (int)$b['id'];
    } else {
        if (q('SELECT id FROM pb_ingredients WHERE name = ? AND active = 1', [$name])->fetchColumn()) fail('An ingredient with this name already exists.');
        $st = (float)($b['stock'] ?? 0);
        q('INSERT INTO pb_ingredients (name, unit, stock, low, cost) VALUES (?,?,?,?,?)', [$name, $unit, $st, $low, $cost]); $id = (int)db()->lastInsertId();
        if ($st != 0) q("INSERT INTO pb_stock_moves (at, ingredient_id, qty, kind, note, staff_id) VALUES (?,?,?,'count','Opening stock',?)", [now(), $id, $st, staff()['id'] ?? null]);
    }
    out(['ok' => true, 'id' => $id]);

case 'ingredient_delete':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $id = (int)($b['id'] ?? 0);
    $n = (int)q('SELECT COUNT(*) FROM pb_recipes WHERE ingredient_id = ?', [$id])->fetchColumn();
    if ($n && empty($b['force'])) fail("$n dish recipe(s) use this ingredient. Remove it from those recipes first.", 409);
    q('DELETE FROM pb_recipes WHERE ingredient_id = ?', [$id]);
    q('UPDATE pb_ingredients SET active = 0 WHERE id = ?', [$id]);
    out(['ok' => true]);

case 'ingredient_move':   // waste, a stock count, or a manual correction
    $u = require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $ing = q('SELECT * FROM pb_ingredients WHERE id = ? AND active = 1', [(int)($b['id'] ?? 0)])->fetch();
    if (!$ing) fail('Ingredient not found', 404);
    $kind = in_array($b['kind'] ?? '', ['waste', 'count', 'adjust'], true) ? $b['kind'] : 'adjust';
    $note = mb_substr(trim((string)($b['note'] ?? '')), 0, 120);
    $q = (float)($b['qty'] ?? 0);
    $chg = $kind === 'count' ? round($q - (float)$ing['stock'], 3) : ($kind === 'waste' ? -abs($q) : $q);
    if ($kind !== 'count' && $q == 0) fail('Enter a quantity.');
    q('UPDATE pb_ingredients SET stock = stock + ? WHERE id = ?', [$chg, $ing['id']]);
    q('INSERT INTO pb_stock_moves (at, ingredient_id, qty, kind, note, cost, staff_id) VALUES (?,?,?,?,?,?,?)', [now(), $ing['id'], $chg, $kind, $note, round(abs($chg) * (float)$ing['cost'], 2), $u['id']]);
    $val = round(abs($chg) * (float)$ing['cost'], 2);
    if ($kind === 'waste') audit('waste', $ing['name'], 'Wasted ' . abs($chg) . ' ' . $ing['unit'] . ($note !== '' ? " · $note" : ''), $val, $val >= 500 ? 1 : 0);
    elseif ($chg != 0) audit('stock_' . $kind, $ing['name'], ($kind === 'count' ? 'Counted ' . $q . ' ' . $ing['unit'] . ' (system had ' . (float)$ing['stock'] . ')' : 'Changed by ' . $chg . ' ' . $ing['unit']) . ($note !== '' ? " · $note" : ''), $val, $chg < 0 && $val >= 500 ? 1 : 0);
    out(['ok' => true, 'change' => $chg]);

case 'ingredient_history':
    require_staff('menu');
    $id = (int)($_GET['id'] ?? 0);
    out(array_map(fn($r) => ['at' => $r['at'] . 'Z', 'qty' => (float)$r['qty'], 'kind' => $r['kind'], 'ref' => $r['ref'], 'note' => $r['note'], 'cost' => (float)$r['cost'], 'staff' => $r['sname']],
        q('SELECT m.*, s.name sname FROM pb_stock_moves m LEFT JOIN pb_staff s ON s.id = m.staff_id WHERE m.ingredient_id = ? ORDER BY m.id DESC LIMIT 200', [$id])->fetchAll()));

case 'recipes':   // every dish with its recipe, cost per portion and margin
    require_staff('menu');
    $rec = [];
    foreach (q('SELECT r.item_id, r.ingredient_id, r.qty, i.name, i.unit, i.cost FROM pb_recipes r JOIN pb_ingredients i ON i.id = r.ingredient_id AND i.active = 1')->fetchAll() as $r)
        $rec[(int)$r['item_id']][] = ['ing' => (int)$r['ingredient_id'], 'name' => $r['name'], 'unit' => $r['unit'], 'qty' => (float)$r['qty'], 'cost' => round((float)$r['qty'] * (float)$r['cost'], 2)];
    out(array_map(function ($it) use ($rec) {
        $rows = $rec[(int)$it['id']] ?? []; $cost = round(array_sum(array_column($rows, 'cost')), 2); $price = (float)$it['price'];
        return ['id' => (int)$it['id'], 'name' => $it['name'], 'cat' => $it['cat'], 'price' => $price, 'rows' => $rows, 'cost' => $cost,
                'margin' => $rows && $price > 0 ? round(($price - $cost) / $price * 100, 1) : null];
    }, q('SELECT id, name, cat, price FROM pb_items ORDER BY cat, sort, name')->fetchAll()));

case 'recipe_save':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $item = (int)($b['item_id'] ?? 0);
    $nm = q('SELECT name FROM pb_items WHERE id = ?', [$item])->fetchColumn(); if (!$nm) fail('Dish not found', 404);
    $pdo = db(); $pdo->beginTransaction();
    q('DELETE FROM pb_recipes WHERE item_id = ?', [$item]);
    foreach ((array)($b['rows'] ?? []) as $r) {
        $ing = (int)($r['ing'] ?? 0); $qty = round((float)($r['qty'] ?? 0), 3);
        if ($qty <= 0 || !q('SELECT 1 FROM pb_ingredients WHERE id = ? AND active = 1', [$ing])->fetchColumn()) continue;
        q('INSERT INTO pb_recipes (item_id, ingredient_id, qty) VALUES (?,?,?) ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)', [$item, $ing, $qty]);
    }
    $pdo->commit();
    out(['ok' => true, 'cost' => dish_costs()[$item] ?? 0]);

case 'suppliers':
    require_staff('menu');
    $due = array_column(q('SELECT supplier_id, SUM(total) d FROM pb_purchases WHERE paid = 0 GROUP BY supplier_id')->fetchAll(), 'd', 'supplier_id');
    out(array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => $r['phone'], 'gstin' => $r['gstin'], 'notes' => $r['notes'], 'due' => round((float)($due[$r['id']] ?? 0), 2)],
        q('SELECT * FROM pb_suppliers WHERE active = 1 ORDER BY name')->fetchAll()));

case 'supplier_save':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 80)); if ($name === '') fail('Enter the supplier name.');
    $v = [$name, clean_phone((string)($b['phone'] ?? '')), strtoupper(mb_substr(trim((string)($b['gstin'] ?? '')), 0, 20)), mb_substr(trim((string)($b['notes'] ?? '')), 0, 200)];
    if (!empty($b['id'])) { q('UPDATE pb_suppliers SET name = ?, phone = ?, gstin = ?, notes = ? WHERE id = ?', [...$v, (int)$b['id']]); $id = (int)$b['id']; }
    else { q('INSERT INTO pb_suppliers (name, phone, gstin, notes) VALUES (?,?,?,?)', $v); $id = (int)db()->lastInsertId(); }
    out(['ok' => true, 'id' => $id]);

case 'supplier_delete':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    q('UPDATE pb_suppliers SET active = 0 WHERE id = ?', [(int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'purchases':
    require_staff('menu');
    [$from, $to] = range_days();
    $sup = array_column(q('SELECT id, name FROM pb_suppliers')->fetchAll(), 'name', 'id');
    $rows = q('SELECT p.*, s.name staff FROM pb_purchases p LEFT JOIN pb_staff s ON s.id = p.staff_id WHERE p.day BETWEEN ? AND ? OR p.paid = 0 ORDER BY p.day DESC, p.id DESC LIMIT 500', [$from, $to])->fetchAll();
    out(['from' => $from, 'to' => $to, 'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'day' => $r['day'], 'supplier_id' => $r['supplier_id'] === null ? null : (int)$r['supplier_id'],
        'supplier' => $sup[$r['supplier_id']] ?? 'No supplier', 'bill_no' => $r['bill_no'], 'items' => json_decode($r['items'], true) ?: [], 'total' => (float)$r['total'], 'paid' => (bool)$r['paid'],
        'note' => $r['note'], 'by' => $r['staff']], $rows),
        'spent' => round((float)q('SELECT COALESCE(SUM(total), 0) FROM pb_purchases WHERE day BETWEEN ? AND ?', [$from, $to])->fetchColumn(), 2),
        'due' => round((float)q('SELECT COALESCE(SUM(total), 0) FROM pb_purchases WHERE paid = 0')->fetchColumn(), 2)]);

case 'purchase_save':   // goods received: adds to ingredient stock and updates the average cost
    $u = require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $day = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($b['day'] ?? '')) ? $b['day'] : date('Y-m-d');
    $sid = !empty($b['supplier_id']) ? (int)$b['supplier_id'] : null;
    if ($sid && !q('SELECT 1 FROM pb_suppliers WHERE id = ?', [$sid])->fetchColumn()) fail('Supplier not found', 404);
    $lines = []; $total = 0;
    $pdo = db(); $pdo->beginTransaction();
    foreach ((array)($b['items'] ?? []) as $l) {
        $ing = q('SELECT * FROM pb_ingredients WHERE id = ? AND active = 1', [(int)($l['ing'] ?? 0)])->fetch();
        $qty = round((float)($l['qty'] ?? 0), 3); $amt = round((float)($l['amount'] ?? 0), 2);
        if (!$ing || $qty <= 0 || $amt < 0) continue;
        $old = max(0, (float)$ing['stock']);
        $avg = $old + $qty > 0 ? (($old * (float)$ing['cost']) + $amt) / ($old + $qty) : $amt / $qty;   // weighted average cost per unit
        q('UPDATE pb_ingredients SET stock = stock + ?, cost = ? WHERE id = ?', [$qty, round($avg, 4), $ing['id']]);
        $lines[] = ['ing' => (int)$ing['id'], 'name' => $ing['name'], 'unit' => $ing['unit'], 'qty' => $qty, 'amount' => $amt];
        $total += $amt;
    }
    if (!$lines) fail('Add at least one item with a quantity.');
    q('INSERT INTO pb_purchases (supplier_id, bill_no, day, items, total, paid, paid_at, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [$sid, mb_substr(trim((string)($b['bill_no'] ?? '')), 0, 40), $day, json_encode($lines, JSON_UNESCAPED_UNICODE), round($total, 2), !empty($b['paid']) ? 1 : 0, !empty($b['paid']) ? now() : null,
       mb_substr(trim((string)($b['note'] ?? '')), 0, 200), $u['id'], now()]);
    $pid = (int)$pdo->lastInsertId();
    foreach ($lines as $l) q("INSERT INTO pb_stock_moves (at, ingredient_id, qty, kind, ref, cost, staff_id) VALUES (?,?,?,'purchase',?,?,?)", [now(), $l['ing'], $l['qty'], 'Purchase #' . $pid, $l['amount'], $u['id']]);
    $pdo->commit();
    audit('purchase', 'Purchase #' . $pid, count($lines) . ' item(s)' . ($sid ? ' from ' . q('SELECT name FROM pb_suppliers WHERE id = ?', [$sid])->fetchColumn() : '') . (!empty($b['paid']) ? ' · paid' : ' · on credit'), round($total, 2));
    out(['ok' => true, 'id' => $pid]);

case 'purchase_pay':
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $pp = q('SELECT * FROM pb_purchases WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch(); if (!$pp) fail('Purchase not found', 404);
    q('UPDATE pb_purchases SET paid = 1, paid_at = ? WHERE id = ?', [now(), $pp['id']]);
    audit('supplier_paid', 'Purchase #' . $pp['id'], 'Marked as paid', (float)$pp['total']);
    out(['ok' => true]);

case 'purchase_delete':   // a wrong entry: takes the stock back off
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $pp = q('SELECT * FROM pb_purchases WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch(); if (!$pp) fail('Purchase not found', 404);
    $pdo = db(); $pdo->beginTransaction();
    foreach (json_decode($pp['items'], true) ?: [] as $l) {
        q('UPDATE pb_ingredients SET stock = stock - ? WHERE id = ?', [$l['qty'], $l['ing']]);
        q("INSERT INTO pb_stock_moves (at, ingredient_id, qty, kind, ref, note, staff_id) VALUES (?,?,?,'adjust',?,'Purchase deleted',?)", [now(), $l['ing'], -$l['qty'], 'Purchase #' . $pp['id'], staff()['id'] ?? null]);
    }
    q('DELETE FROM pb_purchases WHERE id = ?', [$pp['id']]);
    $pdo->commit();
    audit('purchase_deleted', 'Purchase #' . $pp['id'], 'Purchase entry deleted; stock taken back off', (float)$pp['total'], 1);
    out(['ok' => true]);

// ================= Menu & stock =================
case 'items':
    require_staff('waiter');
    out(array_map('item_row', q('SELECT * FROM pb_items ORDER BY cat, sort, name')->fetchAll()));

case 'menu_times_save':   // time-based menus (breakfast 7–11, snacks 4–7 …)
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $clean = [];
    foreach (array_slice(is_array($b['menus'] ?? null) ? $b['menus'] : [], 0, 12) as $m) {
        $name = mb_substr(trim((string)($m['name'] ?? '')), 0, 30);
        $from = (string)($m['from'] ?? ''); $to = (string)($m['to'] ?? '');
        if ($name === '') fail('Give each menu a name, e.g. Breakfast.');
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $from) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $to) || $from === $to) fail("Set the start and end time for {$name}.");
        $cats = array_values(array_unique(array_filter(array_map(fn($c) => mb_substr(trim((string)$c), 0, 40), (array)($m['cats'] ?? [])))));
        if (!$cats) fail("Choose the categories in the {$name} menu.");
        $days = array_values(array_unique(array_filter(array_map('intval', (array)($m['days'] ?? [])), fn($d) => $d >= 0 && $d <= 6)));
        $clean[] = ['id' => preg_match('/^[a-z0-9]{1,16}$/', (string)($m['id'] ?? '')) ? $m['id'] : bin2hex(random_bytes(4)), 'name' => $name, 'from' => $from, 'to' => $to, 'days' => count($days) === 7 ? [] : $days, 'cats' => array_slice($cats, 0, 60)];
    }
    save_settings(['menu_times' => $clean]); bump_menu();
    audit('menu_times', '', $clean ? 'Menu timings: ' . implode(', ', array_map(fn($m) => "{$m['name']} {$m['from']}–{$m['to']}", $clean)) : 'Menu timings switched off');
    out(['menu_times' => $clean, 'off_now' => cats_off_now()]);

case 'item_save':
    require_staff('menu');
    bump_menu();
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 80)); $price = (float)($b['price'] ?? -1);
    if ($name === '' || $price < 0 || $price > 1000000) fail('Enter a name and a valid price.');
    $diet = in_array($b['diet'] ?? '', ['veg', 'egg', 'nonveg'], true) ? $b['diet'] : 'veg';
    $stock = ($b['stock'] ?? '') === '' || $b['stock'] === null ? null : max(0, (int)$b['stock']);
    $igst = ($b['gst'] ?? '') === '' || $b['gst'] === null ? null : max(0, min(40, (float)$b['gst']));   // empty = the shop's normal rate
    $bc = trim((string)($b['barcode'] ?? '')); if ($bc !== '' && !preg_match('/^[A-Za-z0-9._-]{3,40}$/', $bc)) fail('Barcode: 3–40 letters or numbers.');
    if ($bc !== '' && q('SELECT 1 FROM pb_items WHERE barcode = ? AND id != ?', [$bc, (int)($b['id'] ?? 0)])->fetchColumn()) fail('Another dish already has this barcode.');
    $soldBy = ($b['sold_by'] ?? 'unit') === 'weight' ? 'weight' : 'unit'; if ($soldBy === 'weight') $stock = null;   // weighed goods are not counted in pieces
    $vals = [$name, mb_substr(trim((string)($b['desc'] ?? '')), 0, 200), round($price, 2), mb_substr(trim((string)($b['cat'] ?? '')), 0, 40) ?: 'Menu', $diet,
             $stock === 0 ? 1 : ($stock !== null && $stock > 0 ? 0 : (!empty($b['sold_out']) ? 1 : 0)), $stock, max(0, (int)($b['low_stock'] ?? 5)), $igst];
    if (!empty($b['id'])) {
        $old = q('SELECT name, price FROM pb_items WHERE id = ?', [(int)$b['id']])->fetch();
        q('UPDATE pb_items SET barcode = ?, sold_by = ? WHERE id = ?', [$bc ?: null, $soldBy, (int)$b['id']]);
        q('UPDATE pb_items SET name=?, descr=?, price=?, cat=?, diet=?, sold_out=?, stock=?, low_stock=?, gst=? WHERE id=?', [...$vals, (int)$b['id']]); $id = (int)$b['id'];
        if ($old && abs((float)$old['price'] - round($price, 2)) > 0.001) audit('price_changed', $name, 'Price ₹' . (float)$old['price'] . ' → ₹' . round($price, 2), round($price, 2));
    } else { q('INSERT INTO pb_items (name, descr, price, cat, diet, sold_out, stock, low_stock, gst) VALUES (?,?,?,?,?,?,?,?,?)', $vals); $id = (int)db()->lastInsertId(); q('UPDATE pb_items SET barcode = ?, sold_by = ? WHERE id = ?', [$bc ?: null, $soldBy, $id]); audit('dish_added', $name, 'New dish at ₹' . round($price, 2)); }
    out(item_row(q('SELECT * FROM pb_items WHERE id = ?', [$id])->fetch()));

case 'items_import':  // paste a menu: name, price, category, diet, description — one item per line
    require_staff('menu');
    bump_menu();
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

case 'item_qr':   // QR menu only: in stock, out of stock, or not shown to guests (billing is not affected)
    require_staff('counter');
    $st = in_array($b['state'] ?? '', ['on', 'out', 'hidden'], true) ? $b['state'] : 'on';
    $ids = array_map('intval', (array)($b['ids'] ?? [$b['id'] ?? 0]));
    foreach ($ids as $iid) q('UPDATE pb_items SET qr_state = ? WHERE id = ?', [$st, $iid]);
    bump_menu();
    out(['ok' => true]);

case 'stock_mode':   // stock counting on / off for the whole café
    require_staff('menu');
    if ($method !== 'POST') fail('POST only', 405);
    $on = !empty($b['on']);
    save_settings(['stock_track' => $on]); bump_menu();
    if (!$on) q('UPDATE pb_items SET sold_out = 0 WHERE stock IS NOT NULL AND stock <= 0');   // counts no longer decide what is sold out
    else q('UPDATE pb_items SET sold_out = 1 WHERE stock IS NOT NULL AND stock <= 0');
    audit('settings_changed', 'Stock', 'Stock counting ' . ($on ? 'switched on' : 'switched off'));
    out(['ok' => true]);

case 'item_soldout':
    require_staff('counter');
    bump_menu();
    q('UPDATE pb_items SET sold_out = ? WHERE id = ?', [!empty($b['sold_out']) ? 1 : 0, (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'stock_set':
    require_staff('menu');
    bump_menu();
    $st = ($b['stock'] ?? '') === '' || $b['stock'] === null ? null : max(0, (int)$b['stock']);
    $was = q('SELECT name, stock FROM pb_items WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch();
    if ($was && $was['stock'] !== null && $st !== null && $st != (int)$was['stock']) audit('dish_stock', $was['name'], "Stock changed {$was['stock']} → $st");
    q('UPDATE pb_items SET stock = ?, sold_out = IF(? IS NOT NULL AND ? <= 0, 1, IF(? IS NOT NULL, 0, sold_out)) WHERE id = ?', [$st, $st, $st, $st, (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

case 'item_delete':
    require_staff('menu');
    bump_menu();
    $it = q('SELECT photo FROM pb_items WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch();
    if ($it) { $nm = q('SELECT name FROM pb_items WHERE id = ?', [(int)$b['id']])->fetchColumn(); remove_upload($it['photo']); q('DELETE FROM pb_items WHERE id = ?', [(int)$b['id']]); q('DELETE FROM pb_recipes WHERE item_id = ?', [(int)$b['id']]); audit('dish_deleted', (string)$nm, 'Dish removed from the menu'); }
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
    $rows = !empty($_GET['due']) ? q('SELECT * FROM pb_customers WHERE due > 0 ORDER BY due DESC LIMIT 300')->fetchAll()
        : ($qtext === '' ? q('SELECT * FROM pb_customers ORDER BY last_visit DESC LIMIT 300')->fetchAll()
        : q('SELECT * FROM pb_customers WHERE phone LIKE ? OR name LIKE ? ORDER BY last_visit DESC LIMIT 50', ['%' . preg_replace('/\D/', '', $qtext) . '%', "%$qtext%"])->fetchAll());
    out(array_map(fn($c) => ['phone' => $c['phone'], 'name' => $c['name'], 'visits' => (int)$c['visits'], 'spent' => (float)$c['spent'], 'points' => (int)$c['points'], 'notes' => $c['notes'], 'due' => (float)($c['due'] ?? 0),
        'last_visit' => $c['last_visit'] ? $c['last_visit'] . 'Z' : null], $rows));

case 'khata':   // one customer's credit ledger
    require_staff('counter');
    $ph = clean_phone((string)($_GET['phone'] ?? ''));
    $c = q('SELECT * FROM pb_customers WHERE phone = ?', [$ph])->fetch(); if (!$c) fail('Customer not found', 404);
    $rows = q('SELECT k.*, s.name AS staff FROM pb_khata k LEFT JOIN pb_staff s ON s.id = k.staff_id WHERE k.phone = ? ORDER BY k.id DESC LIMIT 200', [$ph])->fetchAll();
    out(['phone' => $c['phone'], 'name' => $c['name'], 'due' => (float)$c['due'],
         'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'amount' => (float)$r['amount'], 'method' => $r['method'], 'note' => $r['note'], 'order_id' => $r['order_id'] ? (int)$r['order_id'] : null, 'staff' => $r['staff'], 'at' => $r['at'] . 'Z'], $rows)]);

case 'khata_pay':   // the customer pays back (part of) what they owe
    $u = require_staff('counter');
    if ($method !== 'POST') fail('POST only', 405);
    $ph = clean_phone((string)($b['phone'] ?? '')); $amt = round((float)($b['amount'] ?? 0), 2); $m = (string)($b['method'] ?? '');
    $c = q('SELECT * FROM pb_customers WHERE phone = ?', [$ph])->fetch(); if (!$c) fail('Customer not found', 404);
    if ($amt <= 0) fail('Enter the amount received.');
    if ($amt > (float)$c['due'] + 0.009) fail('That is more than they owe (' . number_format((float)$c['due'], 2) . ').');
    if (!in_array($m, pay_methods(), true)) fail('Payment method must be one of: ' . implode(', ', pay_methods()));
    q('UPDATE pb_customers SET due = GREATEST(0, due - ?) WHERE phone = ?', [$amt, $ph]);
    q('INSERT INTO pb_khata (phone, amount, method, note, staff_id, at) VALUES (?, ?, ?, ?, ?, ?)', [$ph, -$amt, $m, mb_substr(trim((string)($b['note'] ?? '')), 0, 200) ?: 'Payment received', $u['id'], now()]);
    audit('khata_paid', $c['name'] ?: $ph, "Khata payment received by $m", $amt);
    out(['ok' => true, 'due' => (float)q('SELECT due FROM pb_customers WHERE phone = ?', [$ph])->fetchColumn()]);

// ================= Reservations =================
case 'reservations':
    require_staff('waiter');
    $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($_GET['day'] ?? '')) ? $_GET['day'] : date('Y-m-d');
    $rows = q('SELECT r.*, s.name AS staff FROM pb_reservations r LEFT JOIN pb_staff s ON s.id = r.staff_id WHERE r.at >= ? AND r.at < ? ORDER BY r.at', [$d . ' 00:00:00', $d . ' 23:59:59'])->fetchAll();
    $up = (int)q("SELECT COUNT(*) FROM pb_reservations WHERE status = 'booked' AND at >= ? AND at < ?", [date('Y-m-d H:i:s', time() - 1800), date('Y-m-d') . ' 23:59:59'])->fetchColumn();
    out(['day' => $d, 'upcoming_today' => $up, 'rows' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => $r['phone'], 'people' => (int)$r['people'], 'at' => $r['at'], 'table' => $r['table_label'],
        'note' => $r['note'], 'status' => $r['status'], 'staff' => $r['staff']], $rows)]);

case 'reservation_save':
    $u = require_staff('waiter');
    if ($method !== 'POST') fail('POST only', 405);
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 80)); if ($name === '') fail('Enter the guest\'s name.');
    $at = strtotime((string)($b['at'] ?? '')); if (!$at) fail('Choose the date and time.');
    if (empty($b['id']) && $at < time() - 3600) fail('That time has already passed.');
    $tl = trim((string)($b['table'] ?? '')); if ($tl !== '' && !q('SELECT 1 FROM pb_tables WHERE label = ? AND active = 1', [$tl])->fetchColumn()) fail('Unknown table.');
    if ($tl !== '' && ($cl = q("SELECT name, at FROM pb_reservations WHERE table_label = ? AND status = 'booked' AND id != ? AND ABS(TIMESTAMPDIFF(MINUTE, at, ?)) < 90", [$tl, (int)($b['id'] ?? 0), date('Y-m-d H:i:s', $at)])->fetch()))
        fail("Table $tl is already booked for {$cl['name']} at " . date('g:i A', strtotime($cl['at'])) . '.', 409);
    $v = [$name, clean_phone((string)($b['phone'] ?? '')), max(1, min(100, (int)($b['people'] ?? 2))), date('Y-m-d H:i:s', $at), $tl ?: null, mb_substr(trim((string)($b['note'] ?? '')), 0, 200)];
    if (!empty($b['id'])) q('UPDATE pb_reservations SET name=?, phone=?, people=?, at=?, table_label=?, note=? WHERE id=?', [...$v, (int)$b['id']]);
    else q('INSERT INTO pb_reservations (name, phone, people, at, table_label, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?,?)', [...$v, $u['id'], now()]);
    out(['ok' => true]);

case 'reservation_status':
    require_staff('waiter');
    if ($method !== 'POST') fail('POST only', 405);
    $st = in_array($b['status'] ?? '', ['booked', 'seated', 'cancelled', 'no_show'], true) ? $b['status'] : fail('Unknown status');
    q('UPDATE pb_reservations SET status = ?, table_label = COALESCE(?, table_label) WHERE id = ?', [$st, ($b['table'] ?? '') !== '' ? (string)$b['table'] : null, (int)($b['id'] ?? 0)]);
    out(['ok' => true]);

// ================= Alerts and the daily summary =================
case 'alerts':   // running-low dishes and ingredients, checked every minute by stock-keeping screens
    $u = staff(); if (!$u) fail('Please sign in.', 401);
    $ar = PB_ROLES[$u['role']] ?? [];
    $low = settings()['stock_track'] && array_intersect(['menu', 'counter'], $ar) ? q('SELECT id, name, stock FROM pb_items WHERE stock IS NOT NULL AND stock <= low_stock ORDER BY stock LIMIT 20')->fetchAll() : [];
    $ing = in_array('menu', $ar, true) ? q('SELECT id, name, unit, stock FROM pb_ingredients WHERE active = 1 AND stock <= low ORDER BY stock / GREATEST(low, 0.001) LIMIT 20')->fetchAll() : [];
    out(['items' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'stock' => (int)$r['stock']], $low),
         'ingredients' => array_map(fn($r) => ['id' => (int)$r['id'], 'name' => $r['name'], 'unit' => $r['unit'], 'stock' => (float)$r['stock']], $ing),
         'resv' => in_array('waiter', $ar, true) ? (int)q("SELECT COUNT(*) FROM pb_reservations WHERE status = 'booked' AND at >= ? AND at < ?", [date('Y-m-d H:i:s', time() - 1800), date('Y-m-d') . ' 23:59:59'])->fetchColumn() : 0]);

case 'summary':   // the day in numbers, for the owner's WhatsApp
    require_staff('sales');
    $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($_GET['day'] ?? '')) ? $_GET['day'] : date('Y-m-d');
    $rows = q('SELECT * FROM pb_orders WHERE day = ?', [$d])->fetchAll(); $paid = array_filter($rows, fn($o) => $o['paid']);
    $meth = []; $items = []; $plat = [];
    foreach ($paid as $o) { foreach (payments_of($o) as $p) $meth[$p['method']] = round(($meth[$p['method']] ?? 0) + $p['amount'], 2);
        foreach (json_decode($o['items'], true) ?: [] as $l) { $k = preg_replace('/ \([\d.]+ kg\)$/', '', $l['name']); $items[$k] = ($items[$k] ?? 0) + $l['qty']; }
        if (!empty($o['platform'])) $plat[$o['platform']] = round(($plat[$o['platform']] ?? 0) + (float)$o['total'], 2); }
    arsort($items); arsort($meth);
    $canc = array_filter($rows, fn($o) => $o['status'] === 'cancelled');
    out(['day' => $d, 'cafe' => settings()['cafe_name'], 'owner_wa' => settings()['owner_wa'], 'bills' => count($paid), 'sales' => round(array_sum(array_column($paid, 'total')), 2),
         'discount' => round(array_sum(array_column($paid, 'discount')), 2), 'tax' => round(array_sum(array_column($paid, 'tax')), 2), 'methods' => $meth, 'platforms' => $plat,
         'top' => array_slice($items, 0, 5, true), 'cancelled' => count($canc), 'cancelled_value' => round(array_sum(array_column($canc, 'total')), 2),
         'open' => (int)q("SELECT COUNT(*) FROM pb_orders WHERE paid = 0 AND status != 'cancelled'")->fetchColumn(),
         'khata' => round((float)q('SELECT COALESCE(SUM(amount), 0) FROM pb_khata WHERE amount > 0 AND at >= ? AND at < ?', [gmdate('Y-m-d H:i:s', strtotime("$d 00:00:00")), gmdate('Y-m-d H:i:s', strtotime("$d 00:00:00 +1 day"))])->fetchColumn(), 2),
         'low' => array_column(q('SELECT name FROM pb_items WHERE stock IS NOT NULL AND stock <= low_stock LIMIT 10')->fetchAll(), 'name')]);

case 'drawer_open':   // cash drawer opened without a sale: always in the audit log
    $u = require_staff('counter');
    if ($method !== 'POST') fail('POST only', 405);
    audit('drawer_opened', 'Cash drawer', 'Opened without a sale by ' . $u['name'] . (trim((string)($b['reason'] ?? '')) !== '' ? ': ' . mb_substr(trim((string)$b['reason']), 0, 120) : ''), null, 1);
    out(['ok' => true]);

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
    out(q('SELECT t.id, t.label, t.token, t.kind, t.floor_id FROM pb_tables t LEFT JOIN pb_floors f ON f.id = t.floor_id WHERE t.active = 1 ORDER BY t.kind = \'counter\', f.sort, t.sort, t.id')->fetchAll());

case 'floors':
    require_staff('waiter');
    out(floors_list());

case 'floor_save':   // add a floor, or rename it / change its table letters
    require_staff('tables');
    if ($method !== 'POST') fail('POST only', 405);
    $name = mb_substr(trim((string)($b['name'] ?? '')), 0, 30);
    $prefix = strtoupper(trim((string)($b['prefix'] ?? '')));
    if ($name === '') fail('Give the floor a name, e.g. First floor or Rooftop.');
    if (!preg_match('/^[A-Z]{1,4}$/', $prefix)) fail('Table letters: 1 to 4 letters (A–Z), e.g. F for F1, F2, F3.');
    $id = (int)($b['id'] ?? 0);
    if (q('SELECT 1 FROM pb_floors WHERE prefix = ? AND active = 1 AND id != ?', [$prefix, $id])->fetchColumn()) fail("Another floor already uses the letters $prefix. Pick different letters so every table name is unique.");
    if (!$id) {
        q('INSERT INTO pb_floors (name, prefix, sort) VALUES (?, ?, ?)', [$name, $prefix, 1 + (int)q('SELECT COALESCE(MAX(sort), 0) FROM pb_floors')->fetchColumn()]);
        $id = (int)db()->lastInsertId();
        set_floor_tables($id, max(0, min(60, (int)($b['count'] ?? 4))));
        out(['ok' => true, 'id' => $id]);
    }
    $f = q('SELECT * FROM pb_floors WHERE id = ? AND active = 1', [$id])->fetch(); if (!$f) fail('Floor not found', 404);
    if ($prefix !== $f['prefix']) {   // new letters: rename the tables (only while none of them is in use)
        $ts = q("SELECT id, label FROM pb_tables WHERE floor_id = ? AND active = 1 AND kind = 'table' ORDER BY sort, id", [$id])->fetchAll();
        $busy = array_values(array_filter($ts, fn($t) => table_in_use($t['label'])));
        if ($busy) fail('Settle the open bills on ' . implode(', ', array_column($busy, 'label')) . ' before changing the table letters.', 409);
        foreach ($ts as $n => $t) {
            $new = $prefix . ($n + 1);
            if (q("SELECT 1 FROM pb_tables WHERE label = ? AND active = 1 AND id != ?", [$new, $t['id']])->fetchColumn()) fail("A table called $new already exists. Pick different letters.");
        }
        foreach ($ts as $n => $t) q('UPDATE pb_tables SET label = ?, sort = ? WHERE id = ?', [$prefix . ($n + 1), $n + 1, $t['id']]);
    }
    q('UPDATE pb_floors SET name = ?, prefix = ? WHERE id = ?', [$name, $prefix, $id]);
    if (isset($b['count'])) set_floor_tables($id, max(0, min(60, (int)$b['count'])));
    out(['ok' => true, 'id' => $id]);

case 'floor_delete':
    require_staff('tables');
    if ($method !== 'POST') fail('POST only', 405);
    $id = (int)($b['id'] ?? 0);
    if ((int)q('SELECT COUNT(*) FROM pb_floors WHERE active = 1')->fetchColumn() <= 1) fail('Keep at least one floor.');
    set_floor_tables($id, 0);   // refuses if a table there has an open bill
    q('UPDATE pb_floors SET active = 0 WHERE id = ?', [$id]);
    out(['ok' => true]);

case 'floor_move':   // reorder floors
    require_staff('tables');
    if ($method !== 'POST') fail('POST only', 405);
    foreach (array_values((array)($b['order'] ?? [])) as $n => $fid) q('UPDATE pb_floors SET sort = ? WHERE id = ?', [$n + 1, (int)$fid]);
    out(['ok' => true]);

case 'tables_count':   // older screens: number of tables on the first floor
    require_staff('tables');
    $fid = (int)($b['floor_id'] ?? q('SELECT id FROM pb_floors WHERE active = 1 ORDER BY sort, id LIMIT 1')->fetchColumn());
    set_floor_tables($fid, max(1, min(60, (int)($b['count'] ?? 0))));
    out(['ok' => true]);

case 'table_regen':   // a new QR code stops the printed one working, so it needs the developer's passcode
    $u = require_staff('tables');
    if ($u['role'] !== 'developer') {
        $hash = (string)settings()['dev_pass'];
        if ($hash === '') fail('No developer passcode has been set yet. Ask your software provider to set one.', 403);
        if (attempts('devpass', 900) >= 8) fail('Too many wrong passcodes. Wait 15 minutes.', 429);
        if (!password_verify((string)($b['passcode'] ?? ''), $hash)) { record_attempt('devpass'); fail('Wrong developer passcode.', 403); }
    }
    q('UPDATE pb_tables SET token = ? WHERE id = ?', [token(), (int)($b['id'] ?? 0)]);
    audit('qr_regenerated', (string)q('SELECT label FROM pb_tables WHERE id = ?', [(int)($b['id'] ?? 0)])->fetchColumn(), 'New QR code made; the printed one stops working');
    out(['ok' => true]);

// ================= Setup =================
case 'ai_cfg':   // AI assistant settings (the key itself is never sent back)
    require_staff('setup');
    out(ai_public());

case 'ai_cfg_save':
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $c = ai_cfg();
    if (isset($b['on'])) $c['on'] = (bool)$b['on'];
    if (isset($b['model'])) { $v = trim((string)$b['model']) ?: PB_AI_MODEL; if (!preg_match('~^[A-Za-z0-9._/:-]{2,100}$~', $v)) fail('Model name: letters, numbers and . _ / : - only.'); $c['model'] = $v; }
    if (isset($b['base'])) { $v = rtrim(trim((string)$b['base']), '/') ?: PB_DEFAULTS['ai']['base'];
        $h = (string)parse_url($v, PHP_URL_HOST); $sch = (string)parse_url($v, PHP_URL_SCHEME);
        if (!$h || !($sch === 'https' || ($sch === 'http' && in_array($h, ['localhost', '127.0.0.1'], true)))) fail('API address must start with https://');
        $c['base'] = $v; }
    if (!empty($b['clear_key'])) $c['key'] = '';
    if (isset($b['key']) && trim((string)$b['key']) !== '') { $k = trim((string)$b['key']); if (!preg_match('/^[\x21-\x7e]{10,300}$/', $k)) fail('That does not look like an API key. Copy it again from build.nvidia.com.'); $c['key'] = $k; }
    if ($c['on'] && $c['key'] === '') fail('Add your NVIDIA API key to turn the assistant on.');
    save_settings(['ai' => $c]);
    audit('settings_changed', 'AI assistant', ($c['on'] ? 'On' : 'Off') . ' · ' . $c['model'], null, 0);
    out(ai_public());

case 'ai_test':
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $t0 = microtime(true);
    $a = ai_call([['role' => 'user', 'content' => 'Reply with just: OK']], 400);
    out(['ok' => true, 'answer' => mb_substr($a, 0, 200), 'ms' => (int)((microtime(true) - $t0) * 1000), 'model' => ai_cfg()['model']]);

case 'ai_ask':   // the owner's question about the café, answered by NVIDIA Nemotron with today's numbers
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $c = ai_cfg(); if (!$c['on']) fail('The AI assistant is off. Turn it on in AI assistant → Settings.');
    $msgs = [];
    foreach (array_slice((array)($b['messages'] ?? []), -10) as $m) {
        $r = ($m['role'] ?? '') === 'assistant' ? 'assistant' : 'user'; $t = trim(mb_substr((string)($m['content'] ?? ''), 0, 2500));
        if ($t !== '') $msgs[] = ['role' => $r, 'content' => $t];
    }
    if (!$msgs || end($msgs)['role'] !== 'user') fail('Type a question first.');
    $sys = "You are PIXBN Assistant, the business helper inside PIXBN Plus, a café ERP & POS software made by Pixberry in India. "
         . "You talk to the café's owner. Answer from the café data below; never invent numbers. If the data does not answer the question, say what is missing. "
         . "Be practical and brief: short paragraphs or bullet points with '-', **bold** for key numbers, amounts in ₹. Reply in the language the owner writes in. "
         . "You can also write menu descriptions, offers, social media posts and WhatsApp messages, and suggest prices, combos and stock orders.

=== CAFÉ DATA ===
" . ai_context();
    $t0 = microtime(true);
    $ans = ai_call(array_merge([['role' => 'system', 'content' => $sys]], $msgs));
    out(['answer' => $ans, 'ms' => (int)((microtime(true) - $t0) * 1000), 'model' => $c['model']]);

case 'settings':
    require_staff('setup');
    $s = settings(); $s['logo_url'] = $s['logo'] ? 'uploads/' . $s['logo'] : ''; unset($s['ai']);
    $s['clock_devices'] = array_map(fn($d) => ['id' => $d['id'] ?? '', 'name' => $d['name'] ?? '', 'at' => $d['at'] ?? ''], (array)$s['clock_devices']);
    out($s);

case 'settings_save':
    require_staff('setup');
    $p = [];
    foreach (['cafe_name' => 80, 'title' => 40, 'welcome' => 120, 'tagline' => 200, 'instagram' => 60, 'address' => 200, 'phone' => 20, 'gstin' => 20, 'bill_footer' => 120] as $k => $len)
        if (isset($b[$k])) $p[$k] = mb_substr(trim((string)$b[$k]), 0, $len);
    if (isset($b['upi_id'])) { $v = trim((string)$b['upi_id']); if ($v !== '' && !preg_match('/^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/', $v)) fail('UPI ID should look like cafename@okaxis'); $p['upi_id'] = $v; }
    if (isset($b['accent'])) { if (!preg_match('/^#[0-9a-fA-F]{6}$/', (string)$b['accent'])) fail('Accent colour must look like #2563eb'); $p['accent'] = $b['accent']; }
    if (array_key_exists('lat', $b) || array_key_exists('lng', $b)) {
        $lat = $b['lat'] ?? null; $lng = $b['lng'] ?? null;
        if ($lat === null || $lat === '' || $lng === null || $lng === '') { $p['lat'] = null; $p['lng'] = null; }
        else { if (!is_numeric($lat) || abs((float)$lat) > 90 || !is_numeric($lng) || abs((float)$lng) > 180) fail('Latitude must be -90…90 and longitude -180…180'); $p['lat'] = (float)$lat; $p['lng'] = (float)$lng; }
    }
    $num = function ($k, $min, $max, $msg) use ($b, &$p) { if (isset($b[$k])) { $v = (float)$b[$k]; if ($v < $min || $v > $max) fail($msg); $p[$k] = $v; } };
    $num('radius_m', 10, 50000, 'Radius must be 10 m to 50 km'); $num('tolerance_m', 0, 500, 'GPS allowance must be 0–500 m');
    $num('max_accuracy_m', 20, 10000, 'Precision must be 20–10000 m'); $num('gst', 0, 28, 'GST must be 0–28%'); $num('late_min', 1, 120, 'Kitchen time must be 1–120 min');
    $num('loyalty_per_100', 0, 100, 'Loyalty points must be 0–100 per ₹100'); $num('clock_radius_m', 10, 5000, 'Clock-in radius must be 10 m to 5 km');
    if (isset($b['clock_geo'])) $p['clock_geo'] = (bool)$b['clock_geo'];
    if (!empty($p['clock_geo']) && (array_key_exists('lat', $p) ? $p['lat'] : settings()['lat']) === null) fail('Set the café location first: the clock-in check needs it.');
    if (isset($b['geofence'])) $p['geofence'] = (bool)$b['geofence'];
    if (isset($b['gst_on'])) $p['gst_on'] = (bool)$b['gst_on'];
    if (isset($b['gst_mode'])) $p['gst_mode'] = $b['gst_mode'] === 'inclusive' ? 'inclusive' : 'exclusive';
    if (isset($b['inv_prefix'])) { $v = strtoupper(trim((string)$b['inv_prefix'])); if (!preg_match('/^[A-Z0-9-]{0,12}$/', $v)) fail('Invoice prefix: up to 12 letters, numbers or dashes (e.g. INV or PB-KOCHI)'); $p['inv_prefix'] = $v; }
    if (isset($b['fy_start'])) $p['fy_start'] = max(1, min(12, (int)$b['fy_start']));
    if (isset($b['owner_wa'])) $p['owner_wa'] = clean_phone((string)$b['owner_wa']);
    if (isset($b['parcel']) && is_array($b['parcel'])) { $x = $b['parcel'];
        $amt = round((float)($x['amount'] ?? 0), 2); if ($amt < 0 || $amt > 1000) fail('Parcel charge: 0 to 1000.');
        $label = trim(mb_substr((string)($x['label'] ?? ''), 0, 30));
        $kinds = array_values(array_intersect((array)($x['kinds'] ?? []), ['takeaway', 'delivery', 'quick', 'online']));
        if (!empty($x['on']) && !$kinds) fail('Parcel charge: choose at least one order type.');
        $p['parcel'] = ['on' => !empty($x['on']), 'mode' => ($x['mode'] ?? '') === 'item' ? 'item' : 'bill', 'amount' => $amt, 'label' => $label ?: 'Parcel charge', 'kinds' => $kinds ?: ['takeaway']]; }
    if (isset($b['quick_bill']) && is_array($b['quick_bill'])) { $x = $b['quick_bill'];
        $p['quick_bill'] = ['on' => !empty($x['on']), 'roles' => array_values(array_intersect((array)($x['roles'] ?? []), ['admin', 'cashier', 'waiter']))]; }
    if (isset($b['aggregators']) && is_array($b['aggregators'])) { $p['aggregators'] = [];
        foreach (array_slice($b['aggregators'], 0, 6) as $x) { $n = trim(mb_substr((string)($x['name'] ?? ''), 0, 20)); if ($n === '') continue;
            if (!preg_match('/^[\p{L}\p{N} .&-]{2,20}$/u', $n)) fail('Platform name: 2–20 letters (e.g. Swiggy).');
            $p['aggregators'][] = ['name' => $n, 'commission' => max(0, min(60, (float)($x['commission'] ?? 0)))]; } }
    if (isset($b['disc_limits']) && is_array($b['disc_limits'])) { $p['disc_limits'] = [];
        foreach (['cashier', 'waiter'] as $r) $p['disc_limits'][$r] = max(0, min(100, (float)($b['disc_limits'][$r] ?? 0))); }
    $before = settings(); $ch = [];
    foreach (['upi_id' => 'UPI ID', 'gstin' => 'GSTIN', 'gst' => 'GST %', 'gst_on' => 'GST on bills', 'gst_mode' => 'GST mode', 'cafe_name' => 'Café name', 'clock_geo' => 'Clock-in only at café', 'clock_radius_m' => 'Clock-in radius (m)', 'disc_limits' => 'Discount limits', 'inv_prefix' => 'Invoice prefix'] as $k => $lbl)
        if (array_key_exists($k, $p) && (string)json_encode($p[$k]) !== (string)json_encode($before[$k] ?? null)) $ch[$k] = "$lbl: " . var_export($before[$k] ?? '', true) . ' → ' . var_export($p[$k], true);
    save_settings($p);
    if ($ch) audit('settings_changed', 'Setup', implode(' · ', $ch), null, isset($ch['upi_id']) || isset($ch['disc_limits']) ? 1 : 0);   // a changed UPI ID sends guests' money elsewhere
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
    $me = require_staff('setup');
    // developer logins belong to the software provider: the café's admins don't see or change them
    out(q('SELECT id, username, name, role, active, pin_hash IS NOT NULL AS has_pin FROM pb_staff' . ($me['role'] === 'developer' ? '' : " WHERE role != 'developer'") . ' ORDER BY active DESC, name')->fetchAll());

case 'staff_delete':   // remove a staff login for good (their past bills stay)
    $me = require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $u = q('SELECT id, name, username, role, active FROM pb_staff WHERE id = ?', [(int)($b['id'] ?? 0)])->fetch();
    if (!$u) fail('Staff login not found', 404);
    if ((int)$u['id'] === (int)$me['id']) fail("You can't remove your own login.");
    if ($u['role'] === 'developer' && $me['role'] !== 'developer') fail('Developer logins can only be removed by the developer.', 403);
    if ($u['role'] === 'admin' && $u['active'] && (int)q("SELECT COUNT(*) FROM pb_staff WHERE role = 'admin' AND active = 1")->fetchColumn() <= 1) fail('Keep at least one admin login.');
    q('DELETE FROM pb_staff WHERE id = ?', [$u['id']]);   // they are signed out on their next click
    audit('staff_removed', $u['username'], $u['name'] . ' (' . $u['role'] . ') removed', null, 1);
    out(['ok' => true]);

case 'staff_save':
    $me = require_staff('setup');
    $isDev = $me['role'] === 'developer';
    $roles = ['admin', 'cashier', 'waiter', 'kitchen', 'helper'];
    if ($isDev || count_dev() === 0) $roles[] = 'developer';   // the first developer login can be made by an admin, later ones only by a developer
    if (($b['role'] ?? '') === 'developer' && !in_array('developer', $roles, true)) fail('Only a developer can add developer logins.', 403);
    $role = in_array($b['role'] ?? '', $roles, true) ? $b['role'] : 'cashier';
    if (!empty($b['id']) && !$isDev && q("SELECT role FROM pb_staff WHERE id = ?", [(int)$b['id']])->fetchColumn() === 'developer') fail("Developer logins can only be changed by the developer.", 403);
    $name = trim(mb_substr((string)($b['name'] ?? ''), 0, 100)); $pw = (string)($b['password'] ?? '');
    if ($name === '') fail('Enter a name');
    // clock-in PIN: 4–6 digits, different for every staff member (the PIN alone says who is clocking in); checked before anything is saved
    $pin = preg_replace('/\s/', '', (string)($b['pin'] ?? ''));
    if ($pin !== '' && empty($b['pin_clear'])) {
        if (!preg_match('/^\d{4,6}$/', $pin)) fail('The PIN must be 4 to 6 digits.');
        foreach (q('SELECT id, pin_hash FROM pb_staff WHERE pin_hash IS NOT NULL AND id != ?', [(int)($b['id'] ?? 0)])->fetchAll() as $o)
            if (password_verify($pin, $o['pin_hash'])) fail('Another staff member already uses this PIN. Choose a different one.');
    }
    if (!empty($b['id'])) {
        $id = (int)$b['id']; $active = !empty($b['active']) ? 1 : 0;
        if ($id === (int)$me['id'] && ($active === 0 || $role !== $me['role'])) fail("You can't remove your own access.");
        $was = q('SELECT username, role, active FROM pb_staff WHERE id = ?', [$id])->fetch();
        q('UPDATE pb_staff SET name = ?, role = ?, active = ? WHERE id = ?', [$name, $role, $active, $id]);
        if ($pw !== '') { if (strlen($pw) < 8) fail('Password must be at least 8 characters'); q('UPDATE pb_staff SET pass_hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $id]); }
        $ch = [];
        if ($was && $was['role'] !== $role) $ch[] = "role {$was['role']} → $role";
        if ($was && (int)$was['active'] !== $active) $ch[] = $active ? 'switched on' : 'switched off';
        if ($pw !== '') $ch[] = 'password reset';
        if ($ch) audit('staff_changed', (string)($was['username'] ?? ''), $name . ': ' . implode(', ', $ch), null, $was && $was['role'] !== $role ? 1 : 0);
    } else {
        $user = trim((string)($b['username'] ?? ''));
        if ($role === 'helper') { if ($user === '') $user = 'helper-' . bin2hex(random_bytes(3)); if ($pw === '') $pw = token(24); }
        if (!preg_match('/^[A-Za-z0-9_.-]{3,40}$/', $user)) fail('Username: 3–40 letters, numbers, dots, dashes or underscores');
        if (strlen($pw) < 8) fail('Password must be at least 8 characters');
        if (q('SELECT id FROM pb_staff WHERE username = ?', [$user])->fetch()) fail('That username is taken');
        q('INSERT INTO pb_staff (username, name, pass_hash, role) VALUES (?,?,?,?)', [$user, $name, password_hash($pw, PASSWORD_DEFAULT), $role]);
        $id = (int)db()->lastInsertId();   // read before audit(), which inserts a row of its own
        audit('staff_added', $user, "$name added as $role");
    }
    if (!empty($b['pin_clear'])) q('UPDATE pb_staff SET pin_hash = NULL WHERE id = ?', [$id]);
    elseif ($pin !== '') q('UPDATE pb_staff SET pin_hash = ? WHERE id = ?', [password_hash($pin, PASSWORD_DEFAULT), $id]);
    out(['ok' => true]);

// ================= PIXBN apps (Windows .exe, Android .apk) =================
// The apps are the same for every café. This café's address goes to them as a "connect code"
// (scrambled, not readable): sealed inside the .exe at download, or handed to the Android app by its Connect button.
case 'app_info':   // what the Download app page offers
    if (!staff()) fail('Please sign in.', 401);
    out(['code' => app_code(), 'exe' => is_file(__DIR__ . '/PIXBN.exe'), 'apk' => is_file(__DIR__ . '/PIXBN.apk'),
         'apk_size' => is_file(__DIR__ . '/PIXBN.apk') ? filesize(__DIR__ . '/PIXBN.apk') : 0, 'exe_size' => is_file(__DIR__ . '/PIXBN.exe') ? filesize(__DIR__ . '/PIXBN.exe') : 0]);

case 'app_exe':   // PIXBN.exe with this café sealed inside: opens straight into this café, nothing to type
    if (!staff()) fail('Please sign in.', 401);
    $f = __DIR__ . '/PIXBN.exe';
    if (!is_file($f)) fail('PIXBN.exe is not on this website yet. Upload the full PIXBN zip again.', 404);
    $plain = function_exists('iconv') ? (@iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', (string)settings()['cafe_name']) ?: '') : (string)settings()['cafe_name'];
    $name = trim(preg_replace('/[^A-Za-z0-9]+/', '-', $plain), '-') ?: 'Cafe';
    $tail = "\n--PIXBERRY-CONFIG--" . app_code() . "\n";
    header('Content-Type: application/vnd.microsoft.portable-executable');
    header('Content-Disposition: attachment; filename="PIXBN-' . $name . '.exe"');
    header('Content-Length: ' . (filesize($f) + strlen($tail)));
    header('Cache-Control: no-store');
    readfile($f); echo $tail; exit;

// ================= Windows app installer =================
// A small installer made for THIS café: it puts a "PIXBN" icon on the desktop and Start menu that opens this
// website as an app window (Edge or Chrome app mode: no address bar). Only signed-in staff can download it.
case 'app_windows':
    if (!staff()) fail('Please sign in.', 401);
    $st = settings();
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $base = ($https ? 'https://' : 'http://') . $_SERVER['HTTP_HOST'] . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'])), '/') . '/';
    $name = 'PIXBN - ' . trim(preg_replace('/[<>:"\/\\\\|?*\x00-\x1f]+/', ' ', (string)$st['cafe_name']));
    $ps = <<<'PS'
$ErrorActionPreference = 'Continue'
$name = '__NAME__'; $url = '__URL__admin.php?app=1'; $icoUrl = '__URL__app-icon.ico'
Write-Host "Installing $name ..." -ForegroundColor Magenta
$dir = Join-Path $env:LOCALAPPDATA 'PIXBN'; New-Item -ItemType Directory -Force -Path $dir | Out-Null
$ico = Join-Path $dir ('pixberry-' + ([uri]$url).Host + '.ico')
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri $icoUrl -OutFile $ico -UseBasicParsing } catch { }
$browser = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
             "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe", "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
             "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Host 'Please install Microsoft Edge or Google Chrome first, then run this again.' -ForegroundColor Red; Read-Host 'Press Enter to close'; exit }
$sh = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs'))) {
  $lnk = $sh.CreateShortcut((Join-Path $folder ($name + '.lnk')))
  $lnk.TargetPath = $browser; $lnk.Arguments = "--app=$url"; $lnk.Description = $name
  if (Test-Path $ico) { $lnk.IconLocation = $ico }
  $lnk.Save()
}
Write-Host "$name is installed. Open it from the icon on your desktop or in the Start menu." -ForegroundColor Green
Start-Process $browser "--app=$url"
Start-Sleep -Seconds 3
PS;
    $ps = str_replace(['__NAME__', '__URL__'], [str_replace("'", "''", $name), str_replace("'", "''", $base)], $ps);
    $enc = base64_encode(mb_convert_encoding($ps, 'UTF-16LE', 'UTF-8'));   // keeps the script (and the address) out of plain sight
    $cmd = "@echo off\r\ntitle Install $name\r\necho Installing $name ...\r\npowershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand $enc\r\n";
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="Install-PIXBN.cmd"');
    header('Cache-Control: no-store');
    echo $cmd; exit;

// ================= Developer: customise without touching data =================
case 'ui_save':
    require_staff('dev');
    if ($method !== 'POST') fail('POST only', 405);
    $views = ['dashboard', 'pos', 'tableorders', 'floor', 'kitchen', 'bills', 'menu', 'stock', 'inventory', 'purchases', 'attendance', 'customers', 'qr', 'printers', 'reports', 'audit', 'import', 'setup', 'apps', 'subscription'];
    $roles = array_keys(PB_ROLES);
    $nav = [];
    foreach ((array)($b['nav'] ?? []) as $k => $v) {
        if (!in_array($k, $views, true) || !is_array($v)) continue;
        $nav[$k] = ['label' => mb_substr(trim((string)($v['label'] ?? '')), 0, 30), 'hidden' => !empty($v['hidden']), 'order' => (int)($v['order'] ?? 0),
                    'roles_hidden' => array_values(array_intersect((array)($v['roles_hidden'] ?? []), $roles))];
    }
    $apps = array_values(array_filter(array_map('strval', (array)($b['apps'] ?? [])), fn($k) => in_array($k, $views, true) || $k === 'pending' || preg_match('/^link:\d+$/', $k)));
    $links = [];
    foreach (array_slice((array)($b['links'] ?? []), 0, 12) as $l) {
        $url = trim((string)($l['url'] ?? '')); $label = mb_substr(trim((string)($l['label'] ?? '')), 0, 30);
        if ($label !== '' && preg_match('#^https?://#i', $url)) $links[] = ['label' => $label, 'url' => mb_substr($url, 0, 300)];
    }
    $f = []; foreach (PB_FEATURES as $k => $d) $f[$k] = array_key_exists($k, (array)($b['features'] ?? [])) ? (bool)$b['features'][$k] : $d;
    $pm = array_values(array_unique(array_filter(array_map(fn($m) => mb_substr(trim((string)$m), 0, 20), (array)($b['pay_methods'] ?? [])))));
    if (!$pm) fail('Keep at least one payment method.');
    save_settings(['ui' => ['nav' => $nav ?: (object)[], 'apps' => $apps, 'links' => $links, 'features' => $f, 'pay_methods' => $pm, 'print' => clean_print($b['print'] ?? []), 'mode' => ($b['mode'] ?? '') === 'simple' ? 'simple' : 'advanced',
                            'dev_contact' => preg_replace('/[^\d+]/', '', (string)($b['dev_contact'] ?? ''))]]);
    out(['ok' => true]);

case 'dev_passcode':
    require_staff('dev');
    $pc = (string)($b['passcode'] ?? '');
    if (strlen($pc) < 6) fail('The passcode needs at least 6 characters.');
    save_settings(['dev_pass' => password_hash($pc, PASSWORD_DEFAULT)]);
    out(['ok' => true]);

case 'backup':   // full copy of the café's data as one file (staff passwords left out)
    require_staff('dev');
    $data = ['pixberry_backup' => PB_VERSION, 'made_at' => date('c'), 'site' => site_host()];
    foreach (['pb_settings', 'pb_tables', 'pb_items', 'pb_orders', 'pb_qr_orders', 'pb_customers', 'pb_cubes'] as $t) $data[$t] = q("SELECT * FROM $t")->fetchAll();
    $data['pb_staff'] = q('SELECT id, username, name, role, active, created_at FROM pb_staff')->fetchAll();
    foreach ($data['pb_settings'] as &$r) { if (in_array($r['k'], ['dev_pass', 'hub_key'], true)) $r['v'] = '""';
        if ($r['k'] === 'ai') { $x = json_decode($r['v'], true) ?: []; $x['key'] = ''; $r['v'] = json_encode($x); } } unset($r);
    header('Content-Type: application/json; charset=utf-8');
    header('Content-Disposition: attachment; filename="pixberry-backup-' . date('Y-m-d') . '.json"');
    echo json_encode($data, JSON_UNESCAPED_UNICODE); exit;

// ================= Import from other software (Petpooja, RenovaERP, Excel …) =================
case 'import_rows':   // rows already mapped to our columns in the browser; existing data is never deleted
    require_staff('setup');
    if ($method !== 'POST') fail('POST only', 405);
    $type = (string)($b['type'] ?? ''); $rows = array_slice((array)($b['rows'] ?? []), 0, 1000);
    $num = fn($v) => (float)str_replace([',', '₹', 'Rs.', 'Rs', 'INR', ' '], '', (string)$v);
    $added = 0; $updated = 0; $skipped = 0;
    if ($type === 'menu') {
        foreach ($rows as $r) {
            $name = mb_substr(trim((string)($r['name'] ?? '')), 0, 80); $price = $num($r['price'] ?? '');
            if ($name === '' || $price < 0 || $price > 1000000 || trim((string)($r['price'] ?? '')) === '') { $skipped++; continue; }
            $cat = mb_substr(trim((string)($r['cat'] ?? '')), 0, 40) ?: 'Menu';
            $d = strtolower(trim((string)($r['diet'] ?? '')));
            $diet = str_contains($d, 'egg') ? 'egg' : (preg_match('/non|chicken|mutton|fish|meat|prawn|nv/', $d) ? 'nonveg' : 'veg');
            $desc = mb_substr(trim((string)($r['desc'] ?? '')), 0, 200);
            $ex = q('SELECT id FROM pb_items WHERE name = ? AND cat = ?', [$name, $cat])->fetch();
            if ($ex) { q('UPDATE pb_items SET price = ?, diet = ?, descr = IF(? = \'\', descr, ?) WHERE id = ?', [round($price, 2), $diet, $desc, $desc, $ex['id']]); $updated++; }
            else { q('INSERT INTO pb_items (name, price, cat, diet, descr) VALUES (?,?,?,?,?)', [$name, round($price, 2), $cat, $diet, $desc]); $added++; }
        }
    } elseif ($type === 'customers') {
        foreach ($rows as $r) {
            $ph = clean_phone((string)($r['phone'] ?? '')); if ($ph === '') { $skipped++; continue; }
            $exists = (bool)q('SELECT 1 FROM pb_customers WHERE phone = ?', [$ph])->fetchColumn();
            // importing twice never doubles numbers: keep the larger of what we have and what came in
            q('INSERT INTO pb_customers (phone, name, visits, spent, points, notes) VALUES (?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE name = IF(name = \'\', VALUES(name), name), visits = GREATEST(visits, VALUES(visits)), spent = GREATEST(spent, VALUES(spent)),
               points = GREATEST(points, VALUES(points)), notes = IF(notes = \'\', VALUES(notes), notes)',
              [$ph, mb_substr(trim((string)($r['name'] ?? '')), 0, 80), max(0, (int)$num($r['visits'] ?? 0)), max(0, round($num($r['spent'] ?? 0), 2)),
               max(0, (int)$num($r['points'] ?? 0)), mb_substr(trim((string)($r['notes'] ?? '')), 0, 200)]);
            $exists ? $updated++ : $added++;
        }
    } else fail('Choose what to import.');
    out(['added' => $added, 'updated' => $updated, 'skipped' => $skipped]);

default:
    fail('Unknown action', 404);
}
