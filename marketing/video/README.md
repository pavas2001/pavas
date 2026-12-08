# PIXBN Plus: full walkthrough video

`pixbn-plus-walkthrough.mp4` is a 1920×1080, 30 fps, 4 min 9 s tour of the latest PIXBN Plus (the PHP edition, v4.6.3), with captions, a soundtrack and an intro and outro card. `pixbn-plus-walkthrough-cover.png` is the thumbnail.

Everything on screen is the real app running a demo café, "Bloom Café". The demo has a seeded menu, a week of orders, stock, suppliers, staff and reservations. Nothing was mocked up. The orders, kitchen tickets, the QR order and the UPI settlement in the video were all made live during the recording.

One thing was changed for the recording only: the demo runs on the 14-day free trial, so the trial banner (`#licBanner`) was hidden with CSS. The app itself was not modified.

## Chapters (for YouTube)

```
0:00 Intro
0:07 Sign in
0:12 Home dashboard
0:31 Taking an order (POS)
0:48 Kitchen screen
0:59 Token display
1:07 Guest QR ordering on the phone
1:27 Confirming QR orders
1:37 Tables & floor
1:45 Bills & UPI payment
2:12 Menu
2:23 Dish stock
2:32 Ingredients, recipes & food cost
2:45 Suppliers & purchases
2:54 Customers & Khata
3:03 Reservations
3:11 Reports
3:28 Ctrl+K search & dark mode
3:45 Setup
3:55 Windows & Android apps
4:00 How to get PIXBN Plus
```

## How it was made

- `record.js` drives the app in Chromium with Playwright and records the screen with Chrome's screencast. It runs at a 1280×720 viewport, scaled ×1.5, in the Asia/Kolkata timezone, with the phone's location set inside the café's 100 m radius. Before each take it reloads the demo database from a snapshot. It also logs every click, key press and event to `walkthrough-timeline.json`.
- `overlay.js` is injected into the page. It draws the captions, the cursor and click ripples, the intro and outro cards, and the phone frame for the guest scene. The phone frame loads the real guest menu (`menu.php?t=<table token>`).
- `walkthrough_audio.py` builds the soundtrack: an uplifting corporate / tech track in D major at 112 BPM. It is written as MIDI and played on sampled instruments (piano, strings, warm pad, bass, vibraphone and drums from the free FluidR3 General MIDI soundfont), then mixed with a light sidechain and mastered (EQ, gentle compression, limiter). It opens with a soft pad under the intro card and a reverse cymbal into the first beat, then plays as one continuous track until it fades out at the end. Sound effects are subtle and land on the logged clicks. No licensed music is used.

To make it again:

1. Run PIXBN under PHP 8.3 with MariaDB, seeded with the demo data.
2. Run `node record.js take`.
3. Join the frames with ffmpeg's concat demuxer at 30 fps.
4. Run `python3 walkthrough_audio.py take/timeline.json music.wav` (needs `fluidsynth`, `fluid-soundfont-gm` and `pip install mido`).
5. Mux the audio in with `loudnorm=I=-14`.
