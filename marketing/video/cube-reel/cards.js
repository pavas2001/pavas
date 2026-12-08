// Renders the Malayalam captions (transparent 1080x1920 PNGs) and the end card with Chromium,
// which shapes Malayalam script correctly.   node cards.js spec.json outdir
const { chromium } = require('playwright');
const fs = require('fs');
const [spec, out] = [JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), process.argv[3]];
const LOGO = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#fff"/><path d="M21 47V31c0-6 4-10 10-10h13" fill="none" stroke="#2556e0" stroke-width="10" stroke-linecap="round"/></svg>`;
const base = `*{margin:0;box-sizing:border-box}body{width:1080px;height:1920px;font-family:"Noto Sans Malayalam","Inter",sans-serif;background:transparent}`;
const cap = (c) => `<style>${base}
  .w{position:absolute;left:60px;right:60px;top:190px;display:flex;flex-direction:column;align-items:center;gap:14px}
  .tag{font:800 26px Inter,sans-serif;letter-spacing:.12em;color:#93abf7;background:rgba(11,22,48,.78);padding:9px 18px;border-radius:999px}
  .t{color:#fff;font-weight:800;font-size:${c.size || 60}px;line-height:1.45;text-align:center;padding:18px 34px 22px;border-radius:26px;
     background:rgba(11,22,48,.8);box-shadow:0 20px 60px rgba(0,0,0,.45);text-shadow:0 2px 8px rgba(0,0,0,.4)}
  .t b{color:${c.accent || '#93abf7'}}</style>
  <div class="w">${c.tag ? `<div class="tag">${c.tag}</div>` : ''}<div class="t">${c.text}</div></div>`;
const end = `<style>${base}body{background:radial-gradient(900px 700px at 80% 0%,#2a4fc4 0%,transparent 60%),radial-gradient(800px 600px at 0% 100%,#1b3b9e 0%,transparent 60%),#0b1630;color:#fff}
  .w{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 70px;gap:34px}
  h1{font:900 132px Inter,sans-serif;letter-spacing:-.04em;margin-top:18px}h1 b{color:#93abf7}
  .s{font-size:58px;font-weight:700;color:#c4d2f7;line-height:1.5}
  .p{font-size:46px;color:#c4d2f7;line-height:1.6}
  .cta{margin-top:26px;background:#fff;color:#0e1a33;border-radius:24px;padding:34px 54px;font-size:56px;font-weight:800;line-height:1.5}
  .cta span{display:block;font:900 74px Inter,sans-serif;letter-spacing:-.01em}
  .u{font:700 46px Inter,sans-serif;color:#93abf7;margin-top:8px}</style>
  <div class="w">${LOGO(210)}<h1>PIXBN <b>Plus</b></h1>
  <div class="s">Pixberry Smart Table Cube</div>
  <div class="p">ഒറ്റ ടച്ചിൽ വെയിറ്ററെ വിളിക്കാം, ബിൽ ചോദിക്കാം.<br>കാത്തിരിപ്പില്ലാത്ത കഫേ.</div>
  <div class="cta">ഫ്രീ ഡെമോയ്ക്ക് വിളിക്കൂ<span>+91 92076 08672</span></div><div class="u">pixberry.in</div></div>`;
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  for (const [i, c] of spec.captions.entries()) {
    await p.setContent(cap(c)); await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: `${out}/cap${i}.png`, omitBackground: true });
  }
  await p.setContent(end); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: `${out}/end.png` });
  await b.close();
})();
