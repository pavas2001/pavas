'use strict';
// AI features. With ANTHROPIC_API_KEY set, Claude writes owners' offers (optionally looking at the
// uploaded photo) and picks deals for each diner. Without a key, simple rules stand in so the
// site still works.
const fs = require('node:fs');
const path = require('node:path');
const { UPLOAD_DIR } = require('./db');

const MODEL = process.env.AI_MODEL || 'claude-opus-5-5';
let client = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new (Anthropic.default || Anthropic)();
  }
  return client;
}
const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

// One structured call. Returns parsed JSON, or null on any failure (callers fall back to rules).
async function askJson({ system, content, schema, maxTokens = 2000 }) {
  const c = getClient();
  if (!c) return null;
  try {
    const res = await c.beta.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    });
    if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
    const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return JSON.parse(text);
  } catch (err) {
    console.error('[ai]', err.status || '', err.message);
    return null;
  }
}

function photoBlock(photo) {
  if (!photo || !photo.startsWith('/uploads/')) return null;
  const file = path.join(UPLOAD_DIR, path.basename(photo));
  try {
    const data = fs.readFileSync(file);
    if (data.length > 4.5 * 1024 * 1024) return null;
    const ext = path.extname(file).toLowerCase();
    const media_type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { type: 'image', source: { type: 'base64', media_type, data: data.toString('base64') } };
  } catch { return null; }
}

const OFFER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'badge', 'unit', 'items', 'terms', 'price', 'original_price'],
  properties: {
    title: { type: 'string', description: 'Short catchy title, max 40 characters' },
    description: { type: 'string', description: 'One or two warm sentences, max 160 characters' },
    badge: { type: 'string', description: 'Big number on the coupon, e.g. "20%", "₹99", "1+1", "FREE"' },
    unit: { type: 'string', description: 'Word under the badge, e.g. "OFF", "COMBO", "DESSERT"' },
    items: { type: 'string', description: 'For combos: items joined with " + ". Empty for coupons.' },
    terms: { type: 'string', description: 'Short fair terms, max 90 characters' },
    price: { type: 'integer', description: 'Combo price in rupees, 0 for coupons' },
    original_price: { type: 'integer', description: 'Combo price before discount in rupees, 0 for coupons' },
  },
};

function ruleOffer({ kind, notes, cafeName, price, originalPrice }) {
  const n = String(notes || '').trim();
  const pct = (n.match(/(\d{1,2})\s*%/) || [])[1];
  const rupees = (n.match(/(?:₹|rs\.?|inr)\s*(\d{2,5})/i) || [])[1];
  const forPrice = (n.match(/\b(?:for|at|@|only)\s*(?:₹|rs\.?\s*)?(\d{2,5})/i) || [])[1];
  const wasPrice = (n.match(/\b(?:usually|was|instead of|mrp|worth|normally)\s*(?:₹|rs\.?\s*)?(\d{2,5})/i) || [])[1];
  const cap = s => s.replace(/^./, c => c.toUpperCase());
  const items = kind === 'combo'
    ? n.split(/\b(?:for|at|@|only|usually|was|instead of|mrp|worth|normally)\b\s*(?:₹|rs\.?\s*)?\d/i)[0]
      .split(/\s*(?:\+|,|&|\band\b|\bwith\b)\s*/i).map(s => s.replace(/[^\p{L}\s'-]/gu, '').trim()).filter(Boolean).slice(0, 4).map(cap)
    : [];
  const title = kind === 'combo'
    ? (items.length ? items.slice(0, 2).join(' & ') + ' combo' : 'House combo')
    : (pct ? `${pct}% off your bill` : rupees ? `₹${rupees} off your bill` : 'Welcome treat');
  const p = Number(price) || Number(forPrice) || 0;
  const o = Number(originalPrice) || Number(wasPrice) || 0;
  return {
    title: title.slice(0, 40).replace(/^./, c => c.toUpperCase()),
    description: kind === 'combo' && items.length
      ? `${items.join(', ').replace(/, ([^,]*)$/, ' and $1')} together${p && o > p ? ` for ₹${p} instead of ₹${o}` : ''}, only on PomCaff.`
      : n ? cap(n).slice(0, 160) : `A little something from ${cafeName || 'us'}, just for PomCaff diners.`,
    badge: kind === 'combo' ? (p ? `₹${p}` : 'COMBO') : (pct ? `${pct}%` : rupees ? `₹${rupees}` : 'FREE'),
    unit: kind === 'combo' ? 'COMBO' : (pct || rupees ? 'OFF' : 'TREAT'),
    items: items.join(' + '),
    terms: 'Show your PomCaff code at the counter. One use per person.',
    price: kind === 'combo' ? p : 0,
    original_price: kind === 'combo' ? o : 0,
  };
}

// Owner gives a few words (+ optional photo); returns a ready-to-publish draft.
async function writeOffer({ kind, notes, cafe, photo, price, originalPrice }) {
  const content = [];
  const img = photoBlock(photo);
  if (img) content.push(img);
  content.push({
    type: 'text',
    text: `Write a ${kind === 'combo' ? 'combo offer' : 'discount coupon'} for an Indian ${cafe?.type || 'cafe'} called "${cafe?.name || 'our cafe'}"${cafe?.area ? ` in ${cafe.area}` : ''}.\n` +
      `Owner's notes: ${String(notes || '').slice(0, 600) || '(none)'}\n` +
      (price ? `Combo price: ₹${price}${originalPrice ? `, usual price ₹${originalPrice}` : ''}\n` : '') +
      (img ? 'The photo shows what is being offered; use what you see.\n' : '') +
      'Keep any numbers the owner gave. Do not invent prices the owner did not give, except a sensible combo original_price above the price.',
  });
  const out = await askJson({
    system: 'You write short, honest, appetising offer copy for PomCaff, a deals app for cafés, restaurants and hotels in India. Plain words, no hype, no emojis, prices in rupees.',
    content, schema: OFFER_SCHEMA, maxTokens: 1500,
  });
  const base = ruleOffer({ kind, notes, cafeName: cafe?.name, price, originalPrice });
  if (!out) return { ...base, ai: false };
  const clip = (s, n) => String(s || '').trim().slice(0, n);
  return {
    title: clip(out.title, 60) || base.title,
    description: clip(out.description, 240) || base.description,
    badge: clip(out.badge, 8) || base.badge,
    unit: clip(out.unit, 10) || base.unit,
    items: kind === 'combo' ? clip(out.items, 160) : '',
    terms: clip(out.terms, 140) || base.terms,
    price: kind === 'combo' ? (Number(price) || Math.max(0, out.price | 0) || null) : null,
    original_price: kind === 'combo' ? (Number(originalPrice) || Math.max(0, out.original_price | 0) || null) : null,
    ai: true,
  };
}

// Rank live offers for a diner from what they claimed before. Returns [{id, reason}].
function rulePicks(offers, history) {
  const likedTypes = new Map(), likedCafes = new Set();
  for (const h of history) { likedTypes.set(h.type, (likedTypes.get(h.type) || 0) + 1); likedCafes.add(h.cafe_id); }
  const claimed = new Set(history.map(h => h.offer_id));
  return offers.filter(o => !claimed.has(o.id)).map(o => {
    let score = (likedTypes.get(o.type) || 0) * 2 + (o.kind === 'combo' ? 1 : 0) + (o.sample ? 0 : 1.5) + (o.rating || 4) / 5;
    let reason = 'Popular right now';
    if (likedCafes.has(o.cafe_id)) { score += 3; reason = `More from ${o.cafe_name}, a place you liked`; }
    else if (likedTypes.get(o.type)) reason = `You like ${o.type === 'resto' ? 'resto-cafés' : o.type + 's'}`;
    else if (o.kind === 'combo' && o.original_price && o.price) reason = `Save ₹${o.original_price - o.price} on a combo`;
    return { id: o.id, reason, score };
  }).sort((a, b) => b.score - a.score).slice(0, 6).map(({ id, reason }) => ({ id, reason }));
}

const PICK_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: {
    picks: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'reason'],
        properties: { id: { type: 'integer' }, reason: { type: 'string', description: 'Why this suits the diner, max 60 characters' } },
      },
    },
  },
};

const pickCache = new Map(); // userId -> {key, at, picks}
async function pickForYou(userId, offers, history) {
  if (!offers.length) return { picks: [], ai: false };
  const key = offers.map(o => o.id).join(',') + '|' + history.map(h => h.offer_id).join(',');
  const hit = pickCache.get(userId);
  if (hit && hit.key === key && Date.now() - hit.at < 30 * 60e3) return hit.value;

  let value = { picks: rulePicks(offers, history), ai: false };
  if (aiEnabled()) {
    const claimed = new Set(history.map(h => h.offer_id));
    const list = offers.filter(o => !claimed.has(o.id)).slice(0, 60).map(o =>
      `${o.id} | ${o.kind} | ${o.title} | ${o.badge} ${o.unit} | ${o.cafe_name} (${o.type}, ${o.area})${o.price ? ` | ₹${o.price}` : ''}`).join('\n');
    const past = history.slice(0, 20).map(h => `${h.title} at ${h.cafe_name} (${h.type})`).join('\n') || '(new diner, nothing claimed yet)';
    const out = await askJson({
      system: 'You recommend café and restaurant deals on PomCaff. Pick only from the given list, by id. Reasons are short and specific, addressed to the diner as "you".',
      content: [{ type: 'text', text: `Deals this diner claimed before:\n${past}\n\nLive deals (id | kind | title | badge | café | price):\n${list}\n\nPick the 6 best deals for this diner, best first, mixing coupons and combos.` }],
      schema: PICK_SCHEMA, maxTokens: 1200,
    });
    const valid = new Set(offers.map(o => o.id));
    const picks = (out?.picks || []).filter(p => valid.has(p.id) && !claimed.has(p.id)).slice(0, 6)
      .map(p => ({ id: p.id, reason: String(p.reason || '').slice(0, 80) }));
    if (picks.length) value = { picks, ai: true };
  }
  pickCache.set(userId, { key, at: Date.now(), value });
  return value;
}

module.exports = { aiEnabled, askJson, writeOffer, pickForYou, ruleOffer, rulePicks };
