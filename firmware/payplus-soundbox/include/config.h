// Pixberry PayPlus Soundbox — board pins and tuning. Change these to match your build.
#pragma once

#define FIRMWARE_VERSION "0.1.0"

// ---- MAX98357A I2S amplifier (ESP32-S3-DevKitC-1; see README for wiring) ----
#define PIN_I2S_BCLK 5
#define PIN_I2S_LRC 6     // a.k.a. WS / LRCLK
#define PIN_I2S_DOUT 7    // to the amp's DIN
#define PIN_AMP_SD 8      // amp SD/enable pin: HIGH = on. Set to -1 if SD is tied high.

// ---- Status LED and button ----
#define PIN_LED 48        // the DevKitC-1's RGB LED (WS2812) is on 48; any plain LED pin works too
#define LED_IS_RGB 1      // 1 = addressable RGB LED (neopixelWrite), 0 = plain LED on PIN_LED
#define PIN_BUTTON 0      // BOOT button: short press = say the last payment again, hold 2 s = volume step

// ---- Behaviour ----
#define POLL_WAIT_S 20          // long-poll: the server holds the request this long waiting for a payment
#define HTTP_TIMEOUT_MS 30000   // must be longer than POLL_WAIT_S
#define RETRY_MIN_MS 2000       // back-off after a network error, doubling up to RETRY_MAX_MS
#define RETRY_MAX_MS 60000
#define CLIP_GAP_MS 40          // silence between words
