// Pixberry Signal Hub — board pins and tuning. Change these to match your build.
#pragma once
#include <HubLogic.h>

#define FIRMWARE_VERSION "hub-0.1.0"

// ---- LED matrix (MAX7219 "FC-16" 8x8 modules, chained) ----
// Two 4-in-1 boards side by side = 8 modules, 64 x 8 dots: "T4 WATER 2m" fits without scrolling.
// One 4-in-1 board (4 modules) works too; longer lines then scroll.
#define MATRIX_HARDWARE MD_MAX72XX::FC16_HW  // try PAROLA_HW or GENERIC_HW if letters look scrambled
#define MATRIX_MODULES 8
#define PIN_MATRIX_DIN 23  // VSPI MOSI
#define PIN_MATRIX_CLK 18  // VSPI SCK
#define PIN_MATRIX_CS 5
#define MATRIX_BRIGHTNESS 6  // 0–15; change on the device with `bright <0-15>`

// ---- Buzzer, button, status LED ----
#define PIN_BUZZER 25      // passive piezo buzzer (+ to this pin, - to GND)
#define PIN_BUTTON 27      // push button to GND (uses the internal pull-up)
#define PIN_STATUS_LED 2   // the DevKit's blue LED: on = connected to the server
#define LONG_PRESS_MS 800  // hold this long to mark the shown request done

// ---- Behaviour ----
#define SHOW_MS 2500          // how long each request stays on the sign before the next one
#define SCROLL_SPEED_MS 35    // frame time for lines too long to fit (lower = faster)
#define PINNED_MS 8000        // after a short press, stay on that request this long
#define LATE_REMIND_MS 60000  // repeat the "late" beep this often while anything is late and unanswered
