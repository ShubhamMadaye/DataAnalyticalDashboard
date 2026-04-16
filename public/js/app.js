// public/js/app.js — Main dashboard controller (API-connected)
'use strict';

// ─── State ─────────────────────────────────────────────────────────────────────
const AppState = {
  datasetId: null,
  filename: '',
  data: [],
  columns: [],
  columnTypes: {},
  totalRows: 0,
  sortState: { col: null, dir: 'asc' },
  filterText: '',
  filteredData: null,
  alerts: [],
  ws: null
};

// ─── Auth guard ────────────────────────────────────────────────────────────────
(function checkAuth() {
  const token = localStorage.getItem('dl_token');
  if (!token) { window.location.href = '/login.html'; return; }
  const user = JSON.parse(localStorage.getItem('dl_user') || '{}');
  document.getElementById('user-name-label').textContent = user.name || 'User';
  document.getElementById('user-role-label').textContent = user.role || '—';
  document.getElementById('user-avatar').textContent = (user.name || '?')[0].toUpperCase();
})();

// ─── Theme ─────────────────────────────────────────────────────────────────────
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  document.getElementById('theme-toggle').textContent = next === 'light' ? '🌙' : '☀️';
  localStorage.setItem('datalens-theme', next);
}
(function restoreTheme() {
  const saved = localStorage.getItem('datalens-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('theme-toggle').textContent = saved === 'light' ? '🌙' : '☀️';
})();

// ─── Toast ─────────────────────────────────────────────────────────────────────
function showToast(msg, type = 'info') {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  document.getElementById('toast-container').appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3500);
}

function addLog(msg, type = 'info') {
  const log = document.getElementById('cleaning-log');
  const el = document.createElement('div');
  el.className = `log-entry log-${type}`;
  const time = new Date().toLocaleTimeString();
  el.innerHTML = `<span class="log-time">${time}</span><span>${msg}</span>`;
  log.prepend(el);
  if (log.children.length > 30) log.lastChild?.remove();
  showToast(msg, type);
}

// ─── User menu ─────────────────────────────────────────────────────────────────
let userMenuOpen = false;
function toggleUserMenu() {
  userMenuOpen = !userMenuOpen;
  document.getElementById('user-menu').classList.toggle('hidden', !userMenuOpen);
}
document.addEventListener('click', e => {
  if (userMenuOpen && !e.target.closest('.user-chip') && !e.target.closest('.user-menu')) {
    userMenuOpen = false;
    document.getElementById('user-menu').classList.add('hidden');
  }
});

function logout() {
  localStorage.removeItem('dl_token');
  localStorage.removeItem('dl_user');
  window.location.href = '/login.html';
}

// ─── Alerts panel ──────────────────────────────────────────────────────────────
let alertsOpen = false;
function toggleAlertsPanel() {
  alertsOpen = !alertsOpen;
  document.getElementById('alerts-panel').classList.toggle('hidden', !alertsOpen);
}
function clearAlerts() {
  AppState.alerts = [];
  document.getElementById('alerts-list').innerHTML = '<div class="no-alerts">No alerts</div>';
  document.getElementById('alert-count').classList.add('hidden');
}
function pushAlert(severity, title, message) {
  AppState.alerts.unshift({ severity, title, message, time: new Date() });
  const list = document.getElementById('alerts-list');
  list.innerHTML = AppState.alerts.map(a => `
    <div class="alert-item ${a.severity}">
      <div class="alert-item-title">${a.title}</div>
      <div class="alert-item-msg">${a.message}</div>
      <div class="alert-item-time">${a.time.toLocaleTimeString()}</div>
    </div>
  `).join('');
  const countEl = document.getElementById('alert-count');
  countEl.textContent = AppState.alerts.length;
  countEl.classList.remove('hidden');
}

// ─── WebSocket ─────────────────────────────────────────────────────────────────
function connectWS() {
  try {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: localStorage.getItem('dl_token') }));
    };
    ws.onmessage = ev => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'alert') {
          pushAlert(msg.severity, msg.title, msg.message);
          showToast(`⚠️ ${msg.title}`, 'warning');
        }
      } catch { }
    };
    ws.onclose = () => setTimeout(connectWS, 5000);
    AppState.ws = ws;
  } catch { }
}
connectWS();

// ─── Collapsible cards ─────────────────────────────────────────────────────────
function toggleCard(bodyId) {
  const body = document.getElementById(bodyId);
  if (!body) return;
  const card = body.closest('.card');
  card.classList.toggle('collapsed');
  body.style.display = card.classList.contains('collapsed') ? 'none' : '';
}

// ─── File upload ───────────────────────────────────────────────────────────────
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', e => { e.preventDefault(); dropZone.classList.remove('dragover'); uploadFile(e.dataTransfer.files[0]); });
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => uploadFile(fileInput.files[0]));

async function uploadFile(file) {
  if (!file) return;
  const prog = document.getElementById('upload-progress');
  const fill = document.getElementById('progress-fill');
  const label = document.getElementById('progress-label');
  prog.classList.remove('hidden');
  fill.style.width = '30%';
  label.textContent = `Uploading ${file.name}…`;

  const fd = new FormData();
  fd.append('file', file);

  try {
    fill.style.width = '60%';
    const resp = await apiFetch('/api/datasets/upload', { method: 'POST', body: fd });
    fill.style.width = '90%';
    const result = await resp.json();
    if (!resp.ok) throw new Error(result.error || 'Upload failed');
    fill.style.width = '100%';
    label.textContent = 'Processing…';
    await loadDataset(result.id);
    addLog(`Uploaded "${result.filename}": ${result.rows} rows × ${result.cols} cols`, 'success');
  } catch (err) {
    showToast('Upload failed: ' + err.message, 'error');
  } finally {
    setTimeout(() => prog.classList.add('hidden'), 1200);
  }
}

// ─── Load sample ───────────────────────────────────────────────────────────────
async function loadSample(name) {
  try {
    const data = await apiJSON(`/api/datasets/sample/${name}`, { method: 'POST' });
    await loadDataset(data.id);
    addLog(`Loaded sample: ${name}`, 'success');
  } catch (err) {
    showToast('Failed to load sample: ' + err.message, 'error');
  }
}

// ─── Load full dataset from API ────────────────────────────────────────────────
async function loadDataset(id) {
  const resp = await apiJSON(`/api/datasets/${id}`);
  AppState.datasetId = id;
  AppState.filename = resp.filename;
  AppState.data = resp.data;
  AppState.columns = resp.columns;
  AppState.columnTypes = resp.columnTypes;
  AppState.totalRows = resp.totalRows;
  AppState.sortState = { col: null, dir: 'asc' };
  AppState.filterText = '';
  AppState.filteredData = null;

  // Show active dataset
  document.getElementById('active-dataset-badge').style.display = 'flex';
  document.getElementById('active-dataset-name').textContent = resp.filename;
  document.getElementById('active-dataset-rows').textContent = `${resp.totalRows.toLocaleString()} rows × ${resp.columns.length} cols`;

  renderStats(resp.stats);
  renderTable();
  renderColumnStats(resp.colStats);
  populateColumnSelects();
  showAllSections();

  // Load insights
  try {
    const ins = await apiJSON(`/api/datasets/${id}/insights`);
    renderInsights(ins.insights);
    renderModelSuggestion(ins.ml);
  } catch { }
}

// ─── Show sections ─────────────────────────────────────────────────────────────
function showAllSections() {
  ['data-section', 'col-stats-section', 'filter-section', 'query-section',
    'insights-section', 'model-section', 'chart-section', 'cleaning-section'
  ].forEach(id => document.getElementById(id)?.classList.remove('hidden'));
  document.getElementById('chart-controls')?.classList.remove('hidden');
}

// ─── Stats KPI bar ─────────────────────────────────────────────────────────────
function renderStats(s) {
  if (!s) return;
  const completeness = s.completeness || 100;
  const compClass = completeness >= 95 ? 'stat-success' : completeness >= 80 ? '' : 'stat-warn';
  document.getElementById('stats-row').innerHTML = `
    <div class="stat-card"><span class="stat-value">${s.rows.toLocaleString()}</span><span class="stat-label">Rows</span></div>
    <div class="stat-card"><span class="stat-value">${s.cols}</span><span class="stat-label">Columns</span><span class="stat-sub">${s.numericCols || 0} numeric · ${s.categoricalCols || 0} categorical</span></div>
    <div class="stat-card ${s.nulls > 0 ? 'stat-warn' : 'stat-success'}"><span class="stat-value">${s.nulls.toLocaleString()}</span><span class="stat-label">Null Values</span></div>
    <div class="stat-card ${s.duplicateRows > 0 ? 'stat-warn' : ''}"><span class="stat-value">${s.duplicateRows.toLocaleString()}</span><span class="stat-label">Duplicates</span></div>
    <div class="stat-card ${compClass}"><span class="stat-value">${completeness}%</span><span class="stat-label">Completeness</span></div>
    <div class="stat-card"><span class="stat-value">${AppState.totalRows > AppState.data.length ? AppState.totalRows.toLocaleString() : AppState.data.length.toLocaleString()}</span><span class="stat-label">Total Records</span></div>
  `;
}

// ─── Column Statistics ─────────────────────────────────────────────────────────
function renderColumnStats(stats) {
  const wrap = document.getElementById('col-stats-wrap');
  if (!wrap || !stats || !stats.length) return;
  let html = `<table class="col-stats-table"><thead><tr>
    <th>Column</th><th>Type</th><th>Non-Null</th><th>Null%</th><th>Unique</th><th>Min</th><th>Max</th><th>Mean</th><th>Std Dev</th><th>Median</th>
  </tr></thead><tbody>`;
  stats.forEach(s => {
    const nullClass = s.nullPct > 20 ? 'null-high' : s.nullPct > 0 ? 'null-low' : '';
    const fmt = v => v !== null && v !== undefined ? Number(v).toLocaleString(undefined, { maximumFractionDigits: 4 }) : '—';
    html += `<tr>
      <td class="col-name-cell">${s.col}</td>
      <td><span class="col-type-badge ${s.type}">${s.type === 'numeric' ? '#' : 'A'}</span></td>
      <td>${s.nonNull}</td>
      <td class="${nullClass}">${s.nullPct}%
        <div class="null-bar"><div class="null-bar-fill" style="width:${s.nullPct}%;background:${s.nullPct > 20 ? 'var(--danger)' : s.nullPct > 0 ? 'var(--warn)' : 'var(--accent-2)'}"></div></div>
      </td>
      <td>${s.unique}</td>
      <td>${fmt(s.min)}</td><td>${fmt(s.max)}</td><td>${fmt(s.mean)}</td><td>${fmt(s.stdDev)}</td><td>${fmt(s.median)}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  wrap.innerHTML = html;
}

// ─── Data Table ────────────────────────────────────────────────────────────────
function renderTable() {
  const MAX = 200;
  const { sortState } = AppState;
  let rows = AppState.filteredData || [...AppState.data];

  if (sortState.col) {
    const type = AppState.columnTypes[sortState.col];
    rows.sort((a, b) => {
      const va = a[sortState.col], vb = b[sortState.col];
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      const cmp = type === 'numeric' ? Number(va) - Number(vb) : String(va).localeCompare(String(vb));
      return sortState.dir === 'asc' ? cmp : -cmp;
    });
  }

  const display = rows.slice(0, MAX);
  let html = '<table><thead><tr>';
  AppState.columns.forEach(c => {
    const type = AppState.columnTypes[c];
    const isSorted = sortState.col === c;
    const arrow = isSorted ? (sortState.dir === 'asc' ? ' ▲' : ' ▼') : ' ⇅';
    const cls = isSorted ? ' sort-active' : '';
    html += `<th class="sortable-th${cls}" onclick="sortByColumn('${c.replace(/'/g, "\\'")}')">
      <span class="col-type-badge ${type}">${type === 'numeric' ? '#' : 'A'}</span>${c}<span class="sort-arrow">${arrow}</span></th>`;
  });
  html += '</tr></thead><tbody>';
  display.forEach(row => {
    html += '<tr>';
    AppState.columns.forEach(c => {
      const v = row[c];
      const isNull = v === null || v === undefined || v === '';
      html += `<td class="${isNull ? 'cell-null' : ''}">${isNull ? '<em>null</em>' : v}</td>`;
    });
    html += '</tr>';
  });
  html += '</tbody></table>';
  if (rows.length > MAX) html += `<p class="table-note">Showing first ${MAX} of ${rows.length} rows</p>`;
  document.getElementById('table-wrap').innerHTML = html;
}

function sortByColumn(col) {
  const { sortState } = AppState;
  if (sortState.col === col) sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
  else { sortState.col = col; sortState.dir = 'asc'; }
  renderTable();
}

// ─── Filters ───────────────────────────────────────────────────────────────────
function applyFilters() {
  const search = document.getElementById('global-search').value.toLowerCase().trim();
  AppState.filterText = search;
  if (!search) {
    AppState.filteredData = null;
    document.getElementById('filter-status').textContent = '';
    renderTable();
    return;
  }
  AppState.filteredData = AppState.data.filter(row =>
    AppState.columns.some(c => String(row[c] ?? '').toLowerCase().includes(search))
  );
  document.getElementById('filter-status').textContent = `Showing ${AppState.filteredData.length} of ${AppState.data.length} rows`;
  renderTable();
}

function clearFilters() {
  document.getElementById('global-search').value = '';
  AppState.filterText = '';
  AppState.filteredData = null;
  document.getElementById('filter-status').textContent = '';
  renderTable();
}

// ─── Column selects ────────────────────────────────────────────────────────────
function populateColumnSelects() {
  const allCols = AppState.columns;
  const numCols = allCols.filter(c => AppState.columnTypes[c] === 'numeric');

  ['chart-x-col', 'chart-y-col', 'chart-color-col', 'chart-single-col'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = allCols.map(c => `<option value="${c}">${c}</option>`).join('');
  });
  const cc = document.getElementById('chart-color-col');
  if (cc) cc.innerHTML = '<option value="__none__">— None —</option>' + allCols.map(c => `<option value="${c}">${c}</option>`).join('');

  ['clean-col', 'clean-drop-col', 'clean-rename-old', 'clean-date-col'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = allCols.map(c => `<option value="${c}">${c}</option>`).join('');
  });
  const norm = document.getElementById('clean-norm-col');
  if (norm) norm.innerHTML = numCols.map(c => `<option value="${c}">${c}</option>`).join('');

  onChartTypeChange();
}

// ─── Chart controls ────────────────────────────────────────────────────────────
function onChartTypeChange() {
  const type = document.getElementById('chart-type').value;
  const showXY = ['line', 'scatter'].includes(type);
  const showColor = type === 'scatter';
  const showSingle = ['bar', 'pie', 'doughnut', 'histogram'].includes(type);
  document.getElementById('group-xy').style.display = showXY ? 'flex' : 'none';
  document.getElementById('group-color').style.display = showColor ? 'flex' : 'none';
  document.getElementById('group-single').style.display = showSingle ? 'flex' : 'none';
  document.getElementById('group-bins').style.display = type === 'histogram' ? 'flex' : 'none';
}

function generateChart() {
  if (!AppState.data.length) { showToast('Load a dataset first!', 'error'); return; }
  const type = document.getElementById('chart-type').value;
  const ctx = document.getElementById('main-chart').getContext('2d');
  const data = AppState.filteredData || AppState.data;

  try {
    if (type === 'bar') renderBar(ctx, data, document.getElementById('chart-single-col').value);
    else if (type === 'line') renderLine(ctx, data, document.getElementById('chart-x-col').value, document.getElementById('chart-y-col').value);
    else if (type === 'pie') renderPie(ctx, data, document.getElementById('chart-single-col').value, false);
    else if (type === 'doughnut') renderPie(ctx, data, document.getElementById('chart-single-col').value, true);
    else if (type === 'scatter') renderScatter(ctx, data, document.getElementById('chart-x-col').value, document.getElementById('chart-y-col').value, document.getElementById('chart-color-col').value);
    else if (type === 'histogram') renderHistogram(ctx, data, document.getElementById('chart-single-col').value, parseInt(document.getElementById('histogram-bins').value) || 15);
    addLog(`Chart generated: ${type}`, 'success');
  } catch (e) {
    showToast('Chart error: ' + e.message, 'error');
  }
}

// ─── Cleaning ──────────────────────────────────────────────────────────────────
function onCleanOpChange() {
  const op = document.getElementById('clean-op').value;
  document.getElementById('clean-col-group').style.display = ['fill-nulls', 'standardize-text', 'clip-outliers', 'one-hot-encode'].includes(op) ? 'flex' : 'none';
  document.getElementById('fill-options').style.display = op === 'fill-nulls' ? 'flex' : 'none';
  document.getElementById('norm-options').style.display = op === 'normalize' ? 'flex' : 'none';
  document.getElementById('case-options').style.display = op === 'standardize-text' ? 'flex' : 'none';
  document.getElementById('drop-col-options').style.display = op === 'drop-column' ? 'flex' : 'none';
  document.getElementById('rename-options').style.display = op === 'rename-column' ? 'flex' : 'none';
  document.getElementById('date-options').style.display = op === 'extract-date' ? 'flex' : 'none';
}

function onFillStrategyChange() {
  document.getElementById('custom-val-group').style.display =
    document.getElementById('fill-strategy').value === 'custom' ? 'flex' : 'none';
}

async function applyCleaning() {
  if (!AppState.datasetId) { showToast('Load a dataset first!', 'error'); return; }
  const op = document.getElementById('clean-op').value;
  const body = { op };

  if (['fill-nulls', 'standardize-text', 'clip-outliers', 'one-hot-encode'].includes(op))
    body.col = document.getElementById('clean-col').value;
  if (op === 'fill-nulls') {
    body.strategy = document.getElementById('fill-strategy').value;
    body.customValue = document.getElementById('fill-custom').value;
  }
  if (op === 'normalize') body.col = document.getElementById('clean-norm-col').value;
  if (op === 'standardize-text') body.caseType = document.getElementById('clean-case-type').value;
  if (op === 'drop-column') body.col = document.getElementById('clean-drop-col').value;
  if (op === 'rename-column') {
    body.col = document.getElementById('clean-rename-old').value;
    body.newName = document.getElementById('clean-rename-new').value;
  }
  if (op === 'extract-date') {
    body.col = document.getElementById('clean-date-col').value;
    body.parts = [...document.querySelectorAll('input[name="datepart"]:checked')].map(cb => cb.value);
  }

  try {
    const result = await apiJSON(`/api/datasets/${AppState.datasetId}/clean`, {
      method: 'POST',
      body: JSON.stringify(body)
    });
    addLog(result.message, 'success');
    // Reload dataset
    await loadDataset(AppState.datasetId);
  } catch (err) {
    showToast('Operation failed: ' + err.message, 'error');
  }
}

// ─── Export ────────────────────────────────────────────────────────────────────
async function exportData(format) {
  if (!AppState.datasetId) { showToast('No data to export!', 'error'); return; }
  try {
    const resp = await apiFetch(`/api/datasets/${AppState.datasetId}/export?format=${format}`);
    const blob = await resp.blob();
    const ext = format === 'xlsx' ? '.xlsx' : format === 'json' ? '.json' : '.csv';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${AppState.filename.replace(/\.[^.]+$/, '')}_cleaned${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    addLog(`Exported as ${format.toUpperCase()}`, 'success');
  } catch (err) {
    showToast('Export failed: ' + err.message, 'error');
  }
}

// ─── NL Query ──────────────────────────────────────────────────────────────────
function setQuery(q) {
  document.getElementById('nl-query').value = q;
}

async function runNLQuery() {
  const query = document.getElementById('nl-query').value.trim();
  if (!query || !AppState.datasetId) return;
  const container = document.getElementById('query-result');
  container.classList.remove('hidden', 'result-error');

  try {
    const result = await apiJSON(`/api/datasets/${AppState.datasetId}/query`, {
      method: 'POST',
      body: JSON.stringify({ query })
    });

    if (result.type === 'error') {
      container.className = 'query-result result-error';
      container.innerHTML = `<p>${result.message}</p>`;
      return;
    }

    container.className = 'query-result';

    if (result.type === 'scalar') {
      container.innerHTML = `<div class="query-scalar">${result.value}</div><div class="query-scalar-title">${result.title}</div>`;
    } else if (result.type === 'list') {
      container.innerHTML = `<div style="font-size:.82rem;font-weight:600;color:var(--text-1);margin-bottom:.5rem">${result.title}</div>
        <div class="query-list">${result.values.slice(0, 50).map(v => `<span class="query-list-item">${v}</span>`).join('')}</div>`;
    } else if (result.type === 'table') {
      let html = `<div style="font-size:.82rem;font-weight:600;color:var(--text-1);margin-bottom:.5rem">${result.title}</div>`;
      html += '<div style="overflow-x:auto;max-height:300px;overflow-y:auto"><table><thead><tr>';
      result.cols.forEach(c => { html += `<th>${c}</th>`; });
      html += '</tr></thead><tbody>';
      result.rows.slice(0, 100).forEach(row => {
        html += '<tr>';
        result.cols.forEach(c => { html += `<td>${row[c] ?? ''}</td>`; });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
      if (result.rows.length > 100) html += `<p class="table-note">Showing 100 of ${result.rows.length}</p>`;
      container.innerHTML = html;
    }
  } catch (err) {
    container.className = 'query-result result-error';
    container.innerHTML = `<p>${err.message}</p>`;
  }
}

// Enter key for NL query
document.getElementById('nl-query')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') runNLQuery();
});

// ─── Insights ──────────────────────────────────────────────────────────────────
function renderInsights(insights) {
  const container = document.getElementById('insights-container');
  if (!container || !insights) return;
  container.innerHTML = insights.map(ins => `
    <div class="insight-chip insight-${ins.type}">
      <span class="insight-icon">${ins.icon}</span>
      <div class="insight-body">
        <div class="insight-title">${ins.title}</div>
        <div class="insight-detail">${ins.detail}</div>
        <div class="insight-action">💡 ${ins.action}</div>
      </div>
      <div class="insight-severity">${'★'.repeat(ins.severity || 0)}</div>
    </div>
  `).join('');
}

async function refreshInsights(e) {
  if (e) e.stopPropagation();
  if (!AppState.datasetId) return;
  try {
    const ins = await apiJSON(`/api/datasets/${AppState.datasetId}/insights`);
    renderInsights(ins.insights);
    renderModelSuggestion(ins.ml);
    showToast('Insights refreshed', 'success');
  } catch { }
}

// ─── ML Model Suggestion ──────────────────────────────────────────────────────
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function copyCode(btn) {
  const code = btn.nextElementSibling.textContent;
  navigator.clipboard.writeText(code).then(() => {
    btn.textContent = '✅ Copied!';
    setTimeout(() => { btn.textContent = '📋 Copy'; }, 2000);
  }).catch(() => showToast('Copy failed', 'error'));
}

function renderModelSuggestion(s) {
  const container = document.getElementById('model-container');
  if (!container || !s) return;

  // Store recommendation data for model switching (including targetCol directly)
  AppState.mlSuggestion = s;

  const modelItems = s.models.map((m, i) => `
    <div class="model-option${m.id === s.defaultModel ? ' model-active' : ''}" 
         onclick="runModelOutput('${m.id}')" data-model-id="${m.id}" title="Click to run ${m.name}">
      <div class="model-name">${m.name}</div>
      <div class="model-why">${m.why}</div>
    </div>
  `).join('');

  const prepItems = s.preprocessing.map(p => `<li>${p}</li>`).join('');

  container.innerHTML = `
    <div class="model-problem-badge">
      <div>
        <div class="model-problem-type">Detected Problem Type</div>
        <div class="model-problem-name">${s.problem}</div>
      </div>
    </div>
    <p class="model-description">${s.description}</p>
    <div class="model-section-label">RECOMMENDED MODELS <span style="font-weight:400;color:var(--text-4);font-size:.65rem;text-transform:none;letter-spacing:0">— click any card to run the technique</span></div>
    <div class="model-options">${modelItems}</div>
    <div class="model-section-label">PREPROCESSING CHECKLIST</div>
    <ul class="model-prep-list">${prepItems}</ul>
    <div class="model-section-label">EXECUTION OUTPUT — <span id="active-model-label" style="color:var(--primary-2);font-weight:700;text-transform:none;letter-spacing:0">Select a model</span></div>
    <div class="code-block-wrap">
      <button class="copy-btn" onclick="copyCode(this)">Copy</button>
      <pre class="model-code" id="model-code-block"><code>Waiting for execution...</code></pre>
    </div>
  `;
}

async function runModelOutput(modelId) {
  const s = AppState.mlSuggestion;
  if (!s || !AppState.datasetId) return;

  const model = s.models.find(m => m.id === modelId);
  if (!model) return;

  // Update active state on model cards
  document.querySelectorAll('.model-option').forEach(el => {
    el.classList.toggle('model-active', el.dataset.modelId === modelId);
  });

  const codeBlock = document.getElementById('model-code-block');
  const label = document.getElementById('active-model-label');

  if (label) label.textContent = model.name;
  if (codeBlock) codeBlock.innerHTML = `<code>Running ${model.name}...\nThis may take a few seconds depending on the dataset size.</code>`;

  try {
    // Use targetCol stored directly in mlSuggestion (reliable for all problem types)
    const targetCol = s.targetCol || '';

    const res = await fetch(`/api/datasets/${AppState.datasetId}/run-ml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${localStorage.getItem('dl_token')}`
      },
      body: JSON.stringify({ modelId, targetCol })
    });

    const data = await res.json();
    if (!res.ok) {
      const detail = data.details || data.error || 'Unknown execution error';
      if (codeBlock) codeBlock.innerHTML = `<code style="color:var(--danger)">[ERROR] ${escapeHtml(data.error || 'Execution failed')}\n\n${escapeHtml(detail)}</code>`;
      showToast(data.error || 'Execution failed', 'error');
      return;
    }

    if (codeBlock) codeBlock.innerHTML = `<code>${escapeHtml(data.output)}</code>`;
    showToast(`Successfully ran ${model.name}`, 'success');
  } catch (err) {
    if (codeBlock) codeBlock.innerHTML = `<code style="color:var(--danger)">[Network Error] ${escapeHtml(err.message)}</code>`;
    showToast(err.message, 'error');
  }
}

// ─── Dataset list modal ────────────────────────────────────────────────────────
async function openDatasetList() {
  userMenuOpen = false;
  document.getElementById('user-menu').classList.add('hidden');
  document.getElementById('datasets-modal').classList.remove('hidden');

  try {
    const datasets = await apiJSON('/api/datasets');
    const list = document.getElementById('datasets-list');
    if (!datasets.length) {
      list.innerHTML = '<div class="no-alerts">No datasets yet. Upload one!</div>';
      return;
    }
    list.innerHTML = datasets.map(d => `
      <div class="ds-item" onclick="loadAndClose('${d.id}')">
        <div class="ds-item-info">
          <div class="ds-item-name">📄 ${d.original_name}</div>
          <div class="ds-item-meta">${d.rows} rows × ${d.cols} cols · ${new Date(d.created_at).toLocaleDateString()}</div>
        </div>
        <button class="ds-item-del" onclick="event.stopPropagation(); deleteDataset('${d.id}')">🗑️</button>
      </div>
    `).join('');
  } catch (err) {
    showToast('Failed to load datasets', 'error');
  }
}

function closeDatasetList() {
  document.getElementById('datasets-modal').classList.add('hidden');
}

async function loadAndClose(id) {
  closeDatasetList();
  await loadDataset(id);
}

async function deleteDataset(id) {
  if (!confirm('Delete this dataset?')) return;
  try {
    await apiJSON(`/api/datasets/${id}`, { method: 'DELETE' });
    showToast('Dataset deleted', 'success');
    openDatasetList();
  } catch (err) {
    showToast('Delete failed: ' + err.message, 'error');
  }
}

// ─── Init event listeners ──────────────────────────────────────────────────────
document.getElementById('clean-op')?.addEventListener('change', onCleanOpChange);
document.getElementById('fill-strategy')?.addEventListener('change', onFillStrategyChange);
document.getElementById('chart-type')?.addEventListener('change', onChartTypeChange);
onCleanOpChange();

// ─── Auto-load the user's most recent dataset on page load ─────────────────────
(async function initDashboard() {
  try {
    const datasets = await apiJSON('/api/datasets');
    if (datasets && datasets.length > 0) {
      // API returns newest first (ORDER BY created_at DESC)
      await loadDataset(datasets[0].id);
      addLog(`Resumed: "${datasets[0].original_name}"`, 'info');
    }
  } catch {
    // No datasets yet — dashboard stays at upload screen
  }
})();
