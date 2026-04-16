// services/analytics.js — Column-type detection & statistics

function detectColumnTypes(data) {
  if (!data.length) return {};
  const columns = Object.keys(data[0]);
  const types   = {};
  const sample  = data.slice(0, Math.min(200, data.length));

  columns.forEach(col => {
    const nonEmpty = sample
      .map(r => r[col])
      .filter(v => v !== null && v !== undefined && v !== '');
    const numericCount = nonEmpty.filter(
      v => !isNaN(Number(v)) && String(v).trim() !== ''
    ).length;
    types[col] =
      nonEmpty.length > 0 && numericCount / nonEmpty.length > 0.8
        ? 'numeric'
        : 'categorical';
  });
  return types;
}

function getStats(data, columns, columnTypes) {
  const n = data.length;
  let nulls = 0;

  columns.forEach(col => {
    data.forEach(r => {
      if (r[col] === null || r[col] === undefined || r[col] === '') nulls++;
    });
  });

  const seen = new Set();
  let duplicateRows = 0;
  data.forEach(row => {
    const key = JSON.stringify(row);
    if (seen.has(key)) duplicateRows++;
    else seen.add(key);
  });

  const total       = n * columns.length;
  const completeness =
    total > 0 ? +((total - nulls) / total * 100).toFixed(1) : 100;
  const numericCols     = columns.filter(c => columnTypes[c] === 'numeric').length;
  const categoricalCols = columns.filter(c => columnTypes[c] === 'categorical').length;

  return { rows: n, cols: columns.length, nulls, duplicateRows,
           completeness, numericCols, categoricalCols };
}

function getColumnStatistics(data, columns, columnTypes) {
  const n = data.length;
  return columns.map(col => {
    const type    = columnTypes[col];
    const vals    = data.map(r => r[col]);
    const nonNull = vals.filter(
      v => v !== null && v !== undefined && v !== ''
    );
    const nullCount = n - nonNull.length;
    const unique    = new Set(nonNull.map(String)).size;

    let min = null, max = null, mean = null, stdDev = null, median = null;
    if (type === 'numeric') {
      const nums = nonNull.map(Number).filter(v => !isNaN(v));
      if (nums.length) {
        min  = Math.min(...nums);
        max  = Math.max(...nums);
        mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        stdDev = Math.sqrt(
          nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length
        );
        const sorted = [...nums].sort((a, b) => a - b);
        const mid    = Math.floor(sorted.length / 2);
        median = sorted.length % 2
          ? sorted[mid]
          : (sorted[mid - 1] + sorted[mid]) / 2;
      }
    }
    return {
      col, type,
      nonNull: nonNull.length, nullCount,
      nullPct: +((nullCount / n) * 100).toFixed(1),
      unique, min, max, mean, stdDev, median
    };
  });
}

function pearsonCorrelation(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const dx  = Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0));
  const dy  = Math.sqrt(ys.reduce((s, y) => s + (y - my) ** 2, 0));
  return dx === 0 || dy === 0 ? 0 : num / (dx * dy);
}

function getCorrelationMatrix(data, numericCols) {
  const matrix = {};
  numericCols.forEach(colA => {
    matrix[colA] = {};
    numericCols.forEach(colB => {
      if (colA === colB) { matrix[colA][colB] = 1; return; }
      const pairs = data.reduce((acc, r) => {
        const a = Number(r[colA]), b = Number(r[colB]);
        if (!isNaN(a) && !isNaN(b)) acc.push([a, b]);
        return acc;
      }, []);
      matrix[colA][colB] =
        pairs.length >= 5
          ? +(pearsonCorrelation(pairs.map(p => p[0]), pairs.map(p => p[1])).toFixed(4))
          : 0;
    });
  });
  return matrix;
}

module.exports = {
  detectColumnTypes, getStats, getColumnStatistics,
  pearsonCorrelation, getCorrelationMatrix
};
