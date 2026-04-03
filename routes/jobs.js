'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

const STATUSES = ['request','cost_estimate','approved','loadout','warehouse','asset_assigned','pallet_manifest','delivery_ticket','in_transit','delivered','invoicing','returned','closed'];

function nextJobNumber() {
  const year = new Date().getFullYear();
  const row = stmts.getNextJobNumber.get();
  const num = (row && row.last_num ? row.last_num : 0) + 1;
  return `ESG-JOB-${year}-${String(num).padStart(4, '0')}`;
}

// List all jobs
router.get('/', (req, res) => {
  const { status, service_type, search } = req.query;
  let jobs = stmts.getAllJobs.all();
  if (status && status !== 'all') jobs = jobs.filter(j => j.status === status);
  if (service_type) jobs = jobs.filter(j => j.service_type === service_type);
  if (search) {
    const q = search.toLowerCase();
    jobs = jobs.filter(j => j.job_number.toLowerCase().includes(q) || j.client_name.toLowerCase().includes(q) || (j.well_name||'').toLowerCase().includes(q));
  }
  res.json(jobs);
});

// Get single job with all related data
router.get('/:id', (req, res) => {
  const job = stmts.getJob.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  job.documents = stmts.getJobDocuments.all(job.id);
  job.costs = stmts.getJobCosts.all(job.id);
  job.assets = stmts.getJobAssets.all(job.id);
  job.deliveryTickets = stmts.getDeliveryTickets.all(job.id);
  job.returnTickets = stmts.getReturnTickets.all(job.id);
  job.approvals = stmts.getJobApprovals.all(job.id);
  job.emails = stmts.getJobEmails.all(job.id);
  res.json(job);
});

// Create new job
router.post('/', (req, res) => {
  const { client_id, client_name, contact_person, service_type, description, well_name, field_location, priority, requested_date, po_number } = req.body;
  if (!client_name || !service_type) return res.status(400).json({ error: 'Client name and service type required' });
  const job_number = nextJobNumber();
  const result = stmts.insertJob.run({
    job_number, client_id: client_id || null, client_name, contact_person: contact_person || '',
    service_type, description: description || '', well_name: well_name || '', field_location: field_location || '',
    status: 'request', priority: priority || 'normal', requested_date: requested_date || new Date().toISOString().split('T')[0],
    po_number: po_number || null, created_by: req.session?.userName || 'System'
  });
  const job = stmts.getJob.get(result.lastInsertRowid);
  if (req.app.locals.broadcast) req.app.locals.broadcast({ type: 'jobCreated', job });
  res.status(201).json(job);
});

// Update job details
router.put('/:id', (req, res) => {
  const job = stmts.getJob.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const { client_name, contact_person, service_type, description, well_name, field_location, priority, po_number, notes } = req.body;
  stmts.updateJob.run({
    id: job.id, client_name: client_name || job.client_name, contact_person: contact_person || job.contact_person,
    service_type: service_type || job.service_type, description: description || job.description,
    well_name: well_name || job.well_name, field_location: field_location || job.field_location,
    priority: priority || job.priority, po_number: po_number || job.po_number, notes: notes || job.notes
  });
  res.json(stmts.getJob.get(job.id));
});

// Advance job status
router.put('/:id/status', (req, res) => {
  const job = stmts.getJob.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const { status } = req.body;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status', valid: STATUSES });
  stmts.updateJobStatus.run({ id: job.id, status });
  const updated = stmts.getJob.get(job.id);
  if (req.app.locals.broadcast) req.app.locals.broadcast({ type: 'jobUpdated', job: updated });
  res.json(updated);
});

// Approve job
router.post('/:id/approve', (req, res) => {
  const job = stmts.getJob.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const { approved_by, comments } = req.body;
  stmts.approveJob.run(approved_by || req.session?.userName || 'Admin', job.id);
  stmts.insertApproval.run({ job_id: job.id, stage: job.status, approved_by: approved_by || 'Admin', decision: 'approved', comments: comments || '' });
  res.json(stmts.getJob.get(job.id));
});

// Assign asset to job
router.post('/:id/assets', (req, res) => {
  const job = stmts.getJob.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const { asset_id, notes } = req.body;
  const asset = stmts.getAsset.get(asset_id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  stmts.assignAsset.run({ job_id: job.id, asset_id, condition_out: asset.condition_status, notes: notes || '' });
  stmts.updateAssetStatus.run('deployed', `Field - ${job.client_name}`, asset_id);
  res.json({ success: true, assets: stmts.getJobAssets.all(job.id) });
});

// Return asset from job
router.put('/:id/assets/:assetId/return', (req, res) => {
  const { condition_in } = req.body;
  stmts.returnAsset.run(condition_in || 'good', req.params.id, req.params.assetId);
  stmts.updateAssetStatus.run('available', 'Warehouse', parseInt(req.params.assetId));
  res.json({ success: true });
});

// Get status list
router.get('/meta/statuses', (req, res) => res.json(STATUSES));

module.exports = router;
