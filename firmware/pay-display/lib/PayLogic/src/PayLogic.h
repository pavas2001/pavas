// Pixberry Pay Display — logic with no hardware dependencies, so it can be tested on a PC (pio test -e native).
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace pay {

// Largest QR the display accepts. The server's UPI links make version 4–7 codes (33–45 modules);
// 57 (version 10) leaves room for long names and notes.
constexpr int MAX_QR_SIZE = 57;
constexpr size_t MAX_QR_BYTES = (MAX_QR_SIZE * MAX_QR_SIZE + 7) / 8;

enum Screen : uint8_t { SCREEN_NONE, SCREEN_SETUP, SCREEN_IDLE, SCREEN_BILL, SCREEN_PAID };

inline Screen screenFromName(const char* s) {
  if (!s) return SCREEN_NONE;
  if (!strcmp(s, "idle")) return SCREEN_IDLE;
  if (!strcmp(s, "bill")) return SCREEN_BILL;
  if (!strcmp(s, "paid")) return SCREEN_PAID;
  if (!strcmp(s, "setup")) return SCREEN_SETUP;
  return SCREEN_NONE;
}

inline int hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

/**
 * Decode the server's QR grid: size × size cells, row by row, 8 cells per byte, most significant bit first,
 * as hex. Returns false (and leaves `out` unusable) if the size or the text is wrong.
 */
inline bool decodeQr(const char* hex, int size, uint8_t* out, size_t outCap) {
  if (!hex || size < 21 || size > MAX_QR_SIZE || (size - 17) % 4 != 0) return false;  // QR sizes are 17 + 4 × version
  const size_t need = ((size_t)size * size + 7) / 8;
  if (need > outCap || strlen(hex) != need * 2) return false;
  for (size_t i = 0; i < need; i++) {
    const int hi = hexVal(hex[2 * i]), lo = hexVal(hex[2 * i + 1]);
    if (hi < 0 || lo < 0) return false;
    out[i] = (uint8_t)(hi << 4 | lo);
  }
  return true;
}

inline bool moduleAt(const uint8_t* bits, int size, int x, int y) {
  if (x < 0 || y < 0 || x >= size || y >= size) return false;  // quiet zone is light
  const int i = y * size + x;
  return bits[i >> 3] & (0x80 >> (i & 7));
}

/** Where to draw the QR: whole pixels per module, centred in the box, with a light quiet zone around it. */
struct QrLayout { int px, x, y, side; };
inline QrLayout qrLayout(int size, int boxX, int boxY, int boxW, int boxH, int quiet = 2) {
  const int cells = size + 2 * quiet;
  const int box = boxW < boxH ? boxW : boxH;
  int px = box / cells;
  if (px < 1) px = 1;
  const int side = px * cells;
  return { px, boxX + (boxW - side) / 2, boxY + (boxH - side) / 2, side };
}

/** Wait before retrying after `failures` failed polls in a row: 1, 2, 4, 8, 16, then 30 s. */
inline uint32_t retryDelayMs(int failures) {
  if (failures <= 0) return 0;
  if (failures >= 6) return 30000;
  return 1000u << (failures - 1);
}

/**
 * What to show while the server can't be reached. A bill's QR can go stale (it may have been paid or
 * changed meanwhile), so after `staleAfterMs` the display falls back to the café's plain UPI QR, which has
 * no amount in it and is always safe to scan. Returns the screen to show.
 */
inline Screen offlineScreen(Screen current, uint32_t offlineMs, bool haveIdleQr, uint32_t staleAfterMs = 60000) {
  if (current == SCREEN_BILL && offlineMs >= staleAfterMs && haveIdleQr) return SCREEN_IDLE;
  if (current == SCREEN_PAID && haveIdleQr) return SCREEN_IDLE;
  return current;
}

}  // namespace pay
