<?php
// QR menu: customers scan a café's QR code, add offer items and combos to a cart, enter a promo
// code and place an order. Owners manage offer items, see orders and download the QR code.
declare(strict_types=1);

const ORDER_STATUSES = ['new', 'accepted', 'ready', 'done', 'cancelled'];

function site_url(): string
{
    $host = preg_replace('/[^A-Za-z0-9.\-:\[\]]/', '', $_SERVER['HTTP_HOST'] ?? 'localhost');
    return (is_https() ? 'https://' : 'http://') . $host;
}
function menu_url(int $cafeId, string $table = ''): string
{
    return site_url() . '/menu?c=' . $cafeId . ($table !== '' ? '&t=' . rawurlencode($table) : '');
}

function public_item(array $i): array
{
    return ['id' => (int) $i['id'], 'name' => $i['name'], 'description' => $i['description'], 'price' => (int) $i['price'],
        'originalPrice' => $i['original_price'] === null ? null : (int) $i['original_price'], 'photo' => $i['photo'],
        'active' => (bool) $i['active'], 'sample' => (bool) $i['sample']];
}

/** How much a coupon takes off: explicit fields first, else read from the badge ("20%", "₹150"). */
function coupon_discount(array $o): ?array
{
    $type = $o['discount_type'] ?? '';
    $value = $o['discount_value'] ?? null;
    if (in_array($type, ['percent', 'flat'], true) && $value > 0) return ['type' => $type, 'value' => (int) $value];
    $badge = (string) $o['badge'];
    if (preg_match('/^(\d{1,2})\s*%$/u', $badge, $m)) return ['type' => 'percent', 'value' => (int) $m[1]];
    if (preg_match('/^(?:₹|rs\.?\s*)(\d{1,5})$/iu', $badge, $m)) return ['type' => 'flat', 'value' => (int) $m[1]];
    return null;
}
function discount_label(array $d): string { return $d['type'] === 'percent' ? "{$d['value']}% off" : "₹{$d['value']} off"; }
function min_bill(array $o): int
{
    if ($o['min_bill'] ?? null) return (int) $o['min_bill'];
    // Older coupons: "Minimum bill ₹400" / "Bill above ₹1,000" in the terms.
    if (preg_match('/(?:minimum bill|min(?:imum)?\.? bill|bill above|above)\s*(?:of\s*)?(?:₹|rs\.?\s*)\s*([\d,]{2,7})/iu', (string) $o['terms'], $m)) return (int) str_replace(',', '', $m[1]);
    return 0;
}

function menu_cafe(?int $id): array
{
    $c = $id ? one('SELECT * FROM cafes WHERE id = ?', [$id]) : null;
    if (!$c) throw new HttpError(404, 'This menu could not be found. Please scan the QR code again.');
    return $c;
}

/** Prices the cart on the server. Lines: [{type: item|combo, id, qty}]. */
function price_cart(array $cafe, $linesIn, string $promoIn): array
{
    if (!is_array($linesIn) || !$linesIn) throw new HttpError(400, 'Your order is empty. Add something from the menu first.');
    if (count($linesIn) > 30) throw new HttpError(400, 'That is a very big order. Please order in two parts.');
    $lines = []; $subtotal = 0;
    foreach ($linesIn as $l) {
        $type = ($l['type'] ?? '') === 'combo' ? 'combo' : 'item';
        $id = int_or_null($l['id'] ?? null);
        $qty = int_or_null($l['qty'] ?? null);
        if (!$id || !$qty) continue;
        if ($qty > 20) throw new HttpError(400, 'At most 20 of one thing per order.');
        if ($type === 'item') {
            $row = one('SELECT * FROM menu_items WHERE id = ? AND cafe_id = ? AND active = 1', [$id, $cafe['id']]);
            if (!$row) throw new HttpError(409, 'Something in your order is no longer available. Please check the menu again.');
            $name = $row['name']; $price = (int) $row['price'];
        } else {
            $row = one(OFFER_SELECT . " WHERE o.id = ? AND o.cafe_id = ? AND o.kind = 'combo' AND o.price IS NOT NULL AND " . LIVE, [$id, $cafe['id'], today()]);
            if (!$row) throw new HttpError(409, 'A combo in your order is no longer available. Please check the menu again.');
            $name = $row['title']; $price = (int) $row['price'];
        }
        $lines[] = ['type' => $type, 'id' => $id, 'name' => $name, 'price' => $price, 'qty' => $qty, 'amount' => $price * $qty];
        $subtotal += $price * $qty;
    }
    if (!$lines) throw new HttpError(400, 'Your order is empty. Add something from the menu first.');

    $promo = ['code' => '', 'ok' => false, 'message' => '', 'label' => '', 'claimId' => null];
    $discount = 0;
    $code = strtoupper(preg_replace('/\s+/', '', $promoIn));
    if ($code !== '') {
        $promo['code'] = $code;
        $coupon = null; $claim = null;
        // Vouchers are claimed on PomCaff (code PC-XXXX-XXXX) and work only on this café's QR order.
        if (!preg_match('/^PC-[0-9A-F]{4}-[0-9A-F]{4}$/', $code)) $promo['message'] = 'Enter your PomCaff coupon code. It looks like PC-1A2B-3C4D.';
        else {
            $claim = one('SELECT * FROM claims WHERE code = ?', [$code]);
            if ($claim) $coupon = one(OFFER_SELECT . ' WHERE o.id = ?', [$claim['offer_id']]);
            if (!$claim || !$coupon || (int) $coupon['cafe_id'] !== (int) $cafe['id']) { $promo['message'] = "This coupon isn't for {$cafe['name']}."; $coupon = null; }
            elseif ($claim['status'] === 'redeemed') $promo['message'] = 'This coupon has already been used.';
            elseif ($coupon['kind'] !== 'coupon') $promo['message'] = 'This code is for a combo. Add the combo to your order instead.';
            elseif (!$coupon['active'] || ($coupon['valid_until'] && $coupon['valid_until'] < today())) $promo['message'] = 'This coupon has ended.';
        }
        if ($coupon && $promo['message'] === '') {
            $d = coupon_discount($coupon);
            $min = min_bill($coupon);
            if (!$d) $promo['message'] = 'This coupon has no discount set. Please ask the café.';
            elseif ($subtotal < $min) $promo['message'] = "Add ₹" . ($min - $subtotal) . " more to use this code (minimum bill ₹$min).";
            else {
                $discount = $d['type'] === 'percent' ? intdiv($subtotal * $d['value'], 100) : min($d['value'], $subtotal);
                $promo = ['code' => $code, 'ok' => true, 'message' => discount_label($d) . ' applied: ' . $coupon['title'], 'label' => discount_label($d), 'claimId' => $claim ? (int) $claim['id'] : null];
            }
        }
    }
    return ['lines' => $lines, 'subtotal' => $subtotal, 'discount' => $discount, 'total' => $subtotal - $discount, 'promo' => $promo];
}

function public_order(array $o, bool $forOwner = false): array
{
    $r = ['number' => (int) $o['id'], 'status' => $o['status'], 'lines' => json_decode($o['lines'], true), 'subtotal' => (int) $o['subtotal'],
        'discount' => (int) $o['discount'], 'total' => (int) $o['total'], 'promoCode' => $o['promo_code'], 'promoLabel' => $o['promo_label'],
        'table' => $o['table_no'], 'name' => $o['name'], 'note' => $o['note'], 'createdAt' => (int) $o['created_at'], 'updatedAt' => (int) $o['updated_at']];
    if ($forOwner) $r += ['id' => (int) $o['id'], 'phone' => $o['phone']];
    return $r;
}

function menu_route(string $method, string $path): void
{
    $route = $method . ' ' . preg_replace('#(?<=/)\d+(?=/|$)#', ':id', $path);
    preg_match_all('#(?<=/)\d+(?=/|$)#', $path, $nums);
    $id = isset($nums[0][0]) ? (int) $nums[0][0] : null;

    if ($method === 'GET' && preg_match('#^order/([0-9a-f]{24})$#', $path, $m)) {
        $o = one('SELECT * FROM orders WHERE token = ?', [$m[1]]);
        if (!$o) throw new HttpError(404, 'Order not found.');
        out(['order' => public_order($o), 'cafe' => public_cafe(one('SELECT * FROM cafes WHERE id = ?', [$o['cafe_id']]))]);
    }

    switch ($route) {
        // ---------- customer side (no login needed: they are sitting in the café) ----------
        case 'GET menu/:id':
            $c = menu_cafe($id);
            $items = all('SELECT * FROM menu_items WHERE cafe_id = ? AND active = 1 ORDER BY created_at DESC', [$c['id']]);
            $combos = all(OFFER_SELECT . " WHERE o.cafe_id = ? AND o.kind = 'combo' AND o.price IS NOT NULL AND " . LIVE . ' ORDER BY o.created_at DESC', [$c['id'], today()]);
            $promos = [];
            foreach (all(OFFER_SELECT . " WHERE o.cafe_id = ? AND o.kind = 'coupon' AND " . LIVE . ' ORDER BY o.created_at DESC', [$c['id'], today()]) as $cp) {
                if ($d = coupon_discount($cp)) $promos[] = ['id' => (int) $cp['id'], 'title' => $cp['title'], 'label' => discount_label($d), 'minBill' => min_bill($cp)];
            }
            out(['cafe' => public_cafe($c), 'items' => array_map('public_item', $items), 'combos' => array_map('public_offer', $combos), 'promos' => $promos]);

        case 'POST menu/:id/quote':
            $c = menu_cafe($id); $b = body();
            $q = price_cart($c, $b['lines'] ?? null, str($b['promo'] ?? '', 20));
            unset($q['promo']['claimId']);
            out($q);

        case 'POST menu/:id/order':
            $c = menu_cafe($id); $b = body();
            $name = str($b['name'] ?? '', 60);
            $table = str($b['table'] ?? '', 12);
            if ($name === '') throw new HttpError(400, 'Please add your name so the café can call you.');
            if ($table === '') throw new HttpError(400, 'Please add your table number (or write “takeaway”).');
            $phone = ($b['phone'] ?? '') !== '' ? (norm_phone($b['phone']) ?? throw new HttpError(400, 'That mobile number does not look right.')) : '';
            if (one('SELECT COUNT(*) n FROM orders WHERE ip = ? AND created_at > ?', [client_ip(), now_ms() - 3600000])['n'] >= 20)
                throw new HttpError(429, 'Too many orders from this device. Please ask the staff.');
            $q = price_cart($c, $b['lines'] ?? null, str($b['promo'] ?? '', 20));
            if ($q['promo']['code'] !== '' && !$q['promo']['ok']) throw new HttpError(400, $q['promo']['message']);
            $order = tx(function () use ($c, $q, $name, $table, $phone, $b) {
                if ($q['promo']['claimId']) {
                    // A PomCaff coupon code works once: mark it used with this order.
                    $done = q("UPDATE claims SET status = 'redeemed', redeemed_at = ? WHERE id = ? AND status = 'active'", [now_ms(), $q['promo']['claimId']])->rowCount();
                    if (!$done) throw new HttpError(409, 'This code has already been used.');
                }
                $token = bin2hex(random_bytes(12));
                $oid = run('INSERT INTO orders (cafe_id, token, name, phone, table_no, note, lines, subtotal, discount, total, promo_code, promo_label, claim_id, ip, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                    [$c['id'], $token, $name, $phone, $table, str($b['note'] ?? '', 200), json_encode($q['lines'], JSON_UNESCAPED_UNICODE), $q['subtotal'], $q['discount'], $q['total'],
                     $q['promo']['ok'] ? $q['promo']['code'] : '', $q['promo']['ok'] ? $q['promo']['label'] : '', $q['promo']['claimId'], client_ip(), now_ms(), now_ms()]);
                return one('SELECT * FROM orders WHERE id = ?', [$oid]);
            });
            out(['order' => public_order($order), 'token' => $order['token']]);

        // ---------- café owner ----------
        case 'GET partner/items':
            $c = my_cafe(require_role('owner'));
            out(['items' => array_map('public_item', all('SELECT * FROM menu_items WHERE cafe_id = ? ORDER BY created_at DESC', [$c['id']]))]);

        case 'POST partner/items':
        case 'PATCH partner/items/:id':
            $c = my_cafe(require_role('owner')); $b = body();
            if ($method === 'PATCH') {
                $it = one('SELECT * FROM menu_items WHERE id = ? AND cafe_id = ?', [$id, $c['id']]);
                if (!$it) throw new HttpError(404, 'Item not found.');
                if (array_keys($b) === ['active'] && is_bool($b['active'])) {
                    run('UPDATE menu_items SET active = ? WHERE id = ?', [$b['active'] ? 1 : 0, $id]);
                    out(['item' => public_item(one('SELECT * FROM menu_items WHERE id = ?', [$id]))]);
                }
            }
            $name = str($b['name'] ?? '', 60);
            $price = int_or_null($b['price'] ?? null);
            $orig = int_or_null($b['originalPrice'] ?? null);
            if ($name === '') throw new HttpError(400, 'Give the item a name.');
            if (!$orig) throw new HttpError(400, 'Add the real rate in ₹.');
            if (!$price) throw new HttpError(400, 'Add the offer rate in ₹.');
            if ($price >= $orig) throw new HttpError(400, 'The offer rate must be lower than the real rate.');
            $f = [$name, str($b['description'] ?? '', 200), $price, $orig, photo_path($b['photo'] ?? '')];
            if ($method === 'PATCH') {
                run('UPDATE menu_items SET name=?, description=?, price=?, original_price=?, photo=? WHERE id = ?', [...$f, $id]);
            } else {
                if (one('SELECT COUNT(*) n FROM menu_items WHERE cafe_id = ?', [$c['id']])['n'] >= 100) throw new HttpError(400, 'You can have up to 100 offer items.');
                $id = run('INSERT INTO menu_items (cafe_id, name, description, price, original_price, photo, created_at) VALUES (?,?,?,?,?,?,?)', [$c['id'], ...$f, now_ms()]);
            }
            out(['item' => public_item(one('SELECT * FROM menu_items WHERE id = ?', [$id]))]);

        case 'DELETE partner/items/:id':
            $c = my_cafe(require_role('owner'));
            run('DELETE FROM menu_items WHERE id = ? AND cafe_id = ?', [$id, $c['id']]);
            out(['ok' => true]);

        case 'GET partner/orders':
            $c = my_cafe(require_role('owner'));
            $rows = all("SELECT * FROM orders WHERE cafe_id = ? AND (status IN ('new','accepted','ready') OR created_at > ?) ORDER BY created_at DESC LIMIT 200", [$c['id'], now_ms() - 2 * 86400000]);
            $today = one('SELECT COUNT(*) n, COALESCE(SUM(total), 0) sales, COALESCE(SUM(discount), 0) saved FROM orders WHERE cafe_id = ? AND status != ? AND created_at > ?',
                [$c['id'], 'cancelled', (intdiv(time() + 19800, 86400) * 86400 - 19800) * 1000]);
            out(['orders' => array_map(fn($o) => public_order($o, true), $rows), 'today' => ['orders' => (int) $today['n'], 'sales' => (int) $today['sales'], 'saved' => (int) $today['saved']]]);

        case 'PATCH partner/orders/:id':
            $c = my_cafe(require_role('owner'));
            $st = body()['status'] ?? '';
            if (!in_array($st, ORDER_STATUSES, true)) throw new HttpError(400, 'Unknown status.');
            $o = one('SELECT * FROM orders WHERE id = ? AND cafe_id = ?', [$id, $c['id']]);
            if (!$o) throw new HttpError(404, 'Order not found.');
            run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', [$st, now_ms(), $id]);
            if ($st === 'cancelled' && $o['claim_id']) run("UPDATE claims SET status = 'active', redeemed_at = NULL WHERE id = ?", [$o['claim_id']]);
            out(['order' => public_order(one('SELECT * FROM orders WHERE id = ?', [$id]), true)]);

        case 'GET partner/qr':
            $c = my_cafe(require_role('owner'));
            $table = str($_GET['t'] ?? '', 12);
            $url = menu_url((int) $c['id'], $table);
            if (($_GET['format'] ?? '') === 'url') out(['url' => $url]);
            require_once ROOT . '/vendor/autoload.php';
            $opts = new chillerlan\QRCode\QROptions(['outputType' => 'png', 'scale' => 16, 'outputBase64' => false, 'quietzoneSize' => 2, 'eccLevel' => chillerlan\QRCode\Common\EccLevel::M]);
            $png = (new chillerlan\QRCode\QRCode($opts))->render($url);
            header('Content-Type: image/png');
            header('Cache-Control: private, max-age=300');
            if (!empty($_GET['dl'])) header('Content-Disposition: attachment; filename="pomcaff-menu-qr' . ($table !== '' ? '-table-' . preg_replace('/\W/', '', $table) : '') . '.png"');
            echo $png;
            exit;
    }
}

/** One-time update for vouchers made before discounts were required: read the discount from the
 *  badge ("20%", "₹150") and the minimum bill from the terms; public promo codes are retired. */
function migrate_vouchers(PDO $pdo): void
{
    foreach ($pdo->query("SELECT * FROM offers WHERE kind = 'coupon' AND discount_type = ''")->fetchAll() as $o) {
        $d = coupon_discount($o);
        if ($d) $pdo->prepare('UPDATE offers SET discount_type = ?, discount_value = ?, min_bill = ? WHERE id = ?')->execute([$d['type'], $d['value'], min_bill($o) ?: null, $o['id']]);
    }
    $pdo->exec("UPDATE offers SET promo_code = ''");
}
