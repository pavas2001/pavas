// Today's backup: the orders this device saved while it was online. Opens even when the server is down.
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let D = null;
  try { D = JSON.parse(localStorage.getItem('pb.dayCache') || 'null'); } catch { D = null; }
  const todayLocal = new Date().toLocaleDateString('en-CA');
  if (D && D.day < todayLocal) { try { localStorage.removeItem('pb.dayCache'); } catch { /* ignore */ } D = null; }   // only one day is kept
  const view = $('#view');
  if (!D) {
    view.innerHTML = `<div class="card empty" style="max-width:640px;margin:30px auto"><h2>No backup on this device yet</h2>
      <p>Pixberry saves today's orders here while the Kitchen, Tables or POS screens are open. Once the server is back, open Pixberry and the backup refills itself.</p>
      <a class="btn primary" href="admin.php">Open Pixberry</a></div>`;
    return;
  }
  const cur = D.currency || '₹';
  const money = n => cur + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const time = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const kind = k => ({ dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' }[k] || k);
  const orders = D.orders.filter(o => o.status !== 'cancelled').sort((a, b) => b.number - a.number);
  const paid = orders.filter(o => o.paid), open = orders.filter(o => !o.paid);
  let filter = 'all', q = '';
  const halves = tax => { const cg = Math.floor(Math.round(tax * 100) / 2) / 100; return [cg, Math.round((tax - cg) * 100) / 100]; };
  function printBill(o) {
    const b = D.bill || {}, g = D.gst || {};
    const body = `<h1>${esc(D.cafe)}</h1><div class="c">${esc(b.address || '')}${b.phone ? '<br>Ph: ' + esc(b.phone) : ''}${b.gstin && g.on !== false ? '<br>GSTIN: ' + esc(b.gstin) : ''}</div><hr>
      <table><tr><td>Bill #${o.number}</td><td class="r">${new Date(o.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td></tr>
      <tr><td>${esc(kind(o.kind))}${o.kind === 'dine_in' ? ' · ' + esc(o.table) : ''}</td><td class="r">${o.paid ? 'PAID' : 'UNPAID'}</td></tr></table>
      ${o.customer || o.phone ? `<div>${esc(o.customer || '')} ${esc(o.phone || '')}</div>` : ''}<hr>
      <table>${o.items.map(l => `<tr><td>${esc(l.name)}<br>${l.qty} × ${money(l.price)}</td><td class="r">${money(l.qty * l.price)}</td></tr>`).join('')}</table><hr>
      <table><tr><td>Subtotal</td><td class="r">${money(o.sub)}</td></tr>${o.discount ? `<tr><td>Discount</td><td class="r">−${money(o.discount)}</td></tr>` : ''}
      ${o.tax && g.on !== false ? Object.entries(o.gst_info && Object.keys(o.gst_info).length ? o.gst_info : { [g.rate]: o.tax }).map(([k, v]) => `<tr><td>CGST ${k / 2}%</td><td class="r">${money(halves(v)[0])}</td></tr><tr><td>SGST ${k / 2}%</td><td class="r">${money(halves(v)[1])}</td></tr>`).join('') : ''}
      <tr class="big"><td>TOTAL</td><td class="r">${money(o.total)}</td></tr></table><hr><div class="c">${esc(b.footer || 'Thank you!')}</div><div class="c" style="font-size:10px">(printed from the offline backup)</div>`;
    const f = $('#printFrame'), d = f.contentDocument;
    d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:80mm auto;margin:3mm}body{font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;width:72mm;margin:0;color:#000}
      h1{font-size:16px;text-align:center;margin:0}.c{text-align:center}.r{text-align:right}hr{border:0;border-top:1px dashed #000;margin:6px 0}table{width:100%;border-collapse:collapse}td{vertical-align:top}.big td{font-size:15px;font-weight:700}</style></head><body>${body}</body></html>`);
    d.close(); setTimeout(() => { if (window.PixberryApp && window.PixberryApp.print) { window.PixberryApp.print('<!doctype html>' + d.documentElement.outerHTML); return; } f.contentWindow.focus(); f.contentWindow.print(); }, 200);
  }
  function draw() {
    const qq = q.trim().toLowerCase();
    const list = (filter === 'open' ? open : filter === 'paid' ? paid : orders).filter(o => !qq || [o.number, o.table, o.customer, o.phone, ...o.items.map(l => l.name)].join(' ').toLowerCase().includes(qq));
    view.innerHTML = `<div class="grid">
      <p class="banner warn" style="margin:0"><b>Saved on this device at ${time(D.saved_at)}</b> (${new Date(D.saved_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}). Orders made after that, or on other devices, may be missing. This copy clears itself tomorrow.</p>
      <div class="kpis"><div class="kpi"><div class="l">Bills today</div><div class="v">${orders.length}</div></div>
        <div class="kpi"><div class="l">Paid</div><div class="v">${money(paid.reduce((a, o) => a + o.total, 0))}</div><div class="d">${paid.length} bills</div></div>
        <div class="kpi"><div class="l">Still to collect</div><div class="v">${money(open.reduce((a, o) => a + o.total, 0))}</div><div class="d">${open.length} open bills</div></div></div>
      <div class="card"><div class="row"><div class="seg">${[['all', 'All'], ['open', 'Not paid'], ['paid', 'Paid']].map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="grow"><input id="q" placeholder="Search table, phone, name or dish" value="${esc(q)}" aria-label="Search"></label></div></div>
      <div class="qo-list">${list.map(o => `<div class="card"><div class="card-h"><div><b style="font-size:18px">${o.kind === 'dine_in' ? 'Table ' + esc(o.table) : esc(kind(o.kind))}</b> <span class="faint">Bill #${o.number} · ${time(o.created_at)}</span></div>
          ${o.paid ? `<span class="chip ok">Paid${o.method ? ' · ' + esc(o.method) : ''}</span>` : '<span class="chip alert">Not paid</span>'}</div>
          ${o.customer || o.phone ? `<div class="muted">${esc([o.customer, o.phone].filter(Boolean).join(' · '))}</div>` : ''}
          <ul class="qo-items">${o.items.map(l => `<li><b>${l.qty}×</b> ${esc(l.name)}${l.note ? ` <span class="note">— ${esc(l.note)}</span>` : ''}<span class="num">${money(l.qty * l.price)}</span></li>`).join('')}</ul>
          <div class="row between"><b class="num" style="font-size:18px">${money(o.total)}</b><button class="btn sm" data-p="${o.id}">Print bill</button></div></div>`).join('') || '<div class="card empty">No bills match.</div>'}</div></div>`;
    $('#q').oninput = e => { q = e.target.value; const pos = e.target.selectionStart; draw(); const i = $('#q'); i.focus(); i.setSelectionRange(pos, pos); };
  }
  view.addEventListener('click', e => {
    const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; draw(); }
    const p = e.target.closest('[data-p]'); if (p) printBill(D.orders.find(o => o.id === Number(p.dataset.p)));
  });
  draw();
})();
