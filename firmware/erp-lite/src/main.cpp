// Pixberry Lite — a small café ERP served by an ESP8266, with everything stored on an SD card.
//
//   SD card layout
//     /www/                 the web app (index.html, app.js, app.css; .gz versions are served if present)
//     /erp/config.txt       café settings and Wi-Fi, "key=value" lines (editable on a computer)
//     /erp/users.tsv        staff: name, role, salt, PIN hash
//     /erp/items.tsv        menu and stock
//     /erp/counter.txt      last bill number
//     /erp/sales/YYYYMMDD.tsv   one line per bill, plus a line per voided bill
//     /erp/stock.tsv        every stock movement (sale, void, received, wasted, count)
//
// The API is under /api (see README.md). Logic that doesn't touch hardware is in lib/ErpLogic.
#include <Arduino.h>
#include <ArduinoJson.h>
#include <DNSServer.h>
#include <ESP8266WebServer.h>
#include <ESP8266WiFi.h>
#include <ESP8266mDNS.h>
#include <ErpLogic.h>
#include <SDFS.h>
#include <bearssl/bearssl_hash.h>
#include <sys/time.h>
#include <time.h>

#include <memory>
#include <new>

#include "config.h"

using erp::Bill;
using erp::Item;

static ESP8266WebServer server(HTTP_PORT);
static DNSServer dns;
static bool sdOk = false, apMode = false;

// ======================================================================================
// Settings (/erp/config.txt)
// ======================================================================================
struct Config {
  char name[41] = "My Café";
  char address[81] = "";
  char phone[21] = "";
  char gstin[21] = "";
  char footer[61] = "Thank you! Please visit again.";
  char currency[9] = "₹";
  int32_t utcOffsetMin = 330;  // India
  bool taxInclusive = true;
  int32_t roundTo = 100;           // paise; 100 = round the bill to the nearest rupee
  int32_t cashierDiscountMax = 10;  // percent a cashier may give; admins can give any
  char wifiSsid[33] = "";
  char wifiPass[65] = "";
  char apPass[65] = "pixberry123";
  char hostname[25] = "pixberry";
} cfg;

static const char* CFG_PATH = "/erp/config.txt";

static void copyStr(char* dst, size_t n, const char* src) {
  strncpy(dst, src ? src : "", n - 1);
  dst[n - 1] = 0;
}

static void applyConfigKey(const char* k, const char* v) {
  if (!strcmp(k, "name")) copyStr(cfg.name, sizeof cfg.name, v);
  else if (!strcmp(k, "address")) copyStr(cfg.address, sizeof cfg.address, v);
  else if (!strcmp(k, "phone")) copyStr(cfg.phone, sizeof cfg.phone, v);
  else if (!strcmp(k, "gstin")) copyStr(cfg.gstin, sizeof cfg.gstin, v);
  else if (!strcmp(k, "footer")) copyStr(cfg.footer, sizeof cfg.footer, v);
  else if (!strcmp(k, "currency")) copyStr(cfg.currency, sizeof cfg.currency, v);
  else if (!strcmp(k, "utc_offset_min")) cfg.utcOffsetMin = constrain(atol(v), -720, 840);
  else if (!strcmp(k, "tax_inclusive")) cfg.taxInclusive = atoi(v) != 0;
  else if (!strcmp(k, "round_to")) cfg.roundTo = constrain(atol(v), 1, 1000);
  else if (!strcmp(k, "cashier_discount_max")) cfg.cashierDiscountMax = constrain(atol(v), 0, 100);
  else if (!strcmp(k, "wifi_ssid")) copyStr(cfg.wifiSsid, sizeof cfg.wifiSsid, v);
  else if (!strcmp(k, "wifi_pass")) copyStr(cfg.wifiPass, sizeof cfg.wifiPass, v);
  else if (!strcmp(k, "ap_pass")) copyStr(cfg.apPass, sizeof cfg.apPass, v);
  else if (!strcmp(k, "hostname")) copyStr(cfg.hostname, sizeof cfg.hostname, v);
}

static void loadConfig() {
  File f = SDFS.open(CFG_PATH, "r");
  if (!f) return;
  char line[160];
  while (f.available()) {
    size_t n = f.readBytesUntil('\n', line, sizeof line - 1);
    line[n] = 0;
    char *k, *v;
    if (erp::parseKeyValue(line, k, v)) applyConfigKey(k, v);
  }
  f.close();
}

// Writes the whole file through a temp file, so a power cut never leaves it half-written.
static bool replaceFile(const char* path, const char* tmp) {
  SDFS.remove(path);
  return SDFS.rename(tmp, path);
}

static bool saveConfig() {
  const char* tmp = "/erp/config.tmp";
  File f = SDFS.open(tmp, "w");
  if (!f) return false;
  f.print(F("# Pixberry Lite settings. Edit here or in the app under Settings. Restart after changing Wi-Fi.\n"));
  f.printf("name=%s\naddress=%s\nphone=%s\ngstin=%s\nfooter=%s\ncurrency=%s\n", cfg.name, cfg.address, cfg.phone,
           cfg.gstin, cfg.footer, cfg.currency);
  f.printf("utc_offset_min=%ld\ntax_inclusive=%d\nround_to=%ld\ncashier_discount_max=%ld\n", (long)cfg.utcOffsetMin,
           cfg.taxInclusive ? 1 : 0, (long)cfg.roundTo, (long)cfg.cashierDiscountMax);
  f.printf("wifi_ssid=%s\nwifi_pass=%s\nap_pass=%s\nhostname=%s\n", cfg.wifiSsid, cfg.wifiPass, cfg.apPass, cfg.hostname);
  f.close();
  return replaceFile(CFG_PATH, tmp);
}

// ======================================================================================
// Clock
// ======================================================================================
static bool clockFromBrowser = false;

static bool timeValid() { return time(nullptr) > 1700000000; }

static void setClock(uint64_t epochMs) {
  if (epochMs < 1700000000000ULL) return;
  timeval tv = {(time_t)(epochMs / 1000), (suseconds_t)((epochMs % 1000) * 1000)};
  settimeofday(&tv, nullptr);
  clockFromBrowser = true;
}

static uint32_t todayYmd() { return erp::localYmd((uint32_t)time(nullptr), cfg.utcOffsetMin); }

// ======================================================================================
// Staff (/erp/users.tsv: name  role  salt  hash)
// ======================================================================================
struct User {
  char name[17];
  bool admin;
  char salt[17];
  char hash[65];
};
static User users[MAX_USERS];
static int userCount = 0;
static const char* USERS_PATH = "/erp/users.tsv";
static const char* DEFAULT_PIN = "1234";

static void randomHex(char* out, size_t bytes) {
  uint8_t buf[32];
  bytes = min(bytes, sizeof buf);
  ESP.random(buf, bytes);
  for (size_t i = 0; i < bytes; i++) sprintf(out + i * 2, "%02x", buf[i]);
  out[bytes * 2] = 0;
}

// SHA-256 of salt:pin, stretched so a stolen card can't be brute-forced instantly.
static void hashPin(const char* salt, const char* pin, char out[65]) {
  uint8_t d[32];
  br_sha256_context c;
  br_sha256_init(&c);
  br_sha256_update(&c, salt, strlen(salt));
  br_sha256_update(&c, ":", 1);
  br_sha256_update(&c, pin, strlen(pin));
  br_sha256_out(&c, d);
  for (int i = 0; i < 2000; i++) {
    br_sha256_init(&c);
    br_sha256_update(&c, d, 32);
    br_sha256_update(&c, salt, strlen(salt));
    br_sha256_out(&c, d);
    if ((i & 255) == 0) yield();
  }
  for (int i = 0; i < 32; i++) sprintf(out + i * 2, "%02x", d[i]);
  out[64] = 0;
}

static bool pinMatches(const User& u, const char* pin) {
  char h[65];
  hashPin(u.salt, pin, h);
  uint8_t diff = 0;  // constant-time compare
  for (int i = 0; i < 64; i++) diff |= h[i] ^ u.hash[i];
  return diff == 0;
}

static void setPin(User& u, const char* pin) {
  randomHex(u.salt, 8);
  hashPin(u.salt, pin, u.hash);
}

static bool saveUsers() {
  const char* tmp = "/erp/users.tmp";
  File f = SDFS.open(tmp, "w");
  if (!f) return false;
  for (int i = 0; i < userCount; i++)
    f.printf("%s\t%s\t%s\t%s\n", users[i].name, users[i].admin ? "admin" : "cashier", users[i].salt, users[i].hash);
  f.close();
  return replaceFile(USERS_PATH, tmp);
}

static void loadUsers() {
  userCount = 0;
  File f = SDFS.open(USERS_PATH, "r");
  if (f) {
    char line[160];
    while (f.available() && userCount < MAX_USERS) {
      size_t n = f.readBytesUntil('\n', line, sizeof line - 1);
      line[n] = 0;
      char* p[4];
      if (line[0] == '#' || erp::splitFields(line, '\t', p, 4) < 4 || strlen(p[3]) != 64) continue;
      User& u = users[userCount++];
      erp::cleanText(u.name, sizeof u.name, p[0]);
      u.admin = !strcmp(p[1], "admin");
      copyStr(u.salt, sizeof u.salt, p[2]);
      copyStr(u.hash, sizeof u.hash, p[3]);
    }
    f.close();
  }
  if (userCount == 0) {  // first start: one admin with the default PIN
    User& u = users[userCount++];
    copyStr(u.name, sizeof u.name, "admin");
    u.admin = true;
    setPin(u, DEFAULT_PIN);
    saveUsers();
    Serial.printf("\nCreated user 'admin' with PIN %s. Change it in Settings > Staff.\n", DEFAULT_PIN);
  }
}

static User* findUser(const char* name) {
  for (int i = 0; i < userCount; i++) if (!strcasecmp(users[i].name, name)) return &users[i];
  return nullptr;
}

static int adminCount() {
  int n = 0;
  for (int i = 0; i < userCount; i++) n += users[i].admin;
  return n;
}

// ======================================================================================
// Sessions
// ======================================================================================
struct StaffSession {
  char token[33];
  char user[17];
  bool admin;
  uint32_t lastMs;
};
static StaffSession sessions[MAX_SESSIONS];
static uint8_t loginFails = 0;
static uint32_t lockedUntil = 0;

static StaffSession* newSession(const User& u) {
  StaffSession* s = &sessions[0];
  for (auto& x : sessions) {  // a free slot, or else the one idle longest
    if (!x.token[0]) { s = &x; break; }
    if (millis() - x.lastMs > millis() - s->lastMs) s = &x;
  }
  randomHex(s->token, 16);
  copyStr(s->user, sizeof s->user, u.name);
  s->admin = u.admin;
  s->lastMs = millis();
  return s;
}

static StaffSession* currentSession() {
  const String t = server.header("X-Token");
  if (t.length() != 32) return nullptr;
  for (auto& s : sessions) {
    if (!s.token[0] || strcmp(s.token, t.c_str())) continue;
    if (millis() - s.lastMs > SESSION_IDLE_MS) { s.token[0] = 0; return nullptr; }
    s.lastMs = millis();
    return &s;
  }
  return nullptr;
}

static void endSessionsFor(const char* user) {
  for (auto& s : sessions) if (s.token[0] && !strcasecmp(s.user, user)) s.token[0] = 0;
}

// ======================================================================================
// Responses
// ======================================================================================
static void sendError(int code, const char* msg) {
  char buf[200];
  char m[160];
  erp::jsonStr(m, sizeof m, msg);
  snprintf(buf, sizeof buf, "{\"error\":%s}", m);
  server.send(code, F("application/json"), buf);
}

static void sendOk() { server.send(200, F("application/json"), F("{\"ok\":true}")); }

// Sends a JSON body that may be larger than RAM allows to build at once (chunked transfer).
class JsonOut {
 public:
  void begin(int code = 200) {
    server.sendHeader(F("Cache-Control"), F("no-store"));
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(code, F("application/json"), "");
  }
  void raw(const char* s) {
    size_t len = strlen(s);
    if (n_ + len >= sizeof buf_) flush();
    if (len >= sizeof buf_) { server.sendContent(s, len); return; }
    memcpy(buf_ + n_, s, len);
    n_ += len;
  }
  void str(const char* s) {
    char tmp[2 * 81 + 8];
    if (erp::jsonStr(tmp, sizeof tmp, s) < 0) erp::jsonStr(tmp, sizeof tmp, "");
    raw(tmp);
  }
  void num(long v) {
    char t[16];
    snprintf(t, sizeof t, "%ld", v);
    raw(t);
  }
  void key(const char* k, bool comma = true) {  // ,"k":
    if (comma) raw(",");
    raw("\"");
    raw(k);
    raw("\":");
  }
  void kv(const char* k, const char* v, bool comma = true) { key(k, comma); str(v); }
  void kv(const char* k, long v, bool comma = true) { key(k, comma); num(v); }
  void kb(const char* k, bool v, bool comma = true) { key(k, comma); raw(v ? "true" : "false"); }
  void end() {
    flush();
    server.sendContent("");
  }

 private:
  void flush() {
    if (n_) server.sendContent(buf_, n_);
    n_ = 0;
  }
  char buf_[768];
  size_t n_ = 0;
};

static void writeItem(JsonOut& o, const Item& it) {
  o.kv("id", (long)it.id, false);
  o.kv("name", it.name);
  o.kv("cat", it.cat);
  o.kv("price", (long)it.price);
  o.kv("tax_bp", (long)it.taxBp);
  o.kv("stock", (long)it.stock);
  o.kv("low", (long)it.low);
  o.kb("active", it.active());
  o.kb("track", it.tracked());
}

static void writeBill(JsonOut& o, const Bill& b, bool voided) {
  o.kv("no", (long)b.no, false);
  o.kv("t", (long)b.epoch);
  o.kv("pay", b.pay);
  o.kv("staff", b.staff);
  o.kv("sub", (long)b.subtotal);
  o.kv("disc", (long)b.discount);
  o.kv("tax", (long)b.tax);
  o.kv("round", (long)b.roundOff);
  o.kv("total", (long)b.total);
  o.kb("incl", b.taxInclusive);
  o.kb("voided", voided);
  o.key("lines");
  o.raw("[");
  for (int i = 0; i < b.n; i++) {
    const erp::BillLine& l = b.lines[i];
    o.raw(i ? ",{" : "{");
    o.kv("id", (long)l.id, false);
    o.kv("name", l.name);
    o.kv("qty", (long)l.qty);
    o.kv("price", (long)l.price);
    o.kv("tax_bp", (long)l.taxBp);
    o.raw("}");
  }
  o.raw("]");
}

// ======================================================================================
// Items (/erp/items.tsv)
// ======================================================================================
static erp::ItemTable items;
static const char* ITEMS_PATH = "/erp/items.tsv";

static bool saveItems() {
  const char* tmp = "/erp/items.tmp";
  File f = SDFS.open(tmp, "w");
  if (!f) return false;
  f.print(F("# id\tname\tcategory\tprice_paise\ttax_bp\tstock\tlow\tflags(1=active,2=track stock)\n"));
  char line[160];
  for (int i = 0; i < items.count; i++) {
    erp::formatItem(line, sizeof line, items.items[i]);
    f.print(line);
  }
  f.close();
  return replaceFile(ITEMS_PATH, tmp);
}

static void addDemo(uint16_t id, const char* name, const char* cat, int32_t rupees, int32_t stock) {
  Item it;
  it.id = id;
  copyStr(it.name, sizeof it.name, name);
  copyStr(it.cat, sizeof it.cat, cat);
  it.price = rupees * 100;
  it.taxBp = 500;
  it.stock = stock;
  it.low = stock ? 5 : 0;
  it.flags = erp::ITEM_ACTIVE | (stock ? erp::ITEM_TRACK : 0);
  items.upsert(it);
}

static void loadItems() {
  items.count = 0;
  File f = SDFS.open(ITEMS_PATH, "r");
  if (!f) f = SDFS.open("/erp/items.tmp", "r");  // power was cut mid-save
  if (f) {
    char line[200];
    Item it;
    while (f.available()) {
      size_t n = f.readBytesUntil('\n', line, sizeof line - 1);
      line[n] = 0;
      if (erp::parseItem(line, it) && !items.upsert(it)) {
        Serial.println(F("Item limit reached; the rest of items.tsv was skipped."));
        break;
      }
    }
    f.close();
    return;
  }
  // First start: a small demo menu, so there is something to sell straight away.
  addDemo(1, "Espresso", "Coffee", 90, 0);
  addDemo(2, "Cappuccino", "Coffee", 140, 0);
  addDemo(3, "Cold Coffee", "Coffee", 160, 0);
  addDemo(4, "Masala Chai", "Tea", 60, 0);
  addDemo(5, "Veg Sandwich", "Food", 120, 20);
  addDemo(6, "Chocolate Muffin", "Bakery", 90, 24);
  addDemo(7, "Croissant", "Bakery", 110, 18);
  addDemo(8, "Mineral Water", "Drinks", 20, 48);
  saveItems();
}

// ======================================================================================
// Bills and stock log
// ======================================================================================
static uint32_t lastBillNo = 0;
static Bill bill;                // shared scratch bill (too big for the stack)
static char lineBuf[2600];       // one record line

static const char* COUNTER_PATH = "/erp/counter.txt";

static void loadCounter() {
  File f = SDFS.open(COUNTER_PATH, "r");
  if (f) {
    lastBillNo = f.parseInt();
    f.close();
  }
}

static bool saveCounter() {
  File f = SDFS.open(COUNTER_PATH, "w");
  if (!f) return false;
  f.printf("%lu\n", (unsigned long)lastBillNo);
  f.close();
  return true;
}

static void salesPath(char* out, size_t n, uint32_t ymd) { snprintf(out, n, "/erp/sales/%08lu.tsv", (unsigned long)ymd); }

static void logStock(uint16_t id, int32_t delta, int32_t after, const char* reason, const char* staff) {
  File f = SDFS.open("/erp/stock.tsv", "a");
  if (!f) return;
  char r[41];
  erp::cleanText(r, sizeof r, reason);
  f.printf("%lu\t%u\t%ld\t%ld\t%s\t%s\n", (unsigned long)time(nullptr), id, (long)delta, (long)after, r, staff);
  f.close();
}

static uint32_t parseYmdArg(const char* name) {
  if (!server.hasArg(name)) return todayYmd();
  const uint32_t v = strtoul(server.arg(name).c_str(), nullptr, 10);
  return erp::dayFromYmd(v) >= 0 ? v : 0;
}

// Reads the bill numbers voided in one day's file.
static int readVoids(File& f, uint32_t* out, int max) {
  int n = 0;
  f.seek(0);
  while (f.available()) {
    size_t len = f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);
    lineBuf[len] = 0;
    uint32_t no = erp::voidedBillNo(lineBuf);
    if (no && n < max) out[n++] = no;
  }
  f.seek(0);
  return n;
}

static bool contains(const uint32_t* a, int n, uint32_t v) {
  for (int i = 0; i < n; i++) if (a[i] == v) return true;
  return false;
}

// Recent submit keys, so a retried "Charge" never makes a second bill.
struct SubmitKey {
  char key[25];
  uint32_t no;
  uint32_t ymd;
};
static SubmitKey recentKeys[16];
static uint8_t recentKeyPos = 0;

// ======================================================================================
// Request helpers
// ======================================================================================
static StaffSession* auth(bool needAdmin = false) {
  StaffSession* s = currentSession();
  if (!s) { sendError(401, "Please sign in"); return nullptr; }
  if (needAdmin && !s->admin) { sendError(403, "Only an admin can do this"); return nullptr; }
  return s;
}

static bool readJson(JsonDocument& doc) {
  if (!server.hasArg("plain")) { sendError(400, "Expected a JSON body"); return false; }
  if (deserializeJson(doc, server.arg("plain"))) { sendError(400, "Invalid JSON"); return false; }
  return true;
}

// ======================================================================================
// API: public
// ======================================================================================
static void apiInfo() {
  JsonOut o;
  o.begin();
  o.raw("{");
  o.kv("name", cfg.name, false);
  o.kv("currency", cfg.currency);
  o.kv("version", FIRMWARE_VERSION);
  o.kb("clock_ok", timeValid());
  o.kb("sd_ok", sdOk);
  o.key("users");
  o.raw("[");
  for (int i = 0; i < userCount; i++) {
    if (i) o.raw(",");
    o.str(users[i].name);
  }
  o.raw("]}");
  o.end();
}

static void apiLogin() {
  JsonDocument doc;
  if (!readJson(doc)) return;
  if (lockedUntil && (int32_t)(millis() - lockedUntil) < 0) { sendError(429, "Too many wrong PINs. Wait a minute."); return; }
  User* u = findUser(doc["user"] | "");
  const char* pin = doc["pin"] | "";
  if (!u || strlen(pin) < 4 || !pinMatches(*u, pin)) {
    if (++loginFails >= LOGIN_FAILS_BEFORE_LOCK) { lockedUntil = millis() + LOGIN_LOCK_MS; loginFails = 0; }
    sendError(401, "Wrong name or PIN");
    return;
  }
  loginFails = 0;
  lockedUntil = 0;
  if (!timeValid()) setClock(doc["now"] | (uint64_t)0);
  StaffSession* s = newSession(*u);
  JsonOut o;
  o.begin();
  o.raw("{");
  o.kv("token", s->token, false);
  o.kv("user", s->user);
  o.kb("admin", s->admin);
  o.kb("default_pin", !strcmp(pin, DEFAULT_PIN));
  o.raw("}");
  o.end();
}

static void apiLogout() {
  if (StaffSession* s = currentSession()) s->token[0] = 0;
  sendOk();
}

// ======================================================================================
// API: items and stock
// ======================================================================================
static void apiItems() {
  if (!auth()) return;
  JsonOut o;
  o.begin();
  o.raw("[");
  for (int i = 0; i < items.count; i++) {
    o.raw(i ? ",{" : "{");
    writeItem(o, items.items[i]);
    o.raw("}");
  }
  o.raw("]");
  o.end();
}

static void apiItemSave() {
  StaffSession* s = auth(true);
  if (!s) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  Item it;
  const long id = doc["id"] | 0L;
  const Item* old = id ? items.find((uint16_t)id) : nullptr;
  if (id && !old) { sendError(404, "Item not found"); return; }
  if (old) it = *old;
  else it.id = items.nextId();
  if (!old && items.count >= erp::MAX_ITEMS) { sendError(409, "The item list is full"); return; }
  if (!doc["name"].isNull()) erp::cleanText(it.name, sizeof it.name, doc["name"] | "");
  if (!doc["cat"].isNull()) erp::cleanText(it.cat, sizeof it.cat, doc["cat"] | "");
  if (!it.name[0]) { sendError(400, "Give the item a name"); return; }
  if (!doc["price"].isNull()) it.price = doc["price"] | 0L;
  if (it.price < 0 || it.price > 10000000) { sendError(400, "Price is out of range"); return; }
  if (!doc["tax_bp"].isNull()) it.taxBp = constrain(doc["tax_bp"] | 0L, 0L, 10000L);
  if (!doc["low"].isNull()) it.low = doc["low"] | 0L;
  if (!doc["active"].isNull()) it.flags = (it.flags & ~erp::ITEM_ACTIVE) | ((doc["active"] | true) ? erp::ITEM_ACTIVE : 0);
  if (!doc["track"].isNull()) it.flags = (it.flags & ~erp::ITEM_TRACK) | ((doc["track"] | false) ? erp::ITEM_TRACK : 0);
  if (!old && !doc["stock"].isNull()) it.stock = doc["stock"] | 0L;  // later changes go through /api/stock
  items.upsert(it);
  if (!saveItems()) { sendError(500, "Couldn't write to the SD card"); return; }
  if (!old && it.tracked() && it.stock) logStock(it.id, it.stock, it.stock, "opening stock", s->user);
  JsonOut o;
  o.begin();
  o.raw("{");
  writeItem(o, it);
  o.raw("}");
  o.end();
}

static void apiItemDelete() {
  if (!auth(true)) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  if (!items.remove((uint16_t)(doc["id"] | 0L))) { sendError(404, "Item not found"); return; }
  if (!saveItems()) { sendError(500, "Couldn't write to the SD card"); return; }
  sendOk();
}

// {id, delta, reason} adds or removes stock; {id, set, reason} records a stock count.
static void apiStock() {
  StaffSession* s = auth();
  if (!s) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  Item* it = items.find((uint16_t)(doc["id"] | 0L));
  if (!it) { sendError(404, "Item not found"); return; }
  int32_t delta;
  const char* reason = doc["reason"] | "adjusted";
  if (!doc["set"].isNull()) delta = (int32_t)(doc["set"] | 0L) - it->stock;
  else delta = doc["delta"] | 0L;
  if (labs(delta) > 1000000) { sendError(400, "Quantity is out of range"); return; }
  it->stock += delta;
  it->flags |= erp::ITEM_TRACK;
  if (!saveItems()) { it->stock -= delta; sendError(500, "Couldn't write to the SD card"); return; }
  logStock(it->id, delta, it->stock, reason, s->user);
  JsonOut o;
  o.begin();
  o.raw("{");
  writeItem(o, *it);
  o.raw("}");
  o.end();
}

// The latest stock movements (newest last), read from the end of the log.
static void apiStockLog() {
  if (!auth()) return;
  File f = SDFS.open("/erp/stock.tsv", "r");
  JsonOut o;
  o.begin();
  o.raw("[");
  if (f) {
    const size_t back = 6000;
    if (f.size() > back) {
      f.seek(f.size() - back);
      f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);  // skip the partial line
    }
    bool first = true;
    char line[200];
    while (f.available()) {
      size_t n = f.readBytesUntil('\n', line, sizeof line - 1);
      line[n] = 0;
      char* p[6];
      if (erp::splitFields(line, '\t', p, 6) < 6) continue;
      const Item* it = items.find((uint16_t)atol(p[1]));
      o.raw(first ? "{" : ",{");
      first = false;
      o.kv("t", atol(p[0]), false);
      o.kv("id", atol(p[1]));
      o.kv("name", it ? it->name : "(deleted item)");
      o.kv("delta", atol(p[2]));
      o.kv("after", atol(p[3]));
      o.kv("reason", p[4]);
      o.kv("staff", p[5]);
      o.raw("}");
    }
    f.close();
  }
  o.raw("]");
  o.end();
}

// ======================================================================================
// API: bills
// ======================================================================================
static void apiBillCreate() {
  StaffSession* s = auth();
  if (!s) return;
  if (!sdOk) { sendError(503, "No SD card"); return; }
  if (!timeValid()) { sendError(409, "The clock isn't set yet. Sign out and in again."); return; }
  JsonDocument doc;
  if (!readJson(doc)) return;

  // A retry of a bill that was already saved returns the same bill.
  const char* key = doc["key"] | "";
  if (key[0]) {
    for (auto& k : recentKeys) {
      if (k.no && !strncmp(k.key, key, sizeof k.key - 1)) {
        char path[32];
        salesPath(path, sizeof path, k.ymd);
        File f = SDFS.open(path, "r");
        while (f && f.available()) {
          size_t n = f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);
          lineBuf[n] = 0;
          if (erp::parseBill(lineBuf, bill) && bill.no == k.no) {
            f.close();
            JsonOut o;
            o.begin();
            o.raw("{");
            writeBill(o, bill, false);
            o.raw(",\"repeat\":true}");
            o.end();
            return;
          }
        }
        if (f) f.close();
      }
    }
  }

  bill = Bill();
  JsonArray lines = doc["lines"];
  for (JsonObject l : lines) {
    const uint16_t id = (uint16_t)(l["id"] | 0L);
    const long qty = l["qty"] | 0L;
    const Item* it = items.find(id);
    if (!it || !it->active()) { sendError(400, "An item on the bill is no longer on the menu. Refresh and try again."); return; }
    if (qty < 1 || qty > 999) { sendError(400, "Quantity must be 1–999"); return; }
    int k = 0;
    for (; k < bill.n; k++) if (bill.lines[k].id == id) break;
    if (k == bill.n) {
      if (bill.n >= erp::MAX_LINES) { sendError(400, "Too many different items on one bill"); return; }
      erp::BillLine& bl = bill.lines[bill.n++];
      bl.id = id;
      bl.price = it->price;
      bl.taxBp = it->taxBp;
      copyStr(bl.name, sizeof bl.name, it->name);
    }
    bill.lines[k].qty += qty;
  }
  if (!bill.n) { sendError(400, "The bill is empty"); return; }

  const char* pay = doc["pay"] | "cash";
  erp::cleanText(bill.pay, sizeof bill.pay, pay);
  if (!bill.pay[0]) copyStr(bill.pay, sizeof bill.pay, "cash");
  copyStr(bill.staff, sizeof bill.staff, s->user);
  const long discBp = doc["disc_bp"] | 0L, discFlat = doc["disc"] | 0L;
  if (discBp < 0 || discFlat < 0) { sendError(400, "Discount can't be negative"); return; }
  erp::computeBill(bill, cfg.taxInclusive, discBp, discFlat, cfg.roundTo);
  if (!s->admin && (int64_t)bill.discount * 100 > (int64_t)bill.subtotal * cfg.cashierDiscountMax) {
    char msg[80];
    snprintf(msg, sizeof msg, "Discounts above %ld%% need an admin", (long)cfg.cashierDiscountMax);
    sendError(403, msg);
    return;
  }

  bill.no = lastBillNo + 1;
  bill.epoch = (uint32_t)time(nullptr);
  const uint32_t ymd = erp::localYmd(bill.epoch, cfg.utcOffsetMin);
  char path[32];
  salesPath(path, sizeof path, ymd);
  if (erp::formatBill(lineBuf, sizeof lineBuf, bill) < 0) { sendError(400, "The bill is too long"); return; }
  // Reserve the number first: after a power cut a number may be skipped, but never used twice.
  lastBillNo = bill.no;
  if (!saveCounter()) {
    lastBillNo--;
    sendError(500, "Couldn't save the bill to the SD card. Nothing was charged.");
    return;
  }
  File f = SDFS.open(path, "a+");  // read+write, positioned at the end
  bool ok = f;
  if (ok && f.size() > 0) {  // a line left half-written by a power cut must not run into this one
    f.seek(f.size() - 1);
    if (f.read() != '\n') ok = f.print('\n') == 1;
  }
  if (ok) ok = f.print(lineBuf) == strlen(lineBuf);
  if (f) f.close();
  if (!ok) {
    sendError(500, "Couldn't save the bill to the SD card. Nothing was charged.");
    return;
  }
  if (key[0]) {
    SubmitKey& k = recentKeys[recentKeyPos++ % 16];
    copyStr(k.key, sizeof k.key, key);
    k.no = bill.no;
    k.ymd = ymd;
  }

  // Take sold items out of stock.
  char reason[24];
  snprintf(reason, sizeof reason, "sale #%lu", (unsigned long)bill.no);
  bool changed = false;
  for (int i = 0; i < bill.n; i++) {
    Item* it = items.find(bill.lines[i].id);
    if (it && it->tracked()) {
      it->stock -= bill.lines[i].qty;
      logStock(it->id, -bill.lines[i].qty, it->stock, reason, s->user);
      changed = true;
    }
  }
  if (changed) saveItems();

  JsonOut o;
  o.begin();
  o.raw("{");
  writeBill(o, bill, false);
  o.key("low_stock");
  o.raw("[");
  bool first = true;
  for (int i = 0; i < bill.n; i++) {
    const Item* it = items.find(bill.lines[i].id);
    if (it && it->isLow()) {
      if (!first) o.raw(",");
      first = false;
      o.str(it->name);
    }
  }
  o.raw("]}");
  o.end();
}

static void apiBills() {
  if (!auth()) return;
  const uint32_t ymd = parseYmdArg("date");
  if (!ymd) { sendError(400, "Bad date"); return; }
  char path[32];
  salesPath(path, sizeof path, ymd);
  File f = SDFS.open(path, "r");
  static uint32_t voids[64];
  const int nv = f ? readVoids(f, voids, 64) : 0;
  JsonOut o;
  o.begin();
  o.raw("[");
  bool first = true;
  while (f && f.available()) {
    size_t n = f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);
    lineBuf[n] = 0;
    if (!erp::parseBill(lineBuf, bill)) continue;
    o.raw(first ? "{" : ",{");
    first = false;
    writeBill(o, bill, contains(voids, nv, bill.no));
    o.raw("}");
    yield();
  }
  if (f) f.close();
  o.raw("]");
  o.end();
}

static void apiBillVoid() {
  StaffSession* s = auth(true);
  if (!s) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  const uint32_t ymd = doc["date"] | 0UL, no = doc["no"] | 0UL;
  char reason[41];
  erp::cleanText(reason, sizeof reason, doc["reason"] | "");
  if (!reason[0]) { sendError(400, "Give a reason"); return; }
  char path[32];
  salesPath(path, sizeof path, ymd);
  File f = SDFS.open(path, "r");
  if (!f) { sendError(404, "Bill not found"); return; }
  static uint32_t voids[64];
  const int nv = readVoids(f, voids, 64);
  bool found = false;
  while (f.available()) {
    size_t n = f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);
    lineBuf[n] = 0;
    if (erp::parseBill(lineBuf, bill) && bill.no == no) { found = true; break; }
  }
  f.close();
  if (!found) { sendError(404, "Bill not found"); return; }
  if (contains(voids, nv, no)) { sendError(409, "This bill is already voided"); return; }
  f = SDFS.open(path, "a");
  if (!f) { sendError(500, "Couldn't write to the SD card"); return; }
  f.printf("V\t%lu\t%lu\t%s\t%s\n", (unsigned long)no, (unsigned long)time(nullptr), s->user, reason);
  f.close();
  // Put the items back in stock.
  char why[24];
  snprintf(why, sizeof why, "void #%lu", (unsigned long)no);
  bool changed = false;
  for (int i = 0; i < bill.n; i++) {
    Item* it = items.find(bill.lines[i].id);
    if (it && it->tracked()) {
      it->stock += bill.lines[i].qty;
      logStock(it->id, bill.lines[i].qty, it->stock, why, s->user);
      changed = true;
    }
  }
  if (changed) saveItems();
  sendOk();
}

// ======================================================================================
// API: reports
// ======================================================================================
static void apiReport() {
  if (!auth()) return;
  const uint32_t from = parseYmdArg("from"), to = server.hasArg("to") ? parseYmdArg("to") : from;
  if (!from || !to) { sendError(400, "Bad date"); return; }
  const int32_t d0 = erp::dayFromYmd(from), d1 = erp::dayFromYmd(to);
  if (d1 < d0 || d1 - d0 >= MAX_REPORT_DAYS) { sendError(400, "Pick a range of up to 92 days"); return; }
  // ~9 KB, so it lives on the heap only while a report is being made.
  struct Day { uint32_t ymd; int32_t net; uint32_t bills; };
  struct Work { erp::Report report; Day days[MAX_REPORT_DAYS]; uint32_t voids[64]; };
  std::unique_ptr<Work> w(new (std::nothrow) Work());
  if (!w) { sendError(503, "Not enough memory for this report. Try a shorter range."); return; }
  erp::Report& report = w->report;
  Day* days = w->days;
  uint32_t* voids = w->voids;
  int nDays = 0;
  for (int32_t d = d0; d <= d1; d++) {
    const uint32_t ymd = erp::ymdFromDay(d);
    char path[32];
    salesPath(path, sizeof path, ymd);
    Day& day = days[nDays++];
    day = {ymd, 0, 0};
    File f = SDFS.open(path, "r");
    if (!f) continue;
    const int nv = readVoids(f, voids, 64);
    while (f.available()) {
      size_t n = f.readBytesUntil('\n', lineBuf, sizeof lineBuf - 1);
      lineBuf[n] = 0;
      if (!erp::parseBill(lineBuf, bill)) continue;
      if (contains(voids, nv, bill.no)) { report.voided++; continue; }
      report.add(bill, erp::localHour(bill.epoch, cfg.utcOffsetMin));
      day.net += bill.total;
      day.bills++;
      yield();
    }
    f.close();
  }
  report.sortItems();

  JsonOut o;
  o.begin();
  o.raw("{");
  o.kv("from", (long)from, false);
  o.kv("to", (long)to);
  o.kv("bills", (long)report.bills);
  o.kv("voided", (long)report.voided);
  o.kv("gross", (long)report.gross);
  o.kv("discount", (long)report.discount);
  o.kv("tax", (long)report.tax);
  o.kv("round", (long)report.roundOff);
  o.kv("net", (long)report.net);
  o.key("hours");
  o.raw("[");
  for (int h = 0; h < 24; h++) {
    if (h) o.raw(",");
    o.num(report.hours[h]);
  }
  o.raw("]");
  o.key("days");
  o.raw("[");
  for (int i = 0; i < nDays; i++) {
    o.raw(i ? ",{" : "{");
    o.kv("date", (long)days[i].ymd, false);
    o.kv("net", (long)days[i].net);
    o.kv("bills", (long)days[i].bills);
    o.raw("}");
  }
  o.raw("]");
  o.key("pay");
  o.raw("[");
  for (int i = 0; i < report.nPays; i++) {
    o.raw(i ? ",{" : "{");
    o.kv("pay", report.pays[i].pay, false);
    o.kv("bills", (long)report.pays[i].bills);
    o.kv("amount", (long)report.pays[i].amount);
    o.raw("}");
  }
  o.raw("]");
  o.key("items");
  o.raw("[");
  for (int i = 0; i < report.nItems; i++) {
    o.raw(i ? ",{" : "{");
    o.kv("id", (long)report.items[i].id, false);
    o.kv("name", report.items[i].name);
    o.kv("qty", (long)report.items[i].qty);
    o.kv("amount", (long)report.items[i].amount);
    o.raw("}");
  }
  o.raw("]}");
  o.end();
}

// ======================================================================================
// API: settings, staff, system
// ======================================================================================
static void apiSettingsGet() {
  if (!auth()) return;
  JsonOut o;
  o.begin();
  o.raw("{");
  o.kv("name", cfg.name, false);
  o.kv("address", cfg.address);
  o.kv("phone", cfg.phone);
  o.kv("gstin", cfg.gstin);
  o.kv("footer", cfg.footer);
  o.kv("currency", cfg.currency);
  o.kv("utc_offset_min", (long)cfg.utcOffsetMin);
  o.kb("tax_inclusive", cfg.taxInclusive);
  o.kv("round_to", (long)cfg.roundTo);
  o.kv("cashier_discount_max", (long)cfg.cashierDiscountMax);
  o.kv("wifi_ssid", cfg.wifiSsid);
  o.kb("wifi_pass_set", cfg.wifiPass[0] != 0);
  o.kv("hostname", cfg.hostname);
  o.raw("}");
  o.end();
}

static void apiSettingsSave() {
  if (!auth(true)) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  static const char* keys[] = {"name", "address", "phone", "gstin", "footer", "currency", "wifi_ssid", "wifi_pass",
                               "ap_pass", "hostname"};
  char clean[81];
  for (const char* k : keys) {
    if (doc[k].isNull()) continue;
    erp::cleanText(clean, sizeof clean, doc[k] | "");
    if (!strcmp(k, "ap_pass") && strlen(clean) < 8) { sendError(400, "The hotspot password needs at least 8 characters"); return; }
    if (!strcmp(k, "wifi_pass") && !clean[0] && !doc["wifi_ssid"].isNull() && !(doc["wifi_ssid"] | "")[0]) continue;
    applyConfigKey(k, clean);
  }
  if (!doc["utc_offset_min"].isNull()) cfg.utcOffsetMin = constrain(doc["utc_offset_min"] | 330L, -720L, 840L);
  if (!doc["tax_inclusive"].isNull()) cfg.taxInclusive = doc["tax_inclusive"] | true;
  if (!doc["round_to"].isNull()) cfg.roundTo = constrain(doc["round_to"] | 100L, 1L, 1000L);
  if (!doc["cashier_discount_max"].isNull()) cfg.cashierDiscountMax = constrain(doc["cashier_discount_max"] | 10L, 0L, 100L);
  if (!saveConfig()) { sendError(500, "Couldn't write to the SD card"); return; }
  configTime(cfg.utcOffsetMin * 60, 0, "pool.ntp.org", "time.google.com");
  apiSettingsGet();
}

static void apiUsers() {
  if (!auth(true)) return;
  JsonOut o;
  o.begin();
  o.raw("[");
  for (int i = 0; i < userCount; i++) {
    o.raw(i ? ",{" : "{");
    o.kv("name", users[i].name, false);
    o.kb("admin", users[i].admin);
    o.raw("}");
  }
  o.raw("]");
  o.end();
}

// {name, pin?, admin?} creates a user or changes one. Anyone may change their own PIN.
static void apiUserSave() {
  StaffSession* s = auth();
  if (!s) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  char name[17];
  erp::cleanText(name, sizeof name, doc["name"] | "");
  const char* pin = doc["pin"] | "";
  const bool self = !strcasecmp(name, s->user);
  if (!s->admin && !self) { sendError(403, "Only an admin can do this"); return; }
  if (!name[0]) { sendError(400, "Give a name"); return; }
  if (pin[0] && (strlen(pin) < 4 || strlen(pin) > 12 || strspn(pin, "0123456789") != strlen(pin))) {
    sendError(400, "The PIN must be 4–12 digits");
    return;
  }
  User* u = findUser(name);
  if (!u) {
    if (!s->admin) { sendError(403, "Only an admin can do this"); return; }
    if (userCount >= MAX_USERS) { sendError(409, "The staff list is full"); return; }
    if (!pin[0]) { sendError(400, "Give the new user a PIN"); return; }
    u = &users[userCount++];
    copyStr(u->name, sizeof u->name, name);
    u->admin = false;
  }
  if (s->admin && !doc["admin"].isNull()) {
    const bool admin = doc["admin"] | false;
    if (!admin && u->admin && adminCount() <= 1) { sendError(409, "Keep at least one admin"); return; }
    u->admin = admin;
  }
  if (pin[0]) setPin(*u, pin);
  if (!saveUsers()) { sendError(500, "Couldn't write to the SD card"); return; }
  if (pin[0] && !self) endSessionsFor(u->name);
  sendOk();
}

static void apiUserDelete() {
  StaffSession* s = auth(true);
  if (!s) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  User* u = findUser(doc["name"] | "");
  if (!u) { sendError(404, "User not found"); return; }
  if (!strcasecmp(u->name, s->user)) { sendError(409, "You can't remove yourself"); return; }
  if (u->admin && adminCount() <= 1) { sendError(409, "Keep at least one admin"); return; }
  endSessionsFor(u->name);
  const int i = u - users;
  for (int j = i; j + 1 < userCount; j++) users[j] = users[j + 1];
  userCount--;
  if (!saveUsers()) { sendError(500, "Couldn't write to the SD card"); return; }
  sendOk();
}

static void apiSystem() {
  if (!auth()) return;
  fs::FSInfo64 fi = {};
  if (sdOk) SDFS.info64(fi);
  JsonOut o;
  o.begin();
  o.raw("{");
  o.kv("version", FIRMWARE_VERSION, false);
  o.kv("uptime_s", (long)(millis() / 1000));
  o.kv("heap", (long)ESP.getFreeHeap());
  o.kv("heap_block", (long)ESP.getMaxFreeBlockSize());
  o.kb("sd_ok", sdOk);
  o.kv("sd_total_mb", (long)(fi.totalBytes >> 20));
  o.kv("sd_used_mb", (long)(fi.usedBytes >> 20));
  o.kv("items", (long)items.count);
  o.kv("items_max", (long)erp::MAX_ITEMS);
  o.kv("last_bill", (long)lastBillNo);
  o.kv("time", (long)time(nullptr));
  o.kv("clock", !timeValid() ? "not set" : clockFromBrowser ? "from a browser" : "internet (NTP)");
  o.kv("wifi", WiFi.status() == WL_CONNECTED ? WiFi.SSID().c_str() : "");
  o.kv("ip", WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "");
  o.kv("rssi", WiFi.status() == WL_CONNECTED ? (long)WiFi.RSSI() : 0L);
  o.kb("hotspot", apMode);
  o.kv("hotspot_ip", apMode ? WiFi.softAPIP().toString().c_str() : "");
  o.kv("hostname", cfg.hostname);
  o.raw("}");
  o.end();
}

static void apiClock() {
  if (!auth()) return;
  JsonDocument doc;
  if (!readJson(doc)) return;
  if (!timeValid() || clockFromBrowser) setClock(doc["now"] | (uint64_t)0);
  sendOk();
}

static void apiRestart() {
  if (!auth(true)) return;
  sendOk();
  delay(300);
  ESP.restart();
}

// Raw files for backups and spreadsheets.
static void apiExport() {
  if (!auth(true)) return;
  const String what = server.arg("file");
  char path[32];
  char name[40];
  if (what == "items") { copyStr(path, sizeof path, ITEMS_PATH); copyStr(name, sizeof name, "items.tsv"); }
  else if (what == "stock") { copyStr(path, sizeof path, "/erp/stock.tsv"); copyStr(name, sizeof name, "stock.tsv"); }
  else if (what == "sales") {
    const uint32_t ymd = parseYmdArg("date");
    if (!ymd) { sendError(400, "Bad date"); return; }
    salesPath(path, sizeof path, ymd);
    snprintf(name, sizeof name, "sales-%08lu.tsv", (unsigned long)ymd);
  } else { sendError(400, "file must be items, stock or sales"); return; }
  File f = SDFS.open(path, "r");
  if (!f) { sendError(404, "Nothing saved yet"); return; }
  server.sendHeader(F("Content-Disposition"), String(F("attachment; filename=\"")) + name + '"');
  server.streamFile(f, F("text/tab-separated-values"));
  f.close();
}

// ======================================================================================
// Pages
// ======================================================================================
static const char NO_SD_PAGE[] PROGMEM = R"HTML(<!doctype html><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Pixberry Lite</title>
<body style="font:16px system-ui;max-width:34em;margin:2em auto;padding:0 16px">
<h1>Pixberry Lite</h1><p><b>The SD card or its web files weren't found.</b></p>
<ol><li>Format a micro-SD card as FAT32.</li><li>Copy the contents of <code>firmware/erp-lite/sd/</code> to the card, so it has a <code>www</code> folder at the top.</li>
<li>Put the card in the reader and restart the board.</li></ol>
<p>Check the wiring (CS on D8) if the card is in and this page still shows.</p>)HTML";

static void handleNotFound() {
  const String& uri = server.uri();
  if (uri.startsWith("/api/")) { sendError(404, "Unknown API call"); return; }
  if (!sdOk || !SDFS.exists("/www/index.html")) { server.send_P(200, "text/html", NO_SD_PAGE); return; }
  // Captive portal and unknown paths: open the app.
  server.sendHeader(F("Location"), String(F("http://")) + server.client().localIP().toString() + "/", true);
  server.send(302, F("text/plain"), "");
}

static void setupRoutes() {
  server.collectHeaders("X-Token");
  server.on("/api/info", HTTP_GET, apiInfo);
  server.on("/api/login", HTTP_POST, apiLogin);
  server.on("/api/logout", HTTP_POST, apiLogout);
  server.on("/api/clock", HTTP_POST, apiClock);
  server.on("/api/items", HTTP_GET, apiItems);
  server.on("/api/items", HTTP_POST, apiItemSave);
  server.on("/api/items/delete", HTTP_POST, apiItemDelete);
  server.on("/api/stock", HTTP_POST, apiStock);
  server.on("/api/stock/log", HTTP_GET, apiStockLog);
  server.on("/api/bills", HTTP_GET, apiBills);
  server.on("/api/bills", HTTP_POST, apiBillCreate);
  server.on("/api/bills/void", HTTP_POST, apiBillVoid);
  server.on("/api/report", HTTP_GET, apiReport);
  server.on("/api/settings", HTTP_GET, apiSettingsGet);
  server.on("/api/settings", HTTP_POST, apiSettingsSave);
  server.on("/api/users", HTTP_GET, apiUsers);
  server.on("/api/users", HTTP_POST, apiUserSave);
  server.on("/api/users/delete", HTTP_POST, apiUserDelete);
  server.on("/api/system", HTTP_GET, apiSystem);
  server.on("/api/restart", HTTP_POST, apiRestart);
  server.on("/api/export", HTTP_GET, apiExport);
  server.on("/healthz", HTTP_GET, [] { server.send(200, F("text/plain"), sdOk ? F("ok") : F("no sd card")); });
  if (sdOk) server.serveStatic("/", SDFS, "/www/", "max-age=300");
  server.onNotFound(handleNotFound);
}

// ======================================================================================
// Wi-Fi
// ======================================================================================
static void startHotspot() {
  WiFi.mode(cfg.wifiSsid[0] ? WIFI_AP_STA : WIFI_AP);  // keep trying the router in the background
  const char* pass = strlen(cfg.apPass) >= 8 ? cfg.apPass : nullptr;
  WiFi.softAP(DEFAULT_AP_SSID, pass);
  dns.start(53, "*", WiFi.softAPIP());  // any address opens the app (captive portal)
  apMode = true;
  Serial.printf("Hotspot \"%s\" (password: %s) -> http://%s/\n", DEFAULT_AP_SSID, pass ? pass : "none",
                WiFi.softAPIP().toString().c_str());
}

static void startWifi() {
  WiFi.persistent(false);
  WiFi.hostname(cfg.hostname);
  if (cfg.wifiSsid[0]) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(cfg.wifiSsid, cfg.wifiPass);
    Serial.printf("Connecting to %s", cfg.wifiSsid);
    const uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < WIFI_CONNECT_TIMEOUT_MS) {
      delay(250);
      Serial.print('.');
      digitalWrite(PIN_LED, !digitalRead(PIN_LED));
    }
    Serial.println();
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("Wi-Fi connected: http://%s/  or  http://%s.local/\n", WiFi.localIP().toString().c_str(), cfg.hostname);
  } else {
    if (cfg.wifiSsid[0]) Serial.println(F("Couldn't join the Wi-Fi; starting the hotspot instead."));
    startHotspot();
  }
  if (MDNS.begin(cfg.hostname)) MDNS.addService("http", "tcp", HTTP_PORT);
  configTime(cfg.utcOffsetMin * 60, 0, "pool.ntp.org", "time.google.com");
}

// ======================================================================================
// Serial console
// ======================================================================================
static void printStatus() {
  Serial.printf("Pixberry Lite %s | SD %s | items %d | last bill %lu | heap %u\n", FIRMWARE_VERSION, sdOk ? "ok" : "MISSING",
                items.count, (unsigned long)lastBillNo, ESP.getFreeHeap());
  if (WiFi.status() == WL_CONNECTED) Serial.printf("Wi-Fi %s  http://%s/  http://%s.local/\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(), cfg.hostname);
  if (apMode) Serial.printf("Hotspot %s  http://%s/\n", DEFAULT_AP_SSID, WiFi.softAPIP().toString().c_str());
  Serial.printf("Clock: %s\n", timeValid() ? "set" : "not set");
}

static void handleSerial() {
  static char buf[128];
  static uint8_t n = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c != '\n') { if (n < sizeof buf - 1) buf[n++] = c; continue; }
    buf[n] = 0;
    n = 0;
    char* cmd = strtok(buf, " ");
    if (!cmd) continue;
    if (!strcmp(cmd, "wifi")) {
      char* ssid = strtok(nullptr, " ");
      char* pass = strtok(nullptr, "");
      if (!ssid) { Serial.println(F("usage: wifi <name> [password]")); continue; }
      copyStr(cfg.wifiSsid, sizeof cfg.wifiSsid, ssid);
      copyStr(cfg.wifiPass, sizeof cfg.wifiPass, pass ? pass : "");
      Serial.println(saveConfig() ? F("Saved. Type 'restart'.") : F("Couldn't write to the SD card."));
    } else if (!strcmp(cmd, "resetpin")) {
      char* name = strtok(nullptr, " ");
      User* u = findUser(name ? name : "admin");
      if (!u) { Serial.println(F("No such user.")); continue; }
      setPin(*u, DEFAULT_PIN);
      u->admin = true;
      saveUsers();
      endSessionsFor(u->name);
      Serial.printf("%s is now an admin with PIN %s.\n", u->name, DEFAULT_PIN);
    } else if (!strcmp(cmd, "status")) printStatus();
    else if (!strcmp(cmd, "restart") || !strcmp(cmd, "reboot")) ESP.restart();
    else Serial.println(F("Commands: status | wifi <name> [password] | resetpin [user] | restart"));
  }
}

// ======================================================================================
void setup() {
  Serial.begin(115200);
  delay(100);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, !LED_ON);
  Serial.printf("\n\nPixberry Lite %s\n", FIRMWARE_VERSION);

  SDFS.setConfig(SDFSConfig(PIN_SD_CS, SD_SCK_MHZ(SD_SPI_MHZ)));
  sdOk = SDFS.begin();
  if (sdOk) {
    SDFS.mkdir("/erp");
    SDFS.mkdir("/erp/sales");
    loadConfig();
    loadUsers();
    loadItems();
    loadCounter();
    if (!SDFS.exists("/erp/config.txt")) saveConfig();
    if (!SDFS.exists("/www/index.html")) Serial.println(F("Web files missing: copy sd/www to the card."));
  } else {
    Serial.println(F("SD card not found. Check the card and the wiring (CS = D8)."));
  }
  startWifi();
  setupRoutes();
  server.begin();
  printStatus();
  Serial.println(F("Type 'help' for commands."));
}

void loop() {
  if (apMode) dns.processNextRequest();
  server.handleClient();
  MDNS.update();
  handleSerial();
  // Steady LED = on the café Wi-Fi; slow blink = hotspot only; fast blink = no SD card.
  const uint32_t period = !sdOk ? 200 : WiFi.status() == WL_CONNECTED ? 0 : 1000;
  digitalWrite(PIN_LED, period == 0 ? LED_ON : ((millis() / period) & 1) ? LED_ON : !LED_ON);
}
