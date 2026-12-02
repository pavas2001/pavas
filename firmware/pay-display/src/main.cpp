// Pixberry Pay Display firmware (ESP32 + 240 x 320 TFT).
//
// A small screen at the café counter that shows a UPI QR code:
//   • Idle: the café's plain UPI QR (no amount), like a printed "scan to pay" stand.
//   • Bill: as soon as the cashier bills an order (or presses "Send to pay display" in the POS), a QR with the
//     exact amount and bill number filled in, so the guest just scans and approves.
//   • Paid: a big green tick for a few seconds once the payment is recorded in Pixberry, then back to idle.
//
// The Pixberry server builds the QR and sends its grid of squares, so there is no QR library here.
// The display long-polls GET /api/device/pay: the server answers as soon as something changes (or after 25 s).
// If the server can't be reached for a minute, a bill's QR is swapped for the plain one, because the amount
// on it might be out of date.
//
// Set it up once over USB serial (115200 baud): type `help`.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <PayLogic.h>
#include <Preferences.h>
#include <TFT_eSPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#include "ca_cert.h"
#include "config.h"

using namespace pay;

// ---------------- Settings (stored in flash) ----------------
struct Settings {
  String ssid, pass, url, key;
} cfg;
Preferences prefs;

void loadSettings() {
  prefs.begin("paydisp", true);
  cfg.ssid = prefs.getString("ssid", "");
  cfg.pass = prefs.getString("pass", "");
  cfg.url = prefs.getString("url", "");
  cfg.key = prefs.getString("key", "");
  prefs.end();
}
void saveString(const char* k, const String& v) { prefs.begin("paydisp", false); prefs.putString(k, v); prefs.end(); }
bool configured() { return cfg.ssid.length() && cfg.url.length() && cfg.key.length(); }

// ---------------- What the server asked us to show ----------------
struct View {
  Screen screen = SCREEN_NONE;
  String v, cafe, title, subtitle, amount, message;
  int qrSize = 0;
  bool hasQr = false;
  uint8_t qr[MAX_QR_BYTES];
};

bool parseView(JsonDocument& d, View& out) {
  out.screen = screenFromName(d["screen"] | "");
  if (out.screen == SCREEN_NONE) return false;
  out.v = (const char*)(d["v"] | "");
  out.cafe = (const char*)(d["cafe"] | "");
  out.title = (const char*)(d["title"] | "");
  out.subtitle = (const char*)(d["subtitle"] | "");
  out.amount = (const char*)(d["amount_text"] | "");
  out.message = (const char*)(d["message"] | "");
  out.hasQr = false;
  JsonObject q = d["qr"];
  if (!q.isNull()) {
    out.qrSize = q["size"] | 0;
    out.hasQr = decodeQr(q["bits"] | "", out.qrSize, out.qr, sizeof(out.qr));
    if (!out.hasQr) return false;  // a broken QR must never be shown
  }
  return true;
}

// ---------------- Shared between the network task and the main loop ----------------
enum NetStatus : uint8_t { NET_STARTING, NET_NO_WIFI, NET_OK, NET_ERROR, NET_BAD_KEY };
SemaphoreHandle_t lock;
struct Shared {
  View latest;              // newest state from the server
  bool fresh = false;       // `latest` not drawn yet
  NetStatus status = NET_STARTING;
  int failures = 0;         // failed requests in a row
  uint32_t lastOkMs = 0;
  int lastCode = 0;
} sh;

// ---------------- Network ----------------
bool ensureWifi(uint32_t timeoutMs = 15000) {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // mains powered: stay responsive
  WiFi.begin(cfg.ssid.c_str(), cfg.pass.c_str());
  const uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < timeoutMs) vTaskDelay(pdMS_TO_TICKS(200));
  return WiFi.status() == WL_CONNECTED;
}

// One long-poll. Returns the HTTP status (or a negative error) and fills `out` on 200.
int poll(const String& knownV, View& out) {
  if (!ensureWifi()) return -100;
  String url = cfg.url;
  if (url.endsWith("/")) url.remove(url.length() - 1);
  url += "/api/device/pay?wait=" + String(POLL_WAIT_S) + "&v=" + knownV + "&fw=" FIRMWARE_VERSION "&rssi=" + String(WiFi.RSSI());

  HTTPClient http;
  WiFiClientSecure tls;
  WiFiClient plain;
  bool ok;
  if (url.startsWith("https://")) { tls.setCACert(ROOT_CA_PEM); ok = http.begin(tls, url); }
  else ok = http.begin(plain, url);  // plain http: only on a trusted local network
  if (!ok) return -101;
  http.setConnectTimeout(10000);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("X-Device-Key", cfg.key);
  int code = http.GET();
  if (code == 200) {
    const String body = http.getString();
    JsonDocument doc;
    if (deserializeJson(doc, body)) code = -102;
    else if (!parseView(doc, out)) code = -103;
  }
  http.end();
  return code;
}

void networkTask(void*) {
  String knownV;
  static View v;  // static: keeps the QR buffer off this task's stack
  for (;;) {
    const int code = poll(knownV, v);
    xSemaphoreTake(lock, portMAX_DELAY);
    sh.lastCode = code;
    if (code == 200) {
      const bool recovered = sh.failures > 0;
      sh.failures = 0;
      sh.status = NET_OK;
      sh.lastOkMs = millis();
      if (v.v != knownV || recovered || sh.latest.screen == SCREEN_NONE) { sh.latest = v; sh.fresh = true; }
    } else {
      sh.failures++;
      sh.status = code == 401 ? NET_BAD_KEY : code == -100 ? NET_NO_WIFI : NET_ERROR;
    }
    const int failures = sh.failures;
    xSemaphoreGive(lock);
    if (code == 200) knownV = v.v;
    else {
      knownV = "";  // after a failure, ask for the current state straight away instead of waiting on a version
      Serial.printf("Server request failed (%d). Retrying in %u s.\n", code, (unsigned)(retryDelayMs(failures) / 1000));
      vTaskDelay(pdMS_TO_TICKS(retryDelayMs(failures)));
    }
  }
}

// ---------------- Drawing ----------------
TFT_eSPI tft;
int W, H;
const int HEADER_H = 30, FOOTER_H = 74, BANNER_H = 22;
uint16_t C_BRAND, C_GREEN, C_RED, C_GREY;

// Draw one line centred at y, cut short with "..." if it doesn't fit.
void line(const String& s, int y, const GFXfont* font, uint16_t fg) {
  tft.setFreeFont(font);
  tft.setTextColor(fg);
  tft.setTextDatum(MC_DATUM);
  String t = s;
  if (tft.textWidth(t) > W - 12) {
    while (t.length() > 1 && tft.textWidth(t + "...") > W - 12) t.remove(t.length() - 1);
    t += "...";
  }
  tft.drawString(t, W / 2, y);
}

// Word-wrapped paragraph, centred. Returns the y after the last line.
int paragraph(const String& s, int y, const GFXfont* font, uint16_t fg, int lineH) {
  tft.setFreeFont(font);
  String cur, rest = s + " ";
  while (rest.length()) {
    const int sp = rest.indexOf(' ');
    const String word = rest.substring(0, sp);
    rest = rest.substring(sp + 1);
    String tryLine = cur;
    if (tryLine.length()) tryLine += ' ';
    tryLine += word;
    if (cur.length() && tft.textWidth(tryLine) > W - 16) { line(cur, y, font, fg); y += lineH; cur = word; }
    else cur = tryLine;
  }
  if (cur.length()) { line(cur, y, font, fg); y += lineH; }
  return y;
}

void header(const String& cafe) {
  tft.fillRect(0, 0, W, HEADER_H, C_BRAND);
  line(cafe, HEADER_H / 2, &FreeSansBold9pt7b, TFT_WHITE);
}

// The QR, centred in the box, black squares on white with a 2-module quiet zone. Runs of dark modules in a
// row are drawn as one rectangle, which is much faster than one per module.
void drawQr(const View& v, int top, int bottom) {
  const QrLayout l = qrLayout(v.qrSize, 0, top, W, bottom - top, 2);
  tft.fillRect(l.x, l.y, l.side, l.side, TFT_WHITE);
  const int ox = l.x + 2 * l.px, oy = l.y + 2 * l.px;
  for (int y = 0; y < v.qrSize; y++) {
    int x = 0;
    while (x < v.qrSize) {
      if (!moduleAt(v.qr, v.qrSize, x, y)) { x++; continue; }
      const int start = x;
      while (x < v.qrSize && moduleAt(v.qr, v.qrSize, x, y)) x++;
      tft.fillRect(ox + start * l.px, oy + y * l.px, (x - start) * l.px, l.px, TFT_BLACK);
    }
  }
}

void drawTick(int cx, int cy, int r) {
  tft.fillSmoothCircle(cx, cy, r, TFT_WHITE, C_GREEN);
  const float w = r / 5.0f;
  tft.drawWideLine(cx - r * 0.45f, cy + r * 0.02f, cx - r * 0.12f, cy + r * 0.35f, w, C_GREEN, TFT_WHITE);
  tft.drawWideLine(cx - r * 0.12f, cy + r * 0.35f, cx + r * 0.48f, cy - r * 0.32f, w, C_GREEN, TFT_WHITE);
}

void drawView(const View& v) {
  tft.fillScreen(TFT_WHITE);
  switch (v.screen) {
    case SCREEN_BILL:
      header(v.cafe);
      drawQr(v, HEADER_H + 2, H - FOOTER_H);
      line(v.amount, H - FOOTER_H + 24, &FreeSansBold18pt7b, TFT_BLACK);
      {
        String sub = v.title;
        if (v.subtitle.length()) sub += String(" - ") + v.subtitle;
        line(sub, H - 16, &FreeSans9pt7b, C_GREY);
      }
      break;
    case SCREEN_IDLE:
      header(v.cafe);
      if (v.hasQr) {
        drawQr(v, HEADER_H + 2, H - FOOTER_H);
        line(v.title, H - FOOTER_H + 24, &FreeSansBold12pt7b, TFT_BLACK);
        line(v.subtitle, H - 16, &FreeSans9pt7b, C_GREY);
      } else {
        paragraph(v.title, H / 2 - 10, &FreeSansBold18pt7b, C_BRAND, 34);
      }
      break;
    case SCREEN_PAID:
      tft.fillScreen(C_GREEN);
      drawTick(W / 2, H / 2 - 50, 62);
      line("PAID", H / 2 + 46, &FreeSansBold24pt7b, TFT_WHITE);
      line("Thank you!", H / 2 + 88, &FreeSans12pt7b, TFT_WHITE);
      line(v.subtitle, H - 18, &FreeSans9pt7b, TFT_WHITE);
      break;
    case SCREEN_SETUP:
    default:
      header(v.cafe.length() ? v.cafe : String("Pixberry Pay"));
      line("Not set up yet", 80, &FreeSansBold12pt7b, TFT_BLACK);
      paragraph(v.message, 130, &FreeSans9pt7b, C_GREY, 22);
      break;
  }
#ifdef PIN_LED_GREEN
  digitalWrite(PIN_LED_GREEN, v.screen == SCREEN_PAID ? LED_ON : !LED_ON);
#endif
}

void drawBanner(const String& text) {
  tft.fillRect(0, H - BANNER_H, W, BANNER_H, C_RED);
  line(text, H - BANNER_H / 2, &FreeSans9pt7b, TFT_WHITE);
}

void drawMessage(const String& title, const String& body) {
  tft.fillScreen(TFT_WHITE);
  header("Pixberry Pay Display");
  line(title, 90, &FreeSansBold12pt7b, TFT_BLACK);
  paragraph(body, 140, &FreeSans9pt7b, C_GREY, 22);
  line("v" FIRMWARE_VERSION, H - 14, &FreeSans9pt7b, C_GREY);
}

void drawInfo() {
  xSemaphoreTake(lock, portMAX_DELAY);
  const int code = sh.lastCode, fails = sh.failures;
  const uint32_t lastOk = sh.lastOkMs, ago = lastOk ? (millis() - lastOk) / 1000 : 0;
  const String showing = sh.latest.screen == SCREEN_NONE ? String("-") : sh.latest.title;
  xSemaphoreGive(lock);
  tft.fillScreen(TFT_WHITE);
  header("Device info");
  tft.setTextFont(2);
  tft.setTextColor(TFT_BLACK, TFT_WHITE);
  tft.setTextDatum(TL_DATUM);
  int y = HEADER_H + 10;
  auto row = [&](const String& k, const String& v) { tft.drawString(k, 8, y); tft.drawString(v.substring(0, 26), 82, y); y += 20; };
  row("Wi-Fi", cfg.ssid.length() ? cfg.ssid : String("not set"));
  row("IP", WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : String("not connected"));
  row("Signal", WiFi.status() == WL_CONNECTED ? String(String(WiFi.RSSI()) + " dBm") : String("-"));
  row("Server", cfg.url.length() ? cfg.url.substring(cfg.url.indexOf("//") + 2) : String("not set"));
  row("Key", cfg.key.length() ? String(cfg.key.substring(0, 8) + "...") : String("not set"));
  row("Last reply", fails ? String(String(code) + "  (" + String(fails) + " failed)") : String(code));
  row("Updated", lastOk ? String(String(ago) + " s ago") : String("never"));
  row("Showing", showing);
  row("Free RAM", String(ESP.getFreeHeap() / 1024) + " KB");
  row("Firmware", FIRMWARE_VERSION);
}

// ---------------- Serial setup ----------------
void printHelp() {
  Serial.println(F(
    "Pixberry Pay Display " FIRMWARE_VERSION "\n"
    "  wifi <ssid> <password>   Wi-Fi network (password may contain spaces)\n"
    "  server <url>             Pixberry address, e.g. https://pos.mycafe.in\n"
    "  key <device key>         Key from the staff app (Cubes > Pair a new device > Pay display)\n"
    "  status                   Show settings and connection\n"
    "  reboot | forget          Restart | erase all settings\n"
    "The display restarts after each change."));
}
void printStatus() {
  xSemaphoreTake(lock, portMAX_DELAY);
  const int code = sh.lastCode, fails = sh.failures;
  const String showing = sh.latest.title;
  xSemaphoreGive(lock);
  Serial.printf("Wi-Fi: %s (%s)\n", cfg.ssid.length() ? cfg.ssid.c_str() : "not set", WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "not connected");
  Serial.printf("Server: %s\nKey: %s\n", cfg.url.length() ? cfg.url.c_str() : "not set", cfg.key.length() ? "set" : "not set");
  Serial.printf("Last reply: %d  Failed in a row: %d  Showing: %s\n", code, fails, showing.c_str());
}

void handleCommand(String cmd) {
  cmd.trim();
  const int sp = cmd.indexOf(' ');
  const String op = sp < 0 ? cmd : cmd.substring(0, sp);
  String arg = sp < 0 ? "" : cmd.substring(sp + 1);
  arg.trim();
  if (op == "help" || op == "") printHelp();
  else if (op == "wifi") {
    const int s2 = arg.indexOf(' ');
    if (!arg.length()) { Serial.println("Use: wifi <ssid> <password>"); return; }
    saveString("ssid", s2 < 0 ? arg : arg.substring(0, s2));
    saveString("pass", s2 < 0 ? "" : arg.substring(s2 + 1));
    Serial.println("Wi-Fi saved. Restarting..."); delay(200); ESP.restart();
  } else if (op == "server") {
    if (!arg.startsWith("http://") && !arg.startsWith("https://")) { Serial.println("Address must start with https:// (or http:// on a local network)."); return; }
    saveString("url", arg); Serial.println("Server saved. Restarting..."); delay(200); ESP.restart();
  } else if (op == "key") {
    if (!arg.startsWith("pbd_")) { Serial.println("That doesn't look like a device key (it starts with pbd_)."); return; }
    saveString("key", arg); Serial.println("Key saved. Restarting..."); delay(200); ESP.restart();
  } else if (op == "status") printStatus();
  else if (op == "reboot") ESP.restart();
  else if (op == "forget") { prefs.begin("paydisp", false); prefs.clear(); prefs.end(); Serial.println("Settings erased."); delay(200); ESP.restart(); }
  else Serial.println("Unknown command. Type help.");
}
void readSerial() {
  static String buf;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') { if (buf.length()) handleCommand(buf); buf = ""; }
    else if (buf.length() < 200) buf += c;
  }
}

// ---------------- Main ----------------
View shown;        // the server state currently on screen
View idleCache;    // last plain-QR screen, shown instead of a stale bill when offline
String drawnSig;   // what's on the screen now, to redraw only on change
uint32_t infoUntil = 0;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
#ifdef BOARD_CYD
  for (int p : {PIN_LED_RED, PIN_LED_GREEN, PIN_LED_BLUE}) { pinMode(p, OUTPUT); digitalWrite(p, !LED_ON); }
#endif
  tft.init();
  tft.setRotation(SCREEN_ROTATION);
  W = tft.width(); H = tft.height();
  C_BRAND = tft.color565(0x6b, 0x2f, 0xa0);
  C_GREEN = tft.color565(0x1f, 0x9d, 0x55);
  C_RED = tft.color565(0xc6, 0x28, 0x28);
  C_GREY = tft.color565(0x55, 0x55, 0x55);

  loadSettings();
  lock = xSemaphoreCreateMutex();
  printHelp();
  if (!configured()) {
    drawMessage("Set me up", "Connect USB, open a serial console at 115200 baud and type help. You need Wi-Fi, the Pixberry address and this display's key.");
    drawnSig = "setup";
    return;  // nothing to poll until it's set up
  }
  drawMessage("Connecting...", String("Wi-Fi: ") + cfg.ssid);
  drawnSig = "connecting";
  xTaskCreate(networkTask, "net", 12288, nullptr, 1, nullptr);
}

void loop() {
  readSerial();
  if (!configured()) { delay(50); return; }

  // BOOT button: device info for a few seconds
  static bool lastBtn = HIGH;
  const bool btn = digitalRead(PIN_BUTTON);
  if (lastBtn == HIGH && btn == LOW) { drawInfo(); infoUntil = millis() + INFO_SCREEN_MS; drawnSig = "info"; }
  lastBtn = btn;
  if (infoUntil && (int32_t)(millis() - infoUntil) < 0) { delay(30); return; }
  infoUntil = 0;

  xSemaphoreTake(lock, portMAX_DELAY);
  if (sh.fresh) {
    shown = sh.latest;
    sh.fresh = false;
    if (shown.screen == SCREEN_IDLE && shown.hasQr) idleCache = shown;
  }
  const NetStatus status = sh.status;
  const int failures = sh.failures;
  const uint32_t offlineMs = millis() - sh.lastOkMs;
  xSemaphoreGive(lock);

  // Work out what should be on the screen
  String banner;
  if (status == NET_BAD_KEY) banner = "Key not accepted - pair again";
  else if (failures >= OFFLINE_BANNER_AFTER) banner = status == NET_NO_WIFI ? "No Wi-Fi - reconnecting" : "Offline - reconnecting";

  String sig;
  const View* view = nullptr;
  if (shown.screen == SCREEN_NONE) {
    sig = "msg|" + String(status) + "|" + String(failures >= OFFLINE_BANNER_AFTER);
    if (sig != drawnSig) {
      if (status == NET_BAD_KEY) drawMessage("Key not accepted", "Pair this display again in the staff app (Cubes > Pair a new device) and enter the new key over USB.");
      else if (failures >= OFFLINE_BANNER_AFTER) {
        if (status == NET_NO_WIFI) drawMessage("Can't join Wi-Fi", String("Check the network name and password: ") + cfg.ssid);
        else drawMessage("Can't reach Pixberry", String("Check the server address: ") + cfg.url);
      }
      drawnSig = sig;
    }
    delay(30);
    return;
  }
  view = &shown;
  if (banner.length()) {
    const Screen s = offlineScreen(shown.screen, offlineMs, idleCache.hasQr, STALE_BILL_MS);
    if (s == SCREEN_IDLE && shown.screen != SCREEN_IDLE) view = &idleCache;
  }
  sig = view->v + "|" + String(view->screen) + "|" + banner;
  if (sig != drawnSig) {
    drawView(*view);
    if (banner.length()) drawBanner(banner);
    drawnSig = sig;
  }
  delay(30);
}
