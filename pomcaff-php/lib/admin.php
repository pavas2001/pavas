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
                'codeTestMode' => test_mode(),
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
            out(delete_offer((int) $id));

        case 'GET report':
            out(admin_report());

        case 'POST upload':
            out(['url' => save_upload()]);

        case 'GET cafes':
            $rows = all("SELECT c.*, u.name owner_name, u.email owner_email, u.phone owner_phone,
                (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id) offers_total,
                (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id AND " . LIVE . ") offers
                FROM cafes c LEFT JOIN users u ON u.id = c.owner_id ORDER BY c.sample ASC, c.created_at DESC", [today()]);
            out(['cafeDomain' => (string) cfg('cafe_domain'), 'cafes' => array_map(fn($c) => public_cafe($c) + ['offersTotal' => (int) $c['offers_total'], 'ownerName' => $c['owner_name'], 'ownerEmail' => $c['owner_email'], 'ownerPhone' => $c['owner_phone'],
                'ownerId' => $c['owner_id'] === null ? null : (int) $c['owner_id'], 'createdAt' => (int) $c['created_at']], $rows)]);

        case 'POST cafes':
        case 'PATCH cafes/:id':
            // Café owners cannot sign up on the site: the admin lists a café, its details and its
            // owner here. The café gets its own page at /c/slug (and slug.osbo.info), and the owner
            // logs in at /partner/login with their email address (a code is emailed to them).
            $b = body();
            $old = $method === 'PATCH' ? one('SELECT * FROM cafes WHERE id = ?', [$id]) : null;
            if ($method === 'PATCH' && !$old) throw new HttpError(404, 'Café not found.');
            $email = norm_email($b['email'] ?? '');
            $phone = ($b['phone'] ?? '') === '' ? '' : (norm_phone($b['phone']) ?? throw new HttpError(400, "The owner's mobile number does not look right."));
            $owner = str($b['ownerName'] ?? '', 60);
            $cname = str($b['name'] ?? '', 80);
            if ($cname === '') throw new HttpError(400, 'Enter the café name.');
            if (!in_array($b['type'] ?? '', TYPES, true)) throw new HttpError(400, 'Pick what kind of place it is.');
            if ($owner === '') throw new HttpError(400, "Enter the owner's name.");
            if (!$email) throw new HttpError(400, "Enter the owner's email address. They log in with it.");
            $slug = strtolower(str($b['slug'] ?? '', 30));
            if ($slug === '') $slug = unique_slug($cname, (int) ($old['id'] ?? 0));
            if (!valid_slug($slug)) throw new HttpError(400, 'The web address can use a–z, 0–9 and dashes (not at the start or end), and cannot be a reserved word like www or admin.');
            if (one('SELECT id FROM cafes WHERE slug = ? AND id != ?', [$slug, (int) ($old['id'] ?? 0)])) throw new HttpError(409, "The web address “{$slug}” is taken. Pick another.");
            $cphone = ($b['cafePhone'] ?? '') === '' ? '' : (norm_phone($b['cafePhone']) ?? throw new HttpError(400, 'The café phone number does not look right.'));
            $hours = hours_input($b['hours'] ?? null);
            $f = [$cname, $b['type'], str($b['area'] ?? '', 60), str($b['city'] ?? '', 60), str($b['address'] ?? '', 160), str($b['about'] ?? '', 300),
                photo_path($b['photo'] ?? '') ?: ($old['photo'] ?? ''), $slug, $cphone, $hours];
            $taken = one("SELECT id FROM users WHERE email = ? AND role = 'owner'", [$email]);
            $cid = tx(function () use ($method, $old, $id, $email, $phone, $owner, $f, $taken) {
                if ($method === 'POST') {
                    if ($taken) throw new HttpError(409, 'This email already owns a café on PomCaff.');
                    $uid = run("INSERT INTO users (email, phone, role, name, created_at) VALUES (?, ?, 'owner', ?, ?)", [$email, $phone, $owner, now_ms()]);
                    return run('INSERT INTO cafes (owner_id, name, type, area, city, address, about, photo, slug, phone, hours, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [$uid, ...$f, now_ms()]);
                }
                // Editing: update the owner (or link a new owner email), then the café.
                $uid = $old['owner_id'];
                if ($uid) {
                    if ($taken && (int) $taken['id'] !== (int) $uid) throw new HttpError(409, 'This email already owns another café.');
                    run('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?', [$owner, $email, $phone, $uid]);
                } else {
                    if ($taken && one('SELECT id FROM cafes WHERE owner_id = ?', [$taken['id']])) throw new HttpError(409, 'This email already owns another café.');
                    $uid = $taken ? (int) $taken['id'] : run("INSERT INTO users (email, phone, role, name, created_at) VALUES (?, ?, 'owner', ?, ?)", [$email, $phone, $owner, now_ms()]);
                }
                run('UPDATE cafes SET name=?, type=?, area=?, city=?, address=?, about=?, photo=?, slug=?, phone=?, hours=?, owner_id=? WHERE id = ?', [...$f, $uid, $id]);
                return $id;
            });
            $c = one('SELECT * FROM cafes WHERE id = ?', [$cid]);
            out(['ok' => true, 'id' => (int) $cid, 'email' => $email, 'slug' => $c['slug'], 'portal' => portal_url($c), 'web' => cafe_web($c)]);

        case 'DELETE cafes/:id':
            run('DELETE FROM cafes WHERE id = ?', [$id]);
            out(['ok' => true]);

        case 'GET users':
            $rows = all("SELECT u.*, c.name cafe_name, c.id cafe_id,
                (SELECT COUNT(*) FROM claims cl WHERE cl.user_id = u.id) claims
                FROM users u LEFT JOIN cafes c ON c.owner_id = u.id ORDER BY u.created_at DESC LIMIT 1000");
            out(['users' => array_map(fn($u) => ['id' => (int) $u['id'], 'name' => $u['name'], 'email' => $u['email'], 'phone' => $u['phone'], 'role' => $u['role'],
                'createdAt' => (int) $u['created_at'], 'cafe' => $u['cafe_name'], 'cafeId' => $u['cafe_id'] === null ? null : (int) $u['cafe_id'], 'claims' => (int) $u['claims']], $rows)]);

        case 'DELETE users/:id':
            // Removing an owner also removes their café and its offers.
            tx(function () use ($id) {
                run('DELETE FROM cafes WHERE owner_id = ?', [$id]);
                run('DELETE FROM users WHERE id = ?', [$id]);
            });
            out(['ok' => true]);

        case 'GET claims':
            $rows = all('SELECT cl.code, cl.status, cl.created_at, cl.redeemed_at, cl.expires_on, u.name, u.email, o.title, c.name cafe_name
                FROM claims cl JOIN users u ON u.id = cl.user_id JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id
                ORDER BY cl.created_at DESC LIMIT 300');
            out(['claims' => array_map(fn($r) => ['code' => $r['code'], 'status' => claim_state($r), 'expiresOn' => $r['expires_on'], 'createdAt' => (int) $r['created_at'],
                'redeemedAt' => $r['redeemed_at'] === null ? null : (int) $r['redeemed_at'], 'diner' => $r['name'], 'email' => $r['email'], 'offer' => $r['title'], 'cafe' => $r['cafe_name']], $rows)]);

        case 'DELETE samples':
            run('DELETE FROM cafes WHERE sample = 1');
            run('DELETE FROM draws WHERE sample = 1');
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
