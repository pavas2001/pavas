'use strict';
// Local web app: open .cdr files in the browser, view them and export to other formats.
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { identify, publicInfo } = require('./cdr');
const { FORMATS, findSoffice, sofficeVersion, convert } = require('./convert');
const { RECORD_FORMATS } = require('./records');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_UPLOAD = Number(process.env.CDR_STUDIO_MAX_MB || 500) * 1024 * 1024;
const STATIC_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function createServer({ workDir } = {}) {
  const root = workDir || fs.mkdtempSync(path.join(os.tmpdir(), 'cdr-studio-'));
  const files = new Map(); // id -> { id, dir, src, info, cache: Map }

  function send(res, status, body, headers = {}) {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(status, {
      'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'Content-Length': buf.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(buf);
  }
  const fail = (res, status, message, extra = {}) => send(res, status, { error: message, ...extra });

  function attachmentName(name) {
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_UPLOAD) throw Object.assign(new Error(`File is larger than ${MAX_UPLOAD / 1048576} MB`), { status: 413 });
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function addFile(name, buf) {
    const id = crypto.randomBytes(8).toString('hex');
    const dir = path.join(root, id);
    await fsp.mkdir(dir, { recursive: true });
    const info = identify(buf, name);
    const src = path.join(dir, `source.${info.sourceExt}`);
    await fsp.writeFile(src, buf);
    const entry = { id, dir, src, info, cache: new Map() };
    files.set(id, entry);
    return entry;
  }

  /** Convert once per (format, size) and reuse the result. */
  function converted(entry, format, width, height) {
    const key = `${format}:${width || ''}x${height || ''}`;
    if (!entry.cache.has(key)) {
      const p = convert(entry.src, format, { outDir: path.join(entry.dir, 'out'), outName: key.replace(/[^a-z0-9]+/gi, '_'), width, height });
      p.catch(() => entry.cache.delete(key));
      entry.cache.set(key, p);
    }
    return entry.cache.get(key);
  }

  function describe(entry) {
    return { id: entry.id, ...publicInfo(entry.info) };
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"

    if (parts[0] === 'status' && req.method === 'GET') {
      const bin = findSoffice();
      return send(res, 200, {
        libreoffice: bin ? { path: bin, version: sofficeVersion() } : null,
        formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label, raster: Boolean(f.raster), allPages: Boolean(f.allPages) })),
        recordFormats: Object.keys(RECORD_FORMATS),
        maxUploadMb: MAX_UPLOAD / 1048576,
      });
    }

    if (parts[0] !== 'files') return fail(res, 404, 'Not found');

    if (parts.length === 1 && req.method === 'POST') {
      const name = path.basename(String(url.searchParams.get('name') || 'drawing.cdr')).slice(0, 200) || 'drawing.cdr';
      const buf = await readBody(req);
      if (!buf.length) return fail(res, 400, 'The file is empty');
      const entry = await addFile(name, buf);
      return send(res, 201, describe(entry));
    }
    if (parts.length === 1 && req.method === 'GET') {
      return send(res, 200, [...files.values()].map(describe));
    }

    const entry = files.get(parts[1]);
    if (!entry) return fail(res, 404, 'File not found (it may have been closed)');
    const action = parts[2];

    if (!action && req.method === 'GET') return send(res, 200, describe(entry));
    if (!action && req.method === 'DELETE') {
      files.delete(entry.id);
      await fsp.rm(entry.dir, { recursive: true, force: true });
      return send(res, 200, { ok: true });
    }

    if (action === 'preview' && req.method === 'GET') {
      const p = entry.info.previews[Number(parts[3])];
      if (!p) return fail(res, 404, 'No such preview');
      const headers = { 'Content-Type': p.mime };
      if (url.searchParams.has('download')) {
        headers['Content-Disposition'] = attachmentName(`${baseName(entry)}-${p.name.replace(/[^\w-]+/g, '-').toLowerCase()}.${p.ext}`);
      }
      return send(res, 200, p.data, headers);
    }

    if (action === 'source' && req.method === 'GET') {
      return send(res, 200, await fsp.readFile(entry.src), { 'Content-Type': 'application/octet-stream', 'Content-Disposition': attachmentName(entry.info.fileName) });
    }

    if (action === 'records' && req.method === 'GET') {
      const rec = entry.info.records;
      if (!rec) return fail(res, 400, 'This file is not a Call Detail Record file');
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
      return send(res, 200, { columns: rec.columns, total: rec.rows.length, offset, rows: rec.rows.slice(offset, offset + limit) });
    }

    if (action === 'view.svg' && req.method === 'GET') {
      if (entry.info.kind === 'svg') {
        return send(res, 200, await fsp.readFile(entry.src), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" });
      }
      if (!entry.info.renderable) return fail(res, 400, 'This file cannot be rendered as a drawing');
      const out = await converted(entry, 'svg');
      return send(res, 200, await fsp.readFile(out), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" });
    }

    if (action === 'export' && req.method === 'GET') {
      const format = String(parts[3] || '').toLowerCase();
      if (entry.info.records) {
        const rf = RECORD_FORMATS[format];
        if (!rf) return fail(res, 400, `Records can be exported as ${Object.keys(RECORD_FORMATS).join(', ')}`);
        return send(res, 200, rf.build(entry.info.records), { 'Content-Type': rf.mime, 'Content-Disposition': attachmentName(`${baseName(entry)}.${rf.ext}`) });
      }
      const fmt = FORMATS[format];
      if (!fmt) return fail(res, 400, `Unknown format "${format}"`);
      if (!entry.info.renderable) return fail(res, 400, 'This file cannot be converted');
      const width = Number(url.searchParams.get('width')) || 0;
      const height = Number(url.searchParams.get('height')) || 0;
      const out = await converted(entry, format, fmt.raster ? width : 0, fmt.raster ? height : 0);
      return send(res, 200, await fsp.readFile(out), { 'Content-Type': fmt.mime, 'Content-Disposition': attachmentName(`${baseName(entry)}.${format}`) });
    }

    return fail(res, 404, 'Not found');
  }

  function baseName(entry) {
    return path.basename(entry.info.fileName, path.extname(entry.info.fileName)) || 'drawing';
  }

  async function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 403, 'Forbidden');
    try {
      const data = await fsp.readFile(file);
      return send(res, 200, data, {
        'Content-Type': STATIC_TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'self'; frame-src 'self' blob:",
      });
    } catch {
      return fail(res, 404, 'Not found');
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname.startsWith('/api/')) {
        // Only accept writes from this app's own pages (blocks other websites from posting to the local server).
        if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
          return fail(res, 403, 'Cross-origin request refused');
        }
        return await handleApi(req, res, url);
      }
      if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
      return await serveStatic(req, res, url);
    } catch (err) {
      if (!res.headersSent) fail(res, err.status || (err.code === 'NO_LIBREOFFICE' ? 503 : 500), err.message, err.code ? { code: err.code } : {});
      else res.destroy();
    }
  });

  server.on('close', () => fs.rmSync(root, { recursive: true, force: true }));
  server.workDir = root;
  return server;
}

module.exports = { createServer };
