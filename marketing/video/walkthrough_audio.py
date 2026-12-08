"""Soundtrack for the PIXBN Plus full walkthrough video.

Music: the modern half-time groove from ../instagram/sound.py, arranged in sections
(soft intro, main groove, a lighter break while the guest's phone is on screen, finale).
Sound effects land on the clicks, keys and events the recorder logged in timeline.json.

    python3 walkthrough_audio.py timeline.json out.wav
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'instagram'))
from sound import (SR, add, place, groove, pad, swell, subdrop, reverb, write_wav, sonic_logo, WARM, WISTFUL,
                   sfx_click, sfx_pop, sfx_whoosh, sfx_chime, sfx_kaching, sfx_ping, sfx_sparkle, mallet, TAP_NOTES)

tl = json.load(open(sys.argv[1]))
off = tl['frames'][0] - tl['t0']                    # video starts at the first captured frame
dur = tl['t1'] - tl['frames'][0]
E = [dict(e, t=e['t'] - off) for e in tl['events']]
caps = [e['t'] for e in E if e['type'] == 'cap']
intro_end = caps[0] - 0.9
stage_in, stage_out = caps[4] + 8.4, caps[5] - 1.6   # the guest's phone scene
outro = next(e['t'] for e in E if e['type'] == 'outro')

n = int(dur * SR)
music, sfx = np.zeros((n, 2)), np.zeros((n, 2))

# ---------- music ----------
add(music, 0, pad(WARM[0][1], intro_end + 0.6, 0.8, 2200), 0.9)             # intro: soft pad
add(music, max(0, intro_end - 1.3), swell(1.3), 0.8)
add(music, intro_end, subdrop(), 0.7)
main = groove(stage_in - intro_end + 1, 140, WARM, hook=True, hook_gain=0.55)
place(music, intro_end, stage_in + 0.6, main, 0.05, 0.9)
brk = groove(stage_out - stage_in + 1, 140, WISTFUL, drums=False, hook=True, hook_gain=0.45)  # lighter break
place(music, stage_in, stage_out + 0.5, brk, 0.6, 0.6)
add(music, stage_out - 1.2, swell(1.2), 0.7)
add(music, stage_out, subdrop(), 0.6)
back = groove(outro - stage_out + 1, 140, WARM, hook=True, hook_gain=0.5)
place(music, stage_out, outro + 0.4, back, 0.05, 0.6)
add(music, outro - 0.1, pad(WARM[0][1], dur - outro + 0.5, 0.9, 5200), 0.9)  # finale chord under the logo
music *= np.minimum(1, (dur - np.arange(n) / SR) / 2.5)[:, None]

# ---------- sound effects ----------
k = 0
for e in E:
    t, ty = e['t'], e['type']
    if t < 0 or t > dur - 0.05: continue
    if ty == 'click':  add(sfx, t, sfx_click(1.4), 1.0); add(sfx, t, mallet(TAP_NOTES[k % 6], 0.25, 0.4), 1.0); k += 1
    elif ty == 'key':  add(sfx, t, sfx_click(0.55), 1.0, pan=0.15)
    elif ty == 'pop':  add(sfx, t, sfx_pop(81 + 2 * (k % 3), 0.7), 1.0)
    elif ty == 'swoosh': add(sfx, t - 0.2, sfx_whoosh(0.55, 0.6), 1.0)
    elif ty == 'success': add(sfx, t, sfx_chime(), 0.55)
    elif ty == 'chime': add(sfx, t, sfx_chime(), 0.45)
    elif ty == 'ding': add(sfx, t, sfx_ping(), 0.5)
    elif ty == 'cash': add(sfx, t, sfx_kaching(), 0.6)
    elif ty == 'cap':  add(sfx, t + 0.05, mallet(93, 0.35, 0.8), 1.0, pan=-0.2)
    elif ty == 'intro': add(sfx, 0.2, sfx_sparkle(), 0.6); sonic_logo(sfx, 0.5, 0.8)
    elif ty == 'outro': add(sfx, t - 0.15, sfx_whoosh(0.6), 0.9); sonic_logo(sfx, t + 0.2); add(sfx, t + 1.6, sfx_sparkle(), 0.5)

music = reverb(music, 2.4, 0.25)
sfx = reverb(sfx, 1.6, 0.18)
mix = music / (np.abs(music).max() + 1e-9) * 0.46 + sfx / (np.abs(sfx).max() + 1e-9) * 0.5
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
write_wav(sys.argv[2], mix * 0.9 / np.abs(mix).max())
print('wrote', sys.argv[2], round(dur, 2), 's; stage', round(stage_in, 1), '-', round(stage_out, 1), 'outro', round(outro, 1))
