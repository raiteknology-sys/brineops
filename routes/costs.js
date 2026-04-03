'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// Get all costs for a job
router.get('/job/:jobId', (req, res) => {
  const costs = stmts.getJobCosts.all(req.params.jobId);
  const totalRow = stmts.getJobCostTotal.get(req.params.jobId);
  res.json({ costs, total: totalRow?.total || 0 });
});

// Add cost line item
router.post('/job/:jobId', (req, res) => {
  const { category, description, quantity, unit, unit_cost, billable, notes } = req.body;
  if (!category || !description || !unit_cost) return res.status(400).json({ error: 'Category, description, and unit cost required' });
  const qty = parseFloat(quantity) || 1;
  const uc = parseFloat(unit_cost);
  const total_cost = qty * uc;
  stmts.insertCost.run({
    job_id: parseInt(req.params.jobId), category, description,
    quantity: qty, unit: unit || 'each', unit_cost: uc, total_cost,
    billable: billable !== undefined ? (billable ? 1 : 0) : 1, notes: notes || null
  });
  // Update job total
  const newTotal = stmts.getJobCostTotal.get(req.params.jobId);
  stmts.updateJobCostEstimate.run(newTotal?.total || 0, parseInt(req.params.jobId));
  res.status(201).json({ costs: stmts.getJobCosts.all(req.params.jobId), total: newTotal?.total || 0 });
});

// Update cost item
router.put('/:id', (req, res) => {
  const { category, description, quantity, unit, unit_cost, billable, notes } = req.body;
  const qty = parseFloat(quantity) || 1;
  const uc = parseFloat(unit_cost);
  stmts.updateCost.run({
    id: parseInt(req.params.id), category, description,
    quantity: qty, unit: unit || 'each', unit_cost: uc, total_cost: qty * uc,
    billable: billable ? 1 : 0, notes: notes || null
  });
  res.json({ success: true });
});

// Delete cost item
router.delete('/:id', (req, res) => {
  stmts.deleteCost.run(parseInt(req.params.id));
  res.json({ success: true });
});

// Cost summary across all jobs
router.get('/summary', (req, res) => {
  const jobs = stmts.getAllJobs.all();
  const summary = {
    totalEstimated: jobs.reduce((s, j) => s + (j.cost_estimate_total || 0), 0),
    totalActual: jobs.reduce((s, j) => s + (j.actual_cost_total || 0), 0),
    jobCount: jobs.length,
    byServiceType: {}
  };
  jobs.forEach(j => {
    if (!summary.byServiceType[j.service_type]) summary.byServiceType[j.service_type] = { count: 0, estimated: 0, actual: 0 };
    summary.byServiceType[j.service_type].count++;
    summary.byServiceType[j.service_type].estimated += j.cost_estimate_total || 0;
    summary.byServiceType[j.service_type].actual += j.actual_cost_total || 0;
  });
  res.json(summary);
});

module.exports = router;
