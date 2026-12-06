#!/bin/bash
# Pixberry kiosk for Raspberry Pi
#
# Turns a fresh "Raspberry Pi OS Lite" SD card into a Pixberry terminal: the Pi boots
# straight into the café's Pixberry full screen, with no desktop, address bar or tabs,
# and no other websites. Works on Raspberry Pi 3, 4, 5 and Zero 2 W.
#
# On the Pi:
#   sudo bash install.sh https://budcafe.pixberry.in/admin.php
#   sudo bash install.sh https://budcafe.pixberry.in/admin.php --cups   # also set up "Browser print" printers
#
# Settings can be changed later in pixberry.txt on the SD card's boot partition.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
URL=""
WITH_CUPS=no
for arg in "$@"; do
    case "$arg" in
        --cups) WITH_CUPS=yes ;;
        -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
        *) URL="$arg" ;;
    esac
done

say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run it with sudo:  sudo bash install.sh <your Pixberry address>"
[ -f "$HERE/files/pixberry-browser" ] || die "keep install.sh next to its 'files' folder."

KIOSK_USER=${SUDO_USER:-}
[ -n "$KIOSK_USER" ] && [ "$KIOSK_USER" != root ] || KIOSK_USER=$(getent passwd 1000 | cut -d: -f1)
[ -n "$KIOSK_USER" ] || die "no normal user found. Create one in Raspberry Pi Imager's settings."

BOOT=/boot/firmware
[ -d "$BOOT" ] && [ -f "$BOOT/config.txt" ] || BOOT=/boot
[ -f "$BOOT/config.txt" ] || die "this doesn't look like Raspberry Pi OS (no $BOOT/config.txt)."

say "Installing the kiosk display, browser and fonts (this takes 5-15 minutes on a Pi 3)"
export DEBIAN_FRONTEND=noninteractive
apt-get update
# Fonts: Noto covers ₹ and the emoji Pixberry uses (🔔 🧾 🧹).
apt-get install -y --no-install-recommends cage wlr-randr python3 \
    fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core ca-certificates
if apt-cache show chromium >/dev/null 2>&1; then BROWSER_PKG=chromium; else BROWSER_PKG=chromium-browser; fi
apt-get install -y "$BROWSER_PKG"
command -v chromium >/dev/null || command -v chromium-browser >/dev/null || die "Chromium didn't install."
if [ "$WITH_CUPS" = yes ]; then
    apt-get install -y cups printer-driver-escpr
    usermod -aG lpadmin "$KIOSK_USER"
fi

say "Installing Pixberry kiosk files for user '$KIOSK_USER'"
install -d /usr/local/lib/pixberry
install -m 0644 "$HERE/files/pixberry-config.sh"      /usr/local/lib/pixberry/
install -m 0755 "$HERE/files/pixberry-print-bridge.py" /usr/local/lib/pixberry/
install -m 0755 "$HERE/files/pixberry-browser"         /usr/local/bin/
install -m 0755 "$HERE/files/pixberry-prepare"         /usr/local/sbin/
printf '%s\n' "$KIOSK_USER" > /usr/local/lib/pixberry/kiosk-user
for svc in pixberry-kiosk pixberry-print-bridge; do
    sed "s/__KIOSK_USER__/$KIOSK_USER/" "$HERE/files/$svc.service" > "/etc/systemd/system/$svc.service"
done

# Settings file on the boot partition (editable from Windows/Mac). Keep an existing one.
if [ ! -f "$BOOT/pixberry.txt" ]; then
    cp "$HERE/pixberry.txt" "$BOOT/pixberry.txt"
fi
if [ -n "$URL" ]; then
    case "$URL" in http://*|https://*) ;; *) URL="https://$URL" ;; esac
    tmp=$(mktemp)
    awk -v u="$URL" '/^[[:space:]]*URL[[:space:]]*=/{print "URL=" u; next} {print}' "$BOOT/pixberry.txt" > "$tmp"
    cat "$tmp" > "$BOOT/pixberry.txt"; rm -f "$tmp"
fi

say "Screen, keyboard, USB printers and sound access"
usermod -aG video,render,input,audio,plugdev,dialout "$KIOSK_USER"
# Pixberry's "USB direct" printing talks to thermal printers itself (WebUSB). The Linux
# printer driver would grab the printer first, so switch it off and let the kiosk user
# open USB devices.
echo 'blacklist usblp' > /etc/modprobe.d/pixberry-no-usblp.conf
cat > /etc/udev/rules.d/60-pixberry-usb.rules <<'EOF'
# Pixberry kiosk: let the kiosk browser reach USB thermal printers (WebUSB) and serial printers (Web Serial).
SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", GROUP="plugdev", MODE="0664"
SUBSYSTEM=="tty", KERNEL=="ttyUSB[0-9]*|ttyACM[0-9]*", GROUP="dialout", MODE="0660"
EOF

say "Quiet boot, no screen blanking, automatic restart if the Pi ever freezes"
CMDLINE="$BOOT/cmdline.txt"
for tok in consoleblank=0 quiet loglevel=3 logo.nologo vt.global_cursor_default=0; do
    grep -qw -- "$tok" "$CMDLINE" || sed -i "1 s/\$/ $tok/" "$CMDLINE"
done
grep -q '^disable_splash=1' "$BOOT/config.txt" || echo 'disable_splash=1' >> "$BOOT/config.txt"
grep -q '^dtparam=watchdog=on' "$BOOT/config.txt" || echo 'dtparam=watchdog=on' >> "$BOOT/config.txt"
install -d /etc/systemd/system.conf.d
printf '[Manager]\nRuntimeWatchdogSec=15\n' > /etc/systemd/system.conf.d/pixberry-watchdog.conf
# Keep logs in memory: fewer writes, longer SD card life.
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=20M\n' > /etc/systemd/journald.conf.d/pixberry.conf
# The Pi 3 has 1 GB of memory; a bigger swap keeps Chromium from being killed.
if [ -f /etc/dphys-swapfile ]; then
    sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=512/' /etc/dphys-swapfile
fi

say "Starting Pixberry at every power-on"
# If the desktop version of Raspberry Pi OS was used, don't start its desktop too.
for dm in lightdm gdm3 sddm; do systemctl disable "$dm" 2>/dev/null || true; done
systemctl daemon-reload
systemctl set-default graphical.target
systemctl enable pixberry-kiosk.service pixberry-print-bridge.service

. /usr/local/lib/pixberry/pixberry-config.sh
say "Done. Pixberry address: $PB_URL"
cat <<EOF

  Restart the Pi to open Pixberry:   sudo reboot

  Change the address, print key, zoom or rotation in pixberry.txt on the SD card
  (or here: sudo nano $BOOT/pixberry.txt), then restart.

  Admin access: press Ctrl+Alt+F2 for a login prompt, or connect over SSH.
  Restart just the screen:  sudo systemctl restart pixberry-kiosk
EOF
