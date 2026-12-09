'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { all, get, run, tx, UPLOAD_DIR } = require('./db');
const auth = require('./auth');
const ai = require('./ai');
const { HttpError, requireRole } = auth;

const r = express.Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const TYPES = ['cafe', 'resto', 'hotel', 'bakery'];
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : null; };
const photoPath = v => { const s = str(v, 200); return /^\/(uploads|img)\/[\w.-]+\.(jpe?g|png|webp)$/i.test(s) ? s : ''; };
const today = () => new Date().toISOString().slice(0, 10);

const OFFER_SELECT = `SELECT o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating, c.sample cafe_sample
  FROM offers o JOIN cafes c ON c.id = o.cafe_id`;
const LIVE = `o.active = 1 AND (o.valid_until IS NULL OR o.valid_until >= ?)`;

function publicOffer(o) {
  return {
    id: o.id, kind: o.kind, title: o.title, description: o.description, badge: o.badge, unit: o.unit,
    items: o.items, price: o.price, originalPrice: o.original_price, terms: o.terms, validUntil: o.valid_until,
    photo: o.photo || o.cafe_photo, sample: !!o.sample, ai: !!o.ai, active: !!o.active, createdAt: o.created_at,
    cafe: { id: o.cafe_id, name: o.cafe_name, type: o.type, area: o.area, city: o.city, rating: o.rating },
  };
}
function publicCafe(c) {
  return { id: c.id, name: c.name, type: c.type, area: c.area, city: c.city, address: c.address, about: c.about,
    photo: c.photo, rating: c.rating, sample: !!c.sample, offers: c.offers ?? undefined };
}

// ---------- Auth ----------
r.post('/auth/otp', wrap(async (req, res) => {
  const { phone, role, mode } = req.body || {};
  const out = await auth.requestOtp({ phone, role, mode: mode === 'signup' ? 'signup' : 'login', ip: req.ip });
  res.json(out);
}));

r.post('/auth/verify', wrap(async (req, res) => {
  const b = req.body || {};
  const role = b.role === 'owner' ? 'owner' : 'customer';
  const phone = auth.normPhone(b.phone);
  if (!phone) throw new HttpError(400, 'Enter a valid mobile number.');
  const existing = get('SELECT * FROM users WHERE phone = ? AND role = ?', phone, role);
  if (b.mode === 'signup' && !existing) {
    if (!str(b.name, 60)) throw new HttpError(400, 'Please tell us your name.');
    if (role === 'owner') {
      const c = b.cafe || {};
      if (!str(c.name, 80)) throw new HttpError(400, 'Please enter your café name.');
      if (!TYPES.includes(c.type)) throw new HttpError(400, 'Pick what kind of place it is.');
    }
  }
  auth.checkOtp(phone, role, b.code);
  let user = existing;
  if (!user) {
    if (b.mode !== 'signup') throw new HttpError(404, 'No account with this number yet. Please sign up first.');
    user = tx(() => {
      const id = Number(run('INSERT INTO users (phone, role, name, created_at) VALUES (?,?,?,?)', phone, role, str(b.name, 60), Date.now()).lastInsertRowid);
      if (role === 'owner') {
        const c = b.cafe;
        run('INSERT INTO cafes (owner_id, name, type, area, city, created_at) VALUES (?,?,?,?,?,?)',
          id, str(c.name, 80), c.type, str(c.area, 60), str(c.city, 60), Date.now());
      }
      return get('SELECT * FROM users WHERE id = ?', id);
    });
  }
  auth.setSessionCookie(req, res, auth.createSession(user.id));
  res.json({ user: { id: user.id, name: user.name, role: user.role, phone: user.phone } });
}));

r.post('/auth/logout', (req, res) => { auth.logout(req, res); res.json({ ok: true }); });

r.get('/me', (req, res) => {
  const cafe = req.user?.role === 'owner' ? get('SELECT * FROM cafes WHERE owner_id = ?', req.user.id) : null;
  res.json({ user: req.user, cafe: cafe ? publicCafe(cafe) : null, smsTestMode: auth.testMode(), ai: ai.aiEnabled() });
});

// ---------- Public browsing ----------
r.get('/offers', (req, res) => {
  const where = [LIVE], params = [today()];
  if (['coupon', 'combo'].includes(req.query.kind)) { where.push('o.kind = ?'); params.push(req.query.kind); }
  if (TYPES.includes(req.query.type)) { where.push('c.type = ?'); params.push(req.query.type); }
  if (int(req.query.cafe)) { where.push('o.cafe_id = ?'); params.push(int(req.query.cafe)); }
  const q = str(req.query.q, 60);
  if (q) { where.push('(o.title LIKE ? OR o.items LIKE ? OR c.name LIKE ? OR c.area LIKE ?)'); params.push(...Array(4).fill(`%${q}%`)); }
  const rows = all(`${OFFER_SELECT} WHERE ${where.join(' AND ')} ORDER BY o.sample ASC, o.created_at DESC LIMIT 200`, ...params);
  res.json({ offers: rows.map(publicOffer) });
});

// Newest offers for the auto-scrolling hero: owners' real offers come first.
r.get('/offers/featured', (_req, res) => {
  const rows = all(`${OFFER_SELECT} WHERE ${LIVE} AND o.photo != '' ORDER BY o.sample ASC, o.created_at DESC LIMIT 8`, today());
  res.json({ offers: rows.map(publicOffer) });
});

r.get('/cafes', (req, res) => {
  const where = ['1=1'], params = [today()];
  if (TYPES.includes(req.query.type)) { where.push('c.type = ?'); params.push(req.query.type); }
  const rows = all(`SELECT c.*, (SELECT COUNT(*) FROM offers o WHERE o.cafe_id = c.id AND ${LIVE}) offers
    FROM cafes c WHERE ${where.join(' AND ')} ORDER BY c.sample ASC, offers DESC, c.created_at DESC LIMIT 200`, ...params);
  res.json({ cafes: rows.filter(c => c.offers > 0 || c.photo).map(publicCafe) });
});

r.get('/cafes/:id', (req, res) => {
  const c = get('SELECT * FROM cafes WHERE id = ?', int(req.params.id));
  if (!c) throw new HttpError(404, 'Café not found.');
  const offers = all(`${OFFER_SELECT} WHERE o.cafe_id = ? AND ${LIVE} ORDER BY o.created_at DESC`, c.id, today());
  res.json({ cafe: publicCafe(c), offers: offers.map(publicOffer) });
});

// ---------- Diners ----------
const codeFor = () => 'PC-' + crypto.randomBytes(4).toString('hex').toUpperCase().replace(/(.{4})/, '$1-');

r.post('/claims', requireRole('customer'), (req, res) => {
  const o = get(`${OFFER_SELECT} WHERE o.id = ? AND ${LIVE}`, int(req.body?.offerId), today());
  if (!o) throw new HttpError(404, 'This offer is no longer available.');
  let claim = get('SELECT * FROM claims WHERE user_id = ? AND offer_id = ?', req.user.id, o.id);
  if (!claim) {
    run('INSERT INTO claims (user_id, offer_id, code, created_at) VALUES (?,?,?,?)', req.user.id, o.id, codeFor(), Date.now());
    claim = get('SELECT * FROM claims WHERE user_id = ? AND offer_id = ?', req.user.id, o.id);
  }
  res.json({ claim: { code: claim.code, status: claim.status, offer: publicOffer(o) } });
});

r.get('/claims', requireRole('customer'), (req, res) => {
  const rows = all(`SELECT cl.code, cl.status, cl.created_at claimed_at, cl.redeemed_at, o.*, c.name cafe_name, c.type, c.area, c.city, c.photo cafe_photo, c.rating
    FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN cafes c ON c.id = o.cafe_id WHERE cl.user_id = ? ORDER BY cl.created_at DESC`, req.user.id);
  res.json({ claims: rows.map(x => ({ code: x.code, status: x.status, claimedAt: x.claimed_at, redeemedAt: x.redeemed_at, offer: publicOffer(x) })) });
});

r.get('/for-you', requireRole('customer'), wrap(async (req, res) => {
  const offers = all(`${OFFER_SELECT} WHERE ${LIVE} ORDER BY o.created_at DESC LIMIT 120`, today());
  const history = all(`SELECT cl.offer_id, o.title, o.cafe_id, c.name cafe_name, c.type FROM claims cl JOIN offers o ON o.id = cl.offer_id
    JOIN cafes c ON c.id = o.cafe_id WHERE cl.user_id = ? ORDER BY cl.created_at DESC`, req.user.id);
  const { picks, ai: byAi } = await ai.pickForYou(req.user.id, offers, history);
  const byId = new Map(offers.map(o => [o.id, o]));
  res.json({ ai: byAi, picks: picks.map(p => ({ reason: p.reason, offer: publicOffer(byId.get(p.id)) })) });
}));

// ---------- Café owners ----------
const owner = requireRole('owner');
function myCafe(req) {
  const c = get('SELECT * FROM cafes WHERE owner_id = ?', req.user.id);
  if (!c) throw new HttpError(404, 'No café is linked to this account.');
  return c;
}
function offerFields(b, kind) {
  const f = {
    title: str(b.title, 60), description: str(b.description, 240), badge: str(b.badge, 8), unit: str(b.unit, 10) || 'OFF',
    items: kind === 'combo' ? str(b.items, 160) : '', price: kind === 'combo' ? int(b.price) : null,
    original_price: kind === 'combo' ? int(b.originalPrice) : null, terms: str(b.terms, 140), photo: photoPath(b.photo),
    valid_until: /^\d{4}-\d{2}-\d{2}$/.test(b.validUntil || '') ? b.validUntil : null, ai: b.ai ? 1 : 0,
  };
  if (!f.title) throw new HttpError(400, 'Give the offer a title.');
  if (!f.badge) throw new HttpError(400, 'Add the headline number, like 20% or ₹199.');
  if (kind === 'combo' && !f.items) throw new HttpError(400, 'List what is in the combo.');
  return f;
}

r.get('/partner/offers', owner, (req, res) => {
  const c = myCafe(req);
  const rows = all(`${OFFER_SELECT} WHERE o.cafe_id = ? ORDER BY o.created_at DESC`, c.id);
  const counts = new Map(all(`SELECT offer_id, COUNT(*) n, SUM(status = 'redeemed') used FROM claims WHERE offer_id IN (SELECT id FROM offers WHERE cafe_id = ?) GROUP BY offer_id`, c.id).map(x => [x.offer_id, x]));
  res.json({ offers: rows.map(o => ({ ...publicOffer(o), claims: counts.get(o.id)?.n || 0, redeemed: counts.get(o.id)?.used || 0 })) });
});

r.post('/partner/offers', owner, (req, res) => {
  const c = myCafe(req);
  const kind = req.body?.kind === 'combo' ? 'combo' : 'coupon';
  if (get('SELECT COUNT(*) n FROM offers WHERE cafe_id = ?', c.id).n >= 50) throw new HttpError(400, 'You can have up to 50 offers. Delete an old one first.');
  const f = offerFields(req.body || {}, kind);
  const id = Number(run(`INSERT INTO offers (cafe_id, kind, title, description, badge, unit, items, price, original_price, terms, valid_until, photo, ai, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, c.id, kind, f.title, f.description, f.badge, f.unit, f.items, f.price, f.original_price, f.terms, f.valid_until, f.photo, f.ai, Date.now()).lastInsertRowid);
  res.json({ offer: publicOffer(get(`${OFFER_SELECT} WHERE o.id = ?`, id)) });
});

function myOffer(req) {
  const o = get('SELECT o.* FROM offers o JOIN cafes c ON c.id = o.cafe_id WHERE o.id = ? AND c.owner_id = ?', int(req.params.id), req.user.id);
  if (!o) throw new HttpError(404, 'Offer not found.');
  return o;
}
r.patch('/partner/offers/:id', owner, (req, res) => {
  const o = myOffer(req);
  if (typeof req.body?.active === 'boolean' && Object.keys(req.body).length === 1) {
    run('UPDATE offers SET active = ? WHERE id = ?', req.body.active ? 1 : 0, o.id);
  } else {
    const f = offerFields(req.body || {}, o.kind);
    run(`UPDATE offers SET title=?, description=?, badge=?, unit=?, items=?, price=?, original_price=?, terms=?, valid_until=?, photo=? WHERE id = ?`,
      f.title, f.description, f.badge, f.unit, f.items, f.price, f.original_price, f.terms, f.valid_until, f.photo, o.id);
  }
  res.json({ offer: publicOffer(get(`${OFFER_SELECT} WHERE o.id = ?`, o.id)) });
});
r.delete('/partner/offers/:id', owner, (req, res) => {
  run('DELETE FROM offers WHERE id = ?', myOffer(req).id);
  res.json({ ok: true });
});

r.put('/partner/cafe', owner, (req, res) => {
  const c = myCafe(req), b = req.body || {};
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, 'Café name cannot be empty.');
  if (!TYPES.includes(b.type)) throw new HttpError(400, 'Pick what kind of place it is.');
  run('UPDATE cafes SET name=?, type=?, area=?, city=?, address=?, about=?, photo=? WHERE id = ?',
    name, b.type, str(b.area, 60), str(b.city, 60), str(b.address, 160), str(b.about, 300), photoPath(b.photo) || c.photo, c.id);
  res.json({ cafe: publicCafe(get('SELECT * FROM cafes WHERE id = ?', c.id)) });
});

// Photos arrive as data URLs (the browser shrinks them first).
r.post('/partner/upload', owner, (req, res) => {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.dataUrl || ''));
  if (!m) throw new HttpError(400, 'Please upload a JPG, PNG or WebP photo.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) throw new HttpError(400, 'Photo is too large (max 5 MB).');
  const magic = buf.subarray(0, 12).toString('hex');
  const ok = { jpeg: magic.startsWith('ffd8ff'), png: magic.startsWith('89504e47'), webp: magic.startsWith('52494646') && magic.slice(16) === '57454250' }[m[1]];
  if (!ok) throw new HttpError(400, 'That file is not a valid image.');
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  res.json({ url: '/uploads/' + name });
});

r.post('/partner/ai/write', owner, wrap(async (req, res) => {
  const c = myCafe(req), b = req.body || {};
  const kind = b.kind === 'combo' ? 'combo' : 'coupon';
  const draft = await ai.writeOffer({ kind, notes: str(b.notes, 600), cafe: c, photo: photoPath(b.photo), price: int(b.price), originalPrice: int(b.originalPrice) });
  res.json({ draft });
}));

r.post('/partner/redeem', owner, (req, res) => {
  const c = myCafe(req);
  const code = str(req.body?.code, 20).toUpperCase().replace(/\s/g, '');
  const cl = get(`SELECT cl.*, o.title, u.name FROM claims cl JOIN offers o ON o.id = cl.offer_id JOIN users u ON u.id = cl.user_id
    WHERE cl.code = ? AND o.cafe_id = ?`, code, c.id);
  if (!cl) throw new HttpError(404, 'No coupon with this code at your café.');
  if (cl.status === 'redeemed') throw new HttpError(409, `Already used on ${new Date(cl.redeemed_at).toLocaleString('en-IN')}.`);
  run(`UPDATE claims SET status = 'redeemed', redeemed_at = ? WHERE id = ?`, Date.now(), cl.id);
  res.json({ ok: true, title: cl.title, diner: cl.name });
});

r.get('/partner/stats', owner, (req, res) => {
  const c = myCafe(req);
  const s = get(`SELECT COUNT(*) claims, COALESCE(SUM(cl.status = 'redeemed'), 0) redeemed FROM claims cl JOIN offers o ON o.id = cl.offer_id WHERE o.cafe_id = ?`, c.id);
  const live = get(`SELECT COUNT(*) n FROM offers o WHERE o.cafe_id = ? AND ${LIVE}`, c.id, today()).n;
  res.json({ live, claims: s.claims, redeemed: s.redeemed });
});

// ---------- Errors ----------
r.use((req, _res, next) => next(new HttpError(404, 'Not found.')));
r.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message });
});

module.exports = r;
