// public/js/charts.js — Chart rendering with Chart.js + trend lines
let currentChart = null;

const PALETTE = [
  '#6366f1','#06b6d4','#10b981','#f59e0b','#ef4444','#8b5cf6',
  '#ec4899','#14b8a6','#f97316','#3b82f6','#a855f7','#22d3ee'
];

function destroyChart() {
  if (currentChart) { currentChart.destroy(); currentChart = null; }
}

function renderBar(ctx, data, col) {
  destroyChart();
  const freq = {};
  data.forEach(r => { const v = String(r[col] ?? 'null'); freq[v] = (freq[v] || 0) + 1; });
  const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 30);
  currentChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sorted.map(e => e[0]),
      datasets: [{ label: col, data: sorted.map(e => e[1]),
        backgroundColor: sorted.map((_, i) => PALETTE[i % PALETTE.length] + '99'),
        borderColor: sorted.map((_, i) => PALETTE[i % PALETTE.length]),
        borderWidth: 1, borderRadius: 4 }]
    },
    options: chartOpts(`Counts of "${col}"`)
  });
}

function renderLine(ctx, data, xCol, yCol) {
  destroyChart();
  const pts = data.map(r => ({ x: r[xCol], y: Number(r[yCol]) })).filter(p => !isNaN(p.y));
  const datasets = [{
    label: `${yCol} vs ${xCol}`, data: pts.map(p => p.y),
    borderColor: PALETTE[0], backgroundColor: PALETTE[0] + '22',
    fill: true, tension: 0.3, pointRadius: 2, borderWidth: 2
  }];
  // Trend line
  if (pts.length >= 3) {
    const xs = pts.map((_, i) => i), ys = pts.map(p => p.y);
    const trend = linearRegression(xs, ys);
    datasets.push({
      label: 'Trend', data: xs.map(x => trend.slope * x + trend.intercept),
      borderColor: '#f59e0b', borderDash: [6, 4], borderWidth: 2,
      pointRadius: 0, fill: false
    });
  }
  currentChart = new Chart(ctx, {
    type: 'line',
    data: { labels: pts.map(p => p.x), datasets },
    options: chartOpts(`${yCol} vs ${xCol}`)
  });
}

function renderPie(ctx, data, col, isDoughnut) {
  destroyChart();
  const freq = {};
  data.forEach(r => { const v = String(r[col] ?? 'null'); freq[v] = (freq[v] || 0) + 1; });
  const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 15);
  currentChart = new Chart(ctx, {
    type: isDoughnut ? 'doughnut' : 'pie',
    data: {
      labels: sorted.map(e => e[0]),
      datasets: [{ data: sorted.map(e => e[1]),
        backgroundColor: sorted.map((_, i) => PALETTE[i % PALETTE.length] + 'cc'),
        borderColor: 'rgba(0,0,0,0.2)', borderWidth: 1 }]
    },
    options: { responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'right', labels: { color: '#94a3b8', font: { size: 11 } } } } }
  });
}

function renderScatter(ctx, data, xCol, yCol, colorCol) {
  destroyChart();
  const useColor = colorCol && colorCol !== '__none__';
  if (useColor) {
    const groups = {};
    data.forEach(r => {
      const g = String(r[colorCol] ?? 'other');
      if (!groups[g]) groups[g] = [];
      const x = Number(r[xCol]), y = Number(r[yCol]);
      if (!isNaN(x) && !isNaN(y)) groups[g].push({ x, y });
    });
    const datasets = Object.keys(groups).slice(0, 12).map((g, i) => ({
      label: g, data: groups[g],
      backgroundColor: PALETTE[i % PALETTE.length] + 'aa',
      borderColor: PALETTE[i % PALETTE.length],
      pointRadius: 4, borderWidth: 1
    }));
    currentChart = new Chart(ctx, { type: 'scatter', data: { datasets }, options: chartOpts(`${yCol} vs ${xCol}`) });
  } else {
    const pts = data.map(r => ({ x: Number(r[xCol]), y: Number(r[yCol]) })).filter(p => !isNaN(p.x) && !isNaN(p.y));
    currentChart = new Chart(ctx, {
      type: 'scatter',
      data: { datasets: [{ label: `${yCol} vs ${xCol}`, data: pts,
        backgroundColor: PALETTE[0] + 'aa', borderColor: PALETTE[0], pointRadius: 4, borderWidth: 1 }] },
      options: chartOpts(`${yCol} vs ${xCol}`)
    });
  }
}

function renderHistogram(ctx, data, col, bins) {
  destroyChart();
  const vals = data.map(r => Number(r[col])).filter(v => !isNaN(v));
  if (!vals.length) return;
  const min = Math.min(...vals), max = Math.max(...vals);
  const step = (max - min) / bins || 1;
  const buckets = new Array(bins).fill(0);
  vals.forEach(v => { let idx = Math.floor((v - min) / step); if (idx >= bins) idx = bins - 1; buckets[idx]++; });
  const labels = buckets.map((_, i) => (min + i * step).toFixed(1));
  currentChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: `Histogram of ${col}`, data: buckets,
        backgroundColor: PALETTE[1] + '88', borderColor: PALETTE[1], borderWidth: 1, borderRadius: 2 }]
    },
    options: chartOpts(`Histogram — ${col}`)
  });
}

function chartOpts(title) {
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: '#94a3b8', font: { size: 11, family: 'Inter' } } },
      title: { display: true, text: title, color: '#cbd5e1', font: { size: 13, family: 'Inter', weight: 600 } }
    },
    scales: {
      x: { ticks: { color: '#64748b', font: { size: 10 } }, grid: { color: 'rgba(99,102,241,0.08)' } },
      y: { ticks: { color: '#64748b', font: { size: 10 } }, grid: { color: 'rgba(99,102,241,0.08)' } }
    }
  };
}

function linearRegression(xs, ys) {
  const n = xs.length;
  const sx = xs.reduce((a, b) => a + b, 0), sy = ys.reduce((a, b) => a + b, 0);
  const sxx = xs.reduce((a, x) => a + x * x, 0);
  const sxy = xs.reduce((a, x, i) => a + x * ys[i], 0);
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx) || 0;
  const intercept = (sy - slope * sx) / n;
  return { slope, intercept };
}

function downloadChart() {
  const canvas = document.getElementById('main-chart');
  if (!canvas) return;
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'datalens_chart.png';
  a.click();
}
