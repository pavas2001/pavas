<?php
// Reports: sales and coupon reports for café owners and the website admin, and the diner's own
// order history. Days are counted in India time.
declare(strict_types=1);

const IST_DAY = "date(created_at / 1000 + 19800, 'unixepoch')";

function report_days(): int { $d = int_or_null($_GET['days'] ?? null) ?? 30; return in_array($d, [7, 30, 90, 365], true) ? $d : 30; }

/** Totals and a day-by-day table for one café (or every café when $cafeId is null). */
function sales_report(?int $cafeId, int $days): array
{
    $since = today_start_ms() - ($days - 1) * 86400000;
    $w = $cafeId ? ' AND cafe_id = ' . (int) $cafeId : '';
    $orders = one("SELECT COUNT(*) n, COALESCE(SUM(total), 0) sales, COALESCE(SUM(discount), 0) saved, COALESCE(SUM(total >= ?), 0) big
        FROM orders WHERE status != 'cancelled' AND created_at >= ?$w", [setting('spin_min_order'), $since]);
    $cancelled = (int) one("SELECT COUNT(*) n FROM orders WHERE status = 'cancelled' AND created_at >= ?$w", [$since])['n'];
    $spins = one("SELECT COUNT(*) n, COALESCE(SUM(claim_id IS NOT NULL), 0) wins FROM spins WHERE created_at >= ?$w", [$since]);
    $cw = $cafeId ? ' AND o.cafe_id = ' . (int) $cafeId : '';
    $redeemed = (int) one("SELECT COUNT(*) n FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE cl.status = 'redeemed' AND cl.redeemed_at >= ?$cw", [$since])['n'];
    $expired = (int) one("SELECT COUNT(*) n FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE cl.status = 'active' AND cl.expires_on < ? AND cl.created_at >= ?$cw", [today(), $since])['n'];
    $rating = one("SELECT AVG(stars) a, COUNT(*) n FROM ratings WHERE created_at >= ?$w", [$since]);

    $byDay = [];
    for ($i = $days - 1; $i >= 0; $i--) {
        $d = gmdate('Y-m-d', time() + 19800 - $i * 86400);
        $byDay[$d] = ['date' => $d, 'orders' => 0, 'sales' => 0, 'spins' => 0, 'wins' => 0, 'redeemed' => 0];
    }
    foreach (all('SELECT ' . IST_DAY . " d, COUNT(*) n, SUM(total) sales FROM orders WHERE status != 'cancelled' AND created_at >= ?$w GROUP BY d", [$since]) as $r)
        if (isset($byDay[$r['d']])) { $byDay[$r['d']]['orders'] = (int) $r['n']; $byDay[$r['d']]['sales'] = (int) $r['sales']; }
    foreach (all('SELECT ' . IST_DAY . " d, COUNT(*) n, SUM(claim_id IS NOT NULL) wins FROM spins WHERE created_at >= ?$w GROUP BY d", [$since]) as $r)
        if (isset($byDay[$r['d']])) { $byDay[$r['d']]['spins'] = (int) $r['n']; $byDay[$r['d']]['wins'] = (int) $r['wins']; }
    foreach (all("SELECT date(cl.redeemed_at / 1000 + 19800, 'unixepoch') d, COUNT(*) n FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE cl.status = 'redeemed' AND cl.redeemed_at >= ?$cw GROUP BY d", [$since]) as $r)
        if (isset($byDay[$r['d']])) $byDay[$r['d']]['redeemed'] = (int) $r['n'];

    $coupons = all("SELECT o.id, o.title, o.discount_type, o.discount_value, o.badge, o.terms, o.min_bill, o.cafe_id, c.name cafe_name,
        COUNT(cl.id) won, COALESCE(SUM(cl.status = 'redeemed'), 0) used, COALESCE(SUM(CASE WHEN cl.status = 'redeemed' THEN ord.discount END), 0) given
        FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id LEFT JOIN orders ord ON ord.id = cl.redeemed_order_id
        WHERE cl.created_at >= ?$cw GROUP BY o.id ORDER BY won DESC LIMIT 20", [$since]);

    $n = (int) $orders['n'];
    return [
        'days' => $days,
        'totals' => ['orders' => $n, 'sales' => (int) $orders['sales'], 'avgBill' => $n ? intdiv((int) $orders['sales'], $n) : 0, 'discounts' => (int) $orders['saved'],
            'bigOrders' => (int) $orders['big'], 'cancelled' => $cancelled, 'spins' => (int) $spins['n'], 'wins' => (int) $spins['wins'],
            'redeemed' => $redeemed, 'expired' => $expired, 'rating' => $rating['n'] ? round((float) $rating['a'], 1) : null, 'ratings' => (int) $rating['n']],
        'daily' => array_values(array_reverse($byDay)),
        'coupons' => array_map(fn($c) => ['id' => (int) $c['id'], 'label' => discount_label(coupon_discount($c) ?? ['type' => 'flat', 'value' => 0]), 'title' => $c['title'],
            'cafe' => $c['cafe_name'], 'won' => (int) $c['won'], 'used' => (int) $c['used'], 'given' => (int) $c['given']], $coupons),
    ];
}

/** Codes won at a café, newest first, with what happened to each. */
function cafe_codes(int $cafeId, int $limit = 100): array
{
    $rows = all('SELECT cl.*, u.name diner, o.title, o.discount_type, o.discount_value, o.badge, o.terms, o.min_bill, ord.id order_no
        FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN users u ON u.id = cl.user_id LEFT JOIN orders ord ON ord.id = cl.redeemed_order_id
        WHERE o.cafe_id = ? ORDER BY cl.created_at DESC LIMIT ' . $limit, [$cafeId]);
    return array_map(fn($r) => ['code' => $r['code'], 'diner' => short_name($r['diner']), 'label' => discount_label(coupon_discount($r) ?? ['type' => 'flat', 'value' => 0]),
        'wonAt' => (int) $r['created_at'], 'expiresOn' => $r['expires_on'], 'status' => claim_state($r),
        'redeemedAt' => $r['redeemed_at'] === null ? null : (int) $r['redeemed_at'], 'order' => $r['order_no'] === null ? null : (int) $r['order_no']], $rows);
}

function reports_route(string $method, string $path): void
{
    if ($method !== 'GET') return;
    switch ($path) {
        case 'my/orders':
            // The diner's own orders: placed while logged in, or spun with this account.
            $u = require_role('customer');
            $rows = all('SELECT o.*, c.name cafe_name, c.slug, c.photo cafe_photo, r.stars,
                s.label spin_label, cl.code spin_code FROM orders o JOIN cafes c ON c.id = o.cafe_id
                LEFT JOIN ratings r ON r.order_id = o.id LEFT JOIN spins s ON s.order_id = o.id LEFT JOIN claims cl ON cl.id = s.claim_id
                WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 100', [$u['id']]);
            out(['orders' => array_map(fn($o) => public_order($o) + ['token' => $o['token'], 'cafe' => ['id' => (int) $o['cafe_id'], 'name' => $o['cafe_name'], 'slug' => $o['slug'], 'photo' => $o['cafe_photo']],
                'stars' => $o['stars'] === null ? null : (int) $o['stars'], 'spin' => $o['spin_label'] === null ? spin_summary($o) : ['state' => 'spun', 'label' => $o['spin_label'], 'code' => $o['spin_code']]], $rows)]);

        case 'partner/report':
            $c = my_cafe(require_role('owner'));
            $r = sales_report((int) $c['id'], report_days());
            $reviews = all('SELECT name, stars, comment, created_at FROM ratings WHERE cafe_id = ? ORDER BY created_at DESC LIMIT 20', [$c['id']]);
            out($r + ['codes' => cafe_codes((int) $c['id']),
                'reviews' => array_map(fn($x) => ['name' => $x['name'], 'stars' => (int) $x['stars'], 'comment' => $x['comment'], 'at' => (int) $x['created_at']], $reviews)]);
    }
}

/** Admin: the whole site, plus one row per café. */
function admin_report(): array
{
    $days = report_days();
    $since = today_start_ms() - ($days - 1) * 86400000;
    $cafes = all("SELECT c.id, c.name, c.slug, c.sample, c.rating, c.rating_count,
        (SELECT COUNT(*) FROM orders o WHERE o.cafe_id = c.id AND o.status != 'cancelled' AND o.created_at >= ?) orders,
        (SELECT COALESCE(SUM(total), 0) FROM orders o WHERE o.cafe_id = c.id AND o.status != 'cancelled' AND o.created_at >= ?) sales,
        (SELECT COUNT(*) FROM spins s WHERE s.cafe_id = c.id AND s.created_at >= ?) spins,
        (SELECT COUNT(*) FROM spins s WHERE s.cafe_id = c.id AND s.claim_id IS NOT NULL AND s.created_at >= ?) wins,
        (SELECT COUNT(*) FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE o.cafe_id = c.id AND cl.status = 'redeemed' AND cl.redeemed_at >= ?) redeemed
        FROM cafes c ORDER BY sales DESC, c.name", [$since, $since, $since, $since, $since]);
    return sales_report(null, $days) + ['cafes' => array_map(fn($c) => ['id' => (int) $c['id'], 'name' => $c['name'], 'sample' => (bool) $c['sample'],
        'orders' => (int) $c['orders'], 'sales' => (int) $c['sales'], 'spins' => (int) $c['spins'], 'wins' => (int) $c['wins'], 'redeemed' => (int) $c['redeemed'],
        'rating' => $c['rating'] === null ? null : (float) $c['rating'], 'ratings' => (int) $c['rating_count']], $cafes)];
}
