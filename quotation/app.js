/* Signbay Quotation Maker
 * Everything runs in the browser. Quotations are saved in this browser (IndexedDB).
 * Use "Backup" in the Settings section to move them to another computer.
 */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const PT = 4 / 3; // CSS px per pt
const CE = (() => { const d = document.createElement('div'); d.contentEditable = 'plaintext-only'; return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true'; })();

/* ---------------------------------------------------------------- hosted on claude.ai? */
// When this page runs as a claude.ai artifact, quotations are kept in the artifact's private
// database (per signed-in person), images in its asset store and PDFs are offered as downloads.
const HOSTED = typeof window.claude?.use === 'function';
const CAP = {};
async function useCap(name) {
  if (!HOSTED) return null;
  try { return await Promise.race([window.claude.use(name), new Promise((r) => setTimeout(() => r(null), 10000))]); } catch { return null; }
}
// Files referenced from code (inlined as data: URIs by the single-file build)
const assetUrl = (p) => (window.__ASSETS && window.__ASSETS[p]) || p;

/* ---------------------------------------------------------------- storage */
const DB = {
  db: null,
  remote: null,
  mem: { quotes: new Map(), meta: new Map() },
  chain: Promise.resolve(),
  async open() {
    if (HOSTED) {
      const [db, user] = await Promise.all([useCap('db'), useCap('user')]);
      CAP.assets = await useCap('assets');
      CAP.downloads = await useCap('downloads');
      if (db && user) {
        try {
          const me = await user.id();
          const base = db.doc(`data/users/${me}`);
          this.remote = { quotes: base.collection('quotes'), meta: base.collection('meta') };
          return;
        } catch (e) { console.warn('Shared storage unavailable', e); }
      }
    }
    try {
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('signbay-quotation', 1);
        r.onupgradeneeded = () => {
          r.result.createObjectStore('quotes', { keyPath: 'id' });
          r.result.createObjectStore('meta', { keyPath: 'key' });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    } catch (e) {
      console.warn('IndexedDB not available, using memory only', e);
      this.db = null;
      setTimeout(() => notify('This browser is not letting the app save. Your work will be lost when the page closes. Use Export to keep a copy.', true), 500);
    }
  },
  // one write at a time
  queue(fn) { const p = this.chain.then(fn, fn); this.chain = p.catch(() => {}); return p; },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  },
  async all(store) {
    if (this.remote) { const s = await this.remote[store].limit(1000).get(); return s.docs.map((d) => d.data()); }
    return this.db ? this.tx(store, 'readonly', (s) => s.getAll()) : [...this.mem[store].values()];
  },
  async get(store, key) {
    if (this.remote) { const d = await this.remote[store].doc(key).get(); return d.exists ? d.data() : undefined; }
    return this.db ? this.tx(store, 'readonly', (s) => s.get(key)) : this.mem[store].get(key);
  },
  async put(store, val) {
    if (this.remote) return this.queue(() => this.remote[store].doc(val.id ?? val.key).set(clone(val)));
    if (this.db) return this.tx(store, 'readwrite', (s) => s.put(val));
    this.mem[store].set(val.id ?? val.key, clone(val));
  },
  async del(store, key) {
    if (this.remote) return this.queue(() => this.remote[store].doc(key).delete());
    if (this.db) return this.tx(store, 'readwrite', (s) => s.delete(key));
    this.mem[store].delete(key);
  },
};

/* ---------------------------------------------------------------- in-page messages (no alert/confirm) */
function notify(msg, sticky) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  t.onclick = () => t.remove();
  box.append(t);
  if (!sticky) setTimeout(() => t.remove(), 4000);
}
function ask(msg, yes = 'Delete', danger = true) {
  return new Promise((res) => {
    const bg = el(`<div class="modal-bg"><div class="modal" style="width:min(420px,100%)"><div class="body" style="padding:18px"><p style="margin:0 0 16px;font-size:15px"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-a="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes"></button></div></div></div></div>`);
    $('p', bg).textContent = msg; $('[data-a=yes]', bg).textContent = yes;
    bg.addEventListener('click', (ev) => { const a = ev.target.dataset.a; if (ev.target === bg || a) { bg.remove(); res(a === 'yes'); } });
    document.body.append(bg); $('[data-a=yes]', bg).focus();
  });
}

/* ---------------------------------------------------------------- defaults */
// Wording used for new quotations. "Save as default" in Settings replaces it.
function originalTemplate() {
  return {
    pagePrefix: 'Page | ',
    show: { cover: true, intro: true, estimate: true, mockup: true, thanks: true },
    cover: {
      dateLabel: 'Date', noLabel: 'Quot N.o', quoteFor: 'Quotation For',
      badge1: 'Quality', badge2: 'On Time', badge3: 'Reliable',
      tag1: 'Crafting Impressions.', tag2: 'Building Brands.',
      tag3: 'Premium Signage Solutions', tag4: 'that Speak for your brand.',
    },
    intro: {
      title: 'Introduction',
      lead: 'Signbay is pleased to submit a proposal to **{client}** for the projects mentioned below',
      projTitle: 'Proposed Projects',
      aboutTitle: 'About Us',
      about: 'Signbay, leading signage and design firm in calicut\nand Wayanad, with over **39 Years** of experience\nin Supplying and Manufacturing various Kinds of Signage.',
      confidential: 'Confidential',
    },
    est: {
      title: 'Estimate', dateLabel: 'Date : ',
      hNo: '#', hDesc: 'ITEM DESCRIPTION', hQty: 'QUANTITY', hRate: 'RATE', hAmt: 'AMOUNT',
      note: 'ScuffHolding & Goods Not Included-',
      warrantyTitle: 'WARRANTY & DETAILS',
      warranty: ['Led Have 3 Year Warranty', 'SMPS Have 2 Year Warranty', 'UV Print Have 3 Year Colour Fading Warrenty'],
      subLabel: 'SUB TOTAL', discLabel: 'DISCOUNT', gstLabel: 'GST', totalLabel: 'TOTAL AMOUNT',
      gstNote: 'GST Not Included',
      termsTitle: 'TERMS & CONDITIONS',
      terms: [
        'This estimate is Valid For 15 days from the date above.',
        'Payment terms: 50% Advance, Balance on Completion',
        'Taxes and Transportation extra unless specified.',
        'Repair Service: If the customer requests repair or service, the service will be completed within 5–10 working days, depending on the nature of the repair and availability of required materials.',
        'If any scaffolding or similar arrangements are needed during service, the cost will be borne by the client.\nwe appreciate your business!',
      ],
      footLeft: 'Confidential', footThanks: 'Thank you for choosing ', footBrand: 'Signbay.',
      rowHeight: 76, currency: '',
    },
    mock: {
      title: 'MOCKUP', subtitle: 'VISUALIZING THE IMPACT',
      desc: 'Our mockups give you a clear preview of how the signage will look in real-world\nenvironments, ensuring perfect alignment with your brand and space.',
      f1a: 'Quality Signage.', f1b: 'Stronger', f1c: ' Impressions.',
      disclaimer: 'These mockups are for presentation purpose only.\nFinal output may vary based on site conditions.',
    },
    thanks: {
      big: 'THANKS', small: 'FOR THE BUSINESS!',
      phone: '+91 9207 608 672', email: 'signbayind@gmail.com', address: '1st Floor, Sony Complex, Kalpetta',
    },
  };
}
const PER_QUOTE = ['id', 'quoteNo', 'date', 'client', 'items', 'projects', 'images', 'discount', 'gstMode', 'gstRate', 'created', 'updated'];
const blankItem = () => ({ name: '', note: '', sub: '', qty: 1, unit: 'Set', rate: 0, amount: '' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function sampleQuote(tpl) {
  return {
    ...clone(tpl),
    id: uid(), quoteNo: '700610', date: '2026-11-10', client: 'GROUND ZERO',
    items: [
      { name: 'Acrylic Led Letter', note: '(Front & Side Are Acrylic)', sub: '(GROUND ZERO)', qty: 1, unit: 'Set', rate: 42000, amount: '' },
      { name: 'Acrylic Led Letter With Metal Frame', note: '', sub: '(GAMING LOUNGE) (Front & Side Are Acrylic)', qty: 1, unit: 'Set', rate: 13400, amount: '' },
    ],
    projects: ['ACRYLIC LETTER'],
    images: [
      { src: 'assets/sample/mockup-1.jpg', w: 1473, h: 470, size: 100, caption: '' },
      { src: 'assets/sample/mockup-2.jpg', w: 1483, h: 403, size: 100, caption: '' },
    ],
    discount: 0, gstMode: 'excluded', gstRate: 18,
    created: Date.now(), updated: Date.now(),
  };
}

/* ---------------------------------------------------------------- state */
let Q = null;          // current quotation
let TPL = null;        // default wording for new quotations
let zoom = null;       // null = fit to width
let dirty = false;

function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) {
  const ks = p.split('.'); const last = ks.pop();
  const t = ks.reduce((a, k) => (a[k] ??= {}), o);
  t[last] = v;
}
// Fill in any wording missing from older saved quotes
function upgrade(q) {
  const base = originalTemplate();
  for (const k of Object.keys(base)) {
    if (typeof base[k] === 'object' && !Array.isArray(base[k])) q[k] = { ...base[k], ...(q[k] || {}) };
    else if (q[k] === undefined) q[k] = base[k];
  }
  q.items ||= []; q.projects ||= []; q.images ||= [];
  q.discount ??= 0; q.gstMode ||= 'excluded'; q.gstRate ??= 18;
  return q;
}

/* ---------------------------------------------------------------- numbers */
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const fmt = (n) => (Q.est.currency ? Q.est.currency + ' ' : '') + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const pad2 = (n) => String(n).padStart(2, '0');
function itemAmount(it) {
  if (String(it.amount ?? '').trim() !== '') return num(it.amount);
  const qty = String(it.qty ?? '').trim() === '' ? 1 : num(it.qty);
  return qty * num(it.rate);
}
function totals(q = Q) {
  const sub = q.items.reduce((s, it) => s + itemAmount(it), 0);
  const disc = num(q.discount);
  const taxable = sub - disc;
  const gst = q.gstMode === 'add' ? Math.round(taxable * num(q.gstRate)) / 100 : 0;
  return { sub, disc, taxable, gst, total: taxable + gst };
}
const qtyText = (it) => [String(it.qty ?? '').trim(), it.unit || ''].filter(Boolean).join(' ');

// **bold** → bold (accent colour on request), {client} → client name
function md(text, accent) {
  let s = esc(String(text ?? '').replaceAll('{client}', Q.client || ''));
  s = s.replace(/\*\*(.+?)\*\*/gs, (_, x) => `<b class="${accent ? 'acc' : 'bold'}">${x}</b>`);
  return s;
}

/* ---------------------------------------------------------------- preview: pages */
// e(): an inline-editable text element bound to a field path
function e(path, cls, style = '', tag = 'div') {
  return `<${tag} class="${cls}" data-f="${path}" data-edit contenteditable="${CE}" spellcheck="false" style="${style}">${esc(getPath(Q, path))}</${tag}>`;
}
function pageLabel(n) { return `<div class="a pagelabel" data-f="pagePrefix">${esc(Q.pagePrefix)}${pad2(n)}</div>`; }

function coverHTML() {
  const c = 'cover';
  return `<div class="page p-cover">
    <div class="a meta" style="left:53pt;top:123.6pt"><span class="lab" data-f="${c}.dateLabel" data-edit contenteditable="${CE}">${esc(Q.cover.dateLabel)}</span>:<span data-f="date">${esc(fmtDate(Q.date))}</span></div>
    <div class="a meta" style="left:53pt;top:147.7pt"><span class="lab" data-f="${c}.noLabel" data-edit contenteditable="${CE}">${esc(Q.cover.noLabel)}</span>:<span data-f="quoteNo" data-edit contenteditable="${CE}">${esc(Q.quoteNo)}</span></div>
    ${e(c + '.badge1', 'a badge', 'top:144.3pt')}
    ${e(c + '.badge2', 'a badge', 'top:228.5pt')}
    ${e(c + '.badge3', 'a badge', 'top:314.1pt')}
    ${e(c + '.quoteFor', 'a qfor')}
    ${e('client', 'a client fit')}
    ${e(c + '.tag1', 'a tag big', 'top:720.1pt')}
    ${e(c + '.tag2', 'a tag big', 'top:736.6pt;color:#f29114')}
    ${e(c + '.tag3', 'a tag small', 'top:758.7pt')}
    ${e(c + '.tag4', 'a tag small', 'top:774.3pt')}
  </div>`;
}

function introHTML(n) {
  const P = Q.projects;
  // Up to 3 projects look like the original; more get smaller, and over 6 go into two columns
  const cols = P.length > 6 ? 2 : 1;
  const rows = Math.ceil(P.length / cols);
  const rowH = P.length <= 3 ? 48 : Math.min(44, 148 / rows);
  const badge = P.length <= 3 ? 36 : rowH * 0.78;
  const font = P.length <= 3 ? 16.4 : Math.min(15, rowH * 0.48);
  const projs = P.map((p, i) => `<div class="proj" style="height:${rowH}pt;margin:0;gap:${badge * 0.4}pt">
      <div class="n" style="width:${badge}pt;height:${badge}pt;font-size:${badge * 0.6}pt">${pad2(i + 1)}</div>
      <div class="t" data-f="projects.${i}" data-edit contenteditable="${CE}" style="font-size:${font}pt">${esc(p)}</div></div>`).join('');
  const projStyle = `top:${458 - (rowH - 36) / 2}pt;${cols === 2 ? 'width:330pt;display:grid;grid-template-columns:1fr 1fr;grid-auto-flow:column;grid-template-rows:repeat(' + rows + ',auto);column-gap:10pt' : ''}`;
  return `<div class="page p-intro">
    ${pageLabel(n)}
    ${e('intro.title', 'a title')}
    <div class="a lead" data-f="intro.lead">${md(Q.intro.lead)}</div>
    ${e('intro.projTitle', 'a ptitle')}
    <div class="a projects" style="${projStyle}">${projs}</div>
    ${e('intro.aboutTitle', 'a about-t')}
    <div class="a about" data-f="intro.about">${md(Q.intro.about, true)}</div>
    ${e('intro.confidential', 'a conf', 'left:85.5pt;top:790.2pt')}
  </div>`;
}

const calIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="#f1920e" stroke-width="1.6"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7.5 14h1M11.5 14h1M15.5 14h1M7.5 17.5h1M11.5 17.5h1" stroke-linecap="round"/></svg>`;
function estPageHTML() {
  return `<div class="page p-est">
    ${e('est.title', 'a title')}
    <div class="title-bar"></div>
    <div class="a date">${calIcon}<span><span data-f="est.dateLabel" data-edit contenteditable="${CE}">${esc(Q.est.dateLabel)}</span><span data-f="date">${esc(fmtDate(Q.date))}</span></span></div>
    <div class="body"></div>
    ${e('est.footLeft', 'a foot-l')}
    <div class="a foot-r"><span data-f="est.footThanks" data-edit contenteditable="${CE}">${esc(Q.est.footThanks)}</span><b data-f="est.footBrand" data-edit contenteditable="${CE}">${esc(Q.est.footBrand)}</b></div>
  </div>`;
}
function tableHTML() {
  const E = Q.est;
  return `<table class="est" style="--rowh:${num(E.rowHeight) || 76}pt">
    <colgroup><col style="width:236pt"><col style="width:82pt"><col style="width:92pt"><col></colgroup>
    <thead><tr>
      <th><span data-f="est.hNo" data-edit contenteditable="${CE}">${esc(E.hNo)}</span><span class="hdesc" data-f="est.hDesc" data-edit contenteditable="${CE}">${esc(E.hDesc)}</span></th>
      <th>${e('est.hQty', '', '', 'span')}</th><th>${e('est.hRate', '', '', 'span')}</th><th>${e('est.hAmt', '', '', 'span')}</th>
    </tr></thead><tbody></tbody></table>`;
}
function rowHTML(it, i) {
  const p = `items.${i}`;
  return `<tr>
    <td class="desc"><div class="desc-in"><div class="sn">${pad2(i + 1)}</div><div>
      <div class="name"><span data-f="${p}.name" data-edit contenteditable="${CE}">${esc(it.name)}</span>${it.note ? ' <small data-f="' + p + '.note" data-edit contenteditable="' + CE + '">' + esc(it.note) + '</small>' : ''}</div>
      ${it.sub ? `<div class="sub" data-f="${p}.sub" data-edit contenteditable="${CE}">${esc(it.sub)}</div>` : ''}
    </div></div></td>
    <td class="num" data-f="${p}.qty">${esc(qtyText(it))}</td>
    <td class="num" data-f="${p}.rate">${esc(fmt(num(it.rate)))}</td>
    <td class="num" data-f="${p}.amount">${esc(fmt(itemAmount(it)))}</td>
  </tr>`;
}
function chevList(arr, base) {
  return `<ul class="chev">${arr.map((t, i) => `<li data-f="${base}.${i}" data-edit contenteditable="${CE}">${esc(t)}</li>`).join('')}</ul>`;
}
function tailBlocks() {
  const E = Q.est; const T = totals();
  const out = [];
  if (E.note) out.push(`<div class="noteline" data-f="est.note" data-edit contenteditable="${CE}">${esc(E.note)}</div>`);
  const rows = [`<div class="trow">${e('est.subLabel', '', '', 'span')}<b>${esc(fmt(T.sub))}</b></div>`];
  if (T.disc) rows.push(`<div class="trow">${e('est.discLabel', '', '', 'span')}<b data-f="discount">- ${esc(fmt(T.disc))}</b></div>`);
  if (Q.gstMode === 'add') rows.push(`<div class="trow"><span><span data-f="est.gstLabel" data-edit contenteditable="${CE}">${esc(E.gstLabel)}</span> <span data-f="gstRate">${esc(num(Q.gstRate))}%</span></span><b>${esc(fmt(T.gst))}</b></div>`);
  out.push(`<div class="mid">
    <div class="warranty">${E.warrantyTitle ? e('est.warrantyTitle', 'h-or') : ''}${chevList(E.warranty, 'est.warranty')}</div>
    <div class="totals">${rows.join('')}<div class="tline"></div>
      <div class="tgrand">${e('est.totalLabel', '', '', 'span')}<b>${esc(fmt(T.total))}</b></div>
      ${Q.gstMode === 'excluded' && E.gstNote ? `<div class="gstnote" data-f="est.gstNote" data-edit contenteditable="${CE}">${esc(E.gstNote)}</div>` : ''}
    </div></div>`);
  if (E.terms.length || E.termsTitle) {
    out.push(`<div class="terms"><img class="ticon" src="${assetUrl('assets/terms-icon.png')}" alt=""><div class="tbody">
      ${e('est.termsTitle', 'h-or')}${chevList(E.terms, 'est.terms')}</div></div>`);
  }
  return out;
}

function mockPageHTML(n, figs) {
  const M = Q.mock;
  return `<div class="page p-mock">
    ${pageLabel(n)}
    ${e('mock.title', 'a title')}
    ${e('mock.subtitle', 'a subtitle')}
    ${e('mock.desc', 'a desc')}
    <div class="imgs">${figs}</div>
    <div class="a f1"><div data-f="mock.f1a" data-edit contenteditable="${CE}">${esc(M.f1a)}</div><div><b data-f="mock.f1b" data-edit contenteditable="${CE}">${esc(M.f1b)}</b><span data-f="mock.f1c" data-edit contenteditable="${CE}">${esc(M.f1c)}</span></div></div>
    <div class="a q">“</div>
    ${e('mock.disclaimer', 'a f2')}
  </div>`;
}

const ICON = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6"><circle cx="12" cy="12" r="10.5"/><path d="M9.2 7.2l1.2 2.6-1.1 1.1a7 7 0 003.8 3.8l1.1-1.1 2.6 1.2-.5 1.9c-.2.5-.7.8-1.2.7a9.6 9.6 0 01-7.6-7.6c-.1-.5.2-1 .7-1.2z" fill="#fff" stroke="none"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6"><circle cx="12" cy="12" r="10.5"/><rect x="6.5" y="8.3" width="11" height="7.4" rx="1" fill="#fff" stroke="none"/><path d="M7 9l5 3.6L17 9" stroke="#f09d12" stroke-width="1.2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.6"><circle cx="12" cy="12" r="10.5"/><path d="M12 18s-4.2-4.3-4.2-7.3a4.2 4.2 0 018.4 0c0 3-4.2 7.3-4.2 7.3z" fill="#fff" stroke="none"/><circle cx="12" cy="10.7" r="1.5" fill="#f09d12"/></svg>',
};
function thanksHTML() {
  const T = Q.thanks;
  const it = (k, icon) => (T[k] ? `<div>${ICON[icon]}<span data-f="thanks.${k}" data-edit contenteditable="${CE}">${esc(T[k])}</span></div>` : '');
  return `<div class="page p-thanks">
    ${e('thanks.big', 'a big')}
    ${e('thanks.small', 'a small')}
    <div class="contact">${it('phone', 'phone')}${it('email', 'mail')}${it('address', 'pin')}</div>
  </div>`;
}

function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// Builds every page; the estimate and mockup sections add extra pages when they don't fit on one.
function renderPreview() {
  const pv = $('#preview');
  pv.innerHTML = '';
  let n = 0;
  const add = (html) => { n++; const p = el(typeof html === 'function' ? html(n) : html); pv.append(p); return p; };
  const S = Q.show;

  if (S.cover) add(coverHTML());
  if (S.intro) add(introHTML);

  if (S.estimate) {
    let body;
    const newPage = () => { body = add(estPageHTML()).querySelector('.body'); };
    const over = () => body.scrollHeight > body.clientHeight + 1;
    newPage();
    let tbody = null;
    const newTable = () => { body.insertAdjacentHTML('beforeend', tableHTML()); tbody = body.lastElementChild.tBodies[0]; };
    if (Q.items.length) newTable();
    Q.items.forEach((it, i) => {
      tbody.insertAdjacentHTML('beforeend', rowHTML(it, i));
      if (over() && tbody.rows.length > 1) {
        tbody.lastElementChild.remove();
        newPage(); newTable();
        tbody.insertAdjacentHTML('beforeend', rowHTML(it, i));
      }
    });
    for (const html of tailBlocks()) {
      body.insertAdjacentHTML('beforeend', html);
      if (over() && body.children.length > 1) {
        body.lastElementChild.remove();
        newPage();
        body.insertAdjacentHTML('beforeend', html);
      }
    }
  }

  if (S.mockup) {
    // Image area: 535pt wide, 502pt tall, 40pt gap between images
    const W = 535, H = 841.89 - 230 - 110, GAP = 40;
    const groups = [[]]; let used = 0;
    Q.images.forEach((im, i) => {
      const ratio = im.w && im.h ? im.h / im.w : 9 / 16;
      const w = (W * Math.min(100, Math.max(10, num(im.size) || 100))) / 100;
      let h = w * ratio; const capH = (im.caption ? 18 : 0);
      let wFinal = w;
      if (h + capH > H) { h = H - capH; wFinal = h / ratio; }
      const need = h + capH + (groups.at(-1).length ? GAP : 0);
      if (groups.at(-1).length && used + need > H) { groups.push([]); used = 0; }
      used += h + capH + (groups.at(-1).length ? GAP : 0);
      groups.at(-1).push(`<figure data-f="images.${i}"><img src="${esc(assetUrl(im.src))}" style="width:${wFinal}pt;height:${h}pt" alt="">${im.caption ? `<figcaption data-f="images.${i}.caption" data-edit contenteditable="${CE}">${esc(im.caption)}</figcaption>` : ''}</figure>`);
    });
    for (const g of groups) {
      const figs = g.length ? g.join('') : '<div class="empty" data-f="images">Add mockup images from the panel (Mockup page ▸ Add images)</div>';
      add((k) => mockPageHTML(k, figs));
    }
  }

  if (S.thanks) add(thanksHTML());

  // Long client names: shrink to fit the cover
  for (const c of $$('.fit', pv)) {
    let size = 32.4;
    c.style.fontSize = size + 'pt';
    while (size > 14 && (c.scrollHeight > 82 * PT || c.scrollWidth > c.clientWidth + 1)) { size -= 1; c.style.fontSize = size + 'pt'; }
  }
  document.title = docTitle();
  applyZoom();
  updateHeader();
}
const docTitle = () => `PROPOSAL to ${Q.client || 'CLIENT'} ${Q.quoteNo || ''}`.trim();

function applyZoom() {
  const wrap = $('#previewWrap'), pv = $('#preview'), sc = $('#scaler');
  const pageW = 595.28 * PT;
  const fit = Math.min(1.5, (wrap.clientWidth - 32) / pageW);
  const z = zoom ?? fit;
  pv.style.transform = `scale(${z})`;
  pv.style.transformOrigin = '0 0';
  sc.style.width = pageW * z + 'px';
  sc.style.height = pv.offsetHeight * z + 'px';
  sc.style.margin = '0 auto';
}

/* ---------------------------------------------------------------- side panel */
let openSecs = new Set(['quote', 'items']);
function F(label, path, opt = {}) {
  const v = getPath(Q, path);
  const t = opt.type || 'text';
  const attrs = `data-p="${path}" ${opt.num ? 'data-num' : ''} ${opt.ph ? `placeholder="${esc(opt.ph)}"` : ''}`;
  let input;
  if (t === 'textarea') input = `<textarea ${attrs} rows="${opt.rows || 3}">${esc(v)}</textarea>`;
  else if (t === 'select') input = `<select ${attrs}>${opt.options.map(([val, lab]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  else input = `<input type="${t}" ${attrs} value="${esc(v)}" ${t === 'number' ? 'step="any"' : ''}>`;
  return `<label class="f"><span>${esc(label)}</span>${input}${opt.hint ? `<div class="note">${opt.hint}</div>` : ''}</label>`;
}
function listEditor(path, ph) {
  const arr = getPath(Q, path);
  return `<div data-list="${path}">${arr.map((t, i) => `<div class="list-row">
      <textarea data-p="${path}.${i}" placeholder="${esc(ph)}">${esc(t)}</textarea>
      <div class="btns"><button class="btn" data-act="lup" data-path="${path}" data-i="${i}" title="Move up">▲</button><button class="btn" data-act="ldown" data-path="${path}" data-i="${i}" title="Move down">▼</button><button class="btn danger" data-act="ldel" data-path="${path}" data-i="${i}" title="Remove">✕</button></div>
    </div>`).join('')}
    <button class="btn sm" data-act="ladd" data-path="${path}">＋ Add line</button></div>`;
}
function sec(id, title, hint, body) {
  return `<details class="sec" data-sec="${id}" ${openSecs.has(id) ? 'open' : ''}><summary>${title}<span class="hint">${hint || ''}</span></summary><div class="sec-body">${body}</div></details>`;
}

function itemsEditor() {
  return Q.items.map((it, i) => `<div class="item" data-item="${i}">
    <div class="item-head"><span class="num">${pad2(i + 1)}</span>
      <button class="btn icon sm" data-act="iup" data-i="${i}" title="Move up">▲</button>
      <button class="btn icon sm" data-act="idown" data-i="${i}" title="Move down">▼</button>
      <button class="btn icon sm" data-act="icopy" data-i="${i}" title="Duplicate item">⧉</button>
      <button class="btn icon sm danger" data-act="idel" data-i="${i}" title="Delete item">✕</button>
      <span class="amt" data-amt="${i}">${esc(fmt(itemAmount(it)))}</span></div>
    ${F('Item name', `items.${i}.name`, { ph: 'e.g. Acrylic Led Letter' })}
    <div class="row2">${F('Small note (beside the name)', `items.${i}.note`, { ph: '(Front & Side Are Acrylic)' })}${F('Second line', `items.${i}.sub`, { ph: '(GROUND ZERO)' })}</div>
    <div class="row3">${F('Qty', `items.${i}.qty`, { ph: '1' })}${F('Unit', `items.${i}.unit`, { ph: 'Set / Sq.ft / Nos' })}${F('Rate', `items.${i}.rate`, { type: 'number', num: true })}</div>
    ${F('Amount (leave empty = Qty × Rate)', `items.${i}.amount`, { ph: String(num(it.qty || 1) * num(it.rate)) })}
  </div>`).join('');
}
function totalsMini() {
  const T = totals();
  return `<div class="totals-mini" id="totalsMini"><span>Sub total</span><b>${esc(fmt(T.sub))}</b>${T.disc ? `<span>Discount</span><b>- ${esc(fmt(T.disc))}</b>` : ''}${Q.gstMode === 'add' ? `<span>GST ${num(Q.gstRate)}%</span><b>${esc(fmt(T.gst))}</b>` : ''}<span>Total</span><b>${esc(fmt(T.total))}</b></div>`;
}
function imagesEditor() {
  return Q.images.map((im, i) => `<div class="img-row"><img src="${esc(assetUrl(im.src))}" alt="">
    <div class="grow">
      <div class="row2">${F('Width %', `images.${i}.size`, { type: 'number', num: true })}${F('Caption (optional)', `images.${i}.caption`)}</div>
    </div>
    <div class="list-row" style="margin:0"><div class="btns"><button class="btn" data-act="mup" data-i="${i}" title="Move up">▲</button><button class="btn" data-act="mdown" data-i="${i}" title="Move down">▼</button><button class="btn danger" data-act="mdel" data-i="${i}" title="Remove">✕</button></div></div>
  </div>`).join('');
}

function renderPanel() {
  const st = $('#panel').scrollTop;
  const pg = (k, label) => `<label class="check"><input type="checkbox" data-p="show.${k}" ${Q.show[k] ? 'checked' : ''}> ${label}</label>`;
  $('#panel').innerHTML = [
    `<div class="note">Tip: click any text on the page preview to change it right there. Everything is also listed below.</div>`,
    sec('quote', '📄 Quotation details', '', `
      <div class="row2">${F('Quotation No. (automatic)', 'quoteNo')}${F('Date', 'date', { type: 'date' })}</div>
      <div class="note"><button class="btn sm" data-act="renumber" title="Give this quotation the next free number">↻ Give next number</button> <span id="dupNo" style="color:var(--ui-danger)"></span></div>
      ${F('Client / Quotation for', 'client', { ph: 'Client name' })}
      <div class="note">Pages to include:</div>
      ${pg('cover', 'Cover page')}${pg('intro', 'Introduction')}${pg('estimate', 'Estimate (price table)')}${pg('mockup', 'Mockup')}${pg('thanks', 'Thank-you page')}`),
    sec('items', '🧾 Items & prices', `${Q.items.length} item${Q.items.length === 1 ? '' : 's'}`, `
      <div id="itemsBox">${itemsEditor()}</div>
      <button class="btn primary sm" data-act="iadd">＋ Add item</button>
      <div class="row2" style="margin-top:10px">${F('Discount (amount)', 'discount', { type: 'number', num: true })}
      ${F('GST', 'gstMode', { type: 'select', options: [['excluded', 'Not included (show note)'], ['add', 'Add GST to total']] })}</div>
      <div class="row2">${F('GST %', 'gstRate', { type: 'number', num: true })}${F('Currency symbol (optional)', 'est.currency', { ph: '₹' })}</div>
      ${totalsMini()}`),
    sec('cover', '🏷️ Cover page', '', `
      <div class="row2">${F('Date label', 'cover.dateLabel')}${F('Number label', 'cover.noLabel')}</div>
      ${F('“Quotation For” label', 'cover.quoteFor')}
      <div class="row3">${F('Badge 1', 'cover.badge1')}${F('Badge 2', 'cover.badge2')}${F('Badge 3', 'cover.badge3')}</div>
      ${F('Tagline 1 (white)', 'cover.tag1')}${F('Tagline 2 (orange)', 'cover.tag2')}${F('Tagline 3', 'cover.tag3')}${F('Tagline 4', 'cover.tag4')}`),
    sec('intro', '👋 Introduction page', '', `
      ${F('Title', 'intro.title')}
      ${F('Introduction text', 'intro.lead', { type: 'textarea', hint: 'Write <b>{client}</b> for the client name. Put text between <b>**two stars**</b> to make it bold. Press Enter for a new line.' })}
      ${F('Projects heading', 'intro.projTitle')}
      <div class="note">Proposed projects <button class="btn sm" data-act="projFromItems">Copy item names</button></div>
      ${listEditor('projects', 'e.g. ACRYLIC LETTER')}
      ${F('About heading', 'intro.aboutTitle')}
      ${F('About text', 'intro.about', { type: 'textarea', rows: 4, hint: 'Text between <b>**two stars**</b> is shown bold orange.' })}
      ${F('Bottom-left label', 'intro.confidential')}`),
    sec('estimate', '📊 Estimate page wording', '', `
      <div class="row2">${F('Title', 'est.title')}${F('Date label', 'est.dateLabel')}</div>
      <div class="row3">${F('Column #', 'est.hNo')}${F('Column description', 'est.hDesc')}${F('Column qty', 'est.hQty')}</div>
      <div class="row3">${F('Column rate', 'est.hRate')}${F('Column amount', 'est.hAmt')}${F('Row height (pt)', 'est.rowHeight', { type: 'number', num: true })}</div>
      ${F('Orange note under the table', 'est.note', { type: 'textarea', rows: 2 })}
      ${F('Warranty heading', 'est.warrantyTitle')}
      ${listEditor('est.warranty', 'Warranty line')}
      <div class="row2">${F('Sub total label', 'est.subLabel')}${F('Total label', 'est.totalLabel')}</div>
      <div class="row2">${F('Discount label', 'est.discLabel')}${F('GST label', 'est.gstLabel')}</div>
      ${F('Note under total (when GST not included)', 'est.gstNote')}
      ${F('Terms heading', 'est.termsTitle')}
      ${listEditor('est.terms', 'Term')}
      <div class="row3">${F('Footer left', 'est.footLeft')}${F('Footer text', 'est.footThanks')}${F('Footer orange', 'est.footBrand')}</div>`),
    sec('mockup', '🖼️ Mockup page', `${Q.images.length} image${Q.images.length === 1 ? '' : 's'}`, `
      <div id="imagesBox">${imagesEditor()}</div>
      <button class="btn primary sm" data-act="madd">＋ Add images</button>
      <div class="note">Images that don't fit continue on another mockup page automatically.</div>
      ${F('Title', 'mock.title')}${F('Sub title', 'mock.subtitle')}
      ${F('Description', 'mock.desc', { type: 'textarea' })}
      <div class="row3">${F('Footer line 1', 'mock.f1a')}${F('Footer orange word', 'mock.f1b')}${F('Footer rest', 'mock.f1c')}</div>
      ${F('Disclaimer', 'mock.disclaimer', { type: 'textarea', rows: 2 })}`),
    sec('thanks', '🙏 Thank-you page', '', `
      <div class="row2">${F('Big text', 'thanks.big')}${F('Small text', 'thanks.small')}</div>
      ${F('Phone', 'thanks.phone')}${F('Email', 'thanks.email')}${F('Address', 'thanks.address')}`),
    sec('settings', '⚙️ Settings & backup', '', `
      <div class="note"><b>Quotation numbers</b>: every new or duplicated quotation gets the next number by itself.</div>
      <div class="row2"><label class="f"><span>Number prefix (optional)</span><input type="text" data-n="prefix" value="${esc(NUMS.prefix)}" placeholder="e.g. SB-"></label>
      <label class="f"><span>Next number</span><input type="number" data-n="next" placeholder="automatic" value="${NUMS.next ? esc(NUMS.next) : ''}"></label></div>
      <div class="note" id="nextNoHint"></div>
      ${F('Page number prefix', 'pagePrefix')}
      <p class="note">“Save as default” keeps this quotation's wording (cover, introduction, terms, warranty, contact…) for every <b>new</b> quotation. Items, client, number and images are not copied.</p>
      <button class="btn sm" data-act="saveDefault">💾 Save wording as default</button>
      <button class="btn sm" data-act="resetWording">↺ Reset this quote to original wording</button>
      <p class="note" style="margin-top:14px">Quotations are stored in this browser. Make a backup file to keep them safe or move them to another computer.</p>
      <button class="btn sm" data-act="exportOne">⬇ Export this quotation</button>
      <button class="btn sm" data-act="exportAll">⬇ Backup all quotations</button>
      <button class="btn sm" data-act="import">⬆ Import / restore</button>
      <p class="note" style="margin-top:14px"><button class="btn sm danger" data-act="deleteQuote">🗑 Delete this quotation</button></p>`),
  ].join('');
  $('#panel').scrollTop = st;
  showNextHint(); checkDuplicateNo();
}

/* Refresh the parts of the panel that show computed numbers */
function refreshPanelNumbers() {
  Q.items.forEach((it, i) => {
    const a = $(`[data-amt="${i}"]`); if (a) a.textContent = fmt(itemAmount(it));
    const inp = $(`[data-p="items.${i}.amount"]`); if (inp) inp.placeholder = String(num(it.qty === '' ? 1 : it.qty) * num(it.rate));
  });
  const m = $('#totalsMini'); if (m) m.outerHTML = totalsMini();
}

function updateHeader() {
  $('#current').innerHTML = `<b>${esc(Q.quoteNo)}</b> · ${esc(Q.client || 'New client')} · ${esc(fmtDate(Q.date))} · Total <b>${esc(fmt(totals().total))}</b>`;
}

/* ---------------------------------------------------------------- saving */
let saveTimer = null, renderTimer = null;
function changed({ panel = false, preview = true } = {}) {
  dirty = true;
  Q.updated = Date.now();
  $('#saved').textContent = '…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
  if (panel) renderPanel();
  if (preview) { clearTimeout(renderTimer); renderTimer = setTimeout(renderPreview, 120); }
}
async function save() {
  await DB.put('quotes', Q);
  await DB.put('meta', { key: 'last', id: Q.id });
  dirty = false;
  $('#saved').textContent = '✓ Saved';
}
window.addEventListener('beforeunload', (ev) => { if (dirty) { save(); ev.preventDefault(); } });

async function loadQuote(q) {
  if (Q && dirty) await save();
  Q = upgrade(q);
  renderPanel();
  renderPreview();
  $('#saved').textContent = '';
  await DB.put('meta', { key: 'last', id: Q.id });
}
/* ---------------------------------------------------------------- automatic quotation numbers */
// NUMS.prefix is put before the number (e.g. "SB-"); NUMS.next is the next number to give out.
// A number is never handed out twice, even if a quotation is deleted.
let NUMS = { prefix: '', next: 0 };
const numPart = (no) => {
  const s = String(no ?? ''); const p = NUMS.prefix || '';
  if (p && !s.startsWith(p)) return NaN;
  return parseInt(s.slice(p.length).replace(/\D/g, ''), 10);
};
async function loadNumbering() {
  const m = await DB.get('meta', 'numbering');
  if (m?.value) NUMS = { ...NUMS, ...m.value };
}
async function peekNumber() {
  const nums = (await DB.all('quotes')).map((q) => numPart(q.quoteNo)).filter(Number.isFinite);
  const next = num(NUMS.next) || 0;
  if (!nums.length) return next || 700611;
  return Math.max(next, Math.max(...nums) + 1);
}
async function nextNumber() {
  const n = await peekNumber();
  NUMS.next = n + 1;
  await DB.put('meta', { key: 'numbering', value: NUMS });
  return (NUMS.prefix || '') + n;
}
async function showNextHint() {
  const h = $('#nextNoHint'); if (h) h.textContent = `The next new quotation gets number ${(NUMS.prefix || '') + (await peekNumber())}.`;
}
async function checkDuplicateNo() {
  const same = (await DB.all('quotes')).filter((q) => q.id !== Q.id && String(q.quoteNo).trim() === String(Q.quoteNo).trim());
  const w = $('#dupNo'); if (w) w.textContent = same.length ? `⚠ Number ${Q.quoteNo} is already used by ${same[0].client || 'another quotation'}.` : '';
}
async function newQuote() {
  const q = { ...clone(TPL), id: uid(), quoteNo: await nextNumber(), date: today(), client: '', items: [blankItem()], projects: [], images: [], discount: 0, gstMode: 'excluded', gstRate: 18, created: Date.now(), updated: Date.now() };
  openSecs = new Set(['quote', 'items']);
  await loadQuote(q);
  await save();
  setTimeout(() => $('[data-p="client"]')?.focus(), 50);
}
async function duplicateQuote() {
  await save();
  const q = { ...clone(Q), id: uid(), quoteNo: await nextNumber(), date: today(), created: Date.now(), updated: Date.now() };
  await loadQuote(q);
  await save();
}
function templateFrom(q) { const t = clone(q); for (const k of PER_QUOTE) delete t[k]; return t; }

/* ---------------------------------------------------------------- quotation list */
async function showList() {
  if (dirty) await save();
  const all = (await DB.all('quotes')).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const bg = el(`<div class="modal-bg"><div class="modal">
    <header><h3>Saved quotations (${all.length})</h3><button class="btn primary sm" data-x="new">＋ New</button><button class="btn sm" data-x="close">Close</button></header>
    <div class="body"><input type="search" placeholder="Search by number, client or item…" autofocus>
    <table class="qlist"><thead><tr><th>No.</th><th>Client</th><th>Date</th><th class="r">Total</th><th></th></tr></thead><tbody></tbody></table></div></div></div>`);
  const tb = $('tbody', bg);
  const draw = (f = '') => {
    f = f.toLowerCase();
    tb.innerHTML = all.filter((q) => !f || [q.quoteNo, q.client, ...(q.items || []).map((i) => i.name)].join(' ').toLowerCase().includes(f))
      .map((q) => `<tr class="open-row ${q.id === Q.id ? 'current' : ''}" data-id="${q.id}"><td><b>${esc(q.quoteNo)}</b></td><td>${esc(q.client || '—')}</td><td>${esc(fmtDate(q.date))}</td>
        <td class="r">${esc(Number(totals(upgrade(clone(q))).total).toLocaleString('en-IN'))}</td>
        <td class="r"><button class="btn sm danger" data-del="${q.id}" title="Delete">🗑</button></td></tr>`).join('') || '<tr><td colspan="5" class="note">Nothing found.</td></tr>';
  };
  draw();
  $('input', bg).addEventListener('input', (ev) => draw(ev.target.value));
  bg.addEventListener('click', async (ev) => {
    const t = ev.target;
    if (t === bg || t.dataset.x === 'close') return bg.remove();
    if (t.dataset.x === 'new') { bg.remove(); return newQuote(); }
    if (t.dataset.del) {
      const q = all.find((x) => x.id === t.dataset.del);
      if (!(await ask(`Delete quotation ${q.quoteNo} (${q.client || 'no client'})? This cannot be undone.`))) return;
      await DB.del('quotes', q.id); all.splice(all.indexOf(q), 1);
      if (q.id === Q.id) { bg.remove(); return all.length ? loadQuote(all[0]) : newQuote(); }
      return draw($('input', bg).value);
    }
    const row = t.closest('tr[data-id]');
    if (row) { bg.remove(); loadQuote(all.find((x) => x.id === row.dataset.id)); }
  });
  document.body.append(bg);
  $('input', bg).focus();
}

/* ---------------------------------------------------------------- files */
async function saveFile(name, data) {
  const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 1)], { type: 'application/octet-stream' });
  if (HOSTED) {
    if (!CAP.downloads) return notify('Downloads are not available here. Open this page in a browser on a computer.');
    try { await CAP.downloads.save({ filename: name, data: blob }); notify('Saved ' + name); }
    catch (e) { if (e?.code !== 'declined') notify('Could not save the file' + (e?.message ? ': ' + e.message : '.')); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const download = (name, data) => saveFile(name, data);
async function importFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return notify('That file is not a quotation backup.'); }
  const list = data.quotes || (data.quoteNo ? [data] : null);
  if (!list) return notify('That file is not a quotation backup.');
  for (const q of list) { q.id ||= uid(); await DB.put('quotes', upgrade(q)); }
  if (data.template) { TPL = data.template; await DB.put('meta', { key: 'template', value: TPL }); }
  notify(`Imported ${list.length} quotation${list.length === 1 ? '' : 's'}.`);
  await loadQuote(list[0]);
}
// Shrink very large photos so the saved quotation stays small.
// On claude.ai the image goes to the artifact's asset store; elsewhere it is kept inside the quotation.
function readImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('not an image')); };
    img.onload = async () => {
      try {
        const w0 = img.naturalWidth, h0 = img.naturalHeight;
        const k = Math.min(1, 2400 / w0);
        let blob = file, w = w0, h = h0;
        if (k < 1 || file.size > 1.5e6) {
          const cv = document.createElement('canvas');
          cv.width = w = Math.round(w0 * k); cv.height = h = Math.round(h0 * k);
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          const png = file.type === 'image/png';
          blob = await new Promise((r) => cv.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.9));
        }
        URL.revokeObjectURL(url);
        if (CAP.assets) { const a = await CAP.assets.upload(blob); return res({ src: a.url, assetId: a.id, w, h }); }
        const fr = new FileReader();
        fr.onload = () => res({ src: fr.result, w, h });
        fr.onerror = () => rej(fr.error);
        fr.readAsDataURL(blob);
      } catch (e) { rej(e); }
    };
    img.src = url;
  });
}

/* ---------------------------------------------------------------- PDF (used where printing is blocked) */
function loadScript(src) {
  return new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('could not load the PDF tool'));
    document.head.append(sc);
  });
}
async function makePdf() {
  const btn = $('#btnPdf'); const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Making PDF…';
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;';
  try {
    if (!window.html2canvas) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
    if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    await document.fonts.ready;
    document.body.append(host);
    const pages = $$('#preview .page');
    const pdf = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4', compress: true });
    for (let i = 0; i < pages.length; i++) {
      btn.textContent = `Making PDF… ${i + 1}/${pages.length}`;
      host.replaceChildren(pages[i].cloneNode(true));
      for (const hint of host.querySelectorAll('.empty')) hint.replaceWith(); // screen-only hints
      const canvas = await window.html2canvas(host.firstElementChild, { scale: 2.5, useCORS: true, backgroundColor: '#ffffff', logging: false });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 595.28, 841.89);
    }
    await saveFile(`${docTitle()}.pdf`, pdf.output('blob'));
  } catch (e) {
    notify('Could not make the PDF: ' + (e.message || e), true);
  } finally {
    host.replaceChildren();
    if (host.parentNode) host.parentNode.removeChild(host);
    btn.disabled = false; btn.textContent = label;
  }
}

/* ---------------------------------------------------------------- events */
function move(arr, i, d) { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; }

function bindEvents() {
  const panel = $('#panel');
  panel.addEventListener('toggle', (ev) => {
    const d = ev.target; if (!d.dataset?.sec) return;
    d.open ? openSecs.add(d.dataset.sec) : openSecs.delete(d.dataset.sec);
  }, true);

  let numTimer = null;
  panel.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.dataset.n) {
      NUMS[t.dataset.n] = t.dataset.n === 'next' ? (t.value === '' ? 0 : Math.floor(num(t.value))) : t.value.trim();
      clearTimeout(numTimer);
      numTimer = setTimeout(async () => { await DB.put('meta', { key: 'numbering', value: NUMS }); showNextHint(); }, 300);
      return;
    }
    const p = t.dataset.p; if (!p) return;
    if (p === 'quoteNo') setTimeout(checkDuplicateNo, 0);
    let v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.hasAttribute('data-num')) v = t.value === '' ? '' : num(t.value);
    setPath(Q, p, v);
    if (/^items\.|^discount$|^gstMode$|^gstRate$|^est\.currency$/.test(p)) refreshPanelNumbers();
    changed();
  });

  panel.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const i = +b.dataset.i; const path = b.dataset.path;
    const act = b.dataset.act;
    const L = path ? getPath(Q, path) : null;
    switch (act) {
      case 'iadd': Q.items.push(blankItem()); changed({ panel: true }); setTimeout(() => $(`[data-p="items.${Q.items.length - 1}.name"]`)?.focus(), 30); return;
      case 'idel': if (Q.items[i].name && !(await ask(`Delete item “${Q.items[i].name}”?`))) return; Q.items.splice(i, 1); break;
      case 'iup': move(Q.items, i, -1); break;
      case 'idown': move(Q.items, i, 1); break;
      case 'icopy': Q.items.splice(i + 1, 0, clone(Q.items[i])); break;
      case 'ladd': L.push(''); changed({ panel: true }); setTimeout(() => $(`[data-p="${path}.${L.length - 1}"]`)?.focus(), 30); return;
      case 'ldel': L.splice(i, 1); break;
      case 'lup': move(L, i, -1); break;
      case 'ldown': move(L, i, 1); break;
      case 'renumber': Q.quoteNo = await nextNumber(); notify(`Quotation number is now ${Q.quoteNo}`); break;
      case 'projFromItems': Q.projects = Q.items.map((it) => (it.name || '').toUpperCase()).filter(Boolean); break;
      case 'madd': $('#fileImages').click(); return;
      case 'mdel': Q.images.splice(i, 1); break;
      case 'mup': move(Q.images, i, -1); break;
      case 'mdown': move(Q.images, i, 1); break;
      case 'saveDefault':
        TPL = templateFrom(Q); await DB.put('meta', { key: 'template', value: TPL });
        notify('Saved. New quotations will start with this wording.'); return;
      case 'resetWording':
        if (!(await ask('Replace all wording in this quotation with the original Signbay wording? Items, client and images stay.', 'Reset wording'))) return;
        Object.assign(Q, originalTemplate()); break;
      case 'exportOne': download(`${docTitle()}.json`, Q); return;
      case 'exportAll': download(`signbay-quotations-backup-${today()}.json`, { quotes: await DB.all('quotes'), template: TPL }); return;
      case 'import': $('#fileImport').click(); return;
      case 'deleteQuote': {
        if (!(await ask(`Delete quotation ${Q.quoteNo}? This cannot be undone.`))) return;
        await DB.del('quotes', Q.id); dirty = false;
        const rest = (await DB.all('quotes')).sort((a, b) => (b.updated || 0) - (a.updated || 0));
        return rest.length ? loadQuote(rest[0]) : newQuote();
      }
      default: return;
    }
    changed({ panel: true });
  });

  // Editing directly on the page preview
  const pv = $('#preview');
  pv.addEventListener('input', (ev) => {
    const t = ev.target.closest('[data-edit]'); if (!t) return;
    const p = t.dataset.f;
    const v = t.innerText.replace(/\n$/, '');
    setPath(Q, p, v);
    const inp = $(`[data-p="${CSS.escape(p)}"]`, panel); if (inp && inp !== document.activeElement) inp.value = v;
    dirty = true; Q.updated = Date.now(); $('#saved').textContent = '…';
    clearTimeout(saveTimer); saveTimer = setTimeout(save, 400);
    if (p === 'client' || p === 'quoteNo') { document.title = docTitle(); updateHeader(); }
    t.dataset.changed = '1';
  });
  pv.addEventListener('focusout', (ev) => {
    const t = ev.target.closest?.('[data-edit]');
    if (t && t.dataset.changed) setTimeout(() => { if (!pv.contains(document.activeElement) || !document.activeElement.closest('[data-edit]')) renderPreview(); }, 0);
  });
  pv.addEventListener('keydown', (ev) => {
    const t = ev.target.closest?.('[data-edit]'); if (!t) return;
    // single-line fields: Enter finishes editing
    if (ev.key === 'Enter' && !t.matches('.w, .desc, .f2, li, .noteline, .gstnote, [data-f="client"]')) { ev.preventDefault(); t.blur(); }
    if (ev.key === 'Escape') t.blur();
  });
  pv.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-f]'); if (!t) return;
    let p = t.dataset.f;
    let inp = $(`[data-p="${CSS.escape(p)}"]`, panel);
    if (!inp && p.startsWith('images.')) inp = $(`[data-p="images.${p.split('.')[1]}.size"]`, panel);
    if (!inp && p === 'images') inp = $('[data-act="madd"]', panel);
    if (!inp && p === 'pagePrefix') inp = $('[data-p="pagePrefix"]', panel);
    if (!inp) return;
    const d = inp.closest('details'); if (d && !d.open) { d.open = true; openSecs.add(d.dataset.sec); }
    inp.scrollIntoView({ block: 'center', behavior: 'smooth' });
    inp.classList.remove('flash'); void inp.offsetWidth; inp.classList.add('flash');
    if (!t.hasAttribute('data-edit')) inp.focus({ preventScroll: true });
  });

  $('#fileImages').addEventListener('change', async (ev) => {
    for (const f of ev.target.files) {
      try { const r = await readImage(f); Q.images.push({ ...r, size: 100, caption: '' }); } catch (err) { notify(`Could not add ${f.name}: ${err.message || err}`); }
    }
    ev.target.value = '';
    openSecs.add('mockup');
    changed({ panel: true });
  });
  $('#fileImport').addEventListener('change', async (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importFile(f); });

  $('#btnOpen').onclick = showList;
  $('#btnNew').onclick = newQuote;
  $('#btnDup').onclick = duplicateQuote;
  const ready = async () => { if (document.activeElement?.blur) document.activeElement.blur(); clearTimeout(renderTimer); renderPreview(); await save(); };
  $('#btnPdf').onclick = async () => { await ready(); makePdf(); };
  $('#btnPrint').onclick = async () => { await ready(); window.print(); };
  $('#zoomIn').onclick = () => { zoom = Math.min(3, (zoom ?? currentFit()) * 1.15); applyZoom(); };
  $('#zoomOut').onclick = () => { zoom = Math.max(0.25, (zoom ?? currentFit()) / 1.15); applyZoom(); };
  $('#zoomFit').onclick = () => { zoom = null; applyZoom(); };
  window.addEventListener('resize', () => applyZoom());
  window.addEventListener('beforeprint', () => { document.title = docTitle(); });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'p') { ev.preventDefault(); $(HOSTED ? '#btnPdf' : '#btnPrint').click(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(); }
  });
}
const currentFit = () => Math.min(1.5, ($('#previewWrap').clientWidth - 32) / (595.28 * PT));

/* ---------------------------------------------------------------- start */
(async function start() {
  if (HOSTED) $('#btnPrint').hidden = true; // printing is blocked on claude.ai
  $('#preview').innerHTML = '<div class="loading">Loading your quotations…</div>';
  await DB.open();
  await loadNumbering();
  const t = await DB.get('meta', 'template');
  TPL = t ? upgrade({ ...t.value, items: [], projects: [], images: [] }) : originalTemplate();
  for (const k of PER_QUOTE) delete TPL[k];
  let all = await DB.all('quotes');
  if (!all.length) { const s = sampleQuote(TPL); await DB.put('quotes', s); all = [s]; }
  const last = await DB.get('meta', 'last');
  const q = all.find((x) => x.id === last?.id) || all.sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  bindEvents();
  try { await document.fonts.load('700 12pt Barlow'); await document.fonts.load('800 12pt Barlow'); await document.fonts.load('400 12pt Barlow'); } catch { /* offline fonts still load */ }
  await loadQuote(q);
  // Re-layout once images have loaded so pages split correctly
  document.fonts.ready.then(() => renderPreview());
})();
