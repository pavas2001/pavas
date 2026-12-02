/*
  Pixberry hub for ESP8266 (NodeMCU, Wemos D1 mini, ESP-12 boards)
  ------------------------------------------------------------------
     cubes  ──(ESP-NOW radio, no Wi-Fi needed)──▶  HUB  ──(café Wi-Fi + internet)──▶  Pixberry website

  • Listens to every table cube by radio, sends button presses to Pixberry and tells each cube
    which light to show.
  • Prints tickets that Pixberry queues for Wi-Fi printers (Printer setup → Wi-Fi printer).

  First start (or hold the FLASH button 10 s = forget settings): the hub makes a Wi-Fi called
  "Pixberry-Hub-XXXX". Join it with your phone; the setup page opens (or go to 192.168.4.1).
  Enter café Wi-Fi (2.4 GHz), the Pixberry website address and the hub key
  (Pixberry → QR codes → Table cubes → Copy hub key).

  Blue LED: on = connected to Pixberry · slow blink = no Wi-Fi / website · fast blink = setup mode

  Arduino IDE:
    Boards Manager URL: https://arduino.esp8266.com/stable/package_esp8266com_index.json
    Board: "esp8266 by ESP8266 Community" → NodeMCU 1.0 (ESP-12E Module) or LOLIN(WEMOS) D1 mini
    Library: "ArduinoJson" by Benoit Blanchon (version 7)
  Cubes can be ESP32 or ESP8266 boards with pixberry-cube.ino: they all talk the same radio language.
*/
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecureBearSSL.h>
#include <ESP8266WebServer.h>
#include <DNSServer.h>
#include <EEPROM.h>
#include <espnow.h>
#include <ArduinoJson.h>

const int LED_PIN = LED_BUILTIN;   // on-board blue LED (GPIO2), lights when LOW
const int BTN_PIN = 0;             // FLASH button (GPIO0): hold 10 s to reset settings
const int MAX_CUBES = 60;

// ---------- radio message (same as pixberry-cube.ino) ----------
enum : uint8_t { M_HELLO = 1, M_PRESS = 2, M_REPLY = 3 };
enum : uint8_t { S_OFFLINE = 0, S_FREE, S_ACTIVE, S_READY, S_REQUESTED, S_SEEN, S_BILL, S_TEST, S_UNPAIRED };
struct __attribute__((packed)) PbMsg {
  char magic[2]; uint8_t ver; uint8_t type; uint8_t to[6]; uint8_t seq; uint8_t kind; uint8_t state; uint16_t batt;
};
struct Cube { bool used; uint8_t mac[6]; uint32_t lastMs; uint16_t batt; uint8_t lastSeq; uint8_t state; };
struct Press { uint8_t mac[6]; uint8_t kind; };
struct Rx { uint8_t mac[6]; PbMsg m; };

Cube cubes[MAX_CUBES];
Press presses[30]; int nPress = 0;
Rx rxq[16]; volatile int rxHead = 0, rxTail = 0;
uint32_t lastOkMs = 0, lastSync = 0, lastPrint = 0, btnSince = 0;
uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
int peerChannel = -1;
bool smallTls = false;   // the website supports small TLS buffers (saves memory)

// ---------- settings in flash ----------
struct Cfg { uint32_t magic; char ssid[33]; char pass[65]; char url[121]; char key[41]; } cfg;
const uint32_t CFG_MAGIC = 0x50425831;
void cfgLoad() { EEPROM.begin(sizeof(Cfg)); EEPROM.get(0, cfg); if (cfg.magic != CFG_MAGIC) memset(&cfg, 0, sizeof(cfg)); }
void cfgSave() { cfg.magic = CFG_MAGIC; EEPROM.put(0, cfg); EEPROM.commit(); }
void cfgClear() { memset(&cfg, 0, sizeof(cfg)); EEPROM.put(0, cfg); EEPROM.commit(); }

ESP8266WebServer web(80);
DNSServer dns;

String macHex(const uint8_t* m) { char b[13]; sprintf(b, "%02X%02X%02X%02X%02X%02X", m[0], m[1], m[2], m[3], m[4], m[5]); return String(b); }
bool hexMac(const char* s, uint8_t* m) { if (!s || strlen(s) != 12) return false; for (int i = 0; i < 6; i++) { char t[3] = {s[i * 2], s[i * 2 + 1], 0}; m[i] = strtoul(t, nullptr, 16); } return true; }
void led(bool on) { digitalWrite(LED_PIN, on ? LOW : HIGH); }

// ---------------- radio ----------------
void onRecv(uint8_t* mac, uint8_t* data, uint8_t len) {   // runs between loop() steps: just queue it
  if (len != sizeof(PbMsg) || data[0] != 'P' || data[1] != 'X') return;
  int n = (rxHead + 1) % 16;
  if (n == rxTail) return;
  memcpy(rxq[rxHead].mac, mac, 6); memcpy(&rxq[rxHead].m, data, sizeof(PbMsg)); rxHead = n;
}
void radioPeer() {   // the broadcast "peer" must be on the router's channel
  int ch = WiFi.channel();
  if (ch == peerChannel) return;
  if (peerChannel >= 0) esp_now_del_peer(BCAST);
  esp_now_add_peer(BCAST, ESP_NOW_ROLE_COMBO, ch, NULL, 0);
  peerChannel = ch;
}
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
  PbMsg r; memset(&r, 0, sizeof(r)); r.magic[0] = 'P'; r.magic[1] = 'X'; r.ver = 1; r.type = M_REPLY;
  memcpy(r.to, c->mac, 6); r.seq = seq;
  r.state = (millis() - lastOkMs > 30000) ? S_OFFLINE : c->state;   // website unreachable → cubes blink red
  esp_now_send(BCAST, (uint8_t*)&r, sizeof(r));
}
void handleRadio() {
  while (rxTail != rxHead) {
    Rx x = rxq[rxTail]; rxTail = (rxTail + 1) % 16;
    Cube* c = findCube(x.mac, true);
    c->lastMs = millis(); if (x.m.batt) c->batt = x.m.batt;
    if (x.m.type == M_PRESS && x.m.seq != c->lastSeq) {           // a new press (repeats are ignored)
      c->lastSeq = x.m.seq;
      if (nPress < 30) { memcpy(presses[nPress].mac, x.mac, 6); presses[nPress].kind = x.m.kind; nPress++; }
      if (c->state != S_UNPAIRED) c->state = x.m.kind ? S_BILL : S_REQUESTED;
    }
    reply(c, x.m.type == M_PRESS ? x.m.seq : 0);
  }
}

// ---------------- talking to the website ----------------
bool post(const String& action, const String& body, String& res) {
  if (WiFi.status() != WL_CONNECTED) return false;
  String url = String(cfg.url); if (!url.endsWith("/")) url += "/";
  url += "api.php?a=" + action + "&k=" + String(cfg.key);
  HTTPClient http; int code = -1;
  if (url.startsWith("https")) {
    BearSSL::WiFiClientSecure tls; tls.setInsecure();   // the hub key is the secret; no certificate pinning keeps setup simple
    if (smallTls) tls.setBufferSizes(1024, 1024);
    if (!http.begin(tls, url)) return false;
    http.setTimeout(8000); http.setUserAgent("PixberryHub8266/1.0"); http.addHeader("Content-Type", "application/json");
    code = http.POST(body); res = http.getString(); http.end();
  } else {
    WiFiClient plain;
    if (!http.begin(plain, url)) return false;
    http.setTimeout(8000); http.setUserAgent("PixberryHub8266/1.0"); http.addHeader("Content-Type", "application/json");
    code = http.POST(body); res = http.getString(); http.end();
  }
  if (code != 200) Serial.printf("%s -> HTTP %d %s\n", action.c_str(), code, res.substring(0, 120).c_str());
  return code == 200;
}
uint8_t stateFrom(const char* s) {
  if (!s) return S_UNPAIRED;
  if (!strcmp(s, "free")) return S_FREE; if (!strcmp(s, "active")) return S_ACTIVE; if (!strcmp(s, "ready")) return S_READY;
  if (!strcmp(s, "requested")) return S_REQUESTED; if (!strcmp(s, "seen")) return S_SEEN; if (!strcmp(s, "bill")) return S_BILL;
  if (!strcmp(s, "test")) return S_TEST; return S_UNPAIRED;
}
void syncOnce() {
  // {"cubes":[{"m":"A0B1C2D3E4F5","s":3,"b":3900}],"press":[{"m":"…","t":"waiter"}]}
  String body = "{\"cubes\":["; bool first = true; uint32_t now = millis();
  for (auto& c : cubes) if (c.used && now - c.lastMs < 600000UL) {
    body += first ? "" : ","; first = false;
    body += "{\"m\":\"" + macHex(c.mac) + "\",\"s\":" + String((now - c.lastMs) / 1000) + (c.batt ? ",\"b\":" + String(c.batt) : "") + "}";
  }
  body += "],\"press\":[";
  int sent = nPress;
  for (int i = 0; i < sent; i++) body += String(i ? "," : "") + "{\"m\":\"" + macHex(presses[i].mac) + "\",\"t\":\"" + (presses[i].kind ? "bill" : "waiter") + "\"}";
  body += "]}";
  String res;
  if (!post("hub_sync", body, res)) return;
  // presses that arrived while we were waiting stay queued for the next round
  memmove(presses, presses + sent, (nPress - sent) * sizeof(Press)); nPress -= sent;
  JsonDocument doc;
  if (deserializeJson(doc, res)) return;
  for (JsonPair kv : doc["cubes"].as<JsonObject>()) {
    uint8_t m[6]; if (!hexMac(kv.key().c_str(), m)) continue;
    Cube* c = findCube(m, false); if (c) c->state = stateFrom(kv.value().as<const char*>());
  }
  lastOkMs = millis();
}

// ---------------- Wi-Fi printers ----------------
size_t b64decode(const char* in, size_t n, uint8_t* out) {   // skips anything that isn't base64 (e.g. the \ in \/)
  uint32_t acc = 0; int bits = 0; size_t o = 0;
  for (size_t i = 0; i < n; i++) {
    char c = in[i]; int v;
    if (c >= 'A' && c <= 'Z') v = c - 'A'; else if (c >= 'a' && c <= 'z') v = c - 'a' + 26; else if (c >= '0' && c <= '9') v = c - '0' + 52;
    else if (c == '+') v = 62; else if (c == '/') v = 63; else continue;
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xFF; }
  }
  return o;
}
String jsonText(const String& s, const char* field) {   // value of "field":"…" (enough for our own replies)
  String key = String("\"") + field + "\":\""; int a = s.indexOf(key); if (a < 0) return "";
  a += key.length(); int b = s.indexOf('"', a); return b < 0 ? "" : s.substring(a, b);
}
void printJobs() {
  String res;
  if (!post("print_jobs&max=1", "{}", res)) return;   // one ticket at a time: the ESP8266 has little memory
  int at = res.indexOf("\"id\":"); if (at < 0) return;   // no job waiting
  int id = res.substring(at + 5).toInt();
  String printer = jsonText(res, "printer");
  int d0 = res.indexOf("\"data\":\""); if (d0 < 0) return; d0 += 8;
  int d1 = res.indexOf('"', d0); if (d1 < 0) return;
  size_t inLen = d1 - d0;
  uint8_t* buf = (uint8_t*)malloc(inLen * 3 / 4 + 4);
  String err; bool ok = false;
  if (buf) {
    size_t len = b64decode(res.c_str() + d0, inLen, buf);
    res = String();   // free the text before opening the printer connection
    int c = printer.indexOf(':'); String ip = c > 0 ? printer.substring(0, c) : printer; int port = c > 0 ? printer.substring(c + 1).toInt() : 9100;
    WiFiClient pr; pr.setTimeout(4000);
    if (!pr.connect(ip.c_str(), port)) err = "printer " + printer + " did not answer";
    else {
      size_t sent = 0;
      while (sent < len) { size_t n = pr.write(buf + sent, min((size_t)512, len - sent)); if (!n) { err = "printer stopped taking data"; break; } sent += n; yield(); }
      ok = sent == len; pr.flush(); delay(200); pr.stop();
    }
    free(buf);
  } else err = "hub is out of memory";
  String ignore;
  post("print_done", "{\"id\":" + String(id) + ",\"ok\":" + (ok ? "true" : "false") + ",\"error\":\"" + err + "\"}", ignore);
  Serial.printf("Print job %d -> %s: %s\n", id, printer.c_str(), ok ? "printed" : err.c_str());
}

// ---------------- setup page ----------------
String esc(String s) { s.replace("&", "&amp;"); s.replace("\"", "&quot;"); s.replace("'", "&#39;"); s.replace("<", "&lt;"); return s; }
void pageSetup() {
  String h = F("<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Pixberry hub</title>"
    "<style>body{font-family:system-ui;background:#f5f2ff;margin:0;padding:18px;color:#241a3d}form{background:#fff;border-radius:16px;padding:18px;max-width:420px;margin:auto;box-shadow:0 6px 24px #6d3bd122}"
    "h1{color:#6d3bd1;margin:0 0 4px}label{display:block;margin:12px 0 4px;font-weight:600}input,select{width:100%;padding:11px;border:1px solid #d9d0f5;border-radius:10px;font-size:16px;box-sizing:border-box}"
    "button{margin-top:16px;width:100%;padding:13px;border:0;border-radius:12px;background:#8fd14f;color:#1d2a10;font-size:17px;font-weight:700}small{color:#666}</style>"
    "<form method=post action=/save><h1>Pixberry hub</h1><small>Connect the hub to your café Wi-Fi and Pixberry. The cubes connect to the hub by themselves.</small><label>Café Wi-Fi (2.4 GHz)</label><select name=s>");
  int n = WiFi.scanNetworks();
  for (int i = 0; i < n; i++) { String s = esc(WiFi.SSID(i)); h += "<option" + String(WiFi.SSID(i) == String(cfg.ssid) ? " selected" : "") + ">" + s + "</option>"; }
  h += F("</select><label>Wi-Fi password</label><input name=p type=password placeholder='leave empty to keep the saved one'><label>Pixberry website address</label><input name=u placeholder='https://budcafe.pixberry.in' value='");
  h += esc(String(cfg.url));
  h += F("'><label>Hub key (QR codes → Table cubes)</label><input name=k autocapitalize=off autocomplete=off value='");
  h += esc(String(cfg.key));
  h += F("'><button>Save and connect</button></form>");
  web.send(200, "text/html", h);
}
void pageSave() {
  strncpy(cfg.ssid, web.arg("s").c_str(), sizeof(cfg.ssid) - 1);
  if (web.arg("p").length()) strncpy(cfg.pass, web.arg("p").c_str(), sizeof(cfg.pass) - 1);
  String u = web.arg("u"); u.trim(); if (u.length() && !u.startsWith("http")) u = "https://" + u;
  strncpy(cfg.url, u.c_str(), sizeof(cfg.url) - 1);
  String k = web.arg("k"); k.trim(); strncpy(cfg.key, k.c_str(), sizeof(cfg.key) - 1);
  cfgSave();
  web.send(200, "text/html", "<meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:24px'><h2>Saved ✔</h2>The hub restarts and joins your Wi-Fi. In Pixberry, Table cubes should say <b>Hub online</b> within 10 seconds.");
  delay(1500); ESP.restart();
}
void runPortal() {
  uint8_t m[6]; WiFi.macAddress(m);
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
  Serial.begin(115200); Serial.println();
  pinMode(LED_PIN, OUTPUT); led(false);
  pinMode(BTN_PIN, INPUT_PULLUP);
  cfgLoad();
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  if (!cfg.ssid[0] || !cfg.url[0] || !cfg.key[0]) runPortal();

  WiFi.setSleepMode(WIFI_NONE_SLEEP);   // keep the radio listening for cubes
  WiFi.setAutoReconnect(true);
  WiFi.begin(cfg.ssid, cfg.pass);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 25000) { led((millis() / 500) % 2); delay(50); }
  if (WiFi.status() != WL_CONNECTED) { Serial.println("Wi-Fi failed, opening setup"); runPortal(); }
  Serial.printf("Wi-Fi OK, IP %s, channel %d\n", WiFi.localIP().toString().c_str(), WiFi.channel());

  // does the website allow small TLS buffers? (saves ~15 KB of memory)
  String u = String(cfg.url);
  if (u.startsWith("https://")) { String host = u.substring(8); int e = host.indexOf('/'); if (e > 0) host = host.substring(0, e); smallTls = BearSSL::WiFiClientSecure::probeMaxFragmentLength(host.c_str(), 443, 1024); }

  if (esp_now_init() != 0) { Serial.println("ESP-NOW failed"); delay(2000); ESP.restart(); }
  esp_now_set_self_role(ESP_NOW_ROLE_COMBO);
  esp_now_register_recv_cb(onRecv);
  radioPeer();
}

void loop() {
  handleRadio();
  if (WiFi.status() == WL_CONNECTED) radioPeer();
  if (millis() - lastSync > 3000 || nPress) { lastSync = millis(); syncOnce(); handleRadio(); }
  if (millis() - lastPrint > 3000) { lastPrint = millis(); printJobs(); handleRadio(); }
  led(lastOkMs && millis() - lastOkMs < 15000 ? true : (millis() / 500) % 2);
  if (digitalRead(BTN_PIN) == LOW) { if (!btnSince) btnSince = millis(); if (millis() - btnSince > 10000) { cfgClear(); delay(300); ESP.restart(); } }
  else btnSince = 0;
  delay(2);
}
