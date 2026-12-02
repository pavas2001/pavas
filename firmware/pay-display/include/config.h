// Pixberry Pay Display — board pins and tuning. The screen's own pins are set in platformio.ini.
#pragma once

#define FIRMWARE_VERSION "0.1.0"

// ---- Screen ----
// 0 = portrait with the USB port at the bottom (240 x 320). 2 = portrait, upside down.
#define SCREEN_ROTATION 0

// ---- Button ----
// The BOOT button (GPIO 0) on most ESP32 boards. A short press shows Wi-Fi and server details for 8 seconds.
#define PIN_BUTTON 0

// ---- Status LED ----
#ifdef BOARD_CYD
// The CYD has an RGB LED on GPIO 4 / 16 / 17 that is on when the pin is LOW. It lights green with the "Paid" screen.
#define PIN_LED_RED 4
#define PIN_LED_GREEN 16
#define PIN_LED_BLUE 17
#define LED_ON LOW
#endif

// ---- Behaviour ----
#define POLL_WAIT_S 25            // the server holds each request this long when nothing changes (long-poll)
#define HTTP_TIMEOUT_MS 35000     // must be longer than POLL_WAIT_S
#define OFFLINE_BANNER_AFTER 2    // failed requests in a row before "Offline" is shown
#define STALE_BILL_MS 60000       // offline this long: swap a bill's QR for the plain UPI QR (the amount may be out of date)
#define INFO_SCREEN_MS 8000
