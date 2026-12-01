'use strict';
// Call Detail Records: telephony exports that also use the .cdr extension
// (Asterisk Master.csv, FreeSWITCH, PBX/carrier exports). Text, one call per line.
const { writeZip } = require('./zip');

const ASTERISK_COLUMNS = [
  'accountcode', 'src', 'dst', 'dcontext', 'clid', 'channel', 'dstchannel', 'lastapp', 'lastdata',
  'start', 'answer', 'end', 'duration', 'billsec', 'disposition', 'amaflags', 'uniqueid', 'userfield',
];
const HEADER_WORDS = /\b(date|time|start|end|answer|duration|bill|src|dst|source|dest|destination|caller|callee|calling|called|from|to|number|ani|dnis|clid|channel|disposition|status|uuid|id|account|context|trunk|cost|rate|direction)\b/i;
const DELIMITERS = [',', ';', '\t', '|'];

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  const s = buf.toString('utf8');
  return s.replace(/^﻿/, '');
}

function looksLikeRecords(buf) {
  const sample = buf.subarray(0, 65536);
  if (sample.includes(0) && !(sample[0] === 0xff && sample[1] === 0xfe)) return false;
  const text = decodeText(sample);
  let control = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 9 || (c > 13 && c < 32)) control++;
  }
  if (control > text.length * 0.01) return false;
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 50);
  if (!lines.length) return false;
  const delim = pickDelimiter(lines);
  if (!delim) return false;
  const counts = lines.map((l) => splitLine(l, delim).length);
  return counts[0] >= 3 && counts.filter((c) => c === counts[0]).length >= Math.ceil(counts.length * 0.6);
}

function pickDelimiter(lines) {
  let best = null;
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => splitLine(l, d).length);
    const common = mode(counts);
    if (common < 3) continue;
    const score = counts.filter((c) => c === common).length * common;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

function mode(arr) {
  const m = new Map();
  for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
}

/** Split one line, honouring double quotes ("a,b" and "" escapes). */
function splitLine(line, delim) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if ((c === '"' || c === '\\') && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === delim) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function parseRecords(buf) {
  const text = decodeText(buf);
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const delimiter = pickDelimiter(lines.slice(0, 50)) || ',';
  let rows = lines.map((l) => splitLine(l, delimiter).map((v) => v.trim()));
  const width = Math.max(...rows.map((r) => r.length));
  let columns;
  let format = 'generic';
  const first = rows[0] || [];
  const firstIsHeader = first.length > 0
    && first.every((v) => v && !/^[\d\s:.+\-/]+$/.test(v))
    && first.some((v) => HEADER_WORDS.test(v.replace(/[_-]/g, ' ')));
  if (firstIsHeader) {
    columns = first.map((v, i) => v || `Column ${i + 1}`);
    rows = rows.slice(1);
  } else if (width === ASTERISK_COLUMNS.length) {
    columns = ASTERISK_COLUMNS.slice();
    format = 'asterisk';
  } else {
    columns = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  }
  while (columns.length < width) columns.push(`Column ${columns.length + 1}`);
  rows = rows.map((r) => columns.map((_, i) => r[i] ?? ''));
  return { columns, rows, delimiter, format };
}

function csvCell(v, delim) {
  return /["\r\n]/.test(v) || v.includes(delim) ? `"${v.replace(/"/g, '""')}"` : v;
}

function toDelimited({ columns, rows }, delim = ',') {
  return '﻿' + [columns, ...rows].map((r) => r.map((v) => csvCell(String(v), delim)).join(delim)).join('\r\n') + '\r\n';
}

function toJson({ columns, rows }) {
  return JSON.stringify(rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]]))), null, 2);
}

function xmlEsc(s) {
  return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

function colName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** A real .xlsx workbook (numbers stay numbers, everything else is text). */
function toXlsx({ columns, rows }) {
  const cell = (v, r, c) => {
    const ref = `${colName(c)}${r + 1}`;
    if (v !== '' && /^-?\d{1,15}(\.\d+)?$/.test(v) && !/^0\d/.test(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  };
  const sheetRows = [columns, ...rows].map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => cell(String(v), ri, ci)).join('')}</row>`).join('');
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Calls" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  return writeZip(Object.entries(files).map(([name, s]) => ({ name, data: Buffer.from(s, 'utf8') })));
}

const RECORD_FORMATS = {
  csv: { ext: 'csv', mime: 'text/csv; charset=utf-8', build: (r) => Buffer.from(toDelimited(r, ','), 'utf8') },
  tsv: { ext: 'tsv', mime: 'text/tab-separated-values; charset=utf-8', build: (r) => Buffer.from(toDelimited(r, '\t'), 'utf8') },
  json: { ext: 'json', mime: 'application/json; charset=utf-8', build: (r) => Buffer.from(toJson(r), 'utf8') },
  xlsx: { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', build: toXlsx },
};

module.exports = { looksLikeRecords, parseRecords, RECORD_FORMATS, ASTERISK_COLUMNS, splitLine };
