<?php
// Smart helpers that cost nothing to run: no paid AI service. Offer drafts are written from the
// owner's notes with simple rules, and "Picked for you" ranks deals from what a diner claimed before.
declare(strict_types=1);

function ucfirst_u(string $s): string { return mb_strtoupper(mb_substr($s, 0, 1)) . mb_substr($s, 1); }

function rule_offer(string $kind, string $notes, string $cafeName, ?int $price, ?int $orig): array
{
    $n = trim($notes);
    preg_match('/(\d{1,2})\s*%/u', $n, $m1); $pct = $m1[1] ?? null;
    preg_match('/(?:₹|rs\.?|inr)\s*(\d{2,5})/iu', $n, $m2); $rupees = $m2[1] ?? null;
    preg_match('/\b(?:for|at|@|only)\s*(?:₹|rs\.?\s*)?(\d{2,5})/iu', $n, $m3); $forPrice = $m3[1] ?? null;
    preg_match('/\b(?:usually|was|instead of|mrp|worth|normally)\s*(?:₹|rs\.?\s*)?(\d{2,5})/iu', $n, $m4); $wasPrice = $m4[1] ?? null;
    $items = [];
    if ($kind === 'combo') {
        $head = preg_split('/\b(?:for|at|@|only|usually|was|instead of|mrp|worth|normally)\b\s*(?:₹|rs\.?\s*)?\d/iu', $n)[0];
        foreach (preg_split('/\s*(?:\+|,|&|\band\b|\bwith\b)\s*/iu', $head) as $part) {
            $part = trim(preg_replace("/[^\p{L}\s'-]/u", '', $part));
            if ($part !== '') $items[] = ucfirst_u($part);
        }
        $items = array_slice($items, 0, 4);
    }
    $p = $price ?: ($forPrice ? (int) $forPrice : 0);
    $o = $orig ?: ($wasPrice ? (int) $wasPrice : 0);
    $title = $kind === 'combo'
        ? ($items ? implode(' & ', array_slice($items, 0, 2)) . ' combo' : 'House combo')
        : ($pct ? "$pct% off your bill" : ($rupees ? "₹$rupees off your bill" : 'Welcome treat'));
    if ($kind === 'combo' && $items) {
        $list = count($items) > 1 ? implode(', ', array_slice($items, 0, -1)) . ' and ' . end($items) : $items[0];
        $desc = $list . ' together' . ($p && $o > $p ? " for ₹$p instead of ₹$o" : '') . ', only on PomCaff.';
    } else {
        $desc = $n !== '' ? mb_substr(ucfirst_u($n), 0, 160) : 'A little something from ' . ($cafeName ?: 'us') . ', just for PomCaff diners.';
    }
    return [
        'title' => mb_substr(ucfirst_u($title), 0, 40),
        'description' => $desc,
        'badge' => $kind === 'combo' ? ($p ? "₹$p" : 'COMBO') : ($pct ? "$pct%" : ($rupees ? "₹$rupees" : 'FREE')),
        'unit' => $kind === 'combo' ? 'COMBO' : ($pct || $rupees ? 'OFF' : 'TREAT'),
        'items' => implode(' + ', $items),
        'terms' => 'Show your PomCaff code at the counter. One use per person.',
        'price' => $kind === 'combo' ? $p : 0,
        'original_price' => $kind === 'combo' ? $o : 0,
    ];
}

function write_offer(string $kind, string $notes, array $cafe, string $photo, ?int $price, ?int $orig): array
{
    return rule_offer($kind, $notes, $cafe['name'], $price, $orig) + ['ai' => false];
}

function rule_picks(array $offers, array $history): array
{
    $likedTypes = []; $likedCafes = []; $claimed = [];
    foreach ($history as $h) { $likedTypes[$h['type']] = ($likedTypes[$h['type']] ?? 0) + 1; $likedCafes[$h['cafe_id']] = true; $claimed[$h['offer_id']] = true; }
    $scored = [];
    foreach ($offers as $o) {
        if (isset($claimed[$o['id']])) continue;
        $score = ($likedTypes[$o['type']] ?? 0) * 2 + ($o['kind'] === 'combo' ? 1 : 0) + ($o['sample'] ? 0 : 1.5) + ($o['rating'] ?: 4) / 5;
        $reason = 'Popular right now';
        if (isset($likedCafes[$o['cafe_id']])) { $score += 3; $reason = "More from {$o['cafe_name']}, a place you liked"; }
        elseif (!empty($likedTypes[$o['type']])) $reason = 'You like ' . ($o['type'] === 'resto' ? 'resto-cafés' : $o['type'] . 's');
        elseif ($o['kind'] === 'combo' && $o['original_price'] && $o['price']) $reason = 'Save ₹' . ($o['original_price'] - $o['price']) . ' on a combo';
        $scored[] = ['id' => $o['id'], 'reason' => $reason, 'score' => $score];
    }
    usort($scored, fn($a, $b) => $b['score'] <=> $a['score']);
    return array_map(fn($s) => ['id' => $s['id'], 'reason' => $s['reason']], array_slice($scored, 0, 6));
}

function pick_for_you(int $userId, array $offers, array $history): array
{
    return ['picks' => $offers ? rule_picks($offers, $history) : [], 'ai' => false];
}
