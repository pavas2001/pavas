#!/bin/sh
# Builds dist/signage-web.zip: upload its contents to your web host (e.g. public_html).
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/signage-web.zip
cd web
zip -qr -X ../dist/signage-web.zip . -x 'data/config.php' 'data/*.sqlite*' 'data/*.db*'
cd ..
echo "Built dist/signage-web.zip"
