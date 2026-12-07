<?php
// Signage Work Manager — JSON API. The web page calls api.php?r=/path
declare(strict_types=1);
define('SG_ROOT', __DIR__);
ini_set('display_errors', '0');
ini_set('serialize_precision', '-1');
require SG_ROOT . '/app/lib.php';
require SG_ROOT . '/app/core.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

const ROLES = ['admin', 'manager', 'staff'];

function out($data, int $status = 200): void {
  http_response_code($status);
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
  exit;
}

// ---------- auth ----------
function client_ip(): string { return $_SERVER['REMOTE_ADDR'] ?? ''; }
function bearer(): string {
  $h = $_SERVER['HTTP_X_AUTH_TOKEN'] ?? ($_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
  return str_starts_with($h, 'Bearer ') ? substr($h, 7) : $h;
}
function new_session(int $uid): string {
  $t = bin2hex(random_bytes(32));
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', $t, $uid, gmdate('Y-m-d\TH:i:s\Z', time() + 7 * 86400));
  run('DELETE FROM sessions WHERE expires_at < ?', gmdate('Y-m-d\TH:i:s\Z'));
  return $t;
}
function current_user(): ?array {
  $t = bearer();
  if ($t === '') return null;
  $s = get('SELECT * FROM sessions WHERE token = ?', $t);
  if (!$s || $s['expires_at'] < gmdate('Y-m-d\TH:i:s\Z')) return null;
  $u = get('SELECT id, name, username, role, phone, active FROM users WHERE id = ?', $s['user_id']);
  return $u && $u['active'] ? $u : null;
}
function hash_pw(string $pw): string { return password_hash($pw, PASSWORD_DEFAULT); }

// ---------- request ----------
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
// Many shared hosts block PUT/DELETE, so the page sends POST with _m=PUT|DELETE
if ($method === 'POST' && in_array($_GET['_m'] ?? '', ['PUT', 'DELETE'], true)) $method = $_GET['_m'];
$path = '/' . trim((string)($_GET['r'] ?? ''), '/');
$Q = $_GET; unset($Q['r'], $Q['_m']);
$raw = file_get_contents('php://input');
$B = $raw !== '' && $raw !== false ? json_decode($raw, true) : [];
if (!is_array($B)) $B = [];
$U = null;

function route(string $m, string $pattern, ?array &$params): bool {
  global $method, $path;
  if ($m !== $method) return false;
  $re = '#^' . preg_replace('#:(\w+)#', '(?P<$1>\d+)', $pattern) . '$#';
  if (!preg_match($re, $path, $mm)) return false;
  $params = array_filter($mm, 'is_string', ARRAY_FILTER_USE_KEY);
  return true;
}
function need(string ...$roles): void { global $U; if (!in_array($U['role'], $roles, true)) throw new HttpError(403, 'You do not have permission for this'); }
function managers(): void { need('admin', 'manager'); }
function admins(): void { need('admin'); }
function must_exist(string $table, $id, string $what): void { if (!get("SELECT id FROM $table WHERE id = ?", $id)) throw new HttpError(404, "$what not found"); }

try {
  db();
  $p = null;

  // ----- public -----
  if (route('GET', '/health', $p)) out(['ok' => true]);
  if (route('GET', '/setup', $p)) out(['needed' => !get('SELECT id FROM users LIMIT 1')]);
  if (route('POST', '/setup', $p)) {
    if (get('SELECT id FROM users LIMIT 1')) throw new HttpError(403, 'Setup is already done');
    $name = str($B['name'] ?? '', 100) ?: 'Administrator'; $username = str($B['username'] ?? '', 50); $pw = str($B['password'] ?? '', 200);
    if ($username === '' || strlen($pw) < 6) throw bad('Choose a username and a password of at least 6 characters');
    $id = run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', $name, $username, hash_pw($pw), 'admin');
    if (!empty($B['company_name'])) set_setting('company_name', str($B['company_name'], 200));
    out(['token' => new_session($id)]);
  }
  if (route('POST', '/login', $p)) {
    $username = str($B['username'] ?? '', 100);
    $key = client_ip() . '|' . strtolower($username);
    $f = get('SELECT * FROM login_fails WHERE k = ?', $key);
    if ($f && $f['count'] >= 10 && time() - $f['first'] < 900) throw new HttpError(429, 'Too many failed sign-ins. Try again in 15 minutes.');
    $u = get('SELECT * FROM users WHERE username = ? AND active = 1', $username);
    if (!$u || !password_verify(str($B['password'] ?? '', 200), $u['password_hash'])) {
      if (!$f || time() - $f['first'] > 900) run('INSERT OR REPLACE INTO login_fails (k, count, first) VALUES (?, 1, ?)', $key, time());
      else run('UPDATE login_fails SET count = count + 1 WHERE k = ?', $key);
      throw new HttpError(401, 'Wrong username or password');
    }
    run('DELETE FROM login_fails WHERE k = ?', $key);
    out(['token' => new_session($u['id']), 'user' => ['id' => $u['id'], 'name' => $u['name'], 'username' => $u['username'], 'role' => $u['role']]]);
  }

  // ----- signed in -----
  $U = current_user();
  if (!$U) throw new HttpError(401, 'Please sign in');

  if (route('POST', '/logout', $p)) { run('DELETE FROM sessions WHERE token = ?', bearer()); out(['ok' => true]); }
  if (route('GET', '/me', $p)) out($U);
  if (route('GET', '/meta', $p)) out([
    'user' => $U, 'settings' => all_settings(), 'statuses' => STATUSES, 'open_statuses' => OPEN_STATUSES, 'priorities' => PRIORITIES,
    'units' => array_keys(UNIT_TO_FT), 'rate_types' => RATE_TYPES, 'pay_modes' => PAY_MODES, 'expense_categories' => EXPENSE_CATEGORIES, 'task_kinds' => TASK_KINDS,
    'users' => all('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name'), 'roles' => ROLES,
  ]);
  if (route('POST', '/password', $p)) {
    $u = get('SELECT * FROM users WHERE id = ?', $U['id']);
    if (!password_verify(str($B['current'] ?? '', 200), $u['password_hash'])) throw bad('Current password is wrong');
    if (strlen(str($B['password'] ?? '', 200)) < 6) throw bad('New password must be at least 6 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hash_pw((string)$B['password']), $u['id']);
    out(['ok' => true]);
  }

  // settings & users
  if (route('PUT', '/settings', $p)) {
    admins();
    foreach (array_keys(default_settings()) as $k) if (array_key_exists($k, $B)) {
      $v = $B[$k];
      if ($k === 'gst_rate') $v = num($v);
      elseif ($k === 'sign_types') $v = array_values(array_filter(array_map(fn($s) => str($s, 100), is_array($v) ? $v : explode("\n", (string)$v)), fn($s) => $s !== ''));
      else $v = str($v, 3000);
      set_setting($k, $v);
    }
    out(all_settings());
  }
  if (route('GET', '/users', $p)) { managers(); out(all('SELECT id, name, username, role, phone, active, created_at FROM users ORDER BY active DESC, name')); }
  if (route('POST', '/users', $p)) {
    admins();
    $name = str($B['name'] ?? '', 100); $username = str($B['username'] ?? '', 50); $pw = str($B['password'] ?? '', 200);
    if ($name === '' || $username === '') throw bad('Name and username are required');
    if (strlen($pw) < 6) throw bad('Password must be at least 6 characters');
    if (get('SELECT id FROM users WHERE username = ?', $username)) throw bad('That username is taken');
    out(['id' => run('INSERT INTO users (name, username, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)', $name, $username, hash_pw($pw), one_of($B['role'] ?? '', ROLES, 'staff'), str($B['phone'] ?? '', 30))]);
  }
  if (route('PUT', '/users/:id', $p)) {
    admins();
    $u = get('SELECT * FROM users WHERE id = ?', $p['id']);
    if (!$u) throw new HttpError(404, 'User not found');
    $role = one_of($B['role'] ?? '', ROLES, $u['role']);
    $active = array_key_exists('active', $B) ? (truthy($B['active']) ? 1 : 0) : $u['active'];
    if ($u['id'] === $U['id'] && ($role !== 'admin' || !$active)) throw bad('You cannot remove your own admin access');
    run('UPDATE users SET name = ?, role = ?, phone = ?, active = ? WHERE id = ?', str($B['name'] ?? '', 100) ?: $u['name'], $role, str($B['phone'] ?? $u['phone'], 30), $active, $u['id']);
    if (!empty($B['password'])) {
      if (strlen((string)$B['password']) < 6) throw bad('Password must be at least 6 characters');
      run('UPDATE users SET password_hash = ? WHERE id = ?', hash_pw((string)$B['password']), $u['id']);
      run('DELETE FROM sessions WHERE user_id = ?', $u['id']);
    }
    if (!$active) run('DELETE FROM sessions WHERE user_id = ?', $u['id']);
    out(['ok' => true]);
  }

  // clients
  $CF = ['name', 'company', 'phone', 'email', 'address', 'gstin', 'notes'];
  if (route('GET', '/clients', $p)) {
    $q = '%' . str($Q['q'] ?? '', 100) . '%';
    $clients = all('SELECT * FROM clients WHERE name LIKE ? OR company LIKE ? OR phone LIKE ? ORDER BY name', $q, $q, $q);
    $by = [];
    foreach (with_totals(all("SELECT * FROM jobs WHERE client_id IS NOT NULL AND status != 'cancelled'")) as $j) {
      $x = $by[$j['client_id']] ?? ['jobs' => 0, 'open_jobs' => 0, 'billed' => 0, 'balance' => 0, 'last_job' => null];
      $x['jobs']++; if (in_array($j['status'], OPEN_STATUSES, true)) $x['open_jobs']++;
      $x['billed'] += $j['total']; if (!in_array($j['status'], PRE_ORDER, true)) $x['balance'] += $j['balance'];
      if (!$x['last_job'] || $j['enquiry_date'] > $x['last_job']) $x['last_job'] = $j['enquiry_date'];
      $by[$j['client_id']] = $x;
    }
    out(array_map(function ($c) use ($by) {
      $x = $by[$c['id']] ?? ['jobs' => 0, 'open_jobs' => 0, 'billed' => 0, 'balance' => 0, 'last_job' => null];
      return array_merge($c, $x, ['billed' => r2($x['billed']), 'balance' => r2($x['balance'])]);
    }, $clients));
  }
  if (route('GET', '/clients/:id', $p)) {
    $c = get('SELECT * FROM clients WHERE id = ?', $p['id']);
    if (!$c) throw new HttpError(404, 'Client not found');
    $c['jobs'] = with_totals(all(JOB_SELECT . ' WHERE j.client_id = ? ORDER BY j.id DESC', $c['id']));
    out($c);
  }
  if (route('POST', '/clients', $p)) {
    if (str($B['name'] ?? '') === '') throw bad('Client name is required');
    out(['id' => run('INSERT INTO clients (' . implode(', ', $CF) . ') VALUES (' . placeholders($CF) . ')', ...array_map(fn($k) => str($B[$k] ?? ''), $CF))]);
  }
  if (route('PUT', '/clients/:id', $p)) {
    must_exist('clients', $p['id'], 'Client');
    if (str($B['name'] ?? '') === '') throw bad('Client name is required');
    run('UPDATE clients SET ' . implode(', ', array_map(fn($k) => "$k = ?", $CF)) . ' WHERE id = ?', ...array_merge(array_map(fn($k) => str($B[$k] ?? ''), $CF), [$p['id']]));
    out(['ok' => true]);
  }
  if (route('DELETE', '/clients/:id', $p)) {
    managers();
    if (get('SELECT id FROM jobs WHERE client_id = ? LIMIT 1', $p['id'])) throw bad('This client has jobs. Delete or move those jobs first.');
    run('DELETE FROM clients WHERE id = ?', $p['id']);
    out(['ok' => true]);
  }

  // jobs
  if (route('GET', '/jobs', $p)) {
    $w = []; $a = [];
    $st = $Q['status'] ?? '';
    if ($st === 'open') { $w[] = 'j.status IN (' . placeholders(OPEN_STATUSES) . ')'; array_push($a, ...OPEN_STATUSES); }
    elseif ($st !== '') { $w[] = 'j.status = ?'; $a[] = $st; }
    foreach (['client_id' => 'j.client_id = ?', 'assigned_to' => 'j.assigned_to = ?', 'from' => 'j.enquiry_date >= ?', 'to' => 'j.enquiry_date <= ?'] as $k => $cond)
      if (($Q[$k] ?? '') !== '') { $w[] = $cond; $a[] = $Q[$k]; }
    if (($Q['q'] ?? '') !== '') {
      $s = '%' . str($Q['q'], 100) . '%';
      $w[] = '(j.job_no LIKE ? OR j.title LIKE ? OR j.site_location LIKE ? OR j.job_type LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR c.company LIKE ?)';
      array_push($a, $s, $s, $s, $s, $s, $s, $s);
    }
    $jobs = with_totals(all(JOB_SELECT . ($w ? ' WHERE ' . implode(' AND ', $w) : '') . ' ORDER BY j.id DESC', ...$a));
    if (!empty($Q['overdue'])) $jobs = array_filter($jobs, fn($j) => $j['overdue']);
    if (!empty($Q['unpaid'])) $jobs = array_filter($jobs, fn($j) => $j['balance'] > 0.5 && !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'cancelled'], true));
    out(array_values($jobs));
  }
  if (route('GET', '/jobs/:id', $p)) out(load_job($p['id']));
  if (route('POST', '/jobs', $p)) {
    $id = tx(function () use (&$B, $U) {
      if (empty($B['client_id']) && is_array($B['new_client'] ?? null) && str($B['new_client']['name'] ?? '') !== '') {
        $nc = $B['new_client'];
        $B['client_id'] = run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', str($nc['name'], 200), str($nc['phone'] ?? '', 30), str($nc['company'] ?? '', 200), str($nc['address'] ?? '', 500));
      }
      return create_job($B, $U);
    });
    out(load_job($id));
  }
  if (route('PUT', '/jobs/:id', $p)) { tx(fn() => update_job($p['id'], $B, $U)); out(load_job($p['id'])); }
  if (route('POST', '/jobs/:id/duplicate', $p)) {
    $j = load_job($p['id']);
    $id = tx(fn() => create_job(array_merge($j, ['job_no' => '', 'status' => 'enquiry', 'enquiry_date' => today(), 'due_date' => null, 'completed_date' => null, 'title' => $j['title'] . ' (copy)']), $U));
    out(load_job($id));
  }
  if (route('POST', '/jobs/:id/notes', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $t = str($B['text'] ?? '', 2000);
    if ($t === '') throw bad('Write a note first');
    log_activity($p['id'], $U, $t);
    out(load_job($p['id']));
  }
  if (route('DELETE', '/jobs/:id', $p)) { managers(); run('DELETE FROM jobs WHERE id = ?', $p['id']); out(['ok' => true]); }

  // payments
  if (route('POST', '/jobs/:id/payments', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $amount = num($B['amount'] ?? 0);
    if (!$amount) throw bad('Enter the amount received');
    $mode = one_of($B['mode'] ?? '', PAY_MODES, 'cash');
    run('INSERT INTO payments (job_id, date, amount, mode, reference, notes) VALUES (?, ?, ?, ?, ?, ?)', $p['id'], date_or_null($B['date'] ?? null) ?: today(), $amount, $mode, str($B['reference'] ?? '', 200), str($B['notes'] ?? '', 500));
    log_activity($p['id'], $U, "Payment received: $amount ($mode)");
    out(load_job($p['id']));
  }
  if (route('GET', '/payments', $p)) {
    out(all('SELECT p.*, j.job_no, j.title, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id
      WHERE p.date BETWEEN ? AND ? ORDER BY p.date DESC, p.id DESC', date_or_null($Q['from'] ?? null) ?: '0000-01-01', date_or_null($Q['to'] ?? null) ?: '9999-12-31'));
  }
  if (route('DELETE', '/payments/:id', $p)) {
    managers();
    $pay = get('SELECT * FROM payments WHERE id = ?', $p['id']);
    if (!$pay) throw new HttpError(404, 'Payment not found');
    run('DELETE FROM payments WHERE id = ?', $pay['id']);
    log_activity($pay['job_id'], $U, "Payment of {$pay['amount']} on {$pay['date']} deleted");
    out(load_job($pay['job_id']));
  }

  // expenses
  $cleanExpense = function (array $b) {
    $amount = num($b['amount'] ?? 0);
    if (!$amount) throw bad('Enter the expense amount');
    if (!empty($b['job_id']) && !get('SELECT id FROM jobs WHERE id = ?', $b['job_id'])) throw bad('Job not found');
    return [!empty($b['job_id']) ? (int)num($b['job_id']) : null, date_or_null($b['date'] ?? null) ?: today(), one_of($b['category'] ?? '', EXPENSE_CATEGORIES, 'other'), str($b['description'] ?? '', 500), str($b['vendor'] ?? '', 200), $amount];
  };
  if (route('GET', '/expenses', $p)) {
    out(all('SELECT e.*, j.job_no, j.title AS job_title FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id WHERE e.date BETWEEN ? AND ? ORDER BY e.date DESC, e.id DESC',
      date_or_null($Q['from'] ?? null) ?: '0000-01-01', date_or_null($Q['to'] ?? null) ?: '9999-12-31'));
  }
  if (route('POST', '/expenses', $p)) {
    $v = $cleanExpense($B);
    $id = run('INSERT INTO expenses (job_id, date, category, description, vendor, amount) VALUES (?, ?, ?, ?, ?, ?)', ...$v);
    if ($v[0]) log_activity($v[0], $U, "Expense added: {$v[2]} {$v[5]}");
    out(['id' => $id]);
  }
  if (route('PUT', '/expenses/:id', $p)) {
    must_exist('expenses', $p['id'], 'Expense');
    run('UPDATE expenses SET job_id = ?, date = ?, category = ?, description = ?, vendor = ?, amount = ? WHERE id = ?', ...array_merge($cleanExpense($B), [$p['id']]));
    out(['ok' => true]);
  }
  if (route('DELETE', '/expenses/:id', $p)) { managers(); run('DELETE FROM expenses WHERE id = ?', $p['id']); out(['ok' => true]); }

  // tasks
  $cleanTask = fn(array $b) => [one_of($b['kind'] ?? '', TASK_KINDS, 'other'), date_or_null($b['date'] ?? null), str($b['time'] ?? '', 10), !empty($b['assigned_to']) ? (int)num($b['assigned_to']) : null, truthy($b['done'] ?? 0) ? 1 : 0, str($b['notes'] ?? '', 1000)];
  if (route('GET', '/tasks', $p)) {
    $w = []; $a = [];
    foreach (['from' => 't.date >= ?', 'to' => 't.date <= ?', 'assigned_to' => 't.assigned_to = ?'] as $k => $cond) if (($Q[$k] ?? '') !== '') { $w[] = $cond; $a[] = $Q[$k]; }
    if (($Q['done'] ?? '') !== '') { $w[] = 't.done = ?'; $a[] = $Q['done'] === '1' ? 1 : 0; }
    out(all('SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, j.status AS job_status, c.name AS client_name, c.phone AS client_phone
      FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id'
      . ($w ? ' WHERE ' . implode(' AND ', $w) : '') . ' ORDER BY t.date IS NULL, t.date, t.time, t.id', ...$a));
  }
  if (route('POST', '/jobs/:id/tasks', $p)) {
    must_exist('jobs', $p['id'], 'Job');
    $v = $cleanTask($B);
    run('INSERT INTO tasks (job_id, kind, date, time, assigned_to, done, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', $p['id'], ...$v);
    log_activity($p['id'], $U, 'Scheduled ' . str_replace('_', ' ', $v[0]) . ($v[1] ? ' on ' . $v[1] : ''));
    out(load_job($p['id']));
  }
  if (route('PUT', '/tasks/:id', $p)) {
    $t = get('SELECT * FROM tasks WHERE id = ?', $p['id']);
    if (!$t) throw new HttpError(404, 'Task not found');
    $v = $cleanTask(array_merge($t, $B));
    run('UPDATE tasks SET kind = ?, date = ?, time = ?, assigned_to = ?, done = ?, notes = ? WHERE id = ?', ...array_merge($v, [$t['id']]));
    if ($v[4] && !$t['done']) log_activity($t['job_id'], $U, str_replace('_', ' ', $v[0]) . ' done');
    out(load_job($t['job_id']));
  }
  if (route('DELETE', '/tasks/:id', $p)) {
    $t = get('SELECT * FROM tasks WHERE id = ?', $p['id']);
    if (!$t) throw new HttpError(404, 'Task not found');
    run('DELETE FROM tasks WHERE id = ?', $t['id']);
    out(load_job($t['job_id']));
  }

  // rate card
  $cleanRate = function (array $b) {
    if (str($b['name'] ?? '') === '') throw bad('Name is required');
    return [str($b['name'], 200), str($b['sign_type'] ?? '', 100), str($b['material'] ?? '', 200), one_of($b['rate_type'] ?? '', RATE_TYPES, 'sqft'), num($b['rate'] ?? 0), str($b['notes'] ?? '', 500)];
  };
  if (route('GET', '/rates', $p)) out(all('SELECT * FROM rates ORDER BY sign_type, name'));
  if (route('POST', '/rates', $p)) { managers(); out(['id' => run('INSERT INTO rates (name, sign_type, material, rate_type, rate, notes) VALUES (?, ?, ?, ?, ?, ?)', ...$cleanRate($B))]); }
  if (route('PUT', '/rates/:id', $p)) { managers(); run('UPDATE rates SET name = ?, sign_type = ?, material = ?, rate_type = ?, rate = ?, notes = ? WHERE id = ?', ...array_merge($cleanRate($B), [$p['id']])); out(['ok' => true]); }
  if (route('DELETE', '/rates/:id', $p)) { managers(); run('DELETE FROM rates WHERE id = ?', $p['id']); out(['ok' => true]); }

  // dashboard & reports
  if (route('GET', '/dashboard', $p)) {
    $t = today(); $month = substr($t, 0, 7) . '-01'; $weekEnd = date('Y-m-d', strtotime('+7 days'));
    $jobs = with_totals(all(JOB_SELECT . " WHERE j.status != 'cancelled'"));
    $open = array_values(array_filter($jobs, fn($j) => in_array($j['status'], OPEN_STATUSES, true)));
    $counts = array_fill_keys(STATUSES, 0);
    foreach (all('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status') as $r) $counts[$r['status']] = $r['n'];
    $recv = array_values(array_filter($jobs, fn($j) => !in_array($j['status'], PRE_ORDER, true) && $j['balance'] > 0.5));
    $sumTotal = fn($list) => r2(array_sum(array_column($list, 'total')));
    $overdue = array_values(array_filter($open, fn($j) => $j['overdue'])); usort($overdue, fn($a, $b) => strcmp($a['due_date'], $b['due_date']));
    $soon = array_values(array_filter($open, fn($j) => $j['due_date'] && $j['due_date'] >= $t && $j['due_date'] <= $weekEnd)); usort($soon, fn($a, $b) => strcmp($a['due_date'], $b['due_date']));
    $top = $recv; usort($top, fn($a, $b) => $b['balance'] <=> $a['balance']);
    $recent = $jobs; usort($recent, fn($a, $b) => $b['id'] <=> $a['id']);
    out([
      'counts' => $counts, 'open_jobs' => count($open),
      'open_value' => $sumTotal(array_filter($open, fn($j) => !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'on_hold'], true))),
      'pipeline_value' => $sumTotal(array_filter($open, fn($j) => in_array($j['status'], PRE_ORDER, true))),
      'receivable' => r2(array_sum(array_column($recv, 'balance'))),
      'collected_month' => r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE date >= ?', $month)['s']),
      'expenses_month' => r2(get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE date >= ?', $month)['s']),
      'completed_month' => count(array_filter($jobs, fn($j) => $j['status'] === 'completed' && $j['completed_date'] >= $month)),
      'overdue' => array_slice($overdue, 0, 20), 'due_soon' => array_slice($soon, 0, 20),
      'today_tasks' => all('SELECT t.*, u.name AS assigned_name, j.job_no, j.title, j.site_location, c.name AS client_name, c.phone AS client_phone FROM tasks t JOIN jobs j ON j.id = t.job_id
        LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN clients c ON c.id = j.client_id WHERE t.done = 0 AND t.date <= ? ORDER BY t.date, t.time', $t),
      'top_receivable' => array_slice($top, 0, 10), 'recent' => array_slice($recent, 0, 8),
    ]);
  }
  if (route('GET', '/reports', $p)) {
    managers();
    $y = date('Y');
    out(report(date_or_null($Q['from'] ?? null) ?: "$y-01-01", date_or_null($Q['to'] ?? null) ?: "$y-12-31"));
  }

  // Excel: the browser builds and reads the .xlsx files; these give it the data
  if (route('GET', '/export', $p)) {
    managers();
    out([
      'jobs' => with_totals(all(JOB_SELECT . ' ORDER BY j.id')),
      'items' => array_map('decorate_item', all('SELECT i.*, j.job_no FROM job_items i JOIN jobs j ON j.id = i.job_id ORDER BY j.id, i.sort, i.id')),
      'clients' => all('SELECT * FROM clients ORDER BY name'),
      'payments' => all('SELECT p.*, j.job_no, c.name AS client_name FROM payments p JOIN jobs j ON j.id = p.job_id LEFT JOIN clients c ON c.id = j.client_id ORDER BY p.date, p.id'),
      'expenses' => all('SELECT e.*, j.job_no FROM expenses e LEFT JOIN jobs j ON j.id = e.job_id ORDER BY e.date, e.id'),
      'tasks' => all('SELECT t.*, j.job_no, j.site_location, u.name AS assigned_name FROM tasks t JOIN jobs j ON j.id = t.job_id LEFT JOIN users u ON u.id = t.assigned_to ORDER BY t.date, t.time'),
    ]);
  }
  if (route('POST', '/import/commit', $p)) {
    managers();
    @set_time_limit(300);
    out(tx(fn() => import_rows($B['rows'] ?? null, $B['mapping'] ?? [], is_array($B['defaults'] ?? null) ? $B['defaults'] : [], $U)));
  }

  throw new HttpError(404, 'Not found');
} catch (HttpError $e) {
  out(['error' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
  error_log('[signage] ' . $e);
  out(['error' => 'Something went wrong on the server'], 500);
}
