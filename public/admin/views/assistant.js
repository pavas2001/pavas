// AI assistant (NVIDIA Nemotron 3 Ultra): ask questions about the café's sales, menu, stock and food cost.
import { api } from '/assets/staff.js';
import { esc, $, toast } from '/admin/ui.js';

const SUGGESTIONS = [
  'How did this week compare with last week?',
  'Which items should I promote, and which should I drop?',
  'When are my busiest hours, and how should I plan staff?',
  'Which dishes have the worst food cost, and what can I do?',
  'What do I need to reorder soon?',
  'Give me a short summary of today so far.',
];
// Kept for this browser tab only (sessionStorage), so a shared counter PC doesn't keep it after the tab closes.
const KEY = 'pb.ai.chat';
const saved = { get: () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { return []; } }, set: v => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* full or blocked */ } } };

// Minimal, safe Markdown: escape everything first, then add bold, italics, code, bullets, numbered lists and tables.
function md(src) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null, table = null;
  const flush = () => {
    if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${i}</li>`).join('')}</${list.tag}>`); list = null; }
    if (table) {
      const rows = table.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r));
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      out.push(`<div class="ai-table"><table><thead><tr>${cells(rows[0]).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${cells(r).map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      table = null;
    }
  };
  for (const line of String(src).split('\n')) {
    let m;
    if (/^\s*\|.*\|\s*$/.test(line)) { if (list) flush(); (table ||= []).push(line); continue; }
    if (table) flush();
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { if (list?.tag !== 'ul') { flush(); list = { tag: 'ul', items: [] }; } list.items.push(inline(m[1])); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list?.tag !== 'ol') { flush(); list = { tag: 'ol', items: [] }; } list.items.push(inline(m[1])); continue; }
    flush();
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) out.push(`<h4>${inline(m[1])}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

export async function render(el) {
  const status = await api('GET', '/ai/status');
  let chat = saved.get();
  let busy = false;
  el.innerHTML = `<div class="ai-wrap">
    ${status.enabled ? '' : `<div class="banner warn"><b>AI is not set up yet.</b> Get a free API key from <b>build.nvidia.com</b> (search “Nemotron 3 Ultra”), then set <code>NVIDIA_API_KEY</code> on the server and restart Pixberry. See “AI assistant” in the README.</div>`}
    <div class="card ai-card">
      <div class="row between" style="margin-bottom:8px"><div><b>✨ Ask about your café</b><div class="hint">Answers use your own sales, menu, stock and food-cost figures for this branch (last 30 days). No customer contact details are sent.</div></div>
        <button class="btn sm ghost" id="aiClear">New chat</button></div>
      <div id="aiLog" class="ai-log" aria-live="polite"></div>
      <div class="ai-sugg" id="aiSugg">${SUGGESTIONS.map(s => `<button class="btn sm" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <form id="aiForm" class="row ai-form" onsubmit="return false">
        <textarea id="aiQ" class="grow" rows="2" maxlength="2000" placeholder="e.g. Why were sales lower yesterday?" ${status.enabled ? '' : 'disabled'}></textarea>
        <button class="btn primary" id="aiSend" ${status.enabled ? '' : 'disabled'}>Ask</button>
      </form>
      <div class="hint">Powered by ${esc(status.model)}. AI can make mistakes: check important figures in Reports.</div>
    </div></div>`;

  const log = $('#aiLog', el);
  const draw = () => {
    log.innerHTML = chat.length ? chat.map(m => `<div class="ai-msg ${m.role}">${m.role === 'user' ? esc(m.content) : md(m.content)}</div>`).join('')
      : '<div class="empty">Ask anything about your sales, menu, stock or costs, or pick a suggestion below.</div>';
    if (busy) log.insertAdjacentHTML('beforeend', '<div class="ai-msg assistant thinking">Thinking… this can take up to a minute.</div>');
    log.scrollTop = log.scrollHeight;
  };
  const ask = async q => {
    q = q.trim();
    if (!q || busy || !status.enabled) return;
    const history = chat.slice(-8);
    chat.push({ role: 'user', content: q });
    busy = true; $('#aiSend', el).classList.add('loading'); $('#aiQ', el).value = ''; draw();
    try {
      const r = await api('POST', '/ai/ask', { question: q, history });
      chat.push({ role: 'assistant', content: r.answer + (r.truncated ? '\n\n*(Answer was cut short. Ask a narrower question for more.)*' : '') });
    } catch (e) {
      chat.pop(); $('#aiQ', el).value = q;
      toast(e.message, 'bad');
    } finally {
      busy = false; $('#aiSend', el).classList.remove('loading');
      chat = chat.slice(-30); saved.set(chat); draw();
    }
  };
  $('#aiSend', el).onclick = () => ask($('#aiQ', el).value);
  $('#aiQ', el).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(e.target.value); } });
  $('#aiSugg', el).onclick = e => { const b = e.target.closest('[data-s]'); if (b) ask(b.dataset.s); };
  $('#aiClear', el).onclick = () => { if (busy) return; chat = []; saved.set(chat); draw(); };
  draw();
}
