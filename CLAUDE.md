# CLAUDE.md

Pixberry ERP is café management software: QR ordering, POS and billing, kitchen display, inventory, staff and reports, plus **Pixberry Signal** (table cubes, counter display, waiter app). `README.md` documents features, environment variables, the cube API and the project layout; keep it in step when any of those change.

## Commands

```bash
npm ci
npm run seed        # demo café, prints the demo cube keys
npm run dev         # http://localhost:3000, restarts on change
npm test            # all tests
node --disable-warning=ExperimentalWarning --test --test-name-pattern="geofence" test/api.test.js   # one test
npm run cube -- <key> water   # simulate a Signal Cube
```

Node 22.13+ is required (built-in `node:sqlite`). There is no build step, linter or formatter.

**Tests depend on the time of day.** The seeded café is open 08:00–22:00 Asia/Kolkata (23:00 Fri/Sat). Outside those hours, 5 tests fail because the café counts as closed: four cube tests in `signal.test.js` and "does nothing while the café is open" in `windows.test.js`. Check the IST time before treating these as a regression.

Tests seed a temporary database, start the real app and call it over HTTP. `PIXBERRY_DB` must be set before requiring anything in `server/`, because `db.js` opens the database on load.

## Server (`server/`, CommonJS, Express 5)

- **Database:** use `all`, `get`, `run`, `insert`, `update` and `tx` from `db.js`. All are synchronous. Wrap multi-step writes in `tx(() => …)`; never pass it an async function. Always bind values with `?`. `insert`/`update` put object keys straight into the SQL, so never pass them a raw request body.
- **Schema changes:** tables are `CREATE TABLE IF NOT EXISTS` in `db.js`, which won't alter existing databases. Add new columns to existing tables with `addColumn(...)`.
- **Money** is integer paise everywhere, including the API. Convert to rupees only for display.
- **Time:** store UTC ISO strings (`nowIso()`). Work out "today", opening hours and schedules in the café's timezone with `localParts()` and `isOpenNow()`, not the server's local time.
- **Routes:** guard every staff route with `requirePerm(...)` or `requireUser`; permissions are defined in `auth.js`. Only `/api/public` (QR guests) and `/api/device` (cubes, by `X-Device-Key`) skip staff sign-in. Use `req.branchId` to scope data to a branch. Simple entities use `crud()` with a field whitelist.
- **Errors:** throw `httpError(status, message)`. The message is shown to users, so write it in plain language.
- **Side effects:** `audit()` for important changes, `emit()` for live updates over SSE, `notify()` for in-app alerts.
- **Settings:** add defaults to `DEFAULT_SETTINGS` in `util.js`; read with `getSetting()`.

Rules to preserve:

- The server recalculates prices and totals (`orders.js`); never trust amounts from the client.
- The location check runs on the server for every QR order and service request, and blocks if no location is saved. Never send the café's coordinates to guests.
- Order submits are idempotent (`client_ref`).
- Only one server process can run: SQLite, the event bus and sign-in throttling are all local to it.

## Frontend (`public/`, plain ES modules, no framework or bundler)

- Share code through `/assets/lib.js` (`esc`, `money`, `paise`, `request`, `toast`) and `/assets/staff.js` (session, `api`, `can`). Back-office form and table helpers are in `/admin/ui.js`.
- Each back-office section is `admin/views/<name>.js`, exporting `render(el)`.
- Pages are built with `innerHTML`, so wrap all user or database text in `esc()`.
- When adding a file to the app shell, add it to `SHELL` in `sw.js` and bump `CACHE`.

## Other parts

- `firmware/signal-cube/`: ESP32-C3, PlatformIO. Logic that can be tested without hardware goes in `lib/CubeLogic`; run `pio test -e native`. Changes to `/api/device` must stay compatible with cubes already in use.
- `mobile/`: Capacitor app that loads the live server. It has its own `package.json`.
- `windows/`: installer that runs Pixberry as a service, starting from `scripts/run-with-config.js`.
- The Android app and Windows installer are built by manually run GitHub Actions. No workflow runs the tests, so run `npm test` before pushing.
- `replica/`: research notes on another product, used for planning. Don't copy its code, text or assets.

Never commit `data/`, `backups/`, `*.db`, keys or Firebase credentials.
