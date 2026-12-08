"""Soundtrack for the PIXBN Plus full walkthrough video.

Music: an uplifting corporate / tech track in D major at 112 BPM, played on sampled instruments
(the FluidR3 General MIDI soundfont: piano, strings, warm pad, finger bass, vibraphone, drums)
and then mixed and mastered. The shape follows the first cut: a soft pad and strings under the
intro card, a reverse-cymbal riser, an impact on the downbeat, then one continuous groove that runs
unbroken to the end and fades out. Every 16 bars the arrangement opens up or settles down a little
(drums, shaker, melody) so four minutes never feel like a loop, but the beat never stops.

Sound effects are kept subtle, like a product film: soft clicks and keys on the logged events,
gentle bells for "order sent", "ready" and "paid", and the PIXBN jingle at the start and end.

    python3 walkthrough_audio.py timeline.json out.wav
Needs fluidsynth, the FluidR3_GM soundfont (apt: fluidsynth fluid-soundfont-gm) and mido.
"""
import json, os, random, subprocess, sys, tempfile, wave
import numpy as np
import mido
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'instagram'))
from sound import (SR, add, reverb, write_wav, sonic_logo, subdrop,
                   sfx_click, sfx_pop, sfx_whoosh, sfx_chime, sfx_kaching, sfx_ping, sfx_sparkle)

SF2 = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
BPM = 112
BEAT = 60 / BPM
BAR = 4 * BEAT
TPB = 480

tl = json.load(open(sys.argv[1]))
off = tl['frames'][0] - tl['t0']                    # video starts at the first captured frame
dur = tl['t1'] - tl['frames'][0]
E = [dict(e, t=e['t'] - off) for e in tl['events']]
caps = [e['t'] for e in E if e['type'] == 'cap']
drop = caps[0] - 0.9                                 # the intro card leaves: the groove comes in
outro = next(e['t'] for e in E if e['type'] == 'outro')
rnd = random.Random(7)

# ---------------- composition ----------------
# I - V - vi - IV in D major
CHORDS = [('D', 38, [62, 66, 69]), ('A', 45, [61, 64, 69]), ('Bm', 47, [62, 66, 71]), ('G', 43, [62, 67, 71])]
HOOK = [[74, None, 69, None, 71, None, 69, 66], [69, None, None, None, 64, 66, 69, None],
        [71, None, 69, None, 66, None, 64, None], [62, None, 64, 66, 67, None, 66, None]]
CH = dict(piano=0, strings=1, pad=2, bass=3, vibes=4, fx=5, drums=9)
PROG = dict(piano=0, strings=48, pad=89, bass=33, vibes=11, fx=119)


class Track:
    def __init__(self): self.ev = []
    def note(self, ch, t, m, sec, vel):
        if t + sec <= 0 or t >= dur: return
        t = max(0.0, t)
        vel = int(max(1, min(127, vel)))
        self.ev.append((t, 1, mido.Message('note_on', channel=ch, note=m, velocity=vel)))
        self.ev.append((min(dur + 2, t + sec), 0, mido.Message('note_off', channel=ch, note=m, velocity=0)))
    def cc(self, ch, t, c, v): self.ev.append((max(0, t), 0, mido.Message('control_change', channel=ch, control=c, value=int(v))))
    def save(self, path, programs):
        mid = mido.MidiFile(ticks_per_beat=TPB); tr = mido.MidiTrack(); mid.tracks.append(tr)
        tr.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(BPM)))
        for name, ch in programs:
            tr.append(mido.Message('program_change', channel=ch, program=PROG[name]))
        last = 0
        for t, _, msg in sorted(self.ev, key=lambda x: (x[0], x[1])):
            tick = int(round(t / BEAT * TPB)); tr.append(msg.copy(time=tick - last)); last = tick
        mid.save(path)


hum = lambda s=0.008: rnd.uniform(-s, s)             # a little human timing
music, drums = Track(), Track()
for name in ('piano', 'strings', 'pad', 'bass', 'vibes', 'fx'):
    music.cc(CH[name], 0, 91, {'piano': 50, 'strings': 70, 'pad': 80, 'bass': 10, 'vibes': 75, 'fx': 40}[name])  # reverb send
    music.cc(CH[name], 0, 7, {'piano': 100, 'strings': 82, 'pad': 70, 'bass': 108, 'vibes': 72, 'fx': 90}[name])
music.cc(CH['strings'], 0, 11, 40)

# intro: pad and strings swell in on D, soft piano notes, a reverse cymbal into the drop
music.note(CH['pad'], 0.0, 50, drop + 0.3, 70)
for m in (62, 66, 69, 74): music.note(CH['pad'], 0.0, m, drop + 0.3, 62)
for m in (50, 57, 62, 66): music.note(CH['strings'], 0.15, m, drop + 0.2, 58)
for i in range(int(drop / BEAT * 2)):               # strings crescendo (expression)
    music.cc(CH['strings'], i * BEAT / 2, 11, 40 + 70 * (i * BEAT / 2) / drop)
k = 0
for t in np.arange(drop - BAR * 3, drop - 0.2, BEAT):
    if t > 0.6:
        m = [62, 66, 69, 74, 69, 66][k % 6]; k += 1
        music.note(CH['piano'], t + hum(), m, BEAT * 1.6, 48 + 6 * (t / drop))
music.note(CH['fx'], drop - 2.0, 60, 2.05, 100)     # reverse cymbal lands on the downbeat

# main groove: one continuous run of bars from the drop to the end
nbars = int(np.ceil((dur - drop) / BAR)) + 1
for b in range(nbars):
    t0 = drop + b * BAR
    if t0 >= dur: break
    _, root, ch = CHORDS[b % 4]
    sec = (b // 16) % 4                              # 0 calm, 1 full, 2 lighter, 3 fullest
    full = sec in (1, 3)
    # strings and pad: whole-bar chords
    for m in [root + 12] + ch: music.note(CH['strings'], t0, m, BAR + 0.05, 60 if full else 52)
    for m in ch: music.note(CH['pad'], t0, m + 12, BAR + 0.1, 46)
    # piano: broken chord in eighths
    tones = ch + [ch[0] + 12]
    for i, idx in enumerate([0, 1, 2, 3, 2, 1, 2, 3]):
        music.note(CH['piano'], t0 + i * BEAT / 2 + hum(), tones[idx] + (12 if full and i % 4 == 3 else 0), BEAT * 0.9,
                   (74 if i % 2 == 0 else 60) + rnd.randint(-5, 5))
    # bass: root on the beat, octave pushes
    for i, (pos, ln, o) in enumerate([(0, 1.5, 0), (1.5, 0.5, 0), (2, 1.0, 12), (3, 0.5, 0), (3.5, 0.5, 0)]):
        music.note(CH['bass'], t0 + pos * BEAT + hum(0.004), root + o, ln * BEAT * 0.92, 96 if pos == 0 else 84)
    # melody: in the fuller sections
    if full:
        for i, m in enumerate(HOOK[b % 4]):
            if m: music.note(CH['vibes'], t0 + i * BEAT / 2 + hum(), m + 12, BEAT * 1.4, 78 + rnd.randint(-6, 6))
    # drums
    D = lambda n, t, v: drums.note(9, t + hum(0.004), n, 0.12, v + rnd.randint(-4, 4))
    if b % 16 == 0: D(49, t0, 80 if b == 0 else 92)                                # crash on every new section
    for q in range(4):
        if q in (0, 2) or full: D(36, t0 + q * BEAT, 108)        # kick: 1 & 3, four-on-the-floor when full
        if q in (1, 3): D(39 if full else 37, t0 + q * BEAT, 84 if full else 70)   # clap / side stick
    for e8 in range(8): D(42, t0 + e8 * BEAT / 2, 64 if e8 % 2 == 0 else 44)       # closed hats
    if sec == 3 or (full and b % 2): D(46, t0 + 3.5 * BEAT, 52)                   # open hat lift
    if full:
        for s16 in range(16): D(70, t0 + s16 * BEAT / 4, 38 if s16 % 2 else 52)   # shaker
    if b % 8 == 7:                                               # small fill into the next phrase
        for j, s16 in enumerate(range(12, 16)): D(38, t0 + s16 * BEAT / 4, 60 + 10 * j)

# ending: the last chord rings over the end card
for m in (38, 50, 62, 66, 69, 74): music.note(CH['strings'], outro, m, dur - outro + 1, 64)

# ---------------- render (sampled instruments) ----------------
def render(track, programs, gain):
    with tempfile.TemporaryDirectory() as tmp:
        mid, wav = os.path.join(tmp, 'a.mid'), os.path.join(tmp, 'a.wav')
        track.save(mid, programs)
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', str(gain), '-r', str(SR), '-T', 'wav', '-F', wav, SF2, mid],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with wave.open(wav) as w:
            a = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2) / 32768.0
    n = int(dur * SR); out = np.zeros((n, 2)); out[:min(n, len(a))] = a[:n]
    return out

mus = render(music, [(k, CH[k]) for k in ('piano', 'strings', 'pad', 'bass', 'vibes', 'fx')], 0.5)
drm = render(drums, [], 0.5)
n = len(mus)

# light sidechain: the music breathes with the kick (about 2.5 dB)
duck = np.ones(n)
for t, _, msg in drums.ev:
    if msg.type == 'note_on' and msg.note == 36:
        i = int(t * SR); env = 1 - 0.25 * np.exp(-np.linspace(0, 6, int(0.22 * SR)))
        j = min(n, i + len(env)); duck[i:j] = np.minimum(duck[i:j], env[:j - i])
mus *= duck[:, None]
add(mus, drop, subdrop(0.3), 1.0)                    # a soft low impact under the first downbeat
musbus = mus / (np.abs(mus).max() + 1e-9) * 0.62 + drm / (np.abs(drm).max() + 1e-9) * 0.42
musbus *= np.minimum(1, (dur - np.arange(n) / SR) / 3.0)[:, None]   # fade out over the last 3 s

# ---------------- sound effects (subtle) ----------------
sfx = np.zeros((n, 2))
for e in E:
    t, ty = e['t'], e['type']
    if t < 0 or t > dur - 0.05: continue
    if ty == 'click':  add(sfx, t, sfx_click(1.0), 1.0)
    elif ty == 'key':  add(sfx, t, sfx_click(0.4), 1.0, pan=0.15)
    elif ty == 'pop':  add(sfx, t, sfx_pop(86, 0.35), 1.0)
    elif ty == 'swoosh': add(sfx, t - 0.2, sfx_whoosh(0.5, 0.35), 1.0)
    elif ty in ('success', 'chime'): add(sfx, t, sfx_chime(), 0.35)
    elif ty == 'ding': add(sfx, t, sfx_ping(), 0.35)
    elif ty == 'cash': add(sfx, t, sfx_kaching(), 0.45)
    elif ty == 'intro': add(sfx, 0.2, sfx_sparkle(), 0.5); sonic_logo(sfx, 0.5, 0.7)
    elif ty == 'outro': add(sfx, t - 0.15, sfx_whoosh(0.6, 0.6), 1.0); sonic_logo(sfx, t + 0.2, 0.9); add(sfx, t + 1.6, sfx_sparkle(), 0.4)
sfx = reverb(sfx, 1.4, 0.15)

mix = musbus + sfx / (np.abs(sfx).max() + 1e-9) * 0.3
mix /= np.abs(mix).max()
with tempfile.TemporaryDirectory() as tmp:            # mastering: clean lows, gentle glue, limiter
    raw = os.path.join(tmp, 'raw.wav'); write_wav(raw, mix * 0.8)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-af',
                    'highpass=f=30,equalizer=f=320:t=q:w=1.2:g=-2,equalizer=f=3200:t=q:w=1.5:g=1,'
                    'treble=g=1.5:f=10000,acompressor=threshold=-20dB:ratio=2:attack=25:release=250:makeup=2,'
                    'alimiter=limit=0.9:attack=5:release=60', '-ar', str(SR), sys.argv[2]], check=True)
print('wrote', sys.argv[2], round(dur, 2), 's; drop at', round(drop, 2), 's, bars', nbars)
