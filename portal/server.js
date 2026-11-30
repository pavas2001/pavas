'use strict';
// app.pixberry.com: the "Find your café" page. Owners and staff type their café code here and are
// sent to their own café server at https://<code>.pixberry.com. No database and no dependencies:
// it only checks that the café's server answers before sending people there.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Names that can never be a café code: our own services, plus anything that looks official.
const RESERVED = new Set(['app', 'www', 'api', 'admin', 'mail', 'email', 'smtp', 'imap', 'pop', 'ftp', 'ns1', 'ns2', 'mx',
  'status', 'help', 'support', 'docs', 'blog', 'cdn', 'static', 'assets', 'img', 'media', 'files', 'dev', 'staging', 'test',
  'demo', 'portal', 'login', 'signin', 'signup', 'register', 'account', 'accounts', 'billing', 'pay', 'payments', 'dashboard',
  'pixberry', 'official', 'secure', 'security', 'auth', 'sso', 'webhooks', 'internal']);
const CODE_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/; // 3–32 characters, letters/digits/hyphens, no hyphen at the ends

/** Turn whatever the person typed ("Bluemoon", "bluemoon.pixberry.com", "https://bluemoon.pixberry.com/admin") into a code. */
function normalizeCode(input, domain) {
  let s = String(input ?? '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/\.$/, '');
  if (s.endsWith(`.${domain}`)) s = s.slice(0, -(domain.length + 1));
  return s;
}

function validateCode(code, reserved) {
  if (!code) return 'Enter your café code.';
  if (code.includes('.')) return 'Enter only the first part of the address, for example “bluemoon”.';
  if (!CODE_RE.test(code) || code.includes('--')) return 'Café codes are 3 to 32 letters, numbers or hyphens.';
  if (reserved.has(code)) return 'That isn’t a café code. Check the first part of your café’s address.';
  return null;
}

function createPortal(opts = {}) {
  const domain = (opts.domain || process.env.PIXBERRY_DOMAIN || 'pixberry.com').toLowerCase();
  // Where a café lives. "{cafe}" is replaced by the code. Override for local testing, e.g. http://localhost:3000
  const cafeUrlTemplate = opts.cafeUrl || process.env.PIXBERRY_CAFE_URL || `https://{cafe}.${domain}`;
  const reserved = new Set([...RESERVED, ...String(opts.reserved ?? process.env.PIXBERRY_RESERVED ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)]);
  const trustProxy = opts.trustProxy ?? !!process.env.TRUST_PROXY;
  const timeoutMs = opts.timeoutMs ?? 5000;

  const dir = path.join(__dirname, 'public');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const files = {
    '/': { type: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replaceAll('{{DOMAIN}}', esc(domain)), cache: 'no-cache' },
    '/portal.css': { type: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(dir, 'portal.css')), cache: 'public, max-age=3600' },
    '/portal.js': { type: 'text/javascript; charset=utf-8', body: fs.readFileSync(path.join(dir, 'portal.js')), cache: 'public, max-age=3600' },
    '/icon.svg': { type: 'image/svg+xml', body: fs.readFileSync(path.join(dir, 'icon.svg')), cache: 'public, max-age=86400' },
  };

  const cafeBase = code => cafeUrlTemplate.replaceAll('{cafe}', code).replace(/\/$/, '');

  // Cache lookups so a busy morning doesn't hit every café server on each page load
  const cache = new Map();
  async function lookup(code) {
    const hit = cache.get(code);
    if (hit && hit.until > Date.now()) return hit.result;
    const base = cafeBase(code);
    let result;
    try {
      const res = await fetch(`${base}/api/public/cafe`, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
      if (res.status >= 500) result = { status: 503, error: 'Your café’s server isn’t responding right now. Try again in a minute.' };
      else if (!res.ok) result = { status: 404 };
      else {
        const info = await res.json().catch(() => null);
        if (!info || info.pixberry !== true) result = { status: 404 };
        else {
          let logo = '';
          try { const u = new URL(String(info.logo_url || ''), `${base}/`); if (info.logo_url && (u.protocol === 'https:' || u.origin === new URL(base).origin)) logo = u.href; } catch { /* no logo */ }
          result = { status: 200, cafe: { code, name: String(info.name || code).slice(0, 80), logo_url: logo, url: base } };
        }
      }
    } catch (e) {
      // DNS failure or refused connection means no such café; a timeout means it's down
      result = e?.name === 'TimeoutError' ? { status: 503, error: 'Your café’s server isn’t responding right now. Try again in a minute.' } : { status: 404 };
    }
    if (result.status === 404) result.error = `We couldn’t find a café with the code “${code}”. Check the spelling, or ask your café owner for the address.`;
    cache.set(code, { result, until: Date.now() + (result.status === 200 ? 5 : 1) * 60e3 });
    if (cache.size > 5000) cache.delete(cache.keys().next().value);
    return result;
  }

  // Per-IP limit on lookups, so the page can't be used to scan for café names
  const hits = new Map();
  function limited(ip) {
    const now = Date.now();
    const h = (hits.get(ip) || []).filter(t => now - t < 60e3);
    h.push(now); hits.set(ip, h);
    if (hits.size > 10000) hits.delete(hits.keys().next().value);
    return h.length > 30;
  }

  function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
    res.writeHead(status, {
      'content-type': type,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; img-src 'self' https: data:; connect-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'permissions-policy': 'geolocation=(), camera=(), microphone=()',
      ...extra,
    });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://portal');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' }, undefined, { allow: 'GET, HEAD' });
      if (url.pathname === '/healthz') return send(res, 200, { ok: true });
      if (url.pathname === '/api/lookup') {
        const ip = (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
        if (limited(ip)) return send(res, 429, { error: 'Too many tries. Please wait a minute.' });
        const code = normalizeCode(url.searchParams.get('cafe'), domain);
        const bad = validateCode(code, reserved);
        if (bad) return send(res, 400, { error: bad });
        const r = await lookup(code);
        return send(res, r.status, r.status === 200 ? r.cafe : { error: r.error }, undefined, { 'cache-control': 'no-store' });
      }
      const f = files[url.pathname];
      if (f) return send(res, 200, req.method === 'HEAD' ? '' : f.body, f.type, { 'cache-control': f.cache });
      return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    } catch (e) {
      console.error(e);
      if (!res.headersSent) send(res, 500, { error: 'Something went wrong. Please try again.' });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3100;
  createPortal().listen(port, () => console.log(`Pixberry portal running on http://localhost:${port}`));
}

module.exports = { createPortal, normalizeCode, validateCode };
