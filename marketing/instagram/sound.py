#!/usr/bin/env python3
"""Adds original music and sound effects to the PIXBN Plus Reels.

    python3 marketing/instagram/sound.py            # all reels
    python3 marketing/instagram/sound.py reel-a     # one reel

Everything is synthesised here (no samples, no licensed music), so the Reels
are free to post and to boost as ads. Run it after reels.js: it keeps each
MP4's video and replaces its audio. Cue times below follow the timelines in
reels.js; if you move an animation there, move its cue here too.
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out', 'reels')
rng = np.random.default_rng(7)


def T(sec):
    return np.arange(int(sec * SR)) / SR


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def add(buf, t, sig, gain=1.0, pan=0.0):
    """Mix a mono (or stereo) signal into the stereo buffer at time t."""
    i = int(t * SR)
    if i >= len(buf) or i + len(sig) <= 0:
        return
    if i < 0:
        sig, i = sig[-i:], 0
    n = min(len(sig), len(buf) - i)
    if sig.ndim == 1:
        l, r = np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)
        buf[i:i + n, 0] += sig[:n] * gain * l * 1.414
        buf[i:i + n, 1] += sig[:n] * gain * r * 1.414
    else:
        buf[i:i + n] += sig[:n] * gain


def filt(sig, lo=None, hi=None):
    """Brick-ish band filter in the frequency domain (soft 1-octave slopes)."""
    spec = np.fft.rfft(sig, axis=0)
    f = np.fft.rfftfreq(len(sig), 1 / SR)
    g = np.ones_like(f)
    if hi:
        g *= 1 / np.sqrt(1 + (f / hi) ** 4)
    if lo:
        g *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1)) ** 4)
    if sig.ndim == 2:
        g = g[:, None]
    return np.fft.irfft(spec * g, n=len(sig), axis=0)


def noise(sec):
    return rng.standard_normal(int(sec * SR))


def sweep(f0, f1, sec, curve='exp'):
    t = T(sec)
    f = f0 * (f1 / f0) ** (t / sec) if curve == 'exp' else f0 + (f1 - f0) * t / sec
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def adsr(n, a=0.005, r=0.1, sec=None):
    e = np.ones(n)
    na, nr = int(a * SR), int(r * SR)
    if na:
        e[:na] = np.linspace(0, 1, na)
    if nr:
        e[-nr:] *= np.linspace(1, 0, nr)
    return e


# ---------------- instruments ----------------
def kick(gain=1.0):
    t = T(0.4)
    f = 45 + 110 * np.exp(-t * 32)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 8)
    s[:200] += noise(0.0046)[:200] * 0.3
    return s * gain


def clap():
    t = T(0.25)
    n = filt(noise(0.25), lo=900, hi=6000)
    e = np.exp(-t * 22)
    for d in (0.0, 0.011, 0.022):
        e += np.where(t >= d, np.exp(-(t - d) * 180), 0) * 0.6
    return n * e * 0.5


def hat(open_=False):
    sec = 0.25 if open_ else 0.05
    t = T(sec)
    return filt(noise(sec), lo=7000) * np.exp(-t * (14 if open_ else 90)) * 0.35


def crash():
    t = T(2.0)
    return filt(noise(2.0), lo=4000) * np.exp(-t * 2.2) * 0.35


def saw(f, sec, harm=8):
    t = T(sec)
    return sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, harm + 1)) * 0.6


def bass(m, sec):
    s = saw(hz(m), sec, harm=5) + np.sin(2 * np.pi * hz(m - 12) * T(sec)) * 0.6
    return s * adsr(len(s), 0.004, 0.04) * np.exp(-T(sec) * 2.5) * 0.5


def pad(ms, sec, bright=1.0):
    t = T(sec)
    s = np.zeros(len(t))
    for m in ms:
        for det in (-0.004, 0.0, 0.004):
            f = hz(m) * (1 + det)
            s += np.sin(2 * np.pi * f * t) + bright * 0.18 * np.sin(2 * np.pi * 2 * f * t) + 0.08 * np.sin(2 * np.pi * 3 * f * t)
    return s / (len(ms) * 3) * adsr(len(t), min(0.35, sec / 3), min(0.4, sec / 3)) * 0.5


def pluck(m, gain=1.0):
    t = T(0.6)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t) + 0.15 * np.sin(6 * np.pi * f * t)
    return s * np.exp(-t * 9) * adsr(len(t), 0.002, 0.05) * 0.25 * gain


def epiano(m, sec):
    t = T(sec)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t + 0.8 * np.sin(2 * np.pi * f * t) * np.exp(-t * 6))
    return s * np.exp(-t * 2.2) * (1 + 0.15 * np.sin(2 * np.pi * 5 * t)) * adsr(len(t), 0.004, 0.2) * 0.22


def bell(f, sec=1.2, gain=1.0):
    t = T(sec)
    s = (np.sin(2 * np.pi * f * t) * np.exp(-t * 4)
         + 0.5 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 7)
         + 0.25 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 12))
    return s * adsr(len(t), 0.002, 0.05) * 0.3 * gain


# ---------------- sound effects ----------------
def sfx_click(pitch=2200, gain=1.0):
    t = T(0.03)
    return (np.sin(2 * np.pi * pitch * t) * np.exp(-t * 220) + filt(noise(0.03), lo=2000) * np.exp(-t * 400) * 0.4) * 0.5 * gain


def sfx_tap():
    t = T(0.09)
    return sweep(380, 950, 0.09) * np.exp(-t * 40) * 0.55


def sfx_pop(f0=320, f1=820):
    t = T(0.12)
    return sweep(f0, f1, 0.12) * np.exp(-t * 30) * 0.45


def sfx_whoosh(sec=0.55, gain=1.0):
    t = T(sec)
    env = np.sin(np.pi * t / sec) ** 2
    n = noise(sec)
    lo_part = filt(n, lo=200, hi=1200) * (1 - t / sec)
    hi_part = filt(n, lo=1200, hi=6000) * (t / sec)
    return (lo_part + hi_part) * env * 0.5 * gain


def sfx_riser(sec=1.0):
    t = T(sec)
    return (filt(noise(sec), lo=800, hi=8000) * 0.5 + sweep(180, 1400, sec) * 0.25) * (t / sec) ** 2 * 0.6


def sfx_impact():
    return kick(1.3) * 1.0


def sfx_printer(sec):
    """Dot-matrix receipt printer: rapid head clicks over a motor hum."""
    out = np.zeros(int(sec * SR))
    t = T(sec)
    out += np.sign(np.sin(2 * np.pi * 95 * t)) * 0.03
    step = 1 / 34
    k = 0.0
    while k < sec - 0.01:
        b = filt(noise(0.012), lo=1500, hi=5000) * np.exp(-T(0.012) * 300) * (0.35 + 0.15 * rng.random())
        i = int(k * SR)
        out[i:i + len(b)] += b[:len(out) - i]
        k += step * (1.6 if int(k / 0.25) % 2 else 1.0)
    fade = adsr(len(out), 0.02, 0.05)
    return out * fade


def sfx_chime():
    s = np.zeros(int(1.4 * SR))
    for d, m in ((0, 88), (0.09, 95)):
        b = bell(hz(m), 1.2)
        i = int(d * SR)
        s[i:i + len(b)] += b[:len(s) - i]
    return s * 0.9


def sfx_kaching():
    s = sfx_chime()
    n = filt(noise(0.35), lo=3000) * np.exp(-T(0.35) * 12) * 0.4
    s[:len(n)] += n
    b = bell(hz(100), 1.0, 0.7)
    i = int(0.18 * SR)
    s[i:i + len(b)] += b[:len(s) - i]
    return s


def sfx_ping():
    s = np.zeros(int(1.0 * SR))
    for d, m in ((0, 84), (0.13, 91)):
        t = T(0.8)
        b = np.sin(2 * np.pi * hz(m) * t) * np.exp(-t * 6) * 0.35
        i = int(d * SR)
        s[i:i + len(b)] += b[:len(s) - i]
    return s


def sfx_error():
    s = np.zeros(int(0.42 * SR))
    for d in (0, 0.2):
        t = T(0.13)
        b = np.tanh(3 * np.sin(2 * np.pi * 150 * t)) * 0.28 * adsr(len(t), 0.004, 0.02)
        i = int(d * SR)
        s[i:i + len(b)] += b
    return filt(s, hi=2500)


def sfx_sparkle():
    s = np.zeros(int(1.4 * SR))
    for k, m in enumerate((86, 90, 93, 98, 102)):
        b = bell(hz(m), 0.8, 0.5)
        i = int(k * 0.06 * SR)
        s[i:i + len(b)] += b[:len(s) - i]
    return s


def sfx_power(down=True, sec=0.7):
    t = T(sec)
    s = sweep(700, 55, sec) if down else sweep(60, 800, sec)
    s = np.tanh(2 * s) * 0.3
    return s * (np.exp(-t * 2) if down else (t / sec)) * adsr(len(t), 0.01, 0.08)


def sfx_ring(sec=0.9):
    """Small service bell rung fast: the 'Delivery!' chaos."""
    s = np.zeros(int((sec + 0.6) * SR))
    k = 0.0
    while k < sec:
        b = bell(hz(96), 0.5, 0.6)
        i = int(k * SR)
        s[i:i + len(b)] += b[:len(s) - i]
        k += 0.11
    return s


def sfx_calc():
    s = np.zeros(int(0.45 * SR))
    for k in range(3):
        t = T(0.06)
        b = np.sign(np.sin(2 * np.pi * 2600 * t)) * 0.08 * adsr(len(t), 0.002, 0.01)
        i = int(k * 0.13 * SR)
        s[i:i + len(b)] += b
    return filt(s, hi=5000)


def sfx_paper():
    return filt(noise(0.3), lo=500, hi=4000) * np.exp(-T(0.3) * 14) * 0.35


def typing(buf, t0, dur, chars):
    for k in range(chars):
        add(buf, t0 + dur * k / chars, sfx_click(1800 + rng.integers(-400, 400), 0.55), pan=rng.uniform(-.2, .2))


def ticks(buf, t0, t1, every=0.05, gain=0.4):
    k = t0
    while k < t1:
        add(buf, k, sfx_click(3200, gain))
        k += every


# ---------------- music ----------------
UP_CHORDS = [(50, [62, 66, 69]), (45, [61, 64, 69]), (47, [62, 66, 71]), (43, [62, 67, 71])]   # D A Bm G
TENSE_CHORDS = [(38, [50, 53, 57]), (34, [50, 53, 58]), (43, [50, 55, 58]), (45, [49, 52, 57])]  # Dm Bb Gm A
CHILL_CHORDS = [(41, [64, 65, 69, 72]), (40, [62, 64, 67, 71]), (38, [60, 62, 65, 69]), (36, [59, 60, 64, 67])]  # Fmaj7 Em7 Dm7 Cmaj7


def upbeat(sec, bpm=112, drums=True, intro=0.0):
    buf = np.zeros((int(sec * SR) + SR, 2))
    beat = 60 / bpm
    bar = beat * 4
    nbars = int(np.ceil(sec / bar)) + 1
    for b in range(nbars):
        t0 = b * bar
        root, ch = UP_CHORDS[b % 4]
        add(buf, t0, pad(ch, bar + 0.3), 0.55, 0)
        for s in range(8):  # bass 8ths
            if s in (0, 3, 4, 6, 7):
                add(buf, t0 + s * beat / 2, bass(root if s != 7 else root + 12, beat / 2 * 0.9), 0.8)
        arp = ch + [ch[0] + 12]
        for s in range(16):  # pluck arpeggio 16ths
            if s % 2 == 0 or s in (7, 15):
                add(buf, t0 + s * beat / 4, pluck(arp[(s * 3) % 4] + 12, 0.8 if s % 4 == 0 else 0.5), 0.6, pan=0.35 if s % 4 else -0.35)
        if drums and t0 >= intro:
            for k in range(4):
                if k in (0, 2):
                    add(buf, t0 + k * beat, kick(), 0.95)
                if k in (1, 3):
                    add(buf, t0 + k * beat, clap(), 0.8)
            add(buf, t0 + 2.5 * beat, kick(0.7), 0.7)
            for h in range(8):
                add(buf, t0 + h * beat / 2, hat(open_=(h % 2 == 1 and h == 7)), 0.9 if h % 2 else 0.5, pan=0.25)
    return buf[:int(sec * SR)]


def tense(sec, bpm=120, intensity=1.0):
    buf = np.zeros((int(sec * SR) + SR, 2))
    beat = 60 / bpm
    bar = beat * 4
    for b in range(int(np.ceil(sec / bar)) + 1):
        t0 = b * bar
        root, ch = TENSE_CHORDS[b % 4]
        add(buf, t0, pad(ch, bar + 0.3, bright=0.4), 0.6)
        add(buf, t0, saw(hz(root), bar, 3) * adsr(int(bar * SR), 0.1, 0.2) * 0.12, 1.0)
        for k in range(4):  # heartbeat
            add(buf, t0 + k * beat, kick(0.8), 0.75 * intensity)
            add(buf, t0 + k * beat + 0.16, kick(0.5), 0.45 * intensity)
        for h in range(8):  # clock ticks
            add(buf, t0 + h * beat / 2, sfx_click(4200 if h % 2 else 3000, 0.5), 0.6, pan=-0.3 if h % 2 else 0.3)
    return buf[:int(sec * SR)]


def chill(sec, bpm=84, drums_from=0.0):
    buf = np.zeros((int(sec * SR) + SR, 2))
    beat = 60 / bpm
    bar = beat * 4
    for b in range(int(np.ceil(sec / bar)) + 1):
        t0 = b * bar
        root, ch = CHILL_CHORDS[b % 4]
        add(buf, t0, pad(ch, bar + 0.4, bright=0.3), 0.5)
        for k, m in enumerate(ch):
            add(buf, t0 + k * 0.03, epiano(m, bar * 0.9), 0.8, pan=-0.2 + k * 0.13)
        add(buf, t0 + 2 * beat, epiano(ch[-1] + 12, beat * 2), 0.5, pan=0.4)
        add(buf, t0, bass(root, beat * 1.8), 0.8)
        add(buf, t0 + 2.5 * beat, bass(root + 7, beat), 0.6)
        if t0 >= drums_from:
            add(buf, t0, kick(0.8), 0.8)
            add(buf, t0 + 2.5 * beat, kick(0.6), 0.6)
            for k in (1, 3):
                add(buf, t0 + k * beat, filt(clap(), hi=3500), 0.6)
            for h in range(8):
                add(buf, t0 + h * beat / 2 + (0.03 if h % 2 else 0), hat(), 0.5 if h % 2 else 0.3, pan=0.3)
    vinyl = filt(noise(sec + 1), lo=1500, hi=6000) * 0.012
    buf[:, 0] += vinyl[:len(buf)]
    buf[:, 1] += vinyl[:len(buf)]
    return buf[:int(sec * SR)]


def place(bus, t0, t1, seg, fade_in=0.05, fade_out=0.15):
    seg = seg[:int((t1 - t0) * SR)].copy()
    env = adsr(len(seg), fade_in, fade_out)
    add(bus, t0, seg * env[:, None])


# ---------------- per-reel scores ----------------
def score_a(m, s):
    place(m, 0, 7.5, tense(7.5))
    add(s, 6.3, sfx_riser(1.1), 0.9)
    add(s, 7.4, sfx_impact(), 1.0)
    add(s, 7.4, crash(), 0.9)
    place(m, 7.4, 24, upbeat(16.6), fade_in=0.01)
    typing(s, 0.2, 1.2, 30)
    add(s, 1.5, sfx_paper(), 1.0, -0.4)
    add(s, 2.1, sfx_pop(260, 600), 1.0, 0.4)
    add(s, 2.8, sfx_calc(), 1.0, -0.3)
    add(s, 3.4, sfx_error(), 0.8, 0.3)
    add(s, 4.0, sfx_ring(1.2), 0.8)
    add(s, 7.6, sfx_sparkle(), 0.9)
    add(s, 9.3, sfx_whoosh(), 0.9)
    for t in (10.2, 10.8, 11.4, 12.5):
        add(s, t, sfx_tap(), 1.0)
    for t in (10.3, 10.9, 11.5):
        ticks(s, t, t + 0.35, 0.045, 0.35)
    add(s, 12.62, sfx_pop(500, 1100), 0.8)
    add(s, 12.8, sfx_printer(1.4), 1.0)
    add(s, 15.1, sfx_whoosh(), 0.9)
    add(s, 15.5, sfx_pop(), 0.8)
    add(s, 17.0, sfx_kaching(), 1.1)
    end_card(s, 19.0)


def score_b(m, s):
    place(m, 0, 20, upbeat(20, intro=1.0), fade_in=0.3)
    typing(s, 0.2, 1.0, 30)
    t = T(2.4)
    add(s, 0.6, np.sin(2 * np.pi * (900 + 120 * np.sin(2 * np.pi * 1.5 * t)) * t) * 0.04 * adsr(len(t), 0.1, 0.2))
    add(s, 3.0, sfx_ping(), 0.9)
    add(s, 3.95, sfx_whoosh(0.45), 0.8)
    for t0 in (5.6, 6.6, 8.0):
        add(s, t0, sfx_tap(), 1.0)
    add(s, 5.7, sfx_pop(), 0.6)
    add(s, 8.4, sfx_chime(), 1.0)
    add(s, 9.9, sfx_whoosh(), 0.9)
    add(s, 10.4, sfx_pop(), 0.8)
    add(s, 11.6, sfx_tap(), 1.0)
    add(s, 11.82, sfx_pop(500, 1100), 0.8)
    add(s, 12.1, sfx_printer(1.3), 1.0)
    end_card(s, 15.0)


def score_c(m, s):
    place(m, 0, 7.5, tense(7.5, intensity=0.6))
    add(s, 6.9, sfx_riser(0.6), 0.6)
    place(m, 7.4, 18, upbeat(10.6), fade_in=0.01)
    add(s, 7.4, crash(), 0.7)
    typing(s, 0.2, 1.4, 40)
    add(s, 0.8, sfx_pop(), 0.8, 0.4)
    add(s, 1.6, sfx_pop(220, 500), 0.9)
    add(s, 2.2, sfx_pop(400, 900), 0.7, 0.4)
    add(s, 3.0, sfx_error(), 1.0)
    add(s, 6.0, sfx_whoosh(1.3, 0.7), 1.0)
    add(s, 7.4, sfx_chime(), 1.0)
    end_card(s, 11.5)


def score_d(m, s):
    place(m, 0, 18, chill(18, drums_from=4.2), fade_in=1.0)
    t = T(4.0)
    crick = np.sin(2 * np.pi * 4300 * t) * (np.sin(2 * np.pi * 30 * t) > 0.6) * (np.sin(2 * np.pi * 0.9 * t) > 0) * 0.02
    add(s, 0, crick, 1.0, 0.5)
    add(s, 0.2, bell(hz(81), 2.0, 0.5), 0.8)
    add(s, 4.2, sfx_ping(), 1.1)
    add(s, 5.75, sfx_whoosh(0.5), 0.7)
    ticks(s, 6.4, 7.0, 0.04, 0.3)
    ticks(s, 6.8, 7.4, 0.05, 0.25)
    add(s, 8.1, sfx_whoosh(0.6, 0.5), 1.0)
    for t0 in (9.2, 9.8):
        add(s, t0, sfx_pop(), 0.5)
    add(s, 10.4, sfx_pop(200, 360), 0.7)
    end_card(s, 12.8)


def score_e(m, s):
    place(m, 0, 2.7, upbeat(2.7), fade_out=0.05)
    add(s, 2.55, sfx_power(True), 1.0)
    muffled = filt(upbeat(4.6, drums=True), hi=350) * 0.9
    place(m, 2.8, 7.1, muffled, fade_in=0.4, fade_out=0.05)
    add(s, 6.5, sfx_power(False, 0.5), 0.9)
    place(m, 7.0, 17, upbeat(10), fade_in=0.01)
    add(s, 7.0, crash(), 0.8)
    typing(s, 0.2, 1.0, 32)
    add(s, 0.6, sfx_pop(), 0.6)
    for t0 in (3.6, 4.5, 5.4):
        add(s, t0, sfx_printer(0.45), 0.9)
        add(s, t0 + 0.45, sfx_pop(500, 1000), 0.5)
    t = T(1.5)
    add(s, 7.5, sweep(300, 1200, 1.5) * 0.06 * adsr(len(t), 0.05, 0.1))
    add(s, 9.2, sfx_chime(), 1.0)
    end_card(s, 11.6)


def end_card(s, t0):
    add(s, t0 - 0.1, sfx_whoosh(0.5), 0.9)
    add(s, t0 + 0.15, sfx_pop(220, 700), 0.9)
    add(s, t0 + 0.9, sfx_pop(), 0.6)
    add(s, t0 + 1.5, sfx_sparkle(), 0.6)


REELS = {
    'reel-a-before-after': (24, score_a),
    'reel-b-scan-order': (20, score_b),
    'reel-c-prank-orders': (18, score_c),
    'reel-d-day-summary': (18, score_d),
    'reel-e-offline': (17, score_e),
}


def write_wav(path, buf):
    pcm = (np.clip(buf, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def build(name, dur, score):
    n = int(dur * SR)
    music = np.zeros((n, 2))
    sfx = np.zeros((n, 2))
    score(music, sfx)
    music *= np.minimum(1, (dur - np.arange(n) / SR) / 1.6)[:, None]  # fade out the last 1.6 s
    mix = music / (np.abs(music).max() + 1e-9) * 0.45 + sfx * 0.75
    mix = np.tanh(mix * 1.3) / np.tanh(1.3)  # gentle limiter
    mix *= 0.9 / np.abs(mix).max()

    mp4 = os.path.join(OUT, name + '.mp4')
    with tempfile.TemporaryDirectory() as tmp:
        wav, out = os.path.join(tmp, 'a.wav'), os.path.join(tmp, 'v.mp4')
        write_wav(wav, mix)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', mp4, '-i', wav, '-map', '0:v', '-map', '1:a',
                        '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '44100',
                        '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True)
        os.replace(out, mp4)
    print('♪', name)


if __name__ == '__main__':
    only = sys.argv[1:]
    for name, (dur, score) in REELS.items():
        if not only or any(name.startswith(o) for o in only):
            build(name, dur, score)
