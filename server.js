'use strict';
require('dotenv').config();
const express    = require('express');
const session    = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const cookieParser = require('cookie-parser');
const cors       = require('cors');
const http       = require('http');
const { WebSocketServer } = require('ws');
const path       = require('path');
const { db, stmts } = require('./db');

const PORT = parseInt(process.env.PORT || '3000', 10);
const app  = express();
const server = http.createServer(app);

// ═══════════════════════════════════════════════
// MIDDLEWARE
// ═══════════════════════════════════════════════
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use(session({
  store: new SQLiteStore({ db: 'sessions.db', dir: __dirname }),
  secret: process.env.SESSION_SECRET || 'brineops-secret',
  resave: false, saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));

// ═══════════════════════════════════════════════
// AUTH MIDDLEWARE
// ═══════════════════════════════════════════════
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// ═══════════════════════════════════════════════
// API ROUTES
// ═══════════════════════════════════════════════
app.use('/api/auth',      require('./routes/auth'));
app.use('/api/tanks',     requireAuth, require('./routes/tanks'));
app.use('/api/orders',    requireAuth, require('./routes/orders'));
app.use('/api/alerts',    requireAuth, require('./routes/alerts'));
app.use('/api/blend',     requireAuth, require('./routes/blend'));
app.use('/api/portal',    require('./routes/portal'));
app.use('/api/analytics', requireAuth, require('./routes/analytics'));

// ═══ NEW: Operations Management Routes ═══
app.use('/api/jobs',      requireAuth, require('./routes/jobs'));
app.use('/api/documents', requireAuth, require('./routes/documents'));
app.use('/api/costs',     requireAuth, require('./routes/costs'));
app.use('/api/assets',    requireAuth, require('./routes/assets'));
app.use('/api/email',     requireAuth, require('./routes/email'));

// Clients endpoint (simple)
app.get('/api/clients', requireAuth, (req, res) => res.json(stmts.getAllClients.all()));
app.get('/api/clients/:id', requireAuth, (req, res) => {
  const c = stmts.getClient.get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  res.json(c);
});
app.post('/api/clients', requireAuth, (req, res) => {
  const { name, contact_person, email, phone, address, field_location, payment_terms, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const acctNum = `CLI-${String(stmts.getAllClients.all().length + 1).padStart(3, '0')}`;
  stmts.insertClient.run({ name, contact_person: contact_person||'', email: email||'', phone: phone||'', address: address||'', field_location: field_location||'', account_number: acctNum, payment_terms: payment_terms||'Net 30', notes: notes||'' });
  res.status(201).json(stmts.getAllClients.all().find(c => c.account_number === acctNum));
});

// SPA fallback
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// ═══════════════════════════════════════════════
// WEBSOCKET
// ═══════════════════════════════════════════════
const wss = new WebSocketServer({ server, path: '/ws' });
const wsClients = new Set();
wss.on('connection', (ws) => {
  wsClients.add(ws);
  ws.send(JSON.stringify({ type: 'init', tanks: stmts.getAllTanks.all(), alerts: stmts.getActiveAlerts.all() }));
  ws.on('close', () => wsClients.delete(ws));
  ws.on('error', () => wsClients.delete(ws));
});
function broadcast(msg) {
  const data = JSON.stringify(msg);
  wsClients.forEach(c => { if (c.readyState === 1) c.send(data); });
}
app.locals.broadcast = broadcast;

// ═══════════════════════════════════════════════
// LIVE SIMULATION
// ═══════════════════════════════════════════════
setInterval(() => {
  const tanks = stmts.getAllTanks.all();
  const storageTanks = tanks.filter(t => t.type === 'storage');
  storageTanks.sort(() => Math.random() - 0.5).slice(0, 2).forEach(t => {
    const drift = Math.floor(Math.random() * 40 - 10);
    const newVol = Math.max(0, Math.min(t.cap, t.vol + drift));
    stmts.updateTankVol.run(newVol, t.temp + (Math.random() * 0.4 - 0.2), t.id);
  });
  const updatedTanks = stmts.getAllTanks.all();
  updatedTanks.forEach(t => {
    if (t.type !== 'storage') return;
    const pct = (t.vol / t.cap) * 100;
    const activeAlerts = stmts.getActiveAlerts.all().map(a => a.tank_id);
    if (pct <= t.crit_thresh && !activeAlerts.includes(t.id)) {
      stmts.insertAlert.run({ type:'crit', icon:'🔴', title:`${t.id} ${t.product} ${t.grade} — CRITICAL`, detail:`Level at ${Math.round(pct)}% (${t.vol} bbl / ${t.cap} bbl).`, tank_id:t.id, loc:t.loc });
    }
  });
  const jobs = stmts.getBlendJobs.all().filter(j => j.status === 'running');
  jobs.forEach(j => {
    const newProgress = Math.min(100, j.progress + Math.floor(Math.random() * 3));
    stmts.updateBlendJob.run({ status: newProgress >= 100 ? 'done' : 'running', progress: newProgress, id: j.id });
  });
  broadcast({ type: 'tick', tanks: stmts.getAllTanks.all(), alerts: stmts.getActiveAlerts.all(), blendJobs: stmts.getBlendJobs.all() });
}, 30_000);

app.use((err, req, res, _next) => { console.error('[ERROR]', err); res.status(500).json({ error: err.message }); });

server.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════════╗`);
  console.log(`  ║  ESG Operations Management           ║`);
  console.log(`  ║  http://localhost:${PORT}                 ║`);
  console.log(`  ║  Admin: admin@brineops.com            ║`);
  console.log(`  ║  Pass:  brineops2024                  ║`);
  console.log(`  ╚══════════════════════════════════════╝\n`);
});
