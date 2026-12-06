# Pixberry kiosk for Raspberry Pi

Turns a Raspberry Pi into a Pixberry terminal. At power-on it goes straight into the café's Pixberry, full screen:

- no desktop, address bar, tabs or other websites
- comes back by itself after a power cut, a crash or an internet drop (Pixberry's *Today's backup* page takes over while the internet is down)
- the screen never sleeps, and alert sounds play without a tap first
- USB thermal printers (Pixberry's **USB direct**) and USB-serial printers work
- optional: the Pi is also the **Wi-Fi print agent**, so the Windows print bridge PC isn't needed

Works on Raspberry Pi 3, 4, 5 and Zero 2 W. On a Pi 3 (1 GB), keep to one screen of Pixberry; a Pi 4 or 5 with 2 GB or more is smoother on big reports.

## What you need

- Raspberry Pi 3 (or newer), its power supply, a screen, and a mouse or touch screen (plus a keyboard for setup)
- a good microSD card, 16 GB or more (A1/A2, e.g. SanDisk Ultra or Samsung EVO)
- a computer with **Raspberry Pi Imager** (free from raspberrypi.com/software)
- the café's Pixberry address, e.g. `https://budcafe.pixberry.in/admin.php`

## Setup (about 30 minutes, once)

### 1. Write Raspberry Pi OS Lite to the SD card

In Raspberry Pi Imager:

1. **Device:** Raspberry Pi 3. **OS:** *Raspberry Pi OS (other)* → **Raspberry Pi OS Lite (64-bit)**. **Storage:** your SD card.
2. **Next → Edit settings:**
   - username and password (for example `pixberry` and a strong password)
   - the café **Wi-Fi** name and password (skip if using a network cable), Wi-Fi country **IN**
   - time zone **Asia/Kolkata**
   - **Services** tab: tick **Enable SSH** (lets you fix things later from a laptop)
3. **Save → Yes** and wait for it to finish.

### 2. Copy the kiosk files onto the card

Take the card out and put it back in the computer. A drive called **bootfs** appears. Copy the whole **`raspberry-pi`** folder onto it.

### 3. Run the installer on the Pi

Put the card in the Pi, connect the screen, keyboard and (if used) network cable, and power it on. Sign in with the username and password from step 1, then type (with your own address):

```bash
sudo bash /boot/firmware/raspberry-pi/install.sh https://budcafe.pixberry.in/admin.php
```

It needs the internet and takes 5–15 minutes. When it says **Done**:

```bash
sudo reboot
```

The Pi now starts straight into Pixberry. Sign in once; Pixberry remembers this device.

Add `--cups` at the end of the install command if you'll use **Browser print** with a normal (non-thermal) printer. Then set the printer up at `http://<pi-address>:631` from a laptop, and set `SILENT_PRINT=yes` in `pixberry.txt` to print with no dialog.

## Settings: `pixberry.txt`

All settings sit in **`pixberry.txt`** on the SD card's **bootfs** drive. Edit it in Notepad on any computer, then put the card back in the Pi and switch it on.

| Setting | What it does |
| --- | --- |
| `URL` | The Pixberry address the Pi opens. |
| `PRINT_KEY` | Turns on the Wi-Fi print agent. Paste the key from **Pixberry → Printer setup → Wi-Fi print agent**. Leave it empty if you don't have Wi-Fi printers. |
| `ZOOM` | `1` normal, `0.8` smaller, `1.25` bigger. |
| `ROTATE` | `normal`, `90`, `180` or `270` for a portrait or upside-down screen. |
| `SILENT_PRINT` | `yes` prints *Browser print* bills straight to the default CUPS printer. |
| `ALLOW` | Other websites the kiosk may open (default: WhatsApp, for sharing bills). Everything else is blocked. |

## Printers

- **USB direct (thermal ESC/POS):** plug the printer into the Pi. In Pixberry → **Printer setup**, choose *USB direct* and pick the printer from the list. It is remembered.
- **USB serial (COM):** the same, with *USB serial*.
- **Wi-Fi printer:** set `PRINT_KEY` in `pixberry.txt`. The Pi collects tickets from the website and sends them to each printer's address (e.g. `192.168.1.50:9100`), like the Windows print bridge.
- **Barcode scanners** (USB) work as keyboards with no setup.

## For the admin

- **Get out of the kiosk:** press **Ctrl + Alt + F2** for a login prompt (Ctrl + Alt + F1 goes back), or SSH in: `ssh pixberry@<pi-address>`.
- **Restart only the screen:** `sudo systemctl restart pixberry-kiosk`
- **Logs:** `journalctl -u pixberry-kiosk` and `journalctl -u pixberry-print-bridge`
- **Change settings without taking the card out:** `sudo nano /boot/firmware/pixberry.txt`, then `sudo reboot`
- **Updates:** Pixberry itself updates on the website. For the Pi: `sudo apt update && sudo apt full-upgrade`, then reboot.
- **Several Pis:** set one up, then copy its SD card to the others (Win32 Disk Imager *Read*, then *Write*) and change `URL` in each card's `pixberry.txt` if the cafés differ. Sign in to Pixberry again on each.

## What the installer changes

| | |
| --- | --- |
| Installs | `cage` (a full-screen display for a single app), Chromium, `wlr-randr`, Noto fonts (₹ and emoji), optionally CUPS |
| `/usr/local/bin/pixberry-browser` | starts Chromium in kiosk mode on the address in `pixberry.txt` |
| `/usr/local/sbin/pixberry-prepare` | before each start: writes the browser lock-down policy and clears the "didn't shut down correctly" flag |
| `pixberry-kiosk.service` | runs the kiosk on the screen, signed in as your user, and restarts it if it closes |
| `pixberry-print-bridge.service` | the Wi-Fi print agent (idle unless `PRINT_KEY` is set) |
| USB access | turns off the Linux `usblp` printer driver, so Pixberry can reach USB thermal printers directly |
| Boot | quiet boot, no screen blanking, a hardware watchdog that restarts a frozen Pi, logs kept in memory to spare the SD card, 512 MB swap |
