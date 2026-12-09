<?php
// AI features. With an API key, Claude writes owners' offers (optionally looking at the uploaded
// photo) and picks deals for each diner. Without one, simple rules stand in.
declare(strict_types=1);

function ai_enabled(): bool { return cfg('anthropic_api_key') !== '' && is_file(ROOT . '/vendor/autoload.php'); }

/** One structured call. Returns decoded JSON, or null on any failure (callers fall back to rules). */
function ask_json(string $system, array $content, array $schema, int $maxTokens = 2000): ?array
{
    if (!ai_enabled()) return null;
    require_once ROOT . '/vendor/autoload.php';
    try {
        $client = new Anthropic\Client(apiKey: (string) cfg('anthropic_api_key'));
        $msg = $client->messages->create(
            model: (string) cfg('ai_model', 'claude-opus-5-5'),
            maxTokens: $maxTokens,
            system: $system,
            messages: [['role' => 'user', 'content' => $content]],
            outputConfig: ['effort' => 'low', 'format' => ['type' => 'json_schema', 'schema' => $schema]],
        );
        if ($msg->stopReason === 'refusal' || $msg->stopReason === 'max_tokens') return null;
        $text = '';
        foreach ($msg->content as $block) if ($block->type === 'text') $text .= $block->text;
        $out = json_decode($text, true);
        return is_array($out) ? $out : null;
    } catch (Throwable $e) {
        error_log('[pomcaff ai] ' . get_class($e) . ': ' . $e->getMessage());
        return null;
    }
}

function photo_block(string $photo): ?array
{
    if (!str_starts_with($photo, '/uploads/')) return null;
    $file = UPLOAD_DIR . '/' . basename($photo);
    if (!is_file($file) || filesize($file) > 4.5 * 1024 * 1024) return null;
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    $type = $ext === 'png' ? 'image/png' : ($ext === 'webp' ? 'image/webp' : 'image/jpeg');
    return ['type' => 'image', 'source' => ['type' => 'base64', 'mediaType' => $type, 'data' => base64_encode(file_get_contents($file))]];
}

const OFFER_SCHEMA = [
    'type' => 'object', 'additionalProperties' => false,
    'required' => ['title', 'description', 'badge', 'unit', 'items', 'terms', 'price', 'original_price'],
    'properties' => [
        'title' => ['type' => 'string', 'description' => 'Short catchy title, max 40 characters'],
        'description' => ['type' => 'string', 'description' => 'One or two warm sentences, max 160 characters'],
        'badge' => ['type' => 'string', 'description' => 'Big number on the coupon, e.g. "20%", "₹99", "1+1", "FREE"'],
        'unit' => ['type' => 'string', 'description' => 'Word under the badge, e.g. "OFF", "COMBO", "DESSERT"'],
        'items' => ['type' => 'string', 'description' => 'For combos: items joined with " + ". Empty for coupons.'],
        'terms' => ['type' => 'string', 'description' => 'Short fair terms, max 90 characters'],
        'price' => ['type' => 'integer', 'description' => 'Combo price in rupees, 0 for coupons'],
        'original_price' => ['type' => 'integer', 'description' => 'Combo price before discount in rupees, 0 for coupons'],
    ],
];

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
    $content = [];
    if ($img = photo_block($photo)) $content[] = $img;
    $content[] = ['type' => 'text', 'text' =>
        'Write a ' . ($kind === 'combo' ? 'combo offer' : 'discount coupon') . " for an Indian {$cafe['type']} called \"{$cafe['name']}\"" . ($cafe['area'] ? " in {$cafe['area']}" : '') . ".\n" .
        'Owner\'s notes: ' . ($notes !== '' ? mb_substr($notes, 0, 600) : '(none)') . "\n" .
        ($price ? "Combo price: ₹$price" . ($orig ? ", usual price ₹$orig" : '') . "\n" : '') .
        ($img ? "The photo shows what is being offered; use what you see.\n" : '') .
        'Keep any numbers the owner gave. Do not invent prices the owner did not give, except a sensible combo original_price above the price.'];
    $out = ask_json('You write short, honest, appetising offer copy for PomCaff, a deals app for cafés, restaurants and hotels in India. Plain words, no hype, no emojis, prices in rupees.',
        $content, OFFER_SCHEMA, 1500);
    $base = rule_offer($kind, $notes, $cafe['name'], $price, $orig);
    if (!$out) return $base + ['ai' => false];
    $clip = fn($s, $n) => mb_substr(trim((string) ($s ?? '')), 0, $n);
    return [
        'title' => $clip($out['title'], 60) ?: $base['title'],
        'description' => $clip($out['description'], 240) ?: $base['description'],
        'badge' => $clip($out['badge'], 8) ?: $base['badge'],
        'unit' => $clip($out['unit'], 10) ?: $base['unit'],
        'items' => $kind === 'combo' ? $clip($out['items'], 160) : '',
        'terms' => $clip($out['terms'], 140) ?: $base['terms'],
        'price' => $kind === 'combo' ? ($price ?: max(0, (int) $out['price']) ?: null) : null,
        'original_price' => $kind === 'combo' ? ($orig ?: max(0, (int) $out['original_price']) ?: null) : null,
        'ai' => true,
    ];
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

const PICK_SCHEMA = [
    'type' => 'object', 'additionalProperties' => false, 'required' => ['picks'],
    'properties' => ['picks' => ['type' => 'array', 'items' => [
        'type' => 'object', 'additionalProperties' => false, 'required' => ['id', 'reason'],
        'properties' => ['id' => ['type' => 'integer'], 'reason' => ['type' => 'string', 'description' => 'Why this suits the diner, max 60 characters']],
    ]]],
];

function pick_for_you(int $userId, array $offers, array $history): array
{
    if (!$offers) return ['picks' => [], 'ai' => false];
    $key = implode(',', array_column($offers, 'id')) . '|' . implode(',', array_column($history, 'offer_id'));
    $cacheFile = DATA_DIR . "/picks-$userId.json";
    $hit = is_file($cacheFile) ? json_decode((string) file_get_contents($cacheFile), true) : null;
    if ($hit && $hit['key'] === $key && time() - $hit['at'] < 1800) return $hit['value'];

    $value = ['picks' => rule_picks($offers, $history), 'ai' => false];
    if (ai_enabled()) {
        $claimed = array_flip(array_column($history, 'offer_id'));
        $lines = [];
        foreach (array_slice(array_filter($offers, fn($o) => !isset($claimed[$o['id']])), 0, 60) as $o)
            $lines[] = "{$o['id']} | {$o['kind']} | {$o['title']} | {$o['badge']} {$o['unit']} | {$o['cafe_name']} ({$o['type']}, {$o['area']})" . ($o['price'] ? " | ₹{$o['price']}" : '');
        $past = implode("\n", array_map(fn($h) => "{$h['title']} at {$h['cafe_name']} ({$h['type']})", array_slice($history, 0, 20))) ?: '(new diner, nothing claimed yet)';
        $out = ask_json('You recommend café and restaurant deals on PomCaff. Pick only from the given list, by id. Reasons are short and specific, addressed to the diner as "you".',
            [['type' => 'text', 'text' => "Deals this diner claimed before:\n$past\n\nLive deals (id | kind | title | badge | café | price):\n" . implode("\n", $lines) . "\n\nPick the 6 best deals for this diner, best first, mixing coupons and combos."]],
            PICK_SCHEMA, 1200);
        $valid = array_flip(array_column($offers, 'id'));
        $picks = [];
        foreach ($out['picks'] ?? [] as $p) {
            $id = (int) ($p['id'] ?? 0);
            if (isset($valid[$id]) && !isset($claimed[$id]) && count($picks) < 6) $picks[] = ['id' => $id, 'reason' => mb_substr((string) ($p['reason'] ?? ''), 0, 80)];
        }
        if ($picks) $value = ['picks' => $picks, 'ai' => true];
    }
    @file_put_contents($cacheFile, json_encode(['key' => $key, 'at' => time(), 'value' => $value]));
    return $value;
}
