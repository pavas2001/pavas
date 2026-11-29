// Unit tests for the hub logic. Run on a computer: pio test -e native
#include <HubLogic.h>
#include <unity.h>

using namespace hub;

void setUp() {}
void tearDown() {}

static Req req(int32_t id, const char* table, const char* type, uint32_t age = 0) {
  Req r;
  r.id = id;
  strncpy(r.table, table, sizeof(r.table) - 1);
  strncpy(r.type, type, sizeof(r.type) - 1);
  r.ageS = age;
  return r;
}

void test_ascii_copy() {
  char b[16];
  asciiCopy(b, sizeof(b), "  t4  patio ", true);
  TEST_ASSERT_EQUAL_STRING("T4 PATIO", b);
  asciiCopy(b, sizeof(b), "\xe0\xb4\xae T9");  // Malayalam letter dropped
  TEST_ASSERT_EQUAL_STRING("T9", b);
  asciiCopy(b, 4, "Window seat");
  TEST_ASSERT_EQUAL_STRING("Win", b);
  asciiCopy(b, sizeof(b), nullptr);
  TEST_ASSERT_EQUAL_STRING("", b);
}

void test_format_age() {
  char b[12];
  formatAge(b, sizeof(b), 5); TEST_ASSERT_EQUAL_STRING("now", b);
  formatAge(b, sizeof(b), 45); TEST_ASSERT_EQUAL_STRING("45s", b);
  formatAge(b, sizeof(b), 185); TEST_ASSERT_EQUAL_STRING("3m", b);
  formatAge(b, sizeof(b), 3900); TEST_ASSERT_EQUAL_STRING("1h05", b);
}

void test_format_request() {
  char b[40];
  Req r = req(1, "T4", "water", 170);
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("T4 WATER 2m", b);
  formatReq(b, sizeof(b), r, 20);  // keeps counting between polls
  TEST_ASSERT_EQUAL_STRING("T4 WATER 3m", b);
  r = req(2, "t1", "waiter");
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("T1 SERVICE now", b);
  r = req(3, "T2", "bill");
  r.claimed = true;
  strcpy(r.by, "Priya Waiter");
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("T2 BILL > PRIYA", b);
  r.by[0] = 0;
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("T2 BILL > COMING", b);
  r = req(4, "", "mystery");
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("? HELP now", b);
  r = req(5, "T6", "togo");
  formatReq(b, sizeof(b), r);
  TEST_ASSERT_EQUAL_STRING("T6 TO GO now", b);
}

void test_seen_ids() {
  SeenIds s;
  const int32_t a[] = {10, 11};
  TEST_ASSERT_EQUAL(0, s.update(a, 2));   // after boot, everything open is new
  TEST_ASSERT_EQUAL(-1, s.update(a, 2));  // same list: nothing new
  const int32_t b[] = {11, 12, 13};
  TEST_ASSERT_EQUAL(1, s.update(b, 3));   // 12 is new; 10 was finished
  TEST_ASSERT_FALSE(s.has(10));
  const int32_t c[] = {12, 13};
  TEST_ASSERT_EQUAL(-1, s.update(c, 2));  // one finished: no beep
  TEST_ASSERT_EQUAL(-1, s.update(nullptr, 0));
  TEST_ASSERT_EQUAL(0, s.update(c, 2));   // after all were cleared, they count as new again
}

void test_tune_plays_through() {
  Tune t;
  const Note p[] = {{1000, 100}, {0, 50}, {2000, 100}, {0, 0}};
  t.play(p, 1000);
  TEST_ASSERT_EQUAL(1000, t.hz(1000));
  TEST_ASSERT_EQUAL(1000, t.hz(1099));
  TEST_ASSERT_EQUAL(0, t.hz(1120));
  TEST_ASSERT_TRUE(t.playing());
  TEST_ASSERT_EQUAL(2000, t.hz(1160));
  TEST_ASSERT_EQUAL(0, t.hz(1260));
  TEST_ASSERT_FALSE(t.playing());
  // a late call skips straight to the end
  t.play(p, 0);
  TEST_ASSERT_EQUAL(0, t.hz(10000));
  TEST_ASSERT_FALSE(t.playing());
}

void test_every_type_has_a_distinct_tune() {
  const char* types[] = {"waiter", "bill", "water", "order", "togo", "other"};
  for (int i = 0; i < 6; i++) {
    TEST_ASSERT_NOT_NULL(beepFor(types[i]));
    for (int j = 0; j < i; j++) TEST_ASSERT_TRUE(beepFor(types[i]) != beepFor(types[j]));
  }
  TEST_ASSERT_TRUE(beepFor("nope") == beepFor("other"));
  TEST_ASSERT_TRUE(beepFor(nullptr) == beepFor("other"));
}

void test_button_short_and_long() {
  Button b(800, 30);
  uint32_t t = 0;
  // bounce on press is ignored
  TEST_ASSERT_EQUAL(PRESS_NONE, b.update(true, t));
  TEST_ASSERT_EQUAL(PRESS_NONE, b.update(false, t += 5));
  TEST_ASSERT_EQUAL(PRESS_NONE, b.update(true, t += 5));
  for (int i = 0; i < 10; i++) TEST_ASSERT_EQUAL(PRESS_NONE, b.update(true, t += 10));
  // short press on release
  Press got = PRESS_NONE;
  b.update(false, t += 10);
  for (int i = 0; i < 5 && !got; i++) got = b.update(false, t += 10);
  TEST_ASSERT_EQUAL(PRESS_SHORT, got);
  // long press fires while held, release is then ignored
  got = PRESS_NONE;
  for (int i = 0; i < 100 && !got; i++) got = b.update(true, t += 10);
  TEST_ASSERT_EQUAL(PRESS_LONG, got);
  for (int i = 0; i < 20; i++) TEST_ASSERT_EQUAL(PRESS_NONE, b.update(true, t += 10));
  for (int i = 0; i < 10; i++) TEST_ASSERT_EQUAL(PRESS_NONE, b.update(false, t += 10));
}

void test_network_timing() {
  TEST_ASSERT_EQUAL(3000, pollIntervalMs(true));
  TEST_ASSERT_EQUAL(60000, pollIntervalMs(false));
  TEST_ASSERT_EQUAL(1000, backoffMs(0));
  TEST_ASSERT_EQUAL(4000, backoffMs(2));
  TEST_ASSERT_EQUAL(30000, backoffMs(5));
  TEST_ASSERT_EQUAL(30000, backoffMs(50));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_ascii_copy);
  RUN_TEST(test_format_age);
  RUN_TEST(test_format_request);
  RUN_TEST(test_seen_ids);
  RUN_TEST(test_tune_plays_through);
  RUN_TEST(test_every_type_has_a_distinct_tune);
  RUN_TEST(test_button_short_and_long);
  RUN_TEST(test_network_timing);
  return UNITY_END();
}
