# Pay Display firmware

Firmware for the **Pixberry Pay Display**: a small screen at the café counter that shows a UPI QR code.

| What's happening | The screen shows |
| --- | --- |
| No bill | The café's plain UPI QR with no amount, like a printed "scan to pay" stand |
| The cashier bills an order, or presses **🖥 Send to pay display** | A QR with the exact amount and the bill number filled in, the amount in large text, and the bill and table number |
| Part of the bill is paid (split bill) | The QR updates to the amount still due |
| The bill is fully paid in Pixberry | A green tick and "PAID" for 8 seconds (change this in Settings), then back to the plain QR |

The guest scans with any UPI app (Google Pay, PhonePe, Paytm, BHIM and others), checks the amount and approves. The money goes straight to the café's UPI ID. Pixberry is not involved in the payment and charges nothing.

It talks to the device API described in the main [README](../../README.md#upi-pay-display).

## Parts

**Easiest:** one **ESP32-2432S028R**, often sold as the "Cheap Yellow Display" (CYD). It is an ESP32 with a 2.8-inch 240 × 320 screen already attached, with USB for power and flashing. There's nothing to wire.

**Or** any ESP32 DevKit (ESP32-WROOM-32) with a 2.0-inch or 2.4-inch **ST7789 240 × 320 SPI** screen:

| Screen pin | ESP32 pin |
| --- | --- |
| VCC / GND | 3V3 / GND |
| SCL (SCK) | GPIO 18 |
| SDA (MOSI) | GPIO 23 |
| CS | GPIO 5 |
| DC | GPIO 16 |
| RES (RST) | GPIO 17 |
| BLK (backlight) | GPIO 4 |

Pins are set in `platformio.ini` (`[env:st7789]`). If the colours come out inverted, add `-DTFT_INVERSION_ON=1` there. If red and blue are swapped, change `TFT_RGB_ORDER` to `TFT_BGR`.

Power it from any USB phone charger. Put it in a small stand facing the guest, about 20 to 40 cm away. Turn the screen brightness to full; phones read QR codes from screens easily, but not through glare.

## Build and flash

You need [PlatformIO](https://platformio.org/install/cli) (the command line, or the VS Code extension).

```bash
cd firmware/pay-display
pio run -e cyd -t upload         # Cheap Yellow Display
pio run -e st7789 -t upload      # ESP32 DevKit + ST7789 screen
pio device monitor -e cyd        # serial console (115200 baud)
pio test -e native               # logic tests, on your computer
```

## Set up

1. In Pixberry, open **Settings › Tax, charges & payments › UPI payment display**. Turn it on and enter the café's UPI ID (for example `mycafe@okaxis`) and the name to show in the UPI app.
2. In the Pixberry staff app, open **Cubes › Pair a new device**, choose **Pay display (UPI QR)**, leave the table as **No table** (that makes it the counter display), and copy the key.
3. Connect the display by USB, open the serial console, and type:

```
wifi CafeWiFi our wifi password
server https://pos.mycafe.in
key pbd_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

The display restarts after each line. Within a few seconds it shows the café's plain UPI QR.

4. Test it: in the POS, open any order and press **Mark billed**. The display switches to that bill's QR. Scan it with your own phone: the UPI app should show the café's name and the exact amount. (You don't have to pay to check this.)

Settings are kept in flash. `status` shows them, `forget` erases them.

Press the **BOOT** button to see the Wi-Fi, IP address, signal, server and last update on the screen for 8 seconds.

### No hardware yet?

`npm run seed` prints a demo pay display key. Set your UPI ID in Settings, then run:

```bash
npm run paydisplay -- <key>
```

It draws exactly what the display would show, QR included, in your terminal, and updates live as you bill and pay orders.

## Several displays

- **One counter display** (not assigned to a table) shows every bill, as soon as it's billed. That's the usual setup.
- **A display assigned to a table** shows only that table's bills. Counter displays then don't change for that table.
- With more than one, **🖥 Send to pay display** in the POS asks which one.

## When the network drops

- A bill's QR stays on screen during short drops, with a red "Offline - reconnecting" bar at the bottom.
- After **1 minute** offline, the display swaps the bill's QR for the café's plain QR, because the amount might have changed (or the bill been paid) in the meantime. The plain QR has no amount, so it's always safe to scan.
- It retries after 1, 2, 4, 8 and 16 seconds, then every 30 seconds.

## How it works

The display asks `GET /api/device/pay` with its key in the `X-Device-Key` header. The server holds the request for up to 25 seconds and answers as soon as anything changes, so a new bill appears on the screen almost instantly without the display asking every second.

```json
{
  "screen": "bill",
  "title": "Bill #42", "subtitle": "Table T4", "amount_text": "Rs.432.00", "cafe": "Pixberry Cafe",
  "uri": "upi://pay?pa=mycafe@okaxis&pn=Pixberry%20Cafe&am=432.00&cu=INR&tn=Bill%2042%20Table%20T4",
  "qr": { "size": 37, "bits": "fe0bf..." },
  "v": "3b1c09e2aa", "poll_s": 25
}
```

`qr` is the QR code already worked out by the server: `size × size` squares, row by row, 8 per byte (most significant bit first), as hex. So the firmware doesn't need a QR library; it just draws the squares. `v` is a version: the display sends it back as `?v=`, and the server answers only when the screen should change.

Screens: `idle`, `bill`, `paid`, and `setup` (UPI isn't set up in Pixberry yet). Text is plain ASCII because the screen's fonts have no ₹ sign or accented letters; that's why the amount reads "Rs.".

## Security

- The display's key is sent in `X-Device-Key`. The server stores only a hash of it. Removing the display in the staff app stops the key working.
- For `https://` servers the display checks the server certificate against the root in `include/ca_cert.h` (**ISRG Root X1**, Let's Encrypt). If your host uses another certificate authority, replace it.
- The key only lets the display read what to show. It can't see orders, take payments or change anything.

## Things to know about UPI

- **Payment isn't confirmed automatically.** The QR puts the right amount and bill number in the guest's UPI app, but the money goes straight from their bank to yours; Pixberry doesn't see it. The cashier checks the payment arrived (the guest's success screen, or the café's UPI app or sound box) and records it under **Take payment › UPI**. The display then shows "PAID". Automatic confirmation needs a payment gateway with a webhook (Razorpay, Cashfree, PhonePe PG and others), which could be added later.
- **Personal vs merchant UPI IDs.** A personal UPI ID works, but some UPI apps show a warning or a lower limit when paying a personal ID from a QR with an amount in it. A **merchant** (business) UPI ID from your bank or a payment app avoids that. If you have one, enter its 4-digit merchant category code in Settings (5814 is fast food and cafés, 5812 is restaurants); Pixberry then also adds the order reference to the payment.
- Make sure **UPI** is in **Settings › Payment types**, so the cashier can record UPI payments.

## Known limits of this prototype

- **Setup is over USB serial**, like the Signal Cube. A phone setup page (a temporary Wi-Fi hotspot) would make it easier.
- **The firmware hasn't been run on hardware yet.** The QR logic is unit-tested and the server side is fully tested, but expect to adjust pins, colours or rotation for your exact screen on first flash.
- The CYD's touch screen isn't used yet.
