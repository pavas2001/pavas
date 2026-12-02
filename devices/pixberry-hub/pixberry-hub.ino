/*
  Pixberry hub  ·  links the table cubes to Pixberry Café ERP
  ------------------------------------------------------------------
     cubes  ──(ESP-NOW radio, no Wi-Fi needed)──▶  HUB  ──(café Wi-Fi + internet)──▶  ERP website

  The hub listens to every cube by radio, sends button presses to the website every
  3 seconds and tells each cube which light to show. Only the hub needs Wi-Fi.

  First start (or hold BOOT for 10 sec = forget settings): the hub makes a Wi-Fi called
  "Pixberry-Hub-XXXX". Join it with your phone, the setup page opens; enter café Wi-Fi,
  the ERP website address and the hub key (ERP → QR codes → Table cubes → Copy hub key).

  Wi-Fi printers: the hub also prints tickets that Pixberry queues for Wi-Fi (network) printers
  in the café (Printer setup → Wi-Fi printer). It sends them to the printer's IP on port 9100.

  Built-in LED (GPIO2 on most ESP32 DevKits):  on = connected to ERP · slow blink = no Wi-Fi/ERP
                                               fast blink = setup mode
  Arduino IDE: board "esp32 by Espressif" → ESP32 Dev Module
               libraries: "ArduinoJson" (by Benoit Blanchon, v7)
  Put the hub in the middle of the café, plugged into USB power, within router range.
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <ArduinoJson.h>
#include <mbedtls/base64.h>

const int LED_PIN = 2;          // hub status LED (set -1 if your board has none)
const int BTN_PIN = 0;          // BOOT button: hold 10 s to reset settings
const int MAX_CUBES = 80;

// ---------- radio message (must match pixberry-cube.ino) ----------
enum : uint8_t { M_HELLO = 1, M_PRESS = 2, M_REPLY = 3 };
enum : uint8_t { S_OFFLINE = 0, S_FREE, S_ACTIVE, S_READY, S_REQUESTED, S_SEEN, S_BILL, S_TEST, S_UNPAIRED };
struct __attribute__((packed)) PbMsg {
  char magic[2];      // 'P','X'
  uint8_t ver;        // 1
  uint8_t type;       // M_HELLO / M_PRESS / M_REPLY
  uint8_t to[6];      // M_REPLY: which cube it is for
  uint8_t seq;        // M_PRESS: press number (echoed back as the receipt)
  uint8_t kind;       // M_PRESS: 0 waiter, 1 bill
  uint8_t state;      // M_REPLY: light to show
  uint16_t batt;      // cube battery in mV (0 = unknown)
};

struct Cube { bool used; uint8_t mac[6]; uint32_t lastMs; uint16_t batt; uint8_t lastSeq; uint8_t state; };
struct Press { uint8_t mac[6]; uint8_t kind; };
struct Rx { uint8_t mac[6]; PbMsg m; };

Cube cubes[MAX_CUBES];
Press presses[50]; int nPress = 0;
Rx rxq[32]; volatile int rxHead = 0, rxTail = 0;
portMUX_TYPE rxMux = portMUX_INITIALIZER_UNLOCKED;
SemaphoreHandle_t lock;
volatile uint32_t lastOkMs = 0;
const uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

Preferences prefs;
WebServer web(80);
DNSServer dns;
String wifiSsid, wifiPass, siteUrl, hubKey;

String macHex(const uint8_t* m) { char b[13]; sprintf(b, "%02X%02X%02X%02X%02X%02X", m[0], m[1], m[2], m[3], m[4], m[5]); return String(b); }
bool hexMac(const char* s, uint8_t* m) { if (!s || strlen(s) != 12) return false; for (int i = 0; i < 6; i++) { char t[3] = {s[i * 2], s[i * 2 + 1], 0}; m[i] = strtoul(t, nullptr, 16); } return true; }
void led(bool on) { if (LED_PIN >= 0) digitalWrite(LED_PIN, on ? HIGH : LOW); }

// ---------------- radio ----------------
void queueRx(const uint8_t* mac, const uint8_t* data, int len) {
  if (len != sizeof(PbMsg) || data[0] != 'P' || data[1] != 'X') return;
  portENTER_CRITICAL_ISR(&rxMux);
  int n = (rxHead + 1) % 32;
  if (n != rxTail) { memcpy(rxq[rxHead].mac, mac, 6); memcpy(&rxq[rxHead].m, data, sizeof(PbMsg)); rxHead = n; }
  portEXIT_CRITICAL_ISR(&rxMux);
}
#if ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) { queueRx(info->src_addr, data, len); }
#else
void onRecv(const uint8_t* mac, const uint8_t* data, int len) { queueRx(mac, data, len); }
#endif

Cube* findCube(const uint8_t* mac, bool create) {
  Cube* freeSlot = nullptr; Cube* oldest = nullptr;
  for (auto& c : cubes) {
    if (c.used && !memcmp(c.mac, mac, 6)) return &c;
    if (!c.used && !freeSlot) freeSlot = &c;
    if (c.used && (!oldest || c.lastMs < oldest->lastMs)) oldest = &c;
  }
  if (!create) return nullptr;
  Cube* c = freeSlot ? freeSlot : oldest;
  memset(c, 0, sizeof(Cube)); c->used = true; memcpy(c->mac, mac, 6); c->lastSeq = 0xFF; c->state = S_UNPAIRED;
  return c;
}

void reply(const Cube* c, uint8_t seq) {
  PbMsg r = {}; r.magic[0] = 'P'; r.magic[1] = 'X'; r.ver = 1; r.type = M_REPLY;
  memcpy(r.to, c->mac, 6); r.seq = seq;
  r.state = (millis() - lastOkMs > 30000) ? S_OFFLINE : c->state;   // ERP unreachable → cubes blink red
  esp_now_send(BCAST, (uint8_t*)&r, sizeof(r));                     // broadcast: no peer limit (any number of tables)
}

void handleRadio() {
  while (rxTail != rxHead) {
    Rx x;
    portENTER_CRITICAL(&rxMux); x = rxq[rxTail]; rxTail = (rxTail + 1) % 32; portEXIT_CRITICAL(&rxMux);
    xSemaphoreTake(lock, portMAX_DELAY);
    Cube* c = findCube(x.mac, true);
    c->lastMs = millis(); if (x.m.batt) c->batt = x.m.batt;
    if (x.m.type == M_PRESS && x.m.seq != c->lastSeq) {        // new press (repeats of the same press are ignored)
      c->lastSeq = x.m.seq;
      if (nPress < 50) { memcpy(presses[nPress].mac, x.mac, 6); presses[nPress].kind = x.m.kind; nPress++; }
      if (c->state != S_UNPAIRED) c->state = x.m.kind ? S_BILL : S_REQUESTED;   // show it straight away
    }
    Cube copy = *c;
    xSemaphoreGive(lock);
    reply(&copy, x.m.type == M_PRESS ? x.m.seq : 0);
  }
}

// ---------------- website ----------------
bool syncOnce() {
  if (WiFi.status() != WL_CONNECTED) return false;
  JsonDocument req;
  JsonArray jc = req["cubes"].to<JsonArray>(), jp = req["press"].to<JsonArray>();
  int sentPress;
  xSemaphoreTake(lock, portMAX_DELAY);
  uint32_t now = millis();
  for (auto& c : cubes) if (c.used && now - c.lastMs < 600000UL) {
    JsonObject o = jc.add<JsonObject>(); o["m"] = macHex(c.mac); o["s"] = (now - c.lastMs) / 1000; if (c.batt) o["b"] = c.batt;
  }
  for (int i = 0; i < nPress; i++) { JsonObject o = jp.add<JsonObject>(); o["m"] = macHex(presses[i].mac); o["t"] = presses[i].kind ? "bill" : "waiter"; }
  sentPress = nPress;
  xSemaphoreGive(lock);

  String body; serializeJson(req, body);
  String url = siteUrl; if (!url.endsWith("/")) url += "/";
  url += "api.php?a=hub_sync&k=" + hubKey;
  WiFiClientSecure tls; tls.setInsecure();   // the hub key is the secret; skipping certificate pinning keeps setup simple
  WiFiClient plain; HTTPClient http;
  if (!(url.startsWith("https") ? http.begin(tls, url) : http.begin(plain, url))) return false;
  http.setTimeout(8000); http.setUserAgent("PixberryHub/1.0");
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(body);
  String res = http.getString(); http.end();
  if (code != 200) { Serial.printf("ERP said HTTP %d: %s\n", code, res.c_str()); return false; }

  JsonDocument doc;
  if (deserializeJson(doc, res)) return false;
  JsonObject states = doc["cubes"].as<JsonObject>();
  xSemaphoreTake(lock, portMAX_DELAY);
  // presses that came in while we were talking to the ERP stay queued for next time
  memmove(presses, presses + sentPress, (nPress - sentPress) * sizeof(Press)); nPress -= sentPress;
  for (JsonPair kv : states) {
    uint8_t m[6]; if (!hexMac(kv.key().c_str(), m)) continue;
    Cube* c = findCube(m, false); if (!c) continue;
    const char* s = kv.value().as<const char*>(); if (!s) continue;
    c->state = !strcmp(s, "free") ? S_FREE : !strcmp(s, "active") ? S_ACTIVE : !strcmp(s, "ready") ? S_READY
             : !strcmp(s, "requested") ? S_REQUESTED : !strcmp(s, "seen") ? S_SEEN : !strcmp(s, "bill") ? S_BILL
             : !strcmp(s, "test") ? S_TEST : S_UNPAIRED;
  }
  xSemaphoreGive(lock);
  lastOkMs = millis();
  return true;
}

// ---------------- Wi-Fi printers ----------------
bool postJson(const String& action, const String& body, String& res) {
  String url = siteUrl; if (!url.endsWith("/")) url += "/";
  url += "api.php?a=" + action + "&k=" + hubKey;
  WiFiClientSecure tls; tls.setInsecure(); WiFiClient plain; HTTPClient http;
  if (!(url.startsWith("https") ? http.begin(tls, url) : http.begin(plain, url))) return false;
  http.setTimeout(8000); http.setUserAgent("PixberryHub/1.1"); http.addHeader("Content-Type", "application/json");
  int code = http.POST(body); res = http.getString(); http.end();
  return code == 200;
}
bool sendToPrinter(const char* addr, const uint8_t* data, size_t len, String& err) {
  String a(addr); int c = a.indexOf(':'); String ip = c > 0 ? a.substring(0, c) : a; int port = c > 0 ? a.substring(c + 1).toInt() : 9100;
  WiFiClient pr;
  if (!pr.connect(ip.c_str(), port, 4000)) { err = "printer " + a + " did not answer"; return false; }
  size_t sent = 0;
  while (sent < len) { size_t n = pr.write(data + sent, min((size_t)1024, len - sent)); if (!n) { err = "printer stopped taking data"; pr.stop(); return false; } sent += n; }
  pr.flush(); delay(200); pr.stop();
  return true;
}
void printJobs() {
  String res;
  if (!postJson("print_jobs", "{}", res)) return;
  JsonDocument doc; if (deserializeJson(doc, res)) return;
  for (JsonObject j : doc["jobs"].as<JsonArray>()) {
    const char* b64 = j["data"] | ""; size_t inLen = strlen(b64), outLen = 0;
    uint8_t* buf = (uint8_t*)malloc(inLen * 3 / 4 + 4);
    String err; bool ok = false;
    if (buf && mbedtls_base64_decode(buf, inLen * 3 / 4 + 4, &outLen, (const uint8_t*)b64, inLen) == 0) ok = sendToPrinter(j["printer"] | "", buf, outLen, err);
    else err = "could not read the ticket";
    free(buf);
    JsonDocument r; r["id"] = j["id"]; r["ok"] = ok; r["error"] = err; String body; serializeJson(r, body);
    String ignore; postJson("print_done", body, ignore);
    Serial.printf("Print job %d -> %s: %s\n", (int)(j["id"] | 0), (const char*)(j["printer"] | ""), ok ? "printed" : err.c_str());
  }
}

void syncTask(void*) {
  uint32_t lastPrint = 0;
  for (;;) {
    uint32_t t0 = millis();
    syncOnce();
    if (millis() - lastPrint > 2500) { lastPrint = millis(); printJobs(); }
    while (millis() - t0 < 3000 && !nPress) vTaskDelay(pdMS_TO_TICKS(50));   // a press goes out at once
    vTaskDelay(pdMS_TO_TICKS(150));
  }
}

// ---------------- setup portal ----------------
String esc(String s) { s.replace("&", "&amp;"); s.replace("\"", "&quot;"); s.replace("'", "&#39;"); s.replace("<", "&lt;"); return s; }

void pageSetup() {
  String h = F("<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Pixberry hub</title>"
    "<style>body{font-family:system-ui;background:#f5f2ff;margin:0;padding:18px;color:#241a3d}form{background:#fff;border-radius:16px;padding:18px;max-width:420px;margin:auto;box-shadow:0 6px 24px #6d3bd122}"
    "h1{color:#6d3bd1;margin:0 0 4px}label{display:block;margin:12px 0 4px;font-weight:600}input,select{width:100%;padding:11px;border:1px solid #d9d0f5;border-radius:10px;font-size:16px;box-sizing:border-box}"
    "button{margin-top:16px;width:100%;padding:13px;border:0;border-radius:12px;background:#8fd14f;color:#1d2a10;font-size:17px;font-weight:700}small{color:#666}</style>"
    "<form method=post action=/save><h1>Pixberry hub</h1><small>Connect the hub to your café Wi-Fi and ERP. The cubes connect to the hub by themselves.</small><label>Café Wi-Fi (2.4 GHz)</label><select name=s>");
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n; i++) { String s = esc(WiFi.SSID(i)); h += "<option" + String(WiFi.SSID(i) == wifiSsid ? " selected" : "") + ">" + s + "</option>"; }
  h += F("</select><label>Wi-Fi password</label><input name=p type=password placeholder='leave empty to keep the saved one'><label>ERP website address</label><input name=u placeholder='https://cafe.example.com' value='");
  h += esc(siteUrl);
  h += F("'><label>Hub key (QR codes → Table cubes)</label><input name=k autocapitalize=off autocomplete=off value='");
  h += esc(hubKey);
  h += F("'><button>Save and connect</button></form>");
  web.send(200, "text/html", h);
}

void pageSave() {
  prefs.putString("ssid", web.arg("s"));
  if (web.arg("p").length()) prefs.putString("pass", web.arg("p"));
  String u = web.arg("u"); u.trim(); if (u.length() && !u.startsWith("http")) u = "https://" + u;
  prefs.putString("url", u);
  String k = web.arg("k"); k.trim(); prefs.putString("key", k);
  web.send(200, "text/html", "<meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:24px'><h2>Saved ✔</h2>The hub restarts and joins your Wi-Fi. In the ERP, Table cubes should say <b>Hub online</b> within 10 seconds.");
  delay(1500); ESP.restart();
}

void runPortal() {
  uint8_t m[6]; esp_wifi_get_mac(WIFI_IF_STA, m);
  String name = "Pixberry-Hub-" + macHex(m).substring(8);
  WiFi.mode(WIFI_AP_STA); WiFi.softAP(name.c_str());
  dns.start(53, "*", WiFi.softAPIP());
  web.on("/", pageSetup); web.on("/save", HTTP_POST, pageSave); web.onNotFound(pageSetup);
  web.begin();
  Serial.println("Setup mode: join Wi-Fi " + name + " and open http://192.168.4.1");
  for (;;) { dns.processNextRequest(); web.handleClient(); led((millis() / 120) % 2); delay(5); }
}

// ---------------- main ----------------
void setup() {
  Serial.begin(115200);
  if (LED_PIN >= 0) pinMode(LED_PIN, OUTPUT);
  pinMode(BTN_PIN, INPUT_PULLUP);
  lock = xSemaphoreCreateMutex();
  prefs.begin("pixhub", false);
  wifiSsid = prefs.getString("ssid", ""); wifiPass = prefs.getString("pass", "");
  siteUrl = prefs.getString("url", "");   hubKey = prefs.getString("key", "");
  WiFi.mode(WIFI_STA);
  if (wifiSsid == "" || siteUrl == "" || hubKey == "") runPortal();

  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false);                        // keep the radio listening for cubes
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 25000) { led((millis() / 500) % 2); delay(50); }
  if (WiFi.status() != WL_CONNECTED) { Serial.println("Wi-Fi failed, opening setup"); runPortal(); }
  Serial.printf("Wi-Fi OK, IP %s, channel %d\n", WiFi.localIP().toString().c_str(), WiFi.channel());

  if (esp_now_init() != ESP_OK) { Serial.println("ESP-NOW failed"); delay(2000); ESP.restart(); }
  esp_now_register_recv_cb(onRecv);
  esp_now_peer_info_t p = {}; memcpy(p.peer_addr, BCAST, 6); p.channel = 0; p.encrypt = false; p.ifidx = WIFI_IF_STA;
  esp_now_add_peer(&p);

  xTaskCreatePinnedToCore(syncTask, "erp", 12288, nullptr, 1, nullptr, 0);
}

uint32_t btnSince = 0;
void loop() {
  handleRadio();
  bool ok = millis() - lastOkMs < 15000 && lastOkMs;
  led(ok ? true : (millis() / 500) % 2);
  if (digitalRead(BTN_PIN) == LOW) { if (!btnSince) btnSince = millis(); if (millis() - btnSince > 10000) { prefs.clear(); delay(300); ESP.restart(); } }
  else btnSince = 0;
  delay(2);
}
