/* Drawn stand-ins for the food photography, cocktails and venue photos.
   Every function returns an SVG string. Swap any of them for a real <img>
   in site.js when the photos are ready. */
(function () {
  let seed = 1;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sd = s => { seed = 0; for (const c of s) seed = (seed * 31 + c.charCodeAt(0)) % 2147483647; seed = seed || 7; };
  const r = (a, b) => a + rnd() * (b - a);
  const C = Math.cos, S = Math.sin, PI = Math.PI;

  const food = {
    xlb() { let s = '<circle r="46" fill="#b98a4e"/><circle r="42" fill="none" stroke="#8f6633" stroke-width="2" stroke-dasharray="3 3"/><circle r="38" fill="#7fa04a"/>';
      for (let i = 0; i < 6; i++) { const a = i * PI / 3, x = C(a) * 21, y = S(a) * 21;
        s += `<circle cx="${x}" cy="${y + 1.5}" r="12.5" fill="#00000022"/><circle cx="${x}" cy="${y}" r="12" fill="url(#dumpling)"/>`;
        for (let k = 0; k < 8; k++) { const b = k * PI / 4; s += `<path d="M${x} ${y}L${x + C(b) * 9} ${y + S(b) * 9}" stroke="#d6c7ad" stroke-width=".8"/>`; }
        s += `<circle cx="${x}" cy="${y}" r="3.2" fill="#2a2420"/>`; }
      return s + '<circle r="11" fill="url(#dumpling)"/><circle r="3" fill="#2a2420"/>'; },
    wontons() { let s = '<circle r="42" fill="#b8241a"/><circle r="42" fill="url(#gloss)"/>';
      for (let i = 0; i < 8; i++) { const a = i * PI / 4, x = C(a) * 23, y = S(a) * 23;
        s += `<path d="M${x - 11} ${y}q5 -11 11 -8q6 -3 11 8q-11 9 -22 0z" fill="#f2e2c4" transform="rotate(${i * 45} ${x} ${y})"/>`; }
      for (let i = 0; i < 18; i++) s += `<circle cx="${r(-30, 30)}" cy="${r(-30, 30)}" r="${r(1.2, 2.2)}" fill="${i % 3 ? '#4f9a3c' : '#e8c27a'}"/>`;
      return s; },
    kungpao() { let s = '<circle r="40" fill="#5a2414"/><circle r="40" fill="url(#gloss)"/>';
      for (let i = 0; i < 8; i++) { const x = r(-24, 24), y = r(-24, 24);
        s += `<path d="M${x - 10} ${y}a10 10 0 0 1 20 0" fill="none" stroke="#f08a4b" stroke-width="8" stroke-linecap="round"/><path d="M${x - 10} ${y}a10 10 0 0 1 20 0" fill="none" stroke="#ffc08a" stroke-width="2" stroke-linecap="round"/>`; }
      for (let i = 0; i < 7; i++) s += `<ellipse cx="${r(-28, 28)}" cy="${r(-28, 28)}" rx="8" ry="2.8" transform="rotate(${r(0, 180)})" fill="#b80f12"/>`;
      for (let i = 0; i < 6; i++) s += `<path d="M${r(-26, 26)} ${r(-26, 26)}c3 -4 8 -4 9 0" fill="none" stroke="#e4c080" stroke-width="4" stroke-linecap="round"/>`;
      return s; },
    greens() { let s = '';
      for (let i = 0; i < 10; i++) { const a = r(0, 360); s += `<g transform="rotate(${a})"><ellipse cx="${r(-6, 6)}" cy="0" rx="30" ry="10" fill="${i % 2 ? '#3f7f2c' : '#6aa84a'}"/><path d="M-26 0H26" stroke="#d9ecb0" stroke-width="2"/></g>`; }
      for (let i = 0; i < 12; i++) s += `<circle cx="${r(-28, 28)}" cy="${r(-28, 28)}" r="2.6" fill="#e8b84a"/>`;
      for (let i = 0; i < 3; i++) s += `<ellipse cx="${r(-20, 20)}" cy="${r(-20, 20)}" rx="7" ry="2.4" transform="rotate(${r(0, 180)})" fill="#a8100f"/>`;
      return s; },
    duck() { let s = '';
      for (let i = 0; i < 10; i++) s += `<g transform="rotate(${-95 + i * 21})"><rect x="-7" y="-42" width="14" height="28" rx="5" fill="${i % 2 ? '#7a2c12' : '#93391a'}"/><rect x="-7" y="-42" width="14" height="6" rx="3" fill="#3f1306"/></g>`;
      s += '<circle r="14" fill="#5d1f2a"/><circle r="10" fill="#7c2a38"/><circle cx="-3" cy="-3" r="3" fill="#a5485a"/>';
      for (let i = 0; i < 5; i++) s += `<rect x="${-16 + i * 7}" y="18" width="4" height="20" rx="2" fill="${i % 2 ? '#9cc46a' : '#e8f0cf'}"/>`;
      return s; },
    dandan() { let s = '<circle r="44" fill="#b5301c"/><circle r="44" fill="url(#gloss)"/>';
      for (let i = 0; i < 9; i++) s += `<path d="M${-34 + r(0, 8)} ${-24 + i * 6}q12 -8 24 0t24 0t20 0" fill="none" stroke="#f1d37c" stroke-width="3"/>`;
      return s + '<circle cx="-8" cy="-6" r="14" fill="#7a4a2a"/><circle cx="-8" cy="-6" r="14" fill="url(#crumb)"/><ellipse cx="22" cy="14" rx="16" ry="7" fill="#4f9a3c" transform="rotate(30 22 14)"/><ellipse cx="14" cy="24" rx="14" ry="6" fill="#6aa84a" transform="rotate(-20 14 24)"/>'; },
    friedrice() { let s = '';
      for (let i = 0; i < 90; i++) { const a = r(0, 6.283), d = Math.sqrt(rnd()) * 42, x = C(a) * d, y = S(a) * d;
        s += `<ellipse cx="${x}" cy="${y}" rx="3" ry="1.6" transform="rotate(${r(0, 180)} ${x} ${y})" fill="${rnd() > .85 ? '#f6d34a' : '#e9c477'}"/>`; }
      for (let i = 0; i < 6; i++) { const x = r(-24, 24), y = r(-24, 24); s += `<path d="M${x - 7} ${y}a7 7 0 0 1 14 0" fill="none" stroke="#f29b84" stroke-width="5" stroke-linecap="round"/>`; }
      for (let i = 0; i < 10; i++) s += `<circle cx="${r(-30, 30)}" cy="${r(-30, 30)}" r="1.8" fill="#4f9a3c"/>`;
      return s + '<circle r="9" fill="#7a2a14"/><circle cx="-2" cy="-2" r="3" fill="#a5482a"/>'; },
    mango() { let s = '<circle r="42" fill="#ffb21f"/><circle r="42" fill="url(#gloss)"/>';
      for (let i = 0; i < 34; i++) s += `<circle cx="${r(-32, 32)}" cy="${r(-32, 32)}" r="2.4" fill="#fff6dc" opacity=".9"/>`;
      for (let i = 0; i < 7; i++) s += `<rect x="${r(-24, 20)}" y="${r(-24, 20)}" width="9" height="9" rx="2" fill="#f28c00" transform="rotate(${r(-20, 20)})"/>`;
      for (let i = 0; i < 6; i++) s += `<path d="M${r(-26, 26)} ${r(-26, 26)}l4 -2l1 4z" fill="#ff8a7a"/>`;
      return s + '<ellipse cx="6" cy="-4" rx="9" ry="4.5" fill="#3d8a3a" transform="rotate(-30 6 -4)"/><ellipse cx="13" cy="-8" rx="7" ry="3.5" fill="#55a84a" transform="rotate(20 13 -8)"/>'; },
    chicken() { let s = '<circle r="40" fill="#4a2410"/><circle r="40" fill="url(#gloss)"/>';
      for (let i = 0; i < 10; i++) s += `<rect x="${r(-26, 16)}" y="${r(-26, 16)}" width="13" height="10" rx="4" fill="#9a5a2a" transform="rotate(${r(0, 90)})"/>`;
      for (let i = 0; i < 8; i++) s += `<path d="M${r(-28, 28)} ${r(-28, 28)}l10 3" stroke="${i % 2 ? '#3f8a3a' : '#d6402a'}" stroke-width="4" stroke-linecap="round"/>`;
      for (let i = 0; i < 30; i++) s += `<circle cx="${r(-30, 30)}" cy="${r(-30, 30)}" r=".9" fill="#111"/>`;
      return s; },
    broccoli() { let s = '';
      for (let i = 0; i < 9; i++) { const x = r(-24, 24), y = r(-24, 24); s += `<rect x="${x - 3}" y="${y}" width="6" height="12" rx="2" fill="#a7c97a"/>`;
        for (let k = 0; k < 5; k++) s += `<circle cx="${x + r(-7, 7)}" cy="${y + r(-6, 2)}" r="${r(4, 6)}" fill="${k % 2 ? '#2f6a22' : '#3f7f2c'}"/>`; }
      for (let i = 0; i < 12; i++) s += `<circle cx="${r(-28, 28)}" cy="${r(-28, 28)}" r="2.2" fill="#f0d79a"/>`;
      return s; },
    siumai() { let s = '<circle r="44" fill="#b98a4e"/><circle r="38" fill="#e8dcc0"/>';
      for (let i = 0; i < 4; i++) { const a = i * PI / 2 + .6, x = C(a) * 18, y = S(a) * 18; s += `<circle cx="${x}" cy="${y}" r="13" fill="#f2dc9a"/><circle cx="${x}" cy="${y}" r="9" fill="#f29b84"/><circle cx="${x}" cy="${y}" r="3.5" fill="#ff7a1a"/>`; }
      return s; },
    rolls() { let s = '';
      for (let i = 0; i < 5; i++) s += `<g transform="rotate(${-40 + i * 20})"><rect x="-34" y="${-20 + i * 9}" width="56" height="12" rx="6" fill="#d9952f"/><rect x="-34" y="${-20 + i * 9}" width="56" height="4" rx="2" fill="#f0c060"/></g>`;
      return s + '<circle cx="22" cy="22" r="11" fill="#fff"/><circle cx="22" cy="22" r="8" fill="#e24a2a"/>'; },
    charsiu() { let s = '';
      for (let i = 0; i < 8; i++) s += `<rect x="${-32 + i * 8}" y="-20" width="8" height="40" rx="2" fill="${i % 2 ? '#a3261e' : '#c23a26'}"/><rect x="${-32 + i * 8}" y="-20" width="8" height="5" fill="#5a0e0a"/>`;
      return s + '<path d="M-32 26h64" stroke="#4f9a3c" stroke-width="4"/>'; },
    belly() { let s = '';
      for (let i = 0; i < 9; i++) { const x = -34 + (i % 3) * 24, y = -30 + Math.floor(i / 3) * 22; s += `<rect x="${x}" y="${y}" width="20" height="18" rx="2" fill="#f2d7b0"/><rect x="${x}" y="${y}" width="20" height="6" rx="2" fill="#c48a3a"/><path d="M${x} ${y + 11}h20" stroke="#e5b98a" stroke-width="2"/>`; }
      return s; },
    noodles() { let s = '';
      for (let i = 0; i < 16; i++) s += `<path d="M${r(-34, -10)} ${r(-30, 30)}q15 ${r(-14, 14)} 30 0t30 0" fill="none" stroke="#e2b565" stroke-width="3.2"/>`;
      for (let i = 0; i < 10; i++) s += `<path d="M${r(-28, 28)} ${r(-28, 28)}l9 2" stroke="${i % 2 ? '#4f9a3c' : '#d6402a'}" stroke-width="3.5" stroke-linecap="round"/>`;
      return s; },
    pudding() { let s = '';
      for (let i = 0; i < 6; i++) { const a = i * PI / 3, x = C(a) * 20, y = S(a) * 20; s += `<rect x="${x - 10}" y="${y - 10}" width="20" height="20" rx="4" fill="#fbf6ea" stroke="#e8dfc8"/>`; }
      for (let i = 0; i < 20; i++) s += `<path d="M${r(-26, 26)} ${r(-26, 26)}l3 1" stroke="#c99a56" stroke-width="2"/>`;
      return s; },
    sesame() { let s = '';
      for (let i = 0; i < 5; i++) { const a = i * PI * 2 / 5, x = C(a) * 18, y = S(a) * 18; s += `<circle cx="${x}" cy="${y}" r="14" fill="#d99a3a"/><circle cx="${x - 4}" cy="${y - 4}" r="5" fill="#f2c060" opacity=".7"/>`;
        for (let k = 0; k < 16; k++) s += `<ellipse cx="${x + r(-10, 10)}" cy="${y + r(-10, 10)}" rx="1.3" ry=".7" fill="#fff4d6"/>`; }
      return s; },
    pancake() { let s = '';
      for (let i = 0; i < 3; i++) s += `<rect x="-30" y="${-26 + i * 18}" width="60" height="15" rx="7" fill="#f6dc8a" stroke="#e9c35a"/>`;
      for (let i = 0; i < 8; i++) s += `<rect x="${r(-30, 24)}" y="${r(-30, 26)}" width="6" height="6" rx="1" fill="#ff9a1a"/>`;
      return s + '<ellipse cx="14" cy="-30" rx="6" ry="3" fill="#3d8a3a"/>'; }
  };

  const defs = '<defs><radialGradient id="plate" cx=".38" cy=".32"><stop offset="0" stop-color="#fbf8f1"/><stop offset="1" stop-color="#e2d9c8"/></radialGradient><radialGradient id="gloss" cx=".35" cy=".3"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient><radialGradient id="dumpling" cx=".4" cy=".35"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#e6dac2"/></radialGradient><pattern id="crumb" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="#4a2a14"/></pattern></defs>';

  // A plated dish, top-down, centred in a -60..60 box
  function plate(kind, opts) {
    opts = opts || {};
    sd(kind);
    let speck = '';
    for (let j = 0; j < 18; j++) { const t = r(0, 6.283), d = r(46, 56); speck += `<circle cx="${C(t) * d}" cy="${S(t) * d}" r=".9" fill="#8a7462"/>`; }
    const body = (food[kind] || food.friedrice)();
    const shadow = opts.noShadow ? '' : '<ellipse cx="6" cy="7" rx="58" ry="58" fill="#3b1a12" opacity=".25"/>';
    return `<svg viewBox="-62 -62 124 124" aria-hidden="true">${defs}${shadow}<circle r="58" fill="url(#plate)" stroke="#5a3a2a" stroke-width="2.4"/>${speck}<g>${body}</g></svg>`;
  }

  // Loose ingredients that fly out of an opened dish
  const props = {
    chilli: '<path d="M-14 4q10 -16 26 -10q-4 4 -10 6q-8 2 -16 4z" fill="#c8150f"/><path d="M12 -6l5 -4" stroke="#3f7f2c" stroke-width="3" stroke-linecap="round"/>',
    anise: Array.from({ length: 8 }, (_, i) => `<ellipse cx="0" cy="-8" rx="3.6" ry="8" fill="#7a3a1a" transform="rotate(${i * 45})"/>`).join('') + '<circle r="3" fill="#4a1e0a"/>',
    garlic: '<path d="M0 -14q12 8 10 18q-4 8 -10 8q-6 0 -10 -8q-2 -10 10 -18z" fill="#f4efe2" stroke="#d8cfb8"/><path d="M0 -12v22" stroke="#d8cfb8"/>',
    lime: '<circle r="13" fill="#7ab83a"/><circle r="10.5" fill="#d8f08a"/>' + Array.from({ length: 8 }, (_, i) => `<path d="M0 0L${C(i * PI / 4) * 10} ${S(i * PI / 4) * 10}" stroke="#a8d050" stroke-width="1.2"/>`).join(''),
    ginger: '<path d="M-14 0q0 -10 8 -8q4 -8 10 -2q8 -4 10 4q2 8 -8 8h-12q-8 0 -8 -2z" fill="#e6c08a" stroke="#c49a5a"/>',
    spring: '<path d="M-16 6l30 -14" stroke="#4f9a3c" stroke-width="5" stroke-linecap="round"/><path d="M-16 6l10 -4" stroke="#e8f0cf" stroke-width="5" stroke-linecap="round"/>',
    pepper: Array.from({ length: 7 }, (_, i) => `<circle cx="${(i % 3) * 7 - 7}" cy="${Math.floor(i / 3) * 7 - 7}" r="3.2" fill="#8a2a1a"/>`).join(''),
    cashew: '<path d="M-10 -6q-4 12 6 14q8 1 10 -6q-6 2 -8 -2q-2 -4 -8 -6z" fill="#e8c88a" stroke="#c9a060"/>',
    bokchoy: '<ellipse rx="8" ry="16" fill="#5aa040"/><path d="M0 -14v26" stroke="#e8f4d8" stroke-width="4"/>',
    mint: '<ellipse cx="-5" rx="6" ry="10" fill="#3d9a4a" transform="rotate(-25)"/><ellipse cx="6" rx="6" ry="10" fill="#55b85a" transform="rotate(25)"/>',
    mango: '<rect x="-8" y="-8" width="16" height="16" rx="3" fill="#ffa41a"/><rect x="-8" y="-8" width="16" height="5" rx="2" fill="#ffc45a"/>',
    lychee: '<circle r="11" fill="#d9344a"/><circle r="11" fill="url(#gloss)"/>' + Array.from({ length: 10 }, (_, i) => `<circle cx="${C(i) * 6}" cy="${S(i * 1.7) * 6}" r="1" fill="#a01a2a"/>`).join('')
  };
  function prop(k) { return `<svg viewBox="-20 -20 40 40" aria-hidden="true">${defs}${props[k] || props.chilli}</svg>`; }

  // A cocktail on a dark bar with bokeh lights
  function cocktail(color, bg, type, w, h) {
    w = w || 300; h = h || 400; sd(color + type);
    let s = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="bg${color.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="#050203"/></linearGradient><linearGradient id="liq${color.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".95"/><stop offset="1" stop-color="${color}" stop-opacity=".7"/></linearGradient><radialGradient id="glow${color.slice(1)}"><stop offset="0" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#bg${color.slice(1)})"/>`;
    for (let i = 0; i < 14; i++) s += `<circle cx="${r(0, w)}" cy="${r(0, h * .55)}" r="${r(6, 26)}" fill="${rnd() > .5 ? color : '#ffd28a'}" opacity="${r(.08, .25)}"/>`;
    const cx = w / 2, base = h * .86;
    s += `<ellipse cx="${cx}" cy="${base - h * .25}" rx="${w * .42}" ry="${h * .3}" fill="url(#glow${color.slice(1)})"/>`;
    s += `<rect x="0" y="${base}" width="${w}" height="${h - base}" fill="#140a06"/><rect x="0" y="${base}" width="${w}" height="3" fill="#3a2414"/>`;
    const glassStroke = 'fill="#ffffff14" stroke="#ffffffaa" stroke-width="2.5"';
    if (type === 'coupe') {
      s += `<path d="M${cx - 70} ${base - 170}q70 90 140 0z" ${glassStroke}/><path d="M${cx - 62} ${base - 162}q62 76 124 0z" fill="url(#liq${color.slice(1)})"/><path d="M${cx} ${base - 128}v118" stroke="#ffffffaa" stroke-width="3"/><ellipse cx="${cx}" cy="${base - 6}" rx="40" ry="7" ${glassStroke}/>`;
      s += `<circle cx="${cx + 58}" cy="${base - 172}" r="22" fill="#ff9a1a"/><circle cx="${cx + 58}" cy="${base - 172}" r="17" fill="#ffc45a"/>`;
    } else if (type === 'rocks') {
      s += `<path d="M${cx - 62} ${base - 140}l8 136h108l8 -136z" ${glassStroke}/><path d="M${cx - 57} ${base - 100}l5 92h104l5 -92z" fill="url(#liq${color.slice(1)})"/>`;
      s += `<rect x="${cx - 32}" y="${base - 112}" width="46" height="46" rx="6" fill="#ffffff55" stroke="#ffffffaa" transform="rotate(-8 ${cx} ${base - 90})"/><path d="M${cx + 20} ${base - 150}q30 -6 40 10" stroke="#ff9a1a" stroke-width="10" fill="none" stroke-linecap="round"/>`;
    } else if (type === 'highball') {
      s += `<rect x="${cx - 42}" y="${base - 230}" width="84" height="226" rx="6" ${glassStroke}/><rect x="${cx - 37}" y="${base - 190}" width="74" height="182" rx="4" fill="url(#liq${color.slice(1)})"/>`;
      for (let i = 0; i < 12; i++) s += `<circle cx="${cx + r(-28, 28)}" cy="${base - r(20, 180)}" r="${r(1.5, 3.5)}" fill="#fff" opacity=".6"/>`;
      s += `<path d="M${cx + 14} ${base - 250}l-6 150" stroke="#f2f2f2" stroke-width="6"/><circle cx="${cx - 36}" cy="${base - 196}" r="22" fill="#ff7a1a"/><circle cx="${cx - 36}" cy="${base - 196}" r="17" fill="#ffb45a"/>`;
    } else if (type === 'wine') {
      s += `<path d="M${cx - 56} ${base - 230}q-8 110 56 120q64 -10 56 -120z" ${glassStroke}/><path d="M${cx - 52} ${base - 180}q-2 64 52 68q54 -4 52 -68z" fill="url(#liq${color.slice(1)})"/><path d="M${cx} ${base - 110}v100" stroke="#ffffffaa" stroke-width="3"/><ellipse cx="${cx}" cy="${base - 6}" rx="40" ry="7" ${glassStroke}/>`;
      s += `<circle cx="${cx - 18}" cy="${base - 160}" r="12" fill="#d9344a"/><circle cx="${cx + 16}" cy="${base - 150}" r="11" fill="#f4efe6"/>`;
    } else {
      s += `<path d="M${cx - 26} ${base - 270}q-6 130 26 150q32 -20 26 -150z" ${glassStroke}/><path d="M${cx - 22} ${base - 230}q-2 92 22 106q24 -14 22 -106z" fill="url(#liq${color.slice(1)})"/><path d="M${cx} ${base - 120}v110" stroke="#ffffffaa" stroke-width="3"/><ellipse cx="${cx}" cy="${base - 6}" rx="34" ry="6" ${glassStroke}/>`;
      for (let i = 0; i < 10; i++) s += `<circle cx="${cx + r(-14, 14)}" cy="${base - r(130, 220)}" r="1.8" fill="#fff" opacity=".7"/>`;
    }
    s += `<path d="M${cx - 30} ${base - 240}q-10 40 -4 90" stroke="#fff" stroke-opacity=".35" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    return s + '</svg>';
  }

  // Venue scenes for strips, nights and seat zones
  function scene(kind, c1, c2, w, h) {
    w = w || 300; h = h || 600; sd(kind + c1);
    const id = 'sc' + Math.floor(rnd() * 1e8);
    let s = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="#070304"/></linearGradient><radialGradient id="${id}g"><stop offset="0" stop-color="${c2}" stop-opacity=".7"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>${defs.slice(6, -7)}</defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`;
    for (let i = 0; i < 12; i++) s += `<circle cx="${r(0, w)}" cy="${r(0, h * .5)}" r="${r(4, 22)}" fill="${c2}" opacity="${r(.08, .3)}"/>`;
    s += `<ellipse cx="${w / 2}" cy="${h * .55}" rx="${w * .6}" ry="${h * .35}" fill="url(#${id}g)"/>`;
    const cx = w / 2, cy = h * .58, k = Math.min(w, h) / 300;
    if (kind === 'fire') {
      for (let i = 0; i < 9; i++) { const x = cx + r(-70, 70) * k, hh = r(120, 240) * k;
        s += `<path d="M${x - 30 * k} ${cy + 80 * k}q${-10 * k} ${-hh * .5} ${30 * k} ${-hh}q${40 * k} ${hh * .5} ${30 * k} ${hh}z" fill="${['#ff4a1a', '#ff8a1a', '#ffc02a'][i % 3]}" opacity=".75"/>`; }
      s += `<ellipse cx="${cx}" cy="${cy + 90 * k}" rx="${110 * k}" ry="${26 * k}" fill="#1a1a1a" stroke="#555" stroke-width="3"/>`;
    } else if (kind === 'tea') {
      s += `<g transform="translate(${cx} ${cy}) scale(${k})"><ellipse cx="0" cy="60" rx="120" ry="14" fill="#00000055"/><path d="M-60 -20q0 80 60 80q60 0 60 -80z" fill="#8a5a3a"/><rect x="-62" y="-30" width="124" height="14" rx="7" fill="#6a3a22"/><circle cx="0" cy="-36" r="9" fill="#6a3a22"/><path d="M58 0q40 -10 46 -40" stroke="#8a5a3a" stroke-width="10" fill="none"/><path d="M-60 0q-30 0 -30 30q0 10 20 10" stroke="#8a5a3a" stroke-width="8" fill="none"/>`;
      for (let i = 0; i < 3; i++) s += `<g transform="translate(${-90 + i * 90} 90)"><path d="M-18 0q0 22 18 22q18 0 18 -22z" fill="#f0e8d8"/><ellipse cx="0" cy="0" rx="18" ry="5" fill="#b8862a"/></g>`;
      s += '<path d="M100 -60q10 -20 0 -40q-10 -20 0 -40" stroke="#fff" stroke-opacity=".3" stroke-width="5" fill="none"/></g>';
    } else if (kind === 'glass') {
      s += `<g transform="translate(${cx} ${cy}) scale(${k})"><path d="M-50 -80q50 70 100 0z" fill="${c2}" opacity=".85" stroke="#fff" stroke-width="2.5"/><path d="M0 -38v110" stroke="#fff" stroke-width="3"/><ellipse cx="0" cy="74" rx="34" ry="6" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M30 -90q20 -30 40 -10" stroke="#ffcf5a" stroke-width="8" fill="none" stroke-linecap="round"/></g>`;
    } else if (kind === 'table') {
      s += `<g transform="translate(${cx} ${cy}) scale(${k})"><ellipse cx="0" cy="10" rx="130" ry="60" fill="#5a2a14"/><ellipse cx="0" cy="0" rx="130" ry="60" fill="#8a4a24"/><ellipse cx="0" cy="0" rx="70" ry="32" fill="#a35a2c" stroke="#6a3418" stroke-width="3"/>`;
      for (let i = 0; i < 6; i++) { const a = i * PI / 3; s += `<ellipse cx="${C(a) * 100}" cy="${S(a) * 44}" rx="20" ry="9" fill="#f0e8d8"/>`; }
      s += '</g>';
    } else if (kind === 'neon') {
      s += `<g transform="translate(${cx} ${cy}) scale(${k})"><circle cx="0" cy="-60" r="70" fill="none" stroke="${c2}" stroke-width="6" opacity=".9"/><circle cx="0" cy="-60" r="70" fill="none" stroke="${c2}" stroke-width="18" opacity=".2"/><path d="M-40 90q40 -50 80 0" fill="#000" opacity=".6"/><circle cx="0" cy="20" r="26" fill="#000" opacity=".6"/></g>`;
    } else if (kind === 'sun') {
      s += `<circle cx="${cx}" cy="${cy}" r="${60 * k}" fill="${c2}"/><rect x="0" y="${cy + 10 * k}" width="${w}" height="${h}" fill="#1a0a10" opacity=".85"/>`;
      for (let i = 0; i < 6; i++) s += `<rect x="${cx - (50 - i * 6) * k}" y="${cy + (20 + i * 12) * k}" width="${(100 - i * 12) * k}" height="${3 * k}" fill="${c2}" opacity=".5"/>`;
    } else {
      s += `<g transform="translate(${cx} ${cy}) scale(${k * 1.6})">${plate(kind, { noShadow: false }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</g>`;
    }
    return s + '</svg>';
  }

  window.Art = { plate, prop, cocktail, scene };
})();
