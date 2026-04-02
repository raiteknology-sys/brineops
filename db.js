'use strict';
const Database = require('better-sqlite3');
const bcrypt   = require('bcrypt');
const path     = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'brineops.db');
const db = new Database(DB_PATH);

// Enable WAL for concurrent reads
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ═══════════════════════════════════════════════
// SCHEMA
// ═══════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'operator',
  company      TEXT,
  portal_token TEXT UNIQUE,
  created_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tanks (
  id           TEXT PRIMARY KEY,
  loc          TEXT NOT NULL,
  product      TEXT NOT NULL,
  grade        TEXT NOT NULL,
  cap          INTEGER NOT NULL,
  vol          INTEGER NOT NULL,
  temp         REAL DEFAULT 72,
  last_test    TEXT,
  warn_thresh  INTEGER DEFAULT 20,
  crit_thresh  INTEGER DEFAULT 10,
  type         TEXT NOT NULL DEFAULT 'storage',
  notes        TEXT,
  updated_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS measurements (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tank_id      TEXT NOT NULL REFERENCES tanks(id),
  operator     TEXT NOT NULL,
  brine_type   TEXT,
  density      REAL,
  volume       INTEGER,
  temp         REAL,
  notes        TEXT,
  created_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id           TEXT PRIMARY KEY,
  date         TEXT NOT NULL,
  client       TEXT NOT NULL,
  contact      TEXT,
  loc          TEXT,
  product      TEXT NOT NULL,
  density      REAL,
  vol          INTEGER NOT NULL,
  val          REAL NOT NULL,
  price_per_bbl REAL,
  status       TEXT NOT NULL DEFAULT 'quote',
  delivery     TEXT,
  po_number    TEXT,
  pad_location TEXT,
  source       TEXT DEFAULT 'admin',
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS alerts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  type         TEXT NOT NULL,
  icon         TEXT NOT NULL DEFAULT '⚡',
  title        TEXT NOT NULL,
  detail       TEXT,
  tank_id      TEXT,
  loc          TEXT,
  acknowledged INTEGER DEFAULT 0,
  resolved     INTEGER DEFAULT 0,
  created_at   TEXT DEFAULT (datetime('now')),
  resolved_at  TEXT
);

CREATE TABLE IF NOT EXISTS blend_jobs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  job_ref      TEXT UNIQUE,
  loc          TEXT NOT NULL,
  mix_tank     TEXT,
  target_density REAL,
  target_vol   INTEGER,
  status       TEXT DEFAULT 'running',
  progress     INTEGER DEFAULT 0,
  linked_order TEXT,
  operator     TEXT,
  notes        TEXT,
  started_at   TEXT DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  density      REAL NOT NULL,
  price        REAL NOT NULL,
  description  TEXT,
  avail_vol    INTEGER DEFAULT 0,
  featured     INTEGER DEFAULT 0,
  active       INTEGER DEFAULT 1,
  created_at   TEXT DEFAULT (datetime('now'))
);
`);

// ═══════════════════════════════════════════════
// SEED HELPERS
// ═══════════════════════════════════════════════
function isEmpty(table) {
  return db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get().c === 0;
}

// ═══════════════════════════════════════════════
// SEED: USERS
// ═══════════════════════════════════════════════
if (isEmpty('users')) {
  const hash = bcrypt.hashSync('brineops2024', 10);
  const hashOp = bcrypt.hashSync('operator123', 10);
  db.prepare(`
    INSERT INTO users (name, email, password_hash, role, company)
    VALUES
      ('Admin User', 'admin@brineops.com', ?, 'admin', 'BrineOps LLC'),
      ('J. Martinez', 'j.martinez@pioneer.com', ?, 'operator', 'Pioneer Natural Resources'),
      ('K. Wilson', 'k.wilson@conocophillips.com', ?, 'operator', 'ConocoPhillips'),
      ('R. Thompson', 'r.thompson@diamondback.com', ?, 'operator', 'Diamondback Energy'),
      ('A. Reyes', 'a.reyes@halliburton.com', ?, 'operator', 'Halliburton WCS')
  `).run(hash, hashOp, hashOp, hashOp, hashOp);
  console.log('[DB] Users seeded');
}

// ═══════════════════════════════════════════════
// SEED: TANKS — 60 storage + 6 mixing = 66 total
// ═══════════════════════════════════════════════
function makeTankRows(loc, prefix, storageConfigs, mixConfigs) {
  const rows = [];
  storageConfigs.forEach((c, i) => {
    rows.push({
      id: `${prefix}-T${String(i + 1).padStart(2, '0')}`,
      loc, product: c[0], grade: c[1], cap: c[2], vol: c[3],
      temp: c[4], last_test: c[5], warn_thresh: c[6], crit_thresh: c[7], type: 'storage'
    });
  });
  mixConfigs.forEach((c, i) => {
    rows.push({
      id: `${prefix}-MX${String(i + 1).padStart(2, '0')}`,
      loc, product: c[0], grade: c[1], cap: c[2], vol: c[3],
      temp: c[4], last_test: c[5], warn_thresh: c[6], crit_thresh: c[7], type: 'mixing'
    });
  });
  return rows;
}

const AQ_STORAGE = [
  ['NaCl','9.0 ppg',2000,1640,72,'2024-03-20',20,10],
  ['NaCl','9.0 ppg',2000,1300,71,'2024-03-20',20,10],
  ['CaCl₂','11.6 ppg',2000,420,74,'2024-03-18',25,15],
  ['CaCl₂','11.6 ppg',2000,1820,75,'2024-03-21',20,10],
  ['CaBr₂','14.2 ppg',2000,240,76,'2024-03-15',25,15],
  ['Fresh Water','8.33 ppg',2000,1480,70,'2024-03-22',15,8],
  ['ZnBr₂','19.2 ppg',1000,550,78,'2024-03-19',20,10],
  ['NaCl','9.0 ppg',2000,1100,71,'2024-03-17',20,10],
  ['CaCl₂','11.6 ppg',2000,950,74,'2024-03-16',20,10],
  ['CaCl₂','11.2 ppg',2000,1600,73,'2024-03-15',20,10],
  ['CaBr₂','14.2 ppg',2000,380,76,'2024-03-14',25,15],
  ['NaCl','9.0 ppg',2000,720,71,'2024-03-13',20,10],
  ['CaCl₂','11.6 ppg',2000,1450,75,'2024-03-12',20,10],
  ['ZnBr₂','19.2 ppg',1000,210,79,'2024-03-11',25,12],
  ['NaCl','9.0 ppg',2000,180,70,'2024-03-10',20,10],
  ['CaCl₂','11.6 ppg',2000,1680,74,'2024-03-09',20,10],
  ['CaBr₂','14.2 ppg',2000,760,76,'2024-03-08',25,15],
  ['NaCl','9.0 ppg',2000,1250,71,'2024-03-07',20,10],
  ['CaCl₂','11.2 ppg',2000,890,73,'2024-03-06',20,10],
  ['CaCl₂','11.6 ppg',2000,440,75,'2024-03-05',25,12],
];
const AQ_MIXING = [
  ['Blend Buffer','—',2000,800,72,'2024-03-22',10,5],
  ['Blend Buffer','—',2000,350,72,'2024-03-22',10,5],
];

const PQ_STORAGE = [
  ['NaCl','9.0 ppg',2000,1580,71,'2024-03-21',20,10],
  ['NaCl','9.0 ppg',2000,940,71,'2024-03-20',20,10],
  ['CaCl₂','11.2 ppg',2000,560,74,'2024-03-19',25,15],
  ['CaCl₂','11.6 ppg',2000,1760,75,'2024-03-21',20,10],
  ['CaBr₂','14.2 ppg',2000,300,76,'2024-03-17',25,15],
  ['ZnBr₂','19.2 ppg',1000,480,78,'2024-03-18',20,10],
  ['NaCl','9.0 ppg',2000,1380,70,'2024-03-16',20,10],
  ['CaCl₂','11.2 ppg',2000,420,73,'2024-03-15',25,15],
  ['CaCl₂','11.6 ppg',2000,1100,75,'2024-03-14',20,10],
  ['CaBr₂','14.2 ppg',2000,680,76,'2024-03-13',25,15],
  ['NaCl','9.0 ppg',2000,160,71,'2024-03-12',20,10],
  ['CaCl₂','11.6 ppg',2000,1520,74,'2024-03-11',20,10],
  ['ZnBr₂','19.2 ppg',1000,340,79,'2024-03-10',20,10],
  ['NaCl','9.0 ppg',2000,820,70,'2024-03-09',20,10],
  ['CaCl₂','11.2 ppg',2000,1290,73,'2024-03-08',20,10],
  ['CaCl₂','11.6 ppg',2000,960,75,'2024-03-07',20,10],
  ['CaBr₂','14.2 ppg',2000,450,76,'2024-03-06',25,15],
  ['NaCl','9.0 ppg',2000,1640,71,'2024-03-05',20,10],
  ['CaCl₂','11.6 ppg',2000,730,75,'2024-03-04',20,10],
  ['ZnBr₂','19.2 ppg',1000,190,78,'2024-03-03',25,12],
];
const PQ_MIXING = [
  ['Blend Buffer','—',2000,1100,72,'2024-03-22',10,5],
  ['Blend Buffer','—',2000,0,72,'2024-03-22',10,5],
];

const MQ_STORAGE = [
  ['CaCl₂','11.2 ppg',2000,1750,73,'2024-03-22',20,10],
  ['CaCl₂','11.6 ppg',2000,1200,75,'2024-03-21',20,10],
  ['NaCl','9.0 ppg',2000,860,71,'2024-03-20',20,10],
  ['CaBr₂','14.2 ppg',2000,520,76,'2024-03-19',25,15],
  ['ZnBr₂','19.2 ppg',1000,620,78,'2024-03-18',20,10],
  ['CaCl₂','11.6 ppg',2000,1440,75,'2024-03-17',20,10],
  ['NaCl','9.0 ppg',2000,290,70,'2024-03-16',20,10],
  ['CaCl₂','11.2 ppg',2000,400,73,'2024-03-15',25,15],
  ['CaBr₂','14.2 ppg',2000,880,76,'2024-03-14',25,15],
  ['ZnBr₂','19.2 ppg',1000,130,79,'2024-03-13',25,12],
  ['NaCl','9.0 ppg',2000,1480,71,'2024-03-12',20,10],
  ['CaCl₂','11.6 ppg',2000,640,75,'2024-03-11',20,10],
  ['CaCl₂','11.2 ppg',2000,1320,73,'2024-03-10',20,10],
  ['NaCl','9.0 ppg',2000,970,70,'2024-03-09',20,10],
  ['CaBr₂','14.2 ppg',2000,1080,76,'2024-03-08',25,15],
  ['CaCl₂','11.6 ppg',2000,360,75,'2024-03-07',25,12],
  ['ZnBr₂','19.2 ppg',1000,450,78,'2024-03-06',20,10],
  ['NaCl','9.0 ppg',2000,1640,71,'2024-03-05',20,10],
  ['CaCl₂','11.2 ppg',2000,780,73,'2024-03-04',20,10],
  ['CaCl₂','11.6 ppg',2000,1560,75,'2024-03-03',20,10],
];
const MQ_MIXING = [
  ['Blend Buffer','—',2000,600,72,'2024-03-22',10,5],
  ['Blend Buffer','—',2000,1400,72,'2024-03-22',10,5],
];

if (isEmpty('tanks')) {
  const insertTank = db.prepare(`
    INSERT INTO tanks (id, loc, product, grade, cap, vol, temp, last_test, warn_thresh, crit_thresh, type)
    VALUES (@id, @loc, @product, @grade, @cap, @vol, @temp, @last_test, @warn_thresh, @crit_thresh, @type)
  `);
  const seedAll = db.transaction(() => {
    const allTanks = [
      ...makeTankRows('AQ', 'AQ', AQ_STORAGE, AQ_MIXING),
      ...makeTankRows('PQ', 'PQ', PQ_STORAGE, PQ_MIXING),
      ...makeTankRows('MQ', 'MQ', MQ_STORAGE, MQ_MIXING),
    ];
    allTanks.forEach(t => insertTank.run(t));
  });
  seedAll();
  console.log('[DB] Tanks seeded (66 tanks)');
}

// ═══════════════════════════════════════════════
// SEED: ORDERS
// ═══════════════════════════════════════════════
if (isEmpty('orders')) {
  const ins = db.prepare(`
    INSERT INTO orders (id, date, client, contact, product, density, vol, val, price_per_bbl, status, delivery, po_number, source)
    VALUES (@id, @date, @client, @contact, @product, @density, @vol, @val, @price_per_bbl, @status, @delivery, @po_number, @source)
  `);
  const seedOrders = db.transaction(() => {
    [
      {id:'#1042',date:'2024-03-23',client:'Pioneer Natural Resources',contact:'J. Martinez',product:'CaCl₂ 11.6 ppg',density:11.6,vol:600,val:34500,price_per_bbl:57.5,status:'approved',delivery:'2024-03-24',po_number:'PO-2024-1042',source:'portal'},
      {id:'#1041',date:'2024-03-22',client:'Diamondback Energy',contact:'R. Thompson',product:'NaCl 9.0 ppg',density:9.0,vol:1200,val:22800,price_per_bbl:19,status:'transit',delivery:'2024-03-23',po_number:'PO-2024-1041',source:'portal'},
      {id:'#1040',date:'2024-03-21',client:'ConocoPhillips',contact:'K. Wilson',product:'CaBr₂ 14.2 ppg',density:14.2,vol:200,val:58000,price_per_bbl:290,status:'delivered',delivery:'2024-03-22',po_number:'PO-2024-1040',source:'admin'},
      {id:'#1039',date:'2024-03-20',client:'Permian Basin Drilling',contact:'T. Nguyen',product:'CaCl₂ 11.2 ppg',density:11.2,vol:800,val:41600,price_per_bbl:52,status:'blending',delivery:'2024-03-25',po_number:'PO-2024-1039',source:'admin'},
      {id:'#1038',date:'2024-03-19',client:'Halliburton WCS',contact:'A. Reyes',product:'ZnBr₂ 19.2 ppg',density:19.2,vol:100,val:74000,price_per_bbl:740,status:'quote',delivery:'TBD',po_number:'PO-2024-1038',source:'admin'},
      {id:'#1037',date:'2024-03-18',client:'ConocoPhillips',contact:'K. Wilson',product:'CaCl₂ 11.6 ppg',density:11.6,vol:400,val:23000,price_per_bbl:57.5,status:'delivered',delivery:'2024-03-20',po_number:'PO-2024-1037',source:'admin'},
      {id:'#1036',date:'2024-03-17',client:'Pioneer Natural Resources',contact:'J. Martinez',product:'NaCl 9.0 ppg',density:9.0,vol:1000,val:19000,price_per_bbl:19,status:'delivered',delivery:'2024-03-19',po_number:'PO-2024-1036',source:'admin'},
    ].forEach(o => ins.run(o));
  });
  seedOrders();
  console.log('[DB] Orders seeded');
}

// ═══════════════════════════════════════════════
// SEED: ALERTS
// ═══════════════════════════════════════════════
if (isEmpty('alerts')) {
  const ins = db.prepare(`
    INSERT INTO alerts (type, icon, title, detail, tank_id, loc)
    VALUES (@type, @icon, @title, @detail, @tank_id, @loc)
  `);
  [
    {type:'crit',icon:'🔴',title:'AQ-T16 NaCl 9.0 ppg — CRITICAL',detail:'Level at 9% (180 bbl / 2,000 bbl). Below 10% critical threshold at Aquifer Point.',tank_id:'AQ-T16',loc:'AQ'},
    {type:'crit',icon:'🔴',title:'PQ-T05 CaBr₂ 14.2 ppg — CRITICAL',detail:'Level at 15% (300 bbl / 2,000 bbl). Below 15% critical threshold at Permian Quarter.',tank_id:'PQ-T05',loc:'PQ'},
    {type:'warn',icon:'🟡',title:'AQ-T03 CaCl₂ 11.6 ppg — LOW',detail:'Level at 21% (420 bbl / 2,000 bbl). Below 25% warning threshold at Aquifer Point.',tank_id:'AQ-T03',loc:'AQ'},
    {type:'warn',icon:'🟡',title:'MQ-T08 CaCl₂ 11.2 ppg — LOW',detail:'Level at 20% (400 bbl / 2,000 bbl). Below 25% warning threshold at Midland Quay.',tank_id:'MQ-T08',loc:'MQ'},
  ].forEach(a => ins.run(a));
  console.log('[DB] Alerts seeded');
}

// ═══════════════════════════════════════════════
// SEED: BLEND JOBS
// ═══════════════════════════════════════════════
if (isEmpty('blend_jobs')) {
  const ins = db.prepare(`
    INSERT INTO blend_jobs (job_ref, loc, mix_tank, target_density, target_vol, status, progress, linked_order, operator)
    VALUES (@job_ref, @loc, @mix_tank, @target_density, @target_vol, @status, @progress, @linked_order, @operator)
  `);
  [
    {job_ref:'B-89',loc:'AQ',mix_tank:'AQ-MX01',target_density:11.2,target_vol:800,status:'running',progress:64,linked_order:'#1039',operator:'J. Torres'},
    {job_ref:'B-90',loc:'PQ',mix_tank:'PQ-MX02',target_density:9.0,target_vol:1200,status:'running',progress:22,linked_order:'#1041',operator:'M. Garcia'},
    {job_ref:'B-88',loc:'MQ',mix_tank:'MQ-MX01',target_density:11.6,target_vol:600,status:'done',progress:100,linked_order:'#1042',operator:'D. Kim'},
  ].forEach(j => ins.run(j));
  console.log('[DB] Blend jobs seeded');
}

// ═══════════════════════════════════════════════
// SEED: PRODUCTS
// ═══════════════════════════════════════════════
if (isEmpty('products')) {
  const ins = db.prepare(`
    INSERT INTO products (name, density, price, description, avail_vol, featured)
    VALUES (@name, @density, @price, @description, @avail_vol, @featured)
  `);
  [
    {name:'NaCl Brine',density:9.0,price:28,description:'Standard completion brine. Ideal for shallow wells, low-pressure environments.',avail_vol:8200,featured:0},
    {name:'CaCl₂ Brine',density:11.2,price:48,description:'Mid-weight completion fluid. Versatile for 8,000–12,000 ft.',avail_vol:3050,featured:1},
    {name:'CaCl₂ Brine',density:11.6,price:58,description:'Higher density CaCl₂ for deeper completions and workover operations.',avail_vol:5250,featured:1},
    {name:'CaBr₂ Brine',density:14.2,price:290,description:'High-density clear completion brine. Ideal for HPHT wells.',avail_vol:1140,featured:0},
    {name:'ZnBr₂ Brine',density:19.2,price:740,description:'Ultra-high density. For extreme HPHT and specialized completions.',avail_vol:880,featured:0},
  ].forEach(p => ins.run(p));
  console.log('[DB] Products seeded');
}

// ═══════════════════════════════════════════════
// PREPARED STATEMENTS (exported for routes)
// ═══════════════════════════════════════════════
const stmts = {
  // Tanks
  getAllTanks:       db.prepare('SELECT * FROM tanks ORDER BY loc, id'),
  getTanksByLoc:     db.prepare('SELECT * FROM tanks WHERE loc = ? ORDER BY id'),
  getTank:           db.prepare('SELECT * FROM tanks WHERE id = ?'),
  updateTankVol:     db.prepare("UPDATE tanks SET vol = ?, temp = ?, updated_at = datetime('now') WHERE id = ?"),
  updateTank:        db.prepare("UPDATE tanks SET product=@product, grade=@grade, vol=@vol, temp=@temp, warn_thresh=@warn_thresh, crit_thresh=@crit_thresh, notes=@notes, updated_at=datetime('now') WHERE id=@id"),
  insertTank:        db.prepare('INSERT INTO tanks (id,loc,product,grade,cap,vol,temp,last_test,warn_thresh,crit_thresh,type) VALUES (@id,@loc,@product,@grade,@cap,@vol,@temp,@last_test,@warn_thresh,@crit_thresh,@type)'),
  insertMeasurement: db.prepare('INSERT INTO measurements (tank_id,operator,brine_type,density,volume,temp,notes) VALUES (@tank_id,@operator,@brine_type,@density,@volume,@temp,@notes)'),
  getMeasurements:   db.prepare('SELECT * FROM measurements WHERE tank_id = ? ORDER BY created_at DESC LIMIT 50'),

  // Orders
  getAllOrders:  db.prepare('SELECT * FROM orders ORDER BY created_at DESC'),
  getOrdersByStatus: db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC'),
  insertOrder:  db.prepare(`INSERT INTO orders (id,date,client,contact,loc,product,density,vol,val,price_per_bbl,status,delivery,po_number,pad_location,source)
                            VALUES (@id,@date,@client,@contact,@loc,@product,@density,@vol,@val,@price_per_bbl,@status,@delivery,@po_number,@pad_location,@source)`),
  updateOrderStatus: db.prepare("UPDATE orders SET status=@status, updated_at=datetime('now') WHERE id=@id"),
  getOrderStats: db.prepare(`SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status != 'delivered' THEN 1 ELSE 0 END) as open_count,
      SUM(val) as total_val,
      SUM(CASE WHEN status != 'delivered' THEN val ELSE 0 END) as pipeline_val
    FROM orders`),

  // Alerts
  getActiveAlerts: db.prepare('SELECT * FROM alerts WHERE resolved = 0 ORDER BY created_at DESC'),
  getAllAlerts:     db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100'),
  ackAlert:        db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?'),
  resolveAlert:    db.prepare("UPDATE alerts SET resolved = 1, resolved_at = datetime('now') WHERE id = ?"),
  insertAlert:     db.prepare('INSERT INTO alerts (type,icon,title,detail,tank_id,loc) VALUES (@type,@icon,@title,@detail,@tank_id,@loc)'),

  // Blend Jobs
  getBlendJobs:    db.prepare('SELECT * FROM blend_jobs ORDER BY started_at DESC LIMIT 20'),
  insertBlendJob:  db.prepare(`INSERT INTO blend_jobs (job_ref,loc,mix_tank,target_density,target_vol,linked_order,operator,notes)
                               VALUES (@job_ref,@loc,@mix_tank,@target_density,@target_vol,@linked_order,@operator,@notes)`),
  updateBlendJob:  db.prepare('UPDATE blend_jobs SET status=@status, progress=@progress WHERE id=@id'),

  // Products
  getProducts:     db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY density ASC'),
  insertProduct:   db.prepare('INSERT INTO products (name,density,price,description,avail_vol,featured) VALUES (@name,@density,@price,@description,@avail_vol,@featured)'),
  updateProductAvail: db.prepare('UPDATE products SET avail_vol = ? WHERE density = ?'),

  // Users
  getUserByEmail:  db.prepare('SELECT * FROM users WHERE email = ?'),
  getUserById:     db.prepare('SELECT id,name,email,role,company FROM users WHERE id = ?'),
  getAllOperators:  db.prepare("SELECT id,name,email,role,company,created_at FROM users WHERE role='operator'"),
};

module.exports = { db, stmts };
