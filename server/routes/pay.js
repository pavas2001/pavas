'use strict';
// Pay Display, staff side: put a bill's UPI QR on the counter screen, clear it, and show the same QR in the POS.
const express = require('express');
const QRCode = require('qrcode');
const U = require('../util');
const A = require('../auth');
const O = require('../orders');
const P = require('../paydisplay');

const r = express.Router();
const TAKE = A.requirePerm('payments.take', 'orders.create');

function mustOrder(req) {
  const o = O.getOrder(Number(req.params.id));
  if (!o || o.branch_id !== req.branchId) throw U.httpError(404, 'Order not found');
  return o;
}

// Payment displays in this branch and what each is showing
r.get('/pay/displays', TAKE, (req, res) => res.json({ ready: P.isReady(), displays: P.payDevices(req.branchId) }));

// Show this order's bill on a display (body.device_id), or on the table's / counter display
r.post('/orders/:id/pay-display', TAKE, (req, res) => {
  const o = mustOrder(req);
  const ids = P.show(o, req.body?.device_id ? Number(req.body.device_id) : null);
  U.audit(req.user, 'paydisplay.show', 'order', o.id, { devices: ids, amount: o.balance });
  res.json({ shown_on: ids, displays: P.payDevices(req.branchId) });
});

// Take a bill off a display (back to the static QR)
r.post('/pay/displays/:id/clear', TAKE, (req, res) => {
  P.clear(Number(req.params.id), req.branchId);
  res.json({ displays: P.payDevices(req.branchId) });
});

// The bill's UPI QR as an SVG, for showing on the POS screen itself (no display needed)
r.get('/orders/:id/upi-qr', TAKE, async (req, res) => {
  const o = mustOrder(req);
  if (!P.isReady()) throw U.httpError(409, 'Set up UPI first: Settings › Tax, charges & payments');
  if (!(o.balance > 0)) throw U.httpError(409, 'Nothing left to pay on this order');
  const uri = P.upiUri({ amountPaise: o.balance, note: P.orderNote(o), ref: `PB${o.id}` });
  res.json({ uri, amount: o.balance, svg: await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 }) });
});

module.exports = { router: r };
