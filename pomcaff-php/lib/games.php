<?php
// Spin & win and lucky draws.
//
// Coupons are never given away free. A diner earns one spin for a QR order of ₹1000 or more
// (spin_min_order) once the café accepts it. The wheel shows only that café's own live coupons
// plus "Better luck next time". The odds are set by the website admin (and the developer's
// defaults in config.php):
//   1. win or not: spin_win_rate % of spins win (a café can have its own rate), and a café can
//      have a daily cap on coupons won;
//   2. which coupon: picked at random, weighted by each coupon's chance (set by the admin);
//      a coupon that has run out of stock or ended is never picked.
// A win makes a new code (PC-XXXX-XXXX), saved against the diner, the coupon and the order.
// It lasts the coupon's "valid for" days (never past the coupon's end date), works once on that
// café's QR order, then shows as redeemed; after its end date it shows as expired.
//
// Lucky draw: the admin creates a draw (title, prize, draw date). Each spun order also gives one
// ticket in every open draw. On or after the draw date the admin presses "Pick winner".
declare(strict_types=1);

const SPIN_ORDER_STATUSES = ['accepted', 'ready', 'done'];

/** The café's coupons that can be won right now. */
function wheel_coupon_rows(int $cafeId): array
{
    return all("SELECT o.*, (SELECT COUNT(*) FROM claims cl WHERE cl.offer_id = o.id) won FROM offers o
        WHERE o.cafe_id = ? AND o.kind = 'coupon' AND o.prize = 0 AND o.active = 1 AND o.discount_type != '' AND o.weight > 0
        AND (o.valid_until IS NULL OR o.valid_until >= ?) ORDER BY o.created_at", [$cafeId, today()]);
}
function in_stock(array $o): bool { return $o['stock'] === null || (int) $o['won'] < (int) $o['stock']; }
function code_days(array $o): int { return max(1, (int) ($o['valid_days'] ?: setting('code_valid_days'))); }
function code_expiry(array $o): string
{
    $end = gmdate('Y-m-d', time() + 19800 + 86400 * (code_days($o) - 1));   // "valid for 1 day" = today only
    return $o['valid_until'] && $o['valid_until'] < $end ? $o['valid_until'] : $end;
}
/** Public view: what can be won at this café. */
function wheel_coupons(int $cafeId): array
{
    $r = [];
    foreach (wheel_coupon_rows($cafeId) as $o) if (in_stock($o) && ($d = coupon_discount($o)))
        $r[] = ['id' => (int) $o['id'], 'title' => $o['title'], 'label' => discount_label($d), 'minBill' => min_bill($o),
            'validDays' => code_days($o), 'validUntil' => $o['valid_until'], 'left' => $o['stock'] === null ? null : (int) $o['stock'] - (int) $o['won']];
    return $r;
}
function win_rate(array $cafe): int { return $cafe['win_rate'] === null ? setting('spin_win_rate') : max(0, min(100, (int) $cafe['win_rate'])); }
function today_start_ms(): int { return (intdiv(time() + 19800, 86400) * 86400 - 19800) * 1000; }

function short_name(string $name): string
{
    $parts = preg_split('/\s+/', trim($name)) ?: [];
    if (!$parts || $parts[0] === '') return 'A PomCaff diner';
    return $parts[0] . (count($parts) > 1 ? ' ' . mb_substr(end($parts), 0, 1) . '.' : '');
}

function public_draw(array $d, ?array $user = null, bool $admin = false): array
{
    $r = ['id' => (int) $d['id'], 'title' => $d['title'], 'prize' => $d['prize'], 'endsOn' => $d['ends_on'], 'status' => $d['status'],
        'photo' => $d['photo'] ?: ($d['cafe_photo'] ?? '') ?: '/img/fine-dining.jpg',
        'cafe' => $d['cafe_id'] ? ['id' => (int) $d['cafe_id'], 'name' => $d['cafe_name'] ?? ''] : null,
        'tickets' => (int) ($d['tickets'] ?? 0), 'winner' => $d['status'] === 'drawn' ? $d['winner_name'] : null,
        'drawnAt' => $d['drawn_at'] ? (int) $d['drawn_at'] : null, 'sample' => (bool) $d['sample']];
    if ($user) {
        $r['myTickets'] = (int) one('SELECT COUNT(*) n FROM draw_entries WHERE draw_id = ? AND user_id = ?', [$d['id'], $user['id']])['n'];
        $r['iWon'] = $d['status'] === 'drawn' && (int) $d['winner_user_id'] === (int) $user['id'];
    }
    if ($admin && $d['winner_user_id']) {
        $w = one('SELECT name, email, phone FROM users WHERE id = ?', [$d['winner_user_id']]);
        $r['winnerFull'] = $w ? ['name' => $w['name'], 'email' => $w['email'], 'phone' => $w['phone']] : null;
    }
    return $r;
}
const DRAW_SELECT = 'SELECT d.*, c.name cafe_name, c.photo cafe_photo, (SELECT COUNT(*) FROM draw_entries e WHERE e.draw_id = d.id) tickets FROM draws d LEFT JOIN cafes c ON c.id = d.cafe_id';

// Can this order be spun? Returns [state, spin row, order, cafe].
function spin_check(array $o, ?array $user): array
{
    $cafe = one('SELECT * FROM cafes WHERE id = ?', [$o['cafe_id']]);
    $done = one('SELECT * FROM spins WHERE order_id = ?', [$o['id']]);
    if ($done) return ['spun', $done, $o, $cafe];
    if ($o['status'] === 'cancelled') return ['cancelled', null, $o, $cafe];
    if ((int) $o['total'] < setting('spin_min_order')) return ['small', null, $o, $cafe];
    if (!wheel_coupons((int) $o['cafe_id'])) return ['nowheel', null, $o, $cafe];
    if (now_ms() - (int) $o['created_at'] > setting('spin_window_hours') * 3600000) return ['expired', null, $o, $cafe];
    if ($user && $o['user_id'] && (int) $o['user_id'] !== (int) $user['id']) return ['other', null, $o, $cafe];
    if (!in_array($o['status'], SPIN_ORDER_STATUSES, true)) return ['waiting', null, $o, $cafe];
    return ['ready', null, $o, $cafe];
}
/** Short spin info for the order screen. */
function spin_summary(array $o): array
{
    [$state] = spin_check($o, null);
    return ['state' => $state, 'minOrder' => setting('spin_min_order'), 'short' => max(0, setting('spin_min_order') - (int) $o['total'])];
}

function pick_weighted(array $rows): array
{
    $total = array_sum(array_map(fn($r) => max(0, (int) $r['weight']), $rows));
    $n = random_int(1, max(1, $total));
    foreach ($rows as $r) { $n -= max(0, (int) $r['weight']); if ($n <= 0) return $r; }
    return end($rows);
}

function new_code(): string
{
    do {
        $hex = strtoupper(bin2hex(random_bytes(4)));
        $code = 'PC-' . substr($hex, 0, 4) . '-' . substr($hex, 4);
    } while (one('SELECT id FROM claims WHERE code = ?', [$code]));
    return $code;
}

function do_spin(string $token, array $user): array
{
    $o = one('SELECT * FROM orders WHERE token = ?', [$token]);
    if (!$o) throw new HttpError(404, 'Order not found.');
    [$state, , $o, $cafe] = spin_check($o, $user);
    $min = setting('spin_min_order');
    match ($state) {
        'spun' => throw new HttpError(409, 'This order has already been spun.'),
        'cancelled' => throw new HttpError(400, 'This order was cancelled, so it has no spin.'),
        'small' => throw new HttpError(400, "Spins are for orders of ₹$min or more."),
        'nowheel' => throw new HttpError(400, "{$cafe['name']} has no coupons to win right now."),
        'expired' => throw new HttpError(400, 'Spins must be used within ' . setting('spin_window_hours') . ' hours of ordering.'),
        'other' => throw new HttpError(403, 'This order was placed from another PomCaff account.'),
        'waiting' => throw new HttpError(400, 'Your spin unlocks when the café accepts your order.'),
        default => null,
    };
    if (one('SELECT COUNT(*) n FROM spins WHERE user_id = ? AND created_at > ?', [$user['id'], now_ms() - 86400000])['n'] >= setting('spins_per_day'))
        throw new HttpError(429, 'That is the most spins for today. Try again tomorrow.');

    return tx(function () use ($o, $user, $cafe) {
        // 1. Win or not, by the win rate and the café's daily cap.
        $pool = array_values(array_filter(wheel_coupon_rows((int) $cafe['id']), fn($r) => in_stock($r) && coupon_discount($r)));
        $win = $pool && random_int(1, 100) <= win_rate($cafe);
        if ($win && $cafe['daily_win_cap'] !== null
            && one('SELECT COUNT(*) n FROM spins WHERE cafe_id = ? AND claim_id IS NOT NULL AND created_at >= ?', [$cafe['id'], today_start_ms()])['n'] >= (int) $cafe['daily_win_cap'])
            $win = false;
        // 2. Which coupon, by each coupon's chance.
        $code = null; $claimId = null; $p = null; $label = 'Better luck next time'; $until = null;
        if ($win) {
            $p = pick_weighted($pool);
            $d = coupon_discount($p);
            $label = discount_label($d);
            $code = new_code();
            $until = code_expiry($p);
            $claimId = run('INSERT INTO claims (user_id, offer_id, code, created_at, expires_on, spin_order_id) VALUES (?,?,?,?,?,?)',
                [$user['id'], $p['id'], $code, now_ms(), $until, $o['id']]);
        }
        // The UNIQUE order_id makes a second spin of the same order fail here, even if two arrive at once.
        try {
            run('INSERT INTO spins (user_id, order_id, cafe_id, offer_id, label, claim_id, created_at) VALUES (?,?,?,?,?,?,?)',
                [$user['id'], $o['id'], $cafe['id'], $p ? $p['id'] : null, $label, $claimId, now_ms()]);
        } catch (PDOException $e) { throw new HttpError(409, 'This order has already been spun.'); }
        run('UPDATE orders SET user_id = ? WHERE id = ? AND user_id IS NULL', [$user['id'], $o['id']]);
        // One lucky-draw ticket per spun order, in every open draw.
        $tickets = [];
        foreach (all("SELECT id, title FROM draws WHERE status = 'open' AND ends_on >= ?", [today()]) as $dr) {
            q('INSERT OR IGNORE INTO draw_entries (draw_id, user_id, order_id, created_at) VALUES (?,?,?,?)', [$dr['id'], $user['id'], $o['id'], now_ms()]);
            $tickets[] = $dr['title'];
        }
        return ['prizeId' => $p ? (int) $p['id'] : 0, 'win' => (bool) $p, 'label' => $label, 'cafe' => $cafe['name'], 'cafeId' => (int) $cafe['id'],
            'minBill' => $p ? min_bill($p) : 0, 'validUntil' => $until, 'code' => $code, 'tickets' => $tickets];
    });
}

/** Slices for the wheel of one café: its coupons, then "Better luck" (id 0). */
function wheel_for(int $cafeId): array
{
    $w = array_map(fn($c) => ['id' => $c['id'], 'win' => true, 'label' => $c['label']], wheel_coupons($cafeId));
    if ($w) $w[] = ['id' => 0, 'win' => false, 'label' => 'Better luck next time'];
    return $w;
}

/** Active, redeemed or expired: what a code is now. */
function claim_state(array $cl): string
{
    if ($cl['status'] === 'redeemed') return 'redeemed';
    return $cl['expires_on'] && $cl['expires_on'] < today() ? 'expired' : 'active';
}

function games_route(string $method, string $path): void
{
    if ($method === 'GET' && $path === 'games') {
        $u = current_user();
        $u = $u && $u['role'] === 'customer' ? $u : null;
        $open = all(DRAW_SELECT . " WHERE d.status = 'open' AND d.ends_on >= ? ORDER BY d.ends_on", [today()]);
        $past = all(DRAW_SELECT . " WHERE d.status = 'drawn' ORDER BY d.drawn_at DESC LIMIT 6");
        $mine = $u ? all("SELECT s.label, s.created_at, cl.code, cl.status, cl.expires_on, c.name cafe_name, c.id cafe_id
            FROM spins s LEFT JOIN claims cl ON cl.id = s.claim_id LEFT JOIN cafes c ON c.id = s.cafe_id
            WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 20", [$u['id']]) : [];
        out(['minOrder' => setting('spin_min_order'), 'windowHours' => setting('spin_window_hours'),
            'draws' => array_map(fn($d) => public_draw($d, $u), $open),
            'winners' => array_map(fn($d) => public_draw($d, $u), $past), 'loggedIn' => (bool) $u,
            'mySpins' => array_map(fn($s) => ['label' => $s['label'], 'at' => (int) $s['created_at'], 'code' => $s['code'],
                'status' => $s['code'] ? claim_state($s) : null, 'validUntil' => $s['expires_on'], 'cafe' => $s['cafe_name'],
                'cafeId' => $s['cafe_id'] === null ? null : (int) $s['cafe_id']], $mine)]);
    }
    if (preg_match('#^spin/([0-9a-f]{24})$#', $path, $m)) {
        $u = current_user();
        $u = $u && $u['role'] === 'customer' ? $u : null;
        if ($method === 'GET') {
            $o = one('SELECT * FROM orders WHERE token = ?', [$m[1]]);
            if (!$o) throw new HttpError(404, 'Order not found.');
            [$state, $spin, $o, $cafe] = spin_check($o, $u);
            $r = ['state' => $state, 'order' => ['number' => (int) $o['id'], 'status' => $o['status'], 'total' => (int) $o['total']],
                'cafe' => ['id' => (int) $cafe['id'], 'name' => $cafe['name'], 'slug' => $cafe['slug']],
                'wheel' => wheel_for((int) $cafe['id']), 'minOrder' => setting('spin_min_order'), 'windowHours' => setting('spin_window_hours')];
            if ($state === 'spun') {
                $mineSpin = $u && (int) $spin['user_id'] === (int) $u['id'];
                $r['result'] = ['label' => $spin['label'], 'mine' => $mineSpin];
                if ($mineSpin && $spin['claim_id']) {
                    $cl = one('SELECT * FROM claims WHERE id = ?', [$spin['claim_id']]);
                    if ($cl) $r['result'] += ['code' => $cl['code'], 'status' => claim_state($cl), 'validUntil' => $cl['expires_on'], 'cafe' => $cafe['name'], 'cafeId' => (int) $cafe['id']];
                }
            }
            out($r);
        }
        if ($method === 'POST') {
            if (!$u) throw new HttpError(401, 'Please log in to spin.');
            out(do_spin($m[1], $u));
        }
    }
}

function games_admin_route(string $method, string $path): void
{
    $id = preg_match('#/(\d+)(?=/|$)#', $path, $mm) ? (int) $mm[1] : null;
    $route = $method . ' ' . preg_replace('#/\d+(?=/|$)#', '/:id', $path);
    $limit = function ($v, int $lo, int $hi, string $what): ?int {
        if ($v === null || $v === '') return null;
        $n = int_or_null($v);
        if ($n === null || $n < $lo || $n > $hi) throw new HttpError(400, "$what must be a number from $lo to $hi.");
        return $n;
    };
    switch ($route) {
        case 'GET games':
            $draws = all(DRAW_SELECT . ' ORDER BY d.status = \'drawn\', d.ends_on DESC LIMIT 100');
            $t0 = today_start_ms();
            $cafes = all('SELECT c.id, c.name, c.sample, c.win_rate, c.daily_win_cap,
                (SELECT COUNT(*) FROM spins s WHERE s.cafe_id = c.id) spins,
                (SELECT COUNT(*) FROM spins s WHERE s.cafe_id = c.id AND s.claim_id IS NOT NULL) wins,
                (SELECT COUNT(*) FROM spins s WHERE s.cafe_id = c.id AND s.claim_id IS NOT NULL AND s.created_at >= ?) wins_today
                FROM cafes c ORDER BY c.sample, c.name', [$t0]);
            $coupons = all("SELECT o.*, c.name cafe_name, (SELECT COUNT(*) FROM claims cl WHERE cl.offer_id = o.id) won,
                (SELECT COUNT(*) FROM claims cl WHERE cl.offer_id = o.id AND cl.status = 'redeemed') used
                FROM offers o JOIN cafes c ON c.id = o.cafe_id WHERE o.kind = 'coupon' AND o.prize = 0 AND o.discount_type != '' ORDER BY c.sample, c.name, o.created_at");
            $total = (int) one('SELECT COUNT(*) n FROM spins')['n'];
            $wins = (int) one('SELECT COUNT(*) n FROM spins WHERE claim_id IS NOT NULL')['n'];
            out(['settings' => all_settings(), 'spins' => $total, 'wins' => $wins,
                'cafes' => array_map(fn($c) => ['id' => (int) $c['id'], 'name' => $c['name'], 'sample' => (bool) $c['sample'],
                    'winRate' => $c['win_rate'] === null ? null : (int) $c['win_rate'], 'dailyWinCap' => $c['daily_win_cap'] === null ? null : (int) $c['daily_win_cap'],
                    'coupons' => count(wheel_coupons((int) $c['id'])), 'spins' => (int) $c['spins'], 'wins' => (int) $c['wins'], 'winsToday' => (int) $c['wins_today']], $cafes),
                'coupons' => array_map(fn($o) => ['id' => (int) $o['id'], 'cafe' => $o['cafe_name'], 'cafeId' => (int) $o['cafe_id'], 'label' => discount_label(coupon_discount($o) ?? ['type' => 'flat', 'value' => 0]),
                    'minBill' => min_bill($o), 'weight' => (int) $o['weight'], 'stock' => $o['stock'] === null ? null : (int) $o['stock'], 'won' => (int) $o['won'], 'used' => (int) $o['used'],
                    'validDays' => code_days($o), 'validUntil' => $o['valid_until'], 'active' => (bool) $o['active'] && (!$o['valid_until'] || $o['valid_until'] >= today()),
                    'sample' => (bool) $o['sample']], $coupons),
                'draws' => array_map(fn($d) => public_draw($d, null, true), $draws)]);

        case 'PUT settings':
            $b = body();
            foreach (SETTINGS as $k => [$def, $lo, $hi]) {
                if (!array_key_exists($k, $b)) continue;
                if ($b[$k] === null || $b[$k] === '') { run('DELETE FROM settings WHERE key = ?', [$k]); continue; }   // back to the default
                $n = $limit($b[$k], $lo, $hi, ['spin_min_order' => 'Minimum order', 'spin_win_rate' => 'Win rate', 'spins_per_day' => 'Spins per day',
                    'spin_window_hours' => 'Hours to spin', 'code_valid_days' => 'Code valid days'][$k]);
                run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [$k, (string) $n]);
            }
            out(['settings' => all_settings()]);

        case 'PATCH spin-cafes/:id':
            $b = body();
            if (!one('SELECT id FROM cafes WHERE id = ?', [$id])) throw new HttpError(404, 'Café not found.');
            if (array_key_exists('winRate', $b)) run('UPDATE cafes SET win_rate = ? WHERE id = ?', [$limit($b['winRate'], 0, 100, 'Win rate'), $id]);
            if (array_key_exists('dailyWinCap', $b)) run('UPDATE cafes SET daily_win_cap = ? WHERE id = ?', [$limit($b['dailyWinCap'], 0, 10000, 'Daily cap'), $id]);
            out(['ok' => true]);

        case 'PATCH coupons/:id':
            $b = body();
            $o = one("SELECT id FROM offers WHERE id = ? AND kind = 'coupon'", [$id]);
            if (!$o) throw new HttpError(404, 'Coupon not found.');
            if (array_key_exists('weight', $b)) run('UPDATE offers SET weight = ? WHERE id = ?', [$limit($b['weight'], 0, 1000, 'Chance') ?? 10, $id]);
            out(['ok' => true]);

        case 'POST draws':
            $b = body();
            $title = str($b['title'] ?? '', 80); $prize = str($b['prize'] ?? '', 160);
            $ends = (string) ($b['endsOn'] ?? '');
            if ($title === '') throw new HttpError(400, 'Give the draw a title.');
            if ($prize === '') throw new HttpError(400, 'Say what the winner gets.');
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $ends) || $ends < today()) throw new HttpError(400, 'Pick a draw date from today on.');
            $cafeId = int_or_null($b['cafeId'] ?? null);
            if ($cafeId && !one('SELECT id FROM cafes WHERE id = ?', [$cafeId])) $cafeId = null;
            run('INSERT INTO draws (title, prize, cafe_id, photo, ends_on, created_at) VALUES (?,?,?,?,?,?)', [$title, $prize, $cafeId, photo_path($b['photo'] ?? ''), $ends, now_ms()]);
            out(['ok' => true]);

        case 'POST draws/:id/pick':
            $d = one('SELECT * FROM draws WHERE id = ?', [$id]);
            if (!$d) throw new HttpError(404, 'Draw not found.');
            if ($d['status'] === 'drawn') throw new HttpError(409, 'This draw already has a winner.');
            $entries = all('SELECT e.user_id FROM draw_entries e JOIN users u ON u.id = e.user_id WHERE e.draw_id = ? ORDER BY e.id', [$id]);
            if (!$entries) throw new HttpError(400, 'No tickets in this draw yet.');
            $win = $entries[random_int(0, count($entries) - 1)];   // more tickets = more chances
            $u = one('SELECT * FROM users WHERE id = ?', [$win['user_id']]);
            run("UPDATE draws SET status = 'drawn', winner_user_id = ?, winner_name = ?, drawn_at = ? WHERE id = ? AND status = 'open'", [$u['id'], short_name($u['name']), now_ms(), $id]);
            out(['ok' => true, 'winner' => ['name' => $u['name'], 'email' => $u['email'], 'phone' => $u['phone']]]);

        case 'DELETE draws/:id':
            run('DELETE FROM draws WHERE id = ?', [$id]);
            out(['ok' => true]);
    }
}

// A sample lucky draw so the feature is visible on day one (tagged sample, removed with the samples).
function seed_games(): void
{
    if (!cfg('seed_samples', true) || cfg('seed_samples') === '0' || is_file(DATA_DIR . '/samples-removed')) return;
    if (is_file(DATA_DIR . '/games-seeded')) return;
    $cafes = array_column(all('SELECT id, name FROM cafes WHERE sample = 1'), 'id', 'name');
    if (!$cafes) return;
    run('INSERT INTO draws (title, prize, cafe_id, photo, ends_on, sample, created_at) VALUES (?,?,?,?,?,1,?)',
        ['Dinner for two', 'A four-course dinner for two at Lumen Grand', $cafes['Lumen Grand'] ?? null, '/img/fine-dining.jpg', gmdate('Y-m-d', time() + 86400 * 21), now_ms()]);
    @file_put_contents(DATA_DIR . '/games-seeded', (string) time());
}
