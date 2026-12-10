<?php
// Free helpers (no paid AI service):
//   - Menu import: an owner pastes their menu as text ("Cappuccino 180"), the site reads the dishes
//     and prices, and the owner adds the ones they want as offer items in one go.
//   - Offer ideas: suggestions from the café's offers, claims and QR orders.
//   - Ask PomCaff: diners describe what they feel like and get matching live deals.
declare(strict_types=1);

function round_price(float $p): int { return max(1, (int) ($p < 100 ? floor($p) : floor($p / 5) * 5)); }

// ---------------- Menu import (from pasted text) ----------------
/** Reads lines like "Cappuccino ..... ₹180", "Cold brew - 220", "Veg sandwich Rs. 160/-".
 *  A line without a price is treated as a section heading ("COFFEE"). */
function parse_menu_text(string $text, int $discountPct): array
{
    $items = []; $category = '';
    foreach (preg_split('/\r\n|\r|\n/', $text) as $line) {
        $line = trim(preg_replace('/\s+/u', ' ', $line));
        if ($line === '') continue;
        if (preg_match('/^(.*?\p{L}.*?)[\s.\-–—:|=*_]*(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{3})+|\d{1,5})(?:\.\d{1,2})?\s*(?:\/-|rs\.?|₹)?(?:\s*[\/|,]\s*(?:₹|rs\.?)?\s*\d{1,5}(?:\/-)?)*\s*$/iu', $line, $m)) {
            $name = trim(preg_replace('/[\s.\-–—:|=*_]+$/u', '', $m[1]));
            $name = trim(preg_replace('/\s*(?:₹|rs\.?|inr)$/iu', '', $name));
            $price = (int) str_replace(',', '', $m[2]);
            if ($name === '' || $price <= 0) continue;
            if (mb_strtoupper($name) === $name) $name = ucfirst_u(mb_strtolower($name));
            $items[] = ['name' => mb_substr($name, 0, 60), 'description' => '', 'category' => mb_substr($category, 0, 40),
                'price' => $price, 'offerPrice' => min($price, round_price($price * (100 - $discountPct) / 100))];
            if (count($items) >= 40) break;
        } elseif (mb_strlen($line) <= 30 && preg_match('/\p{L}/u', $line) && !preg_match('/\d/', $line)) {
            $category = ucfirst_u(mb_strtolower(trim($line, " :-–—*")));
        }
    }
    if (!$items) throw new HttpError(422, 'Could not find any dishes with prices. Put one dish per line with its price, like “Cappuccino 180”.');
    return $items;
}

// ---------------- Offer ideas for owners ----------------
function cafe_stats(array $cafe): array
{
    $cid = (int) $cafe['id'];
    $since = now_ms() - 30 * 86400000;
    $offers = all('SELECT o.id, o.kind, o.title, o.badge, o.unit, o.items, o.price, o.original_price, o.active, o.created_at,
        (SELECT COUNT(*) FROM claims cl WHERE cl.offer_id = o.id) claims,
        (SELECT COUNT(*) FROM claims cl WHERE cl.offer_id = o.id AND cl.status = \'redeemed\') redeemed
        FROM offers o WHERE o.cafe_id = ? ORDER BY o.created_at DESC LIMIT 30', [$cid]);
    $items = all('SELECT id, name, price, original_price, active FROM menu_items WHERE cafe_id = ? ORDER BY created_at DESC LIMIT 60', [$cid]);
    $orders = all("SELECT lines, total, discount, created_at FROM orders WHERE cafe_id = ? AND status != 'cancelled' AND created_at > ?", [$cid, $since]);
    $sold = []; $hours = array_fill(0, 24, 0); $days = array_fill(0, 7, 0); $sales = 0;
    foreach ($orders as $o) {
        $t = intdiv((int) $o['created_at'], 1000) + 19800; // IST
        $hours[(int) gmdate('G', $t)]++; $days[(int) gmdate('w', $t)]++;
        $sales += (int) $o['total'];
        foreach (json_decode($o['lines'], true) ?: [] as $l) $sold[$l['name']] = ($sold[$l['name']] ?? 0) + (int) $l['qty'];
    }
    arsort($sold);
    return ['offers' => $offers, 'items' => $items, 'orders' => count($orders), 'sales' => $sales,
        'avgBill' => $orders ? intdiv($sales, count($orders)) : 0, 'sold' => $sold, 'hours' => $hours, 'days' => $days];
}

function rule_ideas(array $cafe, array $s, int $round = 0): array
{
    $ideas = [];
    $combos = array_filter($s['offers'], fn($o) => $o['kind'] === 'combo' && $o['active']);
    $coupons = array_filter($s['offers'], fn($o) => $o['kind'] === 'coupon' && $o['active']);
    $top = array_slice(array_keys($s['sold']), 0, 2);
    if (count($top) < 2) $top = array_slice(array_column($s['items'], 'name'), 0, 2);
    if (count($top) === 2) {
        $usual = 0;
        foreach ($s['items'] as $i) if (in_array($i['name'], $top, true)) $usual += (int) ($i['original_price'] ?: $i['price']);
        $price = $usual ? round_price($usual * 0.85) : 0;
        $ideas[] = ['kind' => 'combo', 'title' => "{$top[0]} + {$top[1]} combo",
            'why' => $s['sold'] ? 'These two sell the most on your QR menu, so a combo can raise the average bill.' : 'Pairing two of your dishes gives diners an easy choice.',
            'notes' => "{$top[0]} + {$top[1]}" . ($price ? " for $price, usually $usual" : '')];
    }
    // Quietest daytime hours (10am–9pm) with orders data.
    if ($s['orders'] >= 5) {
        $day = array_slice($s['hours'], 10, 12, true); asort($day); $h = (int) array_key_first($day);
        $label = fn($x) => ($x % 12 ?: 12) . ($x < 12 ? 'am' : 'pm');
        $ideas[] = ['kind' => 'coupon', 'title' => 'Quiet-hour happy hour', 'why' => "Few orders come in around {$label($h)}–{$label($h + 2)}. A time-limited discount can fill those tables.",
            'notes' => "15% off between {$label($h)} and {$label($h + 2)}, minimum bill 250"];
    }
    if (!$coupons) $ideas[] = ['kind' => 'coupon', 'title' => 'Welcome coupon for first visits', 'why' => 'You have no live coupon. A simple welcome offer helps new diners pick you.', 'notes' => '20% off for first-time visitors, minimum bill 300'];
    else {
        $weak = null;
        foreach ($coupons as $o) if ($o['claims'] > 0 && $o['redeemed'] / max(1, $o['claims']) < 0.3) { $weak = $o; break; }
        if ($weak) $ideas[] = ['kind' => 'coupon', 'title' => 'Make "' . mb_substr($weak['title'], 0, 30) . '" easier to use', 'why' => "{$weak['claims']} diners saved it but only {$weak['redeemed']} used it. A lower minimum bill may help.", 'notes' => "{$weak['badge']} {$weak['unit']} with a lower minimum bill"];
    }
    if (!$combos && count($ideas) < 3) $ideas[] = ['kind' => 'combo', 'title' => 'Breakfast or snack combo', 'why' => 'Combos show on the home page slider and your QR menu, and you have none live.', 'notes' => 'a drink + a snack at about 15% less than buying both'];
    $ideas[] = ['kind' => 'coupon', 'title' => 'Weekday lunch deal', 'why' => 'Weekday lunches are a steady time for office crowds to try a new place.', 'notes' => '₹50 off on weekdays 12–3pm, minimum bill 300'];
    // Quietest weekday from QR orders.
    if ($s['orders'] >= 7) {
        $names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        $d = $s['days']; asort($d); $slow = $names[(int) array_key_first($d)];
        $ideas[] = ['kind' => 'coupon', 'title' => "$slow special", 'why' => "$slow is your quietest day on QR orders. A one-day offer gives people a reason to come.", 'notes' => "20% off every $slow, minimum bill 250"];
    }
    $ideas[] = ['kind' => 'coupon', 'title' => 'Student discount', 'why' => 'Students visit often and tell friends. A small steady discount builds regulars.', 'notes' => '10% off for students with college ID, weekdays'];
    $ideas[] = ['kind' => 'combo', 'title' => 'Share-it group combo', 'why' => 'Groups spend more per visit. A sharing combo makes ordering easy for 3–4 people.', 'notes' => '4 drinks + 2 snacks for a group, about 15% less than buying separately'];
    $ideas[] = ['kind' => 'coupon', 'title' => 'Come back coupon', 'why' => 'Bringing a diner back a second time is cheaper than finding a new one.', 'notes' => '₹75 off your next visit, minimum bill 350, valid 30 days'];
    $ideas[] = ['kind' => 'coupon', 'title' => 'Free dessert on big bills', 'why' => 'A free treat above a bill amount nudges people to order one more dish.', 'notes' => 'Free dessert on bills above 800'];
    // Round 0 shows the most data-driven ideas; "New ideas" moves through the rest.
    $ideas = array_values(array_unique($ideas, SORT_REGULAR));
    $n = count($ideas);
    $start = ($round * 3) % $n;
    $ideas = array_slice(array_merge(array_slice($ideas, $start), array_slice($ideas, 0, $start)), 0, 3);
    $summary = $s['orders'] ? "You had {$s['orders']} QR orders in the last 30 days, ₹{$s['sales']} in sales, average bill ₹{$s['avgBill']}." : 'No QR orders yet in the last 30 days. Put your QR code on the tables to start getting orders.';
    $claims = array_sum(array_column($s['offers'], 'claims'));
    $summary .= $claims ? " Diners saved your offers $claims times." : '';
    return ['summary' => $summary, 'ideas' => $ideas, 'ai' => false];
}

function offer_ideas(array $cafe, int $round): array
{
    return rule_ideas($cafe, cafe_stats($cafe), $round);
}

// ---------------- Ask PomCaff (diner search) ----------------
const SEARCH_WORDS = [
    'coffee' => ['coffee', 'cappuccino', 'latte', 'espresso', 'mocha', 'brew', 'americano', 'frappe'],
    'tea' => ['tea', 'chai', 'matcha'],
    'sweet' => ['dessert', 'brownie', 'cake', 'pastry', 'ice cream', 'waffle', 'pancake', 'cookie', 'sweet', 'shake'],
    'dessert' => ['dessert', 'brownie', 'cake', 'pastry', 'ice cream', 'waffle', 'cookie'],
    'breakfast' => ['breakfast', 'brunch', 'egg', 'toast', 'pancake', 'croissant', 'paratha'],
    'spicy' => ['spicy', 'tikka', 'biryani', 'chilli', 'tandoor', 'masala', 'peri'],
    'veg' => ['veg', 'paneer', 'salad'],
    'study' => ['study', 'wifi', 'work', 'quiet'],
    'family' => ['family', 'feast', 'platter', 'thali', 'buffet'],
    'date' => ['date', 'couple', 'candle', 'dinner', 'rooftop'],
    'drink' => ['soda', 'juice', 'shake', 'cooler', 'lime', 'mojito', 'coffee', 'tea'],
];

function rule_search(string $q, array $offers): array
{
    $ql = mb_strtolower($q);
    $max = preg_match('/(?:under|below|less than|within|upto|up to|max|budget)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/u', $ql, $m) ? (int) $m[1] : null;
    $words = array_filter(preg_split('/[^\p{L}\p{N}]+/u', $ql), fn($w) => mb_strlen($w) >= 3 && !ctype_digit($w) && !in_array($w, ['the', 'and', 'for', 'with', 'want', 'something', 'some', 'near', 'under', 'below', 'less', 'than', 'good', 'place', 'best', 'cheap', 'today', 'two', 'three', 'four', 'one', 'people', 'like', 'feel', 'get', 'any', 'nice', 'deal', 'deals', 'offer', 'offers'], true));
    $terms = [];
    foreach ($words as $w) { $terms[$w] = $w; foreach (SEARCH_WORDS[$w] ?? (SEARCH_WORDS[rtrim($w, 's')] ?? []) as $x) $terms[$x] = $w; }
    $scored = [];
    foreach ($offers as $o) {
        $cost = $o['kind'] === 'combo' ? (int) $o['price'] : 0;
        if ($max && $cost && $cost > $max) continue;
        $hay = mb_strtolower("{$o['title']} {$o['description']} {$o['items']} {$o['cafe_name']} {$o['area']} {$o['city']} {$o['type']}" . ($o['type'] === 'resto' ? ' restaurant' : ''));
        $score = 0; $hit = '';
        foreach ($terms as $t => $from) if (str_contains($hay, (string) $t)) { $score += (string) $t === (string) $from ? 2 : 1; $hit = $hit ?: (string) $t; }
        if (!$terms && $max) $score = 1; // only a budget was given
        if ($score <= 0) continue;
        if ($max && $cost) $score += 0.5;
        $reason = $max && $cost ? "₹$cost, within your ₹$max" : ($hit ? 'Matches “' . $hit . '”' : 'Matches your search');
        $scored[] = ['id' => (int) $o['id'], 'reason' => $reason, 'score' => $score + ($o['sample'] ? 0 : 0.3)];
    }
    usort($scored, fn($a, $b) => $b['score'] <=> $a['score']);
    $res = array_map(fn($s) => ['id' => $s['id'], 'reason' => $s['reason']], array_slice($scored, 0, 6));
    return ['results' => $res, 'message' => $res ? 'Here is what matches.' : 'Nothing matched. Try other words, like “coffee”, “biryani” or “under 300”.', 'ai' => false];
}

function ai_tools_route(string $method, string $path): void
{
    switch ("$method $path") {
        case 'POST ai/search':
            $q = str(body()['q'] ?? '', 200);
            if (mb_strlen($q) < 2) throw new HttpError(400, 'Tell us what you feel like, e.g. “cold coffee under 200”.');
            $offers = all(OFFER_SELECT . ' WHERE ' . LIVE . ' ORDER BY o.sample ASC, o.created_at DESC LIMIT 120', [today()]);
            $res = rule_search($q, $offers);
            $byId = array_column($offers, null, 'id');
            out(['ai' => $res['ai'], 'message' => $res['message'], 'results' => array_map(fn($r) => ['reason' => $r['reason'], 'offer' => public_offer($byId[$r['id']])], $res['results'])]);

        case 'POST partner/menu-import':
            my_cafe(require_role('owner')); $b = body();
            $pct = max(0, min(50, (int) ($b['discount'] ?? 15)));
            out(['items' => parse_menu_text(str($b['text'] ?? '', 8000), $pct)]);

        case 'POST partner/items/bulk':
            $c = my_cafe(require_role('owner'));
            $list = body()['items'] ?? null;
            if (!is_array($list) || !$list) throw new HttpError(400, 'Pick at least one dish to add.');
            if (count($list) > 40) throw new HttpError(400, 'Add at most 40 dishes at a time.');
            $have = (int) one('SELECT COUNT(*) n FROM menu_items WHERE cafe_id = ?', [$c['id']])['n'];
            if ($have + count($list) > 100) throw new HttpError(400, 'You can have up to 100 offer items. You have room for ' . max(0, 100 - $have) . ' more.');
            $added = tx(function () use ($list, $c) {
                $n = 0;
                foreach ($list as $it) {
                    $name = str($it['name'] ?? '', 60);
                    $price = int_or_null($it['price'] ?? null);
                    $orig = int_or_null($it['originalPrice'] ?? null);
                    if ($name === '' || !$price || $price < 1) continue;
                    if ($orig !== null && $orig <= $price) $orig = null;
                    run('INSERT INTO menu_items (cafe_id, name, description, price, original_price, photo, created_at) VALUES (?,?,?,?,?,?,?)',
                        [$c['id'], $name, str($it['description'] ?? '', 200), $price, $orig, '', now_ms() + $n]);
                    $n++;
                }
                return $n;
            });
            if (!$added) throw new HttpError(400, 'Each dish needs a name and an offer price.');
            out(['added' => $added]);

        case 'GET partner/ai/ideas':
            $c = my_cafe(require_role('owner'));
            out(offer_ideas($c, max(0, (int) ($_GET['round'] ?? 0))));
    }
}
