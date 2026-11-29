// Pixberry Signal Hub — hardware-free logic (request text, new-request detection, beeps, button).
// Kept free of Arduino headers so it can be unit-tested on a computer: `pio test -e native`.
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace hub {

// ---------- Requests ----------
// One open request as the server sends it (POST /api/device/board → requests[]).
struct Req {
  int32_t id = 0;
  char table[12] = "";   // table label, e.g. "T4"
  char type[8] = "";     // waiter | bill | water | order | togo | other
  char by[16] = "";      // who tapped "On my way" ("" if nobody)
  uint32_t ageS = 0;     // seconds since the request was made, when it was fetched
  bool late = false;     // nobody has answered in time
  bool claimed = false;  // someone is on the way
};
static const int MAX_REQS = 16;

// Copy `src` into `dst` keeping only printable ASCII (the LED font has nothing else).
// Characters outside ASCII (e.g. Malayalam table names) are dropped; runs of spaces collapse.
inline void asciiCopy(char* dst, size_t n, const char* src, bool upper = false) {
  if (!n) return;
  size_t o = 0;
  for (const char* p = src ? src : ""; *p && o + 1 < n; p++) {
    char c = *p;
    if ((unsigned char)c < 0x20 || (unsigned char)c > 0x7e) continue;
    if (c == ' ' && (o == 0 || dst[o - 1] == ' ')) continue;
    if (upper && c >= 'a' && c <= 'z') c -= 32;
    dst[o++] = c;
  }
  while (o && dst[o - 1] == ' ') o--;
  dst[o] = 0;
}

// Short words that read well on the LED sign
inline const char* typeWord(const char* type) {
  static const char* keys[] = {"waiter", "bill", "water", "order", "togo", "other"};
  static const char* words[] = {"SERVICE", "BILL", "WATER", "ORDER", "TO GO", "HELP"};
  for (int i = 0; i < 6; i++) if (type && strcmp(type, keys[i]) == 0) return words[i];
  return "HELP";
}

// Age as the sign shows it: "now" under 30 s, "45s" under a minute, then "3m", and "1h05" past an hour.
inline void formatAge(char* out, size_t n, uint32_t s) {
  if (s < 30) snprintf(out, n, "now");
  else if (s < 60) snprintf(out, n, "%lus", (unsigned long)s);
  else if (s < 3600) snprintf(out, n, "%lum", (unsigned long)(s / 60));
  else snprintf(out, n, "%luh%02lu", (unsigned long)(s / 3600), (unsigned long)((s % 3600) / 60));
}

// The line shown for one request, e.g. "T4 WATER 3m", or "T4 BILL > PRIYA" once someone is coming.
// `extraS` is how long ago the list was fetched, so the age keeps counting between polls.
inline void formatReq(char* out, size_t n, const Req& r, uint32_t extraS = 0) {
  char table[12], by[16], age[12];
  asciiCopy(table, sizeof(table), r.table, true);
  asciiCopy(by, sizeof(by), r.by, true);
  // Only the first name fits
  if (char* sp = strchr(by, ' ')) *sp = 0;
  formatAge(age, sizeof(age), r.ageS + extraS);
  if (!table[0]) snprintf(table, sizeof(table), "?");
  if (r.claimed) snprintf(out, n, "%s %s > %s", table, typeWord(r.type), by[0] ? by : "COMING");
  else snprintf(out, n, "%s %s %s", table, typeWord(r.type), age);
}

// Remembers which request ids have been seen, so the hub beeps once per new request.
class SeenIds {
 public:
  // Replace the remembered set with `ids`. Returns the index in `ids` of the first one not seen
  // before, or -1 if none is new. The first call after boot counts every open request as new.
  int update(const int32_t* ids, int n) {
    int first = -1;
    for (int i = 0; i < n; i++) if (first < 0 && !has(ids[i])) first = i;
    n_ = n > MAX_REQS ? MAX_REQS : n;
    for (int i = 0; i < n_; i++) ids_[i] = ids[i];
    return first;
  }
  bool has(int32_t id) const {
    for (int i = 0; i < n_; i++) if (ids_[i] == id) return true;
    return false;
  }
  void clear() { n_ = 0; }

 private:
  int32_t ids_[MAX_REQS] = {0};
  int n_ = 0;
};

// ---------- Beeps ----------
struct Note { uint16_t hz, ms; };  // hz 0 = silence; {0, 0} ends a pattern

// A different tune for each request type, like the chimes on the counter screen.
inline const Note* beepFor(const char* type) {
  static const Note waiter[] = {{1568, 120}, {0, 60}, {1568, 120}, {0, 0}};
  static const Note bill[] = {{1319, 140}, {0, 40}, {1760, 220}, {0, 0}};
  static const Note water[] = {{2093, 90}, {0, 50}, {1760, 90}, {0, 50}, {1568, 90}, {0, 0}};
  static const Note order[] = {{1047, 120}, {0, 40}, {1319, 120}, {0, 40}, {1568, 180}, {0, 0}};
  static const Note togo[] = {{1760, 250}, {0, 0}};
  static const Note other[] = {{1175, 200}, {0, 80}, {1175, 200}, {0, 0}};
  if (!type) return other;
  if (!strcmp(type, "waiter")) return waiter;
  if (!strcmp(type, "bill")) return bill;
  if (!strcmp(type, "water")) return water;
  if (!strcmp(type, "order")) return order;
  if (!strcmp(type, "togo")) return togo;
  return other;
}
// Someone has waited too long: a more insistent tune
inline const Note* beepLate() {
  static const Note late[] = {{2349, 100}, {0, 60}, {2349, 100}, {0, 60}, {2349, 100}, {0, 200}, {2349, 100}, {0, 60}, {2349, 100}, {0, 60}, {2349, 100}, {0, 0}};
  return late;
}
inline const Note* beepOk() {
  static const Note ok[] = {{1760, 60}, {0, 30}, {2349, 90}, {0, 0}};
  return ok;
}
inline const Note* beepError() {
  static const Note err[] = {{392, 300}, {0, 0}};
  return err;
}

// Plays a pattern without blocking: call `hz(now)` every loop and drive the buzzer with the result.
class Tune {
 public:
  void play(const Note* p, uint32_t nowMs) { p_ = p; i_ = 0; since_ = nowMs; }
  void stop() { p_ = nullptr; }
  bool playing() const { return p_ != nullptr; }
  // Frequency to play now (0 = silent). Advances through the pattern and ends it when done.
  uint16_t hz(uint32_t nowMs) {
    while (p_) {
      const Note& n = p_[i_];
      if (n.hz == 0 && n.ms == 0) { p_ = nullptr; break; }
      if (nowMs - since_ < n.ms) return n.hz;
      since_ += n.ms;
      i_++;
    }
    return 0;
  }

 private:
  const Note* p_ = nullptr;
  int i_ = 0;
  uint32_t since_ = 0;
};

// ---------- Button ----------
enum Press : uint8_t { PRESS_NONE = 0, PRESS_SHORT, PRESS_LONG };

// Debounced push button. A short press is reported on release; a long press is reported as soon
// as it has been held long enough (so the person knows to let go), and the release is then ignored.
class Button {
 public:
  explicit Button(uint32_t longMs = 800, uint32_t debounceMs = 30) : long_(longMs), debounce_(debounceMs) {}
  Press update(bool down, uint32_t nowMs) {
    if (down != raw_) { raw_ = down; rawSince_ = nowMs; }
    if (nowMs - rawSince_ < debounce_) return PRESS_NONE;
    if (down && !stable_) { stable_ = true; downAt_ = nowMs; longSent_ = false; return PRESS_NONE; }
    if (down && stable_ && !longSent_ && nowMs - downAt_ >= long_) { longSent_ = true; return PRESS_LONG; }
    if (!down && stable_) { stable_ = false; return longSent_ ? PRESS_NONE : PRESS_SHORT; }
    return PRESS_NONE;
  }

 private:
  uint32_t long_, debounce_;
  bool raw_ = false, stable_ = false, longSent_ = false;
  uint32_t rawSince_ = 0, downAt_ = 0;
};

// ---------- Network timing ----------
// How often to ask the server: often while the café is open, rarely while it's closed.
inline uint32_t pollIntervalMs(bool open) { return open ? 3000 : 60000; }
// Retry delay after failures: 1 s, 2 s, 4 s … up to 30 s.
inline uint32_t backoffMs(int failures) {
  if (failures < 0) failures = 0;
  if (failures > 5) failures = 5;
  const uint32_t ms = 1000u << failures;
  return ms > 30000 ? 30000 : ms;
}

}  // namespace hub
