<?php
// Spin & win and lucky draws.
//
// Spin & win: after a café accepts a diner's QR order, the diner (logged in) gets one spin for
// that order. The website admin sets the wheel: each prize is a coupon at one café (% or ₹ off,
// optional minimum bill, valid for N days), or "Better luck next time". The chance of each prize
// is its weight. A won coupon becomes a normal PomCaff code (PC-XXXX-XXXX) in the diner's
// wallet and works on that café's QR order only, once.
//
// Lucky draw: the admin creates a draw (title, prize, draw date). Each spun order also gives one
// ticket in every open draw, so more orders = more chances. On or after the draw date the admin
// presses "Pick winner"; the winner is shown on the site and the admin contacts them.
declare(strict_types=1);

const SPIN_ORDER_STATUSES = ['accepted', 'ready', 'done'];
const SPIN_WINDOW_MS = 48 * 3600000;   // an order can be spun for 48 hours
const SPINS_PER_DAY = 5;                // per diner, to stop anyone farming prizes

function prize_label(array $p): string
{
    if (!$p['cafe_id'] || !in_array($p['discount_type'], ['percent', 'flat'], true)) return 'Better luck next time';
    return discount_label(['type' => $p['discount_type'], 'value' => (int) $p['discount_value']]);
}

function public_prize(array $p, bool $admin = false): array
{
    $win = $p['cafe_id'] && in_array($p['discount_type'], ['percent', 'flat'], true);
    $r = ['id' => (int) $p['id'], 'win' => (bool) $win, 'label' => prize_label($p),
        'cafe' => $win ? ($p['cafe_name'] ?? '') : '', 'cafeId' => $win ? (int) $p['cafe_id'] : null,
        'minBill' => $p['min_bill'] ? (int) $p['min_bill'] : 0, 'validDays' => (int) $p['valid_days']];
    if ($admin) $r += ['weight' => (int) $p['weight'], 'active' => (bool) $p['active'], 'sample' => (bool) $p['sample'],
        'discountType' => $p['discount_type'], 'discountValue' => $p['discount_value'] === null ? null : (int) $p['discount_value'], 'wins' => (int) ($p['wins'] ?? 0)];
    return $r;
}

// Prizes on the wheel right now. The wheel shows only when at least one real prize is on.
function wheel_prizes(bool $admin = false): array
{
    $rows = all('SELECT p.*, c.name cafe_name, (SELECT COUNT(*) FROM spins s WHERE s.prize_id = p.id AND s.claim_id IS NOT NULL) wins
        FROM wheel_prizes p LEFT JOIN cafes c ON c.id = p.cafe_id ' . ($admin ? '' : 'WHERE p.active = 1 AND p.weight > 0 ') . 'ORDER BY p.id');
    return array_map(fn($p) => public_prize($p, $admin), $rows);
}
function wheel_ready(array $prizes): bool { return (bool) array_filter($prizes, fn($p) => $p['win']); }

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
        $w = one('SELECT name, phone FROM users WHERE id = ?', [$d['winner_user_id']]);
        $r['winnerFull'] = $w ? ['name' => $w['name'], 'phone' => $w['phone']] : null;
    }
    return $r;
}
const DRAW_SELECT = 'SELECT d.*, c.name cafe_name, c.photo cafe_photo, (SELECT COUNT(*) FROM draw_entries e WHERE e.draw_id = d.id) tickets FROM draws d LEFT JOIN cafes c ON c.id = d.cafe_id';

// Can this order be spun? Returns [ok, reason, order].
function spin_check(string $token, ?array $user): array
{
    $o = one('SELECT * FROM orders WHERE token = ?', [$token]);
    if (!$o) throw new HttpError(404, 'Order not found.');
    $done = one('SELECT * FROM spins WHERE order_id = ?', [$o['id']]);
    if ($done) return ['spun', $done, $o];
    if ($o['status'] === 'cancelled') return ['cancelled', null, $o];
    if (!in_array($o['status'], SPIN_ORDER_STATUSES, true)) return ['waiting', null, $o];
    if (now_ms() - (int) $o['created_at'] > SPIN_WINDOW_MS) return ['expired', null, $o];
    return ['ready', null, $o];
}

function pick_weighted(array $rows): array
{
    $total = array_sum(array_map(fn($r) => max(0, (int) $r['weight']), $rows));
    $n = random_int(1, $total);
    foreach ($rows as $r) { $n -= max(0, (int) $r['weight']); if ($n <= 0) return $r; }
    return end($rows);
}

function do_spin(string $token, array $user): array
{
    [$state, , $o] = spin_check($token, $user);
    if ($state === 'spun') throw new HttpError(409, 'This order has already been spun.');
    if ($state === 'cancelled') throw new HttpError(400, 'This order was cancelled, so it has no spin.');
    if ($state === 'waiting') throw new HttpError(400, 'Your spin unlocks when the café accepts your order.');
    if ($state === 'expired') throw new HttpError(400, 'Spins must be used within 48 hours of ordering.');
    if (one('SELECT COUNT(*) n FROM spins WHERE user_id = ? AND created_at > ?', [$user['id'], now_ms() - 86400000])['n'] >= SPINS_PER_DAY)
        throw new HttpError(429, 'That is the most spins for today. Try again tomorrow.');

    $rows = all('SELECT p.*, c.name cafe_name FROM wheel_prizes p LEFT JOIN cafes c ON c.id = p.cafe_id WHERE p.active = 1 AND p.weight > 0 ORDER BY p.id');
    if (!wheel_ready(array_map('public_prize', $rows))) throw new HttpError(400, 'The wheel has no prizes right now.');
    $p = pick_weighted($rows);
    $prize = public_prize($p);

    return tx(function () use ($o, $user, $p, $prize) {
        $code = null; $claimId = null;
        if ($prize['win']) {
            // Every win is its own coupon (kept off the public lists), so the same prize can be won again.
            $d = ['type' => $p['discount_type'], 'value' => (int) $p['discount_value']];
            $min = $p['min_bill'] ? (int) $p['min_bill'] : 0;
            $until = gmdate('Y-m-d', time() + 86400 * max(1, (int) $p['valid_days']));
            $offerId = run("INSERT INTO offers (cafe_id, kind, title, description, badge, unit, terms, valid_until, discount_type, discount_value, min_bill, prize, created_at)
                VALUES (?, 'coupon', ?, ?, ?, 'OFF', ?, ?, ?, ?, ?, 1, ?)", [
                $p['cafe_id'], 'Spin & win: ' . discount_label($d), "You won this on the PomCaff wheel. Use it on your QR order at {$p['cafe_name']}.",
                $d['type'] === 'percent' ? "{$d['value']}%" : "₹{$d['value']}",
                'Only on QR orders on PomCaff' . ($min ? " · Minimum bill ₹$min" : '') . ' · One use', $until, $d['type'], $d['value'], $min ?: null, now_ms()]);
            $hex = strtoupper(bin2hex(random_bytes(4)));
            $code = 'PC-' . substr($hex, 0, 4) . '-' . substr($hex, 4);
            $claimId = run('INSERT INTO claims (user_id, offer_id, code, created_at) VALUES (?,?,?,?)', [$user['id'], $offerId, $code, now_ms()]);
        }
        // The UNIQUE order_id makes a second spin of the same order fail here, even if two arrive at once.
        try {
            run('INSERT INTO spins (user_id, order_id, prize_id, label, claim_id, created_at) VALUES (?,?,?,?,?,?)',
                [$user['id'], $o['id'], $p['id'], $prize['label'], $claimId, now_ms()]);
        } catch (PDOException $e) { throw new HttpError(409, 'This order has already been spun.'); }
        // One lucky-draw ticket per spun order, in every open draw.
        $tickets = [];
        foreach (all("SELECT id, title FROM draws WHERE status = 'open' AND ends_on >= ?", [today()]) as $dr) {
            q('INSERT OR IGNORE INTO draw_entries (draw_id, user_id, order_id, created_at) VALUES (?,?,?,?)', [$dr['id'], $user['id'], $o['id'], now_ms()]);
            $tickets[] = $dr['title'];
        }
        return ['prizeId' => (int) $p['id'], 'win' => $prize['win'], 'label' => $prize['label'], 'cafe' => $prize['cafe'], 'cafeId' => $prize['cafeId'],
            'minBill' => $prize['minBill'], 'validUntil' => $prize['win'] ? gmdate('Y-m-d', time() + 86400 * max(1, (int) $p['valid_days'])) : null,
            'code' => $code, 'tickets' => $tickets];
    });
}

function games_route(string $method, string $path): void
{
    if ($method === 'GET' && $path === 'games') {
        $u = current_user();
        $u = $u && $u['role'] === 'customer' ? $u : null;
        $prizes = wheel_prizes();
        $open = all(DRAW_SELECT . " WHERE d.status = 'open' AND d.ends_on >= ? ORDER BY d.ends_on", [today()]);
        $past = all(DRAW_SELECT . " WHERE d.status = 'drawn' ORDER BY d.drawn_at DESC LIMIT 6");
        $mine = $u ? all("SELECT s.label, s.created_at, cl.code, cl.status, o.valid_until, c.name cafe_name, c.id cafe_id
            FROM spins s LEFT JOIN claims cl ON cl.id = s.claim_id LEFT JOIN offers o ON o.id = cl.offer_id LEFT JOIN cafes c ON c.id = o.cafe_id
            WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 20", [$u['id']]) : [];
        out(['wheel' => wheel_ready($prizes) ? $prizes : [], 'draws' => array_map(fn($d) => public_draw($d, $u), $open),
            'winners' => array_map(fn($d) => public_draw($d, $u), $past), 'loggedIn' => (bool) $u,
            'mySpins' => array_map(fn($s) => ['label' => $s['label'], 'at' => (int) $s['created_at'], 'code' => $s['code'], 'status' => $s['status'],
                'validUntil' => $s['valid_until'], 'cafe' => $s['cafe_name'], 'cafeId' => $s['cafe_id'] === null ? null : (int) $s['cafe_id']], $mine)]);
    }
    if (preg_match('#^spin/([0-9a-f]{24})$#', $path, $m)) {
        $u = current_user();
        $u = $u && $u['role'] === 'customer' ? $u : null;
        if ($method === 'GET') {
            [$state, $spin, $o] = spin_check($m[1], $u);
            $cafe = one('SELECT * FROM cafes WHERE id = ?', [$o['cafe_id']]);
            $r = ['state' => $state, 'order' => ['number' => (int) $o['id'], 'status' => $o['status']], 'cafe' => ['id' => (int) $cafe['id'], 'name' => $cafe['name']]];
            if ($state === 'spun') {
                $mineSpin = $u && (int) $spin['user_id'] === (int) $u['id'];
                $r['result'] = ['label' => $spin['label'], 'mine' => $mineSpin];
                if ($mineSpin && $spin['claim_id']) {
                    $cl = one('SELECT cl.code, cl.status, o.valid_until, c.name cafe_name, c.id cafe_id FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id WHERE cl.id = ?', [$spin['claim_id']]);
                    if ($cl) $r['result'] += ['code' => $cl['code'], 'status' => $cl['status'], 'validUntil' => $cl['valid_until'], 'cafe' => $cl['cafe_name'], 'cafeId' => (int) $cl['cafe_id']];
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
    switch ($route) {
        case 'GET games':
            $draws = all(DRAW_SELECT . ' ORDER BY d.status = \'drawn\', d.ends_on DESC LIMIT 100');
            $spins = (int) one('SELECT COUNT(*) n FROM spins')['n'];
            out(['prizes' => wheel_prizes(true), 'draws' => array_map(fn($d) => public_draw($d, null, true), $draws), 'spins' => $spins,
                'cafes' => array_map(fn($c) => ['id' => (int) $c['id'], 'name' => $c['name'], 'sample' => (bool) $c['sample']], all('SELECT id, name, sample FROM cafes ORDER BY sample, name'))]);

        case 'POST prizes':
            $b = body();
            $weight = int_or_null($b['weight'] ?? null);
            if (!$weight || $weight < 1 || $weight > 1000) throw new HttpError(400, 'Chance must be a number from 1 to 1000.');
            if (($b['kind'] ?? '') === 'none') {
                run('INSERT INTO wheel_prizes (cafe_id, discount_type, weight, created_at) VALUES (NULL, \'\', ?, ?)', [$weight, now_ms()]);
                out(['ok' => true]);
            }
            $cafe = one('SELECT * FROM cafes WHERE id = ?', [int_or_null($b['cafeId'] ?? null)]);
            if (!$cafe) throw new HttpError(400, 'Pick the café this prize is for.');
            $type = $b['discountType'] ?? '';
            $val = int_or_null($b['discountValue'] ?? null);
            if (!in_array($type, ['percent', 'flat'], true)) throw new HttpError(400, 'Pick % off or ₹ off.');
            if (!$val || $val < 1 || ($type === 'percent' && $val > 90) || $val > 100000) throw new HttpError(400, $type === 'percent' ? 'Percent off must be 1 to 90.' : 'Enter the ₹ off.');
            $min = ($b['minBill'] ?? '') === '' || $b['minBill'] === null ? null : int_or_null($b['minBill']);
            if ($min !== null && $min < 0) throw new HttpError(400, 'Minimum bill cannot be negative.');
            if ($type === 'flat' && $min !== null && $min > 0 && $min <= $val) throw new HttpError(400, 'Minimum bill must be more than the ₹ off.');
            $days = int_or_null($b['validDays'] ?? null) ?? 14;
            if ($days < 1 || $days > 180) throw new HttpError(400, 'Valid for must be 1 to 180 days.');
            run('INSERT INTO wheel_prizes (cafe_id, discount_type, discount_value, min_bill, valid_days, weight, created_at) VALUES (?,?,?,?,?,?,?)',
                [$cafe['id'], $type, $val, $min ?: null, $days, $weight, now_ms()]);
            out(['ok' => true]);

        case 'PATCH prizes/:id':
            $b = body();
            if (is_bool($b['active'] ?? null)) run('UPDATE wheel_prizes SET active = ? WHERE id = ?', [$b['active'] ? 1 : 0, $id]);
            out(['ok' => true]);

        case 'DELETE prizes/:id':
            run('DELETE FROM wheel_prizes WHERE id = ?', [$id]);   // coupons already won stay valid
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
            out(['ok' => true, 'winner' => ['name' => $u['name'], 'phone' => $u['phone']]]);

        case 'DELETE draws/:id':
            run('DELETE FROM draws WHERE id = ?', [$id]);
            out(['ok' => true]);
    }
}

// Sample wheel and draw so the feature is visible on day one (tagged sample, removed with the samples).
function seed_games(): void
{
    if (!cfg('seed_samples', true) || cfg('seed_samples') === '0' || is_file(DATA_DIR . '/samples-removed')) return;
    if (is_file(DATA_DIR . '/games-seeded') || one('SELECT COUNT(*) n FROM wheel_prizes')['n'] > 0) return;
    $cafes = array_column(all('SELECT id, name FROM cafes WHERE sample = 1'), 'id', 'name');
    if (!$cafes) return;
    tx(function () use ($cafes) {
        $t = now_ms();
        $add = fn($cafe, $type, $val, $min, $w) => isset($cafes[$cafe]) && run('INSERT INTO wheel_prizes (cafe_id, discount_type, discount_value, min_bill, valid_days, weight, sample, created_at) VALUES (?,?,?,?,14,?,1,?)', [$cafes[$cafe], $type, $val, $min, $w, $t]);
        $add('Brew & Bloom', 'percent', 10, null, 30);
        $add('Crumb Theory', 'flat', 50, 300, 20);
        $add('Tandoor Terrace', 'percent', 20, 500, 10);
        $add('Lumen Grand', 'flat', 200, 1200, 4);
        run("INSERT INTO wheel_prizes (cafe_id, discount_type, weight, sample, created_at) VALUES (NULL, '', 36, 1, ?)", [$t]);
        run('INSERT INTO draws (title, prize, cafe_id, photo, ends_on, sample, created_at) VALUES (?,?,?,?,?,1,?)',
            ['Dinner for two', 'A four-course dinner for two at Lumen Grand', $cafes['Lumen Grand'] ?? null, '/img/fine-dining.jpg', gmdate('Y-m-d', time() + 86400 * 21), $t]);
    });
    @file_put_contents(DATA_DIR . '/games-seeded', (string) time());
}
