#!/bin/bash
# Reads pixberry.txt from the boot partition and exports its values.
# Sourced by pixberry-kiosk and pixberry-print-bridge.

PB_CONFIG=""
for f in /boot/firmware/pixberry.txt /boot/pixberry.txt; do
    [ -f "$f" ] && { PB_CONFIG="$f"; break; }
done

pb_get() {   # pb_get KEY DEFAULT
    local v=""
    [ -n "$PB_CONFIG" ] && v=$(tr -d '\r' < "$PB_CONFIG" | sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" | tail -n 1 | sed 's/[[:space:]]*$//')
    printf '%s' "${v:-$2}"
}

PB_URL=$(pb_get URL "https://pixberry.in/admin.php")
case "$PB_URL" in http://*|https://*) ;; *) PB_URL="https://$PB_URL" ;; esac
PB_PRINT_KEY=$(pb_get PRINT_KEY "")
PB_ZOOM=$(pb_get ZOOM "1")
PB_ROTATE=$(pb_get ROTATE "normal")
PB_SILENT_PRINT=$(pb_get SILENT_PRINT "no")
PB_ALLOW=$(pb_get ALLOW "")
# Site root (scheme://host[:port]) used for the browser address allowlist.
PB_SITE=$(printf '%s' "$PB_URL" | sed -E 's#^(https?://[^/]+).*#\1#')
PB_HOST=$(printf '%s' "$PB_SITE" | sed -E 's#^https?://##')
