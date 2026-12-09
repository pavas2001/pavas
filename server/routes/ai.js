'use strict';
// AI features powered by NVIDIA Nemotron 3 Ultra (see server/ai.js for configuration):
//   - Assistant: managers ask questions about the café; answers are based on a snapshot of the
//     café's own figures (sales, items, hours, stock, food cost). No customer contact details are sent.
//   - Menu descriptions: write a short guest-facing description for a menu item.
const express = require('express');
const { all, get } = require('../db');
const U = require('../util');
const A = require('../auth');
const AI = require('../ai');
const R = require('./reports');
const { foodCost } = require('./inventory');

const r = express.Router();

r.get('/ai/status', A.requireUser, (_req, res) => {
  const c = AI.config();
  res.json({ enabled: c.enabled, model: c.model });
});

const rs = p => Math.round(Number(p || 0)) / 100; // paise → rupees
function periodSummary(req, from, to) {
  const s = R.summary(R.range({ query: { from, to }, branchId: req.branchId }));
  return {
    from, to, paid_orders: s.orders, gross_sales: rs(s.gross), net_after_refunds: rs(s.net), avg_order: rs(s.avg_order),
    discounts: rs(s.discounts), tax: rs(s.tax), service_charge: rs(s.service_charge), refunds: rs(s.refunds),
    cancelled_orders: s.cancelled.n, cancelled_order_value: rs(s.cancelled.value), cancelled_items: s.cancelled_items.n,
    by_type: s.by_type.map(x => ({ type: x.type, orders: x.orders, sales: rs(x.sales) })),
    by_source: s.by_source.map(x => ({ source: x.source === 'qr' ? 'QR (guest phone)' : 'POS (staff)', orders: x.orders, sales: rs(x.sales) })),
    payments: s.payments.map(x => ({ method: x.method, kind: x.kind, count: x.n, amount: rs(x.amount) })),
  };
}
const shift = (date, days) => new Date(Date.parse(date) + days * 86400e3).toISOString().slice(0, 10);

// A compact, factual picture of the café for the model to answer from.
function snapshot(req) {
  const today = U.localParts().date;
  const d30 = shift(today, -29);
  const rg30 = R.range({ query: { from: d30, to: today }, branchId: req.branchId });
  const w30 = R.where(rg30);
  const branch = get('SELECT name FROM branches WHERE id = ?', req.branchId);
  const items = all(`SELECT oi.name, c.name AS category, SUM(oi.qty) AS qty, SUM(oi.qty*oi.unit_price) AS sales
    FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN items i ON i.id = oi.item_id LEFT JOIN categories c ON c.id = i.category_id
    WHERE ${w30.sql} AND oi.kds_status != 'cancelled' GROUP BY oi.name ORDER BY qty DESC`, ...w30.p);
  const sold = new Set(items.map(x => x.name));
  const unsold = all(`SELECT i.name, c.name AS category FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.available = 1`).filter(i => !sold.has(i.name));
  const fc = foodCost(35);
  const withRecipe = fc.items.filter(x => x.has_recipe);
  return {
    cafe: U.getSetting('cafe').name, branch: branch?.name || null, today, weekday: new Date(`${today}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    local_time: new Date().toLocaleTimeString('en-IN', { timeZone: U.getSetting('timezone'), hour: '2-digit', minute: '2-digit', hour12: false }),
    currency: U.getSetting('currency').code, money_note: 'All money values are in rupees (whole currency units), including tax unless stated.',
    today_so_far: periodSummary(req, today, today),
    yesterday: periodSummary(req, shift(today, -1), shift(today, -1)),
    last_7_days: periodSummary(req, shift(today, -6), today),
    previous_7_days: periodSummary(req, shift(today, -13), shift(today, -7)),
    last_30_days: periodSummary(req, d30, today),
    daily_sales_last_30_days: all(`SELECT strftime('%Y-%m-%d', ${R.localExpr(rg30)}) AS day, COUNT(*) AS orders, SUM(o.total) AS sales FROM orders o WHERE ${w30.sql} GROUP BY day ORDER BY day`, ...w30.p)
      .map(x => ({ day: x.day, orders: x.orders, sales: rs(x.sales) })),
    busy_hours_last_30_days: all(`SELECT CAST(strftime('%H', ${R.localExpr(rg30, 'o.created_at')}) AS INTEGER) AS hour, COUNT(*) AS orders, SUM(o.total) AS sales FROM orders o WHERE ${w30.sql} GROUP BY hour ORDER BY hour`, ...w30.p)
      .map(x => ({ hour: `${String(x.hour).padStart(2, '0')}:00`, orders: x.orders, sales: rs(x.sales) })),
    best_sellers_last_30_days: items.slice(0, 15).map(x => ({ item: x.name, category: x.category, qty: x.qty, sales: rs(x.sales) })),
    slow_sellers_last_30_days: items.slice(15).reverse().slice(0, 10).map(x => ({ item: x.name, category: x.category, qty: x.qty, sales: rs(x.sales) })),
    menu_items_not_sold_in_30_days: unsold.slice(0, 30).map(x => x.name),
    categories_last_30_days: all(`SELECT COALESCE(c.name, 'Uncategorised') AS category, SUM(oi.qty) AS qty, SUM(oi.qty*oi.unit_price) AS sales FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN items i ON i.id = oi.item_id LEFT JOIN categories c ON c.id = i.category_id
      WHERE ${w30.sql} AND oi.kds_status != 'cancelled' GROUP BY category ORDER BY sales DESC`, ...w30.p).map(x => ({ category: x.category, qty: x.qty, sales: rs(x.sales) })),
    menu: { items_on_menu: get('SELECT COUNT(*) AS n FROM items WHERE available = 1').n, sold_out_now: all('SELECT name FROM items WHERE available = 1 AND sold_out = 1').map(x => x.name) },
    food_cost: {
      target_food_cost_pct: fc.target_pct,
      items_with_recipes: withRecipe.length, items_without_recipes: fc.items.length - withRecipe.length,
      highest_food_cost_pct: withRecipe.filter(x => x.food_cost_pct != null).sort((a, b) => b.food_cost_pct - a.food_cost_pct).slice(0, 10)
        .map(x => ({ item: x.name + (x.variant ? ` (${x.variant})` : ''), price_before_tax: rs(x.net_price), cost: rs(x.cost), margin: rs(x.margin), food_cost_pct: x.food_cost_pct, above_target: x.low_margin })),
    },
    low_stock: all(`SELECT i.name, i.unit, i.low_stock_level, COALESCE(SUM(m.qty),0) AS level FROM ingredients i LEFT JOIN stock_movements m ON m.ingredient_id = i.id WHERE i.active = 1 AND i.low_stock_level > 0 GROUP BY i.id HAVING level <= i.low_stock_level ORDER BY level - i.low_stock_level LIMIT 15`)
      .map(x => ({ ingredient: x.name, in_stock: +Number(x.level).toFixed(2), alert_level: x.low_stock_level, unit: x.unit })),
    expiring_within_7_days: all(`SELECT i.name, m.batch_no, m.expiry_date FROM stock_movements m JOIN ingredients i ON i.id = m.ingredient_id WHERE m.type = 'received' AND m.expiry_date IS NOT NULL AND m.expiry_date <= ? AND m.expiry_date >= ? ORDER BY m.expiry_date LIMIT 15`, shift(today, 7), today)
      .map(x => ({ ingredient: x.name, batch: x.batch_no || null, expires: x.expiry_date })),
    live_now: {
      open_orders: get(`SELECT COUNT(*) AS n FROM orders WHERE branch_id = ? AND status IN ('open','billed')`, req.branchId).n,
      waiting_list: get(`SELECT COUNT(*) AS n FROM waitlist WHERE branch_id = ? AND status = 'waiting'`, req.branchId).n,
      reservations_today: get(`SELECT COUNT(*) AS n FROM reservations WHERE branch_id = ? AND date = ? AND status IN ('booked','arrived')`, req.branchId, today).n,
    },
    guest_feedback_last_30_days: get(`SELECT COUNT(*) AS ratings, ROUND(AVG(rating),2) AS avg_stars FROM feedback WHERE created_at >= datetime('now','-30 days')`),
  };
}

const SYSTEM_PROMPT = `You are the business assistant inside Pixberry ERP, the management software of a café.
You help the café's owner and managers understand their numbers and decide what to do.
Rules:
- Answer from the café data provided below. Never invent figures. If the data does not cover the question, say so and suggest which Pixberry screen (Reports, Inventory, Recipes & costing, Menu) to check.
- Be concise and practical: lead with the answer, then at most 3-5 short bullet points or a small table.
- Give concrete, actionable suggestions when asked for advice (menu, pricing, staffing, stock, promotions).
- Use the café's currency with the ₹ symbol for INR. Use plain Markdown (bold, bullets, simple tables). No headings larger than ###.
- Keep a friendly, professional tone. Reply in the language the user writes in.`;

const clip = (s, n) => String(s ?? '').slice(0, n);

r.post('/ai/ask', A.requirePerm('reports.view'), async (req, res) => {
  const question = clip(req.body?.question, 2000).trim();
  if (!question) throw U.httpError(400, 'Please type a question.');
  AI.rateLimit(req.user.id);
  const history = (Array.isArray(req.body?.history) ? req.body.history : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-8).map(m => ({ role: m.role, content: clip(m.content, 4000) }));
  const data = snapshot(req);
  const messages = [
    { role: 'system', content: `${SYSTEM_PROMPT}\n\nCafé data (JSON, generated ${new Date().toISOString()}):\n${JSON.stringify(data)}` },
    ...history,
    { role: 'user', content: question },
  ];
  const out = await AI.chat(messages, { maxTokens: 8192 });
  res.json({ answer: out.text, model: out.model, truncated: out.finish_reason === 'length' });
});

r.post('/ai/describe-item', A.requirePerm('menu.manage'), async (req, res) => {
  const b = req.body || {};
  const name = clip(b.name, 120).trim();
  if (!name) throw U.httpError(400, 'Enter the item name first.');
  AI.rateLimit(req.user.id);
  const diet = { veg: 'vegetarian', nonveg: 'non-vegetarian', egg: 'contains egg', vegan: 'vegan' }[b.diet] || '';
  const category = b.category_id ? get('SELECT name FROM categories WHERE id = ?', Number(b.category_id))?.name : '';
  const facts = [
    `Item: ${name}`, category && `Menu category: ${category}`, diet && `Diet: ${diet}`,
    b.is_combo && b.combo_items && `Combo includes: ${clip(b.combo_items, 300)}`,
    b.description && `Current description (improve it, keep its facts): ${clip(b.description, 500)}`,
    b.notes && `Notes from the café: ${clip(b.notes, 300)}`,
  ].filter(Boolean).join('\n');
  const out = await AI.chat([
    { role: 'system', content: `You write menu descriptions for ${U.getSetting('cafe').name}, a café. Write ONE appetising description of 1-2 short sentences (at most 160 characters) for the item below. Only mention ingredients that are obvious from the name or given in the facts; do not invent allergens, prices or claims. Output only the description text, without quotes, labels or emoji.` },
    { role: 'user', content: facts },
  ], { maxTokens: 2048 });
  const text = out.text.replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').trim();
  res.json({ description: text.length > 300 ? `${text.slice(0, 297).replace(/\s+\S*$/, '')}…` : text, model: out.model });
});

module.exports = { router: r, snapshot };
