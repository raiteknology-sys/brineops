'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// GET /api/alerts?all=1
router.get('/', (req, res) => {
  const alerts = req.query.all ? stmts.getAllAlerts.all() : stmts.getActiveAlerts.all();
  res.json(alerts);
});

// POST /api/alerts/:id/acknowledge
router.post('/:id/acknowledge', (req, res) => {
  stmts.ackAlert.run(req.params.id);
  req.app.locals.broadcast({ type: 'alertAcknowledged', id: parseInt(req.params.id) });
  res.json({ ok: true });
});

// POST /api/alerts/:id/resolve
router.post('/:id/resolve', (req, res) => {
  stmts.resolveAlert.run(req.params.id);
  req.app.locals.broadcast({ type: 'alertResolved', id: parseInt(req.params.id) });
  res.json({ ok: true });
});

// POST /api/alerts — create manual alert
router.post('/', (req, res) => {
  const { type, icon, title, detail, tank_id, loc } = req.body;
  if (!type || !title) return res.status(400).json({ error: 'type and title are required' });
  const result = stmts.insertAlert.run({ type, icon: icon || '⚡', title, detail: detail || '', tank_id: tank_id || null, loc: loc || '' });
  req.app.locals.broadcast({ type: 'alertCreated', alert: stmts.getActiveAlerts.all()[0] });
  res.status(201).json({ id: result.lastInsertRowid });
});

module.exports = router;
