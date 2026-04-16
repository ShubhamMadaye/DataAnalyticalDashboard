// services/insights.js — Server-side insights engine
const { pearsonCorrelation } = require('./analytics');

function computeSkewness(vals) {
  const n = vals.length;
  if (n < 3) return 0;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const std  = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  if (std === 0) return 0;
  return vals.reduce((s, v) => s + ((v - mean) / std) ** 3, 0) / n;
}

function runInsights(data, columns, columnTypes) {
  const insights = [];
  const n        = data.length;
  const numCols  = columns.filter(c => columnTypes[c] === 'numeric');
  const catCols  = columns.filter(c => columnTypes[c] === 'categorical');

  // 1. Missing values
  columns.forEach(col => {
    const nullCount = data.filter(
      r => r[col] === null || r[col] === undefined || r[col] === ''
    ).length;
    const pct = (nullCount / n) * 100;
    if (pct > 20) {
      insights.push({ type:'warning', severity:4, icon:'⚠️',
        title: `High Missing Values — "${col}"`,
        detail: `${pct.toFixed(1)}% missing (${nullCount} rows). Degrades model performance.`,
        action: `Fill nulls or drop column "${col}" before modelling.` });
    } else if (pct > 0) {
      insights.push({ type:'info', severity:2, icon:'🔍',
        title: `Missing Values — "${col}"`,
        detail: `${nullCount} null(s) (${pct.toFixed(1)}%). Within safe threshold.`,
        action: `Use Fill Null Values → Mean/Median strategy.` });
    }
  });

  // 2. Outliers: IQR + Z-score
  numCols.forEach(col => {
    const vals = data.map(r => Number(r[col])).filter(v => !isNaN(v)).sort((a, b) => a - b);
    if (vals.length < 4) return;
    const q1  = vals[Math.floor(vals.length * 0.25)];
    const q3  = vals[Math.floor(vals.length * 0.75)];
    const iqr = q3 - q1;
    if (iqr > 0) {
      const lo = q1 - 1.5 * iqr, hi = q3 + 1.5 * iqr;
      const cnt = vals.filter(v => v < lo || v > hi).length;
      if (cnt > 0) {
        insights.push({ type: cnt > n * 0.05 ? 'warning':'info', severity: cnt > n*0.05 ? 3:2, icon:'📌',
          title: `Outliers in "${col}"`,
          detail: `${cnt} value(s) (${((cnt/n)*100).toFixed(1)}%) outside IQR [${lo.toFixed(2)}, ${hi.toFixed(2)}].`,
          action: `Clip outliers (Winsorization) or use RobustScaler.` });
      }
    }
    // Z-score extremes
    const mean = vals.reduce((a,b)=>a+b,0)/vals.length;
    const std  = Math.sqrt(vals.reduce((s,v)=>s+(v-mean)**2,0)/vals.length);
    if (std > 0) {
      const extremes = vals.filter(v => Math.abs((v-mean)/std) > 3);
      if (extremes.length) {
        const preview = extremes.slice(0,3).map(v=>v.toFixed(2)).join(', ');
        insights.push({ type:'warning', severity:3, icon:'🚨',
          title: `Z-Score Anomalies in "${col}"`,
          detail: `${extremes.length} value(s) beyond ±3σ (mean=${mean.toFixed(2)}, σ=${std.toFixed(2)}).`,
          action: `Investigate: [${preview}${extremes.length>3?'…':''}]` });
      }
    }
  });

  // 3. Skewness
  numCols.forEach(col => {
    const vals = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (vals.length < 10) return;
    const skew = computeSkewness(vals);
    if (Math.abs(skew) > 1) {
      insights.push({ type:'info', severity:2, icon:'📊',
        title: `Skewed Distribution — "${col}"`,
        detail: `Skewness = ${skew.toFixed(2)} (${skew>0?'right':'left'}-skewed). May violate normality assumptions.`,
        action: `Apply log or sqrt transform to "${col}".` });
    }
  });

  // 4. Multicollinearity
  for (let i = 0; i < numCols.length; i++) {
    for (let j = i+1; j < numCols.length; j++) {
      const colA = numCols[i], colB = numCols[j];
      const pairs = data.reduce((acc, r) => {
        const a = Number(r[colA]), b = Number(r[colB]);
        if (!isNaN(a) && !isNaN(b)) acc.push([a,b]);
        return acc;
      }, []);
      if (pairs.length < 5) continue;
      const r = pearsonCorrelation(pairs.map(p=>p[0]), pairs.map(p=>p[1]));
      if (Math.abs(r) > 0.85) {
        insights.push({ type:'warning', severity:3, icon:'🔗',
          title: `High Correlation — "${colA}" & "${colB}"`,
          detail: `Pearson r = ${r.toFixed(3)}. Multicollinearity can inflate variance in linear models.`,
          action: `Drop one column or apply PCA.` });
      }
    }
  }

  // 5. Class imbalance
  catCols.forEach(col => {
    const freq = {};
    data.forEach(r => { const v = String(r[col]??'null'); freq[v]=(freq[v]||0)+1; });
    const counts = Object.values(freq);
    if (counts.length < 2) return;
    const top    = Math.max(...counts);
    const topVal = Object.keys(freq).find(k => freq[k]===top);
    const pct    = (top/n)*100;
    if (pct > 80) {
      insights.push({ type:'warning', severity:4, icon:'⚖️',
        title: `Class Imbalance — "${col}"`,
        detail: `"${topVal}" = ${pct.toFixed(1)}% of rows. Hurts classifier recall.`,
        action: `Use SMOTE oversampling or class_weight="balanced".` });
    }
  });

  // 6. Low variance
  numCols.forEach(col => {
    const vals = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (vals.length < 5) return;
    const m   = vals.reduce((a,b)=>a+b,0)/vals.length;
    const std = Math.sqrt(vals.reduce((s,v)=>s+(v-m)**2,0)/vals.length);
    const cv  = Math.abs(m) > 1e-9 ? std/Math.abs(m) : std;
    if (cv < 0.01) {
      insights.push({ type:'info', severity:1, icon:'📉',
        title: `Low Variance — "${col}"`,
        detail: `CV = ${(cv*100).toFixed(3)}%. Near-constant, adds minimal information.`,
        action: `Consider dropping "${col}" to reduce noise.` });
    }
  });

  // 7. Data drift (first half vs second half mean)
  numCols.forEach(col => {
    const vals = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (vals.length < 20) return;
    const half = Math.floor(vals.length/2);
    const m1   = vals.slice(0,half).reduce((a,b)=>a+b,0)/half;
    const m2   = vals.slice(half).reduce((a,b)=>a+b,0)/(vals.length-half);
    const drift= Math.abs(m2-m1)/(Math.abs(m1)||1);
    if (drift > 0.3) {
      insights.push({ type:'warning', severity:3, icon:'📈',
        title: `Data Drift in "${col}"`,
        detail: `Mean shifted ${(drift*100).toFixed(1)}%: first half=${m1.toFixed(2)}, second=${m2.toFixed(2)}.`,
        action: `Investigate row ordering — may indicate temporal drift.` });
    }
  });

  if (!insights.length) {
    insights.push({ type:'success', severity:0, icon:'✅',
      title: 'Dataset Looks Clean!',
      detail: 'No major issues — low nulls, no heavy skew, no strong multicollinearity.',
      action: 'Ready to proceed to model training.' });
  }

  insights.sort((a,b) => b.severity - a.severity);
  return insights;
}

module.exports = { runInsights };
