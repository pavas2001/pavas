// Pixberry Signal Hub firmware: the LED sign at the counter (ESP32 + MAX7219 LED matrix + buzzer + button).
//
// What it does:
//   • Every 3 s it asks the Pixberry server for the open table requests (POST /api/device/board).
//     That's the same list as the counter screen, so cubes and QR requests both show up.
//   • The sign shows them one after another, oldest first: "T4 WATER 2m". Late requests are shown
//     inverted (lit background). Once a waiter taps "On my way", it shows "T4 WATER > PRIYA".
//   • A new request plays a short tune (a different one for each type) and jumps to the front.
//     While anything is late and unanswered, a more insistent tune repeats every minute.
//   • Button: a short press shows the next request and holds it there for a few seconds.
//     Hold it for about 1 s to mark the request on the sign done (POST /api/device/requests/:id/done).
//   • All network calls run in their own task, so the sign keeps moving while Wi-Fi is slow.
//
// Set it up once over USB serial (115200 baud): type `help`.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <MD_MAX72xx.h>
#include <MD_Parola.h>
#include <Preferences.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#include "ca_cert.h"
#include "config.h"

using namespace hub;

// ---------------- Settings (stored in flash) ----------------
struct Settings {
  String ssid, pass, url, key;
  uint8_t bright = MATRIX_BRIGHTNESS;
  bool mute = false;
} cfg;
Preferences prefs;

void loadSettings() {
  prefs.begin("hub", true);
  cfg.ssid = prefs.getString("ssid", "");
  cfg.pass = prefs.getString("pass", "");
  cfg.url = prefs.getString("url", "");
  cfg.key = prefs.getString("key", "");
  cfg.bright = prefs.getUChar("bright", MATRIX_BRIGHTNESS);
  cfg.mute = prefs.getBool("mute", false);
  prefs.end();
}
void saveString(const char* k, const String& v) { prefs.begin("hub", false); prefs.putString(k, v); prefs.end(); }
bool configured() { return cfg.ssid.length() && cfg.url.length() && cfg.key.length(); }

// ---------------- Hardware ----------------
MD_Parola sign(MATRIX_HARDWARE, PIN_MATRIX_DIN, PIN_MATRIX_CLK, PIN_MATRIX_CS, MATRIX_MODULES);
Button button(LONG_PRESS_MS);
Tune tune;

void play(const Note* p) { if (!cfg.mute) tune.play(p, millis()); }
void driveBuzzer() {
  static uint16_t last = 0;
  const uint16_t hz = tune.hz(millis());
  if (hz == last) return;
  last = hz;
  if (hz) tone(PIN_BUZZER, hz);
  else noTone(PIN_BUZZER);
}

// ---------------- Shared state between the main loop and the network task ----------------
enum NetStatus : uint8_t { NET_SETUP, NET_CONNECTING, NET_OK, NET_NO_WIFI, NET_NO_SERVER, NET_BAD_KEY, NET_NOT_HUB };

portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
struct Shared {
  Req reqs[MAX_REQS];
  int n = 0;
  uint32_t fetchedAt = 0;  // millis() when `reqs` arrived (ages keep counting from here)
  bool open = true;
  bool chime = true;       // the counter chime setting from the staff app
  NetStatus status = NET_SETUP;
  int32_t pendingDone = 0; // request to mark done (0 = none)
  int32_t hiddenId = 0;    // done locally; keep it off the sign until the server agrees
  bool wantPoll = true;
  // Events for the main loop (set by the network task, cleared by the main loop)
  int32_t newId = 0;
  char newType[8] = "";
  bool lateEvent = false;
  bool doneFailed = false;
} sh;
TaskHandle_t netTask = nullptr;
void wakeNet() { if (netTask) xTaskNotifyGive(netTask); }

// ---------------- Network ----------------
bool ensureWifi(uint32_t timeoutMs = 15000) {
  if (WiFi.status() == WL_CONNECTED) return true;
  if (!cfg.ssid.length()) return false;
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // mains powered: stay responsive
  WiFi.begin(cfg.ssid.c_str(), cfg.pass.c_str());
  const uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < timeoutMs) vTaskDelay(pdMS_TO_TICKS(200));
  return WiFi.status() == WL_CONNECTED;
}

// POST {path} with the device key. Returns the HTTP status (or a negative error) and fills `out`.
int post(const String& path, JsonDocument& out) {
  if (!ensureWifi()) return -100;
  String url = cfg.url;
  if (url.endsWith("/")) url.remove(url.length() - 1);
  url += path;
  JsonDocument body;
  body["firmware"] = FIRMWARE_VERSION;
  body["rssi"] = WiFi.RSSI();
  String payload;
  serializeJson(body, payload);

  HTTPClient http;
  WiFiClientSecure tls;
  WiFiClient plain;
  bool ok;
  if (url.startsWith("https://")) { tls.setCACert(ROOT_CA_PEM); ok = http.begin(tls, url); }
  else ok = http.begin(plain, url);  // plain http: only on a trusted local network
  if (!ok) return -101;
  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", cfg.key);
  const int code = http.POST(payload);
  out.clear();
  if (code > 0) {
    const String resp = http.getString();
    deserializeJson(out, resp);
  }
  http.end();
  return code;
}

void setStatus(NetStatus s) { portENTER_CRITICAL(&mux); sh.status = s; portEXIT_CRITICAL(&mux); }

SeenIds seen, seenLate;  // owned by the network task

// Copy the server's list into the shared state and work out what's new.
void applyBoard(JsonDocument& out) {
  static Req fresh[MAX_REQS];
  int n = 0;
  int32_t ids[MAX_REQS], lateIds[MAX_REQS];
  int nLate = 0;
  for (JsonObject r : out["requests"].as<JsonArray>()) {
    if (n >= MAX_REQS) break;
    Req& q = fresh[n];
    q = Req();
    q.id = r["id"] | 0;
    strlcpy(q.table, r["table"] | "?", sizeof(q.table));
    strlcpy(q.type, r["type"] | "other", sizeof(q.type));
    strlcpy(q.by, r["by"] | "", sizeof(q.by));
    q.ageS = r["age_s"] | 0;
    q.late = r["late"] | false;
    q.claimed = r["claimed"] | false;
    ids[n] = q.id;
    if (q.late && !q.claimed) lateIds[nLate++] = q.id;
    n++;
  }
  const int firstNew = seen.update(ids, n);
  const bool newLate = seenLate.update(lateIds, nLate) >= 0;

  portENTER_CRITICAL(&mux);
  memcpy(sh.reqs, fresh, sizeof(Req) * n);
  sh.n = n;
  sh.fetchedAt = millis();
  sh.open = out["open"] | true;
  sh.chime = out["chime"] | true;
  sh.status = NET_OK;
  if (sh.hiddenId) {  // the server no longer lists it: it's really done
    bool still = false;
    for (int i = 0; i < n; i++) if (sh.reqs[i].id == sh.hiddenId) still = true;
    if (!still) sh.hiddenId = 0;
  }
  if (firstNew >= 0) { sh.newId = fresh[firstNew].id; strlcpy(sh.newType, fresh[firstNew].type, sizeof(sh.newType)); }
  if (newLate) sh.lateEvent = true;
  portEXIT_CRITICAL(&mux);
}

void networkTask(void*) {
  uint32_t nextPoll = 0, retryAt = 0;
  int failures = 0;
  for (;;) {
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(250));
    if (!configured()) { setStatus(NET_SETUP); continue; }
    const uint32_t now = millis();

    portENTER_CRITICAL(&mux);
    const int32_t done = sh.pendingDone;
    const bool poll = sh.wantPoll || (int32_t)(now - nextPoll) >= 0;
    portEXIT_CRITICAL(&mux);

    // Marking done comes first, and is not held back by an earlier polling failure
    if (done) {
      JsonDocument out;
      const int code = post(String("/api/device/requests/") + done + "/done", out);
      portENTER_CRITICAL(&mux);
      if (sh.pendingDone == done) sh.pendingDone = 0;
      sh.wantPoll = true;
      if (code != 200 && code != 404) { sh.doneFailed = true; sh.hiddenId = 0; }  // 404: already gone
      portEXIT_CRITICAL(&mux);
      if (code != 200) Serial.printf("[net] done #%ld failed: %d %s\n", (long)done, code, (const char*)(out["error"] | ""));
      continue;
    }
    if (!poll || (failures && (int32_t)(now - retryAt) < 0)) continue;

    JsonDocument out;
    const int code = post("/api/device/board", out);
    portENTER_CRITICAL(&mux); sh.wantPoll = false; portEXIT_CRITICAL(&mux);
    if (code == 200) {
      failures = 0;
      applyBoard(out);
      nextPoll = millis() + pollIntervalMs(out["open"] | true);
    } else {
      failures++;
      retryAt = millis() + backoffMs(failures - 1);
      nextPoll = retryAt;
      if (code == 401) setStatus(NET_BAD_KEY);
      else if (code == 400) setStatus(NET_NOT_HUB);
      else setStatus(code == -100 ? NET_NO_WIFI : NET_NO_SERVER);
      if (code == 401 || code == 400) { nextPoll = millis() + 60000; retryAt = nextPoll; }  // not going to fix itself quickly
      Serial.printf("[net] board failed (%d) %s\n", code, (const char*)(out["error"] | ""));
    }
  }
}

// ---------------- Sign ----------------
char shown[48];            // text on the sign now (MD_Parola keeps a pointer to it)
int32_t shownId = 0;       // request on the sign now (0 = none)
int cursor = -1;           // index of the request last shown
int32_t pinnedId = 0;      // after a short press: stay on this request
uint32_t pinnedUntil = 0;
char flash[24] = "";       // one-off message (DONE, MUTED …) shown before anything else
bool interrupt = false;    // drop the current animation and pick again now
bool isBlank = false;      // the sign is dark

void showText(const char* text, bool invert, uint16_t pauseMs) {
  isBlank = false;
  strlcpy(shown, text, sizeof(shown));
  sign.setInvert(invert);
  // Fits: print it still, centred. Too long: scroll it through.
  const bool fits = sign.getTextColumns(shown) <= MATRIX_MODULES * 8;
  if (fits) sign.displayText(shown, PA_CENTER, SCROLL_SPEED_MS, pauseMs, PA_PRINT, PA_NO_EFFECT);
  else sign.displayText(shown, PA_LEFT, SCROLL_SPEED_MS, 400, PA_SCROLL_LEFT, PA_SCROLL_LEFT);
  sign.displayReset();
}
void blank() {
  shownId = 0;
  if (isBlank) return;  // already dark: don't rewrite the matrix every loop
  isBlank = true; shown[0] = 0; sign.setInvert(false); sign.displayClear();
}

const char* statusText(NetStatus s) {
  switch (s) {
    case NET_SETUP: return "SET UP";
    case NET_CONNECTING: return "...";
    case NET_NO_WIFI: return "NO WIFI";
    case NET_NO_SERVER: return "NO SERVER";
    case NET_BAD_KEY: return "BAD KEY";
    case NET_NOT_HUB: return "NOT A HUB KEY";
    default: return "";
  }
}

// Pick what goes on the sign next. Called when the last animation has finished (or on an interrupt).
void nextOnSign() {
  const uint32_t now = millis();
  if (flash[0]) { showText(flash, false, 1500); flash[0] = 0; shownId = 0; return; }

  Req list[MAX_REQS];
  int n = 0;
  portENTER_CRITICAL(&mux);
  const NetStatus st = sh.status;
  const bool open = sh.open;
  const uint32_t extra = (now - sh.fetchedAt) / 1000;
  for (int i = 0; i < sh.n; i++) if (sh.reqs[i].id != sh.hiddenId) list[n++] = sh.reqs[i];
  portEXIT_CRITICAL(&mux);

  // A connection problem only takes over the sign when there's nothing older to show
  if (st != NET_OK && (n == 0 || st == NET_BAD_KEY || st == NET_NOT_HUB || st == NET_SETUP)) {
    showText(statusText(st), false, 3000); shownId = 0; return;
  }
  if (!open || n == 0) { blank(); return; }

  int idx = -1;
  if (pinnedId && (int32_t)(pinnedUntil - now) > 0)
    for (int i = 0; i < n; i++) if (list[i].id == pinnedId) idx = i;
  if (idx < 0) { pinnedId = 0; idx = (cursor + 1) % n; }
  cursor = idx;
  char text[48];
  formatReq(text, sizeof(text), list[idx], extra);
  showText(text, list[idx].late && !list[idx].claimed, SHOW_MS);
  shownId = list[idx].id;
}

// Index of a request id in the visible list, or -1
int visibleIndex(int32_t id) {
  int idx = -1, k = 0;
  portENTER_CRITICAL(&mux);
  for (int i = 0; i < sh.n; i++) {
    if (sh.reqs[i].id == sh.hiddenId) continue;
    if (sh.reqs[i].id == id) idx = k;
    k++;
  }
  portEXIT_CRITICAL(&mux);
  return idx;
}

void onButton(Press p) {
  if (p == PRESS_SHORT) {
    // Next request, and hold it on the sign for a while
    int n = 0;
    portENTER_CRITICAL(&mux);
    for (int i = 0; i < sh.n; i++) if (sh.reqs[i].id != sh.hiddenId) n++;
    portEXIT_CRITICAL(&mux);
    if (!n) {
      if (WiFi.status() == WL_CONNECTED) snprintf(flash, sizeof(flash), "OK %ddBm", WiFi.RSSI());
      else strlcpy(flash, "NO WIFI", sizeof(flash));
    } else {
      pinnedId = -1;  // "pin whatever comes next"
      pinnedUntil = millis() + PINNED_MS;
      // nextOnSign() advances the cursor; then pin the one it picked
    }
    interrupt = true;
  } else if (p == PRESS_LONG) {
    if (!shownId) return;
    const int32_t id = shownId;
    char table[12] = "";
    portENTER_CRITICAL(&mux);
    const bool busy = sh.pendingDone != 0;  // the last one hasn't been sent yet
    if (!busy) {
      for (int i = 0; i < sh.n; i++) if (sh.reqs[i].id == id) asciiCopy(table, sizeof(table), sh.reqs[i].table, true);
      sh.pendingDone = id;
      sh.hiddenId = id;
    }
    portEXIT_CRITICAL(&mux);
    if (busy) { strlcpy(flash, "WAIT", sizeof(flash)); interrupt = true; return; }
    snprintf(flash, sizeof(flash), "DONE %s", table);
    pinnedId = 0;
    play(beepOk());
    interrupt = true;
    wakeNet();
  }
}

// ---------------- Serial console ----------------
void printHelp() {
  Serial.println(F(
    "Pixberry Signal Hub " FIRMWARE_VERSION "\n"
    "  wifi <ssid> <password>   Wi-Fi network (password may contain spaces)\n"
    "  server <url>             Pixberry address, e.g. https://pos.mycafe.in\n"
    "  key <device key>         Key from the staff app (Cubes > Pair a counter hub)\n"
    "  bright <0-15>            LED brightness\n"
    "  mute on|off              Silence the buzzer on this hub\n"
    "  status                   Settings, connection and the requests on the sign\n"
    "  test                     Light every LED, then play each request tune\n"
    "  reboot | forget          Restart | erase all settings"));
}
void printStatus() {
  Serial.printf("Wi-Fi: %s (%s, %d dBm)\n", cfg.ssid.length() ? cfg.ssid.c_str() : "not set",
                WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "not connected", WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0);
  Serial.printf("Server: %s\nKey: %s\nBrightness: %u  Buzzer: %s\n", cfg.url.length() ? cfg.url.c_str() : "not set", cfg.key.length() ? "set" : "not set", cfg.bright, cfg.mute ? "muted" : "on");
  portENTER_CRITICAL(&mux);
  const NetStatus st = sh.status;
  const bool open = sh.open, chime = sh.chime;
  const int n = sh.n;
  Req list[MAX_REQS];
  memcpy(list, sh.reqs, sizeof(Req) * n);
  const uint32_t extra = (millis() - sh.fetchedAt) / 1000;
  portEXIT_CRITICAL(&mux);
  Serial.printf("Server status: %s  Café: %s  Counter chime: %s\n", st == NET_OK ? "ok" : statusText(st), open ? "open" : "closed", chime ? "on" : "off");
  Serial.printf("Open requests: %d\n", n);
  for (int i = 0; i < n; i++) {
    char t[48];
    formatReq(t, sizeof(t), list[i], extra);
    Serial.printf("  #%ld  %s%s\n", (long)list[i].id, t, list[i].late ? "  (late)" : "");
  }
}

String line;
void handleCommand(String cmd) {
  cmd.trim();
  const int sp = cmd.indexOf(' ');
  const String op = sp < 0 ? cmd : cmd.substring(0, sp);
  String arg = sp < 0 ? "" : cmd.substring(sp + 1);
  arg.trim();
  if (op == "help" || op == "") printHelp();
  else if (op == "wifi") {
    const int s2 = arg.indexOf(' ');
    cfg.ssid = s2 < 0 ? arg : arg.substring(0, s2);
    cfg.pass = s2 < 0 ? "" : arg.substring(s2 + 1);
    saveString("ssid", cfg.ssid); saveString("pass", cfg.pass);
    WiFi.disconnect(); Serial.println("Wi-Fi saved.");
    portENTER_CRITICAL(&mux); sh.wantPoll = true; sh.status = NET_CONNECTING; portEXIT_CRITICAL(&mux); wakeNet();
  } else if (op == "server") {
    if (!arg.startsWith("http://") && !arg.startsWith("https://")) { Serial.println("Address must start with https:// (or http:// on a local network)."); return; }
    cfg.url = arg; saveString("url", arg); Serial.println("Server saved.");
    portENTER_CRITICAL(&mux); sh.wantPoll = true; sh.status = NET_CONNECTING; portEXIT_CRITICAL(&mux); wakeNet();
  } else if (op == "key") {
    if (!arg.startsWith("pbd_")) { Serial.println("That doesn't look like a device key (it starts with pbd_)."); return; }
    cfg.key = arg; saveString("key", arg); Serial.println("Key saved.");
    portENTER_CRITICAL(&mux); sh.wantPoll = true; sh.status = NET_CONNECTING; portEXIT_CRITICAL(&mux); wakeNet();
  } else if (op == "bright") {
    const int b = arg.toInt();
    if (arg.length() == 0 || b < 0 || b > 15) { Serial.println("Use: bright 0-15"); return; }
    cfg.bright = b; sign.setIntensity(b);
    prefs.begin("hub", false); prefs.putUChar("bright", b); prefs.end();
    Serial.printf("Brightness %d saved.\n", b);
  } else if (op == "mute") {
    if (arg != "on" && arg != "off") { Serial.println("Use: mute on|off"); return; }
    cfg.mute = arg == "on"; if (cfg.mute) tune.stop();
    prefs.begin("hub", false); prefs.putBool("mute", cfg.mute); prefs.end();
    strlcpy(flash, cfg.mute ? "MUTED" : "SOUND ON", sizeof(flash)); interrupt = true;
    Serial.println(cfg.mute ? "Buzzer muted." : "Buzzer on.");
  } else if (op == "status") printStatus();
  else if (op == "test") {
    Serial.println("All LEDs on for 2 s, then each tune: service, bill, water, order, to go, help, late.");
    MD_MAX72XX* mx = sign.getGraphicObject();
    sign.displayClear();
    mx->clear();
    for (uint16_t c = 0; c < mx->getColumnCount(); c++) mx->setColumn(c, 0xff);
    delay(2000);
    mx->clear();
    const char* types[] = {"waiter", "bill", "water", "order", "togo", "other"};
    const bool wasMuted = cfg.mute;
    cfg.mute = false;
    for (int i = 0; i <= 6; i++) {
      tune.play(i < 6 ? beepFor(types[i]) : beepLate(), millis());
      while (tune.playing()) { driveBuzzer(); delay(2); }
      driveBuzzer();
      delay(400);
    }
    cfg.mute = wasMuted;
    interrupt = true;
  } else if (op == "reboot") ESP.restart();
  else if (op == "forget") { prefs.begin("hub", false); prefs.clear(); prefs.end(); Serial.println("Settings erased."); ESP.restart(); }
  else Serial.println("Unknown command. Type help.");
}
void readSerial() {
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') { if (line.length()) handleCommand(line); line = ""; }
    else if (line.length() < 200) line += c;
  }
}

// ---------------- Main loop ----------------
void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_STATUS_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  loadSettings();

  sign.begin();
  sign.setIntensity(cfg.bright);
  sign.displayClear();
  strlcpy(flash, "PIXBERRY", sizeof(flash));

  xTaskCreate(networkTask, "net", 10240, nullptr, 1, &netTask);
  delay(300);
  printHelp();
  if (!configured()) Serial.println("\nNot set up yet: run wifi, server and key.");
  else { portENTER_CRITICAL(&mux); sh.status = NET_CONNECTING; portEXIT_CRITICAL(&mux); }
}

void loop() {
  static uint32_t lastRemind = 0;
  readSerial();
  const uint32_t now = millis();

  const Press p = button.update(digitalRead(PIN_BUTTON) == LOW, now);
  if (p) onButton(p);

  // Events from the network task
  int32_t newId = 0;
  char newType[8] = "";
  bool late = false, failed = false, anyLate = false, chime = true;
  NetStatus st;
  portENTER_CRITICAL(&mux);
  newId = sh.newId; sh.newId = 0;
  memcpy(newType, sh.newType, sizeof(newType));
  late = sh.lateEvent; sh.lateEvent = false;
  failed = sh.doneFailed; sh.doneFailed = false;
  chime = sh.chime;
  st = sh.status;
  for (int i = 0; i < sh.n; i++) if (sh.reqs[i].late && !sh.reqs[i].claimed && sh.reqs[i].id != sh.hiddenId) anyLate = true;
  portEXIT_CRITICAL(&mux);

  if (newId) {
    if (chime) play(beepFor(newType));
    // Jump to the new request: put the cursor just before it
    const int idx = visibleIndex(newId);
    if (idx >= 0) { cursor = idx - 1; pinnedId = 0; interrupt = true; }
  } else if (late || (anyLate && now - lastRemind >= LATE_REMIND_MS)) {
    if (chime && !tune.playing()) play(beepLate());
    lastRemind = now;
  }
  if (late) lastRemind = now;
  if (failed) { play(beepError()); strlcpy(flash, "NOT SENT", sizeof(flash)); interrupt = true; }

  digitalWrite(PIN_STATUS_LED, st == NET_OK ? HIGH : LOW);
  driveBuzzer();

  if (interrupt || sign.displayAnimate()) {
    interrupt = false;
    const bool pinNext = pinnedId == -1;
    nextOnSign();
    if (pinNext) pinnedId = shownId;  // the short press pinned the request it just moved to
  }
  delay(1);
}
