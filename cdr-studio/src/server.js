'use strict';
// CDR Studio web API and server.
//
// createCdrApi() returns a plain (req, res) handler for the API, with paths relative to where it is
// mounted ("/status", "/files", ...). It is used two ways:
//   - stand-alone: createServer() serves the viewer and mounts the API at /api
//   - inside another app (Pixberry ERP mounts it at /api/cdr behind its own sign-in)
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
const STATIC_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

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

/**
 * options:
 *   workDir        folder for opened files (default: a new temp folder)
 *   ownerOf(req)   who opened a file; files are only visible to their owner (default: everyone shares)
 *   maxUploadMb    upload limit (default CDR_STUDIO_MAX_MB or 500)
 *   idleMinutes    close files nobody has touched for this long (default 360; 0 = never)
 */
function createCdrApi(options = {}) {
  const root = options.workDir || fs.mkdtempSync(path.join(os.tmpdir(), 'cdr-studio-'));
  fs.mkdirSync(root, { recursive: true });
  const ownerOf = options.ownerOf || (() => '');
  const maxUpload = Number(options.maxUploadMb || process.env.CDR_STUDIO_MAX_MB || 500) * 1024 * 1024;
  const idleMs = (options.idleMinutes ?? 360) * 60e3;
  const files = new Map(); // id -> { id, owner, dir, src, info, cache, touched }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxUpload) throw Object.assign(new Error(`File is larger than ${maxUpload / 1048576} MB`), { status: 413 });
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function removeFile(entry) {
    files.delete(entry.id);
    await fsp.rm(entry.dir, { recursive: true, force: true }).catch(() => {});
  }

  function sweep() {
    if (!idleMs) return;
    const cutoff = Date.now() - idleMs;
    for (const e of files.values()) if (e.touched < cutoff) removeFile(e);
  }

  async function addFile(owner, name, buf) {
    const id = crypto.randomBytes(12).toString('hex');
    const dir = path.join(root, id);
    await fsp.mkdir(dir, { recursive: true });
    const info = identify(buf, name);
    const src = path.join(dir, `source.${info.sourceExt}`);
    await fsp.writeFile(src, buf);
    const entry = { id, owner, dir, src, info, cache: new Map(), touched: Date.now() };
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

  const describe = (entry) => ({ id: entry.id, ...publicInfo(entry.info) });
  const baseName = (entry) => path.basename(entry.info.fileName, path.extname(entry.info.fileName)) || 'drawing';

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = String(ownerOf(req) ?? '');

    // Writes must come from the app's own pages (stops other websites posting to a local server).
    if (req.method !== 'GET' && req.headers.origin) {
      let host = '';
      try { host = new URL(req.headers.origin).host; } catch { /* bad origin */ }
      if (host !== req.headers.host) return fail(res, 403, 'Cross-origin request refused');
    }

    if (parts[0] === 'status' && req.method === 'GET') {
      const bin = findSoffice();
      return send(res, 200, {
        libreoffice: bin ? { path: bin, version: sofficeVersion() } : null,
        formats: Object.entries(FORMATS).map(([id, f]) => ({ id, label: f.label, raster: Boolean(f.raster), allPages: Boolean(f.allPages) })),
        recordFormats: Object.keys(RECORD_FORMATS),
        maxUploadMb: maxUpload / 1048576,
      });
    }

    if (parts[0] !== 'files') return fail(res, 404, 'Not found');

    if (parts.length === 1 && req.method === 'POST') {
      const name = path.basename(String(url.searchParams.get('name') || 'drawing.cdr')).slice(0, 200) || 'drawing.cdr';
      const buf = await readBody(req);
      if (!buf.length) return fail(res, 400, 'The file is empty');
      return send(res, 201, describe(await addFile(owner, name, buf)));
    }
    if (parts.length === 1 && req.method === 'GET') {
      return send(res, 200, [...files.values()].filter((e) => e.owner === owner).map(describe));
    }

    const entry = files.get(parts[1]);
    if (!entry || entry.owner !== owner) return fail(res, 404, 'File not found (it may have been closed)');
    entry.touched = Date.now();
    const action = parts[2];

    if (!action && req.method === 'GET') return send(res, 200, describe(entry));
    if (!action && req.method === 'DELETE') {
      await removeFile(entry);
      return send(res, 200, { ok: true });
    }

    if (action === 'preview' && req.method === 'GET') {
      const p = entry.info.previews[Number(parts[3])];
      if (!p) return fail(res, 404, 'No such preview');
      const headers = { 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=3600' };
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
      const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
      if (entry.info.kind === 'svg') {
        return send(res, 200, await fsp.readFile(entry.src), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': csp });
      }
      if (!entry.info.renderable) return fail(res, 400, 'This file cannot be rendered as a drawing');
      const out = await converted(entry, 'svg');
      return send(res, 200, await fsp.readFile(out), { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': csp });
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
      const width = fmt.raster ? Number(url.searchParams.get('width')) || 0 : 0;
      const height = fmt.raster ? Number(url.searchParams.get('height')) || 0 : 0;
      const out = await converted(entry, format, width, height);
      return send(res, 200, await fsp.readFile(out), { 'Content-Type': fmt.mime, 'Content-Disposition': attachmentName(`${baseName(entry)}.${format}`) });
    }

    return fail(res, 404, 'Not found');
  }

  async function handler(req, res) {
    sweep();
    try {
      await route(req, res);
    } catch (err) {
      if (!res.headersSent) fail(res, err.status || (err.code === 'NO_LIBREOFFICE' ? 503 : 500), err.message, err.code ? { code: err.code } : {});
      else res.destroy();
    }
  }
  handler.workDir = root;
  handler.close = () => fs.rmSync(root, { recursive: true, force: true });
  return handler;
}

/** Stand-alone server: the viewer at /, the API at /api. */
function createServer(options = {}) {
  const api = createCdrApi({ idleMinutes: 0, ...options });

  async function serveStatic(req, res, pathname) {
    let rel = decodeURIComponent(pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 403, 'Forbidden');
    try {
      const data = await fsp.readFile(file);
      return send(res, 200, data, {
        'Content-Type': STATIC_TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:",
      });
    } catch {
      return fail(res, 404, 'Not found');
    }
  }

  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      req.url = req.url.slice(4) || '/';
      return api(req, res);
    }
    if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname).catch(() => !res.headersSent && fail(res, 500, 'Server error'));
  });
  server.on('close', () => api.close());
  server.workDir = api.workDir;
  return server;
}

module.exports = { createServer, createCdrApi, PUBLIC_DIR };
