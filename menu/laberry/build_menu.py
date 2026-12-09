#!/usr/bin/env python3
"""Build the Laberry cafe menu as layered PSD files (A4, 300 dpi, 2480 x 3508 px).

Every element (background, pattern, frame, each badge, each item name, leader
line, price and illustration) is its own named layer, grouped per section.

Usage:  python3 menu/laberry/build_menu.py
Needs:  pip install pillow psd-tools numpy
Edit menu.json to change items or prices, then run again.
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFont
from psd_tools import PSDImage
from psd_tools.api.layers import Group, PixelLayer

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "fonts")
OUT_PSD = os.path.join(HERE, "psd")
OUT_PNG = os.path.join(HERE, "preview")

W, H = 2480, 3508          # A4 @ 300 dpi
K = W / 1000.0             # px per design unit (page is 1000 x 1414 units)
SS = 3                     # supersampling for line art

BG = (52, 74, 62)
DOODLE = (225, 232, 220)
GOLD = (221, 184, 140)
CREAM = (246, 241, 230)


def font(name, size_units):
    return ImageFont.truetype(os.path.join(FONTS, name + ".ttf"), int(round(size_units * K)))


# --------------------------------------------------------------------------- layers
class Art:
    """A transparent drawing surface covering a box in page units, drawn at SS x."""

    def __init__(self, name, x0, y0, x1, y1):
        self.name, self.x0, self.y0 = name, x0, y0
        self.w = int(math.ceil((x1 - x0) * K))
        self.h = int(math.ceil((y1 - y0) * K))
        self.im = Image.new("RGBA", (self.w * SS, self.h * SS), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def p(self, x, y):
        return ((x - self.x0) * K * SS, (y - self.y0) * K * SS)

    def wpx(self, w):
        return max(1, int(round(w * K * SS)))

    def line(self, pts, w=2.0, c=CREAM):
        q = [self.p(*pt) for pt in pts]
        self.d.line(q, fill=c, width=self.wpx(w), joint="curve")
        r = self.wpx(w) / 2
        for x, y in (q[0], q[-1]):
            self.d.ellipse((x - r, y - r, x + r, y + r), fill=c)

    def poly(self, pts, w=2.0, c=CREAM, fill=None):
        q = [self.p(*pt) for pt in pts]
        if fill:
            self.d.polygon(q, fill=fill)
        self.line(list(pts) + [pts[0]], w, c)

    def ellipse(self, cx, cy, rx, ry, w=2.0, c=CREAM, fill=None):
        a, b = self.p(cx - rx, cy - ry), self.p(cx + rx, cy + ry)
        self.d.ellipse((a, b), outline=c if w else None, width=self.wpx(w) if w else 0, fill=fill)

    def rrect(self, x0, y0, x1, y1, r, w=2.0, c=CREAM, fill=None):
        a, b = self.p(x0, y0), self.p(x1, y1)
        self.d.rounded_rectangle((a, b), radius=r * K * SS, outline=c, width=self.wpx(w), fill=fill)

    def arc(self, cx, cy, rx, ry, a0, a1, w=2.0, c=CREAM):
        self.line(arcpts(cx, cy, rx, ry, a0, a1), w, c)

    def done(self):
        im = self.im.resize((self.w, self.h), Image.LANCZOS)
        bb = im.getbbox()
        if not bb:
            return None
        return (self.name, im.crop(bb), int(self.x0 * K) + bb[0], int(self.y0 * K) + bb[1])


def arcpts(cx, cy, rx, ry, a0, a1, n=40):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def bez(*pts, n=30):
    out = []
    for i in range(n + 1):
        t = i / n
        ps = list(pts)
        while len(ps) > 1:
            ps = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(ps, ps[1:])]
        out.append(ps[0])
    return out


def text_layer(name, txt, f, x, y, color=GOLD, anchor="ls"):
    """Text at page-unit position. Returns (name, img, left, top)."""
    px, py = x * K, y * K
    tmp = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    bb = [int(math.floor(v)) if i < 2 else int(math.ceil(v)) for i, v in enumerate(tmp.textbbox((px, py), txt, font=f, anchor=anchor))]
    pad = 4
    im = Image.new("RGBA", (bb[2] - bb[0] + 2 * pad, bb[3] - bb[1] + 2 * pad), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((px - bb[0] + pad, py - bb[1] + pad), txt, font=f, fill=color, anchor=anchor)
    return (name, im, int(bb[0] - pad), int(bb[1] - pad), bb)


# --------------------------------------------------------------------------- drawings
# Each takes (a: Art, cx, cy, s) and draws in page units around (cx, cy).
def leaf(a, x, y, L, ang, w=1.6, c=CREAM, veins=True):
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    R = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)
    top = bez(R(0, 0), R(L * .35, -L * .32), R(L * .8, -L * .2), R(L, 0))
    bot = bez(R(L, 0), R(L * .8, L * .2), R(L * .35, L * .32), R(0, 0))
    a.poly(top + bot[1:], w, c)
    if veins:
        a.line([R(0, 0), R(L * .9, 0)], w * .6, c)
        for t in (.3, .5, .7):
            a.line([R(L * t, 0), R(L * (t + .12), -L * .14)], w * .5, c)
            a.line([R(L * t, 0), R(L * (t + .12), L * .14)], w * .5, c)


def citrus(a, x, y, r, w=1.8):
    a.ellipse(x, y, r, r, w)
    a.ellipse(x, y, r * .82, r * .82, w * .6)
    for i in range(10):
        t = math.radians(i * 36)
        a.line([(x, y), (x + r * .78 * math.cos(t), y + r * .78 * math.sin(t))], w * .5)


def bean(a, x, y, s, ang):
    ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    R = lambda u, v: (x + u * ca - v * sa, y + u * sa + v * ca)
    a.poly([R(9 * s * math.cos(math.radians(t)), 6 * s * math.sin(math.radians(t))) for t in range(0, 360, 15)], 1.2 * s)
    a.line(bez(R(-8 * s, 0), R(0, 3 * s), R(8 * s, 0)), 1.0 * s)


def saucer(a, cx, cy, rx, s):
    a.ellipse(cx, cy, rx, rx * .22, 2 * s)
    a.arc(cx, cy + 4 * s, rx * .97, rx * .22, 10, 170, 1.6 * s)


def d_mug(a, cx, cy, s):
    x0, x1, y0, y1 = cx - 75 * s, cx + 45 * s, cy - 85 * s, cy + 80 * s
    a.rrect(x0, y0, x1, y1, 12 * s, 2.4 * s)
    a.ellipse((x0 + x1) / 2, y0 + 4 * s, (x1 - x0) / 2, 7 * s, 1.6 * s)
    a.line(bez((x1, y0 + 25 * s), (x1 + 60 * s, y0 + 15 * s), (x1 + 60 * s, y1 - 30 * s), (x1, y1 - 25 * s)), 2.4 * s)
    a.line(bez((x1, y0 + 42 * s), (x1 + 38 * s, y0 + 38 * s), (x1 + 38 * s, y1 - 48 * s), (x1, y1 - 42 * s)), 1.8 * s)
    for i in range(1, 5):
        xx = x0 + (x1 - x0) * i / 5
        a.rrect(xx - 8 * s, y0 + 30 * s, xx + 8 * s, y1 - 25 * s, 8 * s, 1.4 * s)
    a.line([(x0 + 6 * s, y0 + 22 * s), (x1 - 6 * s, y0 + 22 * s)], 1.2 * s)
    leaf(a, x1 + 10 * s, y1 - 5 * s, 55 * s, -25, 1.5 * s)
    leaf(a, x1 + 5 * s, y1 + 2 * s, 45 * s, 15, 1.5 * s)


def d_teacup(a, cx, cy, s):
    saucer(a, cx, cy + 70 * s, 150 * s, s)
    rim = cy - 40 * s
    a.ellipse(cx, rim, 95 * s, 22 * s, 2.2 * s)
    a.line(bez((cx - 95 * s, rim), (cx - 95 * s, cy + 50 * s), (cx - 40 * s, cy + 70 * s), (cx, cy + 70 * s)), 2.2 * s)
    a.line(bez((cx + 95 * s, rim), (cx + 95 * s, cy + 50 * s), (cx + 40 * s, cy + 70 * s), (cx, cy + 70 * s)), 2.2 * s)
    a.ellipse(cx, rim + 18 * s, 88 * s, 16 * s, 1.2 * s)
    a.line(bez((cx + 92 * s, rim + 10 * s), (cx + 150 * s, rim - 5 * s), (cx + 150 * s, cy + 40 * s), (cx + 65 * s, cy + 50 * s)), 2.2 * s)
    a.line(bez((cx - 40 * s, rim + 40 * s), (cx - 20 * s, cy + 20 * s), (cx + 30 * s, cy + 30 * s)), 1.2 * s)
    citrus(a, cx - 90 * s, rim - 55 * s, 52 * s, 2 * s)
    leaf(a, cx + 110 * s, cy + 75 * s, 60 * s, 20, 1.5 * s)
    leaf(a, cx + 115 * s, cy + 72 * s, 50 * s, 70, 1.5 * s)


def d_coffee(a, cx, cy, s):
    saucer(a, cx + 10 * s, cy + 60 * s, 150 * s, s)
    rim = cy - 75 * s
    a.ellipse(cx, rim, 85 * s, 18 * s, 2.2 * s)
    a.ellipse(cx, rim + 4 * s, 74 * s, 12 * s, 1.2 * s)
    a.line(bez((cx - 85 * s, rim), (cx - 85 * s, cy + 40 * s), (cx - 45 * s, cy + 62 * s), (cx, cy + 62 * s)), 2.2 * s)
    a.line(bez((cx + 85 * s, rim), (cx + 85 * s, cy + 40 * s), (cx + 45 * s, cy + 62 * s), (cx, cy + 62 * s)), 2.2 * s)
    a.line(bez((cx + 83 * s, rim + 20 * s), (cx + 140 * s, rim + 15 * s), (cx + 135 * s, cy + 15 * s), (cx + 70 * s, cy + 30 * s)), 2.2 * s)
    a.line([(cx + 60 * s, cy + 72 * s), (cx + 150 * s, cy + 40 * s)], 2 * s)
    a.ellipse(cx + 158 * s, cy + 37 * s, 12 * s, 6 * s, 1.6 * s)
    rnd = random.Random(7)
    for i in range(28):
        bx = cx - 110 * s + rnd.uniform(-60, 90) * s
        by = cy + 95 * s + rnd.uniform(-10, 35) * s
        bean(a, bx, by, s * .9, rnd.uniform(0, 180))
    leaf(a, cx - 160 * s, cy + 70 * s, 60 * s, -20, 1.5 * s)


def d_juice(a, cx, cy, s):
    x0, x1, y0, y1 = cx - 50 * s, cx + 50 * s, cy - 110 * s, cy + 70 * s
    a.rrect(x0, y0 + 20 * s, x1, y1, 14 * s, 2.2 * s)
    a.rrect(x0 + 5 * s, y0, x1 - 5 * s, y0 + 22 * s, 4 * s, 2 * s)
    a.line([(x0 + 8 * s, y0 + 50 * s), (x1 - 8 * s, y0 + 50 * s)], 1.2 * s)
    a.line(bez((x0, y0 + 50 * s), (x0 - 40 * s, y0 + 50 * s), (x0 - 40 * s, y1 - 50 * s), (x0, y1 - 40 * s)), 2.2 * s)
    a.line([(cx + 10 * s, y0 + 5 * s), (cx + 40 * s, y0 - 70 * s)], 2.4 * s)
    citrus(a, cx - 110 * s, cy + 50 * s, 34 * s, 1.8 * s)
    citrus(a, cx - 70 * s, cy + 85 * s, 30 * s, 1.8 * s)
    a.poly([(cx - 5 * s, cy + 105 * s), (cx + 45 * s, cy + 40 * s), (cx + 80 * s, cy + 105 * s)], 1.8 * s)
    for i in range(4):
        a.line([(cx + 15 * s + i * 14 * s, cy + 100 * s), (cx + 30 * s + i * 10 * s, cy + 65 * s)], 1 * s)
    a.ellipse(cx + 115 * s, cy + 20 * s, 42 * s, 40 * s, 2 * s)
    a.line([(cx + 115 * s, cy - 18 * s), (cx + 120 * s, cy - 35 * s)], 1.8 * s)
    leaf(a, cx + 122 * s, cy - 30 * s, 30 * s, -40, 1.4 * s, veins=False)


def tall_glass(a, cx, top, bot, rt, rb, s, stem=False):
    a.ellipse(cx, top, rt, rt * .2, 2 * s)
    a.line([(cx - rt, top), (cx - rb, bot)], 2 * s)
    a.line([(cx + rt, top), (cx + rb, bot)], 2 * s)
    a.arc(cx, bot, rb, rb * .2, 0, 180, 2 * s)
    if stem:
        a.line([(cx, bot + rb * .2), (cx, bot + 50 * s)], 2.4 * s)
        a.ellipse(cx, bot + 55 * s, rb * 1.4, rb * .25, 2 * s)


def d_shakes(a, cx, cy, s):
    tall_glass(a, cx - 50 * s, cy - 60 * s, cy + 50 * s, 55 * s, 30 * s, s, stem=True)
    tall_glass(a, cx + 45 * s, cy - 110 * s, cy + 80 * s, 48 * s, 32 * s, s)
    a.ellipse(cx + 45 * s, cy + 110 * s, 52 * s, 10 * s, 2 * s)
    a.arc(cx + 45 * s, cy - 115 * s, 38 * s, 38 * s, 180, 360, 2 * s)
    a.line([(cx - 40 * s, cy - 60 * s), (cx - 10 * s, cy - 150 * s), (cx + 5 * s, cy - 150 * s)], 2.2 * s)
    a.line([(cx + 60 * s, cy - 120 * s), (cx + 110 * s, cy - 175 * s)], 2.2 * s)
    for i in range(5):
        a.line([(cx + 15 * s, cy - 80 * s + i * 30 * s), (cx + 75 * s, cy - 80 * s + i * 30 * s)], 1 * s)


def d_freak(a, cx, cy, s):
    tall_glass(a, cx - 60 * s, cy - 60 * s, cy + 110 * s, 50 * s, 38 * s, s)
    a.line(bez((cx - 110 * s, cy - 60 * s), (cx - 90 * s, cy - 110 * s), (cx - 30 * s, cy - 110 * s), (cx - 10 * s, cy - 60 * s)), 2 * s)
    a.line(bez((cx - 95 * s, cy - 95 * s), (cx - 70 * s, cy - 150 * s), (cx - 50 * s, cy - 150 * s), (cx - 25 * s, cy - 95 * s)), 2 * s)
    a.line([(cx - 60 * s, cy - 150 * s), (cx - 55 * s, cy - 165 * s)], 2 * s)
    a.line([(cx - 40 * s, cy - 100 * s), (cx - 15 * s, cy - 190 * s)], 2.4 * s)
    for i in range(4):
        a.line([(cx - 100 * s, cy - 30 * s + i * 30 * s), (cx - 22 * s, cy - 30 * s + i * 30 * s)], 1 * s)
    x0, x1 = cx + 10 * s, cx + 120 * s
    a.rrect(x0, cy - 40 * s, x1, cy + 120 * s, 12 * s, 2.2 * s)
    a.line(bez((x1, cy), (x1 + 40 * s, cy), (x1 + 40 * s, cy + 80 * s), (x1, cy + 80 * s)), 2.2 * s)
    a.ellipse(cx + 65 * s, cy - 75 * s, 38 * s, 38 * s, 2 * s)
    a.ellipse(cx + 65 * s, cy - 75 * s, 12 * s, 12 * s, 1.6 * s)
    a.line([(x0 + 5 * s, cy - 35 * s), (x1 - 5 * s, cy - 35 * s)], 1.6 * s)
    a.line([(cx + 100 * s, cy - 45 * s), (cx + 125 * s, cy - 120 * s)], 2.4 * s)
    a.line([(x0 + 15 * s, cy + 100 * s), (x1 - 15 * s, cy + 10 * s)], 1.4 * s)
    a.line([(x0 + 15 * s, cy + 60 * s), (x1 - 40 * s, cy + 10 * s)], 1.4 * s)


def d_sundae(a, cx, cy, s):
    a.ellipse(cx, cy + 110 * s, 140 * s, 45 * s, 2.2 * s)
    a.ellipse(cx, cy + 108 * s, 110 * s, 33 * s, 1.4 * s)
    tall_glass(a, cx, cy - 100 * s, cy + 20 * s, 55 * s, 22 * s, s)
    a.line([(cx, cy + 25 * s), (cx, cy + 85 * s)], 3 * s)
    a.ellipse(cx, cy + 95 * s, 45 * s, 10 * s, 2 * s)
    a.line(bez((cx - 55 * s, cy - 100 * s), (cx - 40 * s, cy - 140 * s), (cx + 40 * s, cy - 140 * s), (cx + 55 * s, cy - 100 * s)), 2 * s)
    rnd = random.Random(3)
    for i in range(14):
        a.ellipse(cx + rnd.uniform(-38, 38) * s, cy - rnd.uniform(102, 128) * s, 4 * s, 3 * s, 1.2 * s)
    for i in range(8):
        a.ellipse(cx + rnd.uniform(-115, 115) * s, cy + 110 * s + rnd.uniform(-22, 22) * s, 7 * s, 4 * s, 1.2 * s)


def d_falooda(a, cx, cy, s):
    a.rrect(cx - 170 * s, cy + 105 * s, cx + 170 * s, cy + 135 * s, 15 * s, 2.2 * s)
    for dx in (-55, 55):
        x = cx + dx * s
        tall_glass(a, x, cy - 90 * s, cy + 40 * s, 48 * s, 26 * s, s)
        a.line([(x, cy + 45 * s), (x, cy + 90 * s)], 2.6 * s)
        a.ellipse(x, cy + 95 * s, 40 * s, 8 * s, 2 * s)
        a.line(bez((x - 48 * s, cy - 90 * s), (x - 40 * s, cy - 135 * s), (x + 40 * s, cy - 135 * s), (x + 48 * s, cy - 90 * s)), 2 * s)
        a.ellipse(x, cy - 140 * s, 10 * s, 10 * s, 1.8 * s)
        for yy, n in ((-40, 12), (0, 0)):
            a.line(bez((x - 42 * s, cy + yy * s), (x - 15 * s, cy + (yy + 8) * s), (x + 15 * s, cy + (yy - 8) * s), (x + 40 * s, cy + yy * s)), 1.4 * s)
        for i in range(6):
            a.ellipse(x + (-25 + i * 10) * s, cy - 20 * s, 2.5 * s, 2.5 * s, 1 * s)
    for dx in (-150, 150):
        a.ellipse(cx + dx * s, cy + 120 * s, 9 * s, 9 * s, 1.6 * s)


def d_icecream(a, cx, cy, s):
    x = cx - 60 * s
    a.line(bez((x - 70 * s, cy - 60 * s), (x - 60 * s, cy + 20 * s), (x - 20 * s, cy + 30 * s), (x, cy + 30 * s)), 2 * s)
    a.line(bez((x + 70 * s, cy - 60 * s), (x + 60 * s, cy + 20 * s), (x + 20 * s, cy + 30 * s), (x, cy + 30 * s)), 2 * s)
    a.ellipse(x, cy - 60 * s, 70 * s, 14 * s, 2 * s)
    a.line([(x, cy + 30 * s), (x, cy + 100 * s)], 2.6 * s)
    a.ellipse(x, cy + 105 * s, 40 * s, 8 * s, 2 * s)
    a.arc(x, cy - 65 * s, 55 * s, 50 * s, 180, 360, 2 * s)
    a.ellipse(x, cy - 125 * s, 12 * s, 12 * s, 2 * s)
    a.line(bez((x, cy - 137 * s), (x + 5 * s, cy - 160 * s), (x + 15 * s, cy - 170 * s)), 1.6 * s)
    a.line([(x + 30 * s, cy - 90 * s), (x + 55 * s, cy - 165 * s)], 3 * s)
    x = cx + 70 * s
    a.line([(x - 70 * s, cy - 40 * s), (x, cy + 30 * s), (x + 70 * s, cy - 40 * s)], 2 * s)
    a.ellipse(x, cy - 40 * s, 70 * s, 13 * s, 2 * s)
    a.line([(x, cy + 30 * s), (x, cy + 100 * s)], 2.6 * s)
    a.ellipse(x, cy + 105 * s, 40 * s, 8 * s, 2 * s)
    for dx, dy in ((-30, -60), (25, -65), (0, -100)):
        a.ellipse(x + dx * s, cy + dy * s, 30 * s, 26 * s, 2 * s)
    a.line([(x + 20 * s, cy - 110 * s), (x + 40 * s, cy - 160 * s)], 3 * s)
    a.line([(x - 20 * s, cy - 115 * s), (x - 30 * s, cy - 160 * s)], 3 * s)


def d_boba(a, cx, cy, s):
    rnd = random.Random(5)
    for dx, h, r in ((-85, 130, 45), (0, 165, 55), (85, 130, 45)):
        x = cx + dx * s
        top, bot = cy + 100 * s - h * s, cy + 100 * s
        a.line([(x - r * s, top), (x - r * .8 * s, bot)], 2 * s)
        a.line([(x + r * s, top), (x + r * .8 * s, bot)], 2 * s)
        a.line([(x - r * .8 * s, bot), (x + r * .8 * s, bot)], 2 * s)
        a.arc(x, top, r * s, r * s * .9, 180, 360, 2 * s)
        a.line([(x - r * s - 3 * s, top), (x + r * s + 3 * s, top)], 2 * s)
        a.line([(x + 5 * s, top - r * .9 * s), (x + 25 * s, top - r * s - 60 * s)], 2.4 * s)
        for i in range(9):
            a.ellipse(x + rnd.uniform(-r * .6, r * .6) * s, bot - rnd.uniform(8, 40) * s, 6 * s, 6 * s, 1.4 * s)
    for i in range(10):
        a.ellipse(cx + rnd.uniform(-150, 150) * s, cy + rnd.uniform(-90, 0) * s, 3 * s, 3 * s, 1.2 * s)


def d_frappe(a, cx, cy, s):
    tall_glass(a, cx - 30 * s, cy - 80 * s, cy + 110 * s, 58 * s, 46 * s, s)
    a.line(bez((cx - 90 * s, cy - 80 * s), (cx - 85 * s, cy - 140 * s), (cx + 25 * s, cy - 140 * s), (cx + 30 * s, cy - 80 * s)), 2 * s)
    a.line(bez((cx - 70 * s, cy - 125 * s), (cx - 55 * s, cy - 175 * s), (cx - 10 * s, cy - 170 * s), (cx + 5 * s, cy - 125 * s)), 2 * s)
    for i in range(5):
        x = cx - 80 * s + i * 25 * s
        a.line(bez((x, cy - 80 * s), (x + 4 * s, cy - 40 * s), (x - 2 * s, cy - 20 * s), (x + 3 * s, cy + (i % 2) * 25 * s)), 1.6 * s)
    a.line([(cx + 5 * s, cy - 140 * s), (cx + 30 * s, cy - 240 * s)], 3 * s)
    a.ellipse(cx + 30 * s, cy + 125 * s, 150 * s, 20 * s, 2 * s)
    a.ellipse(cx + 105 * s, cy + 105 * s, 30 * s, 12 * s, 1.8 * s)
    a.ellipse(cx + 100 * s, cy + 88 * s, 26 * s, 11 * s, 1.8 * s)


def d_mojito(a, cx, cy, s):
    a.rrect(cx - 150 * s, cy - 50 * s, cx + 10 * s, cy + 140 * s, 6 * s, 2.2 * s)
    a.rrect(cx - 20 * s, cy + 10 * s, cx + 110 * s, cy + 160 * s, 6 * s, 2.2 * s)
    for (x, y) in ((-120, 10), (-70, 50), (-110, 80), (10, 70), (50, 110)):
        a.poly([(cx + x * s, cy + y * s), (cx + (x + 35) * s, cy + (y - 5) * s), (cx + (x + 40) * s, cy + (y + 30) * s), (cx + (x + 5) * s, cy + (y + 35) * s)], 1.6 * s)
    a.line([(cx - 60 * s, cy - 50 * s), (cx - 20 * s, cy - 200 * s)], 2.6 * s)
    for ang in (-110, -60, -150, -20, 200):
        leaf(a, cx - 70 * s, cy - 60 * s, 55 * s, ang, 1.5 * s)
    citrus(a, cx + 110 * s, cy + 30 * s, 38 * s, 1.8 * s)


def d_fries(a, cx, cy, s):
    x0 = cx - 160 * s
    a.poly([(x0, cy - 20 * s), (x0 + 110 * s, cy - 20 * s), (x0 + 95 * s, cy + 120 * s), (x0 + 15 * s, cy + 120 * s)], 2.2 * s)
    a.line([(x0, cy - 20 * s), (x0 + 55 * s, cy + 40 * s), (x0 + 110 * s, cy - 20 * s)], 1.6 * s)
    for i in range(7):
        fx = x0 + 10 * s + i * 14 * s
        a.poly([(fx, cy - 20 * s), (fx - 8 * s + i * 2 * s, cy - 110 * s + (i % 3) * 15 * s),
                (fx + 2 * s + i * 2 * s, cy - 112 * s + (i % 3) * 15 * s), (fx + 10 * s, cy - 20 * s)], 1.4 * s)
    x = cx + 60 * s
    a.poly([(x - 80 * s, cy - 50 * s), (x + 80 * s, cy - 50 * s), (x + 65 * s, cy + 120 * s), (x - 65 * s, cy + 120 * s)], 2.2 * s)
    a.ellipse(x, cy + 35 * s, 38 * s, 38 * s, 2 * s)
    a.ellipse(x, cy + 35 * s, 26 * s, 26 * s, 1.4 * s)
    for i in range(5):
        a.line([(x - 72 * s + i * 8 * s, cy - 40 * s), (x - 60 * s + i * 6 * s, cy + 110 * s)], 1 * s)
    rnd = random.Random(11)
    for i in range(16):
        px, py = x + rnd.uniform(-70, 70) * s, cy - 60 * s - rnd.uniform(0, 55) * s * (1 - abs(rnd.uniform(-.6, .6)))
        a.ellipse(px, py, 15 * s, 13 * s, 1.6 * s)


def dumpling(a, x, y, s):
    a.line(bez((x - 55 * s, y + 20 * s), (x - 60 * s, y - 20 * s), (x - 15 * s, y - 50 * s), (x, y - 55 * s)), 2 * s)
    a.line(bez((x + 55 * s, y + 20 * s), (x + 60 * s, y - 20 * s), (x + 15 * s, y - 50 * s), (x, y - 55 * s)), 2 * s)
    a.line(bez((x - 55 * s, y + 20 * s), (x - 20 * s, y + 35 * s), (x + 20 * s, y + 35 * s), (x + 55 * s, y + 20 * s)), 2 * s)
    for t in (-40, -20, 20, 40):
        a.line(bez((x, y - 55 * s), (x + t * .4 * s, y - 30 * s), (x + t * s, y)), 1.2 * s)


def d_momos(a, cx, cy, s):
    a.ellipse(cx, cy + 20 * s, 170 * s, 85 * s, 2.4 * s)
    a.ellipse(cx, cy + 20 * s, 150 * s, 70 * s, 1.4 * s)
    dumpling(a, cx - 70 * s, cy + 5 * s, s)
    dumpling(a, cx + 40 * s, cy - 10 * s, s)
    dumpling(a, cx - 10 * s, cy + 55 * s, s)
    a.ellipse(cx + 110 * s, cy - 75 * s, 45 * s, 15 * s, 2 * s)
    a.arc(cx + 110 * s, cy - 75 * s, 45 * s, 40 * s, 0, 180, 2 * s)
    a.line(bez((cx + 75 * s, cy - 75 * s), (cx + 80 * s, cy - 40 * s), (cx + 90 * s, cy - 50 * s)), 1.4 * s)


def d_loaded(a, cx, cy, s):
    a.ellipse(cx, cy + 50 * s, 175 * s, 45 * s, 2.4 * s)
    a.ellipse(cx, cy + 48 * s, 150 * s, 33 * s, 1.4 * s)
    rnd = random.Random(2)
    for i in range(22):
        x, y = cx + rnd.uniform(-120, 120) * s, cy + rnd.uniform(-50, 40) * s
        ang = rnd.uniform(-60, 60)
        ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        L, t = 40 * s, 6 * s
        a.poly([(x - L * ca - t * sa, y - L * sa + t * ca), (x + L * ca - t * sa, y + L * sa + t * ca),
                (x + L * ca + t * sa, y + L * sa - t * ca), (x - L * ca + t * sa, y - L * sa - t * ca)], 1.4 * s, fill=BG + (255,))
    for i in range(5):
        a.line(bez((cx - 110 * s + i * 45 * s, cy - 45 * s), (cx - 90 * s + i * 45 * s, cy - 10 * s), (cx - 80 * s + i * 45 * s, cy + 5 * s)), 2 * s)


def d_burger(a, cx, cy, s):
    a.line(bez((cx - 170 * s, cy - 50 * s), (cx - 170 * s, cy - 160 * s), (cx + 170 * s, cy - 160 * s), (cx + 170 * s, cy - 50 * s)), 2.4 * s)
    a.line([(cx - 170 * s, cy - 50 * s), (cx + 170 * s, cy - 50 * s)], 2 * s)
    rnd = random.Random(9)
    for i in range(30):
        x = cx + rnd.uniform(-130, 130) * s
        y = cy - 70 * s - rnd.uniform(0, 70) * s * (1 - (abs(x - cx) / (160 * s)) ** 2)
        a.ellipse(x, y, 4 * s, 2 * s, 1 * s)
    wave = [(cx - 180 * s + i * 12 * s, cy - 35 * s + (6 if i % 2 else -6) * s) for i in range(31)]
    a.line(wave, 2 * s)
    a.rrect(cx - 175 * s, cy - 20 * s, cx + 175 * s, cy + 15 * s, 16 * s, 2.2 * s)
    a.line([(cx - 160 * s, cy + 25 * s), (cx - 60 * s, cy + 45 * s), (cx + 20 * s, cy + 25 * s), (cx + 120 * s, cy + 48 * s), (cx + 170 * s, cy + 25 * s)], 2 * s)
    a.rrect(cx - 170 * s, cy + 50 * s, cx + 170 * s, cy + 80 * s, 14 * s, 2.2 * s)
    a.line(bez((cx - 170 * s, cy + 95 * s), (cx - 165 * s, cy + 140 * s), (cx + 165 * s, cy + 140 * s), (cx + 170 * s, cy + 95 * s)), 2.4 * s)
    a.line([(cx - 170 * s, cy + 95 * s), (cx + 170 * s, cy + 95 * s)], 2 * s)


def d_wrap(a, cx, cy, s):
    a.line(bez((cx - 170 * s, cy + 40 * s), (cx - 60 * s, cy + 110 * s), (cx + 80 * s, cy + 40 * s), (cx + 140 * s, cy - 20 * s)), 2.4 * s)
    a.line(bez((cx - 170 * s, cy + 40 * s), (cx - 120 * s, cy - 10 * s), (cx + 20 * s, cy - 40 * s), (cx + 70 * s, cy - 50 * s)), 2.2 * s)
    a.ellipse(cx + 110 * s, cy - 45 * s, 45 * s, 60 * s, 2.2 * s)
    rnd = random.Random(4)
    for i in range(22):
        a.ellipse(cx + 110 * s + rnd.uniform(-30, 30) * s, cy - 45 * s + rnd.uniform(-45, 45) * s, 7 * s, 5 * s, 1.2 * s)
    for i in range(4):
        a.line(bez((cx - 140 * s + i * 50 * s, cy + 45 * s), (cx - 110 * s + i * 50 * s, cy + 20 * s), (cx - 80 * s + i * 50 * s, cy + 15 * s)), 1.2 * s)


def d_sub(a, cx, cy, s):
    a.line(bez((cx - 190 * s, cy - 10 * s), (cx - 190 * s, cy - 75 * s), (cx + 190 * s, cy - 75 * s), (cx + 190 * s, cy - 10 * s)), 2.4 * s)
    a.line([(cx - 190 * s, cy - 10 * s), (cx + 190 * s, cy - 10 * s)], 1.6 * s)
    wave = [(cx - 200 * s + i * 10 * s, cy + (5 if i % 2 else -5) * s) for i in range(41)]
    a.line(wave, 2 * s)
    a.line([(cx - 190 * s, cy + 15 * s), (cx + 190 * s, cy + 15 * s)], 1.6 * s)
    a.line(bez((cx - 190 * s, cy + 25 * s), (cx - 190 * s, cy + 70 * s), (cx + 190 * s, cy + 70 * s), (cx + 190 * s, cy + 25 * s)), 2.4 * s)
    a.line([(cx - 190 * s, cy + 25 * s), (cx + 190 * s, cy + 25 * s)], 1.6 * s)
    rnd = random.Random(1)
    for i in range(24):
        a.ellipse(cx + rnd.uniform(-160, 160) * s, cy - 35 * s - rnd.uniform(0, 20) * s, 4 * s, 2 * s, 1 * s)


def d_sandwich(a, cx, cy, s):
    for k, dy in enumerate((40, 0, -40)):
        y = cy + dy * s
        x = cx + k * 20 * s
        a.poly([(x - 150 * s, y + 40 * s), (x + 110 * s, y + 40 * s), (x + 30 * s, y - 90 * s)], 2 * s, fill=BG + (255,))
        wave = [(x - 140 * s + i * 12 * s, y + 30 * s + (4 if i % 2 else -4) * s) for i in range(21)]
        a.line(wave, 1.4 * s)
    a.poly([(cx + 60 * s, cy - 170 * s), (cx + 150 * s, cy - 120 * s), (cx + 170 * s, cy + 40 * s), (cx + 120 * s, cy + 30 * s)], 2 * s, fill=BG + (255,))
    a.line([(cx + 75 * s, cy - 150 * s), (cx + 130 * s, cy + 20 * s)], 1.4 * s)


def d_pizza(a, cx, cy, s):
    a.ellipse(cx, cy + 40 * s, 200 * s, 75 * s, 2.4 * s)
    a.ellipse(cx, cy + 40 * s, 180 * s, 62 * s, 1.4 * s)
    for ang in (20, 80, 140, 200, 260, 320):
        t = math.radians(ang)
        a.line([(cx, cy + 40 * s), (cx + 180 * s * math.cos(t), cy + 40 * s + 62 * s * math.sin(t))], 1.4 * s)
    rnd = random.Random(6)
    for i in range(14):
        t, r = rnd.uniform(0, 6.28), rnd.uniform(.2, .85)
        a.ellipse(cx + 180 * s * r * math.cos(t), cy + 40 * s + 62 * s * r * math.sin(t), 12 * s, 6 * s, 1.4 * s)
    a.poly([(cx - 30 * s, cy - 160 * s), (cx + 90 * s, cy - 110 * s), (cx + 20 * s, cy - 20 * s)], 2.2 * s, fill=BG + (255,))
    a.line([(cx - 30 * s, cy - 160 * s), (cx + 90 * s, cy - 110 * s)], 5 * s)
    for i in range(5):
        x = cx - 10 * s + i * 20 * s
        a.line(bez((x, cy - 40 * s - i * 10 * s), (x + 2 * s, cy - 10 * s), (x - 3 * s, cy + 20 * s - i * 4 * s)), 1.6 * s)
    for (x, y) in ((20, -110), (50, -95), (10, -75)):
        a.ellipse(cx + x * s, cy + y * s, 9 * s, 7 * s, 1.4 * s)


DRAW = {k[2:]: v for k, v in globals().items() if k.startswith("d_")}
ART_NAMES = {
    "mug": "Tea glass mug", "teacup": "Lemon tea cup", "coffee": "Coffee cup + beans", "juice": "Juice jar + fruit",
    "shakes": "Milkshake glasses", "freak": "Freakshakes", "sundae": "Dry fruit shake glass", "falooda": "Falooda glasses",
    "icecream": "Ice cream sundaes", "boba": "Bubble tea cups", "frappe": "Frappe glass", "mojito": "Mojito glasses",
    "fries": "Fries + popcorn", "momos": "Momos plate", "loaded": "Loaded fries plate", "burger": "Burger",
    "wrap": "Wrap", "sub": "Sub sandwich", "sandwich": "Club sandwich stack", "pizza": "Pizza",
}


# --------------------------------------------------------------------------- page parts
def doodle_layer(seed=1, keep_out=None):
    """Faint food-doodle pattern covering the page."""
    a = Art("Doodle pattern", 0, 0, 1000, 1414.5)
    rnd = random.Random(seed)
    names = list(DRAW)
    pts = []
    for gy in range(9):
        for gx in range(6):
            x = gx * 180 + (90 if gy % 2 else 0) + rnd.uniform(-35, 35)
            y = gy * 170 + 40 + rnd.uniform(-30, 30)
            pts.append((x, y))
    for (x, y) in pts:
        if keep_out and keep_out[0] < x < keep_out[2] and keep_out[1] < y < keep_out[3]:
            continue
        DRAW[rnd.choice(names)](a, x, y, rnd.uniform(.32, .45))
    for i in range(140):
        x, y = rnd.uniform(0, 1000), rnd.uniform(0, 1414)
        a.ellipse(x, y, 2.2, 2.2, 0, fill=CREAM)
    return a.done()


def frame_layer():
    a = Art("Gold frame", 40, 60, 960, 1360)
    a.rrect(70, 90, 930, 1340, 40, 2.4, GOLD)
    return a.done()


def topline_layer():
    a = Art("Top rule", 120, 100, 880, 120)
    a.line([(150, 110), (835, 110)], 1.6, GOLD)
    return a.done()


def icon_layer(kind):
    a = Art("Corner icon", 820, 60, 920, 160)
    DRAW[{"tea": "mug", "juice": "shakes", "sundae": "sundae", "mojito": "mojito", "burger": "burger", "pizza": "pizza"}[kind]](a, 868, 112, .11)
    im = a.done()
    # recolour to gold
    name, img, l, t = im
    r, g, b, al = img.split()
    gold = Image.new("RGBA", img.size, GOLD + (255,))
    gold.putalpha(al)
    return (name, gold, l, t)


def pill(title, cx, cy, w):
    h = 56
    a = Art("Badge", cx - w / 2 - 5, cy - h / 2 - 5, cx + w / 2 + 5, cy + h / 2 + 5)
    a.rrect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, h / 2, 2.2, GOLD)
    a.ellipse(cx - w / 2 + 28, cy, 4, 4, 0, fill=GOLD)
    a.ellipse(cx + w / 2 - 28, cy, 4, 4, 0, fill=GOLD)
    return a.done()


def section_layers(sec):
    """Returns (group name, [layers]) for one menu section."""
    x, y, w = sec["x"], sec["y"], sec["w"]
    items = sec["items"]
    title_f = font("RS", 30)
    item_f = font("MM", 21)
    tw = title_f.getlength(sec["title"]) / K
    pw = max(tw + 130, min(w * .85, tw + 190))
    pcx = x + pw / 2 if sec.get("align", "left") == "left" else x + w / 2
    layers = [pill(sec["title"], pcx, y, pw)]
    t = text_layer("Title - " + sec["title"], sec["title"], title_f, pcx, y + 1, GOLD, "mm")
    layers.append(t[:4])
    row = sec.get("row") or min(36, (1318 - (y + 72)) / max(1, len(items)))
    for i, (name, price) in enumerate(items):
        by = y + 72 + i * row
        n = text_layer(f"{i + 1:02d} {name}", name, item_f, x, by, GOLD, "ls")
        p = text_layer(f"{i + 1:02d} {name} - price", price, item_f, x + w, by, GOLD, "rs")
        nx1 = n[4][2] / K + 6
        px0 = p[4][0] / K - 4
        a = Art(f"{i + 1:02d} {name} - line", nx1 - 2, by - 3, px0 + 2, by + 4)
        a.line([(nx1, by + .5), (px0, by + .5)], 1.0, GOLD)
        layers += [n[:4], a.done(), p[:4]]
    return sec["title"], [l for l in layers if l]


def art_layer(kind, cx, cy, s):
    a = Art("Illustration - " + ART_NAMES[kind], cx - 260 * s, cy - 260 * s, cx + 260 * s, cy + 260 * s)
    DRAW[kind](a, cx, cy, s)
    return a.done()


# --------------------------------------------------------------------------- logo / covers
def logo_mark(cx, cy, s, name="Logo mark"):
    a = Art(name, cx - 130 * s, cy - 130 * s, cx + 130 * s, cy + 130 * s)
    g = GOLD
    # L-shaped frame
    a.poly([(cx - 100 * s, cy - 100 * s), (cx + 100 * s, cy - 100 * s), (cx + 100 * s, cy + 100 * s), (cx - 100 * s, cy + 100 * s)], 0.1, g, fill=g + (255,))
    a.d.rectangle((a.p(cx - 72 * s, cy - 100 * s - 1), a.p(cx + 100 * s + 1, cy + 72 * s)), fill=(0, 0, 0, 0))
    # vertical bars
    for i in range(4):
        x0 = cx - 60 * s + i * 22 * s
        a.d.rectangle((a.p(x0, cy - 85 * s), a.p(x0 + 12 * s, cy + 60 * s)), fill=g)
    # heart over bars
    hx, hy = cx + 30 * s, cy - 10 * s
    heart = bez((hx, hy + 60 * s), (hx - 80 * s, hy + 5 * s), (hx - 55 * s, hy - 55 * s), (hx, hy - 25 * s)) + \
        bez((hx, hy - 25 * s), (hx + 55 * s, hy - 55 * s), (hx + 80 * s, hy + 5 * s), (hx, hy + 60 * s))[1:]
    q = [a.p(*p) for p in heart]
    big = [a.p(hx + (px - hx) * 1.28, hy + (py - hy) * 1.28) for px, py in heart]
    a.d.polygon(big, fill=g)
    a.d.polygon([a.p(hx + (px - hx) * 1.1, hy + (py - hy) * 1.1) for px, py in heart], fill=(0, 0, 0, 0))
    a.d.polygon(q, fill=g)
    # leaves
    green = (96, 178, 140, 255)
    for ang in (-130, -60):
        L = 32 * s
        ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
        bx, by = hx, hy - 30 * s
        R = lambda u, v: (bx + u * ca - v * sa, by + u * sa + v * ca)
        pts = bez(R(0, 0), R(L * .4, -L * .35), R(L, 0)) + bez(R(L, 0), R(L * .4, L * .35), R(0, 0))[1:]
        a.d.polygon([a.p(*p) for p in pts], fill=green)
    return a.done()


def build_cover():
    layers = [("Background", Image.new("RGBA", (W, H), BG + (255,)), 0, 0)]
    tex = doodle_layer(seed=99)
    layers.append(("Doodle pattern (hidden - turn on if wanted)", tex[1], tex[2], tex[3], {"visible": False, "opacity": 30}))
    logo = logo_mark(500, 560, 1.0)
    layers.append(logo)
    word = text_layer("LABERRY wordmark", "LABERRY", font("MR", 120), 500, 810, GOLD, "ms")
    layers.append(word[:4])
    sub = text_layer("Tagline - CAFE | PASTRIES", "CAFE   |   PASTRIES", font("MS", 38), 500, 880, CREAM, "ms")
    layers.append(sub[:4])
    return [("Cover", layers)]


def build_quote():
    layers = [("Background", Image.new("RGBA", (W, H), BG + (255,)), 0, 0)]
    d = doodle_layer(seed=5, keep_out=(180, 430, 820, 980))
    layers.append(d + ({"opacity": 22},))
    a = Art("Quote frame", 150, 450, 850, 950)
    a.line([(210, 520)] + [(600, 520)] + arcpts(600, 720, 200, 200, -90, 90)[1:], 2.0, GOLD)
    a.line([(790, 900)] + [(400, 900)] + arcpts(400, 700, 200, 200, 90, 270)[1:], 2.0, GOLD)
    layers.append(a.done())
    q1 = text_layer("Open quote", "“", font("RS", 200), 330, 720, GOLD, "ls")
    q2 = text_layer("Close quote", "”", font("RS", 200), 640, 860, GOLD, "ls")
    layers += [q1[:4], q2[:4]]
    gv = font("GV", 64)
    for i, line in enumerate(("One Bite", "Many", "Expressions")):
        layers.append(text_layer(f"Tagline line {i + 1} - {line}", line, gv, 500, 680 + i * 62, CREAM, "ms")[:4])
    return [("Quote", layers)]


def build_page(pg, seed):
    base = [("Background", Image.new("RGBA", (W, H), BG + (255,)), 0, 0)]
    d = doodle_layer(seed=seed)
    base.append(d + ({"opacity": 14},))
    frame = [frame_layer(), topline_layer(), icon_layer(pg["icon"])]
    groups = [("Background", base), ("Frame", frame)]
    groups.append(("Illustrations", [art_layer(*x) for x in pg["art"]]))
    for sec in pg["sections"]:
        groups.append(section_layers(sec))
    return groups


# --------------------------------------------------------------------------- PSD writer
def write_psd(path, groups):
    psd = PSDImage.new("RGB", (W, H), color=BG)
    comp = Image.new("RGBA", (W, H), BG + (255,))
    for gname, layers in groups:
        g = Group.new(psd, name=gname)
        for lay in layers:
            name, img, left, top = lay[:4]
            opts = lay[4] if len(lay) > 4 else {}
            layer = PixelLayer.frompil(img, g, name=name, top=top, left=left)
            if "opacity" in opts:
                layer.opacity = int(255 * opts["opacity"] / 100)
            if opts.get("visible") is False:
                layer.visible = False
            else:
                im = img
                if "opacity" in opts:
                    r, gg, b, al = img.split()
                    al = al.point(lambda v: v * opts["opacity"] // 100)
                    im = Image.merge("RGBA", (r, gg, b, al))
                comp.alpha_composite(im, (left, top))
    rgb = comp.convert("RGB")
    # store the flattened preview (RLE) so viewers/thumbnails show the real page
    from psd_tools.constants import Compression
    rec = psd._record
    rec.image_data.compression = Compression.RLE
    rec.image_data.set_data([c.tobytes() for c in rgb.split()], rec.header)
    psd.save(path)
    return rgb


def main():
    data = json.load(open(os.path.join(HERE, "menu.json")))
    os.makedirs(OUT_PSD, exist_ok=True)
    os.makedirs(OUT_PNG, exist_ok=True)
    jobs = [("01_cover", build_cover()), ("02_quote", build_quote())]
    for i, pg in enumerate(data["pages"]):
        jobs.append((pg["file"], build_page(pg, seed=20 + i)))
    for fname, groups in jobs:
        comp = write_psd(os.path.join(OUT_PSD, f"laberry_menu_{fname}.psd"), groups)
        comp.resize((W // 3, H // 3), Image.LANCZOS).save(os.path.join(OUT_PNG, f"{fname}.jpg"), quality=88)
        print("built", fname)


if __name__ == "__main__":
    main()
