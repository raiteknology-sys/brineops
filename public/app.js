'use strict';
// ═══════════════════════════════════════════════
// BrineOps — Powered by TETRA · Frontend JS
// All data fetched from REST API. Real-time via WebSocket.
// ═══════════════════════════════════════════════

let ALL_TANKS   = [];
let ALL_ORDERS  = [];
let ALL_ALERTS  = [];
let ALL_BLEND_JOBS = [];
let ALL_PRODUCTS = [];
let currentUser = null;
let tankFilters = { AQ: 'all', PQ: 'all', MQ: 'all' };
let _logTankId  = null;
let toastTimer;
let ws;

// ═══════════════════════════════════════════════
// API HELPERS
// ═══════════════════════════════════════════════
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...opts });
  if (res.status === 401) { showLogin(); return null; }
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || res.statusText); }
  return res.json();
}

// ═══════════════════════════════════════════════
// AUTH
// ═══════════════════════════════════════════════
async function checkAuth() {
  const user = await api('/api/auth/me');
  if (user) { currentUser = user; hideLogin(); await loadAll(); connectWS(); }
  else { showLogin(); }
}

function showLogin() { document.getElementById('loginOverlay').classList.remove('hidden'); }
function hideLogin() {
  document.getElementById('loginOverlay').classList.add('hidden');
  if (currentUser) {
    document.getElementById('userPill').textContent = `👤 ${currentUser.name}`;
  }
}

async function doLogin() {
  const email    = document.getElementById('li-email').value.trim();
  const password = document.getElementById('li-pass').value;
  const errEl    = document.getElementById('li-err');
  const btn      = document.getElementById('li-btn');
  errEl.style.display = 'none';
  btn.textContent = 'Signing in…';
  btn.disabled = true;
  try {
    const user = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (user) { currentUser = user; hideLogin(); await loadAll(); connectWS(); }
  } catch (e) {
    errEl.textContent = e.message || 'Invalid credentials';
    errEl.style.display = 'block';
  }
  btn.textContent = 'Sign In →';
  btn.disabled = false;
}

async function doLogout() {
  await api('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  if (ws) ws.close();
  showLogin();
}

document.getElementById('li-pass').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

// ═══════════════════════════════════════════════
// WEBSOCKET — real-time updates
// ═══════════════════════════════════════════════
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen  = () => console.log('[WS] Connected');
  ws.onclose = () => setTimeout(connectWS, 5000); // auto-reconnect
  ws.onerror = () => {};
  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'init' || msg.type === 'tick') {
      ALL_TANKS = msg.tanks || ALL_TANKS;
      ALL_ALERTS = msg.alerts || ALL_ALERTS;
      if (msg.blendJobs) ALL_BLEND_JOBS = msg.blendJobs;
      refreshLiveData();
    } else if (msg.type === 'tankUpdate') {
      const idx = ALL_TANKS.findIndex(t => t.id === msg.tank.id);
      if (idx >= 0) ALL_TANKS[idx] = msg.tank; else ALL_TANKS.push(msg.tank);
      refreshLiveData();
    } else if (msg.type === 'orderCreated' || msg.type === 'orderUpdated') {
      loadOrders();
    } else if (msg.type === 'alertCreated' || msg.type === 'alertResolved' || msg.type === 'alertAcknowledged') {
      loadAlerts();
    }
  };
}

// ═══════════════════════════════════════════════
// DATA LOADING
// ═══════════════════════════════════════════════
async function loadAll() {
  await Promise.all([loadTanks(), loadOrders(), loadAlerts(), loadBlendJobs(), loadProducts()]);
  renderAll();
}

async function loadTanks()     { const d = await api('/api/tanks');      if (d) ALL_TANKS = d; }
async function loadOrders()    { const d = await api('/api/orders');     if (d) ALL_ORDERS = d; }
async function loadAlerts()    { const d = await api('/api/alerts?all=1'); if (d) ALL_ALERTS = d; }
async function loadBlendJobs() { const d = await api('/api/blend/jobs'); if (d) ALL_BLEND_JOBS = d; }
async function loadProducts()  { const d = await api('/api/portal/products'); if (d) ALL_PRODUCTS = d; }

// ═══════════════════════════════════════════════
// RENDER ALL
// ═══════════════════════════════════════════════
function renderAll() {
  updateBadges();
  renderDashboard();
  renderTankFarm();
  renderAlerts();
  renderBlendJobs();
  renderOrders();
  renderProductCatalogs();
  renderThresholds();
  renderClients();
  renderAnalytics();
}

function refreshLiveData() {
  updateBadges();
  // Only re-render currently visible page to avoid flicker
  const activePage = document.querySelector('.page.active');
  if (!activePage) return;
  const id = activePage.id.replace('page-', '');
  if (id === 'dashboard') renderDashboard();
  else if (id === 'tanks') renderTankFarm();
  else if (id === 'alerts') renderAlerts();
  else if (id === 'blend') renderBlendJobs();
}

// ═══════════════════════════════════════════════
// BADGES & TICKER
// ═══════════════════════════════════════════════
function updateBadges() {
  const active = ALL_ALERTS.filter(a => !a.resolved);
  const crits  = active.filter(a => a.type === 'crit').length;
  const warns  = active.filter(a => a.type === 'warn').length;
  const openOrders = ALL_ORDERS.filter(o => o.status !== 'delivered').length;
  const running = ALL_BLEND_JOBS.filter(j => j.status === 'running').length;
  const totalRev = ALL_ORDERS.reduce((s, o) => s + (o.val || 0), 0);

  setEl('cnt-alerts', crits + warns || '0');
  setEl('cnt-orders', openOrders || '0');
  setEl('cnt-alertbadge', active.length || '0');
  setEl('sb-alert-badge', `${active.length} alerts`);
  setEl('sb-orders-badge', `${openOrders} open`);
  setEl('sb-alerts-badge2', active.length);
  setEl('tickerRev', `MTD $${fmt(totalRev)}`);
  setEl('sideRevenue', `$${fmt(totalRev)}`);
  setEl('sideRevSub', `${openOrders} open orders`);
  setEl('tk-blends', `${running} running`);
  setEl('tk-crits', `${crits} critical`);
  setEl('tk-orders', `${openOrders} awaiting`);
}

// ═══════════════════════════════════════════════
// DASHBOARD
// ═══════════════════════════════════════════════
function renderDashboard() {
  const orders   = ALL_ORDERS;
  const totalRev = orders.reduce((s, o) => s + (o.val || 0), 0);
  const openOrd  = orders.filter(o => o.status !== 'delivered');
  const pipeline = openOrd.reduce((s, o) => s + (o.val || 0), 0);
  const delivered = orders.filter(o => o.status === 'delivered');
  const totalBbls = delivered.reduce((s, o) => s + (o.vol || 0), 0);
  const totalVol  = ALL_TANKS.filter(t => t.type === 'storage').reduce((s, t) => s + t.vol, 0);

  setEl('dash-revenue', `$${fmt(totalRev)}`);
  setEl('dash-bbls', `${totalBbls.toLocaleString()}<span class="ku">bbl</span>`);
  setEl('dash-deliveries', `${delivered.length} deliveries completed`);
  setEl('dash-inventory', `${(totalVol / 1000).toFixed(1)}<span class="ku">K bbl</span>`);
  setEl('dash-openorders', openOrd.length);
  setEl('dash-pipeline', `$${fmt(pipeline)} pipeline value`);

  const crits = ALL_TANKS.filter(t => t.type === 'storage' && pct(t) <= t.crit_thresh).length;
  const warns = ALL_TANKS.filter(t => t.type === 'storage' && pct(t) > t.crit_thresh && pct(t) <= t.warn_thresh).length;
  setEl('dash-crit-badge', `${crits} critical`);
  setEl('dash-warn-badge', `${warns} low`);

  // Location summary strip
  const strip = document.getElementById('dashLocSummary');
  if (strip) strip.innerHTML = ['AQ', 'PQ', 'MQ'].map(loc => {
    const locFull = { AQ: 'Aquifer Point', PQ: 'Permian Quarter', MQ: 'Midland Quay' }[loc];
    const st = ALL_TANKS.filter(t => t.loc === loc && t.type === 'storage');
    const vol = st.reduce((s, t) => s + t.vol, 0);
    const lc = st.filter(t => pct(t) <= t.crit_thresh).length;
    const lw = st.filter(t => pct(t) > t.crit_thresh && pct(t) <= t.warn_thresh).length;
    const mx = ALL_TANKS.filter(t => t.loc === loc && t.type === 'mixing').length;
    return `<div class="loc-sum-card ${loc.toLowerCase()}">
      <div class="loc-label">${loc}</div><div class="loc-desc">${locFull}</div>
      <div class="loc-sum-grid">
        <div class="lsg-item"><div class="v">${vol.toLocaleString()}</div><div class="l">bbl total</div></div>
        <div class="lsg-item"><div class="v" style="${lc > 0 ? 'color:var(--red)' : 'color:var(--green)'}">${lc}</div><div class="l">critical</div></div>
        <div class="lsg-item"><div class="v" style="${lw > 0 ? 'color:var(--amber)' : 'color:var(--green)'}">${lw}</div><div class="l">low</div></div>
      </div>
      <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
        ${lc > 0 ? `<span class="badge br">${lc} critical</span>` : ''}
        ${lw > 0 ? `<span class="badge by">${lw} low</span>` : ''}
        ${lc === 0 && lw === 0 ? '<span class="badge bg">All OK</span>' : ''}
        <span class="badge bmix">${mx} mixing</span>
      </div></div>`;
  }).join('');

  // Tank mini-grid (first 16 storage)
  const grid = document.getElementById('dashTankGrid');
  if (grid) {
    const show = ALL_TANKS.filter(t => t.type === 'storage').slice(0, 16);
    grid.innerHTML = show.map(makeTankCard).join('');
  }

  // Alert mini-feed
  const alertsEl = document.getElementById('dashAlerts');
  if (alertsEl) {
    const active = ALL_ALERTS.filter(a => !a.resolved).slice(0, 4);
    alertsEl.innerHTML = active.length ? active.map(a => `
      <div style="display:flex;gap:8px;padding:8px 0;border-bottom:1px solid #e8eef5">
        <span style="font-size:12px">${a.icon}</span>
        <div>
          <div class="text-xs" style="color:#0d2240">${a.title.replace(' — CRITICAL', '').replace(' — LOW', '')}</div>
          <div class="text-xs text-muted">${(a.detail || '').substring(0, 70)}…</div>
        </div>
      </div>`).join('') : '<div class="text-xs text-muted" style="padding:8px 0">✓ No active alerts</div>';
  }

  // Recent orders table
  const tbody = document.getElementById('dashOrdersBody');
  if (tbody) tbody.innerHTML = ALL_ORDERS.slice(0, 5).map(o => orderRow(o, false)).join('');
}

// ═══════════════════════════════════════════════
// TANK FARM
// ═══════════════════════════════════════════════
function renderTankFarm() {
  const storage = ALL_TANKS.filter(t => t.type === 'storage');
  const crits = storage.filter(t => pct(t) <= t.crit_thresh).length;
  const totalVol = storage.reduce((s, t) => s + t.vol, 0);
  const totalCap = storage.reduce((s, t) => s + t.cap, 0);
  setEl('tf-util', `${Math.round(totalVol / totalCap * 100 || 0)}<span class="ku">%</span>`);
  setEl('tf-crits', crits);
  renderLocGrids();
  renderLocStats();
}

function renderLocGrids() {
  ['AQ', 'PQ', 'MQ'].forEach(loc => {
    renderLocGrid(loc);
    const mixing = ALL_TANKS.filter(t => t.loc === loc && t.type === 'mixing');
    setEl('mixGrid-' + loc, mixing.map(makeTankCard).join(''));
  });
}

function renderLocGrid(loc) {
  const q = (document.getElementById('tankSearch-' + loc) || { value: '' }).value.toLowerCase();
  const f = tankFilters[loc];
  const storage = ALL_TANKS.filter(t => t.loc === loc && t.type === 'storage').filter(t => {
    const st = tankStatus(t);
    return (f === 'all' || st === f) && (!q || t.id.toLowerCase().includes(q) || t.product.toLowerCase().includes(q));
  });
  setEl('tankGrid-' + loc, storage.map(makeTankCard).join(''));
}

function renderLocStats() {
  ['AQ', 'PQ', 'MQ'].forEach(loc => {
    const storage = ALL_TANKS.filter(t => t.loc === loc && t.type === 'storage');
    const vol = storage.reduce((s, t) => s + t.vol, 0);
    const cap = storage.reduce((s, t) => s + t.cap, 0);
    const lc = storage.filter(t => pct(t) <= t.crit_thresh).length;
    const lw = storage.filter(t => pct(t) > t.crit_thresh && pct(t) <= t.warn_thresh).length;
    setEl('loc-stats-' + loc, `
      <div class="loc-stat"><div class="v">${vol.toLocaleString()}</div><div class="l">bbl stored</div></div>
      <div class="loc-stat"><div class="v">${Math.round(vol / cap * 100 || 0)}%</div><div class="l">utilization</div></div>
      <div class="loc-stat"><div class="v" style="${lc > 0 ? 'color:var(--red)' : 'color:var(--green)'}">${lc}</div><div class="l">critical</div></div>
      <div class="loc-stat"><div class="v" style="${lw > 0 ? 'color:var(--amber)' : 'color:var(--green)'}">${lw}</div><div class="l">low</div></div>`);
  });
}

function setTankFilter(f, el, loc) {
  tankFilters[loc] = f;
  el.closest('.ch').querySelectorAll('.tc-filter').forEach(x => x.classList.remove('active'));
  el.classList.add('active');
  renderLocGrid(loc);
}
function filterTanks(loc) { renderLocGrid(loc); }

let activeLoc = 'AQ';
function switchLocTab(loc) {
  activeLoc = loc;
  ['AQ', 'PQ', 'MQ'].forEach(l => {
    document.getElementById('loc-panel-' + l).style.display = l === loc ? 'block' : 'none';
    const tab = document.getElementById('ltab-' + l);
    tab.className = 'loc-tab';
    if (l === loc) tab.classList.add('active-' + l.toLowerCase());
  });
}

// ═══════════════════════════════════════════════
// TANK CARD RENDERING
// ═══════════════════════════════════════════════
function tankStatus(t) {
  if (t.type === 'mixing') return 'mix';
  const p = pct(t);
  if (p <= t.crit_thresh) return 'crit';
  if (p <= t.warn_thresh) return 'warn';
  return 'ok';
}
function pct(t) { return t.cap > 0 ? (t.vol / t.cap) * 100 : 0; }
function tankFillClass(st) { return { crit: 'fg-crit', warn: 'fg-warn', ok: 'fg-ok', mix: 'fg-mix' }[st] || 'fg-ok'; }
function tankDotClass(st)  { return { crit: 's-crit', warn: 's-warn', ok: 's-ok', mix: 's-mix' }[st] || 's-ok'; }

function makeTankCard(t) {
  const p = Math.round(pct(t));
  const st = tankStatus(t);
  const isMix = t.type === 'mixing';
  return `<div class="tcard ${isMix ? 'mix-tank' : st}" onclick="openTankDetail('${t.id}')">
    <div class="tstatus ${tankDotClass(st)}"></div>
    <div class="tid">${t.id}</div>
    <div class="tproduct">${t.product} ${t.grade}</div>
    <div class="tgauge"><div class="tgauge-fill ${tankFillClass(st)}" style="width:${Math.min(100,p)}%"></div></div>
    <div class="tpct">${p}%</div>
    <div class="tvol">${t.vol.toLocaleString()} / ${t.cap.toLocaleString()} bbl</div>
    ${isMix ? '<div style="font-family:var(--M);font-size:8px;color:#8b2fc9;margin-top:3px;letter-spacing:.5px">MIXING</div>' : ''}
  </div>`;
}

function openTankDetail(id) {
  const t = ALL_TANKS.find(x => x.id === id);
  if (!t) return;
  const p = Math.round(pct(t));
  const st = tankStatus(t);
  const isMix = t.type === 'mixing';
  const stBadge = isMix ? '<span class="badge bmix">Mixing Tank</span>' : { ok: '<span class="badge bg">OK</span>', warn: '<span class="badge by">Low</span>', crit: '<span class="badge br">Critical</span>' }[st] || '';
  const fillCls = isMix ? 'fg-mix' : tankFillClass(st);
  const locColor = { AQ: 'var(--aq)', PQ: 'var(--pq)', MQ: 'var(--mq)' }[t.loc] || 'var(--citron)';
  const locFull  = { AQ: 'Aquifer Point', PQ: 'Permian Quarter', MQ: 'Midland Quay' }[t.loc] || '';
  const estVal   = t.vol * (parseFloat(t.grade) || 10) * 4;
  setEl('tankDetailInner', `
    <div class="modal-title" style="color:${locColor}">${t.id} · ${t.loc}</div>
    <div class="td-header">
      <div><div class="td-id">${t.id}</div><div class="td-product">${t.product} · ${t.grade}</div><div style="margin-top:6px">${stBadge}</div></div>
      <div class="td-gauge-wrap">
        <div class="tgauge" style="height:8px"><div class="tgauge-fill ${fillCls}" style="width:${Math.min(100,p)}%"></div></div>
        <div style="margin-top:6px;text-align:right"><div class="td-pct">${p}%</div><div class="td-vol">${t.vol.toLocaleString()} / ${t.cap.toLocaleString()} bbl</div></div>
      </div>
    </div>
    <div class="specs-grid">
      <div class="spec"><div class="spec-v">${t.grade}</div><div class="spec-l">Density</div></div>
      <div class="spec"><div class="spec-v">${t.temp}°F</div><div class="spec-l">Temperature</div></div>
      <div class="spec"><div class="spec-v">${t.last_test || '—'}</div><div class="spec-l">Last Test</div></div>
      <div class="spec"><div class="spec-v">${(t.cap - t.vol).toLocaleString()}</div><div class="spec-l">Headroom bbl</div></div>
      <div class="spec"><div class="spec-v">${t.warn_thresh}%</div><div class="spec-l">Warn Thresh</div></div>
      <div class="spec"><div class="spec-v">${t.crit_thresh}%</div><div class="spec-l">Crit Thresh</div></div>
    </div>
    <div class="result-panel">
      <div class="rr"><span class="rl">Est. market value</span><span class="rv g">$${estVal.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></div>
      <div class="rr"><span class="rl">Sellable volume</span><span class="rv mono">${t.vol.toLocaleString()} bbl</span></div>
      <div class="rr"><span class="rl">Tank type</span><span class="rv">${isMix ? 'Mixing / Blend' : 'Storage'}</span></div>
      <div class="rr"><span class="rl">Location</span><span class="rv" style="color:${locColor}">${t.loc} — ${locFull}</span></div>
    </div>`);
  openModal('tankdetail');
}

// ═══════════════════════════════════════════════
// ALERTS
// ═══════════════════════════════════════════════
function renderAlerts() {
  const active = ALL_ALERTS.filter(a => !a.resolved);
  setEl('al-total', active.length);
  setEl('al-crits', active.filter(a => a.type === 'crit').length);
  setEl('al-warns', active.filter(a => a.type === 'warn').length);

  const feed = document.getElementById('alertFeed');
  if (feed) feed.innerHTML = active.length ? active.map(a => `
    <div class="alert-item ${a.type}" data-alert-id="${a.id}">
      <div class="ai-icon">${a.icon}</div>
      <div class="ai-body">
        <div class="ai-title">${a.title}</div>
        <div class="ai-detail">${a.detail || ''}</div>
        <div class="ai-time">${timeAgo(a.created_at)}</div>
        <div class="ai-actions">
          <button class="btn sm" onclick="contactSupplier(${a.id})">Contact Supplier</button>
          <button class="btn sm" onclick="ackAlert(${a.id},this)">Acknowledge</button>
          <button class="btn sm danger" onclick="resolveAlert(${a.id},this)">Resolve</button>
        </div>
      </div>
    </div>`).join('') : '<div class="text-xs text-muted" style="padding:12px 0;text-align:center">✓ No active alerts</div>';

  const hist = document.getElementById('alertHistoryBody');
  if (hist) hist.innerHTML = ALL_ALERTS.slice(0, 20).map(a => {
    const locCls = { AQ:'bb', PQ:'by', MQ:'bmix' }[a.loc] || 'bm';
    const typeCls = { crit:'br', warn:'by', info:'bb', ok:'bg' }[a.type] || 'bm';
    return `<tr>
      <td class="mono text-muted">${fmtTime(a.created_at)}</td>
      <td>${a.loc ? `<span class="badge ${locCls}">${a.loc}</span>` : '—'}</td>
      <td><span class="badge ${typeCls}">${a.type}</span></td>
      <td class="gold">${a.tank_id || '—'}</td>
      <td class="text-xs text-muted">${(a.detail || '').substring(0, 60)}</td>
      <td class="text-xs" style="color:${a.resolved ? 'var(--green)' : '#7a96ae'}">${a.resolved ? 'Resolved' : a.acknowledged ? 'Acked' : 'Open'}</td>
    </tr>`;
  }).join('');
}

async function ackAlert(id, btn) {
  await api(`/api/alerts/${id}/acknowledge`, { method: 'POST' });
  if (btn) btn.closest('.alert-item').style.opacity = '.4';
  await loadAlerts(); renderAlerts(); updateBadges();
}
async function resolveAlert(id, btn) {
  await api(`/api/alerts/${id}/resolve`, { method: 'POST' });
  if (btn) btn.closest('.alert-item').remove();
  await loadAlerts(); renderAlerts(); updateBadges();
  showToast('✓', 'Alert resolved');
}
async function ackAllAlerts() {
  const active = ALL_ALERTS.filter(a => !a.resolved && !a.acknowledged);
  await Promise.all(active.map(a => api(`/api/alerts/${a.id}/acknowledge`, { method: 'POST' })));
  await loadAlerts(); renderAlerts(); updateBadges();
  showToast('✓', 'All non-critical alerts acknowledged');
}
function contactSupplier(id) { showToast('📞', 'Supplier contacted for reorder'); }

// ═══════════════════════════════════════════════
// BLEND JOBS
// ═══════════════════════════════════════════════
function renderBlendJobs() {
  const el = document.getElementById('blendJobList');
  if (!el) return;
  if (!ALL_BLEND_JOBS.length) { el.innerHTML = '<div class="text-xs text-muted">No active blend jobs</div>'; return; }
  el.innerHTML = ALL_BLEND_JOBS.slice(0, 6).map(j => {
    const done = j.status === 'done';
    const prog = j.progress || 0;
    const fillCls = done ? 'fg-ok' : prog > 60 ? 'fg-warn' : 'fg-blue';
    return `<div style="padding:8px 0;border-bottom:1px solid #d0dce8">
      <div class="flex justify-between items-center">
        <strong class="text-xs" style="color:#0d2240">${j.job_ref} · ${j.target_density} ppg · ${j.loc}-${j.mix_tank}</strong>
        ${done ? '<span class="badge bg">Done</span>' : `<span class="mono text-xs text-gold">${prog}%</span>`}
      </div>
      <div class="tgauge mt8"><div class="tgauge-fill ${fillCls}" style="width:${prog}%"></div></div>
      <div class="text-xs text-muted mt8">${j.target_vol} bbl ${j.linked_order ? '· ' + j.linked_order : ''} ${done ? '· ✓ Ready to ship' : `· Progress: ${prog}%`}</div>
    </div>`;
  }).join('');
}

// ═══════════════════════════════════════════════
// BLEND CALC
// ═══════════════════════════════════════════════
function calcBlend() {
  const target = parseFloat(document.getElementById('blendTarget').value) || 12.5;
  const vol    = parseFloat(document.getElementById('blendVol').value) || 500;
  const sources = [];
  for (let i = 1; i <= 5; i++) {
    if (document.getElementById('bc' + i).checked)
      sources.push({ i, d: parseFloat(document.getElementById('bd' + i).value) || 9, prices: [28, 48, 58, 290, 740][i - 1], label: ['NaCl', 'CaCl₂ 11.2', 'CaCl₂ 11.6', 'CaBr₂', 'ZnBr₂'][i - 1] });
  }
  const set = (id, val, cls = '') => { const el = document.getElementById(id); if (el) { el.textContent = val; if (cls) el.className = 'rv ' + cls; } };
  if (sources.length < 2) { set('bFeasible', 'Select 2 sources', 'r'); ['bV1','bV2','bDens','bCost','bSale','bMargin','bProfit'].forEach(id => set(id, '—')); return; }
  let best = null;
  for (let a = 0; a < sources.length; a++) for (let b = a + 1; b < sources.length; b++) {
    const lo = Math.min(sources[a].d, sources[b].d), hi = Math.max(sources[a].d, sources[b].d);
    if (target >= lo && target <= hi) { best = [sources[a], sources[b]]; break; }
    if (!best && Math.abs((sources[a].d + sources[b].d) / 2 - target) < 5) best = [sources[a], sources[b]];
  }
  if (!best) best = [sources[0], sources[1]];
  const [s1, s2] = best;
  const lo = s1.d < s2.d ? s1 : s2, hi = s1.d < s2.d ? s2 : s1;
  let v1, v2;
  if (Math.abs(hi.d - lo.d) < 0.01) { v1 = vol / 2; v2 = vol / 2; }
  else { const ratio = (target - lo.d) / (hi.d - lo.d); v2 = ratio * vol; v1 = vol - v2; }
  if (v1 < 0 || v2 < 0) { set('bFeasible', 'Out of range', 'r'); return; }
  const achieved = (v1 * lo.d + v2 * hi.d) / vol;
  const cost = v1 * lo.prices + v2 * hi.prices;
  const pricePerBbl = target * 4.8 + 2;
  const saleTotal = vol * pricePerBbl;
  const margin = (saleTotal - cost) / saleTotal * 100;
  set('bFeasible', 'Yes ✓', 'g');
  set('bV1', `${v1.toFixed(0)} bbl ${lo.label}`);
  set('bV2', `${v2.toFixed(0)} bbl ${hi.label}`);
  set('bDens', achieved.toFixed(2) + ' ppg', 'gold');
  set('bCost', '$' + cost.toLocaleString(undefined, { maximumFractionDigits: 0 }));
  set('bSale', '$' + saleTotal.toLocaleString(undefined, { maximumFractionDigits: 0 }), 'g');
  set('bMargin', margin.toFixed(1) + '%', margin > 40 ? 'g' : 'gold');
  set('bProfit', '$' + (saleTotal - cost).toLocaleString(undefined, { maximumFractionDigits: 0 }), 'g');
}

function quickBlendCalc() {
  const d = parseFloat(document.getElementById('quickDensity').value);
  setEl('quickDensVal', d.toFixed(1));
  setEl('qbPrice', '$' + Math.round(d * 4.8 + 2) + '/bbl');
  setEl('qbFeasible', d >= 8.33 && d <= 19.2 ? 'Yes ✓' : 'Check sources');
}

function copyBlendRecipe() {
  const d = document.getElementById('bDens').textContent;
  const v = document.getElementById('blendVol').value;
  navigator.clipboard.writeText(`Blend: ${d} · ${v} bbl\nSource 1: ${document.getElementById('bV1').textContent}\nSource 2: ${document.getElementById('bV2').textContent}`).catch(() => {});
  showToast('📋', 'Blend recipe copied to clipboard');
}

// ═══════════════════════════════════════════════
// ORDERS TABLE
// ═══════════════════════════════════════════════
function renderOrdersTable() {
  const filter = (document.getElementById('orderFilter') || { value: 'all' }).value;
  const filtered = filter === 'all' ? ALL_ORDERS : ALL_ORDERS.filter(o => o.status === filter);
  const body = document.getElementById('fullOrdersBody');
  if (body) body.innerHTML = filtered.map(o => orderRow(o, true)).join('');

  const stats = {
    open: ALL_ORDERS.filter(o => o.status !== 'delivered').length,
    pipeline: ALL_ORDERS.filter(o => o.status !== 'delivered').reduce((s, o) => s + (o.val || 0), 0),
    delivered: ALL_ORDERS.filter(o => o.status === 'delivered').length,
    revenue: ALL_ORDERS.reduce((s, o) => s + (o.val || 0), 0)
  };
  setEl('ord-open', stats.open);
  setEl('ord-pipeline', '$' + fmt(stats.pipeline));
  setEl('ord-delivered', stats.delivered);
  setEl('ord-revenue', '$' + fmt(stats.revenue));
}

function renderOrders() { renderOrdersTable(); }

const STATUS_MAP = {
  approved: { cls: 'bg', lbl: 'Approved' }, transit: { cls: 'bb', lbl: 'En Route' },
  delivered: { cls: 'bm', lbl: 'Delivered' }, blending: { cls: 'by', lbl: 'Blending' }, quote: { cls: 'bc', lbl: 'Quote' }
};

function orderRow(o, full = false) {
  const s = STATUS_MAP[o.status] || { cls: 'bm', lbl: o.status };
  return `<tr>
    <td class="gold">${o.id}</td>
    ${full ? `<td class="text-xs text-muted">${(o.date || '').substring(5)}</td>` : ''}
    <td><strong style="color:#0d2240">${o.client}</strong></td>
    <td>${o.product}</td>
    ${full ? `<td class="mono">${o.density || '—'} ppg</td>` : ''}
    <td class="mono">${(o.vol || 0).toLocaleString()} bbl</td>
    <td class="green">$${(o.val || 0).toLocaleString()}</td>
    <td><span class="badge ${s.cls}">${s.lbl}</span></td>
    <td>${o.delivery || '—'}</td>
    <td>
      ${full ? `<select class="fi" style="width:110px;padding:3px 6px;font-size:10px" onchange="updateOrderStatus('${o.id}',this.value)">
        <option value="">— Update —</option>
        <option value="quote">Quote</option><option value="approved">Approved</option>
        <option value="blending">Blending</option><option value="transit">En Route</option><option value="delivered">Delivered</option>
      </select>` : `<span class="ca" onclick="showToast('📋','${o.id}')">View</span>`}
    </td>
  </tr>`;
}

async function updateOrderStatus(id, status) {
  if (!status) return;
  try {
    await api(`/api/orders/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
    await loadOrders(); renderOrders(); updateBadges();
    showToast('✓', `Order ${id} → ${STATUS_MAP[status]?.lbl || status}`);
  } catch (e) { showToast('⚠', e.message); }
}

// ═══════════════════════════════════════════════
// PRODUCT CATALOGS
// ═══════════════════════════════════════════════
function renderProductCatalogs() {
  const adminCards = ALL_PRODUCTS.map(p => productCard(p, false)).join('');
  const custCards  = ALL_PRODUCTS.map(p => productCard(p, true)).join('');
  const portalCards = ALL_PRODUCTS.map(p => productCard(p, false)).join('');
  ['productCatalog', 'adminCatalog'].forEach(id => setEl(id, adminCards));
  setEl('customerCatalog', custCards);

  // Portal orders table
  const portOrders = ALL_ORDERS.filter(o => o.source === 'portal').slice(0, 10);
  setEl('portalOrdersBody', portOrders.map(o => `
    <tr><td class="gold">${o.id}</td><td>${o.contact || '—'}</td><td>${o.client}</td>
    <td>${o.product}</td><td>${(o.vol || 0).toLocaleString()} bbl</td>
    <td class="green">$${(o.val || 0).toLocaleString()}</td>
    <td class="text-xs text-muted">${timeAgo(o.created_at)}</td>
    <td><span class="badge ${(STATUS_MAP[o.status] || {}).cls || 'bm'}">${(STATUS_MAP[o.status] || {}).lbl || o.status}</span></td></tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:#7a96ae">No portal orders yet</td></tr>');
}

function productCard(p, customer) {
  return `<div class="pcard ${p.featured ? 'featured' : ''}" ${customer ? `onclick="showToast('🛒','${p.name} selected')"` : ''}>
    ${p.featured ? '<div class="pc-badge"><span class="badge by">Popular</span></div>' : ''}
    <div class="pc-density">${p.density}<span class="pc-unit"> ppg</span></div>
    <div class="pc-name">${p.name}</div>
    <div class="pc-desc">${p.description || ''}</div>
    <div class="pc-price">$${p.price}/bbl</div>
    <div class="pc-avail">${(p.avail_vol || 0).toLocaleString()} bbl available</div>
    ${customer ? `<button class="btn sm primary" style="width:100%;margin-top:10px">Order Now</button>` : ''}
  </div>`;
}

// ═══════════════════════════════════════════════
// THRESHOLDS
// ═══════════════════════════════════════════════
function renderThresholds() {
  ['AQ', 'PQ', 'MQ'].forEach(loc => {
    const tanks = ALL_TANKS.filter(t => t.loc === loc);
    const el = document.getElementById('thresh-inner-' + loc);
    if (!el) return;
    el.innerHTML = tanks.map(t => {
      const p = Math.round(pct(t));
      const st = tankStatus(t);
      const stCls = { crit: 'br', warn: 'by', mix: 'bmix', ok: 'bg' }[st] || 'bg';
      const stLbl = st === 'mix' ? 'MIX' : st.toUpperCase();
      return `<div class="thresh-row">
        <span class="tr-tid">${t.id}</span>
        <span class="tr-product">${t.product} ${t.grade}</span>
        <span class="tr-pct">${p}%</span>
        <input type="range" class="tr-slider range-inp" min="5" max="50" value="${t.warn_thresh}" data-tank="${t.id}" oninput="this.previousElementSibling.textContent=this.value+'%'">
        <span class="tr-status"><span class="badge ${stCls}">${stLbl}</span></span>
      </div>`;
    }).join('');
  });
}

async function saveThresholds() {
  const sliders = document.querySelectorAll('.tr-slider');
  const updates = [];
  sliders.forEach(s => {
    const tankId = s.dataset.tank;
    const warn = parseInt(s.value);
    const tank = ALL_TANKS.find(t => t.id === tankId);
    if (tank && warn !== tank.warn_thresh) updates.push(api(`/api/tanks/${tankId}`, { method: 'PUT', body: JSON.stringify({ ...tank, warn_thresh: warn }) }));
  });
  await Promise.all(updates);
  await loadTanks(); renderThresholds();
  showToast('✓', 'Thresholds saved');
}

// ═══════════════════════════════════════════════
// ANALYTICS
// ═══════════════════════════════════════════════
async function renderAnalytics() {
  const d = await api('/api/analytics/summary');
  if (!d) return;
  setEl('an-ytd', '$' + fmt(d.totalRevenue));
  const totalVol = ALL_ORDERS.reduce((s, o) => s + (o.vol || 0), 0);
  setEl('an-avgbbl', '$' + (totalVol > 0 ? (d.totalRevenue / totalVol).toFixed(1) : '—'));
  setEl('an-clients', d.operators?.length || '—');
  setEl('an-byProduct', (d.byProduct || []).map(p => `<tr>
    <td>${p.product}</td><td class="mono">${(p.vol || 0).toLocaleString()}</td>
    <td class="green">$${(p.revenue || 0).toLocaleString()}</td>
    <td><div class="tgauge" style="width:80px"><div class="tgauge-fill fg-ok" style="width:${Math.min(100, (p.revenue / (d.totalRevenue || 1)) * 100)}%"></div></div></td>
  </tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#7a96ae">No data</td></tr>');
  setEl('an-byClient', (d.byClient || []).slice(0, 6).map(c => `<tr>
    <td>${c.client}</td><td class="green">$${(c.revenue || 0).toLocaleString()}</td><td class="mono text-xs">${c.count}</td>
  </tr>`).join('') || '<tr><td colspan="3" style="text-align:center;color:#7a96ae">No data</td></tr>');
}

// ═══════════════════════════════════════════════
// CLIENTS PAGE
// ═══════════════════════════════════════════════
function renderClients() {
  const body = document.getElementById('clientsBody');
  if (!body) return;
  const clientOrders = {};
  ALL_ORDERS.forEach(o => {
    if (!clientOrders[o.client]) clientOrders[o.client] = { count: 0, spend: 0, last: o.date };
    clientOrders[o.client].count++;
    clientOrders[o.client].spend += o.val || 0;
    if (o.date > clientOrders[o.client].last) clientOrders[o.client].last = o.date;
  });
  const rows = Object.entries(clientOrders).sort((a, b) => b[1].spend - a[1].spend).map(([client, d]) => `<tr>
    <td class="white">${client}</td><td>${ALL_ORDERS.find(o => o.client === client)?.contact || '—'}</td>
    <td>${d.count}</td><td class="green">$${(d.spend || 0).toLocaleString()}</td>
    <td><span class="badge bg">Active</span></td><td>${timeAgo(d.last)}</td>
  </tr>`).join('');
  body.innerHTML = rows || '<tr><td colspan="6" style="text-align:center;color:#7a96ae">No clients yet</td></tr>';
}

// ═══════════════════════════════════════════════
// PORTAL
// ═══════════════════════════════════════════════
function switchPortalView(mode) {
  document.getElementById('portal-admin-view').style.display = mode === 'admin' ? 'block' : 'none';
  document.getElementById('portal-customer-view').style.display = mode === 'customer' ? 'block' : 'none';
  document.getElementById('vt-admin').classList.toggle('active', mode === 'admin');
  document.getElementById('vt-customer').classList.toggle('active', mode === 'customer');
}
function copyPortalLink() {
  navigator.clipboard.writeText('http://localhost:3000').catch(() => {});
  showToast('🔗', 'Portal link copied');
}

function updateCustSummary() {
  const vol  = parseFloat(document.getElementById('custVol').value);
  const ppb  = parseFloat(document.getElementById('custProduct').value) || 58;
  const panel = document.getElementById('custOrderSummary');
  if (!vol) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  setEl('custSumVol', vol.toLocaleString() + ' bbl');
  setEl('custSumPpb', '$' + ppb.toFixed(2));
  setEl('custSumTotal', '$' + (vol * ppb).toLocaleString());
}

async function custSubmitOrder() {
  const vol  = document.getElementById('custVol').value;
  const ppb  = parseFloat(document.getElementById('custProduct').value) || 58;
  const pad  = document.getElementById('custPad').value;
  const po   = document.getElementById('custPONumber').value;
  if (!vol) { showToast('⚠', 'Please enter a volume'); return; }
  const btn = document.getElementById('custSubmitBtn');
  btn.textContent = 'Submitting…'; btn.disabled = true;
  try {
    const products = ['NaCl 9.0 ppg', 'CaCl₂ 11.2 ppg', 'CaCl₂ 11.6 ppg', 'CaBr₂ 14.2 ppg'];
    const ppbMap = { '28': products[0], '48': products[1], '58': products[2], '290': products[3] };
    await api('/api/portal/orders', { method: 'POST', body: JSON.stringify({ client: 'Portal Order', product: ppbMap[String(ppb)] || 'Custom Product', vol, price_per_bbl: ppb, pad_location: pad, po_number: po, source: 'portal' }) });
    await loadOrders(); renderOrders(); updateBadges();
    showToast('✅', 'Order submitted! Confirmation within 30 minutes.');
  } catch (e) { showToast('⚠', e.message); }
  btn.textContent = 'Submit Order →'; btn.disabled = false;
}

// ═══════════════════════════════════════════════
// FORM SUBMISSIONS
// ═══════════════════════════════════════════════
function updateOrderSummary() {
  const vol   = parseFloat(document.getElementById('no-vol').value);
  const ppb   = parseFloat(document.getElementById('no-price').value) || parseFloat(document.getElementById('no-product').value) || 58;
  const panel = document.getElementById('orderSummaryPanel');
  if (!vol) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  setEl('os-vol', vol.toLocaleString() + ' bbl');
  setEl('os-ppb', '$' + ppb.toFixed(2));
  setEl('os-total', '$' + (vol * ppb).toLocaleString(undefined, { maximumFractionDigits: 0 }));
}

async function submitOrder() {
  const client = document.getElementById('no-client').value.trim();
  const vol    = document.getElementById('no-vol').value;
  const ppb    = document.getElementById('no-price').value || document.getElementById('no-product').value;
  const productEl = document.getElementById('no-product');
  const productLabels = { '28': 'NaCl 9.0 ppg', '48': 'CaCl₂ 11.2 ppg', '58': 'CaCl₂ 11.6 ppg', '290': 'CaBr₂ 14.2 ppg', '740': 'ZnBr₂ 19.2 ppg' };
  const product = productLabels[productEl.value] || 'Custom';
  if (!client || !vol) { showToast('⚠', 'Client and volume are required'); return; }
  try {
    await api('/api/orders', { method: 'POST', body: JSON.stringify({
      client, contact: document.getElementById('no-contact').value, loc: document.getElementById('no-loc').value,
      product, vol, price_per_bbl: ppb, delivery: document.getElementById('no-deliv').value,
      po_number: document.getElementById('no-po').value, pad_location: document.getElementById('no-pad').value
    }) });
    await loadOrders(); renderOrders(); updateBadges();
    closeModal('neworder');
    showToast('✅', 'Order created and added to pipeline');
  } catch (e) { showToast('⚠', e.message); }
}

async function submitBlendJob() {
  try {
    await api('/api/blend/jobs', { method: 'POST', body: JSON.stringify({
      loc: document.getElementById('bj-loc').value.substring(0, 2),
      mix_tank: document.getElementById('bj-mixtank').value,
      target_density: document.getElementById('bj-dens').value,
      target_vol: document.getElementById('bj-vol').value,
      linked_order: document.getElementById('bj-order').value,
      operator: document.getElementById('bj-op').value,
      notes: document.getElementById('bj-notes').value
    }) });
    await loadBlendJobs(); renderBlendJobs();
    closeModal('blendjob');
    showToast('▶', 'Blend job started — check Blend Lab for progress');
  } catch (e) { showToast('⚠', e.message); }
}

async function submitAddTank() {
  const id = document.getElementById('at-id').value.trim();
  const cap = document.getElementById('at-cap').value;
  if (!id || !cap) { showToast('⚠', 'Tank ID and capacity are required'); return; }
  try {
    await api('/api/tanks', { method: 'POST', body: JSON.stringify({
      id, loc: document.getElementById('at-loc').value,
      product: document.getElementById('at-product').value || 'Unknown',
      grade: document.getElementById('at-grade').value || '—',
      cap, vol: document.getElementById('at-vol').value || 0,
      type: document.getElementById('at-type').value,
      warn_thresh: document.getElementById('at-warn').value || 20
    }) });
    await loadTanks(); renderTankFarm(); renderDashboard();
    closeModal('addtank');
    showToast('✓', 'Tank registered and monitoring active');
  } catch (e) { showToast('⚠', e.message); }
}

// ═══════════════════════════════════════════════
// LOG MEASUREMENT
// ═══════════════════════════════════════════════
function openLogMeasurement() {
  const titleEl = document.querySelector('#tankDetailInner .modal-title');
  const tankId  = titleEl ? titleEl.textContent.split('·')[0].trim() : '';
  _logTankId = tankId;
  const t = ALL_TANKS.find(x => x.id === tankId);
  document.getElementById('lm-tankid').value = tankId;
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  document.getElementById('lm-datetime').value = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (t) {
    document.getElementById('lm-density').value = parseFloat(t.grade) || '';
    document.getElementById('lm-volume').value  = t.vol || '';
    document.getElementById('lm-temp').value    = t.temp || '';
    const sel = document.getElementById('lm-brinetype');
    const match = Array.from(sel.options).find(o => o.text.toLowerCase().startsWith(t.product.toLowerCase()));
    if (match) sel.value = match.value;
  }
  document.getElementById('lm-operator').value = '';
  document.getElementById('lm-notes').value    = '';
  closeModal('tankdetail');
  openModal('logmeasurement');
}

async function submitLogMeasurement() {
  const op      = document.getElementById('lm-operator').value.trim();
  const brine   = document.getElementById('lm-brinetype').value;
  const density = document.getElementById('lm-density').value;
  const volume  = document.getElementById('lm-volume').value;
  const temp    = document.getElementById('lm-temp').value;
  if (!op)      { showToast('⚠', 'Please enter the operator name'); return; }
  if (!brine)   { showToast('⚠', 'Please select a brine type'); return; }
  if (!density) { showToast('⚠', 'Please enter a valid density (ppg)'); return; }
  if (!volume)  { showToast('⚠', 'Please enter a valid volume (bbl)'); return; }
  if (!temp)    { showToast('⚠', 'Please enter a valid temperature (°F)'); return; }
  try {
    await api(`/api/tanks/${_logTankId}/measurement`, { method: 'POST', body: JSON.stringify({
      operator: op, brine_type: brine, density, volume, temp, notes: document.getElementById('lm-notes').value
    }) });
    await loadTanks(); renderTankFarm(); renderDashboard();
    closeModal('logmeasurement');
    showToast('✓', `Measurement logged — ${_logTankId} · ${op} · ${parseFloat(density).toFixed(2)} ppg · ${parseInt(volume).toLocaleString()} bbl`);
  } catch (e) { showToast('⚠', e.message); }
}

// ═══════════════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════════════
function showPage(id, topTabEl, sbEl, jumpToLoc) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const pg = document.getElementById('page-' + id);
  if (pg) pg.classList.add('active');
  if (topTabEl) { document.querySelectorAll('.top-tab').forEach(t => t.classList.remove('active')); topTabEl.classList.add('active'); }
  if (sbEl) { document.querySelectorAll('.sb-item').forEach(s => s.classList.remove('active')); sbEl.classList.add('active'); }
  if (id === 'tanks' && jumpToLoc) switchLocTab(jumpToLoc);
  if (id === 'analytics') renderAnalytics();
  if (id === 'thresholds') renderThresholds();
}

// ═══════════════════════════════════════════════
// MODALS
// ═══════════════════════════════════════════════
function openModal(id)        { document.getElementById('overlay-' + id).classList.add('open'); }
function closeModal(id)       { document.getElementById('overlay-' + id).classList.remove('open'); }
function maybeCloseModal(e, id) { closeModal(id); }

// ═══════════════════════════════════════════════
// TOAST
// ═══════════════════════════════════════════════
function showToast(icon, msg) {
  const t = document.getElementById('toast');
  document.getElementById('toast-icon').textContent = icon;
  document.getElementById('toast-msg').textContent  = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ═══════════════════════════════════════════════
// UTILITY
// ═══════════════════════════════════════════════
function setEl(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }
function fmt(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000)    return (n / 1000).toFixed(0) + 'K';
  return n.toFixed(0);
}
function timeAgo(dateStr) {
  if (!dateStr) return '—';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60000)   return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}
function fmtTime(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return isNaN(d) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ═══════════════════════════════════════════════
// BOOT
// ═══════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  calcBlend();
  quickBlendCalc();
  checkAuth();
});
