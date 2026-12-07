<?php
// Jobs, reports and Excel row import.
declare(strict_types=1);
if (!defined('SG_ROOT')) { http_response_code(403); exit; }

function log_activity($jobId, ?array $user, string $text): void {
  run('INSERT INTO activity (job_id, user_name, text) VALUES (?, ?, ?)', $jobId, $user ? $user['name'] : 'system', $text);
}
function placeholders(array $a): string { return implode(',', array_fill(0, count($a), '?')); }

function items_for(array $ids): array {
  $map = [];
  foreach ($ids as $id) $map[$id] = [];
  if (!$ids) return $map;
  foreach (all('SELECT * FROM job_items WHERE job_id IN (' . placeholders($ids) . ') ORDER BY sort, id', ...$ids) as $it) $map[$it['job_id']][] = $it;
  return $map;
}
function paid_for(array $ids): array {
  if (!$ids) return [];
  $m = [];
  foreach (all('SELECT job_id, SUM(amount) AS paid FROM payments WHERE job_id IN (' . placeholders($ids) . ') GROUP BY job_id', ...$ids) as $r) $m[$r['job_id']] = (float)$r['paid'];
  return $m;
}
function with_totals(array $jobs): array {
  $ids = array_column($jobs, 'id');
  $items = items_for($ids); $paid = paid_for($ids); $t = today();
  return array_map(function ($j) use ($items, $paid, $t) {
    $j = array_merge($j, job_totals($j, $items[$j['id']] ?? [], $paid[$j['id']] ?? 0));
    $j['overdue'] = !empty($j['due_date']) && $j['due_date'] < $t && in_array($j['status'], OPEN_STATUSES, true);
    return $j;
  }, $jobs);
}
const JOB_SELECT = 'SELECT j.*, c.name AS client_name, c.phone AS client_phone, c.company AS client_company, u.name AS assigned_name
  FROM jobs j LEFT JOIN clients c ON c.id = j.client_id LEFT JOIN users u ON u.id = j.assigned_to';

function load_job($id): array {
  $j = get(JOB_SELECT . ' WHERE j.id = ?', $id);
  if (!$j) throw new HttpError(404, 'Job not found');
  $job = with_totals([$j])[0];
  $job['items'] = array_map('decorate_item', all('SELECT * FROM job_items WHERE job_id = ? ORDER BY sort, id', $id));
  $job['payments'] = all('SELECT * FROM payments WHERE job_id = ? ORDER BY date, id', $id);
  $job['expenses'] = all('SELECT * FROM expenses WHERE job_id = ? ORDER BY date, id', $id);
  $job['tasks'] = all('SELECT t.*, u.name AS assigned_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to WHERE job_id = ? ORDER BY date IS NULL, date, time', $id);
  $job['activity'] = all('SELECT * FROM activity WHERE job_id = ? ORDER BY id DESC LIMIT 200', $id);
  $job['client'] = $job['client_id'] ? get('SELECT * FROM clients WHERE id = ?', $job['client_id']) : null;
  $job['expense_total'] = r2(array_sum(array_column($job['expenses'], 'amount')));
  $job['profit'] = r2($job['taxable'] - $job['expense_total']);
  return $job;
}

function next_job_no(): string {
  $prefix = str(get_setting('job_prefix'), 10) ?: 'SG';
  $base = $prefix . '-' . date('Y') . '-';
  $last = get('SELECT job_no FROM jobs WHERE job_no LIKE ? ORDER BY length(job_no) DESC, job_no DESC LIMIT 1', $base . '%');
  $n = $last ? ((int)substr($last['job_no'], strlen($base))) + 1 : 1;
  return $base . str_pad((string)$n, 4, '0', STR_PAD_LEFT);
}

function clean_item(array $it, int $i): array {
  return [
    'description' => str($it['description'] ?? '', 500), 'sign_type' => str($it['sign_type'] ?? '', 100), 'material' => str($it['material'] ?? '', 200),
    'width' => num($it['width'] ?? 0), 'height' => num($it['height'] ?? 0), 'unit' => one_of($it['unit'] ?? '', array_keys(UNIT_TO_FT), 'ft'),
    'qty' => (!isset($it['qty']) || $it['qty'] === '') ? 1.0 : num($it['qty']), 'rate_type' => one_of($it['rate_type'] ?? '', RATE_TYPES, 'sqft'),
    'rate' => num($it['rate'] ?? 0), 'sort' => $i,
  ];
}
function save_items(int $jobId, $items): void {
  run('DELETE FROM job_items WHERE job_id = ?', $jobId);
  $i = 0;
  foreach ((is_array($items) ? $items : []) as $raw) {
    if (!is_array($raw)) continue;
    $it = clean_item($raw, $i);
    if ($it['description'] === '' && !$it['rate'] && !$it['width']) continue;
    run('INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      $jobId, $it['description'], $it['sign_type'], $it['material'], $it['width'], $it['height'], $it['unit'], $it['qty'], $it['rate_type'], $it['rate'], $i++);
  }
}
function job_fields(): array {
  $id = fn($v) => $v ? ((int)num($v) ?: null) : null;
  return [
    'title' => fn($v) => str($v, 300), 'job_type' => fn($v) => str($v, 100), 'site_location' => fn($v) => str($v, 500),
    'status' => fn($v) => one_of($v, STATUSES, 'enquiry'), 'priority' => fn($v) => one_of($v, PRIORITIES, 'normal'),
    'enquiry_date' => 'date_or_null', 'due_date' => 'date_or_null', 'completed_date' => 'date_or_null',
    'client_id' => $id, 'assigned_to' => $id, 'discount' => 'num', 'gst_rate' => 'num',
    'source' => fn($v) => str($v, 100), 'notes' => fn($v) => str($v, 5000),
  ];
}
function create_job(array $b, ?array $user): int {
  if (str($b['title'] ?? '', 300) === '') throw bad('Job title is required');
  if (!empty($b['client_id']) && !get('SELECT id FROM clients WHERE id = ?', $b['client_id'])) throw bad('Client not found');
  $f = [];
  foreach (job_fields() as $k => $fn) $f[$k] = $fn($b[$k] ?? null);
  if (!isset($b['gst_rate']) || $b['gst_rate'] === '') $f['gst_rate'] = num(get_setting('gst_rate'));
  $f['enquiry_date'] = $f['enquiry_date'] ?: today();
  if ($f['status'] === 'completed' && !$f['completed_date']) $f['completed_date'] = today();
  $no = str($b['job_no'] ?? '', 40);
  $jobNo = $no !== '' && !get('SELECT id FROM jobs WHERE job_no = ?', $no) ? $no : next_job_no();
  $keys = array_keys($f);
  $id = run('INSERT INTO jobs (job_no, ' . implode(', ', $keys) . ') VALUES (?, ' . placeholders($keys) . ')', $jobNo, ...array_values($f));
  save_items($id, $b['items'] ?? []);
  log_activity($id, $user, 'Job created (' . str_replace('_', ' ', $f['status']) . ')');
  return $id;
}
function update_job($id, array $b, ?array $user): void {
  $old = get('SELECT * FROM jobs WHERE id = ?', $id);
  if (!$old) throw new HttpError(404, 'Job not found');
  $f = [];
  foreach (job_fields() as $k => $fn) if (array_key_exists($k, $b)) $f[$k] = $fn($b[$k]);
  if (array_key_exists('title', $f) && $f['title'] === '') throw bad('Job title is required');
  if (isset($f['status']) && $f['status'] !== $old['status']) {
    log_activity($id, $user, 'Status: ' . str_replace('_', ' ', $old['status']) . ' → ' . str_replace('_', ' ', $f['status']));
    if ($f['status'] === 'completed' && !(array_key_exists('completed_date', $b) && $f['completed_date'])) $f['completed_date'] = $old['completed_date'] ?: today();
    if ($f['status'] !== 'completed' && !array_key_exists('completed_date', $b)) $f['completed_date'] = null;
  }
  if ($f) {
    $set = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    run("UPDATE jobs SET $set, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", ...array_merge(array_values($f), [$id]));
  }
  if (isset($b['items']) && is_array($b['items'])) save_items((int)$id, $b['items']);
}

// ---------- reports ----------
function report(string $from, string $to): array {
  $jobs = with_totals(all(JOB_SELECT . " WHERE j.status != 'cancelled'"));
  $in = fn($d) => $d && $d >= $from && $d <= $to;
  $billed = array_values(array_filter($jobs, fn($j) => $j['status'] === 'completed' && $in($j['completed_date'])));
  $booked = array_values(array_filter($jobs, fn($j) => $in($j['enquiry_date']) && !in_array($j['status'], ['enquiry', 'site_visit', 'quoted', 'on_hold'], true)));
  $pays = all('SELECT p.*, j.job_no FROM payments p JOIN jobs j ON j.id = p.job_id WHERE p.date BETWEEN ? AND ?', $from, $to);
  $exps = all('SELECT * FROM expenses WHERE date BETWEEN ? AND ?', $from, $to);
  $months = [];
  $m = function ($k) use (&$months) { if (!isset($months[$k])) $months[$k] = ['month' => $k, 'completed_value' => 0, 'collected' => 0, 'expenses' => 0, 'jobs_completed' => 0, 'sqft' => 0]; };
  foreach ($billed as $j) { $k = substr($j['completed_date'], 0, 7); $m($k); $months[$k]['completed_value'] += $j['total']; $months[$k]['jobs_completed']++; $months[$k]['sqft'] += $j['sqft']; }
  foreach ($pays as $p) { $k = substr($p['date'], 0, 7); $m($k); $months[$k]['collected'] += $p['amount']; }
  foreach ($exps as $e) { $k = substr($e['date'], 0, 7); $m($k); $months[$k]['expenses'] += $e['amount']; }
  ksort($months);
  $monthly = array_map(fn($x) => array_merge($x, ['completed_value' => r2($x['completed_value']), 'collected' => r2($x['collected']), 'expenses' => r2($x['expenses']), 'sqft' => r2($x['sqft']), 'net_cash' => r2($x['collected'] - $x['expenses'])]), array_values($months));

  $byType = [];
  $items = items_for(array_column($booked, 'id'));
  foreach ($booked as $j) foreach ($items[$j['id']] as $it) {
    $k = $it['sign_type'] ?: ($j['job_type'] ?: 'Unspecified');
    $byType[$k] ??= ['sign_type' => $k, 'items' => 0, 'sqft' => 0, 'value' => 0];
    $byType[$k]['items']++; $byType[$k]['sqft'] += item_sqft($it) * num($it['qty']); $byType[$k]['value'] += item_amount($it);
  }
  $byType = array_map(fn($x) => array_merge($x, ['sqft' => r2($x['sqft']), 'value' => r2($x['value'])]), array_values($byType));
  usort($byType, fn($a, $b) => $b['value'] <=> $a['value']);
  $group = function (array $rows, string $key, string $name) {
    $g = [];
    foreach ($rows as $r) $g[$r[$key]] = ($g[$r[$key]] ?? 0) + $r['amount'];
    arsort($g);
    $out = [];
    foreach ($g as $k => $v) $out[] = [$name => $k, 'amount' => r2($v)];
    return $out;
  };
  $out = [];
  foreach ($jobs as $j) if ($j['balance'] > 0.5 && !in_array($j['status'], PRE_ORDER, true)) {
    $k = $j['client_id'] ?: 0;
    $out[$k] ??= ['client_id' => $j['client_id'], 'client_name' => $j['client_name'] ?: '(no client)', 'client_phone' => $j['client_phone'] ?: '', 'jobs' => 0, 'balance' => 0];
    $out[$k]['jobs']++; $out[$k]['balance'] += $j['balance'];
  }
  $out = array_map(fn($x) => array_merge($x, ['balance' => r2($x['balance'])]), array_values($out));
  usort($out, fn($a, $b) => $b['balance'] <=> $a['balance']);
  $sum = fn($a, $k) => r2(array_sum(array_column($a, $k)));
  $collected = $sum($pays, 'amount'); $spent = $sum($exps, 'amount');
  return [
    'from' => $from, 'to' => $to,
    'summary' => ['jobs_booked' => count($booked), 'booked_value' => $sum($booked, 'total'), 'jobs_completed' => count($billed), 'completed_value' => $sum($billed, 'total'),
      'collected' => $collected, 'expenses' => $spent, 'net_cash' => r2($collected - $spent), 'sqft_completed' => $sum($billed, 'sqft')],
    'monthly' => $monthly, 'by_sign_type' => $byType,
    'expenses_by_category' => $group($exps, 'category', 'category'), 'payments_by_mode' => $group($pays, 'mode', 'mode'),
    'outstanding' => $out,
  ];
}

// ---------- Excel import (rows already read in the browser) ----------
function parse_number($v): float {
  if (is_int($v) || is_float($v)) return (float)$v;
  $s = preg_replace('/[₹$,\s]|rs\.?|inr|\/-/iu', '', (string)$v);
  return preg_match('/^-?\d*\.?\d+/', $s, $m) ? (float)$m[0] : 0.0;
}
function parse_date($v): ?string {
  if ($v === null || $v === '') return null;
  if (is_numeric($v) && $v > 20000 && $v < 80000) return gmdate('Y-m-d', (int)round(((float)$v - 25569) * 86400)); // Excel serial
  $s = trim((string)$v);
  if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $s, $m)) return sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]);
  if (preg_match('/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/', $s, $m)) { // day first (India)
    $y = strlen($m[3]) === 2 ? '20' . $m[3] : $m[3];
    if ((int)$m[2] <= 12) return sprintf('%04d-%02d-%02d', $y, $m[2], $m[1]);
  }
  $t = strtotime($s);
  return $t ? date('Y-m-d', $t) : null;
}
function parse_status($v, string $dflt): string {
  $s = strtolower(trim((string)$v));
  if ($s === '') return $dflt;
  $rules = ['cancelled' => '/cancel|reject|lost|drop/', 'on_hold' => '/hold|wait|paus/', 'completed' => '/complet|done|finish|deliver|closed|installed|fixed/',
    'installation' => '/install|fix|fitting|mount/', 'production' => '/print|product|fabricat|progress|work|making|wip|pending/', 'design' => '/design|artwork|proof/',
    'approved' => '/approv|confirm|order/', 'quoted' => '/quot|estimate/', 'site_visit' => '/site|visit|measure/', 'enquiry' => '/enquir|inquir|lead|new/'];
  foreach ($rules as $st => $re) if (preg_match($re, $s)) return $st;
  return in_array($s, STATUSES, true) ? $s : $dflt;
}

function import_rows($rows, $mapping, array $defaults, array $user): array {
  if (!is_array($rows) || !$rows) throw bad('Nothing to import');
  $mapping = is_array($mapping) ? $mapping : [];
  $has = fn($k) => isset($mapping[$k]) && $mapping[$k] !== '' && $mapping[$k] !== null;
  $val = fn($r, $k) => $has($k) ? ($r[(int)$mapping[$k]] ?? '') : '';
  $txt = fn($r, $k) => trim((string)$val($r, $k));
  $res = ['jobs' => 0, 'items' => 0, 'clients' => 0, 'payments' => 0, 'skipped' => 0, 'duplicates' => 0, 'errors' => []];
  $created = []; $users = [];
  $defStatus = in_array($defaults['status'] ?? '', STATUSES, true) ? $defaults['status'] : 'completed';
  $gst = num($defaults['gst_rate'] ?? 0);
  $defUnit = one_of($defaults['unit'] ?? 'ft', array_keys(UNIT_TO_FT), 'ft');

  $addPayment = function (int $jobId, array $r, float $amount) use ($val, $has, &$res) {
    $paid = parse_number($val($r, 'paid'));
    if (!$paid && $has('balance') && $amount) $paid = max(0, $amount - parse_number($val($r, 'balance')));
    if ($paid > 0) {
      run('INSERT INTO payments (job_id, date, amount, mode, notes) VALUES (?, ?, ?, ?, ?)', $jobId, parse_date($val($r, 'date')) ?: today(), r2($paid), 'other', 'Imported from Excel');
      $res['payments']++;
    }
  };

  foreach ($rows as $i => $r) {
    if (!is_array($r)) { $res['skipped']++; continue; }
    try {
      $clientName = $txt($r, 'client_name'); $title = $txt($r, 'title') ?: $txt($r, 'sign_type');
      $amount = parse_number($val($r, 'amount')); $rate = parse_number($val($r, 'rate'));
      if ($clientName === '' && $title === '' && !$amount) { $res['skipped']++; continue; }
      $sheetNo = $txt($r, 'job_no');

      $w = parse_number($val($r, 'width')); $h = parse_number($val($r, 'height'));
      $unit = preg_match('/ft|in|cm|mm|m/', strtolower($txt($r, 'unit')), $um) ? $um[0] : $defUnit;
      if ((!$w || !$h) && $txt($r, 'size') !== '' && ($s = parse_size($txt($r, 'size')))) { $w = $s['width']; $h = $s['height']; if ($txt($r, 'unit') === '') $unit = $s['unit']; }
      $qty = parse_number($val($r, 'qty')) ?: 1; $sqft = parse_number($val($r, 'sqft'));
      if ((!$w || !$h) && $sqft) { $w = $sqft / $qty; $h = 1; $unit = 'ft'; }
      if ($rate && $w && $h) $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'sqft', 'rate' => $rate];
      elseif ($rate) $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'piece', 'rate' => $rate];
      else $item = ['width' => $w, 'height' => $h, 'unit' => $unit, 'qty' => $qty, 'rate_type' => 'lumpsum', 'rate' => $amount];
      $item['description'] = $txt($r, 'title') ?: ($txt($r, 'sign_type') ?: 'Signage work');
      $item['sign_type'] = $txt($r, 'sign_type'); $item['material'] = $txt($r, 'material');
      // when the sheet's amount disagrees with rate × size (e.g. a minimum charge), trust the amount
      if ($amount && $item['rate_type'] !== 'lumpsum' && abs(item_amount($item) - $amount) > 1) { $item['rate_type'] = 'lumpsum'; $item['rate'] = $amount; }

      if ($sheetNo !== '' && isset($created[$sheetNo])) { // another line of a job imported above
        $id = $created[$sheetNo];
        $n = get('SELECT COUNT(*) AS n FROM job_items WHERE job_id = ?', $id)['n'];
        run('INSERT INTO job_items (job_id, description, sign_type, material, width, height, unit, qty, rate_type, rate, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          $id, $item['description'], $item['sign_type'], $item['material'], $item['width'] ?: 0, $item['height'] ?: 0, $item['unit'], $item['qty'], $item['rate_type'], $item['rate'], $n);
        $res['items']++;
        $addPayment($id, $r, 0);
        continue;
      }
      if ($sheetNo !== '' && get('SELECT id FROM jobs WHERE job_no = ?', $sheetNo)) { $res['duplicates']++; continue; }

      $clientId = null;
      if ($clientName !== '') {
        $phone = preg_replace('/\.0$/', '', $txt($r, 'client_phone'));
        $c = $phone !== '' ? (get('SELECT id FROM clients WHERE phone = ?', $phone) ?: get("SELECT id FROM clients WHERE name = ? COLLATE NOCASE AND phone = ''", $clientName))
          : get('SELECT id FROM clients WHERE name = ? COLLATE NOCASE', $clientName);
        if ($c) $clientId = $c['id'];
        else { $clientId = run('INSERT INTO clients (name, phone, company, address) VALUES (?, ?, ?, ?)', $clientName, $phone, $txt($r, 'client_company'), $txt($r, 'client_address')); $res['clients']++; }
      }
      $assigned = null; $an = $txt($r, 'assigned');
      if ($an !== '') {
        $key = strtolower($an);
        if (!array_key_exists($key, $users)) $users[$key] = get('SELECT id FROM users WHERE name = ? COLLATE NOCASE OR username = ? COLLATE NOCASE', $an, $an)['id'] ?? null;
        $assigned = $users[$key];
      }
      $status = parse_status($txt($r, 'status'), $defStatus);
      $date = parse_date($val($r, 'date')) ?: today();
      $due = parse_date($val($r, 'due_date'));
      $notes = implode("\n", array_filter([$txt($r, 'notes'), $an !== '' && !$assigned ? "Assigned: $an" : '']));
      $id = create_job([
        'job_no' => $sheetNo, 'client_id' => $clientId, 'title' => $title ?: 'Signage work', 'job_type' => $txt($r, 'sign_type'), 'site_location' => $txt($r, 'site_location'),
        'status' => $status, 'enquiry_date' => $date, 'due_date' => $due,
        'completed_date' => parse_date($val($r, 'completed_date')) ?: ($status === 'completed' ? ($due ?: $date) : null),
        'assigned_to' => $assigned, 'gst_rate' => $gst, 'notes' => $notes, 'source' => 'Excel import', 'items' => [$item],
      ], $user);
      if ($sheetNo !== '') $created[$sheetNo] = $id;
      $res['jobs']++; $res['items']++;
      $addPayment($id, $r, $amount);
    } catch (Throwable $e) {
      $res['errors'][] = 'Row ' . ($i + 1) . ': ' . $e->getMessage();
    }
  }
  log_activity(null, $user, "Excel import: {$res['jobs']} jobs, {$res['clients']} new clients");
  return $res;
}
