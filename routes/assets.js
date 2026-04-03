'use strict';
const router = require('express').Router();
const { stmts } = require('../db');

// List all assets
router.get('/', (req, res) => {
  let assets = stmts.getAllAssets.all();
  const { status, category } = req.query;
  if (status && status !== 'all') assets = assets.filter(a => a.status === status);
  if (category) assets = assets.filter(a => a.category === category);
  res.json(assets);
});

// Get available assets only
router.get('/available', (req, res) => {
  res.json(stmts.getAvailableAssets.all());
});

// Get single asset
router.get('/:id', (req, res) => {
  const asset = stmts.getAsset.get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  res.json(asset);
});

// Register new asset
router.post('/', (req, res) => {
  const { asset_number, name, category, description, serial_number, location, purchase_date, purchase_cost } = req.body;
  if (!asset_number || !name || !category) return res.status(400).json({ error: 'Asset number, name, and category required' });
  try {
    stmts.insertAsset.run({
      asset_number, name, category, description: description || '', serial_number: serial_number || '',
      status: 'available', condition_status: 'good', location: location || 'Warehouse',
      purchase_date: purchase_date || null, purchase_cost: purchase_cost || null
    });
    res.status(201).json(stmts.getAssetByNumber.get(asset_number));
  } catch (e) {
    if (e.message.includes('UNIQUE')) return res.status(409).json({ error: 'Asset number already exists' });
    throw e;
  }
});

// Update asset
router.put('/:id', (req, res) => {
  const asset = stmts.getAsset.get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });
  const { status, location } = req.body;
  stmts.updateAssetStatus.run(status || asset.status, location || asset.location, asset.id);
  res.json(stmts.getAsset.get(asset.id));
});

// Get asset categories
router.get('/meta/categories', (req, res) => {
  const assets = stmts.getAllAssets.all();
  const cats = [...new Set(assets.map(a => a.category))];
  res.json(cats);
});

module.exports = router;
