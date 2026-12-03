<?php
// App description for this café's Pixberry: lets Android and Windows (Chrome / Edge) install it as an app
// with its own icon and window, no address bar. Each café's copy describes its own address automatically.
require __DIR__ . '/lib.php';
$s = [];
try { $s = settings(); } catch (Throwable $e) { $s = PB_DEFAULTS; }
$name = trim((string)($s['cafe_name'] ?? 'Pixberry')) ?: 'Pixberry';
header('Content-Type: application/manifest+json; charset=utf-8');
header('Cache-Control: no-store');
echo json_encode([
    'id' => './admin.php',
    'name' => "$name · Pixberry",
    'short_name' => mb_substr($name, 0, 12),
    'description' => 'Billing, table orders, kitchen and reports for ' . $name,
    'start_url' => './admin.php?app=1',
    'scope' => './',
    'display' => 'standalone',
    'display_override' => ['window-controls-overlay', 'standalone'],
    'orientation' => 'any',
    'background_color' => '#241a3d',
    'theme_color' => '#241a3d',
    'icons' => [
        ['src' => 'app-icon-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => 'app-icon-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => 'app-icon-maskable.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
