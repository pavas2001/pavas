# Pixberry table cubes + hub (ESP32)

```
 [cube T1]  [cube T2]  [cube T3] ...        no Wi-Fi, no internet: radio only (ESP-NOW)
      \         |         /
       \        |        /
        ─────[ HUB ]─────                   one ESP32, plugged in near the middle of the café
               |
        café Wi-Fi router
               |
           internet
               |
     ERP website (api.php)                 Tables screen chimes, 🔔 / 🧾 on the table
```

- **Cubes** only talk to the hub by radio, so there's no Wi-Fi password and no setup on each cube.
- **The hub** is the only device on Wi-Fi. Every 3 seconds it sends presses to the ERP and tells each cube which light to show. A press is sent at once.
- One hub handles up to **80 cubes**. Radio range is about 20–50 m indoors. Use a second hub only for a very large or multi-floor café.

| Guest does | Cube light | Staff see in the ERP |
|---|---|---|
| Short press | Blue blinking | 🔔 *Calling waiter* on that table, a chime, and a red count on **Tables** |
| Hold 2 seconds | Purple | 🧾 *Bill requested* |
| Staff tap the table on **Tables** | Fast blue ("we saw you") | Call cleared |
| Bill paid | Off | Table free |

When nobody is pressing, the light shows:

- **Off:** free.
- **Soft white:** ordered.
- **Green:** food ready.
- **Rainbow:** the "Flash" test.
- **Orange glow:** the cube has no table yet.
- **Red blinking:** can't reach the hub, or the hub can't reach the website.

## ⚠️ The website needs a paid host

InfinityFree (and most free hosts) block anything that isn't a web browser, so the hub **cannot** connect to `pixberryerp.gt.tc`. Move the ERP to normal paid hosting first, such as Hostinger, a cPanel host, or a VPS. The ERP files are the same.

## What to buy

| Part | What | About |
|---|---|---|
| **Hub** ×1 | **ESP8266** (NodeMCU or Wemos D1 mini) → `pixberry-hub-esp8266/`, or **ESP32** DevKit → `pixberry-hub/`. Plus a USB charger | ₹200–400 |
| **Cube, easy** | M5Stack ATOM Lite: button + colour light built in, **no wiring** | ₹900–1,200 each |
| **Cube, cheap** | ESP32 DevKit **or ESP8266 NodeMCU / D1 mini** + 1 WS2812B LED (or small NeoPixel ring) + big push button | ₹250–450 each |

Power cubes from USB chargers. A power bank also works, but recharge it daily, because the radio stays on.
Plain ESP32 boards work. ESP32-S3 and ESP32-C3 should also work, but haven't been tried.

**Wiring for a DevKit cube (ESP32):**

```
WS2812 LED  5V → VIN    GND → GND    DIN → GPIO 5
Push button: one leg → GPIO 0, other leg → GND   (or just use the board's BOOT button)
```

**Wiring for an ESP8266 cube (NodeMCU / D1 mini):**

```
WS2812 LED  5V → VIN (5V)   GND → G    DIN → D2 (GPIO4)
Push button: one leg → D3 (GPIO0), other leg → G   (or use the NodeMCU's FLASH button)
```

## Step 1: Install Arduino IDE (once)

1. Install **Arduino IDE** from arduino.cc.
2. **File → Preferences → Additional boards manager URLs**: paste both lines (one per line):
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
   `https://arduino.esp8266.com/stable/package_esp8266com_index.json`
3. **Tools → Board → Boards Manager**: install **esp8266 by ESP8266 Community** (for an ESP8266 hub or cubes) and/or **esp32 by Espressif** (for ESP32 boards).
4. **Sketch → Include Library → Manage Libraries**: install **ArduinoJson** (by Benoit Blanchon) and **Adafruit NeoPixel**.

## Step 2: Make a hub key in the ERP

ERP → **QR codes** → **Table cubes** → **Set up hub**, then **Copy hub key**. Note the **website address for the hub** shown there too.

## Step 3: Program and connect the hub

1. **ESP8266 hub:** open `pixberry-hub-esp8266/pixberry-hub-esp8266.ino` and choose **Tools → Board → NodeMCU 1.0 (ESP-12E Module)** (or **LOLIN(WEMOS) D1 mini**).
   **ESP32 hub:** open `pixberry-hub/pixberry-hub.ino` and choose **ESP32 Dev Module**.
   Pick the USB port, then press **Upload**.
2. Its blue LED blinks fast: setup mode. On your phone, join the Wi-Fi **Pixberry-Hub-xxxx**. The setup page opens; if it doesn't, open `http://192.168.4.1`.
3. Pick your café Wi-Fi. It must be **2.4 GHz**, because ESP32s can't use 5 GHz. Then enter:
   - the Wi-Fi password
   - the website address
   - the hub key
4. Press **Save and connect**. The hub's LED stays **on**, and the ERP shows **Hub online**. ✅

## Step 4: Program the cubes

1. Open `pixberry-cube/pixberry-cube.ino`. For ESP32, keep `#define BOARD_DEVKIT` (or switch to `BOARD_ATOM` for an ATOM Lite). For ESP8266 boards nothing to change: just pick the ESP8266 board in Tools → Board.
2. Upload it to each cube. Every cube gets the same program; nothing to type.
3. Switch the cube on. It finds the hub by itself and glows **orange** (no table yet).

## Step 5: Give each cube its table

1. ERP → **QR codes** → **Table cubes**. New cubes appear in the list within a few seconds.
2. Press a cube's button. Its row lights up with **Pressed now**.
3. Choose its table in the **Table** box. The cube's orange glow turns off.
4. Use **Flash** to check: that cube glows rainbow for about 10 seconds.

Put a sticker with the table number on each cube.

## Fixing problems

| Problem | Fix |
|---|---|
| Every cube blinks red | Hub unplugged, Wi-Fi down, or the website unreachable. The ERP shows *Hub offline*. |
| One cube blinks red | Too far from the hub. Move the hub closer, or add a second hub. |
| ERP says *Wrong hub key* (hub LED blinking) | Copy the hub key again, hold the hub's BOOT button for 10 seconds, and redo Step 3. |
| Change the café Wi-Fi | Hold the hub's BOOT / FLASH button for **10 seconds**, then redo Step 3. Cubes need nothing. |
| ESP8266 hub keeps restarting | Use a good 5 V / 1 A USB charger and cable. Open Tools → Serial Monitor (115200) and send a screenshot. |
| Router channel changed | Nothing to do: cubes search for the hub again by themselves. |
| Cube lost or broken | Press ✕ next to it in Table cubes, then link a new cube to that table. |

## Wi-Fi printers

The hub (ESP32 or ESP8266) also prints tickets that Pixberry queues for Wi-Fi printers (Printer setup → Wi-Fi printer): it collects them with its hub key and sends them to the printer's IP on port 9100. Nothing else to set up.

## How it works (for developers)

**Radio (cube ↔ hub).** ESP-NOW broadcasts carry a 15-byte `PbMsg`: HELLO, PRESS and REPLY.

- Cubes send HELLO every 2 seconds and get back the light to show.
- A PRESS is repeated until the hub echoes its number back. The hub ignores repeats of the same press.
- Cubes scan Wi-Fi channels 1–13 to find the hub, which sits on the router's channel.

**Hub → website.** The hub posts to `api.php?a=hub_sync&k=HUBKEY` with:

```json
{"cubes":[{"m":"24DCC3A19B7E","s":1,"b":3900}],"press":[{"m":"24DCC3A19B7E","t":"waiter"}]}
```

The reply is:

```json
{"cubes":{"24DCC3A19B7E":"requested"},"poll":3}
```

`state` is one of: `free active ready requested seen bill test unpaired`.

**Security.** The hub key is the café's secret, and only one hub key is valid at a time. **New hub key** stops the old hub at once. Radio presses aren't encrypted, so someone standing inside the café with their own ESP32 could fake a press. The worst outcome is a false waiter call.
