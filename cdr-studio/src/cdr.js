'use strict';
// Identify a ".cdr" file and pull out what can be read without rendering it:
// version, document metadata and the preview images CorelDRAW embeds.
//
// Handles:
//  - CorelDRAW X4 and later (ZIP container: content/riffData.cdr or content/root.dat)
//  - CorelDRAW 3 to X3 (a RIFF file with form type "CDR?"/"cdr?"), plus CDT templates
//  - Corel Presentation Exchange (CMX)
//  - files that are named .cdr but are really something else (SVG, PDF, PNG, ...)
//  - Call Detail Records (telephony CSV exports that also use the .cdr extension)
const { isZip, readZip } = require('./zip');
const { parseRecords, looksLikeRecords } = require('./records');

const PRODUCT_NAMES = {
  3: 'CorelDRAW 3', 4: 'CorelDRAW 4', 5: 'CorelDRAW 5', 6: 'CorelDRAW 6', 7: 'CorelDRAW 7',
  8: 'CorelDRAW 8', 9: 'CorelDRAW 9', 10: 'CorelDRAW 10', 11: 'CorelDRAW 11', 12: 'CorelDRAW 12',
  13: 'CorelDRAW X3', 14: 'CorelDRAW X4', 15: 'CorelDRAW X5', 16: 'CorelDRAW X6', 17: 'CorelDRAW X7',
  18: 'CorelDRAW X8', 19: 'CorelDRAW 2017', 20: 'CorelDRAW 2018', 21: 'CorelDRAW 2019',
  22: 'CorelDRAW 2020', 23: 'CorelDRAW 2021', 24: 'CorelDRAW 2022', 25: 'CorelDRAW 2023',
  26: 'CorelDRAW 2024', 27: 'CorelDRAW 2025',
};

function productName(major) {
  return PRODUCT_NAMES[major] || (major ? `CorelDRAW (version ${major})` : 'CorelDRAW (unknown version)');
}

/** Iterate RIFF chunks between start and end. */
function* riffChunks(buf, start, end) {
  let p = start;
  while (p + 8 <= end) {
    const id = buf.toString('latin1', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    const dataStart = p + 8;
    const dataEnd = Math.min(end, dataStart + size);
    yield { id, size, dataStart, dataEnd };
    p = dataStart + size + (size & 1);
    if (size === 0 && id === '\0\0\0\0') break;
  }
}

function isCdrRiff(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF') return false;
  const form = buf.toString('latin1', 8, 11);
  return form === 'CDR' || form === 'cdr' || form === 'CDT' || form === 'cdt';
}

function isCmx(buf) {
  if (buf.length < 12) return false;
  const head = buf.toString('latin1', 0, 4);
  return (head === 'RIFF' || head === 'RIFX') && buf.toString('latin1', 8, 12).startsWith('CMX');
}

/** Version from the form type letter: "CDR5".."CDR9", then "CDRA"=10, "CDRB"=11, ... */
function versionFromFormChar(ch) {
  if (ch >= '3' && ch <= '9') return Number(ch);
  const up = ch.toUpperCase();
  if (up >= 'A' && up <= 'Z') return up.charCodeAt(0) - 55;
  return 0;
}

/** Read the RIFF header of a CDR stream: version and the embedded DISP preview (older files). */
function readCdrRiff(buf) {
  const formChar = buf.toString('latin1', 11, 12);
  let version = 0;
  let preview = null;
  const end = Math.min(buf.length, 8 + buf.readUInt32LE(4));
  for (const c of riffChunks(buf, 12, end)) {
    if (c.id === 'vrsn' && !version) {
      const len = c.dataEnd - c.dataStart;
      let v = 0;
      if (len >= 2 && len < 8) v = buf.readUInt16LE(c.dataStart);
      else if (len >= 10) v = buf.readUInt16LE(c.dataStart + 8);
      if (v >= 300 && v < 10000) version = Math.floor(v / 100);
    } else if (c.id === 'DISP' && !preview) {
      preview = dispToBmp(buf.subarray(c.dataStart, c.dataEnd));
    }
    if (version && preview) break;
    if (c.id === 'LIST') break; // the document body follows; nothing else of interest at the top
  }
  const fromChar = versionFromFormChar(formChar);
  return {
    version: version || fromChar,
    versionSource: version ? 'vrsn' : 'form',
    template: buf.toString('latin1', 8, 11).toUpperCase() === 'CDT',
    preview,
  };
}

/** The DISP chunk holds a Windows DIB (no file header). Wrap it into a .bmp file. */
function dispToBmp(data) {
  for (const skip of [0, 4, 2, 8]) {
    if (data.length < skip + 40) continue;
    const hdrSize = data.readUInt32LE(skip);
    if (hdrSize !== 40 && hdrSize !== 108 && hdrSize !== 124) continue;
    const dib = data.subarray(skip);
    const width = dib.readInt32LE(4);
    const height = Math.abs(dib.readInt32LE(8));
    const bpp = dib.readUInt16LE(14);
    if (width <= 0 || width > 10000 || height <= 0 || height > 10000 || ![1, 4, 8, 16, 24, 32].includes(bpp)) continue;
    let colors = dib.readUInt32LE(32);
    if (!colors && bpp <= 8) colors = 1 << bpp;
    const pixelOffset = 14 + hdrSize + colors * 4;
    const file = Buffer.alloc(14);
    file.write('BM', 0, 'latin1');
    file.writeUInt32LE(14 + dib.length, 2);
    file.writeUInt32LE(pixelOffset, 10);
    return { name: 'Embedded preview', mime: 'image/bmp', ext: 'bmp', width, height, data: Buffer.concat([file, dib]) };
  }
  return null;
}

function xmlText(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`);
  const m = xml.match(re);
  if (!m) return '';
  const inner = m[1];
  const items = [...inner.matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((x) => decodeXml(x[1].trim()));
  if (items.length) return items.join(', ');
  return /</.test(inner) ? '' : decodeXml(inner.trim());
}

function xmlList(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`);
  const m = xml.match(re);
  if (!m) return [];
  return [...m[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((x) => decodeXml(x[1].trim())).filter(Boolean);
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name.replace(':', '\\:')}="([^"]*)"`));
  return m ? decodeXml(m[1]) : '';
}

function imageMime(name) {
  const ext = name.split('.').pop().toLowerCase();
  return { png: 'image/png', bmp: 'image/bmp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }[ext] || '';
}

function readCdrZip(buf, info) {
  const entries = readZip(buf);
  const get = (name) => {
    const e = entries.get(name);
    return e ? e.read() : null;
  };

  // Main document stream: X4/X5 use content/riffData.cdr, X6 and later content/root.dat.
  const mainName = ['content/root.dat', 'content/riffData.cdr'].find((n) => entries.has(n));
  if (!mainName) {
    info.kind = 'unknown';
    info.label = 'ZIP archive (not a CorelDRAW drawing)';
    info.warnings.push('This is a ZIP file, but it has no CorelDRAW document inside.');
    return info;
  }
  info.kind = 'cdr';
  info.container = 'zip';
  let header = null;
  try {
    const main = get(mainName);
    if (isCdrRiff(main)) header = readCdrRiff(main);
  } catch (err) {
    info.warnings.push(`Could not read ${mainName}: ${err.message}`);
  }

  const metaXml = (get('META-INF/metadata.xml') || Buffer.alloc(0)).toString('utf8');
  if (metaXml) {
    const appVersion = Number(xmlText(metaXml, 'cdr:AppVersion') || xmlText(metaXml, 'cdr:CoreVersion')) || 0;
    info.metadata = {
      title: xmlText(metaXml, 'dc:title'),
      subject: xmlText(metaXml, 'crl:Subject'),
      author: xmlText(metaXml, 'dc:creator'),
      lastAuthor: xmlText(metaXml, 'crl:LastAuthor'),
      keywords: xmlText(metaXml, 'crl:Keywords'),
      notes: xmlText(metaXml, 'crl:Notes'),
      created: xmlText(metaXml, 'xmp:CreateDate'),
      modified: xmlText(metaXml, 'xmp:ModifyDate'),
      savedWith: xmlText(metaXml, 'cdr:ProductName'),
      build: xmlText(metaXml, 'cdr:BuildNumber'),
      fonts: xmlList(metaXml, 'cdrinfo:FontsUsed'),
      fontsEmbedded: xmlText(metaXml, 'cdrinfo:FontsEmbedded') === 'true',
    };
    if (!header?.version && appVersion >= 300) info.version = Math.floor(appVersion / 100);
  }
  if (header?.version) info.version = header.version;
  if (!info.version) info.version = mainName === 'content/riffData.cdr' ? 14 : 0;
  info.template = Boolean(header?.template);

  // Previews listed in META-INF/container.xml (X6+), then anything else that looks like one.
  const containerXml = (get('META-INF/container.xml') || Buffer.alloc(0)).toString('utf8');
  const seen = new Set();
  for (const m of containerXml.matchAll(/<rootfile\b[^>]*>/g)) {
    const tag = m[0];
    const kind = attr(tag, 'crl:file-kind');
    const path = attr(tag, 'full-path');
    if ((kind !== 'thumbnail' && kind !== 'page') || !entries.has(path) || !imageMime(path)) continue;
    const caption = attr(tag, 'crl:caption');
    const captionText = (caption.match(/^:\[([^\]]*)\]/) || [])[1] || '';
    const index = Number(attr(tag, 'crl:index')) || 0;
    info.previews.push({
      name: kind === 'thumbnail' ? 'Thumbnail' : captionText || `Page ${index}`,
      kind, page: index || null, path,
      mime: imageMime(path), ext: path.split('.').pop().toLowerCase(),
      width: Number(attr(tag, 'crl:image-width')) || null,
      height: Number(attr(tag, 'crl:image-height')) || null,
      data: get(path),
    });
    seen.add(path);
    if (kind === 'page') info.pageCount = Math.max(info.pageCount || 0, index || 1);
  }
  for (const [name, e] of entries) {
    if (seen.has(name) || !imageMime(name)) continue;
    if (!/^(previews|metadata\/thumbnails)\//i.test(name)) continue;
    info.previews.push({
      name: /thumbnail/i.test(name) ? 'Thumbnail' : name.split('/').pop(),
      kind: /thumbnail/i.test(name) ? 'thumbnail' : 'page', page: null, path: name,
      mime: imageMime(name), ext: name.split('.').pop().toLowerCase(), width: null, height: null,
      data: e.read(),
    });
  }
  if (!info.pageCount) {
    const list = (get('content/dataFileList.dat') || Buffer.alloc(0)).toString('latin1');
    const pages = list.split(/\r?\n/).filter((l) => /^page\d+\.dat$/i.test(l.trim())).length;
    if (pages) info.pageCount = pages;
  }
  info.embeddedFiles = [...entries.keys()].length;
  return info;
}

const SNIFFERS = [
  { test: (b) => b.toString('latin1', 0, 5) === '%PDF-', kind: 'pdf', label: 'PDF document', ext: 'pdf' },
  { test: (b) => b.readUInt32BE(0) === 0x89504e47, kind: 'png', label: 'PNG image', ext: 'png' },
  { test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, kind: 'jpeg', label: 'JPEG image', ext: 'jpg' },
  { test: (b) => b.toString('latin1', 0, 4) === 'GIF8', kind: 'gif', label: 'GIF image', ext: 'gif' },
  { test: (b) => b.toString('latin1', 0, 2) === 'BM', kind: 'bmp', label: 'BMP image', ext: 'bmp' },
  { test: (b) => b.toString('latin1', 0, 4) === '%!PS' || b.readUInt32BE(0) === 0xc5d0d3c6, kind: 'eps', label: 'PostScript/EPS', ext: 'eps' },
  { test: (b) => b.readUInt32LE(0) === 1 && b.toString('latin1', 40, 44) === ' EMF', kind: 'emf', label: 'EMF metafile', ext: 'emf' },
  { test: (b) => b.readUInt32LE(0) === 0x9ac6cdd7, kind: 'wmf', label: 'WMF metafile', ext: 'wmf' },
];

function looksLikeSvg(buf) {
  const head = buf.subarray(0, 4096).toString('utf8').replace(/^﻿/, '').trimStart();
  return (head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<!DOCTYPE svg') || head.startsWith('<!--'))
    && /<svg[\s>]/i.test(head);
}

/**
 * Identify a file. Returns an info object; preview image bytes are in info.previews[i].data.
 * info.kind: 'cdr' | 'cmx' | 'svg' | 'pdf' | 'png' | ... | 'records' | 'unknown'
 */
function identify(buf, fileName = 'file.cdr') {
  const info = {
    fileName,
    size: buf.length,
    kind: 'unknown',
    label: '',
    container: null,
    version: 0,
    product: '',
    template: false,
    pageCount: null,
    metadata: {},
    previews: [],
    warnings: [],
    renderable: false, // can LibreOffice render it to vectors?
    sourceExt: 'cdr',
  };
  if (buf.length < 4) {
    info.label = 'Empty or truncated file';
    info.warnings.push('The file is too small to be a drawing.');
    return info;
  }

  if (isZip(buf)) {
    try {
      readCdrZip(buf, info);
    } catch (err) {
      info.kind = 'unknown';
      info.label = 'Damaged ZIP-based file';
      info.warnings.push(err.message);
    }
  } else if (isCdrRiff(buf)) {
    info.kind = 'cdr';
    info.container = 'riff';
    const h = readCdrRiff(buf);
    info.version = h.version;
    info.template = h.template;
    if (h.preview) info.previews.push({ ...h.preview, kind: 'thumbnail', page: null, path: 'DISP' });
  } else if (isCmx(buf)) {
    info.kind = 'cmx';
    info.label = 'Corel Presentation Exchange (CMX)';
    info.sourceExt = 'cmx';
  } else if (looksLikeSvg(buf)) {
    info.kind = 'svg';
    info.label = 'SVG drawing (saved with a .cdr name)';
    info.sourceExt = 'svg';
  } else {
    const sniff = SNIFFERS.find((s) => buf.length >= 48 && s.test(buf));
    if (sniff) {
      info.kind = sniff.kind;
      info.label = `${sniff.label} (saved with a .cdr name)`;
      info.sourceExt = sniff.ext;
    } else if (looksLikeRecords(buf)) {
      info.kind = 'records';
      info.label = 'Call Detail Records (text)';
      info.records = parseRecords(buf);
      info.sourceExt = 'csv';
    } else {
      info.label = 'Unrecognised file';
      info.warnings.push('This does not look like a CorelDRAW drawing or a Call Detail Record file.');
    }
  }

  if (info.kind === 'cdr') {
    info.product = productName(info.version);
    info.label = `${info.product} ${info.template ? 'template' : 'drawing'}`;
    info.sourceExt = info.template ? 'cdt' : 'cdr';
    if (info.version && info.version < 7) {
      info.warnings.push('Files from CorelDRAW 6 and earlier have limited support; some objects may be missing.');
    }
  }
  info.renderable = ['cdr', 'cmx', 'svg', 'pdf', 'png', 'jpeg', 'gif', 'bmp', 'eps', 'emf', 'wmf'].includes(info.kind);
  return info;
}

/** Info without the binary preview data (safe to JSON-encode). */
function publicInfo(info) {
  const { previews, records, ...rest } = info;
  return {
    ...rest,
    previews: previews.map(({ data, ...p }, index) => ({ ...p, index, bytes: data ? data.length : 0 })),
    records: records ? { columns: records.columns, rowCount: records.rows.length, delimiter: records.delimiter, format: records.format } : undefined,
  };
}

module.exports = { identify, publicInfo, productName, dispToBmp, readCdrRiff };
