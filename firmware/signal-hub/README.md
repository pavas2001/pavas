# Signal Hub firmware: the LED sign at the counter

The **Pixberry Signal Hub** is a scrolling LED sign with a buzzer that sits at the counter. When a guest flips a Signal Cube (or asks from the QR page), the hub beeps and shows the table and what they want, e.g. `T4 WATER 2m`. Staff can mark a request done with one button.

It gets the same list as the counter screen (`/signal`) from the Pixberry server over Wi-Fi. You don't have to change the cubes: they still talk to the server, and the hub is one more device paired in the staff app. It talks to the device API described in the main [README](../../README.md#connecting-cubes).

## Parts

| Part | Example | Notes |
| --- | --- | --- |
| Microcontroller | ESP32 DevKit V1 (ESP32-WROOM-32) | Wi-Fi, USB for power and flashing |
| LED matrix | 2 × MAX7219 "FC-16" 4-in-1 8×8 dot-matrix modules, chained | 64 × 8 dots, about 26 cm wide. `T4 WATER 2m` fits without scrolling. One module (32 × 8) also works; longer lines then scroll. |
| Buzzer | Passive piezo buzzer, 3.3–5 V | Passive, so it can play a different tune per request |
| Button | 12 mm momentary push button | |
| Power | 5 V 2 A USB adapter | The matrix draws up to about 1 A at full brightness |
| Case | Smoked/red acrylic front, 3D-printed or wooden box | A dark filter makes the dots much easier to read |

## Wiring (default pins, change them in `include/config.h`)

| Signal | ESP32 pin |
| --- | --- |
| Matrix VCC / GND | 5V (VIN) / GND |
| Matrix DIN | GPIO 23 |
| Matrix CLK | GPIO 18 |
| Matrix CS | GPIO 5 |
| Buzzer + / − | GPIO 25 / GND |
| Button | GPIO 27 and GND (internal pull-up, no resistor needed) |
| Status LED | GPIO 2 (the DevKit's own blue LED): on while the hub can reach the server |

Chain the second matrix board's DIN to the first one's DOUT. The ESP32's 3.3 V data works with most MAX7219 boards powered at 5 V. If the dots flicker or show garbage, add a 74HCT125 level shifter on DIN/CLK/CS. If the letters come out mirrored or scrambled, change `MATRIX_HARDWARE` in `config.h` to `PAROLA_HW` or `GENERIC_HW`.

## Build and flash

You need [PlatformIO](https://platformio.org/install/cli) (the command line, or the VS Code extension).

```bash
cd firmware/signal-hub
pio run -e esp32dev -t upload     # build and flash over USB
pio device monitor -e esp32dev    # open the serial console (115200 baud)
pio test -e native                # run the logic tests on your computer
```

## Set up the hub

1. In the Pixberry staff app, open **Cubes › Pair a counter hub** and copy the key. It is shown only once.
2. Connect the hub by USB, open the serial console, and type:

```
wifi CafeWiFi our wifi password
server https://pos.mycafe.in
key pbd_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
status
```

3. Run `test`. Every dot should light for 2 seconds, then it plays each request tune.
4. Flip a cube (or `npm run cube -- <cube key> water`). The hub beeps and shows it within about 3 seconds.

Settings are kept in flash. `forget` erases them. Other commands: `bright 0-15`, `mute on|off`, `reboot`, `help`.

**No hardware yet?** `npm run cube -- <hub key> board` prints what the hub would show, and `npm run cube -- <hub key> done <id>` acts like the button.

## What the hub does

| What happens | Sign | Buzzer |
| --- | --- | --- |
| Nothing open | Dark | — |
| A request comes in | Jumps to it: `T4 WATER now` | A short tune, different for each type (service, bill, water, order, to go) |
| Several are open | Shows each for 2.5 s, oldest first; ages count up: `T4 WATER 3m` | — |
| A waiter taps "On my way" | `T4 WATER > PRIYA` | — |
| Nobody has answered in time (the escalation time set under **Shift**) | That request is shown inverted (lit background) | An insistent tune, repeated every minute while anything is late |
| Café closed (from **Settings › Opening hours**) | Dark; asks the server only once a minute | — |
| Wi-Fi or server down | Requests already on the sign stay there; with nothing to show it says `NO WIFI` or `NO SERVER`. The blue LED goes off. | — |
| Key removed in the staff app | `BAD KEY` | — |
| A cube key entered by mistake | `NOT A HUB KEY` | — |

The buzzer follows the **Counter chime** switch in the staff app (**Shift**), so muting the chime there mutes the hub too. `mute on` silences only this hub.

### Button

| Press | Does |
| --- | --- |
| Short press | Shows the next request and holds it on the sign for 8 seconds. With nothing open, it shows the Wi-Fi signal (`OK -55dBm`). |
| Hold about 1 second | Marks the request on the sign **done**: `DONE T4` and a short beep. The cube at that table goes dark. If it couldn't be sent, the sign says `NOT SENT` and the request comes back. |

Requests marked done from the hub are logged in the audit log under the hub's name (**Counter**).

## Security

- Every call carries the hub's key in `X-Device-Key`. The server keeps only a hash of it. Removing the hub in the staff app stops the key working.
- A hub key can only read the open requests and mark them done. It can't create requests, see bills or log in as staff. Cube keys can't read the board.
- For `https://` servers the hub checks the certificate against `include/ca_cert.h`, which holds **ISRG Root X1** (Let's Encrypt). Replace it if your host uses another certificate authority.
- `http://` is allowed only for a server on the café's own network.

## Known limits of this prototype

- **The hub asks the server every 3 seconds** rather than being pushed updates, so a new request can take up to 3 seconds to appear (the counter screen is instant).
- **English only on the sign.** The LED font has only Latin letters. Malayalam table names have their non-Latin letters dropped, so give tables names such as `T4` or `Patio 2`.
- **Setup is over USB serial**, like the cubes.
