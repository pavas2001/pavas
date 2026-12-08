# PayPlus Soundbox firmware

A small speaker box for the counter that says every payment out loud, like a UPI soundbox:
*"PayPlus. Received two hundred fifty rupees via UPI"* / *"पेप्लस पर, यू पी आई से दो सौ पचास रुपये प्राप्त हुए"* / *"പേപ്ലസ്, യു പി ഐ വഴി ഇരുനൂറ് അമ്പത് രൂപ ലഭിച്ചു"*.

The box long-polls the Pixberry server. The server sends each payment as a list of recorded clips
(`chime received h_2 n_50 rupees via_upi`), and the box plays them from its own flash. So it needs no
text-to-speech engine, works in any language you have clips for, and speaks within about a second of the payment.

> **Status: prototype, not yet built on hardware.** The firmware has not been compiled or run on a board yet.
> The server side it talks to is tested (`test/payplus.test.js`), and `npm run soundbox` simulates a box.

## Parts

| Part | Notes |
| --- | --- |
| ESP32-S3-DevKitC-1 **N8** (8 MB flash) | The 8 MB is for voice clips. Any ESP32-S3 with ≥ 8 MB flash works. |
| MAX98357A I2S amplifier breakout | 3 W class-D, no DAC or codec needed |
| Speaker, 4 Ω or 8 Ω, 3 W, 40–57 mm | A box with a small sealed back sounds much louder |
| USB-C 5 V supply | The box is mains powered: no battery |

## Wiring

| MAX98357A | ESP32-S3 |
| --- | --- |
| VIN | 5V |
| GND | GND |
| BCLK | GPIO 5 |
| LRC | GPIO 6 |
| DIN | GPIO 7 |
| SD | GPIO 8 (amp off while quiet: no hiss). Or tie to VIN and set `PIN_AMP_SD -1`. |
| GAIN | leave open (9 dB); to GND for 12 dB |

The BOOT button (GPIO 0) is the user button. The on-board RGB LED (GPIO 48) shows status. Change pins in [`include/config.h`](include/config.h).

## Voice clips

Every language uses the same 121 clip names: `chime`, `received`, `rupees`, `paise`, `thousand`, `lakh`, `crore`,
`n_0`…`n_99`, `h_1`…`h_9` (one hundred … nine hundred) and `via_upi`, `via_card`, `via_wallet`, `via_netbanking`, `via_cash`.
Amounts use Indian numbering: ₹12,34,567 is `n_12 lakh n_34 thousand h_5 n_67 rupees`.

**Quick, robotic voice (free):** with `espeak-ng` and `ffmpeg` installed, from the repository root:

```bash
npm run payplus-voice -- en hi
```

This writes `data/en/*.wav` and `data/hi/*.wav` (16 kHz mono, about 2.1–2.6 MB per language, so **any two languages fit**).

**Natural voice (recommended for a real café):** record the clips, or make them with a text-to-speech service you have
the rights to use. Get the list of files and the words for each:

```bash
npm run payplus-voice -- --list ml > ml-clips.csv
```

Save each as `data/<lang>/<clip>.wav`: 16-bit PCM WAV, mono, 16 kHz (other sample rates also play). Keep each clip
tight, with no silence at the start or end. The box adds a short gap between words. In Hindi and Malayalam, the
method clips (`via_upi` …) are said first and `received` last, so "पेप्लस पर, यू पी आई से" … "प्राप्त हुए".

A missing clip is skipped, and a clip missing in Hindi or Malayalam falls back to the English one.

## Flashing

```bash
cd firmware/payplus-soundbox
pio run -e esp32s3 -t uploadfs   # voice clips (data/) to the LittleFS partition
pio run -e esp32s3 -t upload     # firmware
pio device monitor -e esp32s3    # setup console
```

## Setup

1. In Pixberry, open **PayPlus › Setup › Soundboxes**, name the box and press **Pair**. Copy the key (shown once).
2. In the serial console:

   ```
   wifi CafeWiFi wifi-password
   url https://pos.mycafe.in
   key ppx_…
   say 250
   status
   ```

   `say 250` plays "received two hundred fifty rupees" locally, to check the speaker and the clips.
3. The LED blinks green every 3 s when the box is connected to the server, and pulses red when it can't reach it.

Volume and language are set per box in **PayPlus › Setup**. Hold the button for 2 s to step the volume on the box itself
(this fixes the volume on that box; `volume auto` in the console follows PayPlus again). A short press says the last
payment again.

## How it talks to the server

| Call | Body | Answer |
| --- | --- | --- |
| `POST /api/payplus/device/poll` | `{ "wait": 20, "rssi": -60, "firmware": "0.1.0" }` | Held up to `wait` s until a payment arrives: `{ "enabled", "language", "volume", "announcements": [{ "id", "amount", "method", "text", "clips": [...] }] }` |
| `POST /api/payplus/device/ack` | `{ "id": 42 }` | The box has played everything up to payment 42 |

Both send the key in `X-Device-Key`. Payments more than 2 minutes old are not announced late (after a power cut,
for example). Change this with `stale_after_s` in the PayPlus settings. A new box starts from the moment it is paired.

`https` servers are checked against the root certificate in `include/ca_cert.h` (ISRG Root X1, Let's Encrypt).
Replace it if your host uses another certificate authority.
