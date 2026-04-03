'use strict';
const Database = require('better-sqlite3');
const bcrypt   = require('bcrypt');
const path     = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'brineops.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ═══════════════════════════════════════════════
// SCHEMA
// ═══════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'operator', company TEXT, portal_token TEXT UNIQUE,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tanks (
  id TEXT PRIMARY KEY, loc TEXT NOT NULL, product TEXT NOT NULL, grade TEXT NOT NULL,
  cap INTEGER NOT NULL, vol INTEGER NOT NULL, temp REAL DEFAULT 72, last_test TEXT,
  warn_thresh INTEGER DEFAULT 20, crit_thresh INTEGER DEFAULT 10,
  type TEXT NOT NULL DEFAULT 'storage', notes TEXT, updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS measurements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tank_id TEXT NOT NULL REFERENCES tanks(id),
  operator TEXT NOT NULL, brine_type TEXT, density REAL, volume INTEGER, temp REAL,
  notes TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, client TEXT NOT NULL, contact TEXT, loc TEXT,
  product TEXT NOT NULL, density REAL, vol INTEGER NOT NULL, val REAL NOT NULL,
  price_per_bbl REAL, status TEXT NOT NULL DEFAULT 'quote', delivery TEXT,
  po_number TEXT, pad_location TEXT, source TEXT DEFAULT 'admin',
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '⚡',
  title TEXT NOT NULL, detail TEXT, tank_id TEXT, loc TEXT,
  acknowledged INTEGER DEFAULT 0, resolved INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS blend_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_ref TEXT UNIQUE, loc TEXT NOT NULL,
  mix_tank TEXT, target_density REAL, target_vol INTEGER, status TEXT DEFAULT 'running',
  progress INTEGER DEFAULT 0, linked_order TEXT, operator TEXT, notes TEXT,
  started_at TEXT DEFAULT (datetime('now')), completed_at TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, density REAL NOT NULL,
  price REAL NOT NULL, description TEXT, avail_vol INTEGER DEFAULT 0,
  featured INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now'))
);

-- ═══════════════════════════ NEW: OPERATIONS MANAGEMENT ═══════════════════════════

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, contact_person TEXT, email TEXT, phone TEXT,
  address TEXT, field_location TEXT, account_number TEXT UNIQUE,
  payment_terms TEXT DEFAULT 'Net 30', notes TEXT, active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_number TEXT NOT NULL UNIQUE,
  client_id INTEGER REFERENCES clients(id),
  client_name TEXT NOT NULL,
  contact_person TEXT,
  service_type TEXT NOT NULL,
  description TEXT,
  well_name TEXT,
  field_location TEXT,
  status TEXT NOT NULL DEFAULT 'request',
  priority TEXT DEFAULT 'normal',
  requested_date TEXT,
  start_date TEXT,
  end_date TEXT,
  po_number TEXT,
  cost_estimate_total REAL DEFAULT 0,
  actual_cost_total REAL DEFAULT 0,
  approved_by TEXT,
  approved_at TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  doc_type TEXT NOT NULL,
  doc_reference TEXT NOT NULL,
  doc_number TEXT,
  title TEXT NOT NULL,
  status TEXT DEFAULT 'draft',
  data TEXT,
  signed_by TEXT,
  signed_at TEXT,
  generated_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_costs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity REAL DEFAULT 1,
  unit TEXT DEFAULT 'each',
  unit_cost REAL NOT NULL,
  total_cost REAL NOT NULL,
  billable INTEGER DEFAULT 1,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_number TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  serial_number TEXT,
  status TEXT DEFAULT 'available',
  condition_status TEXT DEFAULT 'good',
  location TEXT,
  last_service_date TEXT,
  next_service_date TEXT,
  purchase_date TEXT,
  purchase_cost REAL,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  assigned_at TEXT DEFAULT (datetime('now')),
  returned_at TEXT,
  condition_out TEXT DEFAULT 'good',
  condition_in TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS delivery_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  ticket_number TEXT NOT NULL UNIQUE,
  driver_name TEXT,
  vehicle_reg TEXT,
  delivery_date TEXT,
  delivery_address TEXT,
  items TEXT,
  client_signee TEXT,
  signed_at TEXT,
  status TEXT DEFAULT 'pending',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS return_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  ticket_number TEXT NOT NULL UNIQUE,
  returned_by TEXT,
  received_by TEXT,
  return_date TEXT,
  items TEXT,
  condition_notes TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  stage TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  decision TEXT NOT NULL,
  comments TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id),
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_preview TEXT,
  doc_type TEXT,
  status TEXT DEFAULT 'sent',
  created_at TEXT DEFAULT (datetime('now'))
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
  db.prepare(`INSERT INTO users (name, email, password_hash, role, company) VALUES
    ('Admin User','admin@brineops.com',?,'admin','ESG Operations'),
    ('J. Martinez','j.martinez@pioneer.com',?,'operator','Pioneer Natural Resources'),
    ('K. Wilson','k.wilson@conocophillips.com',?,'operator','ConocoPhillips'),
    ('R. Thompson','r.thompson@diamondback.com',?,'operator','Diamondback Energy'),
    ('A. Reyes','a.reyes@halliburton.com',?,'operator','Halliburton WCS')
  `).run(hash, hashOp, hashOp, hashOp, hashOp);
  console.log('[DB] Users seeded');
}

// ═══════════════════════════════════════════════
// SEED: TANKS
// ═══════════════════════════════════════════════
function makeTankRows(loc, prefix, storageConfigs, mixConfigs) {
  const rows = [];
  storageConfigs.forEach((c, i) => {
    rows.push({ id:`${prefix}-T${String(i+1).padStart(2,'0')}`, loc, product:c[0], grade:c[1], cap:c[2], vol:c[3], temp:c[4], last_test:c[5], warn_thresh:c[6], crit_thresh:c[7], type:'storage' });
  });
  mixConfigs.forEach((c, i) => {
    rows.push({ id:`${prefix}-MX${String(i+1).padStart(2,'0')}`, loc, product:c[0], grade:c[1], cap:c[2], vol:c[3], temp:c[4], last_test:c[5], warn_thresh:c[6], crit_thresh:c[7], type:'mixing' });
  });
  return rows;
}

const AQ_STORAGE = [
  ['NaCl','9.0 ppg',2000,1640,72,'2024-03-20',20,10],['NaCl','9.0 ppg',2000,1300,71,'2024-03-20',20,10],
  ['CaCl₂','11.6 ppg',2000,420,74,'2024-03-18',25,15],['CaCl₂','11.6 ppg',2000,1820,75,'2024-03-21',20,10],
  ['CaBr₂','14.2 ppg',2000,240,76,'2024-03-15',25,15],['Fresh Water','8.33 ppg',2000,1480,70,'2024-03-22',15,8],
  ['ZnBr₂','19.2 ppg',1000,550,78,'2024-03-19',20,10],['NaCl','9.0 ppg',2000,1100,71,'2024-03-17',20,10],
  ['CaCl₂','11.6 ppg',2000,950,74,'2024-03-16',20,10],['CaCl₂','11.2 ppg',2000,1600,73,'2024-03-15',20,10],
  ['CaBr₂','14.2 ppg',2000,380,76,'2024-03-14',25,15],['NaCl','9.0 ppg',2000,720,71,'2024-03-13',20,10],
  ['CaCl₂','11.6 ppg',2000,1450,75,'2024-03-12',20,10],['ZnBr₂','19.2 ppg',1000,210,79,'2024-03-11',25,12],
  ['NaCl','9.0 ppg',2000,180,70,'2024-03-10',20,10],['CaCl₂','11.6 ppg',2000,1680,74,'2024-03-09',20,10],
  ['CaBr₂','14.2 ppg',2000,760,76,'2024-03-08',25,15],['NaCl','9.0 ppg',2000,1250,71,'2024-03-07',20,10],
  ['CaCl₂','11.2 ppg',2000,890,73,'2024-03-06',20,10],['CaCl₂','11.6 ppg',2000,440,75,'2024-03-05',25,12],
];
const AQ_MIXING = [['Blend Buffer','—',2000,800,72,'2024-03-22',10,5],['Blend Buffer','—',2000,350,72,'2024-03-22',10,5]];
const PQ_STORAGE = [
  ['NaCl','9.0 ppg',2000,1580,71,'2024-03-21',20,10],['NaCl','9.0 ppg',2000,940,71,'2024-03-20',20,10],
  ['CaCl₂','11.2 ppg',2000,560,74,'2024-03-19',25,15],['CaCl₂','11.6 ppg',2000,1760,75,'2024-03-21',20,10],
  ['CaBr₂','14.2 ppg',2000,300,76,'2024-03-17',25,15],['ZnBr₂','19.2 ppg',1000,480,78,'2024-03-18',20,10],
  ['NaCl','9.0 ppg',2000,1380,70,'2024-03-16',20,10],['CaCl₂','11.2 ppg',2000,420,73,'2024-03-15',25,15],
  ['CaCl₂','11.6 ppg',2000,1100,75,'2024-03-14',20,10],['CaBr₂','14.2 ppg',2000,680,76,'2024-03-13',25,15],
  ['NaCl','9.0 ppg',2000,160,71,'2024-03-12',20,10],['CaCl₂','11.6 ppg',2000,1520,74,'2024-03-11',20,10],
  ['ZnBr₂','19.2 ppg',1000,340,79,'2024-03-10',20,10],['NaCl','9.0 ppg',2000,820,70,'2024-03-09',20,10],
  ['CaCl₂','11.2 ppg',2000,1290,73,'2024-03-08',20,10],['CaCl₂','11.6 ppg',2000,960,75,'2024-03-07',20,10],
  ['CaBr₂','14.2 ppg',2000,450,76,'2024-03-06',25,15],['NaCl','9.0 ppg',2000,1640,71,'2024-03-05',20,10],
  ['CaCl₂','11.6 ppg',2000,730,75,'2024-03-04',20,10],['ZnBr₂','19.2 ppg',1000,190,78,'2024-03-03',25,12],
];
const PQ_MIXING = [['Blend Buffer','—',2000,1100,72,'2024-03-22',10,5],['Blend Buffer','—',2000,0,72,'2024-03-22',10,5]];
const MQ_STORAGE = [
  ['CaCl₂','11.2 ppg',2000,1750,73,'2024-03-22',20,10],['CaCl₂','11.6 ppg',2000,1200,75,'2024-03-21',20,10],
  ['NaCl','9.0 ppg',2000,860,71,'2024-03-20',20,10],['CaBr₂','14.2 ppg',2000,520,76,'2024-03-19',25,15],
  ['ZnBr₂','19.2 ppg',1000,620,78,'2024-03-18',20,10],['CaCl₂','11.6 ppg',2000,1440,75,'2024-03-17',20,10],
  ['NaCl','9.0 ppg',2000,290,70,'2024-03-16',20,10],['CaCl₂','11.2 ppg',2000,400,73,'2024-03-15',25,15],
  ['CaBr₂','14.2 ppg',2000,880,76,'2024-03-14',25,15],['ZnBr₂','19.2 ppg',1000,130,79,'2024-03-13',25,12],
  ['NaCl','9.0 ppg',2000,1480,71,'2024-03-12',20,10],['CaCl₂','11.6 ppg',2000,640,75,'2024-03-11',20,10],
  ['CaCl₂','11.2 ppg',2000,1320,73,'2024-03-10',20,10],['NaCl','9.0 ppg',2000,970,70,'2024-03-09',20,10],
  ['CaBr₂','14.2 ppg',2000,1080,76,'2024-03-08',25,15],['CaCl₂','11.6 ppg',2000,360,75,'2024-03-07',25,12],
  ['ZnBr₂','19.2 ppg',1000,450,78,'2024-03-06',20,10],['NaCl','9.0 ppg',2000,1640,71,'2024-03-05',20,10],
  ['CaCl₂','11.2 ppg',2000,780,73,'2024-03-04',20,10],['CaCl₂','11.6 ppg',2000,1560,75,'2024-03-03',20,10],
];
const MQ_MIXING = [['Blend Buffer','—',2000,600,72,'2024-03-22',10,5],['Blend Buffer','—',2000,1400,72,'2024-03-22',10,5]];

if (isEmpty('tanks')) {
  const insertTank = db.prepare(`INSERT INTO tanks (id,loc,product,grade,cap,vol,temp,last_test,warn_thresh,crit_thresh,type) VALUES (@id,@loc,@product,@grade,@cap,@vol,@temp,@last_test,@warn_thresh,@crit_thresh,@type)`);
  const seedAll = db.transaction(() => {
    [...makeTankRows('AQ','AQ',AQ_STORAGE,AQ_MIXING),...makeTankRows('PQ','PQ',PQ_STORAGE,PQ_MIXING),...makeTankRows('MQ','MQ',MQ_STORAGE,MQ_MIXING)].forEach(t => insertTank.run(t));
  });
  seedAll();
  console.log('[DB] Tanks seeded (66 tanks)');
}

// SEED: ORDERS
if (isEmpty('orders')) {
  const ins = db.prepare(`INSERT INTO orders (id,date,client,contact,product,density,vol,val,price_per_bbl,status,delivery,po_number,source) VALUES (@id,@date,@client,@contact,@product,@density,@vol,@val,@price_per_bbl,@status,@delivery,@po_number,@source)`);
  db.transaction(() => {
    [{id:'#1042',date:'2024-03-23',client:'Pioneer Natural Resources',contact:'J. Martinez',product:'CaCl₂ 11.6 ppg',density:11.6,vol:600,val:34500,price_per_bbl:57.5,status:'approved',delivery:'2024-03-24',po_number:'PO-2024-1042',source:'portal'},
     {id:'#1041',date:'2024-03-22',client:'Diamondback Energy',contact:'R. Thompson',product:'NaCl 9.0 ppg',density:9.0,vol:1200,val:22800,price_per_bbl:19,status:'transit',delivery:'2024-03-23',po_number:'PO-2024-1041',source:'portal'},
     {id:'#1040',date:'2024-03-21',client:'ConocoPhillips',contact:'K. Wilson',product:'CaBr₂ 14.2 ppg',density:14.2,vol:200,val:58000,price_per_bbl:290,status:'delivered',delivery:'2024-03-22',po_number:'PO-2024-1040',source:'admin'},
     {id:'#1039',date:'2024-03-20',client:'Permian Basin Drilling',contact:'T. Nguyen',product:'CaCl₂ 11.2 ppg',density:11.2,vol:800,val:41600,price_per_bbl:52,status:'blending',delivery:'2024-03-25',po_number:'PO-2024-1039',source:'admin'},
     {id:'#1038',date:'2024-03-19',client:'Halliburton WCS',contact:'A. Reyes',product:'ZnBr₂ 19.2 ppg',density:19.2,vol:100,val:74000,price_per_bbl:740,status:'quote',delivery:'TBD',po_number:'PO-2024-1038',source:'admin'},
     {id:'#1037',date:'2024-03-18',client:'ConocoPhillips',contact:'K. Wilson',product:'CaCl₂ 11.6 ppg',density:11.6,vol:400,val:23000,price_per_bbl:57.5,status:'delivered',delivery:'2024-03-20',po_number:'PO-2024-1037',source:'admin'},
     {id:'#1036',date:'2024-03-17',client:'Pioneer Natural Resources',contact:'J. Martinez',product:'NaCl 9.0 ppg',density:9.0,vol:1000,val:19000,price_per_bbl:19,status:'delivered',delivery:'2024-03-19',po_number:'PO-2024-1036',source:'admin'}
    ].forEach(o => ins.run(o));
  })();
  console.log('[DB] Orders seeded');
}

// SEED: ALERTS
if (isEmpty('alerts')) {
  const ins = db.prepare(`INSERT INTO alerts (type,icon,title,detail,tank_id,loc) VALUES (@type,@icon,@title,@detail,@tank_id,@loc)`);
  [{type:'crit',icon:'🔴',title:'AQ-T16 NaCl 9.0 ppg — CRITICAL',detail:'Level at 9% (180 bbl / 2,000 bbl). Below 10% critical threshold.',tank_id:'AQ-T16',loc:'AQ'},
   {type:'crit',icon:'🔴',title:'PQ-T05 CaBr₂ 14.2 ppg — CRITICAL',detail:'Level at 15% (300 bbl / 2,000 bbl). Below 15% critical threshold.',tank_id:'PQ-T05',loc:'PQ'},
   {type:'warn',icon:'🟡',title:'AQ-T03 CaCl₂ 11.6 ppg — LOW',detail:'Level at 21% (420 bbl / 2,000 bbl). Below 25% warning threshold.',tank_id:'AQ-T03',loc:'AQ'},
   {type:'warn',icon:'🟡',title:'MQ-T08 CaCl₂ 11.2 ppg — LOW',detail:'Level at 20% (400 bbl / 2,000 bbl). Below 25% warning threshold.',tank_id:'MQ-T08',loc:'MQ'}
  ].forEach(a => ins.run(a));
  console.log('[DB] Alerts seeded');
}

// SEED: BLEND JOBS
if (isEmpty('blend_jobs')) {
  const ins = db.prepare(`INSERT INTO blend_jobs (job_ref,loc,mix_tank,target_density,target_vol,status,progress,linked_order,operator) VALUES (@job_ref,@loc,@mix_tank,@target_density,@target_vol,@status,@progress,@linked_order,@operator)`);
  [{job_ref:'B-89',loc:'AQ',mix_tank:'AQ-MX01',target_density:11.2,target_vol:800,status:'running',progress:64,linked_order:'#1039',operator:'J. Torres'},
   {job_ref:'B-90',loc:'PQ',mix_tank:'PQ-MX02',target_density:9.0,target_vol:1200,status:'running',progress:22,linked_order:'#1041',operator:'M. Garcia'},
   {job_ref:'B-88',loc:'MQ',mix_tank:'MQ-MX01',target_density:11.6,target_vol:600,status:'done',progress:100,linked_order:'#1042',operator:'D. Kim'}
  ].forEach(j => ins.run(j));
  console.log('[DB] Blend jobs seeded');
}

// SEED: PRODUCTS
if (isEmpty('products')) {
  const ins = db.prepare(`INSERT INTO products (name,density,price,description,avail_vol,featured) VALUES (@name,@density,@price,@description,@avail_vol,@featured)`);
  [{name:'NaCl Brine',density:9.0,price:28,description:'Standard completion brine.',avail_vol:8200,featured:0},
   {name:'CaCl₂ Brine',density:11.2,price:48,description:'Mid-weight completion fluid.',avail_vol:3050,featured:1},
   {name:'CaCl₂ Brine',density:11.6,price:58,description:'Higher density CaCl₂ for deeper completions.',avail_vol:5250,featured:1},
   {name:'CaBr₂ Brine',density:14.2,price:290,description:'High-density clear completion brine.',avail_vol:1140,featured:0},
   {name:'ZnBr₂ Brine',density:19.2,price:740,description:'Ultra-high density for extreme HPHT.',avail_vol:880,featured:0}
  ].forEach(p => ins.run(p));
  console.log('[DB] Products seeded');
}

// ═══════════════════════════════════════════════
// SEED: CLIENTS (NEW)
// ═══════════════════════════════════════════════
if (isEmpty('clients')) {
  const ins = db.prepare(`INSERT INTO clients (name,contact_person,email,phone,address,field_location,account_number,payment_terms) VALUES (@name,@contact_person,@email,@phone,@address,@field_location,@account_number,@payment_terms)`);
  [{name:'Pioneer Natural Resources',contact_person:'J. Martinez',email:'j.martinez@pioneer.com',phone:'+1 432-555-0101',address:'5205 N O\'Connor Blvd, Irving, TX',field_location:'Midland Basin Pad 7',account_number:'CLI-001',payment_terms:'Net 30'},
   {name:'Diamondback Energy',contact_person:'R. Thompson',email:'r.thompson@diamondback.com',phone:'+1 432-555-0202',address:'500 West Texas Ave, Midland, TX',field_location:'Spanish Trail Block 12',account_number:'CLI-002',payment_terms:'Net 30'},
   {name:'ConocoPhillips',contact_person:'K. Wilson',email:'k.wilson@conocophillips.com',phone:'+1 281-555-0303',address:'925 N Eldridge Pkwy, Houston, TX',field_location:'Delaware Basin Sec 24',account_number:'CLI-003',payment_terms:'Net 45'},
   {name:'Halliburton WCS',contact_person:'A. Reyes',email:'a.reyes@halliburton.com',phone:'+1 281-555-0404',address:'3000 N Sam Houston Pkwy, Houston, TX',field_location:'Permian Basin Lease 8',account_number:'CLI-004',payment_terms:'Net 30'},
   {name:'Permian Basin Drilling',contact_person:'T. Nguyen',email:'t.nguyen@pbdrilling.com',phone:'+1 432-555-0505',address:'1200 W Wall St, Midland, TX',field_location:'Central Basin Platform',account_number:'CLI-005',payment_terms:'Net 15'},
   {name:'Apache Corporation',contact_person:'M. Davis',email:'m.davis@apachecorp.com',phone:'+1 713-555-0606',address:'2000 Post Oak Blvd, Houston, TX',field_location:'Alpine High',account_number:'CLI-006',payment_terms:'Net 30'}
  ].forEach(c => ins.run(c));
  console.log('[DB] Clients seeded');
}

// ═══════════════════════════════════════════════
// SEED: ASSETS (NEW)
// ═══════════════════════════════════════════════
if (isEmpty('assets')) {
  const ins = db.prepare(`INSERT INTO assets (asset_number,name,category,description,serial_number,status,condition_status,location,purchase_date,purchase_cost) VALUES (@asset_number,@name,@category,@description,@serial_number,@status,@condition_status,@location,@purchase_date,@purchase_cost)`);
  [{asset_number:'AST-OWF-001',name:'Oily Water Filter Unit A',category:'Filtration',description:'Primary oily water filtration skid - 500 bbl/hr capacity',serial_number:'OWF-2022-4481',status:'available',condition_status:'good',location:'AQ Warehouse',purchase_date:'2022-06-15',purchase_cost:45000},
   {asset_number:'AST-OWF-002',name:'Oily Water Filter Unit B',category:'Filtration',description:'Secondary oily water filtration skid - 500 bbl/hr',serial_number:'OWF-2022-4482',status:'deployed',condition_status:'good',location:'Field - Pioneer Pad 7',purchase_date:'2022-06-15',purchase_cost:45000},
   {asset_number:'AST-BRF-001',name:'Brine Filtration Skid 1',category:'Filtration',description:'10-micron brine polishing filter system',serial_number:'BRF-2023-1201',status:'available',condition_status:'good',location:'PQ Warehouse',purchase_date:'2023-03-10',purchase_cost:32000},
   {asset_number:'AST-BRF-002',name:'Brine Filtration Skid 2',category:'Filtration',description:'10-micron brine polishing filter system',serial_number:'BRF-2023-1202',status:'deployed',condition_status:'fair',location:'Field - ConocoPhillips Sec 24',purchase_date:'2023-03-10',purchase_cost:32000},
   {asset_number:'AST-WBC-001',name:'Wellbore Cleanup Tool Set A',category:'Wellbore Cleanup',description:'Complete cleanup BHA - scrapers, brushes, magnets',serial_number:'WBC-2023-0055',status:'available',condition_status:'good',location:'MQ Warehouse',purchase_date:'2023-08-20',purchase_cost:18000},
   {asset_number:'AST-WBC-002',name:'Wellbore Cleanup Tool Set B',category:'Wellbore Cleanup',description:'Complete cleanup BHA - scrapers, brushes, magnets',serial_number:'WBC-2023-0056',status:'maintenance',condition_status:'needs_repair',location:'MQ Workshop',purchase_date:'2023-08-20',purchase_cost:18000},
   {asset_number:'AST-PMP-001',name:'Transfer Pump 1 (Centrifugal)',category:'Pumps',description:'100 GPM centrifugal transfer pump',serial_number:'PMP-2021-8801',status:'available',condition_status:'good',location:'AQ Warehouse',purchase_date:'2021-11-01',purchase_cost:8500},
   {asset_number:'AST-PMP-002',name:'Transfer Pump 2 (Centrifugal)',category:'Pumps',description:'100 GPM centrifugal transfer pump',serial_number:'PMP-2021-8802',status:'deployed',condition_status:'good',location:'Field - Diamondback Block 12',purchase_date:'2021-11-01',purchase_cost:8500},
   {asset_number:'AST-TNK-001',name:'Frac Tank 1 (500 bbl)',category:'Containers',description:'500 bbl open-top frac tank',serial_number:'TNK-2020-3301',status:'available',condition_status:'good',location:'AQ Yard',purchase_date:'2020-04-15',purchase_cost:12000},
   {asset_number:'AST-TNK-002',name:'Frac Tank 2 (500 bbl)',category:'Containers',description:'500 bbl open-top frac tank',serial_number:'TNK-2020-3302',status:'deployed',condition_status:'good',location:'Field - Pioneer Pad 7',purchase_date:'2020-04-15',purchase_cost:12000},
   {asset_number:'AST-TNK-003',name:'IBC Container Set (10x)',category:'Containers',description:'Set of 10 x 275 gal IBC totes',serial_number:'IBC-2023-9901',status:'available',condition_status:'good',location:'PQ Warehouse',purchase_date:'2023-01-08',purchase_cost:4500},
   {asset_number:'AST-CHM-001',name:'Chemical Mixing Unit',category:'Chemical Equipment',description:'Portable chemical mixing and dosing skid',serial_number:'CHM-2023-2201',status:'available',condition_status:'good',location:'MQ Warehouse',purchase_date:'2023-05-10',purchase_cost:22000},
   {asset_number:'AST-FLM-001',name:'Flow Meter (Mag)',category:'Instrumentation',description:'Electromagnetic flow meter - 4 inch',serial_number:'FLM-2022-7701',status:'available',condition_status:'good',location:'AQ Warehouse',purchase_date:'2022-09-12',purchase_cost:3200},
   {asset_number:'AST-HSE-001',name:'Spill Kit (Complete)',category:'HSE Equipment',description:'Oil spill response kit - 200L capacity',serial_number:'HSE-2024-0101',status:'available',condition_status:'good',location:'AQ Warehouse',purchase_date:'2024-01-15',purchase_cost:1800},
   {asset_number:'AST-HSE-002',name:'Gas Monitor (4-head)',category:'HSE Equipment',description:'Portable 4-gas detector - H2S, CO, O2, LEL',serial_number:'HSE-2024-0201',status:'available',condition_status:'good',location:'PQ Warehouse',purchase_date:'2024-02-01',purchase_cost:2400}
  ].forEach(a => ins.run(a));
  console.log('[DB] Assets seeded (15 assets)');
}

// ═══════════════════════════════════════════════
// SEED: JOBS (NEW)
// ═══════════════════════════════════════════════
if (isEmpty('jobs')) {
  const ins = db.prepare(`INSERT INTO jobs (job_number,client_id,client_name,contact_person,service_type,description,well_name,field_location,status,priority,requested_date,start_date,po_number,cost_estimate_total,actual_cost_total,created_by) VALUES (@job_number,@client_id,@client_name,@contact_person,@service_type,@description,@well_name,@field_location,@status,@priority,@requested_date,@start_date,@po_number,@cost_estimate_total,@actual_cost_total,@created_by)`);
  [{job_number:'ESG-JOB-2026-0001',client_id:1,client_name:'Pioneer Natural Resources',contact_person:'J. Martinez',service_type:'Oily Water Filtration',description:'Produced water treatment - 2000 bbl oily water filtration at Pad 7',well_name:'Pioneer H-14',field_location:'Midland Basin Pad 7',status:'delivered',priority:'high',requested_date:'2026-03-15',start_date:'2026-03-17',po_number:'PO-PNR-2026-0042',cost_estimate_total:28500,actual_cost_total:27800,created_by:'Admin User'},
   {job_number:'ESG-JOB-2026-0002',client_id:3,client_name:'ConocoPhillips',contact_person:'K. Wilson',service_type:'Brine Filtration',description:'Completion brine polishing - 5000 bbl CaCl2 11.6ppg filtration',well_name:'COP-Delaware-22H',field_location:'Delaware Basin Sec 24',status:'delivery_ticket',priority:'normal',requested_date:'2026-03-20',start_date:'2026-03-22',po_number:'PO-COP-2026-0188',cost_estimate_total:42000,actual_cost_total:38500,created_by:'Admin User'},
   {job_number:'ESG-JOB-2026-0003',client_id:2,client_name:'Diamondback Energy',contact_person:'R. Thompson',service_type:'Wellbore Cleanup',description:'Wellbore cleanup run - scrapers, brushes & magnets. Include chemical wash.',well_name:'FANG-ST12-H1',field_location:'Spanish Trail Block 12',status:'warehouse',priority:'high',requested_date:'2026-03-25',start_date:'2026-03-27',po_number:'PO-DBE-2026-0073',cost_estimate_total:18500,actual_cost_total:0,created_by:'Admin User'},
   {job_number:'ESG-JOB-2026-0004',client_id:4,client_name:'Halliburton WCS',contact_person:'A. Reyes',service_type:'Completion Fluids',description:'Supply 3000 bbl CaBr2 14.2ppg completion fluid for HPHT well',well_name:'HAL-Permian-8A',field_location:'Permian Basin Lease 8',status:'cost_estimate',priority:'urgent',requested_date:'2026-03-28',start_date:null,po_number:null,cost_estimate_total:870000,actual_cost_total:0,created_by:'Admin User'},
   {job_number:'ESG-JOB-2026-0005',client_id:6,client_name:'Apache Corporation',contact_person:'M. Davis',service_type:'Salt Sales',description:'Bulk NaCl supply - 50 MT for drilling fluid preparation',well_name:'APA-AH-15H',field_location:'Alpine High',status:'request',priority:'normal',requested_date:'2026-04-01',start_date:null,po_number:null,cost_estimate_total:0,actual_cost_total:0,created_by:'Admin User'}
  ].forEach(j => ins.run(j));
  console.log('[DB] Jobs seeded (5 jobs)');
}

// SEED: JOB COSTS
if (isEmpty('job_costs')) {
  const ins = db.prepare(`INSERT INTO job_costs (job_id,category,description,quantity,unit,unit_cost,total_cost,billable) VALUES (@job_id,@category,@description,@quantity,@unit,@unit_cost,@total_cost,@billable)`);
  [{job_id:1,category:'Equipment',description:'Oily Water Filter Unit rental (3 days)',quantity:3,unit:'day',unit_cost:2500,total_cost:7500,billable:1},
   {job_id:1,category:'Materials',description:'Filter cartridges (20 micron)',quantity:24,unit:'each',unit_cost:85,total_cost:2040,billable:1},
   {job_id:1,category:'Transport',description:'Equipment mobilisation',quantity:1,unit:'trip',unit_cost:3200,total_cost:3200,billable:1},
   {job_id:1,category:'Labour',description:'Operator - 3 day shift',quantity:3,unit:'day',unit_cost:850,total_cost:2550,billable:1},
   {job_id:1,category:'Chemicals',description:'Demulsifier chemical',quantity:200,unit:'litre',unit_cost:12.5,total_cost:2500,billable:1},
   {job_id:2,category:'Materials',description:'CaCl2 11.6ppg brine',quantity:5000,unit:'bbl',unit_cost:5.8,total_cost:29000,billable:1},
   {job_id:2,category:'Equipment',description:'Brine Filtration Skid rental (5 days)',quantity:5,unit:'day',unit_cost:1800,total_cost:9000,billable:1},
   {job_id:2,category:'Labour',description:'Filtration technician',quantity:5,unit:'day',unit_cost:750,total_cost:3750,billable:1},
   {job_id:2,category:'Transport',description:'Brine delivery tankers (x3)',quantity:3,unit:'trip',unit_cost:1500,total_cost:4500,billable:1},
   {job_id:3,category:'Equipment',description:'Wellbore Cleanup Tool Set rental',quantity:2,unit:'day',unit_cost:3500,total_cost:7000,billable:1},
   {job_id:3,category:'Chemicals',description:'Wellbore wash chemical package',quantity:500,unit:'litre',unit_cost:18,total_cost:9000,billable:1},
   {job_id:3,category:'Labour',description:'Cleanup crew (2 men)',quantity:2,unit:'day',unit_cost:1600,total_cost:3200,billable:1}
  ].forEach(c => ins.run(c));
  console.log('[DB] Job costs seeded');
}

// SEED: JOB ASSETS
if (isEmpty('job_assets')) {
  const ins = db.prepare(`INSERT INTO job_assets (job_id,asset_id,condition_out,notes) VALUES (@job_id,@asset_id,@condition_out,@notes)`);
  [{job_id:1,asset_id:2,condition_out:'good',notes:'Deployed to Pioneer Pad 7'},
   {job_id:1,asset_id:10,condition_out:'good',notes:'Frac tank for water storage'},
   {job_id:2,asset_id:4,condition_out:'good',notes:'Brine polishing at COP site'},
   {job_id:2,asset_id:8,condition_out:'good',notes:'Transfer pump for brine movement'}
  ].forEach(a => ins.run(a));
  console.log('[DB] Job assets seeded');
}

// ═══════════════════════════════════════════════
// PREPARED STATEMENTS
// ═══════════════════════════════════════════════
const stmts = {
  // Tanks
  getAllTanks: db.prepare('SELECT * FROM tanks ORDER BY loc, id'),
  getTanksByLoc: db.prepare('SELECT * FROM tanks WHERE loc = ? ORDER BY id'),
  getTank: db.prepare('SELECT * FROM tanks WHERE id = ?'),
  updateTankVol: db.prepare("UPDATE tanks SET vol=?, temp=?, updated_at=datetime('now') WHERE id=?"),
  updateTank: db.prepare("UPDATE tanks SET product=@product, grade=@grade, vol=@vol, temp=@temp, warn_thresh=@warn_thresh, crit_thresh=@crit_thresh, notes=@notes, updated_at=datetime('now') WHERE id=@id"),
  insertTank: db.prepare('INSERT INTO tanks (id,loc,product,grade,cap,vol,temp,last_test,warn_thresh,crit_thresh,type) VALUES (@id,@loc,@product,@grade,@cap,@vol,@temp,@last_test,@warn_thresh,@crit_thresh,@type)'),
  insertMeasurement: db.prepare('INSERT INTO measurements (tank_id,operator,brine_type,density,volume,temp,notes) VALUES (@tank_id,@operator,@brine_type,@density,@volume,@temp,@notes)'),
  getMeasurements: db.prepare('SELECT * FROM measurements WHERE tank_id = ? ORDER BY created_at DESC LIMIT 50'),
  // Orders
  getAllOrders: db.prepare('SELECT * FROM orders ORDER BY created_at DESC'),
  getOrdersByStatus: db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC'),
  insertOrder: db.prepare(`INSERT INTO orders (id,date,client,contact,loc,product,density,vol,val,price_per_bbl,status,delivery,po_number,pad_location,source) VALUES (@id,@date,@client,@contact,@loc,@product,@density,@vol,@val,@price_per_bbl,@status,@delivery,@po_number,@pad_location,@source)`),
  updateOrderStatus: db.prepare("UPDATE orders SET status=@status, updated_at=datetime('now') WHERE id=@id"),
  getOrderStats: db.prepare(`SELECT COUNT(*) as total, SUM(CASE WHEN status!='delivered' THEN 1 ELSE 0 END) as open_count, SUM(val) as total_val, SUM(CASE WHEN status!='delivered' THEN val ELSE 0 END) as pipeline_val FROM orders`),
  // Alerts
  getActiveAlerts: db.prepare('SELECT * FROM alerts WHERE resolved = 0 ORDER BY created_at DESC'),
  getAllAlerts: db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 100'),
  ackAlert: db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?'),
  resolveAlert: db.prepare("UPDATE alerts SET resolved=1, resolved_at=datetime('now') WHERE id=?"),
  insertAlert: db.prepare('INSERT INTO alerts (type,icon,title,detail,tank_id,loc) VALUES (@type,@icon,@title,@detail,@tank_id,@loc)'),
  // Blend Jobs
  getBlendJobs: db.prepare('SELECT * FROM blend_jobs ORDER BY started_at DESC LIMIT 20'),
  insertBlendJob: db.prepare(`INSERT INTO blend_jobs (job_ref,loc,mix_tank,target_density,target_vol,linked_order,operator,notes) VALUES (@job_ref,@loc,@mix_tank,@target_density,@target_vol,@linked_order,@operator,@notes)`),
  updateBlendJob: db.prepare('UPDATE blend_jobs SET status=@status, progress=@progress WHERE id=@id'),
  // Products
  getProducts: db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY density ASC'),
  insertProduct: db.prepare('INSERT INTO products (name,density,price,description,avail_vol,featured) VALUES (@name,@density,@price,@description,@avail_vol,@featured)'),
  updateProductAvail: db.prepare('UPDATE products SET avail_vol = ? WHERE density = ?'),
  // Users
  getUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  getUserById: db.prepare('SELECT id,name,email,role,company FROM users WHERE id = ?'),
  getAllOperators: db.prepare("SELECT id,name,email,role,company,created_at FROM users WHERE role='operator'"),

  // ═══ NEW: Jobs ═══
  getAllJobs: db.prepare('SELECT * FROM jobs ORDER BY created_at DESC'),
  getJobsByStatus: db.prepare('SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC'),
  getJob: db.prepare('SELECT * FROM jobs WHERE id = ?'),
  getJobByNumber: db.prepare('SELECT * FROM jobs WHERE job_number = ?'),
  getNextJobNumber: db.prepare("SELECT MAX(CAST(SUBSTR(job_number, 14) AS INTEGER)) as last_num FROM jobs WHERE job_number LIKE 'ESG-JOB-' || strftime('%Y','now') || '-%'"),
  insertJob: db.prepare(`INSERT INTO jobs (job_number,client_id,client_name,contact_person,service_type,description,well_name,field_location,status,priority,requested_date,po_number,created_by) VALUES (@job_number,@client_id,@client_name,@contact_person,@service_type,@description,@well_name,@field_location,@status,@priority,@requested_date,@po_number,@created_by)`),
  updateJobStatus: db.prepare("UPDATE jobs SET status=@status, updated_at=datetime('now') WHERE id=@id"),
  updateJob: db.prepare("UPDATE jobs SET client_name=@client_name, contact_person=@contact_person, service_type=@service_type, description=@description, well_name=@well_name, field_location=@field_location, priority=@priority, po_number=@po_number, notes=@notes, updated_at=datetime('now') WHERE id=@id"),
  updateJobCostEstimate: db.prepare("UPDATE jobs SET cost_estimate_total=?, updated_at=datetime('now') WHERE id=?"),
  updateJobActualCost: db.prepare("UPDATE jobs SET actual_cost_total=?, updated_at=datetime('now') WHERE id=?"),
  approveJob: db.prepare("UPDATE jobs SET status='approved', approved_by=?, approved_at=datetime('now'), updated_at=datetime('now') WHERE id=?"),

  // ═══ NEW: Documents ═══
  getJobDocuments: db.prepare('SELECT * FROM job_documents WHERE job_id = ? ORDER BY generated_at DESC'),
  getDocument: db.prepare('SELECT * FROM job_documents WHERE id = ?'),
  insertDocument: db.prepare(`INSERT INTO job_documents (job_id,doc_type,doc_reference,doc_number,title,status,data) VALUES (@job_id,@doc_type,@doc_reference,@doc_number,@title,@status,@data)`),
  updateDocumentStatus: db.prepare("UPDATE job_documents SET status=@status, signed_by=@signed_by, signed_at=@signed_at, updated_at=datetime('now') WHERE id=@id"),

  // ═══ NEW: Costs ═══
  getJobCosts: db.prepare('SELECT * FROM job_costs WHERE job_id = ? ORDER BY created_at'),
  insertCost: db.prepare(`INSERT INTO job_costs (job_id,category,description,quantity,unit,unit_cost,total_cost,billable,notes) VALUES (@job_id,@category,@description,@quantity,@unit,@unit_cost,@total_cost,@billable,@notes)`),
  updateCost: db.prepare("UPDATE job_costs SET category=@category, description=@description, quantity=@quantity, unit=@unit, unit_cost=@unit_cost, total_cost=@total_cost, billable=@billable, notes=@notes WHERE id=@id"),
  deleteCost: db.prepare('DELETE FROM job_costs WHERE id = ?'),
  getJobCostTotal: db.prepare('SELECT SUM(total_cost) as total FROM job_costs WHERE job_id = ? AND billable = 1'),

  // ═══ NEW: Assets ═══
  getAllAssets: db.prepare('SELECT * FROM assets ORDER BY category, asset_number'),
  getAsset: db.prepare('SELECT * FROM assets WHERE id = ?'),
  getAssetByNumber: db.prepare('SELECT * FROM assets WHERE asset_number = ?'),
  getAvailableAssets: db.prepare("SELECT * FROM assets WHERE status = 'available' ORDER BY category, asset_number"),
  insertAsset: db.prepare(`INSERT INTO assets (asset_number,name,category,description,serial_number,status,condition_status,location,purchase_date,purchase_cost) VALUES (@asset_number,@name,@category,@description,@serial_number,@status,@condition_status,@location,@purchase_date,@purchase_cost)`),
  updateAssetStatus: db.prepare("UPDATE assets SET status=?, location=? WHERE id=?"),
  getJobAssets: db.prepare('SELECT ja.*, a.asset_number, a.name, a.category, a.serial_number FROM job_assets ja JOIN assets a ON ja.asset_id = a.id WHERE ja.job_id = ?'),
  assignAsset: db.prepare('INSERT INTO job_assets (job_id,asset_id,condition_out,notes) VALUES (@job_id,@asset_id,@condition_out,@notes)'),
  returnAsset: db.prepare("UPDATE job_assets SET returned_at=datetime('now'), condition_in=? WHERE job_id=? AND asset_id=?"),

  // ═══ NEW: Delivery / Return Tickets ═══
  getDeliveryTickets: db.prepare('SELECT * FROM delivery_tickets WHERE job_id = ? ORDER BY created_at DESC'),
  insertDeliveryTicket: db.prepare(`INSERT INTO delivery_tickets (job_id,ticket_number,driver_name,vehicle_reg,delivery_date,delivery_address,items,status) VALUES (@job_id,@ticket_number,@driver_name,@vehicle_reg,@delivery_date,@delivery_address,@items,@status)`),
  signDeliveryTicket: db.prepare("UPDATE delivery_tickets SET client_signee=?, signed_at=datetime('now'), status='signed' WHERE id=?"),
  getReturnTickets: db.prepare('SELECT * FROM return_tickets WHERE job_id = ? ORDER BY created_at DESC'),
  insertReturnTicket: db.prepare(`INSERT INTO return_tickets (job_id,ticket_number,returned_by,received_by,return_date,items,condition_notes,status) VALUES (@job_id,@ticket_number,@returned_by,@received_by,@return_date,@items,@condition_notes,@status)`),

  // ═══ NEW: Clients ═══
  getAllClients: db.prepare('SELECT * FROM clients WHERE active = 1 ORDER BY name'),
  getClient: db.prepare('SELECT * FROM clients WHERE id = ?'),
  insertClient: db.prepare(`INSERT INTO clients (name,contact_person,email,phone,address,field_location,account_number,payment_terms,notes) VALUES (@name,@contact_person,@email,@phone,@address,@field_location,@account_number,@payment_terms,@notes)`),

  // ═══ NEW: Approvals ═══
  getJobApprovals: db.prepare('SELECT * FROM job_approvals WHERE job_id = ? ORDER BY created_at DESC'),
  insertApproval: db.prepare('INSERT INTO job_approvals (job_id,stage,approved_by,decision,comments) VALUES (@job_id,@stage,@approved_by,@decision,@comments)'),

  // ═══ NEW: Email Log ═══
  getEmailLog: db.prepare('SELECT * FROM email_log ORDER BY created_at DESC LIMIT 50'),
  getJobEmails: db.prepare('SELECT * FROM email_log WHERE job_id = ? ORDER BY created_at DESC'),
  insertEmailLog: db.prepare('INSERT INTO email_log (job_id,recipient,subject,body_preview,doc_type,status) VALUES (@job_id,@recipient,@subject,@body_preview,@doc_type,@status)'),
};

module.exports = { db, stmts };
