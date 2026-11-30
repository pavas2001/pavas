# Pixberry table cubes (ESP32)

A cube sits on each table. Guests press it, and the ERP's **Tables** screen lights up and chimes.

| Guest does | Cube light | Staff see in ERP |
|---|---|---|
| Short press | Blue blinking | 🔔 *Calling waiter* on the table, plus a chime |
| Hold 2 seconds | Purple | 🧾 *Bill requested* |
| Staff tap the table on the **Tables** screen | Fast blue for a moment ("we saw you") | Call cleared |
| Bill paid | Off | Table free |

When nobody is pressing, the light also shows the table's state:

- **Off:** free.
- **Soft white:** ordered.
- **Green:** food ready.
- **Rainbow:** "Flash cube" test.
- **Red blinking:** no Wi-Fi or a server problem.

## ⚠️ It needs a paid host

InfinityFree (and most free hosts) block anything that isn't a web browser, so cubes **cannot** connect to `pixberryerp.gt.tc`. Move the ERP to normal paid hosting first, such as Hostinger, a cPanel host, or a small VPS. The ERP files are the same; just upload them there. HTTPS is fine.

## What to buy (per table)

Pick **one**:

| Option | Parts | Wiring |
|---|---|---|
| **A. Easiest: M5Stack ATOM Lite** (about ₹900–1,200) | ATOM Lite + USB-C cable/charger | **None.** It already has a button and colour light. |
| **B. ESP32 DevKit** (about ₹400) | ESP32 DevKit V1 + 1 × WS2812B LED (or a small NeoPixel ring) + a big push button (optional) | 3 wires (below) |

Power each cube with any 5 V USB phone charger or a power bank.

### Wiring for option B

```
WS2812 LED      ESP32 DevKit
  5V / VCC  ->  VIN (5V)
  GND       ->  GND
  DIN       ->  GPIO 5

Big button (optional): one leg -> GPIO 0, other leg -> GND
(without it, the small "BOOT" button on the board works as the call button)
```

## Step 1: Put the program on the cube (once per cube)

1. Install **Arduino IDE** (arduino.cc → Software).
2. **File → Preferences → Additional boards manager URLs**: paste
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. **Tools → Board → Boards Manager**: search **esp32** and install *esp32 by Espressif*.
4. **Sketch → Include Library → Manage Libraries**: install **Adafruit NeoPixel**.
5. Open `pixberry-cube.ino`. Near the top, choose your board:
   - DevKit: leave `#define BOARD_DEVKIT`.
   - ATOM: put `//` before `BOARD_DEVKIT` and remove `//` from `#define BOARD_ATOM`.
6. **Tools → Board**: choose *ESP32 Dev Module* (or *M5Stack-ATOM*). Then **Tools → Port**: choose the cube's USB port.
7. Press **Upload** (→). Once it finishes, the light blinks violet/green: it's waiting for setup.

## Step 2: Make a key in the ERP

1. ERP → **QR codes** → **Table cubes** card.
2. Next to the table (e.g. T4), press **Add cube**. A device key appears. Press **Copy key**.
3. Note the **Cube website address** shown under the list, for example `https://cafe.example.com/pixberry`.

## Step 3: Connect the cube to Wi-Fi and the ERP

1. On your phone, open Wi-Fi and join **Pixberry-Cube-xxxx**. The setup page opens by itself. If it doesn't, open `http://192.168.4.1` in the browser.
2. Fill in:
   - **Café Wi-Fi:** pick your network, then type the password. Cubes need 2.4 GHz Wi-Fi; 5 GHz-only networks don't work.
   - **ERP website address:** the address from Step 2.
   - **Device key:** paste the key.
3. Press **Save and connect**. The cube restarts. Within a few seconds the light goes **off** (connected, table free).
4. In the ERP, the table shows **Online**. Press **Flash cube** and the cube glows rainbow for about 10 seconds. ✅

Stick a label with the table number on the cube.

## Day to day

- A press makes the floor screen chime, and the **Tables** item in the menu shows a red count.
- A waiter taps that table on the **Tables** screen. The cube flashes blue ("seen") and the bill opens.
- Bill requests stay purple until the bill is paid.

## Fixing problems

| Problem | Fix |
|---|---|
| Red blinking | Wi-Fi password changed, router off, or the website is down. Check the site opens on a phone. |
| ERP shows *Offline* | Cube unplugged or out of Wi-Fi range. Move it closer, or add a Wi-Fi extender. |
| ERP shows *Never connected* | Wrong key or website address. Redo Step 3. |
| Change Wi-Fi or settings | Hold the cube's button for **10 seconds** until it turns orange. It restarts in setup mode (Step 3). |
| Cube lost or stolen | ERP → QR codes → Table cubes → **New key** (or ✕). The old cube stops working at once. |

## How it talks to the ERP (for developers)

The cube calls the ERP's `api.php` every 4 seconds:

- `GET  api.php?a=device_status&k=KEY` returns `{"table":"T4","state":"free|active|ready|requested|seen|bill|test","poll":4}`.
- `POST api.php?a=device_press&k=KEY` with body `{}` calls the waiter; with body `{"type":"bill"}` it asks for the bill.

Each table has its own random key (`pb_tables.device_key`), and requests are rate-limited to 40 per minute per key.
