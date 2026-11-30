/*
  Pixberry table cube  ·  ESP32 call button for Pixberry Café ERP
  ------------------------------------------------------------------
  Short press  = call the waiter        (cube blinks blue until staff tap the table)
  Hold 2 sec   = ask for the bill       (cube glows purple)
  Light shows the table's state from the ERP:
     off = free table · soft white = ordered · green = food ready
     blue blink = request sent · fast blue = staff saw it · rainbow = "Flash cube" test
     red blink = no Wi-Fi / server problem

  First start (or hold the button 10 sec any time = forget settings):
     the cube makes a Wi-Fi called "Pixberry-Cube-XXXX". Join it with your phone,
     the setup page opens; enter café Wi-Fi, website address and the table's device key
     (ERP → QR codes → Table cubes → Copy key).

  Arduino IDE: Boards = "esp32 by Espressif" (Tools → Board → ESP32 Dev Module or M5Stack-ATOM)
               Library = "Adafruit NeoPixel" (Sketch → Include Library → Manage Libraries)
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <Adafruit_NeoPixel.h>

// ---------- pick your board (uncomment ONE) ----------
#define BOARD_DEVKIT      // ESP32 DevKit: BOOT button (GPIO0) + WS2812 LED data on GPIO5
// #define BOARD_ATOM     // M5Stack ATOM Lite / Matrix: button G39, LED G27 — no wiring

#ifdef BOARD_ATOM
  const int BTN_PIN = 39, LED_PIN = 27, LED_COUNT = 1;
#else
  const int BTN_PIN = 0,  LED_PIN = 5,  LED_COUNT = 1;   // set LED_COUNT for a ring/strip (e.g. 8, 12)
#endif
const uint8_t BRIGHT = 90;        // 0–255

Adafruit_NeoPixel px(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
Preferences prefs;
WebServer web(80);
DNSServer dns;

String wifiSsid, wifiPass, siteUrl, devKey;
String state = "boot";            // from the server: free active ready requested seen bill test
bool   netError = false;
unsigned long lastPoll = 0, pollEvery = 4000, pressStart = 0;
bool   wasDown = false, longSent = false;

// ---------------- light ----------------
void fill(uint32_t c) { for (int i = 0; i < LED_COUNT; i++) px.setPixelColor(i, c); px.show(); }
uint32_t rgb(uint8_t r, uint8_t g, uint8_t b) { return px.Color(r, g, b); }

void drawLight() {
  unsigned long t = millis();
  bool slow = (t / 500) % 2, fast = (t / 150) % 2;
  if (netError)                 { fill(slow ? rgb(255, 0, 0) : 0); return; }
  if (state == "test")          { for (int i = 0; i < LED_COUNT; i++) px.setPixelColor(i, px.gamma32(px.ColorHSV((t * 60 + i * 65536 / LED_COUNT) & 0xFFFF))); px.show(); return; }
  if (state == "bill")          { fill(rgb(150, 0, 255)); return; }                 // purple
  if (state == "requested")     { fill(slow ? rgb(0, 60, 255) : 0); return; }       // blue blink
  if (state == "seen")          { fill(fast ? rgb(0, 60, 255) : 0); return; }       // fast blue
  if (state == "ready")         { fill(rgb(0, 255, 60)); return; }                  // green (food ready)
  if (state == "active")        { fill(rgb(60, 60, 50)); return; }                  // soft white
  if (state == "boot")          { fill(slow ? rgb(120, 0, 255) : rgb(140, 220, 60)); return; }  // violet/pista
  fill(0);                                                                           // free
}

// ---------------- talk to the ERP ----------------
String apiUrl(const char* action) {
  String u = siteUrl; if (!u.endsWith("/")) u += "/";
  return u + "api.php?a=" + action + "&k=" + devKey;
}

bool call(const char* action, bool post, const String& body = "") {
  if (WiFi.status() != WL_CONNECTED) { netError = true; return false; }
  WiFiClientSecure tls; tls.setInsecure();   // the key is the secret; skip certificate pinning to keep setup simple
  WiFiClient plain;
  HTTPClient http;
  String u = apiUrl(action);
  bool ok = u.startsWith("https") ? http.begin(tls, u) : http.begin(plain, u);
  if (!ok) { netError = true; return false; }
  http.setTimeout(6000);
  http.setUserAgent("PixberryCube/1.0");
  int code = post ? (http.addHeader("Content-Type", "application/json"), http.POST(body)) : http.GET();
  String res = http.getString(); http.end();
  if (code != 200) { Serial.printf("%s -> HTTP %d %s\n", action, code, res.c_str()); netError = true; return false; }
  netError = false;
  int i = res.indexOf("\"state\":\"");
  if (i >= 0) { int j = res.indexOf('"', i + 9); state = res.substring(i + 9, j); }
  i = res.indexOf("\"poll\":");
  if (i >= 0) pollEvery = constrain(res.substring(i + 7).toInt(), 2, 30) * 1000UL;
  return true;
}

// ---------------- setup portal ----------------
String esc(String s) { s.replace("&", "&amp;"); s.replace("\"", "&quot;"); s.replace("<", "&lt;"); return s; }

void pagesetup() {
  String h = F("<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Pixberry cube</title>"
    "<style>body{font-family:system-ui;background:#f5f2ff;margin:0;padding:18px;color:#241a3d}form{background:#fff;border-radius:16px;padding:18px;max-width:420px;margin:auto;box-shadow:0 6px 24px #6d3bd122}"
    "h1{color:#6d3bd1;margin:0 0 4px}label{display:block;margin:12px 0 4px;font-weight:600}input,select{width:100%;padding:11px;border:1px solid #d9d0f5;border-radius:10px;font-size:16px;box-sizing:border-box}"
    "button{margin-top:16px;width:100%;padding:13px;border:0;border-radius:12px;background:#8fd14f;color:#1d2a10;font-size:17px;font-weight:700}small{color:#666}</style>"
    "<form method=post action=/save><h1>Pixberry table cube</h1><small>Connect this cube to your café ERP.</small><label>Café Wi-Fi</label><select name=s>");
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n; i++) { String s = esc(WiFi.SSID(i)); h += "<option" + String(s == esc(wifiSsid) ? " selected" : "") + ">" + s + "</option>"; }
  h += F("</select><label>Wi-Fi password</label><input name=p type=password><label>ERP website address</label><input name=u placeholder='https://cafe.example.com' value='");
  h += esc(siteUrl) + F("'><label>Device key (QR codes → Table cubes)</label><input name=k autocapitalize=off value='") + esc(devKey);
  h += F("'><button>Save and connect</button></form>");
  web.send(200, "text/html", h);
}

void pagesave() {
  prefs.putString("ssid", web.arg("s"));
  if (web.arg("p").length()) prefs.putString("pass", web.arg("p"));
  String u = web.arg("u"); u.trim(); if (!u.startsWith("http")) u = "https://" + u;
  prefs.putString("url", u);
  String k = web.arg("k"); k.trim(); prefs.putString("key", k);
  web.send(200, "text/html", "<meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:24px'><h2>Saved ✔</h2>The cube restarts and joins your Wi-Fi. Watch the light: off/white = connected, red blink = check the details.");
  delay(1500); ESP.restart();
}

void runPortal() {
  String name = "Pixberry-Cube-" + String((uint32_t)ESP.getEfuseMac(), HEX).substring(0, 4);
  WiFi.mode(WIFI_AP_STA); WiFi.softAP(name.c_str());
  dns.start(53, "*", WiFi.softAPIP());
  web.on("/", pagesetup); web.on("/save", HTTP_POST, pagesave); web.onNotFound(pagesetup);
  web.begin();
  Serial.println("Setup mode: join Wi-Fi " + name);
  for (;;) { dns.processNextRequest(); web.handleClient(); fill(((millis() / 300) % 2) ? rgb(120, 0, 255) : rgb(140, 220, 60)); delay(5); }
}

// ---------------- main ----------------
bool btnDown() { return digitalRead(BTN_PIN) == LOW; }

void setup() {
  Serial.begin(115200);
  pinMode(BTN_PIN, INPUT_PULLUP);
  px.begin(); px.setBrightness(BRIGHT); fill(0);
  prefs.begin("pixcube", false);
  wifiSsid = prefs.getString("ssid", ""); wifiPass = prefs.getString("pass", "");
  siteUrl = prefs.getString("url", "");   devKey = prefs.getString("key", "");

  unsigned long t0;
  if (wifiSsid == "" || siteUrl == "" || devKey == "") runPortal();

  WiFi.mode(WIFI_STA); WiFi.setAutoReconnect(true);
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) { drawLight(); delay(50); }
  if (WiFi.status() != WL_CONNECTED) { Serial.println("Wi-Fi failed, opening setup"); runPortal(); }
  Serial.println("Connected, IP " + WiFi.localIP().toString());
  call("device_status", false);
}

void loop() {
  // button: short press = waiter, hold 2 s = bill
  if (btnDown() && !wasDown) { wasDown = true; pressStart = millis(); longSent = false; }
  if (btnDown() && !longSent && millis() - pressStart > 2000) {
    longSent = true; state = "bill"; drawLight();
    call("device_press", true, "{\"type\":\"bill\"}");
  }
  if (btnDown() && millis() - pressStart > 10000) {        // hold 10 s = forget settings, open setup Wi-Fi
    fill(rgb(255, 120, 0)); prefs.clear(); delay(800); ESP.restart();
  }
  if (!btnDown() && wasDown) {
    wasDown = false;
    if (!longSent && millis() - pressStart > 40) { state = "requested"; drawLight(); call("device_press", true, "{}"); }
    lastPoll = millis();
  }

  if (millis() - lastPoll > (netError ? 8000 : pollEvery)) { lastPoll = millis(); call("device_status", false); }
  if (WiFi.status() != WL_CONNECTED) netError = true;
  drawLight();
  delay(20);
}
