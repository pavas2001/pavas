<?php
// Website admin: one username + password from config.php. Sees and manages everything.
declare(strict_types=1);

const ADMIN_COOKIE = 'pc_admin';
const ADMIN_HOURS = 12;

function admin_configured(): bool { return mb_strlen((string) cfg('admin_password')) >= 10; }

function admin_set_cookie(string $value, int $expires): void
{
    setcookie(ADMIN_COOKIE, $value, ['expires' => $expires, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict', 'secure' => is_https()]);
}

function is_admin(): bool
{
    $t = $_COOKIE[ADMIN_COOKIE] ?? '';
    if ($t === '' || !admin_configured()) return false;
    $row = one('SELECT expires_at FROM admin_sessions WHERE token_hash = ?', [hmac('admin|' . $t)]);
    return $row && $row['expires_at'] > now_ms();
}

function require_admin(): void
{
    if (!is_admin()) throw new HttpError(401, 'Please log in as admin.');
    // Admin changes must come from this site's own pages.
    if (in_array($_SERVER['REQUEST_METHOD'], ['POST', 'PATCH', 'PUT', 'DELETE'], true)) {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $host = $_SERVER['HTTP_HOST'] ?? '';
        if ($origin !== '' && parse_url($origin, PHP_URL_HOST) !== parse_url('http://' . $host, PHP_URL_HOST)) throw new HttpError(403, 'Blocked.');
    }
}

function admin_login(array $b): void
{
    if (!admin_configured()) throw new HttpError(403, 'Admin login is switched off. Set admin_password (10+ characters) in config.php first.');
    $since = now_ms() - 15 * 60000;
    run('DELETE FROM admin_attempts WHERE created_at < ?', [now_ms() - 86400000]);
    if (one('SELECT COUNT(*) n FROM admin_attempts WHERE ip = ? AND created_at > ?', [client_ip(), $since])['n'] >= 5)
        throw new HttpError(429, 'Too many wrong tries. Wait 15 minutes and try again.');
    $okUser = hash_equals(hash('sha256', (string) cfg('admin_username', 'admin')), hash('sha256', str($b['username'] ?? '', 100)));
    $okPass = hash_equals(hash('sha256', (string) cfg('admin_password')), hash('sha256', is_string($b['password'] ?? null) ? $b['password'] : ''));
    if (!$okUser || !$okPass) {
        run('INSERT INTO admin_attempts (ip, created_at) VALUES (?, ?)', [client_ip(), now_ms()]);
        usleep(400000);
        throw new HttpError(401, 'Wrong username or password.');
    }
    run('DELETE FROM admin_attempts WHERE ip = ?', [client_ip()]);
    run('DELETE FROM admin_sessions WHERE expires_at < ?', [now_ms()]);
    $token = bin2hex(random_bytes(32));
    run('INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)', [hmac('admin|' . $token), now_ms() + ADMIN_HOURS * 3600000]);
    admin_set_cookie($token, time() + ADMIN_HOURS * 3600);
}

function admin_route(string $method, string $path): never
{
    $seg = explode('/', $path);
    $id = int_or_null(end($seg));
    $route = $method . ' ' . preg_replace('#/\d+$#', '/:id', $path);

    if ($route === 'POST login') { admin_login(body()); out(['ok' => true]); }
    if ($route === 'POST logout') {
        $t = $_COOKIE[ADMIN_COOKIE] ?? '';
        if ($t !== '') run('DELETE FROM admin_sessions WHERE token_hash = ?', [hmac('admin|' . $t)]);
        admin_set_cookie('', time() - 3600);
        out(['ok' => true]);
    }
    if ($route === 'GET me') out(['admin' => is_admin(), 'configured' => admin_configured()]);

    require_admin();
    games_admin_route($method, $path);
    switch ($route) {
        case 'GET stats':
            $n = fn(string $sql, array $p = []) => (int) one($sql, $p)['n'];
            out([
                'diners' => $n("SELECT COUNT(*) n FROM users WHERE role = 'customer'"),
                'owners' => $n("SELECT COUNT(*) n FROM users WHERE role = 'owner'"),
                'cafes' => $n('SELECT COUNT(*) n FROM cafes'),
                'sampleCafes' => $n('SELECT COUNT(*) n FROM cafes WHERE sample = 1'),
                'liveOffers' => $n('SELECT COUNT(*) n FROM offers o WHERE ' . LIVE, [today()]),
                'offers' => $n('SELECT COUNT(*) n FROM offers WHERE prize = 0'),
                'claims' => $n('SELECT COUNT(*) n FROM claims'),
                'redeemed' => $n("SELECT COUNT(*) n FROM claims WHERE status = 'redeemed'"),
                'newDiners7d' => $n("SELECT COUNT(*) n FROM users WHERE role = 'customer' AND created_at > ?", [now_ms() - 7 * 86400000]),
                'smsTestMode' => test_mode(),
                'otpChannel' => otp_channel(),
                'samplesOn' => (bool) cfg('seed_samples', true) && cfg('seed_samples') !== '0',
            ]);

        case 'GET offers':
            $rows = all(OFFER_SELECT . ' WHERE o.prize = 0 ORDER BY o.created_at DESC LIMIT 500');
            $counts = array_column(all("SELECT offer_id, COUNT(*) n, SUM(status = 'redeemed') used FROM claims GROUP BY offer_id"), null, 'offer_id');
            out(['offers' => array_map(fn($o) => public_offer($o) + ['claims' => (int) ($counts[$o['id']]['n'] ?? 0), 'redeemed' => (int) ($counts[$o['id']]['used'] ?? 0)], $rows)]);

        case 'PATCH offers/:id':
            $b = body();
            if (!is_bool($b['active'] ?? null)) throw new HttpError(400, 'Nothing to change.');
            run('UPDATE offers SET active = ? WHERE id = ?', [$b['active'] ? 1 : 0, $id]);
            out(['ok' => true]);

        case 'DELETE offers/:id':
            run('DELETE FROM offers WHERE id = ?', [$id]);
            out(['ok' => true]);

        case 'GET cafes':
            $rows = all("SELECT c.*, u.name owner_name, u.phone owner_phone,
                (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id) offers_total,
                (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id AND " . LIVE . ") offers
                FROM cafes c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.sample ASC, c.created_at DESC", [today()]);
            out(['cafes' => array_map(fn($c) => public_cafe($c) + ['offersTotal' => (int) $c['offers_total'], 'ownerName' => $c['owner_name'], 'ownerPhone' => $c['owner_phone'], 'createdAt' => (int) $c['created_at']], $rows)]);

        case 'POST cafes':
            // Café owners cannot sign up on the site: the admin lists a café and its owner here,
            // then the owner logs in at /partner/login with this mobile number.
            $b = body();
            $phone = norm_phone($b['phone'] ?? '');
            $owner = str($b['ownerName'] ?? '', 60);
            $cname = str($b['name'] ?? '', 80);
            if ($owner === '') throw new HttpError(400, "Enter the owner's name.");
            if (!$phone) throw new HttpError(400, "Enter the owner's mobile number.");
            if ($cname === '') throw new HttpError(400, 'Enter the café name.');
            if (!in_array($b['type'] ?? '', TYPES, true)) throw new HttpError(400, 'Pick what kind of place it is.');
            if (one("SELECT id FROM users WHERE phone = ? AND role = 'owner'", [$phone]))
                throw new HttpError(409, 'This mobile number already owns a café on PomCaff.');
            $cid = tx(function () use ($phone, $owner, $cname, $b) {
                $uid = run("INSERT INTO users (phone, role, name, created_at) VALUES (?, 'owner', ?, ?)", [$phone, $owner, now_ms()]);
                return run('INSERT INTO cafes (owner_id, name, type, area, city, created_at) VALUES (?,?,?,?,?,?)',
                    [$uid, $cname, $b['type'], str($b['area'] ?? '', 60), str($b['city'] ?? '', 60), now_ms()]);
            });
            out(['ok' => true, 'id' => (int) $cid, 'phone' => $phone]);

        case 'DELETE cafes/:id':
            run('DELETE FROM cafes WHERE id = ?', [$id]);
            out(['ok' => true]);

        case 'GET users':
            $rows = all("SELECT u.*, c.name cafe_name, c.id cafe_id,
                (SELECT COUNT(*) FROM claims cl WHERE cl.user_id = u.id) claims
                FROM users u LEFT JOIN cafes c ON c.owner_id = u.id ORDER BY u.created_at DESC LIMIT 1000");
            out(['users' => array_map(fn($u) => ['id' => (int) $u['id'], 'name' => $u['name'], 'phone' => $u['phone'], 'role' => $u['role'],
                'createdAt' => (int) $u['created_at'], 'cafe' => $u['cafe_name'], 'cafeId' => $u['cafe_id'] === null ? null : (int) $u['cafe_id'], 'claims' => (int) $u['claims']], $rows)]);

        case 'DELETE users/:id':
            // Removing an owner also removes their café and its offers.
            tx(function () use ($id) {
                run('DELETE FROM cafes WHERE owner_id = ?', [$id]);
                run('DELETE FROM users WHERE id = ?', [$id]);
            });
            out(['ok' => true]);

        case 'GET claims':
            $rows = all('SELECT cl.code, cl.status, cl.created_at, cl.redeemed_at, u.name, u.phone, o.title, c.name cafe_name
                FROM claims cl JOIN users u ON u.id = cl.user_id JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id
                ORDER BY cl.created_at DESC LIMIT 300');
            out(['claims' => array_map(fn($r) => ['code' => $r['code'], 'status' => $r['status'], 'createdAt' => (int) $r['created_at'],
                'redeemedAt' => $r['redeemed_at'] === null ? null : (int) $r['redeemed_at'], 'diner' => $r['name'], 'phone' => $r['phone'], 'offer' => $r['title'], 'cafe' => $r['cafe_name']], $rows)]);

        case 'DELETE samples':
            run('DELETE FROM cafes WHERE sample = 1');
            run('DELETE FROM wheel_prizes WHERE sample = 1'); run('DELETE FROM draws WHERE sample = 1');
            file_put_contents(DATA_DIR . '/samples-removed', (string) time());
            @unlink(DATA_DIR . '/games-seeded');
            out(['ok' => true]);

        case 'POST samples':
            @unlink(DATA_DIR . '/samples-removed');
            seed_samples();
            seed_games();
            out(['ok' => true]);

        default:
            throw new HttpError(404, 'Not found.');
    }
}
