'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// GET /api/orders?status=quote
router.get('/', (req, res) => {
  let orders = req.query.status
    ? stmts.getOrdersByStatus.all(req.query.status)
    : stmts.getAllOrders.all();
  res.json(orders);
});

// GET /api/orders/stats
router.get('/stats', (req, res) => {
  const stats = stmts.getOrderStats.get();
  res.json(stats);
});

// POST /api/orders — create a new order
router.post('/', (req, res) => {
  const { client, contact, loc, product, density, vol, price_per_bbl, delivery, po_number, pad_location } = req.body;
  if (!client || !product || !vol || !price_per_bbl) return res.status(400).json({ error: 'client, product, vol, price_per_bbl are required' });

  // Generate next order ID
  const last = stmts.getAllOrders.all()[0];
  const lastNum = last ? parseInt(last.id.replace('#', '')) : 1042;
  const newId = `#${lastNum + 1}`;

  const today = new Date().toISOString().split('T')[0];
  const val = parseFloat(vol) * parseFloat(price_per_bbl);

  stmts.insertOrder.run({
    id: newId, date: today, client, contact: contact || '', loc: loc || '', product,
    density: parseFloat(density || 0), vol: parseInt(vol), val,
    price_per_bbl: parseFloat(price_per_bbl), status: 'quote',
    delivery: delivery || 'TBD', po_number: po_number || '',
    pad_location: pad_location || '', source: 'admin'
  });

  const order = stmts.getAllOrders.all().find(o => o.id === newId);
  req.app.locals.broadcast({ type: 'orderCreated', order });
  res.status(201).json(order);
});

// PUT /api/orders/:id/status
router.put('/:id/status', (req, res) => {
  const { status } = req.body;
  const valid = ['quote', 'approved', 'blending', 'transit', 'delivered'];
  if (!valid.includes(status)) return res.status(400).json({ error: `status must be one of: ${valid.join(', ')}` });
  stmts.updateOrderStatus.run({ status, id: req.params.id });
  const order = stmts.getAllOrders.all().find(o => o.id === req.params.id);
  req.app.locals.broadcast({ type: 'orderUpdated', order });
  res.json(order || { error: 'Order not found' });
});

module.exports = router;
