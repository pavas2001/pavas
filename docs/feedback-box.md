# PIXBN Feedback Box — product concept

**One line:** a small box of physical rating buttons by the café exit or counter that guests press on their way out, feeding live satisfaction scores into Pixberry and alerting staff the moment someone leaves unhappy.

Status: concept. Nothing here is built yet. It reuses the Signal Cube hardware platform (ESP32-C3, LED ring, `/api/device/*`, pairing keys) so most of the stack already exists.

---

## 1. The problem

- **Almost nobody fills in feedback.** The QR menu already asks for stars after an order, but only a few percent of guests answer, and mostly the very happy or the very angry ones.
- **Feedback arrives too late.** A one-star Google review is the first time the owner hears that the coffee was cold on Tuesday. By then the guest is gone.
- **Scores aren't tied to anything.** A rating with no time, table, shift or staff attached can't tell a manager *what* to fix.

A physical button removes every barrier: no phone, no login, no typing, about one second. Guests press it the way they press a lift button. Response rates for this kind of device are typically 10–40× higher than a paper or QR survey.

## 2. The product

### 2.1 The Box (main unit)

A countertop or wall-mounted unit, about the size of a paperback lying flat, with **four large illuminated buttons**:

| Button | Colour | Icon | Score |
| --- | --- | --- | --- |
| Loved it | Dark green | Big smile | 4 |
| Good | Light green | Smile | 3 |
| Not great | Orange | Flat face | 2 |
| Bad | Red | Frown | 1 |

Four, not five: no neutral middle, so every press says something.

Above the buttons sits a **swappable question card** (printed insert or a small e-paper strip):

- "How was your visit today?" (default)
- "How was your coffee?" / "How fast was your order?" / "Was the washroom clean?"
- English / മലയാളം / any language, switchable from the back office.

**After a press:** the pressed button glows, a soft chime plays, and the LED bar shows "Thank you" (a sweep animation). If the guest pressed *Not great* or *Bad*, the **follow-up row** lights up (see 2.2).

### 2.2 The "why" row (optional follow-up)

A second row of five small buttons that only lights up after a low score, giving a reason in one more tap:

`Wait time` · `Food` · `Drinks` · `Staff` · `Cleanliness`

Labels are set per café. Unpressed for 8 seconds, it goes dark again and the rating is still saved. This turns "we got a 1" into "we got a 1 for wait time at 1:40 pm in the lunch rush," which is actionable.

### 2.3 Variants

| Variant | Where | Notes |
| --- | --- | --- |
| **Box Exit** | By the door or the billing counter | The main product. Mains-powered (USB-C) with a battery backup. |
| **Box Table** | On each table, the same size as a Signal Cube | Three buttons only. Can be a **seventh face mode of the Signal Cube**: tap the top 1/2/3 times. Lowest-cost entry. |
| **Box Washroom** | Wall-mounted inside the washroom | Question fixed to cleanliness. A low score sends a "check washroom" task straight to the staff app. |
| **Box Stand** | Floor stand for events, food courts, hotel lobbies | Bigger buttons, a brandable panel, a 4G option for sites without Wi-Fi. |

### 2.4 The "Bill moment" mode

At the billing counter, the cashier's POS can **arm** the box for the bill that was just paid. The next press within 60 seconds is linked to that order: table, items, waiter, total and time to serve. That's what lets reports say "orders over 25 minutes score 1.2 points lower".

An unarmed press is still saved, just as an anonymous visit rating.

## 3. Closing the loop (the reason to buy it)

A rating dashboard is nice. **Fixing the problem before the guest leaves** is what pays for the hardware.

1. A guest presses **Bad**, then **Wait time**.
2. Within a second the **Signal counter display** shows a red "Unhappy guest — wait time — Table 7 (bill just paid)" card. The manager's phone gets a lock-screen alert through the existing push system.
3. The manager catches the guest at the door, apologises, and offers a coupon. The staff app has a **"Send recovery coupon"** button that issues a one-time code over WhatsApp or SMS when the guest is a known loyalty customer, or prints it on the receipt printer.
4. The manager marks the alert **Recovered** or **Missed**. Recovery rate becomes a KPI.

Rules (settable): alert on *Bad* only, or on *Not great* too; alert only when the last *N* minutes saw more than *X* low scores (a "something is wrong right now" alarm, e.g. the espresso machine is broken).

## 4. What managers see

### 4.1 Live

- **Mood bar** on the counter display: rolling 30-minute score, coloured green → red.
- **Spike alarm**: three or more low scores in 15 minutes notifies the manager on duty.

### 4.2 Reports (new tab under Reports › Feedback)

| Report | Shows |
| --- | --- |
| **Satisfaction score** | % positive (Loved it + Good) and the average 1–4, per day, week and month, against the target. |
| **Heatmap** | Hour of day × day of week, coloured by score. Shows that Saturday 1–3 pm is the problem, not "service". |
| **Reasons** | Low-score reasons over time. "Wait time" complaints rising week over week. |
| **By shift and staff** | Average score for armed (bill-linked) ratings by waiter and by cashier. Shown only to managers, and only as team averages if the café turns on the privacy option. |
| **By item** | For linked ratings: items that appear more often in low-scoring orders than in high-scoring ones. |
| **Speed vs score** | Order-to-serve time (from the KDS) plotted against rating. |
| **Response rate** | Presses ÷ orders. Low means the box is badly placed or broken. |
| **Recovery** | Low-score alerts, how many were recovered, how fast. |
| **Branches** | Compare branches side by side (the ERP already supports several). |

**Weekly WhatsApp digest** to the owner: score, change, best and worst hour, top complaint reason, one suggestion.

## 5. Keeping the data honest

Physical buttons attract kids, bored guests and the occasional staff member padding their score.

- **Debounce**: one rating per 4 seconds. A second press within that window is ignored (the LED flashes white).
- **Mash filter**: more than 5 presses in 20 seconds is marked *suspect* and excluded from scores, still kept for audit.
- **After-hours filter**: presses outside opening hours (from Settings › opening hours) are dropped. Cleaning staff testing buttons at closing doesn't count.
- **Staff-test mode**: hold *Loved it* and *Bad* together for 3 s and the next 60 s of presses are tagged as a test.
- **Counts shown with confidence**: reports show "n = 12" beside every score and grey out averages from under 10 ratings.
- **Linked vs anonymous** are reported both separately and together, so an "armed" bias doesn't hide.

## 6. Hardware

Built on the same base as the Signal Cube so firmware, pairing, OTA and the server device API are shared.

| Part | Choice | Approx. cost (₹, at 500 units) |
| --- | --- | --- |
| MCU | ESP32-C3 module (Wi-Fi + BLE) | 180 |
| Main buttons | 4 × 60 mm arcade-style buttons with LED, or capacitive pads under a printed acrylic face | 320 |
| Why-row buttons | 5 × 12 mm tactile + RGB LEDs | 60 |
| Light bar | 12 × WS2812B strip | 60 |
| Sound | Small piezo or 8 Ω speaker with PAM8302 amp | 50 |
| Power | USB-C in, 18650 cell (≈ 3 days backup), TP4056 + boost | 200 |
| Optional display | 2.13" e-paper for the question | 450 |
| Enclosure | Injection-moulded ABS, or 3D-printed PETG for the pilot | 250 (moulded) |
| PCB + assembly | | 250 |
| **Total BOM** | without / with e-paper | **≈ ₹1,370 / ₹1,820** |

**Power and battery life.** On USB it stays on. On battery, the ESP32 deep-sleeps and the buttons wake it (EXT1 wake on GPIO), so a press costs about 2 seconds of Wi-Fi. Roughly 300 presses a day gives several months on a 18650 for a battery-only washroom or table unit.

**Offline.** If Wi-Fi is down, presses are stored in flash with a timestamp (an RTC synced from the server) and uploaded later. Up to ~5,000 queued ratings.

**Hygiene.** Smooth sealed face, wipeable with alcohol. Optional antimicrobial coating on the buttons. Capacitive pads also work with gloves off only — note for food-court use.

## 7. Software: how it plugs into Pixberry

### 7.1 Device API (same style as the Signal Cube)

Pair from the staff app: **Devices › Pair a feedback box** → choose location (Exit, Counter, Washroom, Table 7…) → copy the key. The box sends it as `X-Device-Key`.

| Call | Body | Notes |
| --- | --- | --- |
| `POST /api/device/rating` | `{ "score": 1-4, "reason": "wait" \| null, "pressed_at": "...", "queued": false, "seq": 1042 }` | `seq` makes retries idempotent. `queued: true` for offline uploads. |
| `POST /api/device/heartbeat` | `{ "battery": 92, "usb": true, "rssi": -58, "firmware": "1.0.0", "queue": 0 }` | Shared with the cube. |

Every response returns what the box should show:

```json
{ "light": "idle" | "thanks" | "ask_reason" | "closed" | "test",
  "question": { "en": "How was your visit today?", "ml": "..." },
  "reasons": ["wait", "food", "drinks", "staff", "clean"],
  "armed_order": 1834 }
```

`armed_order` lets the box show a subtle "linked to bill" glow on the bill-moment variant.

### 7.2 Data model (new SQLite tables)

```sql
CREATE TABLE feedback_devices (
  id INTEGER PRIMARY KEY, branch_id INTEGER, name TEXT, location TEXT,  -- 'exit','counter','washroom','table'
  table_id INTEGER, key_hash TEXT, question_set_id INTEGER,
  battery INTEGER, last_seen TEXT, firmware TEXT, active INTEGER DEFAULT 1
);
CREATE TABLE device_ratings (
  id INTEGER PRIMARY KEY, device_id INTEGER, branch_id INTEGER,
  score INTEGER CHECK (score BETWEEN 1 AND 4), reason TEXT,
  order_id INTEGER, staff_id INTEGER,          -- set when the box was armed for a bill
  pressed_at TEXT, received_at TEXT, seq INTEGER,
  flag TEXT,                                    -- NULL, 'suspect', 'test', 'after_hours'
  alert_status TEXT,                            -- NULL, 'open', 'recovered', 'missed'
  UNIQUE (device_id, seq)
);
CREATE TABLE feedback_questions (id INTEGER PRIMARY KEY, branch_id INTEGER, text_en TEXT, text_ml TEXT,
  reasons TEXT, active_from TEXT, active_to TEXT);
```

The existing `feedback` table (QR stars and comments) stays. Reports merge both sources, with a filter for *Box*, *QR* or *All*. A 1–5 QR star rating maps onto the 1–4 scale for combined views (5→4, 4→3, 3→2, 1–2→1).

### 7.3 Server and screens

- `server/feedback.js`: rating intake, filters (debounce, mash, hours), arming, alert rules, recovery coupons. Same pattern as `server/signal.js`.
- `server/routes/signal.js`: add the "unhappy guest" card and the mood bar to the counter display stream.
- POS: an **Ask for rating** button on the payment-done screen (arms the box). Optional auto-arm after every bill.
- Staff app: an alert banner, a **Send recovery coupon** action, and box battery and health next to the cube health.
- Admin: **Settings › Feedback Box** (questions, reasons, alert rules, targets, privacy) and **Reports › Feedback**.
- Simulator: `npm run box -- <key> 2 wait` like `npm run cube`, so everything can be built before hardware exists.

## 8. Business model

| Plan | Price idea | Includes |
| --- | --- | --- |
| **Hardware** | ₹3,999 per Box Exit, ₹1,499 per Box Table add-on | One-time; 1-year warranty |
| **Pixberry Feedback** add-on | ₹499 / branch / month | Reports, alerts, weekly digest, recovery coupons |
| **Standalone** | ₹799 / branch / month | Box + cloud dashboard for businesses **not** using Pixberry ERP (salons, clinics, petrol pumps, bank branches, public toilets, government offices) |
| **Rental** | ₹399 / month / box, no upfront | For pilots and seasonal events |

The standalone plan matters: satisfaction buttons are useful far beyond cafés, and each standalone customer is a lead for the ERP.

**Selling it:** "Find out who's unhappy before they post a review." Offer a 30-day free pilot with one box, and show the owner their heatmap at the end. The heatmap sells the subscription.

## 9. Roadmap

| Phase | Weeks | Deliverable |
| --- | --- | --- |
| 0. Software first | 1–2 | Tables, device API, simulator, Reports › Feedback, counter-display card. Testable with `npm run box`. |
| 1. Prototype | 3–5 | Hand-wired ESP32-C3 box, 3D-printed case, firmware sharing the cube's Wi-Fi setup, pairing and OTA code. |
| 2. Pilot | 6–10 | 5 cafés, 1 Box Exit each. Measure response rate, alert-to-recovery time, owner usage of reports. |
| 3. Bill moment + recovery | 8–10 | POS arming, linked reports, recovery coupons. |
| 4. Variants | 11–16 | Washroom box, Table mode on the Signal Cube, e-paper questions. |
| 5. Production | 16–24 | Custom PCB, moulded enclosure, BIS/CE-ready design, 500-unit batch, standalone plan. |

**Pilot success:** response rate over 15% of bills; at least one recovered guest per café per week; owners opening the report at least weekly.

## 10. Ideas for later

- **Voice note button**: hold to record a 10-second comment (I²S mic), transcribed and attached to the rating.
- **"Tell us more" QR**: a QR on the box opens a one-question form pre-linked to the last press.
- **Google review nudge**: after *Loved it* on an armed bill for a loyalty customer, send a WhatsApp asking for a Google review. Ask happy guests only after they've *already* said they're happy, never instead of listening to unhappy ones.
- **Staff recognition screen**: a weekly "team score" on the counter display, kept at team level to avoid blame.
- **Weather and event correlation**: tag days with rain, festivals or cricket matches to explain dips.
- **Kids' mode**: a fun animation per press for family restaurants, with presses counted separately.
- **Open API / webhooks**: push ratings to Google Sheets, Slack or a franchise HQ dashboard.

## 11. Risks

| Risk | Mitigation |
| --- | --- |
| Guests ignore it | Placement guide (eye level, in the exit path, a lit question), cashier "please rate us" prompt, response-rate report flags poorly placed boxes. |
| Junk presses | Debounce, mash filter, hours filter, n-counts on every score (section 5). |
| Staff feel watched | Team-level averages by default, per-person views opt-in, frame it as recognition plus recovery, not punishment. |
| Wi-Fi in basements and washrooms | Offline queue; BLE relay via a nearby Signal Cube or the counter tablet as a later option. |
| Hardware returns | Few moving parts, replaceable button caps, OTA updates, health shown in the staff app before the café notices a fault. |
| Copycat market | Advantage is the ERP link (bill-level scores, recovery coupons, item and speed analysis), which a stand-alone button box can't do. |
