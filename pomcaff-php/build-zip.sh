#!/usr/bin/env bash
# Builds the Hostinger upload zip: installs the Claude PHP library, then zips everything
# with the files at the top level of the archive.
set -euo pipefail
cd "$(dirname "$0")"
composer install --no-dev --optimize-autoloader --no-interaction -q
find vendor -name .git -type d -prune -exec rm -rf {} +
find vendor -maxdepth 3 \( -name tests -o -name docs -o -name examples -o -name scripts -o -name .github \) -type d -prune -exec rm -rf {} +
out="${1:-pomcaff-subdomain_$(date +%Y%m%d_%H%M%S).zip}"
rm -f "$out"
zip -qr "$out" . -x '*.zip' 'build-zip.sh' '.gitignore' 'data/*.db*' 'data/secret.key' 'data/picks-*' 'uploads/*.jpg' 'uploads/*.png' 'uploads/*.webp'
echo "$out"
