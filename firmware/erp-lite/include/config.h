// Pixberry Lite — board pins and limits. Change these to match your build.
#pragma once

#define FIRMWARE_VERSION "1.0.0"

// ---- SD card (SPI) ----
// NodeMCU / Wemos D1 mini: SCK = D5 (GPIO14), MISO = D6 (GPIO12), MOSI = D7 (GPIO13).
// Chip select defaults to D8 (GPIO15), which is what the Wemos micro-SD shield uses.
#define PIN_SD_CS 15
#define SD_SPI_MHZ 20  // drop to 10 or 4 if the card is unreliable (long wires, cheap module)

// ---- Status LED (built-in, active low on most boards) ----
#define PIN_LED 2
#define LED_ON LOW

// ---- Web ----
#define HTTP_PORT 80
#define MAX_SESSIONS 8
#define SESSION_IDLE_MS (12UL * 60 * 60 * 1000)  // sign out after 12 h without using the app
#define MAX_USERS 10
#define LOGIN_FAILS_BEFORE_LOCK 5
#define LOGIN_LOCK_MS 60000UL

// ---- Wi-Fi ----
#define WIFI_CONNECT_TIMEOUT_MS 20000UL
#define DEFAULT_AP_SSID "Pixberry-Lite"

// ---- Reports ----
#define MAX_REPORT_DAYS 92  // longest date range one report request may cover
