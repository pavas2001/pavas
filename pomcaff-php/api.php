<?php
// PomCaff API. .htaccess sends /api/<path> here as ?r=<path>.
declare(strict_types=1);
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/ai.php';
require __DIR__ . '/lib/seed.php';
require __DIR__ . '/lib/admin.php';
require __DIR__ . '/lib/menu.php';
require __DIR__ . '/lib/ai_tools.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

const TYPES = ['cafe', 'resto', 'hotel', 'bakery'];
const OFFER_SELECT = 'SELECT o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating, c.sample cafe_sample FROM offers o JOIN cafes c ON c.id = o.cafe_id';
const LIVE = '(o.active = 1 AND (o.valid_until IS NULL OR o.valid_until >= ?))';

function today(): string { return gmdate('Y-m-d'); }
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
        'cafe' => ['id' => (int) $o['cafe_id'], 'name' => $o['cafe_name'], 'type' => $o['type'], 'area' => $o['area'], 'city' => $o['city'], 'rating' => $o['rating'] === null ? null : (float) $o['rating']],
    ];
}
function public_cafe(array $c): array
{
    $r = ['id' => (int) $c['id'], 'name' => $c['name'], 'type' => $c['type'], 'area' => $c['area'], 'city' => $c['city'], 'address' => $c['address'], 'about' => $c['about'],
        'photo' => $c['photo'], 'rating' => $c['rating'] === null ? null : (float) $c['rating'], 'sample' => (bool) $c['sample']];
    if (isset($c['offers'])) $r['offers'] = (int) $c['offers'];
    return $r;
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
function offer_fields(array $b, string $kind): array
{
    $f = [
        'title' => str($b['title'] ?? '', 60), 'description' => str($b['description'] ?? '', 240), 'badge' => str($b['badge'] ?? '', 8), 'unit' => str($b['unit'] ?? '', 10) ?: 'OFF',
        'items' => $kind === 'combo' ? str($b['items'] ?? '', 160) : '', 'price' => $kind === 'combo' ? int_or_null($b['price'] ?? null) : null,
        'original_price' => $kind === 'combo' ? int_or_null($b['originalPrice'] ?? null) : null, 'terms' => str($b['terms'] ?? '', 140), 'photo' => photo_path($b['photo'] ?? ''),
        'valid_until' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($b['validUntil'] ?? '')) ? $b['validUntil'] : null, 'ai' => empty($b['ai']) ? 0 : 1,
    ];
    $f['promo_code'] = $kind === 'coupon' ? strtoupper(preg_replace('/[^A-Za-z0-9]/', '', str($b['promoCode'] ?? '', 16))) : '';
    $f['discount_type'] = $kind === 'coupon' && in_array($b['discountType'] ?? '', ['percent', 'flat'], true) ? $b['discountType'] : '';
    $f['discount_value'] = $f['discount_type'] !== '' ? int_or_null($b['discountValue'] ?? null) : null;
    $f['min_bill'] = $kind === 'coupon' ? int_or_null($b['minBill'] ?? null) : null;
    if ($f['promo_code'] !== '' && strlen($f['promo_code']) < 4) throw new HttpError(400, 'Promo codes need at least 4 letters or numbers.');
    if ($f['promo_code'] !== '' && str_starts_with($f['promo_code'], 'PC')) throw new HttpError(400, 'Promo codes cannot start with “PC”. Pick another code.');
    if ($f['discount_type'] === 'percent' && ($f['discount_value'] < 1 || $f['discount_value'] > 90)) throw new HttpError(400, 'Percent discount must be between 1 and 90.');
    if ($f['discount_type'] === 'flat' && !$f['discount_value']) throw new HttpError(400, 'Add the ₹ amount of the discount.');
    if ($f['title'] === '') throw new HttpError(400, 'Give the offer a title.');
    if ($f['badge'] === '') throw new HttpError(400, 'Add the headline number, like 20% or ₹199.');
    if ($kind === 'combo' && $f['items'] === '') throw new HttpError(400, 'List what is in the combo.');
    return $f;
}
function promo_unique(int $cafeId, string $code, int $exceptId): void
{
    if ($code !== '' && one("SELECT id FROM offers WHERE cafe_id = ? AND UPPER(promo_code) = ? AND id != ?", [$cafeId, $code, $exceptId]))
        throw new HttpError(409, "You already use the promo code $code on another coupon.");
}
function offer_by_id(int $id): array { return public_offer(one(OFFER_SELECT . ' WHERE o.id = ?', [$id])); }

try {
    seed_samples();
    $method = $_SERVER['REQUEST_METHOD'];
    $path = trim((string) ($_GET['r'] ?? ''), '/');
    $seg = $path === '' ? [] : explode('/', $path);
    $route = $method . ' ' . preg_replace('#/\d+$#', '/:id', $path);
    $id = end($seg);

    if (str_starts_with($path, 'admin/')) admin_route($method, substr($path, 6));
    menu_route($method, $path);
    ai_tools_route($method, $path);

    switch ($route) {
        // ---------- auth ----------
        case 'POST auth/otp':
            $b = body();
            out(request_otp($b['phone'] ?? '', $b['role'] ?? '', ($b['mode'] ?? '') === 'signup' ? 'signup' : 'login'));

        case 'POST auth/verify':
            $b = body();
            $role = ($b['role'] ?? '') === 'owner' ? 'owner' : 'customer';
            $phone = norm_phone($b['phone'] ?? '');
            if (!$phone) throw new HttpError(400, 'Enter a valid mobile number.');
            $signup = ($b['mode'] ?? '') === 'signup';
            $user = one('SELECT * FROM users WHERE phone = ? AND role = ?', [$phone, $role]);
            $cafeIn = is_array($b['cafe'] ?? null) ? $b['cafe'] : [];
            if ($signup && !$user) {
                if (str($b['name'] ?? '', 60) === '') throw new HttpError(400, 'Please tell us your name.');
                if ($role === 'owner') {
                    if (str($cafeIn['name'] ?? '', 80) === '') throw new HttpError(400, 'Please enter your café name.');
                    if (!in_array($cafeIn['type'] ?? '', TYPES, true)) throw new HttpError(400, 'Pick what kind of place it is.');
                }
            }
            check_otp($phone, $role, $b['code'] ?? '');
            if (!$user) {
                if (!$signup) throw new HttpError(404, 'No account with this number yet. Please sign up first.');
                $user = tx(function () use ($phone, $role, $b, $cafeIn) {
                    $uid = run('INSERT INTO users (phone, role, name, created_at) VALUES (?,?,?,?)', [$phone, $role, str($b['name'], 60), now_ms()]);
                    if ($role === 'owner')
                        run('INSERT INTO cafes (owner_id, name, type, area, city, created_at) VALUES (?,?,?,?,?,?)',
                            [$uid, str($cafeIn['name'], 80), $cafeIn['type'], str($cafeIn['area'] ?? '', 60), str($cafeIn['city'] ?? '', 60), now_ms()]);
                    return one('SELECT * FROM users WHERE id = ?', [$uid]);
                });
            }
            start_session((int) $user['id']);
            out(['user' => ['id' => (int) $user['id'], 'name' => $user['name'], 'role' => $user['role'], 'phone' => $user['phone']]]);

        case 'POST auth/logout':
            end_session();
            out(['ok' => true]);

        case 'GET me':
            $u = current_user();
            $cafe = $u && $u['role'] === 'owner' ? one('SELECT * FROM cafes WHERE owner_id = ?', [$u['id']]) : null;
            out(['user' => $u, 'cafe' => $cafe ? public_cafe($cafe) : null, 'smsTestMode' => test_mode(), 'ai' => ai_enabled()]);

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
            $c = one('SELECT * FROM cafes WHERE id = ?', [int_or_null($id)]);
            if (!$c) throw new HttpError(404, 'Café not found.');
            $rows = all(OFFER_SELECT . ' WHERE o.cafe_id = ? AND ' . LIVE . ' ORDER BY o.created_at DESC', [$c['id'], today()]);
            out(['cafe' => public_cafe($c), 'offers' => array_map('public_offer', $rows)]);

        // ---------- diners ----------
        case 'POST claims':
            $u = require_role('customer');
            $o = one(OFFER_SELECT . ' WHERE o.id = ? AND ' . LIVE, [int_or_null(body()['offerId'] ?? null), today()]);
            if (!$o) throw new HttpError(404, 'This offer is no longer available.');
            $claim = one('SELECT * FROM claims WHERE user_id = ? AND offer_id = ?', [$u['id'], $o['id']]);
            if (!$claim) {
                $hex = strtoupper(bin2hex(random_bytes(4)));
                run('INSERT INTO claims (user_id, offer_id, code, created_at) VALUES (?,?,?,?)', [$u['id'], $o['id'], 'PC-' . substr($hex, 0, 4) . '-' . substr($hex, 4), now_ms()]);
                $claim = one('SELECT * FROM claims WHERE user_id = ? AND offer_id = ?', [$u['id'], $o['id']]);
            }
            out(['claim' => ['code' => $claim['code'], 'status' => $claim['status'], 'offer' => public_offer($o)]]);

        case 'GET claims':
            $u = require_role('customer');
            $rows = all('SELECT cl.code, cl.status, cl.created_at claimed_at, cl.redeemed_at, o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating
                FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id WHERE cl.user_id = ? ORDER BY cl.created_at DESC', [$u['id']]);
            out(['claims' => array_map(fn($x) => ['code' => $x['code'], 'status' => $x['status'], 'claimedAt' => (int) $x['claimed_at'],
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
            $rows = all(OFFER_SELECT . ' WHERE o.cafe_id = ? ORDER BY o.created_at DESC', [$c['id']]);
            $counts = array_column(all("SELECT offer_id, COUNT(*) n, SUM(status = 'redeemed') used FROM claims WHERE offer_id IN (SELECT id FROM offers WHERE cafe_id = ?) GROUP BY offer_id", [$c['id']]), null, 'offer_id');
            out(['offers' => array_map(fn($o) => public_offer($o) + ['claims' => (int) ($counts[$o['id']]['n'] ?? 0), 'redeemed' => (int) ($counts[$o['id']]['used'] ?? 0)], $rows)]);

        case 'POST partner/offers':
            $u = require_role('owner'); $c = my_cafe($u); $b = body();
            $kind = ($b['kind'] ?? '') === 'combo' ? 'combo' : 'coupon';
            if (one('SELECT COUNT(*) n FROM offers WHERE cafe_id = ?', [$c['id']])['n'] >= 50) throw new HttpError(400, 'You can have up to 50 offers. Delete an old one first.');
            $f = offer_fields($b, $kind);
            promo_unique($c['id'], $f['promo_code'], 0);
            $newId = run('INSERT INTO offers (cafe_id, kind, title, description, badge, unit, items, price, original_price, terms, valid_until, photo, ai, promo_code, discount_type, discount_value, min_bill, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                [$c['id'], $kind, $f['title'], $f['description'], $f['badge'], $f['unit'], $f['items'], $f['price'], $f['original_price'], $f['terms'], $f['valid_until'], $f['photo'], $f['ai'], $f['promo_code'], $f['discount_type'], $f['discount_value'], $f['min_bill'], now_ms()]);
            out(['offer' => offer_by_id($newId)]);

        case 'PATCH partner/offers/:id':
            $u = require_role('owner'); $o = my_offer($u, $id); $b = body();
            if (array_keys($b) === ['active'] && is_bool($b['active'])) {
                run('UPDATE offers SET active = ? WHERE id = ?', [$b['active'] ? 1 : 0, $o['id']]);
            } else {
                $f = offer_fields($b, $o['kind']);
                promo_unique((int) $o['cafe_id'], $f['promo_code'], (int) $o['id']);
                run('UPDATE offers SET title=?, description=?, badge=?, unit=?, items=?, price=?, original_price=?, terms=?, valid_until=?, photo=?, promo_code=?, discount_type=?, discount_value=?, min_bill=? WHERE id = ?',
                    [$f['title'], $f['description'], $f['badge'], $f['unit'], $f['items'], $f['price'], $f['original_price'], $f['terms'], $f['valid_until'], $f['photo'], $f['promo_code'], $f['discount_type'], $f['discount_value'], $f['min_bill'], $o['id']]);
            }
            out(['offer' => offer_by_id((int) $o['id'])]);

        case 'DELETE partner/offers/:id':
            $u = require_role('owner');
            run('DELETE FROM offers WHERE id = ?', [my_offer($u, $id)['id']]);
            out(['ok' => true]);

        case 'PUT partner/cafe':
            $u = require_role('owner'); $c = my_cafe($u); $b = body();
            $name = str($b['name'] ?? '', 80);
            if ($name === '') throw new HttpError(400, 'Café name cannot be empty.');
            if (!in_array($b['type'] ?? '', TYPES, true)) throw new HttpError(400, 'Pick what kind of place it is.');
            run('UPDATE cafes SET name=?, type=?, area=?, city=?, address=?, about=?, photo=? WHERE id = ?',
                [$name, $b['type'], str($b['area'] ?? '', 60), str($b['city'] ?? '', 60), str($b['address'] ?? '', 160), str($b['about'] ?? '', 300), photo_path($b['photo'] ?? '') ?: $c['photo'], $c['id']]);
            out(['cafe' => public_cafe(one('SELECT * FROM cafes WHERE id = ?', [$c['id']]))]);

        case 'POST partner/upload':
            require_role('owner');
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
            out(['url' => '/uploads/' . $name]);

        case 'POST partner/ai/write':
            $u = require_role('owner'); $c = my_cafe($u); $b = body();
            $kind = ($b['kind'] ?? '') === 'combo' ? 'combo' : 'coupon';
            out(['draft' => write_offer($kind, str($b['notes'] ?? '', 600), $c, photo_path($b['photo'] ?? ''), int_or_null($b['price'] ?? null), int_or_null($b['originalPrice'] ?? null))]);

        case 'POST partner/redeem':
            $u = require_role('owner'); $c = my_cafe($u);
            $code = preg_replace('/\s/', '', strtoupper(str(body()['code'] ?? '', 20)));
            $cl = one('SELECT cl.*, o.title, u.name FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN users u ON u.id = cl.user_id WHERE cl.code = ? AND o.cafe_id = ?', [$code, $c['id']]);
            if (!$cl) throw new HttpError(404, 'No coupon with this code at your café.');
            if ($cl['status'] === 'redeemed') throw new HttpError(409, 'Already used on ' . gmdate('j M Y, H:i', intdiv((int) $cl['redeemed_at'], 1000) + 19800) . ' IST.');
            run("UPDATE claims SET status = 'redeemed', redeemed_at = ? WHERE id = ?", [now_ms(), $cl['id']]);
            out(['ok' => true, 'title' => $cl['title'], 'diner' => $cl['name']]);

        case 'GET partner/stats':
            $u = require_role('owner'); $c = my_cafe($u);
            $s = one("SELECT COUNT(*) claims, COALESCE(SUM(cl.status = 'redeemed'), 0) redeemed FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE o.cafe_id = ?", [$c['id']]);
            $live = one('SELECT COUNT(*) n FROM offers o WHERE o.cafe_id = ? AND ' . LIVE, [$c['id'], today()])['n'];
            out(['live' => (int) $live, 'claims' => (int) $s['claims'], 'redeemed' => (int) $s['redeemed']]);

        default:
            throw new HttpError(404, 'Not found.');
    }
} catch (HttpError $e) {
    out(['error' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    error_log('[pomcaff] ' . $e);
    out(['error' => 'Something went wrong. Please try again.'], 500);
}
