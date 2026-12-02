// Unit tests for the pay display logic. Run on a computer: pio test -e native
#include <PayLogic.h>
#include <unity.h>

using namespace pay;

// What the server sent for upi://pay?pa=mycafe@okaxis&pn=Cafe&cu=INR (a 29 × 29, version 3 QR)
static const char* QR29 =
    "fe42bbfc10dd506eaa84bb758aa5dbabedaec17d9507faaaafe0105700be4b53e34f63d553f668ed51970106e0b403aaf247ffdabdab90881112ab0361362395df60dd71d94a82728b7894fe005a4447f99eea105e8718babb4fbdd5af88eeaa71b504235bafe98f2600";
static uint8_t buf[MAX_QR_BYTES];

void setUp() {}
void tearDown() {}

// Every QR has a 7 × 7 finder square in three corners: dark ring, light ring, dark 3 × 3 centre.
static void assertFinder(int ox, int oy, int size) {
  for (int y = 0; y < 7; y++)
    for (int x = 0; x < 7; x++) {
      const bool ring = x == 0 || y == 0 || x == 6 || y == 6, centre = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      TEST_ASSERT_EQUAL_MESSAGE(ring || centre, moduleAt(buf, size, ox + x, oy + y), "finder pattern");
    }
}

void test_decodes_server_grid() {
  TEST_ASSERT_TRUE(decodeQr(QR29, 29, buf, sizeof buf));
  assertFinder(0, 0, 29);
  assertFinder(22, 0, 29);
  assertFinder(0, 22, 29);
  // timing pattern: row 6 alternates dark/light between the finders
  for (int x = 8; x < 21; x++) TEST_ASSERT_EQUAL(x % 2 == 0, moduleAt(buf, 29, x, 6));
  // outside the grid is the light quiet zone
  TEST_ASSERT_FALSE(moduleAt(buf, 29, -1, 0));
  TEST_ASSERT_FALSE(moduleAt(buf, 29, 29, 3));
}

void test_rejects_bad_grids() {
  TEST_ASSERT_FALSE(decodeQr(QR29, 25, buf, sizeof buf));           // wrong size for the data
  TEST_ASSERT_FALSE(decodeQr(QR29, 30, buf, sizeof buf));           // not a QR size
  TEST_ASSERT_FALSE(decodeQr(QR29, 61, buf, sizeof buf));           // bigger than we can draw
  TEST_ASSERT_FALSE(decodeQr("zz", 21, buf, sizeof buf));
  TEST_ASSERT_FALSE(decodeQr(nullptr, 21, buf, sizeof buf));
  TEST_ASSERT_FALSE(decodeQr(QR29, 29, buf, 10));                   // buffer too small
}

void test_layout_fits_and_centres() {
  // 29 modules + 2 × 2 quiet = 33 cells in a 240 × 224 box: 6 px each, 198 px square
  QrLayout l = qrLayout(29, 0, 40, 240, 224);
  TEST_ASSERT_EQUAL(6, l.px);
  TEST_ASSERT_EQUAL(198, l.side);
  TEST_ASSERT_EQUAL(21, l.x);
  TEST_ASSERT_EQUAL(40 + 13, l.y);
  // the biggest QR still gets at least 3 px per module on a 240 px wide screen
  l = qrLayout(57, 0, 0, 240, 224);
  TEST_ASSERT_TRUE(l.px >= 3);
  TEST_ASSERT_TRUE(l.side <= 224);
  // never zero
  TEST_ASSERT_EQUAL(1, qrLayout(57, 0, 0, 10, 10).px);
}

void test_screen_names() {
  TEST_ASSERT_EQUAL(SCREEN_IDLE, screenFromName("idle"));
  TEST_ASSERT_EQUAL(SCREEN_BILL, screenFromName("bill"));
  TEST_ASSERT_EQUAL(SCREEN_PAID, screenFromName("paid"));
  TEST_ASSERT_EQUAL(SCREEN_SETUP, screenFromName("setup"));
  TEST_ASSERT_EQUAL(SCREEN_NONE, screenFromName("party"));
  TEST_ASSERT_EQUAL(SCREEN_NONE, screenFromName(nullptr));
}

void test_retry_backoff() {
  TEST_ASSERT_EQUAL_UINT32(0, retryDelayMs(0));
  TEST_ASSERT_EQUAL_UINT32(1000, retryDelayMs(1));
  TEST_ASSERT_EQUAL_UINT32(8000, retryDelayMs(4));
  TEST_ASSERT_EQUAL_UINT32(16000, retryDelayMs(5));
  TEST_ASSERT_EQUAL_UINT32(30000, retryDelayMs(6));
  TEST_ASSERT_EQUAL_UINT32(30000, retryDelayMs(100));
}

void test_stale_bill_falls_back_to_plain_qr() {
  TEST_ASSERT_EQUAL(SCREEN_BILL, offlineScreen(SCREEN_BILL, 5000, true));     // a short blip: keep the bill
  TEST_ASSERT_EQUAL(SCREEN_IDLE, offlineScreen(SCREEN_BILL, 60000, true));    // too long: amount may be wrong
  TEST_ASSERT_EQUAL(SCREEN_BILL, offlineScreen(SCREEN_BILL, 600000, false));  // nothing safer to show
  TEST_ASSERT_EQUAL(SCREEN_IDLE, offlineScreen(SCREEN_PAID, 1000, true));
  TEST_ASSERT_EQUAL(SCREEN_IDLE, offlineScreen(SCREEN_IDLE, 600000, true));
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_decodes_server_grid);
  RUN_TEST(test_rejects_bad_grids);
  RUN_TEST(test_layout_fits_and_centres);
  RUN_TEST(test_screen_names);
  RUN_TEST(test_retry_backoff);
  RUN_TEST(test_stale_bill_falls_back_to_plain_qr);
  return UNITY_END();
}
