/*
  Pixberry table cube  ·  call button for Pixberry Café ERP
  ------------------------------------------------------------------
  The cube does NOT use Wi-Fi or the internet. It talks by ESP-NOW radio to the
  Pixberry hub, and the hub talks to the ERP website. No setup on the cube: switch
  it on near the hub, then choose its table in ERP → QR codes → Table cubes.

  Short press  = call the waiter        (blue blinking until staff tap the table)
  Hold 2 sec   = ask for the bill       (purple)
  Light also shows the table:  off = free · soft white = ordered · green = food ready
     fast blue = staff saw your call · rainbow = "Flash" test from the ERP
     orange glow = not given a table yet · red blink = can't reach the hub / hub offline

  Works on ESP32 and ESP8266 boards, with either the ESP32 or the ESP8266 hub.
  Arduino IDE: ESP32 → board "esp32 by Espressif" (ESP32 Dev Module, or M5Stack-ATOM)
               ESP8266 → board "esp8266 by ESP8266 Community" (NodeMCU 1.0 or LOLIN(WEMOS) D1 mini)
               library "Adafruit NeoPixel"
*/
#ifdef ESP8266
  #include <ESP8266WiFi.h>
  #include <espnow.h>
  #include <EEPROM.h>
  extern "C" {
  #include <user_interface.h>
  }
#else
  #include <WiFi.h>
  #include <esp_now.h>
  #include <esp_wifi.h>
  #include <Preferences.h>
#endif
#include <Adafruit_NeoPixel.h>

// ---------- pick your board (uncomment ONE) ----------
#define BOARD_DEVKIT      // ESP32 DevKit: BOOT button (GPIO0) or a button GPIO0→GND, WS2812 LED data on GPIO5
// #define BOARD_ATOM     // M5Stack ATOM Lite: button G39, LED G27 — no wiring

// ESP8266 boards are picked automatically: FLASH button (GPIO0) or a button D3→GND, WS2812 LED data on D2 (GPIO4)

#if defined(ESP8266)
  const int BTN_PIN = 0,  LED_PIN = 4,  LED_COUNT = 1;
#elif defined(BOARD_ATOM)
  const int BTN_PIN = 39, LED_PIN = 27, LED_COUNT = 1;
#else
  const int BTN_PIN = 0,  LED_PIN = 5,  LED_COUNT = 1;   // set LED_COUNT for a ring/strip (e.g. 8, 12)
#endif
const int BATT_PIN = -1;          // battery cubes: GPIO34 via 100k/100k divider from battery +, else -1
const uint8_t BRIGHT = 90;        // 0–255

// ---------- radio message (must match pixberry-hub.ino) ----------
enum : uint8_t { M_HELLO = 1, M_PRESS = 2, M_REPLY = 3 };
enum : uint8_t { S_OFFLINE = 0, S_FREE, S_ACTIVE, S_READY, S_REQUESTED, S_SEEN, S_BILL, S_TEST, S_UNPAIRED };
struct __attribute__((packed)) PbMsg {
  char magic[2]; uint8_t ver; uint8_t type; uint8_t to[6]; uint8_t seq; uint8_t kind; uint8_t state; uint16_t batt;
};
uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

Adafruit_NeoPixel px(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
// ---- small differences between ESP32 and ESP8266, kept in one place ----
#ifdef ESP8266
  uint8_t savedChannel() { EEPROM.begin(4); return EEPROM.read(0) == 0xA5 && EEPROM.read(1) >= 1 && EEPROM.read(1) <= 13 ? EEPROM.read(1) : 1; }
  void saveChannel(uint8_t ch) { EEPROM.write(0, 0xA5); EEPROM.write(1, ch); EEPROM.commit(); }
  void setRadioChannel(uint8_t ch) { wifi_set_channel(ch); esp_now_del_peer(BCAST); esp_now_add_peer(BCAST, ESP_NOW_ROLE_COMBO, ch, NULL, 0); }
  void readMyMac(uint8_t* m) { WiFi.macAddress(m); }
  uint8_t randomByte() { return (uint8_t)RANDOM_REG32; }
#else
  Preferences prefs;
  uint8_t savedChannel() { prefs.begin("pixcube", false); return prefs.getUChar("ch", 1); }
  void saveChannel(uint8_t ch) { saveChannel(ch); }
  void setRadioChannel(uint8_t ch) { esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE); }
  void readMyMac(uint8_t* m) { esp_wifi_get_mac(WIFI_IF_STA, m); }
  uint8_t randomByte() { return (uint8_t)esp_random(); }
#endif
uint8_t myMac[6];
uint8_t channel = 1;

volatile bool gotReply = false; volatile uint8_t replySeq = 0, replyState = S_OFFLINE;
uint8_t state = S_OFFLINE;  bool lost = true;
uint8_t seq = 0;  int missed = 0;
unsigned long lastHello = 0, pressStart = 0;  bool wasDown = false, longSent = false;
int pendingKind = -1; int pendingTries = 0; unsigned long lastTry = 0;

// ---------------- light ----------------
void fill(uint32_t c) { for (int i = 0; i < LED_COUNT; i++) px.setPixelColor(i, c); px.show(); }
uint32_t rgb(uint8_t r, uint8_t g, uint8_t b) { return px.Color(r, g, b); }
void drawLight() {
  unsigned long t = millis(); bool slow = (t / 500) % 2, fast = (t / 150) % 2;
  uint8_t s = lost ? S_OFFLINE : state;
  switch (s) {
    case S_TEST:      for (int i = 0; i < LED_COUNT; i++) px.setPixelColor(i, px.gamma32(px.ColorHSV((t * 60 + i * 65536 / LED_COUNT) & 0xFFFF))); px.show(); break;
    case S_BILL:      fill(rgb(150, 0, 255)); break;
    case S_REQUESTED: fill(slow ? rgb(0, 60, 255) : 0); break;
    case S_SEEN:      fill(fast ? rgb(0, 60, 255) : 0); break;
    case S_READY:     fill(rgb(0, 255, 60)); break;
    case S_ACTIVE:    fill(rgb(60, 60, 50)); break;
    case S_UNPAIRED:  { uint8_t v = 40 + 60 * (1 + sin(t / 400.0)) / 2; fill(rgb(v * 2, v, 0)); } break;
    case S_FREE:      fill(0); break;
    default:          fill(slow ? rgb(255, 0, 0) : 0);          // can't reach the hub, or the hub can't reach the ERP
  }
}

// ---------------- radio ----------------
void handleMsg(const uint8_t* data, int len) {
  if (len != sizeof(PbMsg)) return;
  const PbMsg* m = (const PbMsg*)data;
  if (m->magic[0] != 'P' || m->magic[1] != 'X' || m->type != M_REPLY || memcmp(m->to, myMac, 6)) return;
  replySeq = m->seq; replyState = m->state; gotReply = true;
}
#if defined(ESP8266)
void onRecv(uint8_t* mac, uint8_t* data, uint8_t len) { handleMsg(data, len); }
#elif ESP_ARDUINO_VERSION_MAJOR >= 3
void onRecv(const esp_now_recv_info_t* info, const uint8_t* data, int len) { handleMsg(data, len); }
#else
void onRecv(const uint8_t* mac, const uint8_t* data, int len) { handleMsg(data, len); }
#endif

#ifdef ESP8266
uint16_t battMv() { return 0; }
#else
uint16_t battMv() { return BATT_PIN < 0 ? 0 : analogReadMilliVolts(BATT_PIN) * 2; }
#endif

void send(uint8_t type, uint8_t kind = 0) {
  PbMsg m = {}; m.magic[0] = 'P'; m.magic[1] = 'X'; m.ver = 1; m.type = type;
  m.seq = seq; m.kind = kind; m.batt = battMv();
  esp_now_send(BCAST, (uint8_t*)&m, sizeof(m));   // same call on ESP32 and ESP8266
}

// ask "hello" and wait a moment for the hub's answer
bool helloOn(uint8_t ch, int waitMs) {
  setRadioChannel(ch);
  gotReply = false; send(M_HELLO);
  unsigned long t0 = millis();
  while (!gotReply && millis() - t0 < (unsigned long)waitMs) { drawLight(); delay(5); }
  return gotReply;
}

// the hub sits on the café router's channel; find it
void findHub() {
  if (helloOn(channel, 150)) { lost = false; return; }
  for (uint8_t ch = 1; ch <= 13; ch++) {
    if (helloOn(ch, 120)) { channel = ch; prefs.putUChar("ch", ch); lost = false; Serial.printf("Hub found on channel %d\n", ch); return; }
  }
  lost = true;
}

// ---------------- main ----------------
bool btnDown() { return digitalRead(BTN_PIN) == LOW; }

void setup() {
  Serial.begin(115200);
  pinMode(BTN_PIN, INPUT_PULLUP);
  px.begin(); px.setBrightness(BRIGHT); fill(rgb(120, 0, 255));
  channel = savedChannel();
  seq = randomByte();

  WiFi.mode(WIFI_STA); WiFi.disconnect();
  readMyMac(myMac);
  Serial.printf("Cube ID %02X%02X  (full %02X%02X%02X%02X%02X%02X)\n", myMac[4], myMac[5], myMac[0], myMac[1], myMac[2], myMac[3], myMac[4], myMac[5]);
#ifdef ESP8266
  if (esp_now_init() != 0) { delay(1000); ESP.restart(); }
  esp_now_set_self_role(ESP_NOW_ROLE_COMBO);
  esp_now_register_recv_cb(onRecv);
  esp_now_add_peer(BCAST, ESP_NOW_ROLE_COMBO, channel, NULL, 0);
#else
  if (esp_now_init() != ESP_OK) { delay(1000); ESP.restart(); }
  esp_now_register_recv_cb(onRecv);
  esp_now_peer_info_t p = {}; memcpy(p.peer_addr, BCAST, 6); p.channel = 0; p.encrypt = false; p.ifidx = WIFI_IF_STA;
  esp_now_add_peer(&p);
#endif
  findHub();
}

void loop() {
  // the hub's answers
  if (gotReply) {
    gotReply = false; missed = 0; lost = false; state = replyState;
    if (pendingKind >= 0 && replySeq == seq) pendingKind = -1;        // press delivered
  }

  // button: short press = waiter, hold 2 s = bill
  if (btnDown() && !wasDown) { wasDown = true; pressStart = millis(); longSent = false; }
  if (btnDown() && !longSent && millis() - pressStart > 2000) { longSent = true; seq++; pendingKind = 1; pendingTries = 0; lastTry = 0; state = S_BILL; }
  if (!btnDown() && wasDown) {
    wasDown = false;
    if (!longSent && millis() - pressStart > 40) { seq++; pendingKind = 0; pendingTries = 0; lastTry = 0; if (state != S_BILL) state = S_REQUESTED; }
  }

  // send the press until the hub confirms it (about 6 seconds of tries)
  if (pendingKind >= 0 && millis() - lastTry > 200) {
    lastTry = millis();
    if (++pendingTries > 30) { pendingKind = -1; findHub(); }
    else send(M_PRESS, pendingKind);
  }

  // heartbeat every 2 s: "I'm here, what light should I show?"
  if (pendingKind < 0 && millis() - lastHello > 2000) {
    lastHello = millis();
    if (++missed > 4) { lost = true; findHub(); missed = 0; }
    else send(M_HELLO);
  }

  drawLight();
  delay(10);
}
