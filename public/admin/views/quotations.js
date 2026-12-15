// Quotations: price quotes for catering, events and bulk orders — build from the menu or custom lines,
// print / share a link, let the customer accept online, then convert to an order for billing.
import { api, can } from '/assets/staff.js';
import { onLive, getSettings } from '/admin/app.js';
import { esc, $, $$, money, rupees, paise, modal, formModal, confirmBox, tableHtml, chip, toast, today } from '/admin/ui.js';
import { fmtDate } from '/assets/lib.js';
import { openOrder } from '/admin/views/orderpanel.js';

const STATUS = { draft: ['Draft', ''], sent: ['Sent', 'info'], accepted: ['Accepted', 'ok'], declined: ['Declined', 'bad'], expired: ['Expired', 'warn'], converted: ['Converted', 'brand'] };
const qChip = s => chip(STATUS[s]?.[0] || s, STATUS[s]?.[1] || '');
const fmtDay = d => (d ? new Date(`${d}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtQty = n => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });
const linkFor = q => `${location.origin}/q/${q.public_key}`;

// Same rules as the server (server/quotes.js › computeTotals), for the live preview while editing.
function totals(lines, dtype, dval, tax) {
  const subtotal = lines.reduce((s, l) => s + Math.round((Number(l.qty) || 0) * (Number(l.unit_price) || 0)), 0);
  let discount = 0;
  if (dtype === 'percent') discount = Math.round(subtotal * Math.min(100, Math.max(0, dval || 0)) / 100);
  else if (dtype === 'flat') discount = Math.min(Math.max(0, dval || 0), subtotal);
  let t = 0, total = subtotal - discount;
  if (tax.enabled && tax.rate > 0) {
    if (tax.mode === 'inclusive') t = Math.round(total - total / (1 + tax.rate / 100));
    else { t = Math.round(total * tax.rate / 100); total += t; }
  }
  let round_off = 0;
  if (tax.rounding) { round_off = Math.round(total / 100) * 100 - total; total += round_off; }
  return { subtotal, discount, tax: t, round_off, total };
}

export async function render(el) {
  const settings = await getSettings();
  const taxCfg = { ...settings.tax, rounding: !!settings.rounding };
  let rows = [], summary = null, items = [], status = '', q = '';
  const itemsReady = api('GET', '/items').then(x => { items = x.filter(i => i.available); }).catch(() => { items = []; });

  el.innerHTML = `<div class="kpis" id="qk"></div>
    <div class="toolbar">
      <button class="btn primary" data-new>＋ New quotation</button>
      <input type="search" id="qs" placeholder="Search number, customer, company, title…" aria-label="Search quotations">
      <select id="qf" aria-label="Status"><option value="">All statuses</option>${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select>
      ${can('settings.manage') ? '<button class="btn ghost" data-cfg title="Numbering, validity and default terms">⚙️ Quote settings</button>' : ''}
    </div><div id="ql"></div>`;

  async function load() {
    [rows, summary] = await Promise.all([api('GET', `/quotations?${new URLSearchParams({ status, q })}`), api('GET', '/quotations/summary')]);
    draw();
  }
  function draw() {
    $('#qk').innerHTML = `
      <div class="kpi"><div class="l">Awaiting reply</div><div class="v">${money(summary.open.total)}</div><div class="d">${summary.open.n} sent quotation${summary.open.n === 1 ? '' : 's'}</div></div>
      <div class="kpi"><div class="l">Drafts</div><div class="v">${summary.drafts.n}</div><div class="d">${money(summary.drafts.total)}</div></div>
      <div class="kpi"><div class="l">Won</div><div class="v">${money(summary.won.total)}</div><div class="d">${summary.won.n} accepted or converted</div></div>
      <div class="kpi"><div class="l">Win rate</div><div class="v">${summary.win_rate == null ? '—' : `${summary.win_rate}%`}</div><div class="d">of decided quotations</div></div>`;
    const soon = d => d && d >= today() && d <= new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    $('#ql').innerHTML = tableHtml([
      { label: 'Quotation', render: r => `<b>${esc(r.number)}</b><div class="faint">${esc(fmtDate(r.created_at))}</div>` },
      { label: 'Customer', render: r => `${esc(r.customer_name)}${r.company ? `<div class="faint">${esc(r.company)}</div>` : ''}` },
      { label: 'For', render: r => `${esc(r.title || `${r.line_count} line${r.line_count === 1 ? '' : 's'}`)}${r.event_date ? `<div class="faint">${esc(fmtDay(r.event_date))}${r.guests ? ` · ${r.guests} guests` : ''}</div>` : ''}` },
      { label: 'Total', render: r => money(r.total), r: 1 },
      { label: 'Valid until', render: r => `${esc(fmtDay(r.valid_until))}${r.status === 'sent' && soon(r.valid_until) ? ' <span class="chip warn">soon</span>' : ''}` },
      { label: 'Status', render: r => `${qChip(r.status)}${r.status === 'sent' ? `<div class="faint">${r.viewed_at ? `Viewed ${esc(fmtDate(r.viewed_at))}` : 'Not opened yet'}</div>` : ''}${r.order_number ? `<div class="faint">Order #${r.order_number}</div>` : ''}` },
      { label: '', render: r => `<button class="btn sm ghost" data-open="${r.id}">Open</button>` },
    ], rows, { empty: status || q ? 'No quotations match.' : 'No quotations yet. Create one for a catering order, party or bulk order.', rowAttr: r => `data-row="${r.id}" style="cursor:pointer"` });
  }

  // ---------- Editor ----------
  async function editor(quote = null) {
    await itemsReady;
    const v = quote || { valid_until: '', discount_type: null, discount_value: 0, lines: [{}], terms: settings.quotations?.terms || '' };
    const lineRow = (l = {}) => `<tr class="ql" data-item="${l.item_id || ''}">
      <td><input data-d list="qItems" value="${esc(l.description || '')}" placeholder="Menu item or custom description" aria-label="Description">
        <input data-x value="${esc(l.details || '')}" placeholder="Details (optional)" aria-label="Details" style="margin-top:4px;font-size:12.5px;min-height:30px"></td>
      <td><input data-q type="number" step="any" min="0" value="${l.qty ?? 1}" aria-label="Quantity" style="width:80px"></td>
      <td><input data-u value="${esc(l.unit || '')}" placeholder="pcs" aria-label="Unit" style="width:70px"></td>
      <td><input data-p type="number" step="0.01" min="0" value="${esc(rupees(l.unit_price))}" aria-label="Rate" style="width:100px"></td>
      <td class="r num" data-t></td>
      <td><button class="btn sm ghost" data-rm aria-label="Remove line">✕</button></td></tr>`;
    const f = (name, label, type = 'text', extra = '') => `<div class="field"><label for="q_${name}">${label}</label>${type === 'textarea' ? `<textarea id="q_${name}" ${extra}>${esc(v[name] ?? '')}</textarea>` : `<input id="q_${name}" type="${type}" value="${esc(v[name] ?? '')}" ${extra}>`}</div>`;
    const m = modal({
      title: quote ? `Edit ${quote.number}` : 'New quotation', wide: true,
      body: `<form onsubmit="return false">
        <h3 style="margin-top:0">Customer</h3>
        <div class="grid g2">${f('customer_name', 'Name *', 'text', 'required maxlength="120"')}${f('company', 'Company')}${f('customer_phone', 'Phone', 'tel')}${f('customer_email', 'Email', 'email')}${f('customer_address', 'Address')}${f('customer_gstin', 'GSTIN')}</div>
        <h3>Event</h3>
        <div class="grid g2">${f('title', 'Title', 'text', 'placeholder="e.g. Office breakfast for 40" maxlength="200"')}${f('event_date', 'Event date', 'date')}${f('event_time', 'Time', 'time')}${f('guests', 'Guests', 'number', 'min="0" step="1"')}
          <div class="field"><label for="q_valid_until">Valid until</label><input id="q_valid_until" type="date" value="${esc(v.valid_until || '')}"><div class="hint">Blank = ${settings.quotations?.validity_days ?? 15} days from today</div></div></div>
        <h3>Items</h3>
        <datalist id="qItems">${items.map(i => `<option value="${esc(i.name)}">${esc(money(i.price))}</option>`).join('')}</datalist>
        <div class="table-wrap"><table class="data"><thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Rate (₹)</th><th class="r">Amount</th><th></th></tr></thead><tbody id="qLines">${(v.lines.length ? v.lines : [{}]).map(lineRow).join('')}</tbody></table></div>
        <button class="btn sm" data-addline style="margin-top:8px">＋ Add line</button>
        <div class="grid g2" style="margin-top:16px;align-items:start">
          <div>
            <div class="row"><div class="field grow"><label for="q_dt">Discount</label><select id="q_dt"><option value="">None</option><option value="percent" ${v.discount_type === 'percent' ? 'selected' : ''}>Percent (%)</option><option value="flat" ${v.discount_type === 'flat' ? 'selected' : ''}>Amount (₹)</option></select></div>
              <div class="field grow"><label for="q_dv">Value</label><input id="q_dv" type="number" step="0.01" min="0" value="${v.discount_type === 'flat' ? esc(rupees(v.discount_value)) : v.discount_type === 'percent' ? v.discount_value : ''}"></div></div>
            ${f('notes', 'Notes for the customer', 'textarea', 'placeholder="Menu notes, inclusions, delivery details…"')}
          </div>
          <div class="card" style="padding:12px 14px" id="qTot"></div>
        </div>
        ${f('terms', 'Terms & conditions', 'textarea', 'rows="4"')}
        ${f('internal_notes', 'Internal notes (not shown to the customer)', 'textarea')}
      </form>`,
      onOpen: mm => {
        const body = mm.body;
        const readLines = () => $$('.ql', body).map(r => ({ el: r, item_id: Number(r.dataset.item) || null, description: $('[data-d]', r).value.trim(), details: $('[data-x]', r).value.trim(), qty: Number($('[data-q]', r).value), unit: $('[data-u]', r).value.trim(), unit_price: paise($('[data-p]', r).value) }));
        const refresh = () => {
          const ls = readLines();
          for (const l of ls) $('[data-t]', l.el).textContent = money(Math.round((l.qty || 0) * (l.unit_price || 0)));
          const dt = $('#q_dt', body).value || null, raw = Number($('#q_dv', body).value) || 0;
          const t = totals(ls, dt, dt === 'flat' ? Math.round(raw * 100) : Math.round(raw), taxCfg);
          const row = (a, b, s = '') => `<div class="row between" style="${s}"><span>${a}</span><span class="num">${b}</span></div>`;
          $('#qTot', body).innerHTML = row('Subtotal', money(t.subtotal)) + (t.discount ? row('Discount', `−${money(t.discount)}`) : '') +
            (t.tax ? row(`${esc(taxCfg.label)} ${taxCfg.rate}%${taxCfg.mode === 'inclusive' ? ' (incl.)' : ''}`, money(t.tax)) : '') + (t.round_off ? row('Round off', money(t.round_off)) : '') +
            row('<b>Total</b>', `<b>${money(t.total)}</b>`, 'font-size:18px;border-top:1px solid var(--border);margin-top:6px;padding-top:6px');
        };
        body.addEventListener('input', e => {
          const d = e.target.closest('[data-d]');
          if (d) { // picking a menu item fills its price; typing something else makes it a custom line
            const r = d.closest('.ql'), it = items.find(i => i.name === d.value);
            if (it) { r.dataset.item = it.id; if (!$('[data-p]', r).value) $('[data-p]', r).value = rupees(it.price); } else r.dataset.item = '';
          }
          refresh();
        });
        body.addEventListener('change', refresh);
        body.addEventListener('click', e => {
          if (e.target.closest('[data-addline]')) { $('#qLines', body).insertAdjacentHTML('beforeend', lineRow()); $$('.ql [data-d]', body).at(-1).focus(); refresh(); }
          if (e.target.closest('[data-rm]')) { e.target.closest('.ql').remove(); if (!$$('.ql', body).length) $('#qLines', body).insertAdjacentHTML('beforeend', lineRow()); refresh(); }
        });
        mm.read = () => {
          const val = id => $(`#q_${id}`, body).value;
          const dt = $('#q_dt', body).value || null, raw = Number($('#q_dv', body).value) || 0;
          const lines = readLines().filter(l => l.description || l.unit_price);
          const out = {
            ...Object.fromEntries(['customer_name', 'company', 'customer_phone', 'customer_email', 'customer_address', 'customer_gstin', 'title', 'event_date', 'event_time', 'valid_until', 'notes', 'terms', 'internal_notes'].map(k => [k, val(k)])),
            guests: val('guests') === '' ? null : Number(val('guests')), discount_type: dt, discount_value: dt === 'flat' ? Math.round(raw * 100) : Math.round(raw),
            lines: lines.map(({ el: _e, ...l }) => l),
          };
          if (!out.customer_name.trim()) throw new Error('Customer name is required');
          if (!out.lines.length) throw new Error('Add at least one line');
          return out;
        };
        refresh();
      },
      actions: [
        { label: 'Cancel' },
        { label: 'Save draft', onClick: async () => { const saved = await api(quote ? 'PUT' : 'POST', quote ? `/quotations/${quote.id}` : '/quotations', m.read()); toast(`${saved.number} saved`, 'ok'); await load(); view(saved); } },
        { label: 'Save & preview', kind: 'primary', onClick: async () => {
          const saved = await api(quote ? 'PUT' : 'POST', quote ? `/quotations/${quote.id}` : '/quotations', m.read());
          toast(`${saved.number} saved`, 'ok'); await load(); view(saved); window.open(`/q/${saved.public_key}?staff=1`, '_blank');
        } },
      ],
    });
  }

  // ---------- Detail ----------
  async function view(qOrId) {
    const qt = typeof qOrId === 'object' ? qOrId : await api('GET', `/quotations/${qOrId}`);
    const tl = [['Created', qt.created_at], ['Sent', qt.sent_at], ['Opened by customer', qt.viewed_at], [qt.status === 'declined' ? 'Declined' : 'Accepted', qt.responded_at]].filter(x => x[1]);
    const act = (label, fn, kind = '') => ({ label, kind, onClick: async ctx => { const r = await fn(ctx); if (r !== false) await load(); return r; } });
    const status = s => act(`Mark ${s}`, async () => { await api('POST', `/quotations/${qt.id}/status`, { status: s }); toast(`${qt.number} marked ${s}`, 'ok'); });
    const actions = [];
    if (qt.status === 'draft') actions.push(act('Delete', async () => { if (!await confirmBox('Delete draft?', `${qt.number} will be removed.`, { label: 'Delete' })) return false; await api('DELETE', `/quotations/${qt.id}`); toast('Draft deleted'); }, 'danger'));
    actions.push(act('Duplicate', async () => { const d = await api('POST', `/quotations/${qt.id}/duplicate`); toast(`Copied to ${d.number}`, 'ok'); await load(); editor(d); }));
    if (qt.editable) actions.push({ label: 'Edit', onClick: () => editor(qt) });
    if (qt.status === 'draft') actions.push(status('sent'));
    if (['sent', 'expired'].includes(qt.status)) actions.push(status('declined'), status('accepted'));
    if (['draft', 'sent'].includes(qt.status) && (qt.customer_phone || qt.customer_email)) actions.push(act('Send to customer', async () => {
      const r = await api('POST', `/quotations/${qt.id}/send`, {});
      const sent = r.messages.filter(x => x.status !== 'skipped');
      toast(sent.length ? `Sent via ${sent.map(x => x.channel).join(' & ')}` : 'Marked as sent. No messaging channel is connected, so share the link yourself.', sent.length ? 'ok' : '');
      await navigator.clipboard?.writeText(r.link).catch(() => {});
    }, 'primary'));
    if (['accepted', 'sent'].includes(qt.status) && can('orders.create')) actions.push({ label: 'Convert to order', kind: qt.status === 'accepted' ? 'primary' : '', onClick: () => convert(qt) });
    if (qt.order_id) actions.push({ label: `Open order #${qt.order_number}`, onClick: () => openOrder(qt.order_id, { onChange: load }) });

    modal({
      title: `${qt.number} · ${qt.customer_name}`, wide: true,
      body: `<div class="row between" style="margin-bottom:12px"><div class="row">${qChip(qt.status)}${qt.title ? `<b>${esc(qt.title)}</b>` : ''}</div>
          <div class="row"><button class="btn sm" data-print>🖨 Print / PDF</button><button class="btn sm" data-copy>🔗 Copy customer link</button></div></div>
        <div class="grid g2">
          <div><div class="faint">Customer</div><b>${esc(qt.customer_name)}</b>${qt.company ? ` · ${esc(qt.company)}` : ''}<div class="muted">${[qt.customer_phone, qt.customer_email].filter(Boolean).map(esc).join(' · ') || '<span class="faint">No phone or email</span>'}</div></div>
          <div><div class="faint">Event</div>${[qt.event_date && fmtDay(qt.event_date), qt.event_time, qt.guests && `${qt.guests} guests`].filter(Boolean).map(esc).join(' · ') || '—'}<div class="muted">Valid until ${esc(fmtDay(qt.valid_until))}</div></div>
        </div>
        ${tableHtml([{ label: 'Item', render: l => `${esc(l.description)}${l.details ? `<div class="faint">${esc(l.details)}</div>` : ''}${l.item_id ? '' : ' <span class="chip">custom</span>'}` }, { label: 'Qty', render: l => `${fmtQty(l.qty)} ${esc(l.unit || '')}`, r: 1 }, { label: 'Rate', render: l => money(l.unit_price), r: 1 }, { label: 'Amount', render: l => money(l.line_total), r: 1 }], qt.lines)}
        <div style="margin:12px 0 0 auto;max-width:300px">${[['Subtotal', money(qt.subtotal)], qt.discount && [`Discount${qt.discount_type === 'percent' ? ` (${qt.discount_value}%)` : ''}`, `−${money(qt.discount)}`], ...qt.tax_breakdown.map(t => [t.label, money(t.amount)]), qt.round_off && ['Round off', money(qt.round_off)]].filter(Boolean).map(([a, b]) => `<div class="row between"><span>${esc(a)}</span><span class="num">${b}</span></div>`).join('')}
          <div class="row between" style="font-size:18px;font-weight:800;border-top:1px solid var(--border);margin-top:6px;padding-top:6px"><span>Total</span><span class="num">${money(qt.total)}</span></div></div>
        ${qt.response_note ? `<div class="banner ${qt.status === 'declined' ? 'bad' : 'ok'}" style="margin-top:12px">Customer said: ${esc(qt.response_note)}</div>` : ''}
        ${qt.internal_notes ? `<p class="muted"><b>Internal:</b> ${esc(qt.internal_notes)}</p>` : ''}
        <p class="faint" style="margin-top:12px">${tl.map(([l, t]) => `${esc(l)} ${esc(fmtDate(t))}`).join(' · ')}</p>`,
      onOpen: mm => mm.body.addEventListener('click', async e => {
        if (e.target.closest('[data-print]')) window.open(`/q/${qt.public_key}?staff=1&print=1`, '_blank');
        if (e.target.closest('[data-copy]')) {
          try { await navigator.clipboard.writeText(linkFor(qt)); toast('Link copied. The customer can view, print and accept it.', 'ok'); }
          catch { prompt('Copy this link:', linkFor(qt)); }
        }
      }),
      actions: [...actions, { label: 'Close' }],
    });
  }

  function convert(qt) {
    modal({
      title: `Convert ${qt.number} to an order`,
      body: `<p>This creates an open takeaway order for <b>${esc(qt.customer_name)}</b> at the quoted prices (${money(qt.total)}), ready to bill and take payments on the POS. Stock is deducted for menu items with recipes.</p>
        <p class="faint">Tax on the order uses today's tax settings.</p>
        <label class="check"><input type="checkbox" id="cvk"> Send the items to the kitchen display now</label>`,
      actions: [{ label: 'Cancel', onClick: () => view(qt.id) }, { label: 'Create order', kind: 'primary', onClick: async ({ el: root }) => {
        const r = await api('POST', `/quotations/${qt.id}/convert`, { send_to_kitchen: $('#cvk', root).checked });
        toast(`Order #${r.order.number} created`, 'ok'); await load(); openOrder(r.order.id, { onChange: load });
      } }],
    });
  }

  function settingsModal() {
    const cfg = settings.quotations || {};
    formModal({
      title: 'Quote settings', values: cfg,
      defs: [
        { name: 'prefix', label: 'Number prefix', required: true, hint: 'Quotations are numbered PREFIX-YEAR-0001' },
        { name: 'validity_days', label: 'Valid for (days)', type: 'number', required: true },
        { name: 'terms', label: 'Default terms & conditions', type: 'textarea', span: 1 },
        { name: 'footer', label: 'Footer message', span: 1 },
      ],
      submit: async d => { d.validity_days = Math.max(1, Math.round(d.validity_days || 15)); const r = await api('PUT', '/settings/quotations', { value: d }); settings.quotations = r.value; toast('Quote settings saved', 'ok'); },
    });
  }

  // ---------- Events ----------
  let st;
  $('#qs').addEventListener('input', e => { clearTimeout(st); st = setTimeout(() => { q = e.target.value.trim(); load(); }, 250); });
  $('#qf').addEventListener('change', e => { status = e.target.value; load(); });
  el.addEventListener('click', async e => {
    try {
      if (e.target.closest('[data-new]')) return editor();
      if (e.target.closest('[data-cfg]')) return settingsModal();
      const o = e.target.closest('[data-open]') || e.target.closest('[data-row]');
      if (o) view(Number(o.dataset.open || o.dataset.row));
    } catch (err) { toast(err.message, 'bad'); }
  });
  let lt; onLive(type => { if (type === 'quotations.changed') { clearTimeout(lt); lt = setTimeout(load, 500); } });
  await load();
}
