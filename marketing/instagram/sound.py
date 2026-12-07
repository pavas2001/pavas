#!/usr/bin/env python3
"""Adds calm, original music and gentle sound effects to the PIXBN Plus Reels.

The sound is a warm café style: soft electric piano, a marimba hook,
brushed drums and reverb. UI sounds are tuned notes in D major, and every
Reel ends on the same PIXBN jingle (D-F#-A-D) so people start to recognise it.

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


# ---------------- instruments (warm, calm café palette) ----------------
def mallet(m, gain=1.0, sec=1.4):
    """Marimba / kalimba-like tone: the catchy hook and most UI sounds."""
    t = T(sec)
    f = hz(m)
    s = (np.sin(2 * np.pi * f * t) * np.exp(-t * 3.2)
         + 0.28 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 16)
         + 0.10 * np.sin(2 * np.pi * f * 9.2 * t) * np.exp(-t * 40))
    return s * adsr(len(t), 0.003, 0.08) * 0.32 * gain


def rhodes(m, sec, gain=1.0):
    t = T(sec)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t + 0.55 * np.sin(2 * np.pi * f * t) * np.exp(-t * 4))
    s += 0.12 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 3)
    return s * np.exp(-t * 0.9) * (1 + 0.12 * np.sin(2 * np.pi * 4.5 * t)) * adsr(len(t), 0.006, 0.35) * 0.16 * gain


def pad(ms, sec, gain=1.0):
    t = T(sec)
    s = np.zeros(len(t))
    for m in ms:
        for det in (-0.003, 0.0, 0.003):
            f = hz(m) * (1 + det)
            s += np.sin(2 * np.pi * f * t) + 0.12 * np.sin(2 * np.pi * 2 * f * t)
    return s / (len(ms) * 3) * adsr(len(t), min(0.8, sec / 2.5), min(0.8, sec / 3)) * 0.28 * gain


def sub(m, sec, gain=1.0):
    t = T(sec)
    s = np.sin(2 * np.pi * hz(m) * t) + 0.15 * np.sin(2 * np.pi * 2 * hz(m) * t)
    return s * adsr(len(t), 0.02, 0.12) * np.exp(-t * 1.2) * 0.45 * gain


def bell(f, sec=1.6, gain=1.0):
    t = T(sec)
    s = (np.sin(2 * np.pi * f * t) * np.exp(-t * 2.5)
         + 0.35 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 6)
         + 0.12 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 11))
    return s * adsr(len(t), 0.003, 0.1) * 0.22 * gain


def soft_kick(gain=1.0):
    t = T(0.35)
    f = 48 + 60 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 10) * 0.75 * gain


def rim(gain=1.0):
    t = T(0.08)
    s = np.sin(2 * np.pi * 1650 * t) * np.exp(-t * 70) + filt(noise(0.08), lo=1500, hi=5000) * np.exp(-t * 90) * 0.3
    return s * 0.22 * gain


def shaker(gain=1.0):
    t = T(0.09)
    env = np.minimum(1, t / 0.02) * np.exp(-t * 45)
    return filt(noise(0.09), lo=5000, hi=11000) * env * 0.16 * gain


def swell(sec=1.2, gain=1.0):
    """Soft reverse-cymbal style swell into a new scene."""
    t = T(sec)
    return filt(noise(sec), lo=2500, hi=9000) * (t / sec) ** 3 * 0.22 * gain


# ---------------- sound effects (gentle, tuned to D major) ----------------
TAP_NOTES = [86, 88, 90, 93, 95, 98]   # D E F# A B D: every tap is in key


def sfx_tap(k=0):
    """Each tap plays the next note of a D-major scale, so a run of taps is a little tune."""
    return mallet(TAP_NOTES[k % len(TAP_NOTES)], 0.8, 0.6)


def sfx_pop(m=81, gain=1.0):
    t = T(0.18)
    bub = sweep(300, 700, 0.18) * np.exp(-t * 28) * 0.18
    out = mallet(m, 0.7, 0.8)
    out[:len(bub)] += bub
    return out * gain


def sfx_click(gain=1.0):
    t = T(0.025)
    return filt(noise(0.025), lo=1200, hi=4000) * np.exp(-t * 300) * 0.18 * gain


def sfx_whoosh(sec=0.7, gain=1.0):
    t = T(sec)
    env = np.sin(np.pi * t / sec) ** 2
    return filt(noise(sec), lo=350, hi=2600) * env * 0.22 * gain


def sfx_printer(sec):
    """Soft thermal-printer purr: muted ticks over a low hum."""
    out = np.zeros(int(sec * SR))
    t = T(sec)
    out += np.sin(2 * np.pi * 110 * t) * 0.03 * (1 + 0.3 * np.sin(2 * np.pi * 8 * t))
    k = 0.0
    while k < sec - 0.01:
        b = filt(noise(0.01), lo=900, hi=3000) * np.exp(-T(0.01) * 300) * 0.16
        i = int(k * SR)
        out[i:i + len(b)] += b[:len(out) - i]
        k += 1 / 26
    return out * adsr(len(out), 0.05, 0.12)


def arp(notes, gap=0.09, gain=1.0, inst=None):
    inst = inst or (lambda m: mallet(m, 1.0, 1.6))
    s = np.zeros(int((gap * len(notes) + 1.7) * SR))
    for k, m in enumerate(notes):
        b = inst(m)
        i = int(k * gap * SR)
        s[i:i + len(b)] += b[:len(s) - i]
    return s * gain


def sfx_chime():
    s = arp([86, 90, 93], 0.08)
    b = bell(hz(98), 1.6, 0.6)
    i = int(0.24 * SR)
    s[i:i + len(b)] += b[:len(s) - i]
    return s


def sfx_kaching():
    s = arp([93, 98, 102], 0.06, 0.9)
    b = bell(hz(98), 1.6, 0.8) + bell(hz(105), 1.6, 0.5)
    i = int(0.2 * SR)
    s[i:i + len(b)] += b[:len(s) - i]
    return s


def sfx_ping():
    return arp([84, 91], 0.12, 1.0, lambda m: bell(hz(m), 1.2, 1.2))


def sfx_no():
    """Gentle 'not yet': two soft notes falling."""
    return arp([81, 77], 0.16, 0.9, lambda m: mallet(m, 1.0, 1.0))


def sfx_sparkle():
    return arp([93, 97, 98, 102, 105], 0.05, 0.45, lambda m: bell(hz(m), 0.9, 0.8))


def sfx_glide(down=True, sec=0.9):
    t = T(sec)
    s = sweep(660, 160, sec) if down else sweep(200, 740, sec)
    return s * 0.12 * (np.exp(-t * 2) if down else np.sin(np.pi * t / sec / 2)) * adsr(len(t), 0.02, 0.15)


def sfx_paper():
    return filt(noise(0.35), lo=600, hi=3000) * np.exp(-T(0.35) * 12) * 0.12


def sonic_logo(s, t0, gain=1.0):
    """The PIXBN jingle, the same at the end of every Reel: D-F#-A-D + bell."""
    add(s, t0, arp([74, 78, 81, 86], 0.13, 1.1), gain)
    add(s, t0 + 0.52, bell(hz(86), 2.2, 1.0) + bell(hz(90), 2.2, 0.6), gain * 0.9)
    add(s, t0 + 0.52, pad([62, 66, 69, 73], 2.4, 1.4), gain)


def typing(buf, t0, dur, chars):
    for k in range(chars):
        add(buf, t0 + dur * k / chars, sfx_click(0.8), pan=rng.uniform(-.2, .2))


def ticks(buf, t0, t1, every=0.06, notes=(93, 95, 98)):
    k, i = t0, 0
    while k < t1:
        add(buf, k, mallet(notes[i % len(notes)], 0.25, 0.4))
        k += every
        i += 1


# ---------------- music ----------------
# Dmaj9 – Bm9 – Gmaj9 – A7sus: warm and open
WARM = [(38, [54, 57, 61, 64]), (35, [50, 54, 57, 61]), (43, [47, 50, 54, 57]), (45, [50, 52, 55, 57])]
# Bm9 – Gmaj7 – Em9 – F#m7: soft and wistful, for the "problem" moments
WISTFUL = [(35, [50, 54, 57, 61]), (43, [50, 54, 55, 59]), (40, [50, 54, 55, 59]), (42, [49, 52, 54, 57])]
# the hook: 8th notes per bar (None = rest)
HOOK = [[81, None, 78, 81, 83, None, 81, None],
        [78, None, 74, 78, 81, None, 78, None],
        [83, None, 81, 78, 76, None, 74, None],
        [76, None, 78, None, 81, None, None, None]]


def groove(sec, bpm=90, chords=WARM, drums=True, hook=True, drums_from=0.0, hook_gain=1.0):
    buf = np.zeros((int(sec * SR) + 2 * SR, 2))
    beat = 60 / bpm
    bar = beat * 4
    swing = beat / 2 * 0.12
    for b in range(int(np.ceil(sec / bar)) + 1):
        t0 = b * bar
        root, ch = chords[b % 4]
        add(buf, t0, pad(ch, bar + 0.8), 0.9)
        for k, m in enumerate(ch):                       # Rhodes: chord on 1, soft re-strike on the "and" of 2
            add(buf, t0 + k * 0.018, rhodes(m, bar), 1.0, pan=-0.25 + k * 0.16)
            add(buf, t0 + 1.5 * beat + swing, rhodes(m + 12 if k == 3 else m, beat * 2), 0.45, pan=0.2)
        add(buf, t0, sub(root, beat * 2.5), 1.0)
        add(buf, t0 + 2.5 * beat, sub(root + 7 if root < 40 else root - 5, beat * 1.4), 0.7)
        if hook:
            for k, m in enumerate(HOOK[b % 4]):
                if m:
                    add(buf, t0 + k * beat / 2 + (swing if k % 2 else 0), mallet(m + 12, 0.85 * hook_gain), 1.0, pan=0.15)
        if drums and t0 >= drums_from:
            add(buf, t0, soft_kick(), 1.0)
            add(buf, t0 + 2.5 * beat, soft_kick(0.7), 1.0)
            for k in (1, 3):
                add(buf, t0 + k * beat, rim(), 1.0, pan=-0.15)
            for h in range(8):
                add(buf, t0 + h * beat / 2 + (swing if h % 2 else 0), shaker(1.0 if h % 2 else 0.6), 1.0, pan=0.35)
    return buf[:int(sec * SR)]


def reverb(buf, sec=2.4, mix=0.28):
    """Stereo convolution reverb with a synthetic hall tail."""
    n = int(sec * SR)
    t = np.arange(n) / SR
    ir = np.stack([filt(noise(sec), hi=6000) * np.exp(-t * 2.6) for _ in range(2)], axis=1)
    ir /= np.sqrt((ir ** 2).sum(axis=0))
    size = 1 << int(np.ceil(np.log2(len(buf) + n)))
    wet = np.fft.irfft(np.fft.rfft(buf, size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)[:len(buf)]
    wet *= np.abs(buf).max() / (np.abs(wet).max() + 1e-9)
    return buf * (1 - mix) + wet * mix * 1.4


def place(bus, t0, t1, seg, fade_in=0.05, fade_out=0.25):
    seg = seg[:int((t1 - t0) * SR)].copy()
    env = adsr(len(seg), fade_in, fade_out)
    add(bus, t0, seg * env[:, None])


# ---------------- per-reel scores ----------------
def score_a(m, s):
    place(m, 0, 7.6, groove(7.6, chords=WISTFUL, drums=False, hook=False), fade_in=0.4, fade_out=0.6)
    add(s, 6.2, swell(1.2), 1.0)
    place(m, 7.4, 24, groove(16.6, drums_from=2.0), fade_in=0.02)
    add(s, 7.4, sonic_bloom(), 1.0)
    typing(s, 0.2, 1.2, 30)
    add(s, 1.5, sfx_paper(), 1.0, -0.4)
    add(s, 2.1, sfx_pop(76), 1.0, 0.4)
    add(s, 2.8, arp([93, 93, 93], 0.12, 0.35), 1.0, -0.3)
    add(s, 3.4, sfx_no(), 0.9, 0.3)
    add(s, 4.0, arp([88, 93, 88, 93], 0.14, 0.6, lambda q: bell(hz(q), 0.9)), 1.0)
    add(s, 9.25, sfx_whoosh(), 1.0)
    for k, t in enumerate((10.2, 10.8, 11.4, 12.5)):
        add(s, t, sfx_tap(k), 1.0)
    for t in (10.3, 10.9, 11.5):
        ticks(s, t, t + 0.3)
    add(s, 12.62, sfx_pop(90), 0.8)
    add(s, 12.8, sfx_printer(1.4), 1.0)
    add(s, 15.05, sfx_whoosh(), 1.0)
    add(s, 15.5, sfx_pop(81), 0.8)
    add(s, 17.0, sfx_kaching(), 1.0)
    end_card(s, 19.0)


def sonic_bloom():
    """The 'and with PIXBN Plus' reveal: a soft rising arpeggio and shimmer."""
    out = arp([62, 66, 69, 74, 78, 81, 86], 0.06, 0.9)
    sh = sfx_sparkle()
    i = int(0.3 * SR)
    out[i:i + len(sh)] += sh[:len(out) - i]
    return out


def score_b(m, s):
    place(m, 0, 20, groove(20, drums_from=1.3), fade_in=0.6)
    typing(s, 0.2, 1.0, 30)
    t = T(2.4)
    add(s, 0.6, np.sin(2 * np.pi * 740 * t) * 0.025 * (0.6 + 0.4 * np.sin(2 * np.pi * 1.5 * t)) * adsr(len(t), 0.2, 0.3))
    add(s, 3.0, sfx_ping(), 1.0)
    add(s, 3.9, sfx_whoosh(0.6), 0.9)
    for k, t0 in enumerate((5.6, 6.6, 8.0)):
        add(s, t0, sfx_tap(k + 1), 1.0)
    add(s, 5.7, sfx_pop(78), 0.5)
    add(s, 8.4, sfx_chime(), 1.0)
    add(s, 9.85, sfx_whoosh(), 1.0)
    add(s, 10.4, sfx_pop(81), 0.7)
    add(s, 11.6, sfx_tap(4), 1.0)
    add(s, 11.82, sfx_pop(90), 0.6)
    add(s, 12.1, sfx_printer(1.3), 1.0)
    end_card(s, 15.0)


def score_c(m, s):
    place(m, 0, 7.6, groove(7.6, chords=WISTFUL, drums=False, hook=False), fade_in=0.4, fade_out=0.5)
    add(s, 6.4, swell(1.0), 0.9)
    place(m, 7.4, 18, groove(10.6, drums_from=0.0), fade_in=0.02)
    add(s, 7.4, sfx_chime(), 1.0)
    typing(s, 0.2, 1.4, 40)
    add(s, 0.8, sfx_pop(74), 0.8, 0.4)
    add(s, 1.6, sfx_pop(69), 0.9)
    add(s, 2.2, sfx_pop(78), 0.7, 0.4)
    add(s, 3.0, sfx_no(), 1.0)
    add(s, 6.0, sfx_whoosh(1.4), 1.0)
    end_card(s, 11.5)


def score_d(m, s):
    place(m, 0, 18, groove(18, bpm=78, drums_from=4.2, hook_gain=0.8), fade_in=1.2)
    t = T(4.0)
    crick = np.sin(2 * np.pi * 4300 * t) * (np.sin(2 * np.pi * 30 * t) > 0.6) * (np.sin(2 * np.pi * 0.9 * t) > 0) * 0.012
    add(s, 0, crick, 1.0, 0.5)
    add(s, 0.2, bell(hz(81), 2.4, 0.7), 0.8)
    add(s, 4.2, sfx_ping(), 1.0)
    add(s, 5.7, sfx_whoosh(0.6), 0.8)
    ticks(s, 6.4, 7.1, 0.07)
    ticks(s, 6.8, 7.5, 0.08, notes=(86, 90, 93))
    add(s, 8.1, sfx_whoosh(0.7, 0.6), 1.0)
    for t0, n in ((9.2, 86), (9.8, 90)):
        add(s, t0, sfx_pop(n), 0.6)
    add(s, 10.4, sfx_no(), 0.6)
    end_card(s, 12.8)


def score_e(m, s):
    place(m, 0, 2.8, groove(2.8, drums_from=0.0), fade_out=0.08)
    add(s, 2.55, sfx_glide(True), 1.0)
    muffled = filt(groove(4.6), hi=380) * 1.1
    place(m, 2.8, 7.1, muffled, fade_in=0.4, fade_out=0.08)
    add(s, 6.4, sfx_glide(False, 0.6), 1.0)
    add(s, 6.4, swell(0.6), 0.8)
    place(m, 7.0, 17, groove(10), fade_in=0.02)
    typing(s, 0.2, 1.0, 32)
    add(s, 0.6, sfx_pop(81), 0.6)
    for k, t0 in enumerate((3.6, 4.5, 5.4)):
        add(s, t0, sfx_printer(0.45), 0.9)
        add(s, t0 + 0.45, sfx_pop(TAP_NOTES[k] - 12), 0.5)
    ticks(s, 7.5, 9.0, 0.125, notes=(74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98, 100))
    add(s, 9.2, sfx_chime(), 1.0)
    end_card(s, 11.6)


def sonar(gain=1.0):
    """Soft radar ping with an echo."""
    s = np.zeros(int(1.6 * SR))
    for d, g in ((0, 1.0), (0.22, 0.35), (0.44, 0.12)):
        b = bell(hz(83), 1.0, g)
        i = int(d * SR)
        s[i:i + len(b)] += b[:len(s) - i]
    return s * gain


def score_f(m, s):
    place(m, 0, 3.9, groove(3.9, chords=WISTFUL, drums=False, hook=False), fade_in=0.3, fade_out=0.4)
    add(s, 2.6, swell(1.1), 1.0)
    place(m, 3.7, 36, groove(32.3, drums_from=0.9), fade_in=0.02)
    add(s, 0.3, sfx_pop(74), 0.8)
    typing(s, 0.4, 1.1, 34)
    add(s, 1.4, sfx_no(), 0.9)
    add(s, 2.0, sfx_pop(86), 0.6)
    add(s, 3.7, sonic_bloom(), 1.0)
    for k, t0 in enumerate((4.6, 10.0, 15.6, 20.8, 26.2)):        # feature changes: whoosh + rising note
        add(s, t0 - 0.15, sfx_whoosh(0.6), 0.9)
        add(s, t0 + 0.1, mallet([81, 83, 86, 88, 90][k] + 12, 0.7, 1.0), 1.0)
    for t0 in (5.2, 7.45):                                         # 01 geo-fence
        add(s, t0, sonar(), 0.8)
    add(s, 6.1, sfx_no(), 0.9, 0.4)
    add(s, 7.7, sfx_chime(), 1.0, -0.3)
    add(s, 11.2, sfx_tap(0), 1.0)                                  # 02 table cubes
    add(s, 11.3, arp([86, 90, 86, 90], 0.16, 0.5, lambda q: bell(hz(q), 0.7)), 1.0)
    add(s, 12.0, sfx_ping(), 0.8, 0.3)
    add(s, 13.25, sfx_tap(2), 1.0)
    add(s, 13.4, sfx_chime(), 1.0)
    add(s, 16.0, sfx_pop(78), 0.6)                                 # 03 token screen: ding-dong-ding
    add(s, 16.9, arp([79, 76, 72], 0.32, 1.2, lambda q: bell(hz(q), 1.8, 1.3)), 1.0)
    add(s, 21.2, sfx_pop(81), 0.6)                                 # 04 stock
    add(s, 21.8, sfx_kaching(), 0.7)
    for t0, n in ((22.3, 86), (22.8, 83), (23.3, 81)):
        add(s, t0, sfx_pop(n), 0.6)
        ticks(s, t0 + 0.2, t0 + 0.9, 0.11, notes=(n + 12, n + 10, n + 8))
    add(s, 24.1, arp([88, 88], 0.2, 0.6, lambda q: bell(hz(q), 0.8)), 1.0)
    add(s, 24.6, sfx_no(), 0.6)
    for t0, n in ((26.7, 74), (27.0, 78), (27.5, 81), (27.9, 86), (28.3, 90)):   # 05 yours
        add(s, t0, sfx_pop(n), 0.7)
    add(s, 28.8, sfx_chime(), 0.9)
    add(s, 31.0, sonic_bloom(), 0.8)                               # recap
    for i in range(5):
        add(s, 31.25 + i * 0.18, sfx_tap(i), 0.8)
    end_card(s, 33.0)


def end_card(s, t0):
    add(s, t0 - 0.15, sfx_whoosh(0.6), 0.9)
    sonic_logo(s, t0 + 0.1)
    add(s, t0 + 1.5, sfx_sparkle(), 0.5)


REELS = {
    'reel-a-before-after': (24, score_a),
    'reel-b-scan-order': (20, score_b),
    'reel-c-prank-orders': (18, score_c),
    'reel-d-day-summary': (18, score_d),
    'reel-e-offline': (17, score_e),
    'reel-f-advanced': (36, score_f),
}


def write_wav(path, buf):
    pcm = (np.clip(buf, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def mixdown(dur, score):
    n = int(dur * SR)
    music = np.zeros((n, 2))
    sfx = np.zeros((n, 2))
    score(music, sfx)
    music *= np.minimum(1, (dur - np.arange(n) / SR) / 2.0)[:, None]  # gentle 2 s fade at the end
    music = reverb(music, 2.4, 0.25)
    sfx = reverb(sfx, 2.0, 0.22)
    mix = music / (np.abs(music).max() + 1e-9) * 0.5 + sfx / (np.abs(sfx).max() + 1e-9) * 0.55
    mix = np.tanh(mix * 1.1) / np.tanh(1.1)
    return mix * 0.9 / np.abs(mix).max()


def build(name, dur, score, wav_only=None):
    mix = mixdown(dur, score)
    if wav_only:
        write_wav(wav_only, mix)
        return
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
