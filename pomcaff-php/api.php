<?php
// PomCaff API. .htaccess sends /api/<path> here as ?r=<path>.
declare(strict_types=1);
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/ai.php';
require __DIR__ . '/lib/seed.php';
require __DIR__ . '/lib/admin.php';
require __DIR__ . '/lib/menu.php';
require __DIR__ . '/lib/ai_tools.php';
require __DIR__ . '/lib/games.php';
require __DIR__ . '/lib/reports.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

const TYPES = ['cafe', 'resto', 'hotel', 'bakery'];
const OFFER_SELECT = 'SELECT o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating, c.sample cafe_sample, c.slug cafe_slug FROM offers o JOIN cafes c ON c.id = o.cafe_id';
const LIVE = "(o.prize = 0 AND o.active = 1 AND (o.valid_until IS NULL OR o.valid_until >= ?) AND (o.kind = 'combo' OR o.discount_type != ''))";

function today(): string { return gmdate('Y-m-d', time() + 19800); }   // India date
function photo_path($v): string { $s = str($v, 200); return preg_match('#^/(uploads|img)/[\w.-]+\.(jpe?g|png|webp)$#i', $s) ? $s : ''; }
function out($data, int $status = 200): never { http_response_code($status); echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }

function public_offer(array $o): array
{
    return [
        'id' => (int) $o['id'], 'kind' => $o['kind'], 'title' => $o['title'], 'description' => $o['description'], 'badge' => $o['badge'], 'unit' => $o['unit'],
        'items' => $o['items'], 'price' => $o['price'] === null ? null : (int) $o['price'], 'originalPrice' => $o['original_price'] === null ? null : (int) $o['original_price'],
        'terms' => $o['terms'], 'validUntil' => $o['valid_until'], 'photo' => $o['photo'] ?: $o['cafe_photo'], 'sample' => (bool) $o['sample'], 'ai' => (bool) $o['ai'],
        'active' => (bool) $o['active'], 'createdAt' => (int) $o['created_at'],
        'promoCode' => $o['promo_code'] ?? '', 'discountType' => $o['discount_type'] ?? '', 'discountValue' => isset($o['discount_value']) ? (int) $o['discount_value'] : null,
        'minBill' => isset($o['min_bill']) ? (int) $o['min_bill'] : null,
        'validDays' => isset($o['valid_days']) ? (int) $o['valid_days'] : null, 'stock' => isset($o['stock']) ? (int) $o['stock'] : null,
        'cafe' => ['id' => (int) $o['cafe_id'], 'slug' => $o['cafe_slug'] ?? '', 'name' => $o['cafe_name'], 'type' => $o['type'], 'area' => $o['area'], 'city' => $o['city'], 'rating' => $o['rating'] === null ? null : (float) $o['rating']],
    ];
}
function public_cafe(array $c): array
{
    $r = ['id' => (int) $c['id'], 'name' => $c['name'], 'type' => $c['type'], 'area' => $c['area'], 'city' => $c['city'], 'address' => $c['address'], 'about' => $c['about'],
        'photo' => $c['photo'], 'rating' => $c['rating'] === null ? null : (float) $c['rating'], 'ratingCount' => (int) ($c['rating_count'] ?? 0), 'sample' => (bool) $c['sample'],
        'slug' => $c['slug'] ?? '', 'portal' => portal_url($c), 'web' => cafe_web($c), 'phone' => $c['phone'] ?? '', 'hours' => cafe_hours($c), 'hoursText' => hours_text($c), 'open' => cafe_open($c)];
    if (isset($c['offers'])) $r['offers'] = (int) $c['offers'];
    return $r;
}
/** A café's page on this site: /c/slug (works on any domain). */
function portal_url(array $c): string { return ($c['slug'] ?? '') !== '' ? '/c/' . $c['slug'] : '/cafe?id=' . (int) $c['id']; }
/** The café's own web address, slug.osbo.info, when cafe_domain is set in config.php. */
function cafe_web(array $c): ?string
{
    $dom = strtolower(trim((string) cfg('cafe_domain')));
    return ($c['slug'] ?? '') !== '' && preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/', $dom) ? 'https://' . $c['slug'] . '.' . $dom : null;
}
function my_cafe(array $u): array
{
    $c = one('SELECT * FROM cafes WHERE owner_id = ?', [$u['id']]);
    if (!$c) throw new HttpError(404, 'No café is linked to this account.');
    return $c;
}
function my_offer(array $u, $id): array
{
    $o = one('SELECT o.* FROM offers o JOIN cafes c ON c.id = o.cafe_id WHERE o.id = ? AND c.owner_id = ?', [int_or_null($id), $u['id']]);
    if (!$o) throw new HttpError(404, 'Offer not found.');
    return $o;
}
/** Cafés give only the basics; the site writes the card text so every offer looks the same.
 *  Combo: items, real rate, offer rate (+ optional name). Voucher: % or ₹ off, minimum bill. */
function offer_fields(array $b, string $kind, array $cafe): array
{
    $until = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($b['validUntil'] ?? '')) ? $b['validUntil'] : null;
    if ($until !== null && $until < today()) throw new HttpError(400, 'The end date has already passed.');
    $f = ['photo' => photo_path($b['photo'] ?? ''), 'ai' => 0, 'promo_code' => '', 'valid_until' => $until, 'valid_days' => null, 'stock' => null];
    if ($kind === 'combo') {
        $items = array_values(array_filter(array_map(fn($x) => mb_substr(trim($x), 0, 40), preg_split('/\s*(?:\+|,|\n)\s*/u', str($b['items'] ?? '', 200))), fn($x) => $x !== ''));
        $price = int_or_null($b['price'] ?? null); $real = int_or_null($b['originalPrice'] ?? null);
        if (count($items) < 2) throw new HttpError(400, 'List at least two items in the combo, like “Latte + Croissant”.');
        if (count($items) > 6) throw new HttpError(400, 'A combo can have up to 6 items.');
        if (!$real) throw new HttpError(400, 'Add the real rate (what the items cost without the offer).');
        if (!$price) throw new HttpError(400, 'Add the offer rate.');
        if ($price >= $real) throw new HttpError(400, 'The offer rate must be lower than the real rate.');
        $list = count($items) > 1 ? implode(', ', array_slice($items, 0, -1)) . ' and ' . end($items) : $items[0];
        return $f + ['title' => str($b['title'] ?? '', 60) ?: mb_substr(implode(' & ', array_slice($items, 0, 2)) . (count($items) > 2 ? ' combo' : ''), 0, 60),
            'description' => mb_substr("$list for ₹$price instead of ₹$real.", 0, 240), 'badge' => "₹$price", 'unit' => 'COMBO',
            'items' => implode(' + ', $items), 'price' => $price, 'original_price' => $real,
            'terms' => "Order it from {$cafe['name']}'s QR menu on PomCaff.", 'discount_type' => '', 'discount_value' => null, 'min_bill' => null];
    }
    $type = in_array($b['discountType'] ?? '', ['percent', 'flat'], true) ? $b['discountType'] : '';
    $value = int_or_null($b['discountValue'] ?? null);
    $min = int_or_null($b['minBill'] ?? null) ?: null;
    if ($type === '') throw new HttpError(400, 'Choose % off or ₹ off.');
    if ($type === 'percent' && (!$value || $value > 90)) throw new HttpError(400, 'Percent off must be between 1 and 90.');
    if ($type === 'flat' && !$value) throw new HttpError(400, 'Add the ₹ amount off.');
    if ($type === 'flat' && $min !== null && $value >= $min) throw new HttpError(400, 'The minimum bill must be more than the ₹ off.');
    // Every coupon has a limited life: an end date (at most a year away) and how long a won code lasts.
    if ($until === null) throw new HttpError(400, 'Set the last date this coupon can be won.');
    if ($until > gmdate('Y-m-d', time() + 19800 + 366 * 86400)) throw new HttpError(400, 'The end date can be at most one year away.');
    $days = int_or_null($b['validDays'] ?? null) ?? setting('code_valid_days');
    if ($days < 1 || $days > 90) throw new HttpError(400, 'A won code can last 1 to 90 days.');
    $stock = ($b['stock'] ?? '') === '' || $b['stock'] === null ? null : int_or_null($b['stock']);
    if ($stock !== null && ($stock < 1 || $stock > 100000)) throw new HttpError(400, 'How many can be won must be at least 1 (or leave it empty for no limit).');
    $f['valid_days'] = $days; $f['stock'] = $stock;
    $label = $type === 'percent' ? "$value% off" : "₹$value off";
    return $f + ['title' => ucfirst($label) . ' your order', 'description' => "Win it on the PomCaff wheel with a QR order at {$cafe['name']}, then use it on your next QR order there" . ($min ? " of ₹$min or more" : '') . '.',
        'badge' => $type === 'percent' ? "$value%" : "₹$value", 'unit' => 'OFF', 'items' => '', 'price' => null, 'original_price' => null,
        'terms' => "Won codes last $days day" . ($days > 1 ? 's' : '') . ' · Only on QR orders' . ($min ? " · Minimum bill ₹$min" : '') . ' · One use',
        'discount_type' => $type, 'discount_value' => $value, 'min_bill' => $min];
}
/** Saves an uploaded photo (data URL in the body) and returns its /uploads/ path. */
function save_upload(): string
{
    if (!preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$#', (string) (body()['dataUrl'] ?? ''), $m))
        throw new HttpError(400, 'Please upload a JPG, PNG or WebP photo.');
    $buf = base64_decode($m[2], true);
    if ($buf === false || strlen($buf) > 5 * 1024 * 1024) throw new HttpError(400, 'Photo is too large (max 5 MB).');
    $info = @getimagesizefromstring($buf);
    $okType = ['jpeg' => IMAGETYPE_JPEG, 'png' => IMAGETYPE_PNG, 'webp' => IMAGETYPE_WEBP][$m[1]];
    if (!$info || $info[2] !== $okType) throw new HttpError(400, 'That file is not a valid image.');
    if (!is_dir(UPLOAD_DIR)) mkdir(UPLOAD_DIR, 0755, true);
    $name = base_convert((string) time(), 10, 36) . '-' . bin2hex(random_bytes(6)) . '.' . ($m[1] === 'jpeg' ? 'jpg' : $m[1]);
    file_put_contents(UPLOAD_DIR . '/' . $name, $buf);
    return '/uploads/' . $name;
}
/** A coupon that has codes is turned off, not deleted, so the codes and their history stay. */
function delete_offer(int $id): array
{
    if (one('SELECT COUNT(*) n FROM claims WHERE offer_id = ?', [$id])['n'] > 0) {
        run('UPDATE offers SET active = 0 WHERE id = ?', [$id]);
        return ['ok' => true, 'archived' => true];
    }
    run('DELETE FROM offers WHERE id = ?', [$id]);
    return ['ok' => true];
}
function offer_by_id(int $id): array { return public_offer(one(OFFER_SELECT . ' WHERE o.id = ?', [$id])); }

try {
    seed_samples();
    seed_games();
    $method = $_SERVER['REQUEST_METHOD'];
    $path = trim((string) ($_GET['r'] ?? ''), '/');
    $seg = $path === '' ? [] : explode('/', $path);
    $route = $method . ' ' . preg_replace('#/\d+$#', '/:id', $path);
    $id = end($seg);

    if (str_starts_with($path, 'admin/')) admin_route($method, substr($path, 6));
    menu_route($method, $path);
    ai_tools_route($method, $path);
    games_route($method, $path);
    reports_route($method, $path);

    switch ($route) {
        // ---------- auth ----------
        case 'POST auth/otp':
            $b = body();
            out(request_otp($b['email'] ?? '', $b['role'] ?? ''));

        case 'POST auth/verify':
            $b = body();
            $role = ($b['role'] ?? '') === 'owner' ? 'owner' : 'customer';
            $email = norm_email($b['email'] ?? '');
            if (!$email) throw new HttpError(400, 'Enter a valid email address.');
            $user = one('SELECT * FROM users WHERE email = ? AND role = ?', [$email, $role]);
            if (!$user && $role === 'owner') throw new HttpError(404, 'This email is not listed as a café owner. Contact PomCaff to list your café.');
            $name = str($b['name'] ?? '', 60);
            if (!$user && $name === '') throw new HttpError(400, 'Please tell us your name.');
            check_otp($email, $role, $b['code'] ?? '');
            if (!$user) {
                $uid = run('INSERT INTO users (email, role, name, created_at) VALUES (?,?,?,?)', [$email, 'customer', $name, now_ms()]);
                $user = one('SELECT * FROM users WHERE id = ?', [$uid]);
            }
            start_session((int) $user['id']);
            out(['user' => ['id' => (int) $user['id'], 'name' => $user['name'], 'role' => $user['role'], 'email' => $user['email']], 'created' => !empty($uid)]);

        case 'POST auth/logout':
            end_session();
            out(['ok' => true]);

        case 'GET me':
            $u = current_user();
            $cafe = $u && $u['role'] === 'owner' ? one('SELECT * FROM cafes WHERE owner_id = ?', [$u['id']]) : null;
            out(['user' => $u, 'cafe' => $cafe ? public_cafe($cafe) : null, 'codeTestMode' => test_mode(), 'spinMinOrder' => setting('spin_min_order')]);

        case 'GET contact':
            out(contact_info());

        case 'GET health':
            out(['ok' => true]);

        // ---------- public browsing ----------
        case 'GET offers':
            $where = [LIVE]; $p = [today()];
            if (in_array($_GET['kind'] ?? '', ['coupon', 'combo'], true)) { $where[] = 'o.kind = ?'; $p[] = $_GET['kind']; }
            if (in_array($_GET['type'] ?? '', TYPES, true)) { $where[] = 'c.type = ?'; $p[] = $_GET['type']; }
            if ($cid = int_or_null($_GET['cafe'] ?? null)) { $where[] = 'o.cafe_id = ?'; $p[] = $cid; }
            $qs = str($_GET['q'] ?? '', 60);
            if ($qs !== '') { $where[] = '(o.title LIKE ? OR o.items LIKE ? OR c.name LIKE ? OR c.area LIKE ?)'; array_push($p, "%$qs%", "%$qs%", "%$qs%", "%$qs%"); }
            $rows = all(OFFER_SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY o.sample ASC, o.created_at DESC LIMIT 200', $p);
            out(['offers' => array_map('public_offer', $rows)]);

        case 'GET offers/featured':
            $rows = all(OFFER_SELECT . ' WHERE ' . LIVE . " AND o.photo != '' ORDER BY o.sample ASC, o.created_at DESC LIMIT 8", [today()]);
            out(['offers' => array_map('public_offer', $rows)]);

        case 'GET cafes':
            $where = ['1=1']; $p = [today()];
            if (in_array($_GET['type'] ?? '', TYPES, true)) { $where[] = 'c.type = ?'; $p[] = $_GET['type']; }
            $rows = all('SELECT c.*, (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id AND ' . LIVE . ') offers FROM cafes c WHERE '
                . implode(' AND ', $where) . ' ORDER BY c.sample ASC, offers DESC, c.created_at DESC LIMIT 200', $p);
            out(['cafes' => array_values(array_map('public_cafe', array_filter($rows, fn($c) => $c['offers'] > 0 || $c['photo'] !== '')))]);

        case 'GET cafes/:id':
        case 'GET portal':
            // A café's page: /cafe?id=, /c/slug or slug.osbo.info (the slug comes from the address).
            $slug = strtolower(str($_GET['s'] ?? '', 40));
            $dom = strtolower(trim((string) cfg('cafe_domain')));
            if ($slug === '' && $dom !== '' && preg_match('/^([a-z0-9-]{1,30})\.' . preg_quote($dom, '/') . '(:\d+)?$/', strtolower($_SERVER['HTTP_HOST'] ?? ''), $hm)) $slug = $hm[1];
            $c = $route === 'GET portal' ? one("SELECT * FROM cafes WHERE slug = ? AND slug != ''", [$slug])
                : one('SELECT * FROM cafes WHERE id = ?', [int_or_null($id)]);
            if (!$c) throw new HttpError(404, 'Café not found.');
            $rows = all(OFFER_SELECT . ' WHERE o.cafe_id = ? AND ' . LIVE . ' ORDER BY o.created_at DESC', [$c['id'], today()]);
            $reviews = all("SELECT name, stars, comment, created_at FROM ratings WHERE cafe_id = ? AND comment != '' ORDER BY created_at DESC LIMIT 6", [$c['id']]);
            out(['cafe' => public_cafe($c), 'offers' => array_map('public_offer', $rows),
                'combos' => array_values(array_map('public_offer', array_filter($rows, fn($o) => $o['kind'] === 'combo'))),
                'win' => wheel_coupons((int) $c['id']), 'spinMinOrder' => setting('spin_min_order'),
                'items' => array_map('public_item', all('SELECT * FROM menu_items WHERE cafe_id = ? AND active = 1 ORDER BY created_at DESC LIMIT 12', [$c['id']])),
                'reviews' => array_map(fn($r) => ['name' => $r['name'], 'stars' => (int) $r['stars'], 'comment' => $r['comment'], 'at' => (int) $r['created_at']], $reviews)]);

        // ---------- diners ----------
        case 'GET claims':
            $u = require_role('customer');
            // Codes the diner won. Status: active, redeemed (already used) or expired.
            $rows = all('SELECT cl.code, cl.status cl_status, cl.created_at claimed_at, cl.redeemed_at, cl.expires_on, o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating
                FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id WHERE cl.user_id = ? ORDER BY cl.created_at DESC', [$u['id']]);
            out(['claims' => array_map(fn($x) => ['code' => $x['code'], 'status' => claim_state(['status' => $x['cl_status'], 'expires_on' => $x['expires_on']]),
                'claimedAt' => (int) $x['claimed_at'], 'expiresOn' => $x['expires_on'],
                'redeemedAt' => $x['redeemed_at'] === null ? null : (int) $x['redeemed_at'], 'offer' => public_offer($x)], $rows)]);

        case 'GET for-you':
            $u = require_role('customer');
            $offers = all(OFFER_SELECT . ' WHERE ' . LIVE . ' ORDER BY o.created_at DESC LIMIT 120', [today()]);
            $history = all('SELECT cl.offer_id, o.title, o.cafe_id, c.name cafe_name, c.type FROM claims cl JOIN offers o ON o.id = cl.offer_id
                JOIN cafes c ON c.id = o.cafe_id WHERE cl.user_id = ? ORDER BY cl.created_at DESC', [$u['id']]);
            $res = pick_for_you($u['id'], $offers, $history);
            $byId = array_column($offers, null, 'id');
            out(['ai' => $res['ai'], 'picks' => array_map(fn($p) => ['reason' => $p['reason'], 'offer' => public_offer($byId[$p['id']])], $res['picks'])]);

        // ---------- café owners ----------
        case 'GET partner/offers':
            $u = require_role('owner'); $c = my_cafe($u);
            $rows = all(OFFER_SELECT . ' WHERE o.cafe_id = ? AND o.prize = 0 ORDER BY o.created_at DESC', [$c['id']]);
            $counts = array_column(all("SELECT offer_id, COUNT(*) n, SUM(status = 'redeemed') used FROM claims WHERE offer_id IN (SELECT id FROM offers WHERE cafe_id = ?) GROUP BY offer_id", [$c['id']]), null, 'offer_id');
            out(['offers' => array_map(fn($o) => public_offer($o) + ['claims' => (int) ($counts[$o['id']]['n'] ?? 0), 'redeemed' => (int) ($counts[$o['id']]['used'] ?? 0)], $rows)]);

        case 'POST partner/offers':
            $u = require_role('owner'); $c = my_cafe($u); $b = body();
            $kind = ($b['kind'] ?? '') === 'combo' ? 'combo' : 'coupon';
            if (one('SELECT COUNT(*) n FROM offers WHERE cafe_id = ?', [$c['id']])['n'] >= 50) throw new HttpError(400, 'You can have up to 50 offers. Delete an old one first.');
            $f = offer_fields($b, $kind, $c);
            $newId = run('INSERT INTO offers (cafe_id, kind, title, description, badge, unit, items, price, original_price, terms, valid_until, photo, ai, promo_code, discount_type, discount_value, min_bill, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                [$c['id'], $kind, $f['title'], $f['description'], $f['badge'], $f['unit'], $f['items'], $f['price'], $f['original_price'], $f['terms'], $f['valid_until'], $f['photo'], $f['ai'], $f['promo_code'], $f['discount_type'], $f['discount_value'], $f['min_bill'], now_ms()]);
            run('UPDATE offers SET valid_days = ?, stock = ? WHERE id = ?', [$f['valid_days'], $f['stock'], $newId]);
            out(['offer' => offer_by_id($newId)]);

        case 'PATCH partner/offers/:id':
            $u = require_role('owner'); $o = my_offer($u, $id); $b = body();
            if (array_keys($b) === ['active'] && is_bool($b['active'])) {
                run('UPDATE offers SET active = ? WHERE id = ?', [$b['active'] ? 1 : 0, $o['id']]);
            } else {
                $f = offer_fields($b, $o['kind'], one('SELECT * FROM cafes WHERE id = ?', [$o['cafe_id']]));
                run('UPDATE offers SET title=?, description=?, badge=?, unit=?, items=?, price=?, original_price=?, terms=?, valid_until=?, photo=?, promo_code=?, discount_type=?, discount_value=?, min_bill=? WHERE id = ?',
                    [$f['title'], $f['description'], $f['badge'], $f['unit'], $f['items'], $f['price'], $f['original_price'], $f['terms'], $f['valid_until'], $f['photo'], $f['promo_code'], $f['discount_type'], $f['discount_value'], $f['min_bill'], $o['id']]);
                run('UPDATE offers SET valid_days = ?, stock = ? WHERE id = ?', [$f['valid_days'], $f['stock'], $o['id']]);
            }
            out(['offer' => offer_by_id((int) $o['id'])]);

        case 'DELETE partner/offers/:id':
            $u = require_role('owner');
            out(delete_offer((int) my_offer($u, $id)['id']));

        case 'PUT partner/cafe':
            $u = require_role('owner'); $c = my_cafe($u); $b = body();
            $name = str($b['name'] ?? '', 80);
            if ($name === '') throw new HttpError(400, 'Café name cannot be empty.');
            if (!in_array($b['type'] ?? '', TYPES, true)) throw new HttpError(400, 'Pick what kind of place it is.');
            $phone = ($b['phone'] ?? '') === '' ? '' : (norm_phone($b['phone']) ?? throw new HttpError(400, 'The café phone number does not look right.'));
            run('UPDATE cafes SET name=?, type=?, area=?, city=?, address=?, about=?, photo=?, phone=?, hours=? WHERE id = ?',
                [$name, $b['type'], str($b['area'] ?? '', 60), str($b['city'] ?? '', 60), str($b['address'] ?? '', 160), str($b['about'] ?? '', 300), photo_path($b['photo'] ?? '') ?: $c['photo'],
                 $phone, array_key_exists('hours', $b) ? hours_input($b['hours']) : $c['hours'], $c['id']]);
            out(['cafe' => public_cafe(one('SELECT * FROM cafes WHERE id = ?', [$c['id']]))]);

        case 'POST partner/upload':
            require_role('owner');
            out(['url' => save_upload()]);

        case 'GET partner/stats':
            $u = require_role('owner'); $c = my_cafe($u);
            $s = one("SELECT COUNT(*) claims, COALESCE(SUM(cl.status = 'redeemed'), 0) redeemed FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE o.cafe_id = ?", [$c['id']]);
            $spins = (int) one('SELECT COUNT(*) n FROM spins WHERE cafe_id = ?', [$c['id']])['n'];
            $live = one('SELECT COUNT(*) n FROM offers o WHERE o.cafe_id = ? AND ' . LIVE, [$c['id'], today()])['n'];
            out(['live' => (int) $live, 'claims' => (int) $s['claims'], 'redeemed' => (int) $s['redeemed'], 'spins' => $spins,
                'wheel' => count(wheel_coupons((int) $c['id'])), 'minOrder' => setting('spin_min_order'), 'portal' => portal_url($c), 'web' => cafe_web($c)]);

        default:
            throw new HttpError(404, 'Not found.');
    }
} catch (HttpError $e) {
    out(['error' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    error_log('[pomcaff] ' . $e);
    out(['error' => 'Something went wrong. Please try again.'], 500);
}
