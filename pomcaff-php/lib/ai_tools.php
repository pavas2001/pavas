<?php
// Ask PomCaff: diners describe what they feel like ("cold coffee under 200") and get matching live
// deals. Free keyword and budget matching, no paid AI service.
declare(strict_types=1);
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

    }
}
