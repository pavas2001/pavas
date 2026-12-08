// Pixberry PayPlus Soundbox firmware (ESP32-S3 + MAX98357A I2S amplifier + speaker).
//
// What it does:
//   • Long-polls the Pixberry server (POST /api/payplus/device/poll, X-Device-Key) and, for each payment,
//     plays the list of recorded clips the server sends: chime, "received", "two hundred", "fifty",
//     "rupees", "via UPI" … in the box's language. Then it acknowledges it (POST /api/payplus/device/ack).
//   • Clips are 16-bit PCM WAV files on the LittleFS partition, one folder per language (/en, /hi, /ml).
//     Make them with `npm run payplus-voice` (or record your own), upload with `pio run -t uploadfs`.
//   • BOOT button: short press says the last payment again; hold 2 s to step the volume.
//   • LED: green blink = online, slow red = no Wi-Fi/server, off while speaking.
//
// Set it up once over USB serial (115200 baud): type `help`.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <driver/i2s.h>

#include "ca_cert.h"
#include "config.h"

// ---------------- Settings (stored in flash) ----------------
struct Settings { String ssid, pass, url, key; int localVolume = -1; } cfg;  // localVolume -1 = use the server's
Preferences prefs;
void loadSettings() {
  prefs.begin("payplus", true);
  cfg.ssid = prefs.getString("ssid", "");
  cfg.pass = prefs.getString("pass", "");
  cfg.url = prefs.getString("url", "");
  cfg.key = prefs.getString("key", "");
  cfg.localVolume = prefs.getInt("vol", -1);
  prefs.end();
}
void saveString(const char* k, const String& v) { prefs.begin("payplus", false); prefs.putString(k, v); prefs.end(); }
void saveInt(const char* k, int v) { prefs.begin("payplus", false); prefs.putInt(k, v); prefs.end(); }
bool configured() { return cfg.ssid.length() && cfg.url.length() && cfg.key.length(); }

// ---------------- State ----------------
int serverVolume = 80;
String language = "en";
bool announceOn = true;
JsonDocument lastAnnouncement;  // for "say it again"
bool online = false;

// ---------------- LED ----------------
void led(uint8_t r, uint8_t g, uint8_t b) {
#if LED_IS_RGB
  neopixelWrite(PIN_LED, r, g, b);
#else
  digitalWrite(PIN_LED, (r || g || b) ? HIGH : LOW);
#endif
}
void ledTick() {
  static uint32_t last = 0;
  const uint32_t now = millis();
  if (now - last < 50) return;
  last = now;
  const uint32_t phase = now % 3000;
  if (online) { if (phase < 60) led(0, 40, 0); else led(0, 0, 0); }          // short green blink every 3 s
  else { if (phase < 1500) led(40, 0, 0); else led(0, 0, 0); }               // slow red
}

// ---------------- Audio ----------------
const i2s_port_t I2S_PORT = I2S_NUM_0;
uint32_t currentRate = 0;
void audioBegin() {
  i2s_config_t c = {};
  c.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX);
  c.sample_rate = 16000;
  c.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  c.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
  c.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  c.dma_buf_count = 8;
  c.dma_buf_len = 256;
  c.tx_desc_auto_clear = true;  // silence instead of a buzz when the buffer runs dry
  i2s_pin_config_t p = {};
  p.mck_io_num = I2S_PIN_NO_CHANGE;
  p.bck_io_num = PIN_I2S_BCLK;
  p.ws_io_num = PIN_I2S_LRC;
  p.data_out_num = PIN_I2S_DOUT;
  p.data_in_num = I2S_PIN_NO_CHANGE;
  i2s_driver_install(I2S_PORT, &c, 0, nullptr);
  i2s_set_pin(I2S_PORT, &p);
  currentRate = 16000;
#if PIN_AMP_SD >= 0
  pinMode(PIN_AMP_SD, OUTPUT);
  digitalWrite(PIN_AMP_SD, LOW);  // amp off until there's something to say (no hiss)
#endif
}
void amp(bool on) {
#if PIN_AMP_SD >= 0
  digitalWrite(PIN_AMP_SD, on ? HIGH : LOW);
  if (on) delay(10);
#endif
}
int volume() { return cfg.localVolume >= 0 ? cfg.localVolume : serverVolume; }

// Read a little-endian number from a file
static uint32_t rd32(File& f) { uint8_t b[4]; f.read(b, 4); return b[0] | (b[1] << 8) | (b[2] << 16) | ((uint32_t)b[3] << 24); }
static uint16_t rd16(File& f) { uint8_t b[2]; f.read(b, 2); return b[0] | (b[1] << 8); }

// Play one mono or stereo 16-bit PCM WAV. Returns false if the file is missing or not a format we play.
bool playWav(const String& path) {
  File f = LittleFS.open(path, "r");
  if (!f) return false;
  char tag[5] = {0};
  f.read((uint8_t*)tag, 4);
  if (strcmp(tag, "RIFF")) { f.close(); return false; }
  rd32(f);
  f.read((uint8_t*)tag, 4);
  if (strcmp(tag, "WAVE")) { f.close(); return false; }
  uint16_t fmt = 0, channels = 1, bits = 16;
  uint32_t rate = 16000, dataLen = 0;
  while (f.available() >= 8) {  // walk the chunks: "fmt " then "data" (skipping LIST etc.)
    f.read((uint8_t*)tag, 4);
    const uint32_t len = rd32(f);
    if (!strcmp(tag, "fmt ")) {
      fmt = rd16(f); channels = rd16(f); rate = rd32(f); rd32(f); rd16(f); bits = rd16(f);
      if (len > 16) f.seek(f.position() + (len - 16));
    } else if (!strcmp(tag, "data")) { dataLen = len; break; }
    else f.seek(f.position() + len + (len & 1));
  }
  if (fmt != 1 || bits != 16 || !dataLen || channels < 1 || channels > 2) { f.close(); return false; }
  if (rate != currentRate) { i2s_set_clk(I2S_PORT, rate, I2S_BITS_PER_SAMPLE_16BIT, I2S_CHANNEL_MONO); currentRate = rate; }

  const int32_t gain = map(constrain(volume(), 0, 100), 0, 100, 0, 256);  // software volume, 256 = full
  static int16_t in[512], out[512];
  uint32_t left = dataLen;
  while (left > 0) {
    const size_t want = min<uint32_t>(left, sizeof(in));
    const size_t got = f.read((uint8_t*)in, want);
    if (!got) break;
    left -= got;
    const size_t frames = got / 2 / channels;
    for (size_t i = 0; i < frames; i++) {
      const int32_t s = channels == 2 ? ((int32_t)in[i * 2] + in[i * 2 + 1]) / 2 : in[i];
      out[i] = (int16_t)constrain((s * gain) >> 8, -32768, 32767);
    }
    size_t written;
    i2s_write(I2S_PORT, out, frames * 2, &written, portMAX_DELAY);
  }
  f.close();
  return true;
}
void silence(uint32_t ms) {
  static int16_t zero[256] = {0};
  uint32_t samples = currentRate * ms / 1000;
  size_t written;
  while (samples) { const uint32_t n = min<uint32_t>(samples, 256); i2s_write(I2S_PORT, zero, n * 2, &written, portMAX_DELAY); samples -= n; }
}
// Play the clips for one announcement, from /<lang>/<clip>.wav, falling back to English per clip.
void playClips(JsonArrayConst clips, const String& lang) {
  amp(true);
  led(0, 0, 0);
  int played = 0;
  for (JsonVariantConst c : clips) {
    const String name = c.as<String>();
    if (playWav("/" + lang + "/" + name + ".wav") || (lang != "en" && playWav("/en/" + name + ".wav"))) { played++; silence(CLIP_GAP_MS); }
    else Serial.printf("  (no clip %s)\n", name.c_str());
  }
  if (!played) Serial.println("No voice clips found. Run `npm run payplus-voice` and `pio run -t uploadfs`.");
  silence(120);
  amp(false);
}

// ---------------- Network ----------------
bool ensureWifi(uint32_t timeoutMs = 15000) {
  if (WiFi.status() == WL_CONNECTED) return true;
  if (!cfg.ssid.length()) return false;
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // a soundbox is mains powered; stay responsive
  WiFi.begin(cfg.ssid.c_str(), cfg.pass.c_str());
  const uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < timeoutMs) { ledTick(); delay(100); }
  return WiFi.status() == WL_CONNECTED;
}
// POST {path} with the device key. Returns the HTTP status (or a negative error) and fills `out`.
int post(const char* path, JsonDocument& body, JsonDocument& out, uint32_t timeoutMs) {
  if (!ensureWifi()) return -100;
  String url = cfg.url;
  if (url.endsWith("/")) url.remove(url.length() - 1);
  url += path;
  String payload;
  serializeJson(body, payload);
  HTTPClient http;
  WiFiClientSecure tls;
  WiFiClient plain;
  bool ok;
  if (url.startsWith("https://")) { tls.setCACert(ROOT_CA_PEM); ok = http.begin(tls, url); }
  else ok = http.begin(plain, url);  // plain http: only on a trusted local network
  if (!ok) return -101;
  http.setTimeout(timeoutMs);
  http.setConnectTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", cfg.key);
  const int code = http.POST(payload);
  if (code > 0) {
    const String resp = http.getString();
    out.clear();
    if (deserializeJson(out, resp)) out.clear();
  }
  http.end();
  return code;
}

void ack(int id) {
  JsonDocument b, o;
  b["id"] = id;
  post("/api/payplus/device/ack", b, o, 8000);
}

// One long-poll round. Returns true if the server answered.
bool pollOnce() {
  JsonDocument b, o;
  b["wait"] = POLL_WAIT_S;
  b["rssi"] = WiFi.RSSI();
  b["firmware"] = FIRMWARE_VERSION;
  const int code = post("/api/payplus/device/poll", b, o, HTTP_TIMEOUT_MS);
  if (code == 401) { Serial.println("Server says this key is unknown or the soundbox was removed. Pair it again and set `key`."); return false; }
  if (code != 200) { Serial.printf("Poll failed (%d)\n", code); return false; }
  serverVolume = o["volume"] | serverVolume;
  language = o["language"] | language.c_str();
  announceOn = o["enabled"] | true;
  int lastId = 0;
  for (JsonObjectConst a : o["announcements"].as<JsonArrayConst>()) {
    Serial.printf("Payment #%d: %s\n", (int)(a["id"] | 0), (const char*)(a["text"] | ""));
    playClips(a["clips"].as<JsonArrayConst>(), language);
    lastAnnouncement.set(a);
    lastId = a["id"] | lastId;
  }
  if (lastId) ack(lastId);
  return true;
}

// ---------------- Button ----------------
void checkButton() {
  static bool was = false;
  static uint32_t downAt = 0;
  static bool stepped = false;
  const bool down = digitalRead(PIN_BUTTON) == LOW;
  const uint32_t now = millis();
  if (down && !was) { downAt = now; stepped = false; }
  if (down && !stepped && now - downAt > 2000) {  // hold: next volume step (20 → 40 → … → 100 → 20)
    stepped = true;
    cfg.localVolume = (volume() >= 100 ? 20 : ((volume() / 20) + 1) * 20);
    saveInt("vol", cfg.localVolume);
    Serial.printf("Volume %d\n", cfg.localVolume);
    JsonDocument d;
    d.add("chime");
    playClips(d.as<JsonArrayConst>(), language);
  }
  if (!down && was && !stepped && now - downAt > 40) {  // short press: say the last payment again
    if (!lastAnnouncement.isNull()) playClips(lastAnnouncement["clips"].as<JsonArrayConst>(), language);
    else { JsonDocument d; d.add("chime"); playClips(d.as<JsonArrayConst>(), language); }
  }
  was = down;
}

// ---------------- Serial setup console ----------------
void help() {
  Serial.println(F("\nPixberry PayPlus Soundbox " FIRMWARE_VERSION "\n"
                   "  wifi <ssid> <password>   Wi-Fi network (use quotes-free values; password may contain spaces)\n"
                   "  url <https://…>          Pixberry server address\n"
                   "  key <ppx_…>              soundbox key from PayPlus › Setup › Pair a soundbox\n"
                   "  volume <0-100|auto>      fixed volume on this box, or follow PayPlus settings\n"
                   "  say <rupees>             play an amount locally (checks the speaker and voice pack)\n"
                   "  status                   show settings and connection\n"
                   "  files                    list voice clips on the box\n"
                   "  reboot"));
}
void sayLocal(long rupees) {
  // Same Indian-numbering split as the server (server/payplus.js › numberClips), for the speaker test only
  JsonDocument d;
  d.add("chime"); d.add("received");
  long n = rupees;
  const long crore = n / 10000000, lakh = (n / 100000) % 100, th = (n / 1000) % 100, h = (n / 100) % 10, r = n % 100;
  if (crore) { d.add("n_" + String(crore)); d.add("crore"); }
  if (lakh) { d.add("n_" + String(lakh)); d.add("lakh"); }
  if (th) { d.add("n_" + String(th)); d.add("thousand"); }
  if (h) d.add("h_" + String(h));
  if (r || !n) d.add("n_" + String(r));
  d.add("rupees");
  playClips(d.as<JsonArrayConst>(), language);
}
void readSerial() {
  static String line;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c != '\n' && c != '\r') { if (line.length() < 300) line += c; continue; }
    line.trim();
    if (!line.length()) continue;
    const int sp = line.indexOf(' ');
    const String cmd = sp < 0 ? line : line.substring(0, sp);
    const String arg = sp < 0 ? "" : line.substring(sp + 1);
    if (cmd == "wifi") {
      const int s2 = arg.indexOf(' ');
      cfg.ssid = s2 < 0 ? arg : arg.substring(0, s2);
      cfg.pass = s2 < 0 ? "" : arg.substring(s2 + 1);
      saveString("ssid", cfg.ssid); saveString("pass", cfg.pass);
      WiFi.disconnect();
      Serial.println("Wi-Fi saved.");
    } else if (cmd == "url") { cfg.url = arg; saveString("url", arg); Serial.println("Server saved."); }
    else if (cmd == "key") { cfg.key = arg; saveString("key", arg); Serial.println("Key saved."); }
    else if (cmd == "volume") { cfg.localVolume = arg == "auto" ? -1 : constrain(arg.toInt(), 0, 100); saveInt("vol", cfg.localVolume); Serial.printf("Volume %s\n", arg.c_str()); }
    else if (cmd == "say") sayLocal(arg.toInt());
    else if (cmd == "status") {
      Serial.printf("Wi-Fi: %s (%s, %d dBm)\nServer: %s\nKey: %s\nLanguage: %s · volume %d%s · announcements %s · server %s\n",
                    cfg.ssid.c_str(), WiFi.status() == WL_CONNECTED ? "connected" : "not connected", WiFi.RSSI(), cfg.url.c_str(),
                    cfg.key.length() ? (cfg.key.substring(0, 8) + "…").c_str() : "(none)", language.c_str(), volume(),
                    cfg.localVolume >= 0 ? " (fixed)" : "", announceOn ? "on" : "off", online ? "reachable" : "not reachable");
    } else if (cmd == "files") {
      for (const char* dir : {"/en", "/hi", "/ml"}) {
        File d = LittleFS.open(dir);
        int n = 0; size_t bytes = 0;
        if (d && d.isDirectory()) for (File f = d.openNextFile(); f; f = d.openNextFile()) { n++; bytes += f.size(); }
        Serial.printf("%s: %d clips, %u KB\n", dir, n, (unsigned)(bytes / 1024));
      }
      Serial.printf("Free: %u KB of %u KB\n", (unsigned)((LittleFS.totalBytes() - LittleFS.usedBytes()) / 1024), (unsigned)(LittleFS.totalBytes() / 1024));
    } else if (cmd == "reboot") ESP.restart();
    else help();
    line = "";
  }
}

// ---------------- Main ----------------
void setup() {
  Serial.begin(115200);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
#if !LED_IS_RGB
  pinMode(PIN_LED, OUTPUT);
#endif
  loadSettings();
  if (!LittleFS.begin(false)) Serial.println("Voice storage is empty or unformatted: upload it with `pio run -t uploadfs`.");
  audioBegin();
  delay(300);
  help();
  if (!configured()) Serial.println("\nNot set up yet: set `wifi`, `url` and `key`.");
}

void loop() {
  static uint32_t nextTry = 0, backoff = RETRY_MIN_MS;
  readSerial();
  checkButton();
  ledTick();
  if (!configured() || millis() < nextTry) { delay(10); return; }
  // The long poll blocks for up to POLL_WAIT_S; the button and console are checked between polls.
  online = pollOnce();
  if (online) backoff = RETRY_MIN_MS;
  else { nextTry = millis() + backoff; backoff = min<uint32_t>(backoff * 2, RETRY_MAX_MS); }
}
