// Product labels: print MRP / MFG / EXP stickers (bakery slices, cakes, packed items) on a thermal label printer.
// Every field on the label is editable; products remember their price and shelf life so the expiry fills itself in.
import { api, can } from '/assets/staff.js';
import { esc, $, toast, rupees, paise, tabs, tableHtml, formModal, confirmBox, today } from '/admin/ui.js';
import { store } from '/assets/lib.js';
import { getSettings } from '/admin/app.js';

// [label width, label height, paper width, name]. Thermal rolls print a fixed-length slip per copy;
// each copy is its own page, so printers with an auto-cutter cut between slips.
const SIZES = {
  '80roll': [72, 78, 80, '3″ thermal roll (80 mm)'],
  '58roll': [48, 54, 58, '2″ thermal roll (58 mm)'],
  '50x50': [50, 50, 50, '50 × 50 mm label'], '50x38': [50, 38, 50, '50 × 38 mm label'], '58x40': [58, 40, 58, '58 × 40 mm label'],
  '75x50': [75, 50, 75, '75 × 50 mm label'], '100x50': [100, 50, 100, '100 × 50 mm label'],
};
const sizeOf = k => SIZES[k] || SIZES['80roll'];
const FORMATS = ['DD/MM/YYYY', 'DD-MM-YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD MMM YYYY'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtLabelDate(iso, f = 'DD/MM/YYYY') {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return f.replace('YYYY', y).replace('MMM', MON[+m - 1]).replace('MM', m).replace('DD', d);
}
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + (Number(n) || 0));
  return d.toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400e3);

// One label as HTML. Sizes are in mm so the preview and the printout match.
function labelHtml(L, d, cafe, zoom = 1) {
  const [w, h] = sizeOf(L.size);
  const s = Math.min(w, h * 1.1) / 50; // type scale relative to a 50 mm label
  const name = (L.brand_name || '').trim() || cafe.name || '';
  const dark = L.brand_style === 'dark' ? ' lb-dark' : '';
  const mark = L.logo_mark === 'pixberry' ? PIXBERRY_MARK : '';
  const useImage = L.logo_mark === 'image' && cafe.logo_url;
  const logo = L.show_logo ? (useImage
    ? `<div class="lb-logo${dark}"><img src="${esc(cafe.logo_url)}" alt=""></div>`
    : `<div class="lb-logo lb-logo-text${dark}">${mark}${name ? `<span>${esc(name)}</span>` : ''}</div>`) : '';
  return `<div class="lbl${L.font === 'classic' ? '' : ' lb-pix'}" style="${zoom === 1 ? '' : `zoom:${zoom};`}width:${w}mm;height:${h}mm;font-size:${(3.2 * s).toFixed(2)}mm">
    ${L.header ? `<div class="lb-head">${esc(L.header)}</div>` : ''}
    ${logo}
    ${L.show_name && name && L.show_logo && useImage ? `<div class="lb-cafe">${esc(name)}</div>` : ''}
    <div class="lb-rows">
      <div class="lb-r lb-item"><span>ITEM</span><b>${esc(d.name).toUpperCase()}</b></div>
      <div class="lb-r lb-price"><span>${esc(L.price_label)}</span><b>${d.price === '' ? '' : (Number(d.price) || 0).toFixed(2)}</b></div>
      <div class="lb-r"><span>${esc(L.mfg_label)}</span><em>${esc(fmtLabelDate(d.mfg, L.date_format))}</em></div>
      <div class="lb-r"><span>${esc(L.exp_label)}</span><em><b>${esc(fmtLabelDate(d.exp, L.date_format))}</b></em></div>
    </div>
    ${L.footer ? `<div class="lb-foot">${esc(L.footer)}</div>` : ''}
  </div>`;
}
// The Pixberry logo drawn in one colour, so it prints cleanly on a black-and-white thermal printer.
const PIXBERRY_MARK = `<svg class="lb-mark" viewBox="0 0 64 64" aria-hidden="true"><rect x="3" y="3" width="58" height="58" rx="13" fill="none" stroke="currentColor" stroke-width="4"/><g fill="currentColor" stroke-width="3" class="gap"><circle cx="24" cy="37" r="10.5"/><circle cx="40" cy="37" r="10.5"/><circle cx="32" cy="25" r="10.5"/></g><path d="M32 9c3 4 8 5 12 4-2 4-7 6-12 5" fill="currentColor"/></svg>`;
const LABEL_CSS = `
@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:block;src:url("${location.origin}/assets/fonts/inter-latin.woff2") format("woff2")}
.lbl,.lbl *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.lbl{box-sizing:border-box;background:#fff;color:#000;font-family:Calibri,"Segoe UI",Arial,sans-serif;padding:2.5mm 3mm;display:flex;flex-direction:column;overflow:hidden;line-height:1.15}
.lbl .lb-head{text-align:center;font-weight:700;font-size:1.05em;margin-bottom:1mm}
.lbl .lb-logo{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;margin:0 1mm 1mm}
.lbl .lb-logo img{max-width:100%;max-height:100%;object-fit:contain}
.lbl .lb-logo-text{border:.4mm solid #000;font-weight:800;font-size:1.35em;text-align:center;padding:1mm;letter-spacing:.03em}
.lbl .lb-dark{background:#000;color:#fff;border-color:#000;padding:1.5mm}
.lbl.lb-pix{font-family:"Inter",system-ui,sans-serif;letter-spacing:-.01em}
.lbl .lb-logo-text{gap:2mm}
.lbl .lb-mark{height:2.4em;width:2.4em;flex:none}
.lbl .lb-mark .gap{stroke:#fff}.lbl .lb-dark .lb-mark .gap{stroke:#000}
.lbl .lb-cafe{text-align:center;font-weight:700;font-size:.95em;margin-bottom:1mm}
.lbl .lb-rows{margin-top:auto}
.lbl .lb-r{display:grid;grid-template-columns:38% 1fr;align-items:baseline;gap:1mm}
.lbl .lb-r span{font-size:.95em;white-space:nowrap}
.lbl .lb-r b,.lbl .lb-r em{font-style:normal;text-align:right}
.lbl .lb-item b{text-align:left;font-size:1.05em;word-break:break-word}
.lbl .lb-price span{font-weight:700}
.lbl .lb-price b{font-size:1.35em}
.lbl .lb-foot{text-align:center;font-size:.75em;margin-top:.8mm}`;

const prevZoom = L => +(Math.min(1.6, 80 / sizeOf(L.size)[0])).toFixed(2);

function printLabels(L, d, cafe, copies) {
  const [w, h, paper] = sizeOf(L.size);
  const one = labelHtml(L, d, cafe);
  const win = window.open('', '_blank', 'width=420,height=520');
  if (!win) return toast('Allow pop-ups to print labels', 'bad');
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Labels · ${esc(d.name)}</title><style>
    @page{size:${paper}mm ${h}mm;margin:0}html,body{margin:0;padding:0;background:#fff}.pg{width:${paper}mm;height:${h}mm;display:flex;justify-content:center;overflow:hidden}
    .pg{page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}
    ${LABEL_CSS}</style></head><body>${Array.from({ length: copies }, () => `<div class="pg">${one}</div>`).join('')}
    <script>window.onload=()=>{const imgs=[...document.images].map(i=>i.complete?0:new Promise(r=>{i.onload=i.onerror=r}));Promise.all([document.fonts.ready,...imgs]).then(()=>{window.focus();window.print();setTimeout(()=>window.close(),500)})}<\/script></body></html>`);
  win.document.close();
}

export async function render(el) {
  const settings = await getSettings(true);
  const cafe = settings.cafe || {};
  let L = settings.labels;
  const canEdit = can('menu.manage') || can('settings.manage');
  const menu = await api('GET', '/items').catch(() => []);
  const last = store.get('pb.label.last', null);
  const draft = { name: 'Pineapple Bliss Slice', price: '140', mfg: today(), days: 3, copies: 1, ...(last || {}) };
  draft.mfg = today(); // a new day's batch by default
  draft.exp = addDays(draft.mfg, draft.days);

  async function saveLayout(next) {
    const r = await api('PUT', '/settings/labels', { value: next });
    L = r.value; toast('Saved', 'ok');
  }

  el.innerHTML = `<style>${LABEL_CSS}
    .lb-wrap{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;align-items:start}
    @media(max-width:860px){.lb-wrap{grid-template-columns:1fr}}
    .lb-stage{background:repeating-conic-gradient(var(--surface-2) 0 25%,var(--surface) 0 50%) 0 0/16px 16px;border:1px solid var(--border);border-radius:var(--radius);padding:24px;display:flex;justify-content:center;align-items:center;min-width:300px}
    .lb-stage .lbl{box-shadow:0 2px 10px rgba(0,0,0,.18);border-radius:1.5mm}
  </style><div id="lt" class="tabs"></div><div id="lc"></div>`;
  let cur = 'make';
  const show = t => { cur = t; tabs($('#lt'), [['make', '🖨 Print labels'], ['products', '📦 Label products'], ...(canEdit ? [['layout', '🎨 Label layout']] : [])], cur, show); ({ make, products, layout })[t](); };

  // ---------- Print ----------
  function make() {
    const c = $('#lc');
    const opts = [...L.products.map(p => `<option value="p:${esc(p.id)}">${esc(p.name)} · ${p.shelf_days}d</option>`),
      ...menu.filter(m => !L.products.some(p => p.item_id === m.id)).map(m => `<option value="m:${m.id}">${esc(m.name)} (menu)</option>`)].join('');
    c.innerHTML = `<div class="lb-wrap"><div class="card">
      <div class="field"><label>Pick a product</label><select id="lpick"><option value="">— type your own below —</option>${opts}</select></div>
      <div class="grid g2">
        <div class="field"><label>Item name</label><input id="lname" value="${esc(draft.name)}" maxlength="60"></div>
        <div class="field"><label>${esc(L.price_label || 'MRP')} (₹)</label><input id="lprice" type="number" min="0" step="0.01" value="${esc(draft.price)}"></div>
      </div>
      <div class="grid g3">
        <div class="field"><label>Manufactured</label><input id="lmfg" type="date" value="${draft.mfg}"></div>
        <div class="field"><label>Shelf life (days)</label><input id="ldays" type="number" min="0" max="3650" value="${draft.days}"></div>
        <div class="field"><label>Expires</label><input id="lexp" type="date" value="${draft.exp}"></div>
      </div>
      <div class="hint" style="margin:-6px 0 12px">Change the shelf life and the expiry date updates, or set the expiry date yourself.</div>
      <div class="row">
        <div class="field" style="width:110px;margin:0"><label>Copies</label><input id="lcopies" type="number" min="1" max="500" value="${draft.copies}"></div>
        <span class="grow"></span>
        ${canEdit ? '<button class="btn" id="lsave">💾 Save as product</button>' : ''}
        <button class="btn primary lg" id="lprint">🖨 Print</button>
      </div>
      <p class="hint">Printing on: <b>${esc(sizeOf(L.size)[3])}</b>. In the print dialog choose your thermal printer, paper ${sizeOf(L.size)[2]} × ${sizeOf(L.size)[1]} mm (or the printer's roll / receipt size), margins none, scale 100%.${canEdit ? ' Change the size under <b>Label layout</b>.' : ''}</p>
    </div><div class="lb-stage" id="lprev"></div></div>`;
    const v = id => $(`#${id}`).value;
    const sync = () => {
      Object.assign(draft, { name: v('lname'), price: v('lprice'), mfg: v('lmfg') || today(), days: +v('ldays') || 0, exp: v('lexp'), copies: Math.max(1, Math.min(500, +v('lcopies') || 1)) });
      $('#lprev').innerHTML = labelHtml(L, draft, cafe, prevZoom(L));
    };
    c.onclick = null; c.onchange = null;
    c.oninput = e => {
      if (e.target.id === 'lmfg' || e.target.id === 'ldays') $('#lexp').value = addDays(v('lmfg') || today(), v('ldays'));
      if (e.target.id === 'lexp' && v('lexp')) $('#ldays').value = Math.max(0, daysBetween(v('lmfg'), v('lexp')));
      sync();
    };
    $('#lpick').onchange = e => {
      const [k, id] = e.target.value.split(':');
      const p = k === 'p' ? L.products.find(x => x.id === id) : k === 'm' ? menu.find(x => String(x.id) === id) : null;
      if (!p) return;
      $('#lname').value = p.name; $('#lprice').value = rupees(p.price);
      if (k === 'p') $('#ldays').value = p.shelf_days;
      $('#lexp').value = addDays(v('lmfg') || today(), v('ldays'));
      sync();
    };
    $('#lprint').onclick = () => {
      sync();
      if (!draft.name.trim()) return toast('Enter the item name', 'bad');
      if (draft.exp && draft.exp < draft.mfg) return toast('Expiry is before the manufacture date', 'bad');
      store.set('pb.label.last', { name: draft.name, price: draft.price, days: draft.days, copies: draft.copies });
      printLabels(L, draft, cafe, draft.copies);
    };
    $('#lsave')?.addEventListener('click', async () => {
      sync();
      if (!draft.name.trim()) return toast('Enter the item name', 'bad');
      const ex = L.products.find(p => p.name.toLowerCase() === draft.name.trim().toLowerCase());
      const row = { id: ex?.id, name: draft.name.trim(), price: paise(draft.price) || 0, shelf_days: draft.days, item_id: ex?.item_id ?? menu.find(m => m.name.toLowerCase() === draft.name.trim().toLowerCase())?.id ?? null };
      const products = ex ? L.products.map(p => (p === ex ? row : p)) : [...L.products, row];
      try { await saveLayout({ ...L, products }); make(); } catch (err) { toast(err.message, 'bad'); }
    });
    sync();
  }

  // ---------- Products (name, price, shelf life) ----------
  function products() {
    const c = $('#lc');
    const defs = [
      { name: 'name', label: 'Item name', required: true },
      { name: 'price', label: `${L.price_label || 'MRP'} (₹)`, type: 'money' },
      { name: 'shelf_days', label: 'Shelf life (days)', type: 'number' },
      { name: 'item_id', label: 'Linked menu item', type: 'select', options: [['', '— none —'], ...menu.map(m => [m.id, m.name])] },
    ];
    const edit = p => formModal({
      title: p ? 'Edit label product' : 'New label product', defs, values: p || { shelf_days: 3 },
      submit: async val => {
        const row = { ...p, ...val, item_id: val.item_id || null };
        await saveLayout({ ...L, products: p ? L.products.map(x => (x.id === p.id ? row : x)) : [...L.products, row] });
        products();
      },
    });
    c.innerHTML = `<div class="toolbar">${canEdit ? '<button class="btn primary" id="padd">＋ Add product</button><button class="btn" id="pimp">Add all menu items</button>' : ''}<span class="grow"></span><span class="faint">Saved products fill in the name, price and expiry on the Print tab.</span></div>` +
      tableHtml([
        { label: 'Item', render: p => `<b>${esc(p.name)}</b>` },
        { label: L.price_label || 'MRP', render: p => `₹${esc(rupees(p.price))}` },
        { label: 'Shelf life', render: p => `${p.shelf_days} day${p.shelf_days === 1 ? '' : 's'}` },
        { label: 'Menu item', render: p => esc(menu.find(m => m.id === p.item_id)?.name || '') },
        { label: '', render: p => `<button class="btn sm" data-print="${esc(p.id)}">🖨</button>${canEdit ? ` <button class="btn sm" data-edit="${esc(p.id)}">Edit</button> <button class="btn sm danger" data-del="${esc(p.id)}">Delete</button>` : ''}` },
      ], L.products, { empty: 'No label products yet. Add one, or save one from the Print tab.' });
    c.oninput = c.onchange = null;
    $('#padd')?.addEventListener('click', () => edit(null));
    $('#pimp')?.addEventListener('click', async () => {
      const add = menu.filter(m => !L.products.some(p => p.item_id === m.id)).map(m => ({ name: m.name, price: m.price, shelf_days: 3, item_id: m.id }));
      if (!add.length) return toast('All menu items are already here');
      if (!(await confirmBox('Add menu items?', `Adds ${add.length} menu items with a 3-day shelf life. You can edit each one after.`, { danger: false, label: 'Add' }))) return;
      try { await saveLayout({ ...L, products: [...L.products, ...add] }); products(); } catch (err) { toast(err.message, 'bad'); }
    });
    c.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const p = L.products.find(x => x.id === (b.dataset.edit || b.dataset.del || b.dataset.print));
      if (!p) return;
      if (b.dataset.edit) edit(p);
      if (b.dataset.del && await confirmBox('Delete product?', `Remove “${p.name}” from label products?`, { label: 'Delete' })) {
        await saveLayout({ ...L, products: L.products.filter(x => x !== p) }); products();
      }
      if (b.dataset.print) {
        Object.assign(draft, { name: p.name, price: rupees(p.price), days: p.shelf_days, mfg: today(), exp: addDays(today(), p.shelf_days) });
        show('make');
      }
    };
  }

  // ---------- Layout ----------
  function layout() {
    const c = $('#lc');
    const f = (id, label, val, extra = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" value="${esc(val)}" ${extra}></div>`;
    c.innerHTML = `<div class="lb-wrap"><div class="card">
      <div class="grid g2">
        ${f('yhead', 'Header text (top of label)', L.header, 'maxlength="60"')}
        <div class="field"><label for="ysize">Printer / paper</label><select id="ysize">${Object.entries(SIZES).map(([k, v]) => `<option ${k === L.size ? 'selected' : ''} value="${k}">${v[3]}</option>`).join('')}</select></div>
      </div>
      <div class="grid g3">${f('yprice', 'Price caption', L.price_label, 'maxlength="20"')}${f('ymfg', 'Made-on caption', L.mfg_label, 'maxlength="20"')}${f('yexp', 'Expiry caption', L.exp_label, 'maxlength="20"')}</div>
      <div class="grid g2">
        <div class="field"><label for="yfmt">Date format</label><select id="yfmt">${FORMATS.map(x => `<option ${x === L.date_format ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        ${f('yfoot', 'Footer (optional, e.g. FSSAI no. or “Keep refrigerated”)', L.footer, 'maxlength="120"')}
      </div>
      <div class="grid g2">
        ${f('ybrand', 'Café name on the label', L.brand_name || '', `maxlength="60" placeholder="${esc(cafe.name || '')}"`)}
        <div class="field"><label>Name box colours</label><div class="row" style="min-height:36px">
          <label class="check"><input type="radio" name="ystyle" value="light" ${L.brand_style !== 'dark' ? 'checked' : ''}>Black on white</label>
          <label class="check"><input type="radio" name="ystyle" value="dark" ${L.brand_style === 'dark' ? 'checked' : ''}>White on black</label>
        </div></div>
      </div>
      <p class="hint" style="margin-top:-6px">Leave the name blank to use the café name from Settings. White on black needs <b>Background graphics</b> ticked in the print dialog (Chrome usually keeps it on for these labels).</p>
      <div class="grid g2">
        <div class="field"><label for="ymark">Logo</label><select id="ymark">
          <option value="pixberry" ${L.logo_mark === 'pixberry' ? 'selected' : ''}>Pixberry logo + name</option>
          <option value="none" ${L.logo_mark === 'none' ? 'selected' : ''}>Name only</option>
          <option value="image" ${L.logo_mark === 'image' ? 'selected' : ''}>Logo image from Settings${cafe.logo_url ? '' : ' (none set)'}</option>
        </select></div>
        <div class="field"><label for="yfont">Font</label><select id="yfont">
          <option value="pixberry" ${L.font !== 'classic' ? 'selected' : ''}>Pixberry (Inter)</option>
          <option value="classic" ${L.font === 'classic' ? 'selected' : ''}>Classic (Calibri, like a till slip)</option>
        </select></div>
      </div>
      <label class="check"><input type="checkbox" id="ylogo" ${L.show_logo ? 'checked' : ''}>Show the logo / name box</label>
      <label class="check"><input type="checkbox" id="yname" ${L.show_name ? 'checked' : ''}>Print café name under the logo</label>
      <div class="row" style="margin-top:16px"><span class="grow"></span><button class="btn primary" id="ysave">Save layout</button></div>
    </div><div class="lb-stage" id="yprev"></div></div>`;
    const read = () => ({ ...L, header: $('#yhead').value, size: $('#ysize').value, price_label: $('#yprice').value, mfg_label: $('#ymfg').value, exp_label: $('#yexp').value, date_format: $('#yfmt').value, footer: $('#yfoot').value, show_logo: $('#ylogo').checked, brand_name: $('#ybrand').value, brand_style: $('input[name=ystyle]:checked').value, logo_mark: $('#ymark').value, font: $('#yfont').value, show_name: $('#yname').checked });
    const prev = () => { $('#yprev').innerHTML = labelHtml(read(), draft, cafe, prevZoom(read())); };
    c.oninput = c.onchange = prev;
    c.onclick = null;
    $('#ysave').onclick = async () => { try { await saveLayout(read()); } catch (err) { toast(err.message, 'bad'); } };
    prev();
  }

  show('make');
}
