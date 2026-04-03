'use strict';
const router = require('express').Router();
const nodemailer = require('nodemailer');
const { stmts } = require('../db');

// Mock transporter (logs to console in dev, uses real SMTP if configured)
const transporter = nodemailer.createTransport(
  process.env.SMTP_HOST ? {
    host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  } : { jsonTransport: true } // mock mode
);

// Send email
router.post('/send', async (req, res) => {
  const { job_id, to, subject, body, doc_type } = req.body;
  if (!to || !subject) return res.status(400).json({ error: 'Recipient and subject required' });
  try {
    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || '"ESG Operations" <ops@esg-operations.com>',
      to, subject, html: `<div style="font-family:Arial,sans-serif;max-width:600px">${body || ''}</div>`
    });
    stmts.insertEmailLog.run({
      job_id: job_id || null, recipient: to, subject,
      body_preview: (body || '').substring(0, 200).replace(/<[^>]*>/g, ''),
      doc_type: doc_type || null, status: 'sent'
    });
    console.log(`[EMAIL] Sent to ${to}: ${subject}`);
    res.json({ success: true, messageId: info.messageId || 'mock', mode: process.env.SMTP_HOST ? 'live' : 'mock' });
  } catch (e) {
    stmts.insertEmailLog.run({ job_id: job_id || null, recipient: to, subject, body_preview: e.message, doc_type: doc_type || null, status: 'failed' });
    res.status(500).json({ error: e.message });
  }
});

// Send delivery ticket email
router.post('/send-ticket/:jobId', async (req, res) => {
  const job = stmts.getJob.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const client = job.client_id ? stmts.getClient.get(job.client_id) : null;
  const to = req.body.to || (client ? client.email : null);
  if (!to) return res.status(400).json({ error: 'No recipient email' });

  const costs = stmts.getJobCosts.all(job.id);
  const total = costs.reduce((s, c) => s + c.total_cost, 0);
  const subject = `Delivery Ticket — ${job.job_number} — ${job.service_type}`;
  const body = `<h2 style="color:#0d2240">ESG Operations — Delivery Notification</h2>
    <p>Dear ${job.contact_person || 'Client'},</p>
    <p>Please find below the delivery details for Job <strong>${job.job_number}</strong>.</p>
    <table style="width:100%;border-collapse:collapse;margin:16px 0">
      <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#7a96ae">Service</td><td style="padding:8px;border-bottom:1px solid #eee"><strong>${job.service_type}</strong></td></tr>
      <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#7a96ae">Well / Location</td><td style="padding:8px;border-bottom:1px solid #eee">${job.well_name || '—'} / ${job.field_location || '—'}</td></tr>
      <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#7a96ae">PO Number</td><td style="padding:8px;border-bottom:1px solid #eee">${job.po_number || '—'}</td></tr>
      <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#7a96ae">Total</td><td style="padding:8px;border-bottom:1px solid #eee"><strong>$${total.toLocaleString()}</strong></td></tr>
    </table>
    <p>Please sign the attached delivery ticket and return to the driver.</p>
    <p style="color:#7a96ae;font-size:12px">ESG Operations — Oil Services · Filtration · Completion Fluids</p>`;

  try {
    await transporter.sendMail({ from: process.env.SMTP_FROM || '"ESG Operations" <ops@esg-operations.com>', to, subject, html: body });
    stmts.insertEmailLog.run({ job_id: job.id, recipient: to, subject, body_preview: `Delivery notification for ${job.job_number}`, doc_type: 'delivery_ticket', status: 'sent' });
    res.json({ success: true, mode: process.env.SMTP_HOST ? 'live' : 'mock' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Email log
router.get('/log', (req, res) => res.json(stmts.getEmailLog.all()));
router.get('/log/job/:jobId', (req, res) => res.json(stmts.getJobEmails.all(req.params.jobId)));

module.exports = router;
