"""Builds the Pixberry Smart Table Cube Reel (1080x1920) from the three AI-generated clips.

Story: a couple walk into a quiet café, can't find any staff, wait and walk out (the problem).
Then a table with the Pixberry Smart Cube: one touch, the waiter's phone gets the alert, the cube
turns green, the waiter arrives (the fix). Ends on a PIXBN Plus card with the demo number.

Music is one continuous track on sampled instruments (FluidR3 GM): a sparse, ticking B-minor
"waiting" mood under the problem that opens into a bright D-major groove at the cube, without
stopping. Subtle sound effects on the touch, the phone alert and the green light.

    python3 build.py <clips dir with enter.mp4 press.mp4 cube.mp4> <work dir> <out.mp4>
"""
import json, os, subprocess, sys, wave
import numpy as np
import mido

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'instagram'))
from sound import SR, add, reverb, write_wav, sonic_logo, sfx_whoosh, sfx_ping, sfx_chime, sfx_sparkle, mallet, bell, hz

CLIPS, WORK, OUT = sys.argv[1:4]
os.makedirs(WORK, exist_ok=True)
FPS = 30

# (clip, start, length, caption index or None)
SEGS = [
    ('enter', 0.0, 4.4, 0),     # walk in, sit, look around
    ('enter', 4.5, 2.4, 1),     # close-up: frustrated
    ('enter', 7.0, 3.0, 2),     # they get up and leave
    ('press', 0.0, 2.45, 3),    # another table: the Smart Cube, a touch
    ('cube', 0.5, 1.9, 4),      # close-up: the cube lights up
    ('cube', 2.5, 1.5, 5),      # waiter's phone: "Pixberry Alert · Table 12 · Service"
    ('press', 2.5, 2.9, 6),     # in the kitchen, he sees it and heads out
    ('cube', 4.3, 1.9, 7),      # the cube turns green: seen, coming
    ('press', 6.0, 4.0, 8),     # waiter at the table, happy guests
]
END = 4.5
CAPTIONS = [
    dict(text='ശാന്തമായ കഫേ, എന്നാൽ<br><b>സ്റ്റാഫിനെ കാണാനില്ലേ?</b>'),
    dict(text='വിളിച്ചിട്ടും ആരും വരുന്നില്ല…'),
    dict(text='കാത്തിരുന്ന് മടുത്ത്<br><b>അവർ ഇറങ്ങിപ്പോയി</b>', accent='#ff9aa8'),
    dict(tag='WITH PIXBERRY', text='ഇനി ടേബിളിൽ<br><b>Pixberry Smart Cube</b>'),
    dict(text='ഒറ്റ ടച്ച്: <b>SERVICE</b> അല്ലെങ്കിൽ <b>BILL</b>'),
    dict(text='വെയിറ്ററുടെ ഫോണിൽ<br><b>ഉടൻ അലേർട്ട്</b>'),
    dict(text='അടുക്കളയിൽ ആയാലും<br><b>അറിയും</b>'),
    dict(text='<b style="color:#6ff0b0">പച്ച ലൈറ്റ്</b> = കണ്ടു,<br>ഇതാ വരുന്നു'),
    dict(text='കാത്തിരിപ്പില്ല.<br><b>സന്തോഷമുള്ള കസ്റ്റമർ.</b>'),
]
run = lambda *a: subprocess.run(a, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

# ---------- captions and end card ----------
json.dump({'captions': CAPTIONS}, open(f'{WORK}/spec.json', 'w'), ensure_ascii=False)
run('node', os.path.join(HERE, 'cards.js'), f'{WORK}/spec.json', WORK)

# ---------- video segments ----------
parts, t, starts = [], 0.0, []
for i, (clip, ss, ln, ci) in enumerate(SEGS):
    out = f'{WORK}/seg{i}.mp4'
    fade = f'fade=t=in:st=0.12:d=0.3:alpha=1,fade=t=out:st={ln - 0.32:.2f}:d=0.28:alpha=1'
    vf = (f'[0:v]scale=1080:1920:flags=lanczos,setsar=1,fps={FPS},eq=contrast=1.04:saturation=1.06[v];'
          f'[1:v]format=rgba,{fade}[c];[v][c]overlay=0:0:shortest=1,format=yuv420p')
    run('ffmpeg', '-y', '-ss', str(ss), '-t', str(ln), '-i', f'{CLIPS}/{clip}.mp4', '-loop', '1', '-t', str(ln),
        '-i', f'{WORK}/cap{ci}.png', '-filter_complex', vf, '-an', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', out)
    parts.append(out); starts.append(t); t += ln
end_at = t
run('ffmpeg', '-y', '-loop', '1', '-t', str(END), '-i', f'{WORK}/end.png', '-vf',
    f'fps={FPS},scale=1080:1920,zoompan=z=\'1+0.00035*on\':d=1:s=1080x1920:fps={FPS},fade=t=in:st=0:d=0.45,format=yuv420p',
    '-c:v', 'libx264', '-crf', '17', f'{WORK}/end.mp4')
parts.append(f'{WORK}/end.mp4')
dur = end_at + END
with open(f'{WORK}/list.txt', 'w') as f:
    f.writelines(f"file '{p}'\n" for p in parts)
run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', f'{WORK}/list.txt', '-c', 'copy', f'{WORK}/video.mp4')

# ---------- music: one continuous track ----------
SF2 = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
BPM = 100; BEAT = 60 / BPM; BAR = 4 * BEAT
fix = starts[3]                                       # the cube appears: the music opens up
ev = []
def note(ch, t0, m, ln, v):
    if t0 >= dur: return
    ev.append((t0, 1, mido.Message('note_on', channel=ch, note=m, velocity=int(max(1, min(127, v))))))
    ev.append((min(dur + 2, t0 + ln), 0, mido.Message('note_off', channel=ch, note=m, velocity=0)))
P = dict(piano=(0, 0), strings=(1, 48), pad=(2, 89), bass=(3, 33), vibes=(4, 11), fx=(5, 119), wood=(6, 0))
# the problem: low B-minor pad, a lonely piano, a clock-like tick
for m in (47, 59, 62, 66): note(P['pad'][0], 0, m, fix + 0.4, 60)
for m in (35, 47): note(P['strings'][0], 0.2, m, fix + 0.3, 52)
for k, tt in enumerate(np.arange(0.4, fix - 0.3, BEAT * 2)):
    note(P['piano'][0], tt, [71, 69, 66, 64, 66, 62][k % 6], BEAT * 2.2, 50)
for tt in np.arange(0.0, fix - 0.6, BEAT):
    ev.append((tt, 1, mido.Message('note_on', channel=9, note=76, velocity=46)))   # hi wood block: the waiting clock
    ev.append((tt + 0.08, 0, mido.Message('note_off', channel=9, note=76, velocity=0)))
note(P['fx'][0], fix - 1.8, 60, 1.85, 96)             # reverse cymbal into the fix
# the fix: I - V - vi - IV in D major, bars from the cube to the end
CH = [(38, [62, 66, 69]), (45, [61, 64, 69]), (47, [62, 66, 71]), (43, [62, 67, 71])]
HOOK = [[74, None, 69, None, 71, None, 69, 66], [69, None, None, None, 64, 66, 69, None],
        [71, None, 69, None, 66, None, 64, None], [62, None, 64, 66, 67, None, 66, None]]
b = 0
while fix + b * BAR < end_at + 0.1:
    t0 = fix + b * BAR; root, ch = CH[b % 4]
    for m in [root + 12] + ch: note(P['strings'][0], t0, m, BAR + 0.05, 62)
    for m in ch: note(P['pad'][0], t0, m + 12, BAR + 0.1, 44)
    tones = ch + [ch[0] + 12]
    for i, ix in enumerate([0, 1, 2, 3, 2, 1, 2, 3]): note(P['piano'][0], t0 + i * BEAT / 2, tones[ix], BEAT * 0.9, 74 if i % 2 == 0 else 60)
    for pos, ln, o in [(0, 1.5, 0), (1.5, 0.5, 0), (2, 1, 12), (3, .5, 0), (3.5, .5, 0)]: note(P['bass'][0], t0 + pos * BEAT, root + o, ln * BEAT * .92, 94)
    if b >= 1:
        for i, m in enumerate(HOOK[b % 4]):
            if m: note(P['vibes'][0], t0 + i * BEAT / 2, m + 12, BEAT * 1.4, 80)
    for q in range(4):
        note(9, t0 + q * BEAT, 36, .1, 104 if b else 96)
        if q % 2: note(9, t0 + q * BEAT, 39, .1, 84)
    for e8 in range(8): note(9, t0 + e8 * BEAT / 2, 42, .05, 62 if e8 % 2 == 0 else 42)
    if b >= 1:
        for s in range(16): note(9, t0 + s * BEAT / 4, 70, .05, 46 if s % 2 == 0 else 32)
    b += 1
note(9, fix, 49, .5, 88)
for m in (38, 50, 62, 66, 69, 74): note(P['strings'][0], end_at, m, END + 1, 70)   # last chord under the end card
for m in (62, 66, 69): note(P['pad'][0], end_at, m + 12, END + 1, 54)
mid = mido.MidiFile(ticks_per_beat=480); tr = mido.MidiTrack(); mid.tracks.append(tr)
tr.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(BPM)))
for name, (c, prog) in P.items():
    tr.append(mido.Message('program_change', channel=c, program=prog))
    tr.append(mido.Message('control_change', channel=c, control=91, value=10 if name == 'bass' else 70))
last = 0
for tt, _, msg in sorted(ev, key=lambda x: (x[0], x[1])):
    tick = int(round(tt / BEAT * 480)); tr.append(msg.copy(time=tick - last)); last = tick
mid.save(f'{WORK}/music.mid')
run('fluidsynth', '-ni', '-q', '-g', '0.5', '-r', str(SR), '-T', 'wav', '-F', f'{WORK}/music.wav', SF2, f'{WORK}/music.mid')

def load(path):
    with wave.open(path) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, w.getnchannels()) / 32768.0
    return a if a.shape[1] == 2 else np.repeat(a, 2, 1)
n = int(dur * SR)
music = np.zeros((n, 2)); m = load(f'{WORK}/music.wav')[:n]; music[:len(m)] = m
music *= np.minimum(1, (dur - np.arange(n) / SR) / 1.5)[:, None]

# ---------- room sound from the clips (quiet) and sound effects ----------
amb = np.zeros((n, 2))
for i, (clip, ss, ln, _) in enumerate(SEGS):
    run('ffmpeg', '-y', '-ss', str(ss), '-t', str(ln), '-i', f'{CLIPS}/{clip}.mp4', '-vn', '-ac', '2', '-ar', str(SR), f'{WORK}/a{i}.wav')
    a = load(f'{WORK}/a{i}.wav'); a = a * np.minimum(1, np.minimum(np.arange(len(a)), len(a) - np.arange(len(a))) / (0.08 * SR))[:, None]
    add(amb, starts[i], a, 1.0)
sfx = np.zeros((n, 2))
add(sfx, starts[3] + 1.85, mallet(86, 0.6, 0.6), 1.0)                       # touch (wide shot)
add(sfx, starts[4] + 0.45, mallet(90, 0.7, 0.8), 1.0); add(sfx, starts[4] + 0.5, bell(hz(93), 1.2, 0.5), 1.0)  # cube glows
add(sfx, starts[5] + 0.05, sfx_ping(), 0.8)                                  # phone alert
add(sfx, starts[7] + 0.15, sfx_chime(), 0.7)                                 # green light
add(sfx, end_at - 0.2, sfx_whoosh(0.6), 0.8); sonic_logo(sfx, end_at + 0.2, 0.9); add(sfx, end_at + 1.6, sfx_sparkle(), 0.5)
sfx = reverb(sfx, 1.4, 0.18)
nm = lambda x, g: x / (np.abs(x).max() + 1e-9) * g
mix = nm(music, 0.62) + nm(amb, 0.16) + nm(sfx, 0.34)
write_wav(f'{WORK}/mix.wav', mix / np.abs(mix).max() * 0.85)
run('ffmpeg', '-y', '-i', f'{WORK}/video.mp4', '-i', f'{WORK}/mix.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
    '-af', 'highpass=f=30,acompressor=threshold=-20dB:ratio=2:attack=25:release=250:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=11',
    '-ar', '44100', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT)
print('wrote', OUT, round(dur, 2), 's; fix at', round(fix, 2), 's; end card at', round(end_at, 2), 's')
