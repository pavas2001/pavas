# Pixberry Smart Table Cube Reel (Malayalam)

`pixberry-smart-cube-reel.mp4` is a 1080×1920, 29-second Instagram Reel with Malayalam on-screen text. `pixberry-smart-cube-reel-cover.png` is its cover. It's built from three AI-generated clips (Gemini), which are in `source/`.

| Time | Scene | On-screen text |
|---|---|---|
| 0:00 | The couple walk in. It's a quiet café, but there's no staff | ശാന്തമായ കഫേ, എന്നാൽ സ്റ്റാഫിനെ കാണാനില്ലേ? |
| 0:04 | Close-up: frustrated | വിളിച്ചിട്ടും ആരും വരുന്നില്ല… |
| 0:07 | They give up and walk out | കാത്തിരുന്ന് മടുത്ത് അവർ ഇറങ്ങിപ്പോയി |
| 0:10 | With Pixberry: the Smart Cube on the table, one touch | ഇനി ടേബിളിൽ Pixberry Smart Cube |
| 0:12 | Close-up: the cube lights up | ഒറ്റ ടച്ച്: SERVICE അല്ലെങ്കിൽ BILL |
| 0:14 | The waiter's phone: "Pixberry Alert · Table 12 · Service" | വെയിറ്ററുടെ ഫോണിൽ ഉടൻ അലേർട്ട് |
| 0:15 | The waiter sees it in the kitchen and heads out | അടുക്കളയിൽ ആയാലും അറിയും |
| 0:18 | The cube turns green | പച്ച ലൈറ്റ് = കണ്ടു, ഇതാ വരുന്നു |
| 0:20 | The waiter at the table, happy guests | കാത്തിരിപ്പില്ല. സന്തോഷമുള്ള കസ്റ്റമർ. |
| 0:24 | End card: PIXBN Plus, free demo +91 92076 08672, pixberry.in | |

The music is one continuous track on sampled instruments. It starts with a quiet, ticking B-minor "waiting" mood and opens into a bright D-major groove when the cube appears, without stopping. The clips' own room sound sits quietly underneath. There are soft effects on the touch, the phone alert and the green light, and the PIXBN jingle plays on the end card.

To rebuild it, edit `SEGS` and `CAPTIONS` in `build.py`, then run:

```
python3 build.py source work pixberry-smart-cube-reel.mp4
```

It needs ffmpeg, Playwright, `fluidsynth`, `fluid-soundfont-gm`, `fonts-noto-core` (for Malayalam) and `mido`.
