'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// GET /api/blend/jobs
router.get('/jobs', (req, res) => {
  res.json(stmts.getBlendJobs.all());
});

// POST /api/blend/jobs — create a new blend job
router.post('/jobs', (req, res) => {
  const { loc, mix_tank, target_density, target_vol, linked_order, operator, notes } = req.body;
  if (!loc || !target_density || !target_vol) return res.status(400).json({ error: 'loc, target_density, target_vol required' });

  // Auto job ref
  const last = stmts.getBlendJobs.all()[0];
  const lastNum = last ? parseInt(last.job_ref.replace('B-', '')) : 90;
  const job_ref = `B-${lastNum + 1}`;

  const result = stmts.insertBlendJob.run({ job_ref, loc, mix_tank: mix_tank || '', target_density: parseFloat(target_density), target_vol: parseInt(target_vol), linked_order: linked_order || '', operator: operator || '', notes: notes || '' });
  req.app.locals.broadcast({ type: 'blendJobCreated', job: stmts.getBlendJobs.all()[0] });
  res.status(201).json({ id: result.lastInsertRowid, job_ref });
});

// PUT /api/blend/jobs/:id — update progress/status
router.put('/jobs/:id', (req, res) => {
  const { status, progress } = req.body;
  stmts.updateBlendJob.run({ status: status || 'running', progress: parseInt(progress || 0), id: req.params.id });
  req.app.locals.broadcast({ type: 'blendJobUpdated', jobs: stmts.getBlendJobs.all() });
  res.json({ ok: true });
});

module.exports = router;
