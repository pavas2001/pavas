# Pixberry Lite: the café ERP on an ESP8266 with an SD card

A small billing and stock box for a café or shop counter. An ESP8266 board runs the web server. The SD card holds the web app and every record. Staff open it in any phone, tablet or PC browser on the café Wi-Fi. It needs no computer, no internet and no cloud server.

| | |
| --- | --- |
| **Billing (POS)** | Item tiles by category, search, quantity steppers, % or flat discount (cashiers are capped, admins aren't), cash/UPI/card, cash tendered and change, an 80 mm printable receipt. Totals are worked out on the box. A retried "Charge" never makes two bills. |
| **Bills** | Every bill by date. Reprint any bill. Admins can void a bill with a reason. It stays on record, is marked void, and its items go back into stock. |
| **Stock** | Per-item stock tracking. Each sale takes items out of stock automatically. Record stock received, used or wasted, and counts. Low-stock warnings. A log of every movement. |
| **Reports** | Any date range up to 92 days: net sales, bills, average bill, tax, discounts, sales by day, busy hours, payment methods, items sold. Download as CSV. |
| **Menu** | Up to 150 items with category, price, tax rate (0/5/12/18/28 % or any), hidden/shown, stock tracking. |
| **Staff** | Up to 10 people, each with a PIN. Admins manage the menu, settings, staff and voids. Cashiers bill, see bills and reports, and record stock. |
| **Settings** | Café name, address, phone, GSTIN and receipt footer. Prices with or without tax, bill rounding, time zone, currency, Wi-Fi. |

### How it relates to the full Pixberry ERP

The full Pixberry ERP (the Node.js app in the repository root) needs a PC or a cloud server. An ESP8266 has about 80 KB of RAM, so Pixberry Lite is a separate, much smaller program. It covers counter billing, stock and reports. It does **not** do QR ordering from tables, the kitchen display, reservations, recipes, purchasing, loyalty or Signal Cubes. If you need those, run the full ERP. Pixberry Lite suits a kiosk, a small takeaway counter, or a backup till for when the PC is down.

## Parts

| Part | Example | Notes |
| --- | --- | --- |
| ESP8266 board | Wemos D1 mini, or NodeMCU v2/v3 (ESP-12E/F) | 4 MB flash |
| SD card reader | Wemos micro-SD shield, or any SPI micro-SD module | Use a 3.3 V module. Many 5 V modules with a regulator also work from the 5 V pin. |
| micro-SD card | 1–32 GB, formatted **FAT32** | A good-brand card is worth it: it holds your sales records. |
| Power | 5 V USB adapter, 1 A | A small power bank or UPS keeps it billing through power cuts. |
| Receipt printer (optional) | Any 80 mm or 58 mm printer the billing device can print to | Printing goes through the phone's or PC's own print dialog. |

## Wiring

The Wemos micro-SD shield plugs straight on top of a D1 mini with no wiring. For a separate module:

| SD module | D1 mini / NodeMCU pin | GPIO |
| --- | --- | --- |
| CS | D8 | 15 |
| SCK / CLK | D5 | 14 |
| MISO / DO | D6 | 12 |
| MOSI / DI / CMD | D7 | 13 |
| VCC | 3V3 (or 5V for a 5 V module) | |
| GND | G | |

To use another CS pin, change `PIN_SD_CS` in [`include/config.h`](include/config.h). Avoid D3, D4 and D8 for anything else: they decide how the board boots.

## Setting it up

### 1. Prepare the SD card

1. Format the card as **FAT32**.
2. Copy **everything inside** the [`sd/`](sd) folder to the card. The card should then have a `www` folder and an `erp` folder at the top level.
3. Optional: open `erp/config.txt` in a text editor and fill in your café name and Wi-Fi (`wifi_ssid=` and `wifi_pass=`). You can also do this later in the app.

### 2. Flash the firmware

**Without installing anything:** on GitHub, open **Actions › Pixberry Lite firmware**, open the latest run, and download **pixberry-lite**. It contains `pixberry-lite-d1_mini.bin`, `pixberry-lite-nodemcu.bin` and the SD card files. Flash the `.bin` for your board with [ESP Web Tools](https://esp.huhn.me/) in Chrome or Edge (connect the board by USB, then **Connect › Program**, at offset `0x0`), or with `esptool.py write_flash 0x0 pixberry-lite-d1_mini.bin`.

**With PlatformIO** ([install it](https://platformio.org/install/cli), or use the VS Code extension):

```bash
cd firmware/erp-lite
pio run -e d1_mini -t upload     # or -e nodemcuv2
pio device monitor               # serial console, 115200 baud
pio test -e native               # bill maths and file format tests, on your computer
```

### 3. Connect and sign in

Put the card in, power the board, and watch the serial console or the board's LED:

| LED | Meaning |
| --- | --- |
| Steady on | On the café Wi-Fi |
| Slow blink | Couldn't join the Wi-Fi (or none set), so it made its own hotspot |
| Fast blink | No SD card found |

- **On the café Wi-Fi:** open **http://pixberry.local**. It works on iPhone, Mac, Windows 10+ and many Android phones. If it doesn't open, use the IP address printed on the serial console or shown in your router's list of devices. Set the router to always give the box the same IP address (a "DHCP reservation"), and bookmark it.
- **On the hotspot:** join the **Pixberry-Lite** Wi-Fi (password `pixberry123`). The app opens by itself, or go to **http://192.168.4.1**. Then go to **Settings › Wi-Fi**, enter the café Wi-Fi, save, and press **Restart box**.

Sign in as **admin** with PIN **1234**, then go to **Settings › My PIN** and change it straight away. Add your staff under **Settings › Staff**, and your items under **Menu**. The box starts with a small demo menu: edit or delete those items.

On a phone or tablet, use the browser's **Add to Home Screen** for a full-screen app icon.

### Serial console

Connect by USB at 115200 baud. These commands work even when you can't sign in:

| Command | What it does |
| --- | --- |
| `status` | Wi-Fi, address, SD card, item and bill counts, free memory |
| `wifi <name> <password>` | Saves the café Wi-Fi. Then type `restart`. |
| `resetpin [user]` | Resets that user's PIN to `1234` and makes them an admin (default user: `admin`). Use this if every admin forgets their PIN. |
| `restart` | Restarts the board |

## The clock

Bills need the date and time. When the box has internet, it sets its clock from the internet (NTP). With no internet, the box takes the time from the first phone or PC that signs in, and the billing screen shows a reminder to check that device's time. The ESP8266 has no battery-backed clock, so after a power cut without internet the next sign-in sets it again.

## What's on the SD card

Everything is plain text, so you can open it in a spreadsheet or text editor. Turn the box off before taking the card out.

| File | Contents |
| --- | --- |
| `www/` | The web app (`index.html`, `app.js`, `app.css`). To shrink load times you can add gzipped copies (`app.js.gz` and so on); the box serves those automatically. |
| `erp/config.txt` | Settings, as `key=value` lines |
| `erp/users.tsv` | Staff names, roles, and salted PIN hashes (never the PINs themselves) |
| `erp/items.tsv` | Menu and stock: `id, name, category, price in paise, tax in basis points (500 = 5 %), stock, low level, flags (1 = shown, 2 = track stock)`. You can prepare a long menu here in a spreadsheet; save it as tab-separated text. |
| `erp/sales/YYYYMMDD.tsv` | One file per day, one line per bill: number, time, payment, staff, subtotal, discount, tax, round-off, total, and the items. A voided bill gets an extra `V` line. |
| `erp/stock.tsv` | Every stock movement: time, item, change, stock after, reason, staff |
| `erp/counter.txt` | The last bill number |

Settings, items and staff are saved through a temporary file, so a power cut mid-save never leaves them half-written. Bills are only ever added to the end of the day's file.

**Backups:** download the items, stock log and today's bills from **Settings › Status**, or once a week turn the box off and copy the `erp` folder from the card to a computer. A card holds decades of bills.

## API

The app uses this JSON API. Everything except `/api/info`, `/api/login` and `/healthz` needs the `X-Token` header from `/api/login`. Money is in paise; tax rates are in basis points.

| Call | Body or query | Who |
| --- | --- | --- |
| `GET /api/info` | | anyone: café name, staff names, whether the clock and SD card are OK |
| `POST /api/login` | `{ user, pin, now }` (`now` = browser time in ms, used if the clock isn't set) | anyone. Five wrong PINs lock sign-in for a minute. |
| `POST /api/logout` | | staff |
| `GET /api/items` | | staff |
| `POST /api/items` | `{ id?, name, cat, price, tax_bp, active, track, low, stock? }` (no `id` = new item; `stock` only when creating) | admin |
| `POST /api/items/delete` | `{ id }` | admin |
| `POST /api/stock` | `{ id, delta, reason }` or `{ id, set, reason }` for a count | staff |
| `GET /api/stock/log` | | staff: the latest movements |
| `POST /api/bills` | `{ key, pay, lines: [{ id, qty }], disc_bp? or disc? }` | staff. Prices come from the box's menu, never from the request. Sending the same `key` again returns the first bill. |
| `GET /api/bills?date=YYYYMMDD` | | staff |
| `POST /api/bills/void` | `{ date, no, reason }` | admin |
| `GET /api/report?from=YYYYMMDD&to=YYYYMMDD` | | staff |
| `GET` / `POST /api/settings` | | read: staff; change: admin |
| `GET /api/users`, `POST /api/users`, `POST /api/users/delete` | `{ name, pin?, admin? }` | admin. Anyone can change their own PIN. |
| `GET /api/system` | | staff: memory, SD card, Wi-Fi, clock |
| `GET /api/export?file=items\|stock\|sales&date=` | | admin: the raw file |
| `POST /api/restart` | | admin |
| `GET /healthz` | | anyone |

## Security and limits

- The box serves plain **http** on your local network. The ESP8266 is too small to serve https well. Keep it on the café's own Wi-Fi (ideally a staff network, not the guest Wi-Fi), and **don't forward a router port to it** or put it on the internet.
- PINs are stored salted and hashed (SHA-256, stretched), and sign-in is throttled. Anyone who can take the SD card can still read the sales and settings, including the Wi-Fi password in `config.txt`. Keep the box somewhere staff can see it.
- It serves one request at a time, which suits 2–4 billing devices. The app is about 60 KB and is cached by the browser after the first load.
- Limits: 150 items, 40 different items per bill, 10 staff, 8 signed-in devices at once, 64 voids per day, report ranges up to 92 days. Change `ERP_MAX_ITEMS`, `MAX_USERS` and the others in `include/config.h` and `lib/ErpLogic/src/ErpLogic.h` if your board has memory to spare.
- If the box loses power while saving a bill, the half-written bill is ignored (its totals don't add up) and the cashier's screen shows that it wasn't saved, so they charge again. A bill number can be skipped this way, but never used twice.
