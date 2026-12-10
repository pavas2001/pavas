<?php
// "Picked for you": ranks live deals for a diner from what they claimed before. Free, no paid AI service.
declare(strict_types=1);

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
