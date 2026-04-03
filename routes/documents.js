'use strict';
const router = require('express').Router();
const PDFDocument = require('pdfkit');
const { stmts } = require('../db');

const DOC_REFS = {
  cost_estimate: 'ESG-CS-ESA-OPS-FM-071.0',
  loadout_list: 'ESG-CS-ESA-OPS-FM-015.3',
  pallet_manifest: 'ESG-CS-ESA-OPS-FM-083.0',
  item_tracking: 'ESG-CS-ESA-ITM-FM-07.02',
  delivery_ticket: 'ESG-CS-ESA-ITM-FM-29.3',
  return_ticket: 'ESG-CS-ESA-ITM-FM-32.2',
  ut_sheet: 'ESG-CS-ESA-ITM-UT-01'
};

function docNumber(type, jobId) {
  const existing = stmts.getJobDocuments.all(jobId).filter(d => d.doc_type === type);
  const rev = existing.length + 1;
  return `${DOC_REFS[type]}-${String(jobId).padStart(4,'0')}-R${rev}`;
}

// Generate document for a job
router.post('/generate', (req, res) => {
  const { job_id, doc_type, data } = req.body;
  if (!job_id || !doc_type) return res.status(400).json({ error: 'job_id and doc_type required' });
  const job = stmts.getJob.get(job_id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const ref = DOC_REFS[doc_type];
  if (!ref) return res.status(400).json({ error: 'Invalid doc_type', valid: Object.keys(DOC_REFS) });

  const docNum = docNumber(doc_type, job_id);
  const titles = {
    cost_estimate: 'Cost Estimate', loadout_list: 'Loadout List', pallet_manifest: 'Pallet / Manifest',
    item_tracking: 'Item Tracking Sheet', delivery_ticket: 'Delivery Ticket', return_ticket: 'Return Ticket', ut_sheet: 'UT Sheet'
  };
  const result = stmts.insertDocument.run({
    job_id, doc_type, doc_reference: ref, doc_number: docNum,
    title: `${titles[doc_type]} — ${job.job_number}`,
    status: 'draft', data: JSON.stringify(data || {})
  });
  res.status(201).json(stmts.getDocument.get(result.lastInsertRowid));
});

// Get all documents for a job
router.get('/job/:jobId', (req, res) => {
  res.json(stmts.getJobDocuments.all(req.params.jobId));
});

// Get single document
router.get('/:id', (req, res) => {
  const doc = stmts.getDocument.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  res.json(doc);
});

// Update document status (sign, finalize)
router.put('/:id/status', (req, res) => {
  const { status, signed_by } = req.body;
  stmts.updateDocumentStatus.run({
    id: parseInt(req.params.id), status: status || 'final',
    signed_by: signed_by || null, signed_at: signed_by ? new Date().toISOString() : null
  });
  res.json(stmts.getDocument.get(req.params.id));
});

// ═══════════════════════════════════════════════
// PDF EXPORT
// ═══════════════════════════════════════════════
router.get('/:id/pdf', (req, res) => {
  const doc = stmts.getDocument.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  const job = stmts.getJob.get(doc.job_id);
  const costs = stmts.getJobCosts.all(doc.job_id);
  const assets = stmts.getJobAssets.all(doc.job_id);
  const data = doc.data ? JSON.parse(doc.data) : {};

  const pdf = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${doc.doc_number}.pdf"`);
  pdf.pipe(res);

  // Header
  pdf.fontSize(10).fillColor('#0d2240').text('ESG OPERATIONS', 50, 50, { align: 'left' });
  pdf.fontSize(7).fillColor('#7a96ae').text('Oil Services · Filtration · Completion Fluids · Wellbore Cleanup', 50, 63);
  pdf.moveTo(50, 80).lineTo(545, 80).strokeColor('#d0dce8').lineWidth(1).stroke();

  // Document title
  pdf.moveDown(0.5);
  pdf.fontSize(16).fillColor('#0d2240').text(doc.title, 50, 90, { align: 'center' });
  pdf.fontSize(9).fillColor('#7a96ae').text(`Document: ${doc.doc_number}  |  Reference: ${doc.doc_reference}  |  Date: ${new Date().toISOString().split('T')[0]}`, 50, 115, { align: 'center' });
  pdf.moveTo(50, 135).lineTo(545, 135).stroke();

  // Job info box
  let y = 148;
  const info = [
    ['Job Number', job.job_number], ['Client', job.client_name], ['Contact', job.contact_person || '—'],
    ['Service Type', job.service_type], ['Well / Location', `${job.well_name || '—'} / ${job.field_location || '—'}`],
    ['PO Number', job.po_number || '—'], ['Priority', (job.priority || 'normal').toUpperCase()], ['Status', job.status.replace(/_/g, ' ').toUpperCase()]
  ];
  info.forEach(([k, v]) => {
    pdf.fontSize(8).fillColor('#7a96ae').text(k + ':', 50, y, { width: 120 });
    pdf.fontSize(9).fillColor('#0d2240').text(v, 175, y, { width: 370 });
    y += 16;
  });
  y += 10;
  pdf.moveTo(50, y).lineTo(545, y).stroke();
  y += 15;

  // Content based on document type
  if (doc.doc_type === 'cost_estimate' || doc.doc_type === 'loadout_list') {
    pdf.fontSize(11).fillColor('#0d2240').text(doc.doc_type === 'cost_estimate' ? 'Cost Breakdown' : 'Equipment & Materials', 50, y);
    y += 22;
    // Table header
    pdf.fontSize(8).fillColor('#ffffff');
    pdf.rect(50, y, 495, 18).fill('#0d2240');
    pdf.text('Item', 55, y + 5, { width: 180 }); pdf.text('Qty', 240, y + 5, { width: 50 });
    pdf.text('Unit', 295, y + 5, { width: 60 }); pdf.text('Unit Cost', 360, y + 5, { width: 70, align: 'right' });
    pdf.text('Total', 435, y + 5, { width: 100, align: 'right' }); y += 18;

    let grandTotal = 0;
    costs.forEach((c, i) => {
      const bg = i % 2 === 0 ? '#f8fafc' : '#ffffff';
      pdf.rect(50, y, 495, 16).fill(bg);
      pdf.fontSize(8).fillColor('#0d2240');
      pdf.text(`${c.category}: ${c.description}`, 55, y + 4, { width: 180 });
      pdf.text(String(c.quantity), 240, y + 4, { width: 50 });
      pdf.text(c.unit, 295, y + 4, { width: 60 });
      pdf.text(`$${c.unit_cost.toLocaleString()}`, 360, y + 4, { width: 70, align: 'right' });
      pdf.text(`$${c.total_cost.toLocaleString()}`, 435, y + 4, { width: 100, align: 'right' });
      grandTotal += c.total_cost;
      y += 16;
    });
    // Total row
    pdf.rect(50, y, 495, 20).fill('#e8f0f8');
    pdf.fontSize(9).fillColor('#0d2240').text('TOTAL', 55, y + 6, { width: 380 });
    pdf.fontSize(10).text(`$${grandTotal.toLocaleString()}`, 435, y + 5, { width: 100, align: 'right' });
    y += 30;
  }

  if (doc.doc_type === 'delivery_ticket') {
    pdf.fontSize(11).fillColor('#0d2240').text('Delivery Information', 50, y); y += 22;
    const dtInfo = [['Driver Name', data.driver_name || '_______________'], ['Vehicle Reg', data.vehicle_reg || '_______________'],
      ['Delivery Date', data.delivery_date || '_______________'], ['Delivery Address', data.delivery_address || job.field_location || '_______________']];
    dtInfo.forEach(([k, v]) => { pdf.fontSize(8).fillColor('#7a96ae').text(k+':', 50, y); pdf.fontSize(9).fillColor('#0d2240').text(v, 175, y); y += 16; });
    y += 10;
    pdf.fontSize(11).fillColor('#0d2240').text('Items Delivered', 50, y); y += 22;
    if (assets.length) {
      assets.forEach(a => { pdf.fontSize(8).fillColor('#0d2240').text(`☐ ${a.asset_number} — ${a.name}`, 60, y); y += 14; });
    }
    y += 20;
    pdf.fontSize(9).fillColor('#0d2240').text('Client Signature: ________________________________    Date: ______________', 50, y); y += 25;
    pdf.text('Driver Signature: ________________________________    Date: ______________', 50, y);
  }

  if (doc.doc_type === 'return_ticket') {
    pdf.fontSize(11).fillColor('#0d2240').text('Returned Items', 50, y); y += 22;
    if (assets.length) {
      assets.forEach(a => {
        pdf.fontSize(8).fillColor('#0d2240').text(`☐ ${a.asset_number} — ${a.name}  |  Condition: ${a.condition_in || '____________'}`, 60, y); y += 14;
      });
    }
    y += 20;
    pdf.fontSize(9).fillColor('#0d2240').text('Returned By: ________________________________    Date: ______________', 50, y); y += 25;
    pdf.text('Received By: ________________________________    Date: ______________', 50, y);
  }

  // Footer
  const pageCount = pdf.bufferedPageRange().count;
  for (let i = 0; i < pageCount; i++) {
    pdf.switchToPage(i);
    pdf.fontSize(7).fillColor('#aabbc8').text(`ESG Operations  |  ${doc.doc_number}  |  Page ${i + 1} of ${pageCount}  |  CONFIDENTIAL`, 50, 780, { align: 'center' });
  }

  pdf.end();
});

// Create delivery ticket
router.post('/delivery-ticket', (req, res) => {
  const { job_id, driver_name, vehicle_reg, delivery_date, delivery_address, items } = req.body;
  const job = stmts.getJob.get(job_id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const ticketNum = `DT-${job.job_number.split('-').pop()}-${Date.now().toString(36).toUpperCase()}`;
  stmts.insertDeliveryTicket.run({
    job_id, ticket_number: ticketNum, driver_name: driver_name || '', vehicle_reg: vehicle_reg || '',
    delivery_date: delivery_date || new Date().toISOString().split('T')[0],
    delivery_address: delivery_address || job.field_location || '', items: JSON.stringify(items || []), status: 'pending'
  });
  // Also generate the document record
  const docNum = docNumber('delivery_ticket', job_id);
  stmts.insertDocument.run({
    job_id, doc_type: 'delivery_ticket', doc_reference: DOC_REFS.delivery_ticket, doc_number: docNum,
    title: `Delivery Ticket — ${job.job_number}`, status: 'issued',
    data: JSON.stringify({ driver_name, vehicle_reg, delivery_date, delivery_address, ticket_number: ticketNum })
  });
  res.status(201).json({ ticket_number: ticketNum, documents: stmts.getJobDocuments.all(job_id) });
});

// Create return ticket
router.post('/return-ticket', (req, res) => {
  const { job_id, returned_by, received_by, return_date, items, condition_notes } = req.body;
  const job = stmts.getJob.get(job_id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const ticketNum = `RT-${job.job_number.split('-').pop()}-${Date.now().toString(36).toUpperCase()}`;
  stmts.insertReturnTicket.run({
    job_id, ticket_number: ticketNum, returned_by: returned_by || '', received_by: received_by || '',
    return_date: return_date || new Date().toISOString().split('T')[0],
    items: JSON.stringify(items || []), condition_notes: condition_notes || '', status: 'completed'
  });
  const docNum = docNumber('return_ticket', job_id);
  stmts.insertDocument.run({
    job_id, doc_type: 'return_ticket', doc_reference: DOC_REFS.return_ticket, doc_number: docNum,
    title: `Return Ticket — ${job.job_number}`, status: 'issued',
    data: JSON.stringify({ returned_by, received_by, return_date, condition_notes, ticket_number: ticketNum })
  });
  res.status(201).json({ ticket_number: ticketNum });
});

// Sign delivery ticket
router.put('/delivery-ticket/:id/sign', (req, res) => {
  const { client_signee } = req.body;
  stmts.signDeliveryTicket.run(client_signee || 'Client Representative', parseInt(req.params.id));
  res.json({ success: true });
});

module.exports = router;
