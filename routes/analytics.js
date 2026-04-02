'use strict';
const router = require('express').Router();
const { stmts, db } = require('../db');

// GET /api/analytics/summary
router.get('/summary', (req, res) => {
  const orders = stmts.getAllOrders.all();
  const delivered = orders.filter(o => o.status === 'delivered');
  const totalRevenue = orders.reduce((s, o) => s + (o.val || 0), 0);
  const mtdRevenue = delivered.reduce((s, o) => s + (o.val || 0), 0);
  const avgOrderVal = orders.length ? totalRevenue / orders.length : 0;

  // Revenue by product
  const byProduct = {};
  orders.forEach(o => {
    if (!o.product) return;
    if (!byProduct[o.product]) byProduct[o.product] = { product: o.product, count: 0, revenue: 0, vol: 0 };
    byProduct[o.product].count++;
    byProduct[o.product].revenue += o.val || 0;
    byProduct[o.product].vol += o.vol || 0;
  });

  // Revenue by client
  const byClient = {};
  orders.forEach(o => {
    if (!o.client) return;
    if (!byClient[o.client]) byClient[o.client] = { client: o.client, count: 0, revenue: 0 };
    byClient[o.client].count++;
    byClient[o.client].revenue += o.val || 0;
  });

  res.json({
    totalRevenue, mtdRevenue, avgOrderVal, orderCount: orders.length,
    byProduct: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue),
    byClient: Object.values(byClient).sort((a, b) => b.revenue - a.revenue),
    operators: stmts.getAllOperators.all()
  });
});

module.exports = router;
