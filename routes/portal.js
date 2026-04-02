'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// GET /api/portal/products — public product catalog
router.get('/products', (req, res) => {
  res.json(stmts.getProducts.all());
});

// POST /api/portal/orders — customer self-service
router.post('/orders', (req, res) => {
  const { client, contact, product, density, vol, price_per_bbl, delivery, po_number, pad_location } = req.body;
  if (!client || !product || !vol) return res.status(400).json({ error: 'client, product, vol are required' });

  const last = stmts.getAllOrders.all()[0];
  const lastNum = last ? parseInt(last.id.replace('#', '')) : 1042;
  const newId = `#${lastNum + 1}`;
  const today = new Date().toISOString().split('T')[0];
  const priceBbl = parseFloat(price_per_bbl || 0);
  const val = parseInt(vol) * priceBbl;

  stmts.insertOrder.run({
    id: newId, date: today, client, contact: contact || '', loc: '', product,
    density: parseFloat(density || 0), vol: parseInt(vol), val,
    price_per_bbl: priceBbl, status: 'quote',
    delivery: delivery || 'TBD', po_number: po_number || '',
    pad_location: pad_location || '', source: 'portal'
  });

  const order = stmts.getAllOrders.all().find(o => o.id === newId);
  // broadcast to admin clients
  try { require('../server').locals.broadcast({ type: 'portalOrder', order }); } catch (_) {}
  res.status(201).json({ ok: true, orderId: newId, order });
});

module.exports = router;
