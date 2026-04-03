'use strict';
// ═══════════════════════════════════════════════
// ESG Operations — Frontend JS
// ═══════════════════════════════════════════════

let ALL_TANKS=[], ALL_ORDERS=[], ALL_ALERTS=[], ALL_BLEND_JOBS=[], ALL_PRODUCTS=[];
let ALL_JOBS=[], ALL_ASSETS=[], ALL_CLIENTS=[];
let currentUser=null, currentJobDetail=null, jobViewMode='grid';
let ws, toastTimer;

// ═══ API ═══
async function api(path, opts={}) {
  const res = await fetch(path, { credentials:'include', headers:{'Content-Type':'application/json'}, ...opts });
  if (res.status===401) { showLogin(); return null; }
  if (!res.ok) { const e = await res.json().catch(()=>({})); throw new Error(e.error||res.statusText); }
  return res.json();
}

// ═══ AUTH ═══
async function checkAuth() {
  const user = await api('/api/auth/me');
  if (user) { currentUser=user; hideLogin(); await loadAll(); connectWS(); }
  else showLogin();
}
function showLogin() { document.getElementById('loginOverlay').classList.remove('hidden'); }
function hideLogin() {
  document.getElementById('loginOverlay').classList.add('hidden');
  if (currentUser) document.getElementById('userPill').textContent = `👤 ${currentUser.name}`;
}
async function doLogin() {
  const email=document.getElementById('li-email').value.trim(), password=document.getElementById('li-pass').value;
  const errEl=document.getElementById('li-err'), btn=document.getElementById('li-btn');
  errEl.style.display='none'; btn.textContent='Signing in…'; btn.disabled=true;
  try { const user=await api('/api/auth/login',{method:'POST',body:JSON.stringify({email,password})}); if(user){currentUser=user;hideLogin();await loadAll();connectWS();} }
  catch(e) { errEl.textContent=e.message; errEl.style.display='block'; }
  btn.textContent='Sign In →'; btn.disabled=false;
}
async function doLogout() { await api('/api/auth/logout',{method:'POST'}); currentUser=null; if(ws)ws.close(); showLogin(); }
document.getElementById('li-pass').addEventListener('keydown', e=>{ if(e.key==='Enter') doLogin(); });

// ═══ WEBSOCKET ═══
function connectWS() {
  const proto = location.protocol==='https:'?'wss':'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onclose = ()=> setTimeout(connectWS, 5000);
  ws.onerror = ()=>{};
  ws.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type==='init'||msg.type==='tick') {
      ALL_TANKS=msg.tanks||ALL_TANKS; ALL_ALERTS=msg.alerts||ALL_ALERTS;
      if(msg.blendJobs) ALL_BLEND_JOBS=msg.blendJobs;
      refreshLive();
    }
  };
}

// ═══ DATA LOADING ═══
async function loadAll() {
  await Promise.all([loadTanks(),loadOrders(),loadAlerts(),loadBlendJobs(),loadProducts(),loadJobs(),loadAssets(),loadClients()]);
  renderAll();
}
async function loadTanks() { const d=await api('/api/tanks'); if(d) ALL_TANKS=d; }
async function loadOrders() { const d=await api('/api/orders'); if(d) ALL_ORDERS=d; }
async function loadAlerts() { const d=await api('/api/alerts?all=1'); if(d) ALL_ALERTS=d; }
async function loadBlendJobs() { const d=await api('/api/blend/jobs'); if(d) ALL_BLEND_JOBS=d; }
async function loadProducts() { const d=await api('/api/portal/products'); if(d) ALL_PRODUCTS=d; }
async function loadJobs() { const d=await api('/api/jobs'); if(d) ALL_JOBS=d; }
async function loadAssets() { const d=await api('/api/assets'); if(d) ALL_ASSETS=d; }
async function loadClients() { const d=await api('/api/clients'); if(d) ALL_CLIENTS=d; }

// ═══ RENDER ═══
function renderAll() { updateBadges(); renderDashboard(); renderJobsHub(); renderAssets(); renderTankFarm(); renderAlerts(); renderBlendJobs(); renderOrders(); renderProductCatalogs(); renderAnalytics(); }
function refreshLive() { updateBadges(); const p=document.querySelector('.page.active'); if(!p) return; const id=p.id.replace('page-','');
  if(id==='dashboard') renderDashboard(); else if(id==='tanks') renderTankFarm(); else if(id==='alerts') renderAlerts(); }

// ═══ NAVIGATION ═══
function showPage(name, topTab, sbItem, loc) {
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  const page = document.getElementById('page-'+name);
  if(page) page.classList.add('active');
  document.querySelectorAll('.top-tab').forEach(t=>t.classList.remove('active'));
  if(topTab) topTab.classList.add('active');
  else { const tt=document.getElementById('ttab-'+name); if(tt) tt.classList.add('active'); }
  document.querySelectorAll('.sb-item').forEach(s=>s.classList.remove('active'));
  if(sbItem) sbItem.classList.add('active');
  else { const sb=document.getElementById('sb-'+name); if(sb) sb.classList.add('active'); }
  if(name==='tanks' && loc) switchLocTab(loc);
  if(name==='jobs') renderJobsHub();
  if(name==='assets') renderAssets();
  if(name==='analytics') renderAnalytics();
}

// ═══ BADGES ═══
function updateBadges() {
  const active = ALL_ALERTS.filter(a=>!a.resolved);
  const openOrders = ALL_ORDERS.filter(o=>o.status!=='delivered').length;
  const activeJobs = ALL_JOBS.filter(j=>!['closed','delivered','returned'].includes(j.status)).length;
  const deployedAssets = ALL_ASSETS.filter(a=>a.status==='deployed').length;
  const totalRev = ALL_ORDERS.reduce((s,o)=>s+(o.val||0),0);
  setEl('cnt-alerts', active.length||'0'); setEl('cnt-orders', openOrders||'0');
  setEl('cnt-jobs', activeJobs||'0'); setEl('tickerRev', `MTD $${fmt(totalRev)}`);
  setEl('sb-alert-badge', `${active.length}`); setEl('sb-orders-badge', `${openOrders} open`);
  setEl('sb-jobs-badge', `${activeJobs} active`); setEl('sb-alerts-badge2', active.length);
  setEl('sideJobCount', activeJobs); setEl('sideJobSub', `$${fmt(ALL_JOBS.reduce((s,j)=>s+(j.cost_estimate_total||0),0))} pipeline`);
  setEl('tk-jobs', `${activeJobs} active`); setEl('tk-assets', `${deployedAssets} deployed`);
  setEl('tk-crits', `${active.filter(a=>a.type==='crit').length}`); setEl('tk-orders', `${openOrders} pending`);
}

// ═══ DASHBOARD ═══
function renderDashboard() {
  const activeJobs = ALL_JOBS.filter(j=>!['closed','delivered','returned'].includes(j.status));
  const totalVal = ALL_JOBS.reduce((s,j)=>s+(j.cost_estimate_total||0),0);
  const deployed = ALL_ASSETS.filter(a=>a.status==='deployed').length;
  const openOrd = ALL_ORDERS.filter(o=>o.status!=='delivered');
  const pipeline = openOrd.reduce((s,o)=>s+(o.val||0),0);

  setEl('dash-jobs', activeJobs.length); setEl('dash-jobvalue', `$${fmt(totalVal)}`);
  setEl('dash-deployed', deployed); setEl('dash-assetsSub', `${ALL_ASSETS.length} total assets`);
  setEl('dash-openorders', openOrd.length); setEl('dash-pipeline', `$${fmt(pipeline)} pipeline`);

  // Job cards
  const grid = document.getElementById('dashJobGrid');
  if(grid) grid.innerHTML = ALL_JOBS.slice(0,6).map(makeJobCard).join('') || '<div class="text-xs text-muted">No jobs yet</div>';

  // Tanks
  const tg = document.getElementById('dashTankGrid');
  if(tg) tg.innerHTML = ALL_TANKS.filter(t=>t.type==='storage').slice(0,12).map(makeTankCard).join('');

  // Alerts
  const al = document.getElementById('dashAlerts');
  if(al) { const act=ALL_ALERTS.filter(a=>!a.resolved).slice(0,4);
    al.innerHTML = act.length ? act.map(a=>`<div style="display:flex;gap:8px;padding:8px 0;border-bottom:1px solid #e8eef5"><span style="font-size:12px">${a.icon}</span><div><div class="text-xs" style="color:#0d2240">${a.title}</div><div class="text-xs text-muted">${(a.detail||'').substring(0,60)}</div></div></div>`).join('') : '<div class="text-xs text-muted">✓ No active alerts</div>'; }

  // Asset summary
  const as = document.getElementById('dashAssetSummary');
  if(as) { const cats={}; ALL_ASSETS.forEach(a=>{ if(!cats[a.category]) cats[a.category]={total:0,deployed:0}; cats[a.category].total++; if(a.status==='deployed') cats[a.category].deployed++; });
    as.innerHTML = Object.entries(cats).map(([c,d])=>`<div class="rr"><span class="rl">${c}</span><span class="rv">${d.deployed}/${d.total}</span></div>`).join(''); }
}

// ═══ JOBS HUB ═══
const JOB_STATUSES = ['request','cost_estimate','approved','loadout','warehouse','asset_assigned','pallet_manifest','delivery_ticket','in_transit','delivered','invoicing','returned','closed'];
const STATUS_LABELS = {request:'Request',cost_estimate:'Cost Est.',approved:'Approved',loadout:'Loadout',warehouse:'Warehouse',asset_assigned:'Assets',pallet_manifest:'Manifest',delivery_ticket:'Delivery',in_transit:'In Transit',delivered:'Delivered',invoicing:'Invoicing',returned:'Returned',closed:'Closed'};
const SVC_ICONS = {'Oily Water Filtration':'🔵','Brine Filtration':'🟢','Wellbore Cleanup':'🟣','Completion Fluids':'🟡','Salt Sales':'🟠'};

function svcBadgeClass(svc) {
  if(svc.includes('Filtration')) return 'svc-filtration';
  if(svc.includes('Wellbore')) return 'svc-wellbore';
  if(svc.includes('Completion')) return 'svc-completion';
  return 'svc-salt';
}

function makeJobCard(j) {
  return `<div class="job-card priority-${j.priority}" onclick="openJobDetail(${j.id})">
    <div class="jc-number">${j.job_number}</div>
    <div class="jc-client">${j.client_name}</div>
    <div class="jc-service"><span class="svc-badge ${svcBadgeClass(j.service_type)}">${j.service_type}</span></div>
    <div class="jc-meta"><span>📍 <span class="m-val">${j.field_location||'—'}</span></span><span>🏗 <span class="m-val">${j.well_name||'—'}</span></span></div>
    <div class="jc-footer"><span class="badge ${statusBadgeCls(j.status)}">${STATUS_LABELS[j.status]||j.status}</span>
    <span class="mono text-xs" style="color:var(--citron)">${j.cost_estimate_total ? '$'+fmt(j.cost_estimate_total) : '—'}</span></div>
  </div>`;
}

function statusBadgeCls(s) { return {request:'bc',cost_estimate:'by',approved:'bg',loadout:'bb',warehouse:'bb',asset_assigned:'bb',pallet_manifest:'bb',delivery_ticket:'bb',in_transit:'by',delivered:'bg',invoicing:'by',returned:'bm',closed:'bm'}[s]||'bm'; }

function setJobView(mode, el) {
  jobViewMode=mode;
  document.querySelectorAll('#jobViewTabs .view-tab').forEach(t=>t.classList.remove('active'));
  if(el) el.classList.add('active');
  renderJobsHub();
}

function renderJobsHub() {
  const filter = (document.getElementById('jobFilter')||{value:'all'}).value;
  let jobs = filter==='all' ? ALL_JOBS : ALL_JOBS.filter(j=>j.status===filter);

  // Stats
  setEl('jh-total', ALL_JOBS.length);
  setEl('jh-active', ALL_JOBS.filter(j=>!['closed','delivered','returned'].includes(j.status)).length);
  setEl('jh-pending', ALL_JOBS.filter(j=>j.status==='cost_estimate'||j.status==='request').length);
  setEl('jh-completed', ALL_JOBS.filter(j=>j.status==='closed'||j.status==='delivered').length);

  const el = document.getElementById('jobsContent');
  if(!el) return;

  if (jobViewMode==='grid') {
    el.innerHTML = `<div class="job-grid">${jobs.map(makeJobCard).join('')||'<div class="text-xs text-muted">No jobs found</div>'}</div>`;
  } else if (jobViewMode==='kanban') {
    const cols = ['request','cost_estimate','approved','warehouse','delivery_ticket','delivered','closed'];
    el.innerHTML = `<div class="kanban">${cols.map(s=>{
      const cjobs = jobs.filter(j=>j.status===s);
      return `<div class="kanban-col"><div class="kanban-header"><div class="kanban-title">${STATUS_LABELS[s]}</div><div class="kanban-count">${cjobs.length}</div></div>
        <div class="kanban-body">${cjobs.map(j=>`<div class="kanban-card ${j.priority}" onclick="openJobDetail(${j.id})">
          <div class="kc-title">${j.client_name}</div>
          <div class="kc-sub"><span>${j.job_number}</span><span>${j.service_type.split(' ')[0]}</span></div>
        </div>`).join('')||'<div class="text-xs text-muted" style="text-align:center;padding:20px 0">No jobs</div>'}</div></div>`;
    }).join('')}</div>`;
  } else {
    el.innerHTML = `<table><thead><tr><th>Job #</th><th>Client</th><th>Service</th><th>Well</th><th>Priority</th><th>Cost Est.</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>${jobs.map(j=>`<tr onclick="openJobDetail(${j.id})" style="cursor:pointer"><td class="gold">${j.job_number}</td><td><strong style="color:#0d2240">${j.client_name}</strong></td>
        <td><span class="svc-badge ${svcBadgeClass(j.service_type)}">${j.service_type}</span></td><td>${j.well_name||'—'}</td>
        <td><span class="badge ${j.priority==='urgent'?'br':j.priority==='high'?'by':'bb'}">${j.priority}</span></td>
        <td class="green">${j.cost_estimate_total?'$'+fmt(j.cost_estimate_total):'—'}</td>
        <td><span class="badge ${statusBadgeCls(j.status)}">${STATUS_LABELS[j.status]}</span></td>
        <td><span class="ca">View →</span></td></tr>`).join('')||'<tr><td colspan="8" class="text-muted" style="text-align:center">No jobs</td></tr>'}</tbody></table>`;
  }
}

// ═══ JOB DETAIL ═══
async function openJobDetail(id) {
  showPage('jobdetail');
  const el = document.getElementById('jobDetailContent');
  el.innerHTML = '<span class="spinner"></span> Loading job…';
  const job = await api(`/api/jobs/${id}`);
  if (!job) return;
  currentJobDetail = job;
  const si = JOB_STATUSES.indexOf(job.status);

  el.innerHTML = `
    <div class="jd-header">
      <div style="display:flex;justify-content:space-between;align-items:flex-start">
        <div><div class="jd-jobnumber">${job.job_number}</div><div class="jd-client">${job.client_name}</div>
        <div class="jd-service">${SVC_ICONS[job.service_type]||'📋'} ${job.service_type} — ${job.description||''}</div></div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="badge ${statusBadgeCls(job.status)}" style="font-size:11px;padding:4px 10px">${STATUS_LABELS[job.status]||job.status}</span>
          <span class="badge ${job.priority==='urgent'?'br':job.priority==='high'?'by':'bb'}">${job.priority}</span>
        </div>
      </div>
      <div class="jd-meta-grid">
        <div class="jd-meta-item"><div class="label">Well</div><div class="value">${job.well_name||'—'}</div></div>
        <div class="jd-meta-item"><div class="label">Location</div><div class="value">${job.field_location||'—'}</div></div>
        <div class="jd-meta-item"><div class="label">PO Number</div><div class="value">${job.po_number||'—'}</div></div>
        <div class="jd-meta-item"><div class="label">Cost Estimate</div><div class="value" style="color:var(--citron)">${job.cost_estimate_total?'$'+fmt(job.cost_estimate_total):'—'}</div></div>
      </div>
    </div>

    <!-- Workflow Stepper -->
    <div class="card mb16">
      <div class="ct" style="margin-bottom:8px">Workflow Progress</div>
      <div class="workflow-stepper">${JOB_STATUSES.slice(0,10).map((s,i)=>`<div class="ws-step ${i<si?'done':i===si?'active':''}"><div class="ws-dot">${i<si?'✓':i===si?'●':i+1}</div><div class="ws-label">${STATUS_LABELS[s]}</div></div>`).join('')}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px">
        ${si<JOB_STATUSES.length-1 ? `<button class="btn primary" onclick="advanceJob(${job.id},'${JOB_STATUSES[si+1]}')">Advance → ${STATUS_LABELS[JOB_STATUSES[si+1]]}</button>` : ''}
        ${job.status==='cost_estimate' ? `<button class="btn" style="background:rgba(42,146,0,.1);border-color:var(--green);color:var(--green)" onclick="approveJob(${job.id})">✓ Approve</button>` : ''}
      </div>
    </div>

    <div class="job-detail-grid">
      <div>
        <!-- Costs -->
        <div class="card mb16">
          <div class="ch"><div class="ct">💰 Cost Tracker</div><button class="btn sm primary" onclick="document.getElementById('ac-jobid').value=${job.id};openModal('addcost')">+ Add Cost</button></div>
          ${(job.costs||[]).length ? `<div>
            <div class="cost-row header"><div>Category</div><div>Description</div><div>Qty</div><div>Unit</div><div>Unit $</div><div>Total</div><div></div></div>
            ${job.costs.map(c=>`<div class="cost-row"><div><span class="cat cat-${c.category.toLowerCase()}">${c.category}</span></div><div>${c.description}</div><div class="mono">${c.quantity}</div><div>${c.unit}</div><div class="mono">$${c.unit_cost.toLocaleString()}</div><div class="mono" style="color:var(--green)">$${c.total_cost.toLocaleString()}</div><div><span class="ca" onclick="deleteCost(${c.id},${job.id})">✕</span></div></div>`).join('')}
            <div class="cost-total-bar"><div class="label">Total Estimated Cost</div><div class="value">$${(job.costs||[]).reduce((s,c)=>s+c.total_cost,0).toLocaleString()}</div></div>
          </div>` : '<div class="text-xs text-muted">No costs added yet</div>'}
        </div>

        <!-- Documents -->
        <div class="card mb16">
          <div class="ch"><div class="ct">📄 Documents</div>
            <div style="display:flex;gap:4px">
              <button class="btn sm" onclick="generateDoc(${job.id},'cost_estimate')">Cost Est.</button>
              <button class="btn sm" onclick="generateDoc(${job.id},'loadout_list')">Loadout</button>
              <button class="btn sm" onclick="generateDoc(${job.id},'delivery_ticket')">Delivery</button>
              <button class="btn sm" onclick="generateDoc(${job.id},'return_ticket')">Return</button>
            </div>
          </div>
          <div class="doc-grid">${(job.documents||[]).map(d=>`<div class="doc-card">
            <div class="dc-icon">📄</div>
            <div><div class="dc-title">${d.title}</div><div class="dc-ref">${d.doc_reference}</div><div class="dc-date">${d.doc_number} · ${fmtTime(d.generated_at)}</div>
            <div class="dc-actions"><a class="btn sm primary" href="/api/documents/${d.id}/pdf" target="_blank">Export PDF</a>
            <button class="btn sm" onclick="emailDoc(${job.id},'${d.doc_type}')">📧 Email</button></div></div></div>`).join('')||'<div class="text-xs text-muted">No documents generated yet</div>'}</div>
        </div>
      </div>

      <div>
        <!-- Assets -->
        <div class="card mb16">
          <div class="ch"><div class="ct">🔧 Assigned Assets</div><button class="btn sm" onclick="assignAssetToJob(${job.id})">+ Assign</button></div>
          ${(job.assets||[]).map(a=>`<div style="padding:8px 0;border-bottom:1px solid #e8eef5;display:flex;justify-content:space-between;align-items:center">
            <div><div style="font-family:var(--M);font-size:10px;color:var(--blue2)">${a.asset_number}</div><div style="font-size:11px;color:#0d2240">${a.name}</div><div style="font-size:9px;color:#7a96ae">${a.category}</div></div>
            ${!a.returned_at ? `<button class="btn sm" onclick="returnAssetFromJob(${job.id},${a.asset_id})">Return</button>` : '<span class="badge bg">Returned</span>'}
          </div>`).join('')||'<div class="text-xs text-muted">No assets assigned</div>'}
        </div>

        <!-- Actions -->
        <div class="card mb16">
          <div class="ct" style="margin-bottom:12px">⚡ Quick Actions</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            <button class="btn w100" onclick="openDeliveryTicketModal(${job.id})">🚚 Create Delivery Ticket</button>
            <button class="btn w100" onclick="emailDoc(${job.id},'delivery_ticket')">📧 Email Client</button>
            <button class="btn w100" onclick="generateDoc(${job.id},'pallet_manifest')">📦 Generate Manifest</button>
            ${job.status!=='closed' ? `<button class="btn w100 danger" onclick="advanceJob(${job.id},'closed')">🏁 Close Job</button>` : ''}
          </div>
        </div>

        <!-- Delivery Tickets -->
        <div class="card">
          <div class="ct" style="margin-bottom:10px">🚚 Delivery Tickets</div>
          ${(job.deliveryTickets||[]).map(t=>`<div style="padding:6px 0;border-bottom:1px solid #e8eef5">
            <div style="font-family:var(--M);font-size:10px;color:var(--blue2)">${t.ticket_number}</div>
            <div style="font-size:11px">${t.driver_name||'—'} · ${t.delivery_date||'—'}</div>
            <span class="badge ${t.status==='signed'?'bg':'by'}">${t.status}</span>
          </div>`).join('')||'<div class="text-xs text-muted">No delivery tickets</div>'}
        </div>
      </div>
    </div>`;
}

async function advanceJob(id, status) {
  await api(`/api/jobs/${id}/status`, {method:'PUT',body:JSON.stringify({status})}); await loadJobs(); openJobDetail(id); showToast('✓',`Job advanced to ${STATUS_LABELS[status]}`);
}
async function approveJob(id) {
  await api(`/api/jobs/${id}/approve`, {method:'POST',body:JSON.stringify({approved_by:currentUser?.name||'Admin'})}); await loadJobs(); openJobDetail(id); showToast('✓','Job approved');
}
async function generateDoc(jobId, type) {
  await api('/api/documents/generate', {method:'POST',body:JSON.stringify({job_id:jobId,doc_type:type})}); openJobDetail(jobId); showToast('📄',`Document generated`);
}
async function emailDoc(jobId, docType) {
  const job = ALL_JOBS.find(j=>j.id===jobId); const client = ALL_CLIENTS.find(c=>c.id===job?.client_id);
  await api(`/api/email/send-ticket/${jobId}`, {method:'POST',body:JSON.stringify({to:client?.email||'client@example.com'})}); showToast('📧','Email sent (mock mode)');
}
async function deleteCost(costId, jobId) { await api(`/api/costs/${costId}`,{method:'DELETE'}); openJobDetail(jobId); }
async function assignAssetToJob(jobId) {
  const avail=ALL_ASSETS.filter(a=>a.status==='available');
  if(!avail.length) return showToast('⚠','No available assets');
  const assetId=avail[0].id;
  await api(`/api/jobs/${jobId}/assets`,{method:'POST',body:JSON.stringify({asset_id:assetId,notes:'Assigned from job detail'})}); await loadAssets(); openJobDetail(jobId); showToast('✓','Asset assigned');
}
async function returnAssetFromJob(jobId, assetId) {
  await api(`/api/jobs/${jobId}/assets/${assetId}/return`,{method:'PUT',body:JSON.stringify({condition_in:'good'})}); await loadAssets(); openJobDetail(jobId); showToast('✓','Asset returned');
}
function openDeliveryTicketModal(jobId) {
  document.getElementById('dt-jobid').value=jobId;
  const job=ALL_JOBS.find(j=>j.id===jobId);
  if(job) document.getElementById('dt-address').value=job.field_location||'';
  document.getElementById('dt-date').value=new Date().toISOString().split('T')[0];
  openModal('deliveryticket');
}

// ═══ ASSETS PAGE ═══
function renderAssets() {
  const filter = (document.getElementById('assetFilter')||{value:'all'}).value;
  let assets = filter==='all' ? ALL_ASSETS : ALL_ASSETS.filter(a=>a.status===filter);
  setEl('as-total', ALL_ASSETS.length); setEl('as-avail', ALL_ASSETS.filter(a=>a.status==='available').length);
  setEl('as-deployed', ALL_ASSETS.filter(a=>a.status==='deployed').length); setEl('as-maint', ALL_ASSETS.filter(a=>a.status==='maintenance').length);

  const icons={'Filtration':'🔵','Wellbore Cleanup':'🟣','Pumps':'🟠','Containers':'🟢','Chemical Equipment':'🟡','Instrumentation':'🔷','HSE Equipment':'🔴'};
  const statusBadge = s => ({available:'bg',deployed:'bb',maintenance:'by',retired:'bm'}[s]||'bm');
  setEl('assetGrid', assets.map(a=>`<div class="asset-card">
    <div class="ac-status"><span class="badge ${statusBadge(a.status)}">${a.status}</span></div>
    <div class="ac-icon ${a.category.toLowerCase().replace(/\s+/g,'')}">${icons[a.category]||'🔧'}</div>
    <div class="ac-number">${a.asset_number}</div>
    <div class="ac-name">${a.name}</div>
    <div class="ac-meta">${a.category} · ${a.location||'—'}</div>
    <div class="ac-meta" style="margin-top:2px">S/N: ${a.serial_number||'—'}</div>
  </div>`).join('')||'<div class="text-xs text-muted">No assets found</div>');
}

// ═══ TANK FARM ═══
function renderTankFarm() {
  const storage=ALL_TANKS.filter(t=>t.type==='storage');
  const crits=storage.filter(t=>pct(t)<=t.crit_thresh).length;
  const totalVol=storage.reduce((s,t)=>s+t.vol,0);
  const totalCap=storage.reduce((s,t)=>s+t.cap,0);
  setEl('tf-util',`${Math.round(totalVol/totalCap*100||0)}<span class="ku">%</span>`);
  setEl('tf-crits',crits);
  setEl('tf-inv',`${(totalVol/1000).toFixed(1)}<span class="ku">K bbl</span>`);
  ['AQ','PQ','MQ'].forEach(loc=>{
    const st=ALL_TANKS.filter(t=>t.loc===loc&&t.type==='storage');
    const mx=ALL_TANKS.filter(t=>t.loc===loc&&t.type==='mixing');
    setEl('tankGrid-'+loc, st.map(makeTankCard).join(''));
    setEl('mixGrid-'+loc, mx.map(makeTankCard).join(''));
    const vol=st.reduce((s,t)=>s+t.vol,0), cap=st.reduce((s,t)=>s+t.cap,0);
    setEl('loc-stats-'+loc,`<div class="loc-stat"><div class="v">${vol.toLocaleString()}</div><div class="l">bbl</div></div><div class="loc-stat"><div class="v">${Math.round(vol/cap*100||0)}%</div><div class="l">util</div></div>`);
  });
}
let activeLoc='AQ';
function switchLocTab(loc) { activeLoc=loc; ['AQ','PQ','MQ'].forEach(l=>{document.getElementById('loc-panel-'+l).style.display=l===loc?'block':'none'; const tab=document.getElementById('ltab-'+l); tab.className='loc-tab'; if(l===loc) tab.classList.add('active-'+l.toLowerCase());}); }
function pct(t) { return t.cap>0?(t.vol/t.cap)*100:0; }
function tankStatus(t) { if(t.type==='mixing') return 'mix'; const p=pct(t); if(p<=t.crit_thresh) return 'crit'; if(p<=t.warn_thresh) return 'warn'; return 'ok'; }
function makeTankCard(t) { const p=Math.round(pct(t)),st=tankStatus(t),fc={crit:'fg-crit',warn:'fg-warn',ok:'fg-ok',mix:'fg-mix'}[st]||'fg-ok',dc={crit:'s-crit',warn:'s-warn',ok:'s-ok',mix:'s-mix'}[st]||'s-ok';
  return `<div class="tcard ${t.type==='mixing'?'mix-tank':st}" onclick="openTankDetail('${t.id}')"><div class="tstatus ${dc}"></div><div class="tid">${t.id}</div><div class="tproduct">${t.product} ${t.grade}</div><div class="tgauge"><div class="tgauge-fill ${fc}" style="width:${Math.min(100,p)}%"></div></div><div class="tpct">${p}%</div><div class="tvol">${t.vol.toLocaleString()}/${t.cap.toLocaleString()} bbl</div></div>`; }
function openTankDetail(id) { const t=ALL_TANKS.find(x=>x.id===id); if(!t) return; const p=Math.round(pct(t)),st=tankStatus(t);
  setEl('tankDetailInner',`<div class="modal-title">${t.id} · ${t.loc}</div><div class="td-header"><div><div class="td-id">${t.id}</div><div class="td-product">${t.product} · ${t.grade}</div></div><div class="td-gauge-wrap"><div class="tgauge" style="height:8px"><div class="tgauge-fill ${({crit:'fg-crit',warn:'fg-warn',ok:'fg-ok',mix:'fg-mix'}[st])}" style="width:${p}%"></div></div><div class="td-pct" style="text-align:right">${p}%</div><div class="td-vol" style="text-align:right">${t.vol.toLocaleString()}/${t.cap.toLocaleString()} bbl</div></div></div>`);
  openModal('tankdetail'); }

// ═══ ALERTS ═══
function renderAlerts() {
  const active=ALL_ALERTS.filter(a=>!a.resolved);
  setEl('al-total',active.length); setEl('al-crits',active.filter(a=>a.type==='crit').length); setEl('al-warns',active.filter(a=>a.type==='warn').length);
  const feed=document.getElementById('alertFeed');
  if(feed) feed.innerHTML=active.length?active.map(a=>`<div class="alert-item ${a.type}"><div class="ai-icon">${a.icon}</div><div class="ai-body"><div class="ai-title">${a.title}</div><div class="ai-detail">${a.detail||''}</div><div class="ai-time">${timeAgo(a.created_at)}</div>
    <div class="ai-actions"><button class="btn sm" onclick="resolveAlert(${a.id})">Resolve</button></div></div></div>`).join(''):'<div class="text-xs text-muted" style="text-align:center;padding:12px">✓ No active alerts</div>';
}
async function resolveAlert(id) { await api(`/api/alerts/${id}/resolve`,{method:'POST'}); await loadAlerts(); renderAlerts(); updateBadges(); showToast('✓','Alert resolved'); }
async function ackAllAlerts() { const active=ALL_ALERTS.filter(a=>!a.resolved&&!a.acknowledged); await Promise.all(active.map(a=>api(`/api/alerts/${a.id}/acknowledge`,{method:'POST'}))); await loadAlerts(); renderAlerts(); showToast('✓','All acknowledged'); }

// ═══ BLEND JOBS ═══
function renderBlendJobs() { const el=document.getElementById('blendJobList'); if(!el) return; if(!ALL_BLEND_JOBS.length){el.innerHTML='<div class="text-xs text-muted">No blend jobs</div>';return;}
  el.innerHTML=ALL_BLEND_JOBS.slice(0,6).map(j=>`<div style="padding:8px 0;border-bottom:1px solid #d0dce8"><div class="flex justify-between items-center"><strong class="text-xs" style="color:#0d2240">${j.job_ref} · ${j.target_density}ppg</strong>${j.status==='done'?'<span class="badge bg">Done</span>':`<span class="mono text-xs text-gold">${j.progress}%</span>`}</div><div class="tgauge mt8"><div class="tgauge-fill ${j.status==='done'?'fg-ok':'fg-blue'}" style="width:${j.progress}%"></div></div></div>`).join(''); }
function calcBlend() { const t=parseFloat(document.getElementById('blendTarget').value)||12.5, v=parseFloat(document.getElementById('blendVol').value)||500;
  const ppb=t*4.8+2, cost=v*ppb*0.6, sale=v*ppb;
  setEl('bFeasible',t>=8.33&&t<=19.2?'Yes ✓':'Check sources'); setEl('bDens',t.toFixed(1)+' ppg'); setEl('bCost','$'+Math.round(cost).toLocaleString()); setEl('bSale','$'+Math.round(sale).toLocaleString()); }

// ═══ ORDERS ═══
function renderOrders() { renderOrdersTable(); }
function renderOrdersTable() {
  const filter=(document.getElementById('orderFilter')||{value:'all'}).value;
  const filtered=filter==='all'?ALL_ORDERS:ALL_ORDERS.filter(o=>o.status===filter);
  const SMAP={approved:{cls:'bg',l:'Approved'},transit:{cls:'bb',l:'En Route'},delivered:{cls:'bm',l:'Delivered'},blending:{cls:'by',l:'Blending'},quote:{cls:'bc',l:'Quote'}};
  setEl('fullOrdersBody', filtered.map(o=>{const s=SMAP[o.status]||{cls:'bm',l:o.status}; return `<tr><td class="gold">${o.id}</td><td class="text-xs text-muted">${(o.date||'').substring(5)}</td><td><strong style="color:#0d2240">${o.client}</strong></td><td>${o.product}</td><td class="mono">${(o.vol||0).toLocaleString()} bbl</td><td class="green">$${(o.val||0).toLocaleString()}</td><td><span class="badge ${s.cls}">${s.l}</span></td><td><select class="fi" style="width:100px;padding:3px 6px;font-size:10px" onchange="updateOrderStatus('${o.id}',this.value)"><option>—</option><option value="approved">Approved</option><option value="transit">En Route</option><option value="delivered">Delivered</option></select></td></tr>`;}).join(''));
  const open=ALL_ORDERS.filter(o=>o.status!=='delivered'); setEl('ord-open',open.length); setEl('ord-pipeline','$'+fmt(open.reduce((s,o)=>s+(o.val||0),0)));
  setEl('ord-delivered',ALL_ORDERS.filter(o=>o.status==='delivered').length); setEl('ord-revenue','$'+fmt(ALL_ORDERS.reduce((s,o)=>s+(o.val||0),0)));
}
async function updateOrderStatus(id,status) { if(!status||status==='—') return; await api(`/api/orders/${id}/status`,{method:'PUT',body:JSON.stringify({status})}); await loadOrders(); renderOrders(); showToast('✓','Order updated'); }

// ═══ PRODUCT CATALOGS ═══
function renderProductCatalogs() { setEl('productCatalog', ALL_PRODUCTS.map(p=>`<div class="pcard ${p.featured?'featured':''}"><div class="pc-density">${p.density}<span class="pc-unit">ppg</span></div><div class="pc-name">${p.name}</div><div class="pc-desc">${p.description||''}</div><div class="pc-price">$${p.price}/bbl</div><div class="pc-avail">${(p.avail_vol||0).toLocaleString()} bbl</div></div>`).join('')); }

// ═══ ANALYTICS ═══
async function renderAnalytics() {
  const totalRev=ALL_ORDERS.reduce((s,o)=>s+(o.val||0),0);
  const completed=ALL_JOBS.filter(j=>j.status==='closed'||j.status==='delivered').length;
  setEl('an-ytd','$'+fmt(totalRev)); setEl('an-completed',completed);
  setEl('an-avgjob', ALL_JOBS.length?'$'+fmt(Math.round(ALL_JOBS.reduce((s,j)=>s+(j.cost_estimate_total||0),0)/ALL_JOBS.length)):'$0');
  setEl('an-clients',ALL_CLIENTS.length);
  const bySvc={}; ALL_JOBS.forEach(j=>{if(!bySvc[j.service_type]) bySvc[j.service_type]={count:0,val:0}; bySvc[j.service_type].count++; bySvc[j.service_type].val+=j.cost_estimate_total||0;});
  setEl('an-byService',Object.entries(bySvc).map(([s,d])=>`<div class="rr"><span class="rl">${s}</span><span class="rv">${d.count} jobs · <span style="color:var(--green)">$${fmt(d.val)}</span></span></div>`).join('')||'<div class="text-xs text-muted">No data</div>');
  const byClient={}; ALL_JOBS.forEach(j=>{if(!byClient[j.client_name]) byClient[j.client_name]={count:0,val:0}; byClient[j.client_name].count++; byClient[j.client_name].val+=j.cost_estimate_total||0;});
  setEl('an-byClient',Object.entries(byClient).sort((a,b)=>b[1].val-a[1].val).map(([c,d])=>`<tr><td>${c}</td><td class="mono">${d.count}</td><td class="green">$${fmt(d.val)}</td></tr>`).join('')||'<tr><td colspan="3" class="text-muted">No data</td></tr>');
}

// ═══ FORM SUBMISSIONS ═══
async function submitNewJob() {
  const client_sel=document.getElementById('nj-client'); const client=ALL_CLIENTS.find(c=>c.id===parseInt(client_sel.value));
  const data = { client_id:client?client.id:null, client_name:client?client.name:client_sel.options[client_sel.selectedIndex]?.text||'Unknown',
    contact_person:document.getElementById('nj-contact').value, service_type:document.getElementById('nj-service').value,
    description:document.getElementById('nj-desc').value, well_name:document.getElementById('nj-well').value,
    field_location:document.getElementById('nj-location').value, priority:document.getElementById('nj-priority').value,
    requested_date:document.getElementById('nj-date').value, po_number:document.getElementById('nj-po').value };
  if(!data.client_name||data.client_name==='— Select Client —') { showToast('⚠','Select a client'); return; }
  await api('/api/jobs',{method:'POST',body:JSON.stringify(data)}); await loadJobs(); closeModal('newjob'); renderJobsHub(); updateBadges(); showToast('✅','Job created — auto-assigned job number');
}

function fillClientInfo() { const sel=document.getElementById('nj-client'); const c=ALL_CLIENTS.find(x=>x.id===parseInt(sel.value));
  if(c) { document.getElementById('nj-contact').value=c.contact_person||''; document.getElementById('nj-location').value=c.field_location||''; } }

async function submitOrder() {
  const client=document.getElementById('no-client').value, vol=document.getElementById('no-vol').value;
  const ppb=parseFloat(document.getElementById('no-product').value)||58;
  const products={'28':'NaCl 9.0 ppg','48':'CaCl₂ 11.2 ppg','58':'CaCl₂ 11.6 ppg','290':'CaBr₂ 14.2 ppg','740':'ZnBr₂ 19.2 ppg'};
  if(!client||!vol) { showToast('⚠','Client and volume required'); return; }
  await api('/api/orders',{method:'POST',body:JSON.stringify({client,contact:document.getElementById('no-contact').value,product:products[String(ppb)]||'Custom',vol,price_per_bbl:ppb,delivery:document.getElementById('no-deliv').value,po_number:document.getElementById('no-po').value})});
  await loadOrders(); closeModal('neworder'); renderOrders(); showToast('✅','Order created');
}
function updateOrderSummary() { const vol=parseFloat(document.getElementById('no-vol').value), ppb=parseFloat(document.getElementById('no-product').value)||58;
  const p=document.getElementById('orderSummaryPanel'); if(!vol){p.style.display='none';return;} p.style.display='block';
  setEl('os-vol',vol.toLocaleString()+' bbl'); setEl('os-total','$'+(vol*ppb).toLocaleString()); }

async function submitAddCost() {
  const jobId=document.getElementById('ac-jobid').value;
  await api(`/api/costs/job/${jobId}`,{method:'POST',body:JSON.stringify({category:document.getElementById('ac-cat').value,description:document.getElementById('ac-desc').value,quantity:document.getElementById('ac-qty').value,unit:document.getElementById('ac-unit').value,unit_cost:document.getElementById('ac-ucost').value})});
  closeModal('addcost'); await loadJobs(); openJobDetail(parseInt(jobId)); showToast('✓','Cost added');
}

async function submitNewAsset() {
  await api('/api/assets',{method:'POST',body:JSON.stringify({asset_number:document.getElementById('na-number').value,name:document.getElementById('na-name').value,category:document.getElementById('na-cat').value,description:document.getElementById('na-desc').value,serial_number:document.getElementById('na-serial').value,location:document.getElementById('na-loc').value})});
  closeModal('newasset'); await loadAssets(); renderAssets(); showToast('✓','Asset registered');
}

async function submitDeliveryTicket() {
  const jobId=document.getElementById('dt-jobid').value;
  await api('/api/documents/delivery-ticket',{method:'POST',body:JSON.stringify({job_id:parseInt(jobId),driver_name:document.getElementById('dt-driver').value,vehicle_reg:document.getElementById('dt-vehicle').value,delivery_date:document.getElementById('dt-date').value,delivery_address:document.getElementById('dt-address').value})});
  closeModal('deliveryticket'); openJobDetail(parseInt(jobId)); showToast('🚚','Delivery ticket generated');
}

// ═══ MODALS & UTILS ═══
function openModal(name) {
  document.getElementById('overlay-'+name).classList.add('open');
  if(name==='newjob') { const sel=document.getElementById('nj-client'); sel.innerHTML='<option value="">— Select Client —</option>'+ALL_CLIENTS.map(c=>`<option value="${c.id}">${c.name}</option>`).join(''); }
}
function closeModal(name) { document.getElementById('overlay-'+name).classList.remove('open'); }
function maybeCloseModal(e,name) { if(e.target===document.getElementById('overlay-'+name)) closeModal(name); }
function showToast(icon,msg) { const t=document.getElementById('toast'); setEl('toast-icon',icon); setEl('toast-msg',msg); t.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove('show'),3000); }
function setEl(id,html) { const el=document.getElementById(id); if(el) el.innerHTML=html; }
function fmt(n) { return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(n>=1e4?0:1)+'K':String(n); }
function timeAgo(d) { if(!d) return '—'; const s=Math.floor((Date.now()-new Date(d+'Z').getTime())/1e3); if(s<60) return 'Just now'; if(s<3600) return Math.floor(s/60)+'m ago'; if(s<86400) return Math.floor(s/3600)+'h ago'; return Math.floor(s/86400)+'d ago'; }
function fmtTime(d) { if(!d) return '—'; try{return new Date(d+'Z').toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});}catch{return d;} }

// ═══ INIT ═══
checkAuth();
