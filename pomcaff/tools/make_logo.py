"""Builds the PomCaff badge logos as self-contained SVGs (letters converted to paths).
Usage: python3 make_logo.py path/to/LilitaOne-Regular.ttf output_dir"""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

font = TTFont(sys.argv[1]); out = sys.argv[2]
gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm

def word(text, x, y, size, track=0.0):
    """Return (svg path d, end x) for text with baseline at y."""
    s = size / upm; d = []
    for ch in text:
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (s, 0, 0, -s, x, y)))
        d.append(pen.getCommands())
        x += gs[g].width * s + track * size
    return ' '.join(d), x

RED, DEEP, CREAM, ORANGE, YELLOW = '#B3123A', '#5E0A1E', '#FFF1DC', '#F7931E', '#FFC20E'

def cup(x, y, w):
    """Coffee cup with %-sign steam, drawn in a w-wide box whose top-left is (x, y)."""
    k = w / 64
    return f'''<g transform="translate({x} {y}) scale({k})">
  <circle cx="22" cy="10" r="4.6" fill="{YELLOW}"/><circle cx="40" cy="22" r="4.6" fill="{YELLOW}"/>
  <path d="M19 24 L43 7" stroke="{YELLOW}" stroke-width="4.6" stroke-linecap="round"/>
  <path d="M7 31 h44 v10 a19 19 0 0 1 -19 19 h-6 a19 19 0 0 1 -19 -19 z" fill="{ORANGE}" stroke="{DEEP}" stroke-width="3"/>
  <path d="M51 35 h3 a7.5 7.5 0 0 1 0 15 h-5" fill="none" stroke="{ORANGE}" stroke-width="5" stroke-linecap="round"/>
  <path d="M15 41 h28" stroke="{CREAM}" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 6.5"/>
  <rect x="3" y="61" width="52" height="5" rx="2.5" fill="{CREAM}"/>
</g>'''

def letters(d):
    # chunky cream letters with a dark offset shadow, like a sign
    return (f'<path d="{d}" fill="{DEEP}" transform="translate(3 4)"/>'
            f'<path d="{d}" fill="{CREAM}" stroke="{DEEP}" stroke-width="1.5" paint-order="stroke"/>')

def badge_svg():
    caff, xe = word('CAFF', 30, 150, 100, track=0.01)
    p, x1 = word('P', 34, 68, 58)
    cx = x1 + 1                      # cup stands in for the O
    m, _ = word('M', cx + 58, 68, 58)
    W, H = int(xe + 30), 178
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="PomCaff">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D0184A"/><stop offset="1" stop-color="{RED}"/></linearGradient></defs>
<rect x="5" y="5" width="{W-10}" height="{H-10}" rx="38" fill="url(#g)" stroke="{CREAM}" stroke-width="8"/>
<rect x="14" y="14" width="{W-28}" height="{H-28}" rx="30" fill="none" stroke="{DEEP}" stroke-width="2" opacity=".55"/>
<g transform="rotate(-4 {W/2} {H/2})">
{letters(p)}
{cup(cx, 8, 58)}
{letters(m)}
{letters(caff)}
</g>
</svg>'''

def icon_svg():
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="PomCaff icon">
<rect x="4" y="4" width="120" height="120" rx="32" fill="{RED}" stroke="{CREAM}" stroke-width="7"/>
{cup(22, 20, 84)}
</svg>'''

os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'logo-badge.svg'), 'w').write(badge_svg())
open(os.path.join(out, 'logo-icon.svg'), 'w').write(icon_svg())
print('ok')
