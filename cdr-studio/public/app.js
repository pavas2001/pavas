'use strict';
(() => {
  // Where the API lives and how to sign in. config.js sets this: the stand-alone app uses /api;
  // inside Pixberry ERP it is /api/cdr with the Pixberry staff sign-in.
  const CFG = { api: '/api', tokenKey: null, signInUrl: null, backUrl: null, backLabel: null, ...(window.CDR_STUDIO_CONFIG || {}) };
  const $ = (id) => document.getElementById(id);
  const el = {
    fileInput: $('file-input'), engine: $('engine'), list: $('file-list'), filesEmpty: $('files-empty'),
    toolbar: $('toolbar'), pageNav: $('page-nav'), pageLabel: $('page-label'), prev: $('prev-page'), next: $('next-page'),
    zoomGroup: $('zoom-group'), viewGroup: $('view-group'), zoomLabel: $('zoom-label'), crop: $('crop'), background: $('background'),
    banner: $('banner'), stage: $('stage'), canvas: $('canvas'), welcome: $('welcome'), spinner: $('spinner'), spinnerText: $('spinner-text'),
    panel: $('panel'), format: $('format'), sizeFields: $('size-fields'), outW: $('out-width'), outH: $('out-height'),
    formatNote: $('format-note'), exportBtn: $('export-btn'), exportStatus: $('export-status'),
    exportDrawing: $('export-drawing'), exportRecords: $('export-records'), recordsFormats: $('records-formats'),
    quickSvg: $('quick-svg'), quickPng: $('quick-png'), quickScale: $('quick-scale'),
    details: $('details'), warnings: $('warnings'), previewsSection: $('previews-section'), previews: $('previews'),
    records: $('records'), recordsTable: $('records-table'), recordsCount: $('records-count'), recordsFilter: $('records-filter'),
    recordsPrev: $('records-prev'), recordsNext: $('records-next'), recordsRange: $('records-range'), recordsTitle: $('records-title'),
    dropOverlay: $('drop-overlay'),
  };

  const state = {
    status: null,
    files: [],        // { key, id, name, info, loading, error, svgText, records }
    active: null,     // key
    view: null,       // { type: 'svg'|'image', node, slides, page, unitsPerPx, fullVB, vb }
    zoom: 1, panX: 0, panY: 0,
    recordsPage: 0,
  };
  const ROWS_PER_PAGE = 200;
  let keySeq = 0;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);
  const fmtDate = (s) => {
    if (!s) return '';
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleString();
  };
  const activeFile = () => state.files.find((f) => f.key === state.active) || null;
  const baseName = (name) => name.replace(/\.[^.]+$/, '') || 'drawing';

  function authToken() {
    if (!CFG.tokenKey) return null;
    try { return JSON.parse(localStorage.getItem(CFG.tokenKey)); } catch { return null; }
  }

  async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const token = authToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(CFG.api + path, { ...opts, headers });
    if (res.status === 401 && CFG.signInUrl) {
      needSignIn();
      throw new Error('Please sign in first.');
    }
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      throw new Error(msg);
    }
    return res;
  }

  function needSignIn() {
    showWelcome();
    el.welcome.querySelector('h1').textContent = 'Please sign in first';
    el.welcome.querySelector('p').innerHTML = `<a class="link" href="${esc(CFG.signInUrl)}">Sign in</a>, then open this page again.`;
    el.engine.textContent = 'Signed out';
    el.engine.className = 'pill bad';
  }

  /** Images need the sign-in header too, so load them as blobs. Cached per file. */
  async function previewUrl(f, index) {
    f.previewUrls = f.previewUrls || {};
    if (!f.previewUrls[index]) {
      f.previewUrls[index] = api(`/files/${f.id}/preview/${index}`).then(async (r) => URL.createObjectURL(await r.blob()));
      f.previewUrls[index].catch(() => delete f.previewUrls[index]);
    }
    return f.previewUrls[index];
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function setStatus(msg, isError = false) {
    el.exportStatus.textContent = msg;
    el.exportStatus.classList.toggle('error', isError);
  }

  function spinner(on, text = 'Rendering…') {
    el.spinner.hidden = !on;
    el.spinnerText.textContent = text;
  }

  // ---------- engine status ----------
  async function loadStatus() {
    try {
      state.status = await (await api('/status')).json();
    } catch (err) {
      el.engine.textContent = 'Server not reachable';
      el.engine.className = 'pill bad';
      return;
    }
    const lo = state.status.libreoffice;
    el.engine.textContent = lo ? `Renderer: ${lo.version || 'LibreOffice'}` : 'LibreOffice not found: previews only';
    el.engine.className = `pill ${lo ? 'ok' : 'bad'}`;
    el.engine.title = lo ? lo.path : 'Install LibreOffice to render and convert drawings';
    el.format.innerHTML = state.status.formats.map((f) => `<option value="${f.id}">${esc(f.id.toUpperCase())}: ${esc(f.label)}</option>`).join('');
    el.format.value = 'pdf';
    el.recordsFormats.innerHTML = state.status.recordFormats.map((f) => `<button data-format="${f}">${f.toUpperCase()}</button>`).join('');
    updateFormatUi();
  }

  function updateFormatUi() {
    const f = state.status?.formats.find((x) => x.id === el.format.value);
    if (!f) return;
    el.sizeFields.hidden = !f.raster;
    const pages = state.view?.slides?.length || activeFile()?.info?.pageCount || 1;
    el.formatNote.textContent = f.raster
      ? `Image of the first page${pages > 1 ? ' (use “This page only” for other pages)' : ''}. Leave the size empty for the original page size, or set one side and the other follows.`
      : f.allPages ? 'Keeps every page and stays sharp at any size.' : 'Vector file of the first page.';
  }

  // ---------- opening files ----------
  async function openFiles(fileList) {
    for (const file of fileList) {
      const entry = { key: ++keySeq, name: file.name, loading: true, info: null };
      state.files.push(entry);
      renderList();
      if (!state.active || state.files.length === 1) select(entry.key);
      try {
        const res = await api(`/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
        const info = await res.json();
        Object.assign(entry, { id: info.id, info, loading: false });
      } catch (err) {
        Object.assign(entry, { loading: false, error: err.message });
      }
      renderList();
      if (state.active === entry.key) select(entry.key);
    }
  }

  function renderList() {
    el.filesEmpty.hidden = state.files.length > 0;
    el.list.innerHTML = state.files.map((f) => `
      <li data-key="${f.key}" class="${f.key === state.active ? 'active' : ''}" title="${esc(f.name)}">
        <div class="meta">
          <div class="name">${esc(f.name)}</div>
          <div class="kind">${f.loading ? 'Opening…' : f.error ? 'Could not open' : esc(f.info.label)}</div>
        </div>
        ${f.loading ? '<span class="busy" aria-label="Loading"></span>' : `<button class="close" data-close="${f.key}" title="Close" aria-label="Close ${esc(f.name)}">×</button>`}
      </li>`).join('');
  }

  async function closeFile(key) {
    const f = state.files.find((x) => x.key === key);
    if (!f) return;
    state.files = state.files.filter((x) => x !== f);
    if (f.id) api(`/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
    Object.values(f.previewUrls || {}).forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {}));
    if (state.active === key) {
      state.active = null;
      const next = state.files[state.files.length - 1];
      if (next) select(next.key);
      else showWelcome();
    }
    renderList();
  }

  function showWelcome() {
    state.view = null;
    el.canvas.innerHTML = '';
    el.welcome.hidden = false;
    el.toolbar.hidden = true;
    el.panel.hidden = true;
    el.banner.hidden = true;
    el.records.hidden = true;
    el.stage.hidden = false;
    spinner(false);
  }

  // ---------- selecting / rendering ----------
  let renderToken = 0;
  async function select(key) {
    state.active = key;
    renderList();
    const f = activeFile();
    const token = ++renderToken;
    state.view = null;
    el.canvas.innerHTML = '';
    el.welcome.hidden = true;
    el.banner.hidden = true;
    setStatus('');
    if (!f) return showWelcome();
    if (f.loading) {
      el.panel.hidden = true;
      el.toolbar.hidden = true;
      el.records.hidden = true;
      el.stage.hidden = false;
      return spinner(true, 'Reading file…');
    }
    if (f.error) {
      spinner(false);
      el.panel.hidden = true;
      el.toolbar.hidden = true;
      el.records.hidden = true;
      el.stage.hidden = false;
      return banner(`Could not open ${f.name}: ${f.error}`);
    }

    renderDetails(f);
    el.panel.hidden = false;
    const isRecords = Boolean(f.info.records);
    el.exportDrawing.hidden = isRecords;
    el.exportRecords.hidden = !isRecords;

    if (isRecords) {
      spinner(false);
      el.toolbar.hidden = true;
      el.stage.hidden = true;
      el.records.hidden = false;
      return showRecords(f, token);
    }
    el.records.hidden = true;
    el.stage.hidden = false;
    el.toolbar.hidden = false;
    el.exportBtn.disabled = !(f.info.renderable && state.status?.libreoffice);
    el.quickSvg.disabled = true;
    el.quickPng.disabled = true;

    const canRender = f.info.renderable && (state.status?.libreoffice || f.info.kind === 'svg');
    el.quickSvg.closest('details').hidden = !canRender;
    if (canRender) {
      spinner(true, 'Rendering drawing…');
      try {
        if (!f.svgText) f.svgText = await (await api(`/files/${f.id}/view.svg`)).text();
        if (token !== renderToken) return;
        showSvg(f.svgText);
        spinner(false);
        return;
      } catch (err) {
        if (token !== renderToken) return;
        spinner(false);
        if (showBestPreview(f)) banner(`The drawing could not be rendered (${err.message}). Showing the preview image saved inside the file.`);
        else banner(`The drawing could not be rendered: ${err.message}`);
        return;
      }
    }
    spinner(false);
    if (!f.info.renderable) {
      el.toolbar.hidden = true;
      banner(f.info.warnings[0] || 'This file cannot be displayed.');
      showBestPreview(f);
      return;
    }
    if (showBestPreview(f)) banner('LibreOffice is not installed, so this is the small preview image saved inside the file. Install LibreOffice to see the full drawing and convert it.');
    else banner('LibreOffice is not installed and this file has no embedded preview. Install LibreOffice to view and convert it.');
  }

  function banner(text) {
    el.banner.textContent = text;
    el.banner.hidden = false;
  }

  function showBestPreview(f) {
    const previews = f.info.previews || [];
    if (!previews.length) return false;
    const best = [...previews].sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))[0];
    showImage(previewUrl(f, best.index));
    return true;
  }

  function sanitizeSvg(text) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('The rendered SVG could not be read');
    doc.querySelectorAll('script, foreignObject, iframe, embed, object').forEach((n) => n.remove());
    for (const n of doc.querySelectorAll('*')) {
      for (const a of [...n.attributes]) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on')) n.removeAttribute(a.name);
        else if ((name === 'href' || name === 'xlink:href') && !/^(#|data:image\/)/i.test(a.value.trim())) n.removeAttribute(a.name);
      }
    }
    return document.importNode(root, true);
  }

  const UNIT_PX = { px: 1, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 96 / 72, pc: 16 };
  function lengthPx(v) {
    const m = String(v || '').trim().match(/^([\d.]+)\s*(px|mm|cm|in|pt|pc)?$/);
    return m ? Number(m[1]) * UNIT_PX[m[2] || 'px'] : 0;
  }

  function showSvg(text) {
    const svg = sanitizeSvg(text);
    el.canvas.innerHTML = '';
    el.canvas.append(svg);
    let vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const wPx = lengthPx(svg.getAttribute('width'));
    const hPx = lengthPx(svg.getAttribute('height'));
    if (vb.length !== 4 || vb.some(Number.isNaN) || !vb[2]) {
      const box = svg.getBBox();
      vb = [0, 0, wPx || box.x + box.width || 800, hPx || box.y + box.height || 600];
    }
    svg.setAttribute('viewBox', vb.join(' '));
    svg.removeAttribute('x');
    svg.removeAttribute('y');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const slides = [...svg.querySelectorAll('g.Slide')];
    state.view = {
      type: 'svg', node: svg, slides, page: 0,
      unitsPerPx: wPx ? vb[2] / wPx : 1,
      fullVB: vb, vb: vb.slice(),
    };
    el.quickSvg.disabled = false;
    el.quickPng.disabled = false;
    el.viewGroup.hidden = false;
    showPage(0);
    updateFormatUi();
  }

  async function showImage(srcOrPromise) {
    const token = renderToken;
    let src;
    try {
      src = await srcOrPromise;
    } catch (err) {
      return banner(`The preview could not be loaded: ${err.message}`);
    }
    if (token !== renderToken) return;
    const img = new Image();
    img.alt = 'Embedded preview';
    img.onload = () => {
      state.view = { type: 'image', node: img, slides: [], page: 0, w: img.naturalWidth, h: img.naturalHeight };
      el.toolbar.hidden = false;
      el.pageNav.hidden = true;
      el.viewGroup.hidden = true;
      fit();
    };
    el.canvas.innerHTML = '';
    el.canvas.append(img);
    img.src = src;
  }

  function showPage(i) {
    const v = state.view;
    if (!v || v.type !== 'svg') return;
    const n = Math.max(1, v.slides.length);
    v.page = Math.min(Math.max(0, i), n - 1);
    v.slides.forEach((s, idx) => { s.style.display = idx === v.page ? '' : 'none'; });
    el.pageNav.hidden = n < 2;
    el.pageLabel.textContent = `Page ${v.page + 1} of ${n}`;
    el.prev.disabled = v.page === 0;
    el.next.disabled = v.page === n - 1;
    applyCrop();
    fit();
  }

  function applyCrop() {
    const v = state.view;
    if (!v || v.type !== 'svg') return;
    v.vb = v.fullVB.slice();
    if (el.crop.checked) {
      try {
        const target = v.slides[v.page]?.querySelector('g.Page') || v.slides[v.page] || v.node;
        const b = target.getBBox();
        if (b.width > 0 && b.height > 0) {
          const pad = Math.max(b.width, b.height) * 0.02;
          v.vb = [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad];
        }
      } catch { /* not measurable: keep the full page */ }
    }
    v.node.setAttribute('viewBox', v.vb.join(' '));
  }

  // ---------- zoom & pan ----------
  function contentSize() {
    const v = state.view;
    if (!v) return { w: 1, h: 1 };
    if (v.type === 'image') return { w: v.w, h: v.h };
    return { w: v.vb[2] / v.unitsPerPx, h: v.vb[3] / v.unitsPerPx };
  }

  function layout() {
    const v = state.view;
    if (!v) return;
    const { w, h } = contentSize();
    v.node.style.width = `${w * state.zoom}px`;
    v.node.style.height = `${h * state.zoom}px`;
    if (v.type === 'svg') {
      v.node.setAttribute('width', w * state.zoom);
      v.node.setAttribute('height', h * state.zoom);
    }
    el.canvas.style.transform = `translate(${state.panX}px, ${state.panY}px)`;
    el.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function fit() {
    const { w, h } = contentSize();
    const sw = el.stage.clientWidth;
    const sh = el.stage.clientHeight;
    const z = Math.min((sw - 48) / w, (sh - 48) / h);
    state.zoom = Math.max(0.01, Math.min(z, 64));
    state.panX = (sw - w * state.zoom) / 2;
    state.panY = (sh - h * state.zoom) / 2;
    layout();
  }

  function zoomTo(z, cx = el.stage.clientWidth / 2, cy = el.stage.clientHeight / 2) {
    z = Math.max(0.01, Math.min(z, 64));
    state.panX = cx - (cx - state.panX) * (z / state.zoom);
    state.panY = cy - (cy - state.panY) * (z / state.zoom);
    state.zoom = z;
    layout();
  }

  el.stage.addEventListener('wheel', (e) => {
    if (!state.view) return;
    e.preventDefault();
    const r = el.stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || !e.shiftKey) {
      zoomTo(state.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    } else {
      state.panX -= e.deltaX || e.deltaY;
      layout();
    }
  }, { passive: false });

  let drag = null;
  el.stage.addEventListener('pointerdown', (e) => {
    if (!state.view || e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, px: state.panX, py: state.panY };
    el.stage.setPointerCapture(e.pointerId);
    el.stage.classList.add('panning');
  });
  el.stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    state.panX = drag.px + e.clientX - drag.x;
    state.panY = drag.py + e.clientY - drag.y;
    layout();
  });
  const endDrag = () => { drag = null; el.stage.classList.remove('panning'); };
  el.stage.addEventListener('pointerup', endDrag);
  el.stage.addEventListener('pointercancel', endDrag);
  el.stage.addEventListener('dblclick', () => state.view && fit());

  $('zoom-in').onclick = () => zoomTo(state.zoom * 1.25);
  $('zoom-out').onclick = () => zoomTo(state.zoom / 1.25);
  $('zoom-fit').onclick = fit;
  $('zoom-100').onclick = () => zoomTo(1);
  el.prev.onclick = () => showPage(state.view.page - 1);
  el.next.onclick = () => showPage(state.view.page + 1);
  el.crop.onchange = () => { applyCrop(); fit(); };
  el.background.onchange = () => { el.stage.className = `stage ${el.background.value}`; };
  window.addEventListener('resize', () => state.view && layout());

  document.addEventListener('keydown', (e) => {
    if (!state.view || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    if (e.key === '+' || e.key === '=') zoomTo(state.zoom * 1.25);
    else if (e.key === '-') zoomTo(state.zoom / 1.25);
    else if (e.key === '0') fit();
    else if (e.key === '1') zoomTo(1);
    else if (e.key === 'PageDown' || e.key === 'ArrowRight') showPage(state.view.page + 1);
    else if (e.key === 'PageUp' || e.key === 'ArrowLeft') showPage(state.view.page - 1);
    else return;
    e.preventDefault();
  });

  // ---------- details ----------
  function renderDetails(f) {
    const i = f.info;
    const m = i.metadata || {};
    const rows = [
      ['File', f.name],
      ['Type', i.label],
      ['Size', fmtBytes(i.size)],
      i.kind === 'cdr' && ['Format', i.container === 'zip' ? 'ZIP container (X4 or later)' : 'RIFF (X3 or earlier)'],
      ['Pages', i.pageCount],
      ['Title', m.title], ['Subject', m.subject], ['Author', m.author], ['Last saved by', m.lastAuthor],
      ['Saved with', m.savedWith && m.build ? `${m.savedWith} (build ${m.build})` : m.savedWith],
      ['Created', fmtDate(m.created)], ['Modified', fmtDate(m.modified)],
      ['Keywords', m.keywords], ['Notes', m.notes],
      m.fonts?.length && ['Fonts', `${m.fonts.join(', ')}${m.fontsEmbedded ? ' (embedded in file)' : ''}`],
      i.records && ['Calls', i.records.rowCount.toLocaleString()],
      i.records && ['Columns', i.records.columns.length],
      i.records?.format === 'asterisk' && ['Layout', 'Asterisk Master.csv'],
    ].filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '');
    el.details.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    const warnings = [...(i.warnings || [])];
    if (m.fonts?.length && i.kind === 'cdr') warnings.push('Text uses the fonts listed above. Fonts that are not installed on this computer are replaced with similar ones in the view and in exports.');
    el.warnings.innerHTML = warnings.map((w) => `<li>${esc(w)}</li>`).join('');

    const previews = i.previews || [];
    el.previewsSection.hidden = !previews.length;
    el.previews.innerHTML = previews.map((p) => `
      <figure>
        <button class="thumb" data-preview="${p.index}" title="Show this preview"><img data-index="${p.index}" alt="${esc(p.name)}"></button>
        <figcaption><span>${esc(p.name)}${p.width ? ` · ${p.width}×${p.height}` : ''}</span><button class="linkbtn" data-save="${p.index}">Save</button></figcaption>
      </figure>`).join('');
    for (const img of el.previews.querySelectorAll('img[data-index]')) {
      previewUrl(f, Number(img.dataset.index)).then((u) => { img.src = u; }).catch(() => {});
    }
  }

  el.previews.addEventListener('click', async (e) => {
    const f = activeFile();
    const save = e.target.closest('[data-save]');
    if (save && f) {
      const p = f.info.previews[Number(save.dataset.save)];
      try {
        const blob = await (await api(`/files/${f.id}/preview/${p.index}`)).blob();
        download(blob, `${baseName(f.name)}-${p.name.replace(/[^\w-]+/g, '-').toLowerCase()}.${p.ext}`);
      } catch (err) {
        setStatus(err.message, true);
      }
      return;
    }
    const b = e.target.closest('[data-preview]');
    if (!b || !f) return;
    el.banner.textContent = 'Showing an embedded preview image. Click the file in the list to return to the drawing.';
    el.banner.hidden = false;
    showImage(previewUrl(f, Number(b.dataset.preview)));
  });

  // ---------- export ----------
  el.format.onchange = updateFormatUi;
  el.exportBtn.onclick = async () => {
    const f = activeFile();
    if (!f) return;
    const fmt = el.format.value;
    const params = new URLSearchParams();
    if (!el.sizeFields.hidden) {
      if (el.outW.value) params.set('width', el.outW.value);
      if (el.outH.value) params.set('height', el.outH.value);
    }
    el.exportBtn.disabled = true;
    setStatus(`Converting to ${fmt.toUpperCase()}…`);
    try {
      const res = await api(`/files/${f.id}/export/${fmt}?${params}`);
      download(await res.blob(), `${baseName(f.name)}.${fmt}`);
      setStatus(`Saved ${baseName(f.name)}.${fmt}`);
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      el.exportBtn.disabled = false;
    }
  };

  function currentPageSvg(scale = 1) {
    const v = state.view;
    const clone = v.node.cloneNode(true);
    clone.querySelectorAll('g.Slide').forEach((s, idx) => { if (idx !== v.page) s.remove(); else s.style.display = ''; });
    const w = (v.vb[2] / v.unitsPerPx) * scale;
    const h = (v.vb[3] / v.unitsPerPx) * scale;
    clone.setAttribute('viewBox', v.vb.join(' '));
    clone.setAttribute('width', w);
    clone.setAttribute('height', h);
    clone.removeAttribute('style');
    if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
    return { text, w: Math.round(w), h: Math.round(h) };
  }

  function pageSuffix() {
    const v = state.view;
    return v.slides.length > 1 ? `-page${v.page + 1}` : '';
  }

  el.quickSvg.onclick = () => {
    const f = activeFile();
    if (!state.view || state.view.type !== 'svg') return;
    const { text } = currentPageSvg(1);
    download(new Blob([text], { type: 'image/svg+xml' }), `${baseName(f.name)}${pageSuffix()}.svg`);
    setStatus('Saved SVG of this page');
  };

  el.quickPng.onclick = async () => {
    const f = activeFile();
    if (!state.view || state.view.type !== 'svg') return;
    const scale = Number(el.quickScale.value) || 1;
    const { text, w, h } = currentPageSvg(scale);
    if (w * h > 268e6) return setStatus('That is too large for the browser; pick a smaller scale.', true);
    setStatus('Drawing PNG…');
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('The browser could not draw this page')); img.src = url; });
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('The image is too large; pick a smaller scale');
      download(blob, `${baseName(f.name)}${pageSuffix()}.png`);
      setStatus(`Saved PNG (${w}×${h})`);
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  el.recordsFormats.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-format]');
    const f = activeFile();
    if (!b || !f) return;
    try {
      setStatus('Preparing…');
      const res = await api(`/files/${f.id}/export/${b.dataset.format}`);
      download(await res.blob(), `${baseName(f.name)}.${b.dataset.format}`);
      setStatus(`Saved ${baseName(f.name)}.${b.dataset.format}`);
    } catch (err) {
      setStatus(err.message, true);
    }
  });

  // ---------- call detail records ----------
  async function showRecords(f, token) {
    el.recordsTitle.textContent = f.name;
    if (!f.records) {
      el.recordsCount.textContent = 'Loading…';
      const all = [];
      let columns = [];
      let total = Infinity;
      while (all.length < total) {
        const data = await (await api(`/files/${f.id}/records?offset=${all.length}&limit=5000`)).json();
        columns = data.columns;
        total = data.total;
        all.push(...data.rows);
        if (!data.rows.length) break;
      }
      f.records = { columns, rows: all };
      if (token !== renderToken) return;
    }
    state.recordsPage = 0;
    el.recordsFilter.value = '';
    drawRecords();
  }

  function filteredRows() {
    const f = activeFile();
    const q = el.recordsFilter.value.trim().toLowerCase();
    const rows = f.records.rows;
    return q ? rows.filter((r) => r.some((v) => v.toLowerCase().includes(q))) : rows;
  }

  function drawRecords() {
    const f = activeFile();
    if (!f?.records) return;
    const rows = filteredRows();
    const pages = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
    state.recordsPage = Math.min(state.recordsPage, pages - 1);
    const start = state.recordsPage * ROWS_PER_PAGE;
    const slice = rows.slice(start, start + ROWS_PER_PAGE);
    const numeric = /^-?\d+(\.\d+)?$/;
    el.recordsTable.innerHTML = `<thead><tr>${f.records.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${slice.map((r) => `<tr>${r.map((v) => `<td${numeric.test(v) ? ' class="num"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>`;
    el.recordsCount.textContent = `${f.records.rows.length.toLocaleString()} calls`;
    el.recordsRange.textContent = rows.length ? `${(start + 1).toLocaleString()}–${(start + slice.length).toLocaleString()} of ${rows.length.toLocaleString()}` : 'No matching rows';
    el.recordsPrev.disabled = state.recordsPage === 0;
    el.recordsNext.disabled = state.recordsPage >= pages - 1;
  }
  el.recordsFilter.oninput = () => { state.recordsPage = 0; drawRecords(); };
  el.recordsPrev.onclick = () => { state.recordsPage--; drawRecords(); };
  el.recordsNext.onclick = () => { state.recordsPage++; drawRecords(); };

  // ---------- file list, picker, drag & drop ----------
  el.list.addEventListener('click', (e) => {
    const close = e.target.closest('[data-close]');
    if (close) return closeFile(Number(close.dataset.close));
    const li = e.target.closest('li[data-key]');
    if (li) select(Number(li.dataset.key));
  });
  el.fileInput.onchange = () => {
    openFiles([...el.fileInput.files]);
    el.fileInput.value = '';
  };
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    dragDepth++;
    el.dropOverlay.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) el.dropOverlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dropOverlay.hidden = true;
    if (e.dataTransfer?.files?.length) openFiles([...e.dataTransfer.files]);
  });

  if (CFG.backUrl) {
    const back = document.getElementById('back-link');
    back.href = CFG.backUrl;
    back.textContent = CFG.backLabel || 'Back';
    back.hidden = false;
  }
  if (CFG.title) document.title = CFG.title;
  if (CFG.privacyNote) document.getElementById('privacy-note').textContent = CFG.privacyNote;

  showWelcome();
  if (CFG.tokenKey && !authToken()) needSignIn();
  else loadStatus();
})();
