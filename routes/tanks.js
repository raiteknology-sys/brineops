'use strict';
const router = require('express').Router();
const { stmts, db } = require('../db');

// GET /api/tanks?loc=AQ&type=storage
router.get('/', (req, res) => {
  let tanks;
  if (req.query.loc) {
    tanks = stmts.getTanksByLoc.all(req.query.loc);
  } else {
    tanks = stmts.getAllTanks.all();
  }
  if (req.query.type) tanks = tanks.filter(t => t.type === req.query.type);
  res.json(tanks);
});

// GET /api/tanks/stats — aggregate stats per location
router.get('/stats', (req, res) => {
  const locs = ['AQ', 'PQ', 'MQ'];
  const stats = locs.map(loc => {
    const tanks = stmts.getTanksByLoc.all(loc);
    const storage = tanks.filter(t => t.type === 'storage');
    const totalVol = storage.reduce((s, t) => s + t.vol, 0);
    const totalCap = storage.reduce((s, t) => s + t.cap, 0);
    const crits = storage.filter(t => (t.vol / t.cap) * 100 <= t.crit_thresh).length;
    const warns = storage.filter(t => {
      const pct = (t.vol / t.cap) * 100;
      return pct > t.crit_thresh && pct <= t.warn_thresh;
    }).length;
    return { loc, totalVol, totalCap, utilPct: Math.round(totalVol / totalCap * 100), crits, warns, storageTanks: storage.length, mixingTanks: tanks.filter(t => t.type === 'mixing').length };
  });
  res.json(stats);
});

// GET /api/tanks/:id
router.get('/:id', (req, res) => {
  const tank = stmts.getTank.get(req.params.id);
  if (!tank) return res.status(404).json({ error: 'Tank not found' });
  const measurements = stmts.getMeasurements.all(req.params.id);
  res.json({ ...tank, measurements });
});

// PUT /api/tanks/:id — update tank properties/thresholds
router.put('/:id', (req, res) => {
  const tank = stmts.getTank.get(req.params.id);
  if (!tank) return res.status(404).json({ error: 'Tank not found' });
  const updated = { ...tank, ...req.body, id: req.params.id };
  stmts.updateTank.run(updated);
  req.app.locals.broadcast({ type: 'tankUpdate', tank: stmts.getTank.get(req.params.id) });
  res.json(stmts.getTank.get(req.params.id));
});

// POST /api/tanks — register a new tank
router.post('/', (req, res) => {
  const { id, loc, product, grade, cap, vol, temp, last_test, warn_thresh, crit_thresh, type } = req.body;
  if (!id || !loc || !product || !cap) return res.status(400).json({ error: 'id, loc, product, cap are required' });
  if (stmts.getTank.get(id)) return res.status(409).json({ error: 'Tank ID already exists' });
  const row = { id, loc, product, grade: grade || '—', cap: parseInt(cap), vol: parseInt(vol || 0), temp: parseFloat(temp || 72), last_test: last_test || null, warn_thresh: parseInt(warn_thresh || 20), crit_thresh: parseInt(crit_thresh || 10), type: type || 'storage' };
  stmts.insertTank.run(row);
  req.app.locals.broadcast({ type: 'tankAdded', tank: stmts.getTank.get(id) });
  res.status(201).json(stmts.getTank.get(id));
});

// POST /api/tanks/:id/measurement
router.post('/:id/measurement', (req, res) => {
  const tank = stmts.getTank.get(req.params.id);
  if (!tank) return res.status(404).json({ error: 'Tank not found' });
  const { operator, brine_type, density, volume, temp, notes } = req.body;
  if (!operator || !density || !volume || !temp) return res.status(400).json({ error: 'operator, density, volume, temp are required' });

  // Log the measurement
  stmts.insertMeasurement.run({ tank_id: req.params.id, operator, brine_type: brine_type || '', density: parseFloat(density), volume: parseInt(volume), temp: parseFloat(temp), notes: notes || '' });

  // Update the tank volume and temp
  stmts.updateTankVol.run(parseInt(volume), parseFloat(temp), req.params.id);

  // Update tank grade if density changed significantly
  if (Math.abs(parseFloat(density) - parseFloat(tank.grade)) > 0.05) {
    const newGrade = parseFloat(density).toFixed(1) + ' ppg';
    db.prepare('UPDATE tanks SET grade = ?, updated_at = datetime("now") WHERE id = ?').run(newGrade, req.params.id);
  }

  const updatedTank = stmts.getTank.get(req.params.id);
  req.app.locals.broadcast({ type: 'tankUpdate', tank: updatedTank });
  res.json({ ok: true, tank: updatedTank });
});

// GET /api/tanks/:id/measurements
router.get('/:id/measurements', (req, res) => {
  const measurements = stmts.getMeasurements.all(req.params.id);
  res.json(measurements);
});

module.exports = router;
