// Unit tests for the ERP logic. Run on a computer: pio test -e native
#include <ErpLogic.h>
#include <unity.h>

using namespace erp;

void setUp() {}
void tearDown() {}

static void addLine(Bill& b, uint16_t id, int32_t qty, int32_t price, uint16_t taxBp, const char* name = "x") {
  BillLine& l = b.lines[b.n++];
  l.id = id;
  l.qty = qty;
  l.price = price;
  l.taxBp = taxBp;
  strcpy(l.name, name);
}

void test_money_parse_and_format() {
  int32_t v;
  TEST_ASSERT_TRUE(parseMoney("120", v));
  TEST_ASSERT_EQUAL(12000, v);
  TEST_ASSERT_TRUE(parseMoney("99.5", v));
  TEST_ASSERT_EQUAL(9950, v);
  TEST_ASSERT_TRUE(parseMoney(" 0.05 ", v));
  TEST_ASSERT_EQUAL(5, v);
  TEST_ASSERT_TRUE(parseMoney("-3.25", v));
  TEST_ASSERT_EQUAL(-325, v);
  TEST_ASSERT_FALSE(parseMoney("12a", v));
  TEST_ASSERT_FALSE(parseMoney("", v));
  TEST_ASSERT_FALSE(parseMoney(".", v));
  char buf[16];
  fmtMoney(buf, sizeof buf, 12345);
  TEST_ASSERT_EQUAL_STRING("123.45", buf);
  fmtMoney(buf, sizeof buf, -5);
  TEST_ASSERT_EQUAL_STRING("-0.05", buf);
}

void test_clean_text_strips_separators() {
  char out[12];
  cleanText(out, sizeof out, "  Tea\t|Chai:  ");
  TEST_ASSERT_EQUAL_STRING("Tea  Chai", out);
  cleanText(out, sizeof out, "A very long item name");
  TEST_ASSERT_EQUAL_STRING("A very long", out);
}

void test_json_escape() {
  char out[32];
  TEST_ASSERT_TRUE(jsonStr(out, sizeof out, "a\"b\\c\n") > 0);
  TEST_ASSERT_EQUAL_STRING("\"a\\\"b\\\\c\\n\"", out);
  TEST_ASSERT_EQUAL(-1, jsonStr(out, 6, "toolong"));
}

void test_item_round_trip() {
  Item it;
  it.id = 7;
  strcpy(it.name, "Cold Coffee");
  strcpy(it.cat, "Coffee");
  it.price = 16000;
  it.taxBp = 500;
  it.stock = -2;
  it.low = 5;
  it.flags = ITEM_ACTIVE | ITEM_TRACK;
  char line[160];
  TEST_ASSERT_TRUE(formatItem(line, sizeof line, it) > 0);
  Item back;
  TEST_ASSERT_TRUE(parseItem(line, back));
  TEST_ASSERT_EQUAL(7, back.id);
  TEST_ASSERT_EQUAL_STRING("Cold Coffee", back.name);
  TEST_ASSERT_EQUAL_STRING("Coffee", back.cat);
  TEST_ASSERT_EQUAL(16000, back.price);
  TEST_ASSERT_EQUAL(500, back.taxBp);
  TEST_ASSERT_EQUAL(-2, back.stock);
  TEST_ASSERT_TRUE(back.isLow());
  char comment[] = "# header";
  TEST_ASSERT_FALSE(parseItem(comment, back));
  char broken[] = "3\tonly\tthree";
  TEST_ASSERT_FALSE(parseItem(broken, back));
}

void test_item_table() {
  static ItemTable t;
  t.count = 0;
  Item a;
  a.id = 3;
  strcpy(a.name, "A");
  TEST_ASSERT_NOT_NULL(t.upsert(a));
  a.id = 9;
  t.upsert(a);
  TEST_ASSERT_EQUAL(10, t.nextId());
  a.price = 50;
  t.upsert(a);  // replaces id 9
  TEST_ASSERT_EQUAL(2, t.count);
  TEST_ASSERT_EQUAL(50, t.find(9)->price);
  TEST_ASSERT_TRUE(t.remove(3));
  TEST_ASSERT_FALSE(t.remove(3));
  TEST_ASSERT_EQUAL(1, t.count);
  TEST_ASSERT_EQUAL(9, t.items[0].id);
}

void test_bill_inclusive_tax_with_rounding() {
  Bill b;
  addLine(b, 1, 2, 14000, 500);  // 2 × ₹140 incl. 5%
  addLine(b, 2, 1, 9000, 500);   // ₹90
  computeBill(b, true, 0, 0, 100);
  TEST_ASSERT_EQUAL(37000, b.subtotal);
  TEST_ASSERT_EQUAL(0, b.discount);
  // tax inside ₹280 = 13.33, inside ₹90 = 4.29
  TEST_ASSERT_EQUAL(1333 + 429, b.tax);
  TEST_ASSERT_EQUAL(37000, b.total);
  TEST_ASSERT_EQUAL(0, b.roundOff);
}

void test_bill_exclusive_tax_and_percent_discount() {
  Bill b;
  addLine(b, 1, 1, 10000, 1800);  // ₹100 + 18%
  addLine(b, 2, 3, 3333, 500);    // 3 × ₹33.33 + 5%
  computeBill(b, false, 1000, 0, 100);  // 10% off
  TEST_ASSERT_EQUAL(19999, b.subtotal);
  TEST_ASSERT_EQUAL(2000, b.discount);
  // discount split 1000.05 → 1000 on line 1, the rest (1000) on line 2
  // tax: (10000-1000)*18% = 1620; (9999-1000)*5% = 449.95 → 450
  TEST_ASSERT_EQUAL(1620 + 450, b.tax);
  const int32_t pre = 19999 - 2000 + 2070;
  TEST_ASSERT_EQUAL(20100, b.total);  // 200.69 → 201
  TEST_ASSERT_EQUAL(20100 - pre, b.roundOff);
}

void test_bill_flat_discount_is_capped() {
  Bill b;
  addLine(b, 1, 1, 5000, 0);
  computeBill(b, true, 0, 999999, 1);
  TEST_ASSERT_EQUAL(5000, b.discount);
  TEST_ASSERT_EQUAL(0, b.total);
  TEST_ASSERT_EQUAL(0, b.tax);
}

void test_bill_no_rounding() {
  Bill b;
  addLine(b, 1, 1, 12345, 0);
  computeBill(b, true, 0, 0, 1);
  TEST_ASSERT_EQUAL(12345, b.total);
  computeBill(b, true, 0, 0, 100);
  TEST_ASSERT_EQUAL(12300, b.total);
  TEST_ASSERT_EQUAL(-45, b.roundOff);
}

void test_bill_record_round_trip() {
  static Bill b, back;
  b = Bill();
  b.no = 42;
  b.epoch = 1764500000;
  strcpy(b.pay, "upi");
  strcpy(b.staff, "asha");
  addLine(b, 1, 2, 14000, 500, "Cappuccino");
  addLine(b, 8, 1, 2000, 0, "Water");
  computeBill(b, true, 0, 0, 100);
  static char line[2600];
  TEST_ASSERT_TRUE(formatBill(line, sizeof line, b) > 0);
  TEST_ASSERT_EQUAL('\n', line[strlen(line) - 1]);
  TEST_ASSERT_TRUE(parseBill(line, back));
  TEST_ASSERT_EQUAL(42, back.no);
  TEST_ASSERT_EQUAL(1764500000u, back.epoch);
  TEST_ASSERT_EQUAL_STRING("upi", back.pay);
  TEST_ASSERT_EQUAL_STRING("asha", back.staff);
  TEST_ASSERT_EQUAL(2, back.n);
  TEST_ASSERT_EQUAL_STRING("Cappuccino", back.lines[0].name);
  TEST_ASSERT_EQUAL(2, back.lines[0].qty);
  TEST_ASSERT_EQUAL(8, back.lines[1].id);
  TEST_ASSERT_EQUAL(b.total, back.total);
  TEST_ASSERT_EQUAL(b.tax, back.tax);
  TEST_ASSERT_TRUE(back.taxInclusive);
}

void test_truncated_bill_is_rejected() {
  static Bill b, back;
  b = Bill();
  b.no = 5;
  addLine(b, 1, 2, 14000, 500, "Cappuccino");
  addLine(b, 8, 1, 2000, 0, "Water");
  computeBill(b, true, 0, 0, 100);
  static char line[2600];
  formatBill(line, sizeof line, b);
  line[strlen(line) - 12] = 0;  // power cut part-way through the last item
  TEST_ASSERT_FALSE(parseBill(line, back));
}

void test_full_bill_fits_the_line_buffer() {
  static Bill b;
  b = Bill();
  b.no = 4000000000u;
  for (int i = 0; i < MAX_LINES; i++) addLine(b, 65535, 999, 9999999, 10000, "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW");
  static char line[2600];
  TEST_ASSERT_TRUE(formatBill(line, sizeof line, b) > 0);
}

void test_void_line() {
  TEST_ASSERT_EQUAL(17, voidedBillNo("V\t17\t1764500000\tadmin\twrong order"));
  TEST_ASSERT_EQUAL(0, voidedBillNo("B\t17\t..."));
}

void test_report() {
  static Report r;
  r = Report();
  static Bill a, b;
  a = Bill();
  a.no = 1;
  strcpy(a.pay, "cash");
  addLine(a, 1, 2, 10000, 0, "Tea");
  computeBill(a, true, 0, 0, 1);
  b = Bill();
  b.no = 2;
  strcpy(b.pay, "upi");
  addLine(b, 2, 1, 50000, 0, "Cake");
  addLine(b, 1, 1, 10000, 0, "Tea");
  computeBill(b, true, 0, 0, 1);
  r.add(a, 9);
  r.add(b, 18);
  r.sortItems();
  TEST_ASSERT_EQUAL(2, r.bills);
  TEST_ASSERT_EQUAL(80000, (int32_t)r.net);
  TEST_ASSERT_EQUAL(2, r.nPays);
  TEST_ASSERT_EQUAL(20000, r.pays[0].amount);
  TEST_ASSERT_EQUAL(60000, r.hours[18]);
  TEST_ASSERT_EQUAL(2, r.nItems);
  TEST_ASSERT_EQUAL_STRING("Cake", r.items[0].name);
  TEST_ASSERT_EQUAL(3, r.items[1].qty);
}

void test_dates() {
  TEST_ASSERT_EQUAL(0, dayFromYmd(19700101) < 0 ? 0 : 1);  // before 2000 is rejected
  const int32_t d = dayFromYmd(20261130);
  TEST_ASSERT_TRUE(d > 0);
  TEST_ASSERT_EQUAL(20261201u, ymdFromDay(d + 1));
  TEST_ASSERT_EQUAL(20280229u, ymdFromDay(dayFromYmd(20280228) + 1));
  TEST_ASSERT_EQUAL(-1, dayFromYmd(20270229));
  TEST_ASSERT_EQUAL(-1, dayFromYmd(20261331));
  // 2026-11-30 20:00 UTC is 2026-12-01 01:30 in India
  const uint32_t t = (uint32_t)dayFromYmd(20261130) * 86400 + 20 * 3600;
  TEST_ASSERT_EQUAL(20261201u, localYmd(t, 330));
  TEST_ASSERT_EQUAL(1, localHour(t, 330));
  TEST_ASSERT_EQUAL(20261130u, localYmd(t, 0));
}

void test_key_value() {
  char line[] = "  name = Pixberry Café \r\n";
  char *k, *v;
  TEST_ASSERT_TRUE(parseKeyValue(line, k, v));
  TEST_ASSERT_EQUAL_STRING("name", k);
  TEST_ASSERT_EQUAL_STRING("Pixberry Café", v);
  char c[] = "# comment";
  TEST_ASSERT_FALSE(parseKeyValue(c, k, v));
  char e[] = "wifi_pass=";
  TEST_ASSERT_TRUE(parseKeyValue(e, k, v));
  TEST_ASSERT_EQUAL_STRING("", v);
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_money_parse_and_format);
  RUN_TEST(test_clean_text_strips_separators);
  RUN_TEST(test_json_escape);
  RUN_TEST(test_item_round_trip);
  RUN_TEST(test_item_table);
  RUN_TEST(test_bill_inclusive_tax_with_rounding);
  RUN_TEST(test_bill_exclusive_tax_and_percent_discount);
  RUN_TEST(test_bill_flat_discount_is_capped);
  RUN_TEST(test_bill_no_rounding);
  RUN_TEST(test_bill_record_round_trip);
  RUN_TEST(test_truncated_bill_is_rejected);
  RUN_TEST(test_full_bill_fits_the_line_buffer);
  RUN_TEST(test_void_line);
  RUN_TEST(test_report);
  RUN_TEST(test_dates);
  RUN_TEST(test_key_value);
  return UNITY_END();
}
