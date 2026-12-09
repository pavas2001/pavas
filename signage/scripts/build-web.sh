#!/bin/sh
# Builds signage-web.zip: upload its files to your web host (e.g. public_html).
# Everything sits at the top level (no subfolders), so nothing can get lost on extraction.
# The private data folder is created by the app on first run.
set -e
cd "$(dirname "$0")/.."
rm -f signage-web.zip
cd web
zip -q -X -D ../signage-web.zip index.html app.js style.css xlsx.full.min.js xlsx.LICENSE.txt api.php api-core.php check.php .htaccess
cd ..
echo "Built signage-web.zip"
