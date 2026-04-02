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

// Session store in SQLite so sessions survive restarts
app.use(session({
  store: new SQLiteStore({ db: 'sessions.db', dir: __dirname }),
  secret: process.env.SESSION_SECRET || 'brineops-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 } // 8 hours
}));

// Static files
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
app.use('/api/portal',    require('./routes/portal')); // public
app.use('/api/analytics', requireAuth, require('./routes/analytics'));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ═══════════════════════════════════════════════
// WEBSOCKET SERVER — real-time tank + alert updates
// ═══════════════════════════════════════════════
const wss = new WebSocketServer({ server, path: '/ws' });
const wsClients = new Set();

wss.on('connection', (ws, req) => {
  wsClients.add(ws);
  console.log(`[WS] Client connected (${wsClients.size} total)`);

  // Send current state on connect
  ws.send(JSON.stringify({ type: 'init', tanks: stmts.getAllTanks.all(), alerts: stmts.getActiveAlerts.all() }));

  ws.on('close', () => wsClients.delete(ws));
  ws.on('error', () => wsClients.delete(ws));
});

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wsClients.forEach(client => {
    if (client.readyState === 1) client.send(data);
  });
}

// Expose broadcast for routes to use
app.locals.broadcast = broadcast;

// ═══════════════════════════════════════════════
// LIVE SIMULATION — subtle tank drift every 30s
// (mimics IoT sensor updates in production)
// ═══════════════════════════════════════════════
setInterval(() => {
  const tanks = stmts.getAllTanks.all();
  // Pick 1–3 random storage tanks and drift their volume slightly
  const storageTanks = tanks.filter(t => t.type === 'storage');
  const picks = storageTanks.sort(() => Math.random() - 0.5).slice(0, 2);
  picks.forEach(t => {
    const drift = Math.floor(Math.random() * 40 - 10); // -10 to +30 bbl
    const newVol = Math.max(0, Math.min(t.cap, t.vol + drift));
    stmts.updateTankVol.run(newVol, t.temp + (Math.random() * 0.4 - 0.2), t.id);
  });

  // Auto-generate alerts for tanks below threshold
  const updatedTanks = stmts.getAllTanks.all();
  updatedTanks.forEach(t => {
    if (t.type !== 'storage') return;
    const pct = (t.vol / t.cap) * 100;
    const activeAlerts = stmts.getActiveAlerts.all().map(a => a.tank_id);
    if (pct <= t.crit_thresh && !activeAlerts.includes(t.id)) {
      const alert = { type: 'crit', icon: '🔴', title: `${t.id} ${t.product} ${t.grade} — CRITICAL`, detail: `Level at ${Math.round(pct)}% (${t.vol} bbl / ${t.cap} bbl). Below ${t.crit_thresh}% critical threshold.`, tank_id: t.id, loc: t.loc };
      stmts.insertAlert.run(alert);
    }
  });

  // Advance blend job progress
  const jobs = stmts.getBlendJobs.all().filter(j => j.status === 'running');
  jobs.forEach(j => {
    const newProgress = Math.min(100, j.progress + Math.floor(Math.random() * 3));
    const status = newProgress >= 100 ? 'done' : 'running';
    stmts.updateBlendJob.run({ status, progress: newProgress, id: j.id });
  });

  // Broadcast updated state
  broadcast({ type: 'tick', tanks: stmts.getAllTanks.all(), alerts: stmts.getActiveAlerts.all(), blendJobs: stmts.getBlendJobs.all() });
}, 30_000);

// Error handler
app.use((err, req, res, _next) => {
  console.error('[ERROR]', err);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

server.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════════╗`);
  console.log(`  ║  BrineOps — Powered by TETRA         ║`);
  console.log(`  ║  http://localhost:${PORT}                 ║`);
  console.log(`  ║  Admin: admin@brineops.com            ║`);
  console.log(`  ║  Pass:  brineops2024                  ║`);
  console.log(`  ╚══════════════════════════════════════╝\n`);
});
