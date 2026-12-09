# PomCaff

PomCaff promotes cafés, resto-cafés, bakeries and hotels with discount coupons and combo offers.
Diners sign up with their mobile number and claim deals; café owners sign up, upload offers, and those
offers show up on the front page straight away.

Every picture on the site is a real photograph (owners' uploads, or the Unsplash photos in
`public/img`, credited in `public/img/CREDITS.md`). The logo is the only drawn artwork.

## Pages

| Path | Who | What |
|---|---|---|
| `/` | everyone | Main panel (Coupons · Offers · Cafés · Login), auto-scrolling panel of the newest offers, coupons with filters and search, combo offers with the café that serves each, cafés, explore by type, owner call-out, how it works |
| `/signup`, `/login` | diners | Mobile number + 6-digit code |
| `/wallet` | diners | Deals picked for you (AI), claimed codes, all live offers |
| `/cafe?id=` | everyone | One café and its offers |
| `/partner/signup`, `/partner/login` | café owners | Mobile number + code; sign-up also creates the café |
| `/partner/dashboard` | café owners | Upload a photo, “Write my offer” with AI, publish coupons/combos, edit/pause/delete, check diners' codes, café profile and stats |
| `/brand.html`, `/wireframe.html` | team | Brand kit and site structure |

## AI

- **Writes owners' offers:** the owner types a few words (and can add a photo); Claude writes the title, description, headline number, items and terms. The owner checks it before publishing.
- **Picks deals for diners:** Claude ranks live deals for each diner from what they claimed before.
- **Starting content:** 8 fictional sample cafés and 18 offers written by AI, each tagged “Sample”. Set `SEED_SAMPLES=0` to remove them.

Without `ANTHROPIC_API_KEY` the site still works: simple rules stand in for both AI features.
Requests use server-side fallbacks, so a declined request is retried on a fallback model automatically.

## Settings (environment variables)

| Name | Needed | What |
|---|---|---|
| `ANTHROPIC_API_KEY` | for AI | Turns on Claude for offer writing and picks |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | for real SMS | Until all three are set the site runs in **test mode**: login codes are shown on screen, so anyone can log in as any number. Set these before real launch. |
| `SESSION_SECRET` | optional | Otherwise a random secret is created and kept in the data folder |
| `DATA_DIR` | optional | Where the database and uploaded photos live (Docker: `/data`, mount a volume there) |
| `SEED_SAMPLES` | optional | `0` removes the sample cafés and offers |

## Run

```bash
npm install
npm start        # http://localhost:3000
npm test
```

Deploy: the `Dockerfile` and `railway.json` are ready for Railway. Use `pomcaff` as the service's root
directory and attach a volume at `/data`.

## Files

| Path | What |
|---|---|
| `server/` | Express app: `db.js` (SQLite), `auth.js` (mobile codes, sessions), `ai.js` (Claude), `routes.js` (API), `seed.js` (sample content) |
| `public/` | Pages, `site.css`, `js/` (one script per page plus `common.js`), `img/` photos, `assets/` logo |
| `test/` | API tests |
| `tools/make_logo.py` | Rebuilds the logo SVGs from the Lilita One font file |
| `screens/` | Pictures of the site, brand kit and structure |

**Fonts:** Anton (headlines, prices), Archivo (body; wide capitals for labels and buttons), Kalam (handwritten accents), all from Google Fonts.
**Colours:** Crimson #B3123A, Crimson dark #8E0E2E, Wine #5E0A1E, Ember #6E2A14, Gold #FFC20E, Orange #F15A24, Linen #E8D2B2, Green #1F8A4C.

## Hosting on Hostinger

Needs a plan that runs Node.js apps (Business or Cloud). In hPanel: **Websites → Add website → Node.js app**
(or Websites → Manage → Node.js), then **Upload files** and pick the `app_*.zip`.

| Setting | Value |
|---|---|
| Framework | Express |
| Node.js version | 22.x |
| Entry file | `server/index.js` |
| Start command | `npm start` (if asked) |
| Build command | none (leave empty) |

Environment variables (Node.js app → Environment variables):
- `DATA_DIR` = a folder **outside** the app folder, e.g. `/home/<your hPanel user>/pomcaff-data`, so the
  database and uploaded photos survive redeploys. Without it they live in `data/` inside the app and a new
  upload can wipe them.
- `NODE_ENV` = `production`
- `ANTHROPIC_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, `SEED_SAMPLES` as above.

The app listens on the `PORT` Hostinger gives it. Check it at `https://your-domain/healthz`.
