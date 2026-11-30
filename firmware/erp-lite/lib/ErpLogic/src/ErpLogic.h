// Pixberry Lite — hardware-free logic: items, bill maths, the SD-card record formats and reports.
// Kept free of Arduino headers so it can be unit-tested on a computer: `pio test -e native`.
//
// Money is always whole paise (₹1 = 100) in int32, so there is no floating-point rounding anywhere.
// Tax rates are basis points (5% = 500).
#pragma once
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace erp {

#ifndef ERP_MAX_ITEMS
#define ERP_MAX_ITEMS 150
#endif
#ifndef ERP_MAX_LINES
#define ERP_MAX_LINES 40
#endif

static const int MAX_ITEMS = ERP_MAX_ITEMS;  // menu/stock items kept in RAM
static const int MAX_LINES = ERP_MAX_LINES;  // lines on one bill
static const int NAME_LEN = 32;
static const int CAT_LEN = 16;
static const int STAFF_LEN = 16;
static const int PAY_LEN = 7;

// ---------- Text helpers ----------

// Copies src into dst (size n), dropping characters that would break the record formats
// (tab, newline, '|' and ':' become spaces) and trimming spaces at both ends.
inline void cleanText(char* dst, size_t n, const char* src) {
  if (!n) return;
  size_t o = 0;
  if (src) {
    while (*src == ' ') src++;
    for (; *src && o + 1 < n; src++) {
      char c = *src;
      if (c == '\t' || c == '\n' || c == '\r' || c == '|' || c == ':') c = ' ';
      if ((unsigned char)c < 0x20) continue;
      dst[o++] = c;
    }
  }
  while (o > 0 && dst[o - 1] == ' ') o--;
  dst[o] = 0;
}

// Writes s as a JSON string (with quotes) into dst. Returns the length written, or -1 if it didn't fit.
inline int jsonStr(char* dst, size_t n, const char* s) {
  size_t o = 0;
  auto put = [&](char c) { if (o + 1 < n) { dst[o++] = c; return true; } return false; };
  if (!put('"')) return -1;
  for (; s && *s; s++) {
    unsigned char c = (unsigned char)*s;
    bool ok = true;
    if (c == '"' || c == '\\') ok = put('\\') && put((char)c);
    else if (c == '\n') ok = put('\\') && put('n');
    else if (c < 0x20) {
      char tmp[7];
      snprintf(tmp, sizeof tmp, "\\u%04x", c);
      for (char* t = tmp; *t && ok; t++) ok = put(*t);
    } else ok = put((char)c);
    if (!ok) { dst[n ? n - 1 : 0] = 0; return -1; }
  }
  if (!put('"')) { dst[n - 1] = 0; return -1; }
  dst[o] = 0;
  return (int)o;
}

// Splits a line on `sep` in place. Returns the number of fields (at most max).
inline int splitFields(char* line, char sep, char** out, int max) {
  int n = 0;
  if (!line) return 0;
  // strip a trailing newline
  size_t len = strlen(line);
  while (len && (line[len - 1] == '\n' || line[len - 1] == '\r')) line[--len] = 0;
  char* p = line;
  while (n < max) {
    out[n++] = p;
    char* q = strchr(p, sep);
    if (!q) break;
    *q = 0;
    p = q + 1;
  }
  return n;
}

inline long toLong(const char* s) { return s ? strtol(s, nullptr, 10) : 0; }

// Parses "123.45", "123", "-5.5" (rupees) into paise. Returns false on junk.
inline bool parseMoney(const char* s, int32_t& out) {
  if (!s) return false;
  while (*s == ' ') s++;
  bool neg = false;
  if (*s == '-') { neg = true; s++; }
  if (!*s) return false;
  int64_t whole = 0;
  int digits = 0;
  for (; *s >= '0' && *s <= '9'; s++, digits++) { whole = whole * 10 + (*s - '0'); if (whole > 20000000) return false; }
  int frac = 0, fd = 0;
  if (*s == '.') {
    s++;
    for (; *s >= '0' && *s <= '9'; s++) { if (fd < 2) { frac = frac * 10 + (*s - '0'); fd++; } digits++; }
  }
  if (fd == 1) frac *= 10;
  while (*s == ' ') s++;
  if (*s || !digits) return false;
  int64_t v = whole * 100 + frac;
  out = (int32_t)(neg ? -v : v);
  return true;
}

// Formats paise as "1234.50".
inline void fmtMoney(char* dst, size_t n, int32_t paise) {
  const bool neg = paise < 0;
  const uint32_t a = neg ? (uint32_t)(-(int64_t)paise) : (uint32_t)paise;
  snprintf(dst, n, "%s%lu.%02lu", neg ? "-" : "", (unsigned long)(a / 100), (unsigned long)(a % 100));
}

// ---------- Items (menu + stock) ----------
// File /erp/items.tsv, one item per line:
//   id  name  category  price_paise  tax_bp  stock  low_level  flags
// flags: bit0 active (shown on the POS), bit1 track stock
enum : uint8_t { ITEM_ACTIVE = 1, ITEM_TRACK = 2 };

struct Item {
  uint16_t id = 0;
  char name[NAME_LEN + 1] = "";
  char cat[CAT_LEN + 1] = "";
  int32_t price = 0;
  uint16_t taxBp = 0;
  int32_t stock = 0;
  int32_t low = 0;
  uint8_t flags = ITEM_ACTIVE;
  bool active() const { return flags & ITEM_ACTIVE; }
  bool tracked() const { return flags & ITEM_TRACK; }
  bool isLow() const { return tracked() && stock <= low; }
};

inline int formatItem(char* dst, size_t n, const Item& it) {
  return snprintf(dst, n, "%u\t%s\t%s\t%ld\t%u\t%ld\t%ld\t%u\n", it.id, it.name, it.cat, (long)it.price, it.taxBp,
                  (long)it.stock, (long)it.low, it.flags);
}

// Parses one line (modifies it). Returns false for blank, comment (#) or broken lines.
inline bool parseItem(char* line, Item& it) {
  if (!line || line[0] == '#' || line[0] == '\n' || line[0] == '\r' || !line[0]) return false;
  char* f[8];
  if (splitFields(line, '\t', f, 8) < 8) return false;
  long id = toLong(f[0]);
  if (id <= 0 || id > 65535) return false;
  it = Item();
  it.id = (uint16_t)id;
  cleanText(it.name, sizeof it.name, f[1]);
  cleanText(it.cat, sizeof it.cat, f[2]);
  it.price = (int32_t)toLong(f[3]);
  long tax = toLong(f[4]);
  it.taxBp = (uint16_t)(tax < 0 ? 0 : tax > 10000 ? 10000 : tax);
  it.stock = (int32_t)toLong(f[5]);
  it.low = (int32_t)toLong(f[6]);
  it.flags = (uint8_t)toLong(f[7]);
  return it.name[0] != 0;
}

// Fixed-size table of items in RAM.
struct ItemTable {
  Item items[MAX_ITEMS];
  int count = 0;

  Item* find(uint16_t id) {
    for (int i = 0; i < count; i++) if (items[i].id == id) return &items[i];
    return nullptr;
  }
  int indexOf(uint16_t id) const {
    for (int i = 0; i < count; i++) if (items[i].id == id) return i;
    return -1;
  }
  uint16_t nextId() const {
    uint16_t m = 0;
    for (int i = 0; i < count; i++) if (items[i].id > m) m = items[i].id;
    return (uint16_t)(m + 1);
  }
  // Adds or replaces by id. Returns nullptr when the table is full.
  Item* upsert(const Item& it) {
    if (Item* e = find(it.id)) { *e = it; return e; }
    if (count >= MAX_ITEMS) return nullptr;
    items[count] = it;
    return &items[count++];
  }
  bool remove(uint16_t id) {
    int i = indexOf(id);
    if (i < 0) return false;
    for (; i + 1 < count; i++) items[i] = items[i + 1];
    count--;
    return true;
  }
};

// ---------- Bills ----------
struct BillLine {
  uint16_t id = 0;
  int32_t qty = 0;
  int32_t price = 0;  // unit price in paise at the time of sale
  uint16_t taxBp = 0;
  char name[NAME_LEN + 1] = "";
  int32_t amount() const { return qty * price; }
};

struct Bill {
  uint32_t no = 0;
  uint32_t epoch = 0;  // UTC seconds
  char pay[PAY_LEN + 1] = "cash";
  char staff[STAFF_LEN + 1] = "";
  int32_t subtotal = 0, discount = 0, tax = 0, roundOff = 0, total = 0;
  bool taxInclusive = true;
  uint8_t n = 0;
  BillLine lines[MAX_LINES];
};

// Integer division rounded half away from zero.
inline int64_t divRound(int64_t a, int64_t b) {
  if (b < 0) { a = -a; b = -b; }
  return a >= 0 ? (a + b / 2) / b : -((-a + b / 2) / b);
}

// Fills subtotal, discount, tax, roundOff and total from the lines.
//   discountBp: percentage discount in basis points (ignored when flatDiscount > 0)
//   flatDiscount: fixed discount in paise (capped at the subtotal)
//   roundTo: round the total to this many paise (100 = nearest rupee; 0 or 1 = no rounding)
// The discount is spread over the lines in proportion to their amounts before tax is worked out.
// With inclusive tax the prices already contain it (tax is reported, the total doesn't grow);
// with exclusive tax it is added on top.
inline void computeBill(Bill& b, bool taxInclusive, int32_t discountBp, int32_t flatDiscount, int32_t roundTo) {
  b.taxInclusive = taxInclusive;
  int64_t sub = 0;
  for (int i = 0; i < b.n; i++) sub += b.lines[i].amount();
  int64_t disc = 0;
  if (flatDiscount > 0) disc = flatDiscount;
  else if (discountBp > 0) disc = divRound(sub * (discountBp > 10000 ? 10000 : discountBp), 10000);
  if (disc > sub) disc = sub;
  if (disc < 0) disc = 0;

  int64_t tax = 0, spread = 0;
  int last = -1;
  for (int i = 0; i < b.n; i++) if (b.lines[i].amount() > 0) last = i;
  for (int i = 0; i < b.n; i++) {
    const int64_t amt = b.lines[i].amount();
    if (amt <= 0) continue;
    int64_t share = (i == last) ? disc - spread : (sub ? disc * amt / sub : 0);
    spread += share;
    const int64_t taxable = amt - share;
    const int64_t bp = b.lines[i].taxBp;
    if (!bp) continue;
    tax += taxInclusive ? taxable - divRound(taxable * 10000, 10000 + bp) : divRound(taxable * bp, 10000);
  }
  const int64_t pre = sub - disc + (taxInclusive ? 0 : tax);
  int64_t total = pre;
  if (roundTo > 1) total = divRound(pre, roundTo) * roundTo;
  b.subtotal = (int32_t)sub;
  b.discount = (int32_t)disc;
  b.tax = (int32_t)tax;
  b.roundOff = (int32_t)(total - pre);
  b.total = (int32_t)total;
}

// One bill per line in /erp/sales/YYYYMMDD.tsv:
//   B  no  epoch  pay  staff  subtotal  discount  tax  roundoff  total  inclusive  id:qty:price:tax:name|...
// A voided bill gets a second line:  V  no  epoch  staff  reason
inline int formatBill(char* dst, size_t n, const Bill& b) {
  int o = snprintf(dst, n, "B\t%lu\t%lu\t%s\t%s\t%ld\t%ld\t%ld\t%ld\t%ld\t%d\t", (unsigned long)b.no,
                   (unsigned long)b.epoch, b.pay, b.staff, (long)b.subtotal, (long)b.discount, (long)b.tax,
                   (long)b.roundOff, (long)b.total, b.taxInclusive ? 1 : 0);
  for (int i = 0; i < b.n && o > 0 && (size_t)o < n; i++) {
    const BillLine& l = b.lines[i];
    o += snprintf(dst + o, n - o, "%s%u:%ld:%ld:%u:%s", i ? "|" : "", l.id, (long)l.qty, (long)l.price, l.taxBp, l.name);
  }
  if (o > 0 && (size_t)o + 1 < n) { dst[o++] = '\n'; dst[o] = 0; return o; }
  return -1;  // didn't fit
}

inline bool parseBill(char* line, Bill& b) {
  char* f[12];
  if (!line || line[0] != 'B' || splitFields(line, '\t', f, 12) < 12) return false;
  b = Bill();
  b.no = (uint32_t)strtoul(f[1], nullptr, 10);
  b.epoch = (uint32_t)strtoul(f[2], nullptr, 10);
  cleanText(b.pay, sizeof b.pay, f[3]);
  cleanText(b.staff, sizeof b.staff, f[4]);
  b.subtotal = (int32_t)toLong(f[5]);
  b.discount = (int32_t)toLong(f[6]);
  b.tax = (int32_t)toLong(f[7]);
  b.roundOff = (int32_t)toLong(f[8]);
  b.total = (int32_t)toLong(f[9]);
  b.taxInclusive = toLong(f[10]) != 0;
  char* p = f[11];
  while (p && *p && b.n < MAX_LINES) {
    char* next = strchr(p, '|');
    if (next) *next++ = 0;
    char* g[5];
    if (splitFields(p, ':', g, 5) == 5) {
      BillLine& l = b.lines[b.n++];
      l.id = (uint16_t)toLong(g[0]);
      l.qty = (int32_t)toLong(g[1]);
      l.price = (int32_t)toLong(g[2]);
      l.taxBp = (uint16_t)toLong(g[3]);
      cleanText(l.name, sizeof l.name, g[4]);
    }
    p = next;
  }
  // A line cut short by a power failure loses items at the end; the totals then don't add up.
  int64_t sum = 0;
  for (int i = 0; i < b.n; i++) sum += b.lines[i].amount();
  return b.no > 0 && b.n > 0 && sum == b.subtotal;
}

// Reads the bill number from a void line ("V\tno\t..."). Returns 0 if it isn't one.
inline uint32_t voidedBillNo(const char* line) {
  if (!line || line[0] != 'V' || line[1] != '\t') return 0;
  return (uint32_t)strtoul(line + 2, nullptr, 10);
}

// ---------- Reports ----------
struct ItemSales {
  uint16_t id;
  char name[NAME_LEN + 1];
  int32_t qty;
  int32_t amount;
};

struct PayTotal {
  char pay[PAY_LEN + 1];
  uint32_t bills;
  int32_t amount;
};

static const int MAX_PAY = 6;
static const int MAX_REPORT_ITEMS = MAX_ITEMS + 20;  // room for items sold earlier and since deleted

struct Report {
  uint32_t bills = 0, voided = 0;
  int64_t gross = 0, discount = 0, tax = 0, roundOff = 0, net = 0;
  int32_t hours[24] = {0};  // net sales by local hour
  PayTotal pays[MAX_PAY];
  int nPays = 0;
  ItemSales items[MAX_REPORT_ITEMS];
  int nItems = 0;

  // localHour: the bill's hour in café time (0–23)
  void add(const Bill& b, int localHour) {
    bills++;
    gross += b.subtotal;
    discount += b.discount;
    tax += b.tax;
    roundOff += b.roundOff;
    net += b.total;
    if (localHour >= 0 && localHour < 24) hours[localHour] += b.total;
    int p = 0;
    for (; p < nPays; p++) if (!strcmp(pays[p].pay, b.pay)) break;
    if (p == nPays && nPays < MAX_PAY) { cleanText(pays[p].pay, sizeof pays[p].pay, b.pay); pays[p].bills = 0; pays[p].amount = 0; nPays++; }
    if (p < nPays) { pays[p].bills++; pays[p].amount += b.total; }
    for (int i = 0; i < b.n; i++) {
      const BillLine& l = b.lines[i];
      int k = 0;
      for (; k < nItems; k++) if (items[k].id == l.id) break;
      if (k == nItems) {
        if (nItems >= MAX_REPORT_ITEMS) continue;
        items[k].id = l.id;
        cleanText(items[k].name, sizeof items[k].name, l.name);
        items[k].qty = 0;
        items[k].amount = 0;
        nItems++;
      }
      items[k].qty += l.qty;
      items[k].amount += l.amount();
    }
  }

  // Best sellers first (by amount).
  void sortItems() {
    for (int i = 1; i < nItems; i++) {
      ItemSales x = items[i];
      int j = i - 1;
      while (j >= 0 && items[j].amount < x.amount) { items[j + 1] = items[j]; j--; }
      items[j + 1] = x;
    }
  }
};

// ---------- Dates ----------
// Days since 1970-01-01 for a civil date (proleptic Gregorian).
inline int32_t daysFromCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int32_t)doe - 719468;
}
inline void civilFromDays(int32_t z, int& y, unsigned& m, unsigned& d) {
  z += 719468;
  const int era = (z >= 0 ? z : z - 146096) / 146097;
  const unsigned doe = (unsigned)(z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  y = (int)yoe + era * 400;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153;
  d = doy - (153 * mp + 2) / 5 + 1;
  m = mp + (mp < 10 ? 3 : -9);
  y += (m <= 2);
}

// YYYYMMDD number <-> day index. Returns -1 for an invalid date.
inline int32_t dayFromYmd(uint32_t ymd) {
  const int y = (int)(ymd / 10000);
  const unsigned m = (ymd / 100) % 100, d = ymd % 100;
  if (y < 2000 || y > 2199 || m < 1 || m > 12 || d < 1 || d > 31) return -1;
  int yy; unsigned mm, dd;
  const int32_t z = daysFromCivil(y, m, d);
  civilFromDays(z, yy, mm, dd);
  return (mm == m && dd == d) ? z : -1;  // rejects 31 Feb etc.
}
inline uint32_t ymdFromDay(int32_t z) {
  int y; unsigned m, d;
  civilFromDays(z, y, m, d);
  return (uint32_t)y * 10000 + m * 100 + d;
}

// Café-local YYYYMMDD and hour for a UTC epoch, with a fixed offset in minutes (IST = +330).
inline uint32_t localYmd(uint32_t epoch, int32_t offsetMin) {
  const int64_t t = (int64_t)epoch + (int64_t)offsetMin * 60;
  return ymdFromDay((int32_t)(t >= 0 ? t / 86400 : (t - 86399) / 86400));
}
inline int localHour(uint32_t epoch, int32_t offsetMin) {
  int64_t t = ((int64_t)epoch + (int64_t)offsetMin * 60) % 86400;
  if (t < 0) t += 86400;
  return (int)(t / 3600);
}

// ---------- Settings ----------
// /erp/config.txt holds "key=value" lines (edit it on a computer if you like). Lines starting with # are comments.
// Returns false for comments, blank lines and lines without '='. key and value point into line.
inline bool parseKeyValue(char* line, char*& key, char*& value) {
  size_t len = strlen(line);
  while (len && (line[len - 1] == '\n' || line[len - 1] == '\r' || line[len - 1] == ' ')) line[--len] = 0;
  while (*line == ' ') line++;
  if (!*line || *line == '#') return false;
  char* eq = strchr(line, '=');
  if (!eq) return false;
  *eq = 0;
  char* k = line;
  size_t kl = strlen(k);
  while (kl && k[kl - 1] == ' ') k[--kl] = 0;
  char* v = eq + 1;
  while (*v == ' ') v++;
  key = k;
  value = v;
  return kl > 0;
}

}  // namespace erp
