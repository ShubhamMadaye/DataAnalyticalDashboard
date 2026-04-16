// services/nlquery.js — Natural Language Query Engine (rule-based, broad coverage)
'use strict';

/**
 * Supported natural language patterns (examples):
 *
 *  COUNT / FREQUENCY
 *   "count rows by species"         "how many per department"
 *   "how many rows"                 "total records"
 *   "frequency of gender"           "distribution of age"
 *
 *  AGGREGATION
 *   "average salary"                "what is the mean price?"
 *   "average salary by department"  "mean income grouped by city"
 *   "sum revenue by region"         "total sales per category"
 *   "max score"                     "minimum temperature"
 *   "median age"                    "std salary"
 *
 *  FILTER / WHERE
 *   "show rows where age > 30"      "filter price <= 100"
 *   "find rows where name contains john"
 *   "rows with null salary"         "missing values in age"
 *   "age between 20 and 40"         "salary between 50000 and 80000"
 *
 *  SORT / RANKING
 *   "top 10 by salary"              "bottom 5 by score"
 *   "sort by age"                   "order by price descending"
 *
 *  UNIQUE / DISTINCT
 *   "unique species"                "distinct countries"
 *   "how many unique cities"        "list all categories"
 *
 *  DESCRIPTIVE STATS
 *   "describe salary"               "stats for age"
 *   "outliers in price"             "percentile 95 of salary"
 *
 *  CORRELATION
 *   "correlate age with salary"     "correlation between price and rating"
 *
 *  SCHEMA
 *   "show columns"                  "list all columns"
 *   "show 20 rows"                  "display first 50 rows"
 *
 *  MOST / LEAST COMMON
 *   "most common species"           "least common category"
 */

function executeQuery(query, data, columns, columnTypes) {
  if (!query || !data.length) return err('No data loaded.');

  const raw = query.trim();
  const q   = normalize(raw);         // normalized lower-case version

  // ── SCHEMA: show columns ────────────────────────────────────────────────────
  if (/^(show|list|display|what are the?)\s+(all\s+)?columns?/i.test(q) ||
      q === 'columns' || q === 'schema') {
    return {
      type: 'table', title: 'Dataset Columns',
      rows: columns.map(c => ({ column: c, type: columnTypes[c] || '?' })),
      cols: ['column', 'type']
    };
  }

  // ── TOTAL ROW COUNT ──────────────────────────────────────────────────────────
  if (/^(how many rows|total rows?|row count|count rows?|how many records?)$/i.test(q)) {
    return { type: 'scalar', title: 'Total Rows', value: data.length.toLocaleString() };
  }

  // ── SHOW N ROWS ───────────────────────────────────────────────────────────────
  const showN = q.match(/(?:show|display|give me|list)\s+(?:first\s+)?(\d+)\s+rows?/i);
  if (showN) {
    const n = Math.min(parseInt(showN[1]), 1000);
    return { type: 'table', title: `First ${n} Rows`, rows: data.slice(0, n), cols: columns };
  }

  // ── MOST / LEAST COMMON ───────────────────────────────────────────────────────
  const mostLeast = q.match(/^(most|least)\s+common\s+(.+)$/i);
  if (mostLeast) {
    const dir = mostLeast[1].toLowerCase();
    const col = findCol(mostLeast[2].trim(), columns);
    if (!col) return colNotFound(mostLeast[2].trim(), columns);
    const freq = countFreq(data, col);
    const rows = Object.entries(freq)
      .map(([v, c]) => ({ [col]: v, count: c }))
      .sort((a, b) => dir === 'most' ? b.count - a.count : a.count - b.count)
      .slice(0, 15);
    return { type: 'table', title: `${dir === 'most' ? 'Most' : 'Least'} common values in "${col}"`, rows, cols: [col, 'count'] };
  }

  // ── TOP / BOTTOM N BY COL ────────────────────────────────────────────────────
  const topBot = q.match(/^(top|bottom|best|worst|highest|lowest)\s+(\d+)\s+(?:by\s+)?(.+)$/i);
  if (topBot) {
    const dir = ['bottom', 'worst', 'lowest'].includes(topBot[1].toLowerCase()) ? 'asc' : 'desc';
    const n   = parseInt(topBot[2]);
    const col = findCol(topBot[3].trim(), columns);
    if (!col) return colNotFound(topBot[3].trim(), columns);
    const sorted = [...data].sort((a, b) => {
      const va = Number(a[col]), vb = Number(b[col]);
      return dir === 'desc' ? vb - va : va - vb;
    });
    return { type: 'table', title: `${topBot[1]} ${n} by "${col}"`, rows: sorted.slice(0, n), cols: columns };
  }

  // ── SORT / ORDER BY ───────────────────────────────────────────────────────────
  const sortBy = q.match(/^(?:sort|order)\s+by\s+(.+?)(?:\s+(asc(?:ending)?|desc(?:ending)?))?$/i);
  if (sortBy) {
    const col = findCol(sortBy[1].trim(), columns);
    if (!col) return colNotFound(sortBy[1].trim(), columns);
    const dir = /desc/i.test(sortBy[2] || '') ? 'desc' : 'asc';
    const sorted = [...data].sort((a, b) => {
      const va = Number(a[col]), vb = Number(b[col]);
      if (!isNaN(va) && !isNaN(vb)) return dir === 'desc' ? vb - va : va - vb;
      return dir === 'desc'
        ? String(b[col] ?? '').localeCompare(String(a[col] ?? ''))
        : String(a[col] ?? '').localeCompare(String(b[col] ?? ''));
    });
    return {
      type: 'table',
      title: `Data sorted by "${col}" (${dir === 'desc' ? 'descending' : 'ascending'})`,
      rows: sorted.slice(0, 500), cols: columns
    };
  }

  // ── NULL / MISSING VALUE QUERIES ──────────────────────────────────────────────
  const nullQ = q.match(/(?:null|missing|empty|blank)\s+(?:values?\s+in\s+)?(.+)|(?:rows?\s+with\s+(?:null|missing)\s+)(.+)/i);
  if (nullQ) {
    const colStr = (nullQ[1] || nullQ[2]).trim();
    const col = findCol(colStr, columns);
    if (!col) return colNotFound(colStr, columns);
    const nullRows = data.filter(r => r[col] === null || r[col] === undefined || r[col] === '');
    const pct = ((nullRows.length / data.length) * 100).toFixed(1);
    if (nullRows.length === 0)
      return { type: 'scalar', title: `Null values in "${col}"`, value: `0 (column is complete ✓)` };
    return {
      type: 'table',
      title: `Rows where "${col}" is null (${nullRows.length} = ${pct}%)`,
      rows: nullRows.slice(0, 200), cols: columns
    };
  }

  // ── BETWEEN RANGE ─────────────────────────────────────────────────────────────
  const between = q.match(/(.+?)\s+between\s+([0-9.-]+)\s+and\s+([0-9.-]+)/i);
  if (between) {
    const col = findCol(between[1].trim(), columns);
    if (!col) return colNotFound(between[1].trim(), columns);
    const lo = parseFloat(between[2]), hi = parseFloat(between[3]);
    const filtered = data.filter(r => { const v = Number(r[col]); return !isNaN(v) && v >= lo && v <= hi; });
    return {
      type: 'table',
      title: `"${col}" between ${lo} and ${hi} (${filtered.length} rows)`,
      rows: filtered.slice(0, 500), cols: columns
    };
  }

  // ── WHERE / FILTER ────────────────────────────────────────────────────────────
  const where = q.match(
    /(?:show\s+rows?\s+where|filter\s+rows?\s+where|find\s+rows?\s+where|get\s+rows?\s+where|rows?\s+where|filter|where)\s+(.+?)\s*(>=|<=|!=|>|<|=|contains|startswith|endswith|is not|is)\s*(.+)$/i
  );
  if (where) {
    const col = findCol(where[1].trim(), columns);
    if (!col) return colNotFound(where[1].trim(), columns);
    const op  = where[2].trim();
    const val = where[3].trim().replace(/^['"]|['"]$/g, '');
    const filtered = data.filter(row => compareValue(row[col], op, val));
    return {
      type: 'table',
      title: `Rows where "${col}" ${op} "${val}" (${filtered.length} rows)`,
      rows: filtered.slice(0, 500), cols: columns
    };
  }

  // ── COUNT BY ──────────────────────────────────────────────────────────────────
  const countBy = q.match(/(?:count\s+(?:rows?\s+)?by|how\s+many\s+(?:per|by|for each)|frequency\s+(?:of|by)|distribution\s+of|group\s+by)\s+(.+)$/i);
  if (countBy) {
    const col = findCol(countBy[1].trim(), columns);
    if (!col) return colNotFound(countBy[1].trim(), columns);
    const freq = countFreq(data, col);
    const rows = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([v, c]) => ({ [col]: v, count: c }));
    return { type: 'table', title: `Count by "${col}"`, rows, cols: [col, 'count'] };
  }

  // ── CORRELATION ────────────────────────────────────────────────────────────────
  const corrQ = q.match(/(?:correlat(?:e|ion)|corr)\s+(.+?)\s+(?:with|and|vs\.?)\s+(.+)$/i);
  if (corrQ) {
    const colA = findCol(corrQ[1].trim(), columns);
    const colB = findCol(corrQ[2].trim(), columns);
    if (!colA) return colNotFound(corrQ[1].trim(), columns);
    if (!colB) return colNotFound(corrQ[2].trim(), columns);
    const pairs = data.reduce((acc, r) => {
      const a = Number(r[colA]), b = Number(r[colB]);
      if (!isNaN(a) && !isNaN(b)) acc.push([a, b]);
      return acc;
    }, []);
    if (pairs.length < 5) return err(`Not enough numeric rows to compute correlation (need ≥ 5, got ${pairs.length}).`);
    const corr = pearson(pairs.map(p => p[0]), pairs.map(p => p[1]));
    const strength = Math.abs(corr) > 0.7 ? 'strong' : Math.abs(corr) > 0.4 ? 'moderate' : 'weak';
    const direction = corr > 0 ? 'positive' : 'negative';
    return {
      type: 'scalar',
      title: `Pearson correlation: "${colA}" vs "${colB}"`,
      value: `${corr.toFixed(4)} (${strength} ${direction} correlation, n=${pairs.length})`
    };
  }

  // ── CORRELATION MATRIX: correlate all ─────────────────────────────────────────
  if (/^(?:correlation\s+matrix|all\s+correlations?|corr\s+all)$/i.test(q)) {
    const numCols = columns.filter(c => columnTypes[c] === 'numeric');
    if (numCols.length < 2) return err('Need at least 2 numeric columns for a correlation matrix.');
    const rows = [];
    for (const a of numCols) {
      const row = { column: a };
      for (const b of numCols) {
        const pairs = data.reduce((acc, r) => {
          const va = Number(r[a]), vb = Number(r[b]);
          if (!isNaN(va) && !isNaN(vb)) acc.push([va, vb]);
          return acc;
        }, []);
        row[b] = pairs.length >= 3 ? pearson(pairs.map(p => p[0]), pairs.map(p => p[1])).toFixed(3) : 'N/A';
      }
      rows.push(row);
    }
    return { type: 'table', title: 'Correlation Matrix (Pearson)', rows, cols: ['column', ...numCols] };
  }

  // ── OUTLIERS ───────────────────────────────────────────────────────────────────
  const outlierQ = q.match(/^(?:outliers?\s+in|show\s+outliers\s+(?:in|for)|find\s+outliers\s+(?:in|for)?)\s+(.+)$/i);
  if (outlierQ) {
    const col = findCol(outlierQ[1].trim(), columns);
    if (!col) return colNotFound(outlierQ[1].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (nums.length < 4) return err(`"${col}" has too few numeric values to detect outliers.`);
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const std  = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
    const lo   = mean - 3 * std, hi = mean + 3 * std;
    const outliers = data.filter(r => { const v = Number(r[col]); return !isNaN(v) && (v < lo || v > hi); });
    return {
      type: 'table',
      title: `Outliers in "${col}" (3σ rule, mean=${mean.toFixed(2)}, std=${std.toFixed(2)}) — ${outliers.length} row(s)`,
      rows: outliers.slice(0, 200), cols: columns
    };
  }

  // ── PERCENTILE ────────────────────────────────────────────────────────────────
  const pctQ = q.match(/^(?:percentile|p)\s*(\d+)\s+(?:of\s+)?(.+)$/i);
  if (pctQ) {
    const p   = Math.min(100, Math.max(0, parseInt(pctQ[1])));
    const col = findCol(pctQ[2].trim(), columns);
    if (!col) return colNotFound(pctQ[2].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v)).sort((a, b) => a - b);
    if (!nums.length) return err(`"${col}" has no numeric values.`);
    const idx = Math.ceil((p / 100) * nums.length) - 1;
    const val = nums[Math.max(0, idx)];
    return { type: 'scalar', title: `${p}th percentile of "${col}"`, value: val };
  }

  // ── MEDIAN ────────────────────────────────────────────────────────────────────
  const medianQ = q.match(/^(?:median|mid)\s+(.+)$/i);
  if (medianQ) {
    const col = findCol(medianQ[1].trim(), columns);
    if (!col) return colNotFound(medianQ[1].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v)).sort((a, b) => a - b);
    if (!nums.length) return err(`"${col}" has no numeric values.`);
    const mid = Math.floor(nums.length / 2);
    const median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
    return { type: 'scalar', title: `Median of "${col}"`, value: median.toFixed(4) };
  }

  // ── STD / STANDARD DEVIATION ──────────────────────────────────────────────────
  const stdQ = q.match(/^(?:std(?:ev)?|standard\s+deviation\s+(?:of\s+)?|variance\s+(?:of\s+)?)\s*(.+)$/i);
  if (stdQ) {
    const col = findCol(stdQ[1].trim(), columns);
    if (!col) return colNotFound(stdQ[1].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (!nums.length) return err(`"${col}" has no numeric values.`);
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const std  = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
    return { type: 'scalar', title: `Std deviation of "${col}"`, value: `${std.toFixed(4)} (mean: ${mean.toFixed(4)})` };
  }

  // ── AVERAGE / MEAN BY GROUP ────────────────────────────────────────────────────
  const avgBy = q.match(/(?:average|mean|avg)\s+(?:of\s+)?(.+?)\s+(?:by|per|grouped\s+by|for\s+each)\s+(.+)$/i);
  if (avgBy) {
    const col   = findCol(avgBy[1].trim(), columns);
    const group = findCol(avgBy[2].trim(), columns);
    if (!col)   return colNotFound(avgBy[1].trim(), columns);
    if (!group) return colNotFound(avgBy[2].trim(), columns);
    return aggregateBy(data, col, group, 'mean');
  }

  // ── AVERAGE / MEAN SIMPLE ─────────────────────────────────────────────────────
  const avgSimple = q.match(/(?:average|mean|avg|what(?:'s|\s+is)\s+the\s+(?:average|mean))\s+(?:of\s+)?(.+?)[\s?]*$/i);
  if (avgSimple) {
    const col = findCol(avgSimple[1].trim(), columns);
    if (!col) return colNotFound(avgSimple[1].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (!nums.length) return err(`"${col}" has no numeric values.`);
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    return { type: 'scalar', title: `Mean of "${col}"`, value: mean.toFixed(4) };
  }

  // ── SUM BY GROUP ──────────────────────────────────────────────────────────────
  const sumBy = q.match(/(?:sum|total)\s+(?:of\s+)?(.+?)\s+(?:by|per|grouped\s+by|for\s+each)\s+(.+)$/i);
  if (sumBy) {
    const col   = findCol(sumBy[1].trim(), columns);
    const group = findCol(sumBy[2].trim(), columns);
    if (!col)   return colNotFound(sumBy[1].trim(), columns);
    if (!group) return colNotFound(sumBy[2].trim(), columns);
    return aggregateBy(data, col, group, 'sum');
  }

  // ── SUM SIMPLE ────────────────────────────────────────────────────────────────
  const sumSimple = q.match(/^(?:sum|total\s+(?:of\s+)?|add\s+up)\s+(.+)$/i);
  if (sumSimple) {
    const col = findCol(sumSimple[1].trim(), columns);
    if (!col) return colNotFound(sumSimple[1].trim(), columns);
    const total = data.map(r => Number(r[col])).filter(v => !isNaN(v)).reduce((a, b) => a + b, 0);
    return { type: 'scalar', title: `Sum of "${col}"`, value: total.toLocaleString(undefined, { maximumFractionDigits: 4 }) };
  }

  // ── MAX / MIN ──────────────────────────────────────────────────────────────────
  const maxMin = q.match(/^(max(?:imum)?|min(?:imum)?|highest|lowest|largest|smallest)\s+(?:value\s+(?:of\s+)?)?(?:of\s+)?(.+?)[\s?]*$/i);
  if (maxMin) {
    const fn  = /min|lowest|smallest/i.test(maxMin[1]) ? 'min' : 'max';
    const col = findCol(maxMin[2].trim(), columns);
    if (!col) return colNotFound(maxMin[2].trim(), columns);
    const nums = data.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (!nums.length) return err(`"${col}" has no numeric values.`);
    const val = fn === 'max' ? Math.max(...nums) : Math.min(...nums);
    // Also return the row(s) containing that value
    const matchRows = data.filter(r => Number(r[col]) === val);
    return {
      type: 'table',
      title: `${fn === 'max' ? 'Maximum' : 'Minimum'} of "${col}" = ${val}`,
      rows: matchRows.slice(0, 20), cols: columns
    };
  }

  // ── DESCRIBE / STATS ───────────────────────────────────────────────────────────
  const describe = q.match(/^(?:describe|stats?(?:\s+for)?|summarize|summary\s+(?:of\s+)?|profile\s+(?:of\s+)?)\s+(.+)$/i);
  if (describe) {
    const col = findCol(describe[1].trim(), columns);
    if (!col) return colNotFound(describe[1].trim(), columns);
    const nums  = data.map(r => Number(r[col])).filter(v => !isNaN(v)).sort((a, b) => a - b);
    const nulls = data.filter(r => r[col] === null || r[col] === undefined || r[col] === '').length;
    if (!nums.length) {
      // Categorical describe
      const freq = countFreq(data, col);
      const topVals = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5);
      return {
        type: 'table', title: `Summary: "${col}" (categorical)`,
        rows: [
          { stat: 'Total rows', value: data.length },
          { stat: 'Non-null', value: data.length - nulls },
          { stat: 'Null', value: nulls },
          { stat: 'Unique values', value: Object.keys(freq).length },
          ...topVals.map(([v, c]) => ({ stat: `Value: ${v}`, value: `${c} (${(c / data.length * 100).toFixed(1)}%)` }))
        ], cols: ['stat', 'value']
      };
    }
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const std  = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
    const mid  = Math.floor(nums.length / 2);
    const med  = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
    return {
      type: 'table', title: `Stats for "${col}"`,
      rows: [
        { stat: 'Count',    value: nums.length },
        { stat: 'Null',     value: nulls },
        { stat: 'Mean',     value: mean.toFixed(4) },
        { stat: 'Std Dev',  value: std.toFixed(4) },
        { stat: 'Min',      value: nums[0] },
        { stat: '25%',      value: nums[Math.floor(nums.length * 0.25)] },
        { stat: 'Median',   value: med.toFixed(4) },
        { stat: '75%',      value: nums[Math.floor(nums.length * 0.75)] },
        { stat: 'Max',      value: nums[nums.length - 1] },
      ], cols: ['stat', 'value']
    };
  }

  // ── UNIQUE / DISTINCT ─────────────────────────────────────────────────────────
  const uniqCount = q.match(/^(?:how\s+many\s+unique|count\s+unique|count\s+distinct|number\s+of\s+unique)\s+(.+)$/i);
  if (uniqCount) {
    const col = findCol(uniqCount[1].trim(), columns);
    if (!col) return colNotFound(uniqCount[1].trim(), columns);
    const n = new Set(data.map(r => r[col]).filter(v => v !== null && v !== undefined && v !== '')).size;
    return { type: 'scalar', title: `Unique values in "${col}"`, value: n };
  }

  const uniq = q.match(/^(?:unique|distinct|list\s+(?:all\s+)?|list\s+unique|values?\s+(?:in|of|for))\s+(.+)$/i);
  if (uniq) {
    const col = findCol(uniq[1].trim(), columns);
    if (!col) return colNotFound(uniq[1].trim(), columns);
    const vals = [...new Set(data.map(r => r[col]).filter(v => v !== null && v !== undefined && v !== ''))].sort();
    return { type: 'list', title: `Unique values in "${col}" (${vals.length})`, values: vals };
  }

  // ── FALLBACK: smart suggestions ───────────────────────────────────────────────
  return smartHelp(raw, columns);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function err(message) {
  return { type: 'error', message };
}

function colNotFound(input, columns) {
  // Find the closest column(s) as suggestions
  const suggestions = columns
    .map(c => ({ c, score: similarity(input.toLowerCase(), c.toLowerCase()) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .filter(x => x.score > 0.2)
    .map(x => `"${x.c}"`);

  const hint = suggestions.length
    ? ` Did you mean: ${suggestions.join(', ')}?`
    : ` Available columns: ${columns.slice(0, 8).map(c => `"${c}"`).join(', ')}${columns.length > 8 ? '…' : ''}`;

  return err(`Column "${input}" not found.${hint}`);
}

function smartHelp(query, columns) {
  const numCols = columns.slice(0, 3).map(c => `"${c}"`).join(', ');
  return {
    type: 'error',
    message: `Couldn't understand: "${query}"\n\n` +
      `Try phrases like:\n` +
      `  • average ${columns[0] || 'salary'}\n` +
      `  • count rows by ${columns[0] || 'category'}\n` +
      `  • show rows where ${columns[0] || 'age'} > 30\n` +
      `  • top 10 by ${columns[0] || 'score'}\n` +
      `  • ${columns[0] || 'price'} between 100 and 500\n` +
      `  • describe ${columns[0] || 'salary'}\n` +
      `  • outliers in ${columns[0] || 'salary'}\n` +
      `  • correlate ${columns[0] || 'age'} with ${columns[1] || 'salary'}\n` +
      `  • unique ${columns[0] || 'category'}\n` +
      `  • most common ${columns[0] || 'species'}\n` +
      `  • sort by ${columns[0] || 'date'} descending\n` +
      `  • missing values in ${columns[0] || 'salary'}\n` +
      `  • show columns\n` +
      `  • correlation matrix`
  };
}

/** Column name fuzzy finder: exact → includes → similarity */
function findCol(input, columns) {
  const lo = input.toLowerCase().replace(/['"]/g, '').trim();
  return columns.find(c => c.toLowerCase() === lo) ||
         columns.find(c => c.toLowerCase().includes(lo)) ||
         columns.find(c => lo.includes(c.toLowerCase())) ||
         columns.find(c => similarity(lo, c.toLowerCase()) > 0.65) ||
         null;
}

/** Dice-coefficient similarity between two strings */
function similarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = s => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s[i] + s[i + 1];
      m.set(bg, (m.get(bg) || 0) + 1);
    }
    return m;
  };
  const ma = bigrams(a), mb = bigrams(b);
  let intersection = 0;
  for (const [bg, cnt] of ma) intersection += Math.min(cnt, mb.get(bg) || 0);
  return (2 * intersection) / (a.length - 1 + b.length - 1);
}

function normalize(q) {
  return q
    .toLowerCase()
    .replace(/\?$/, '')                      // remove trailing ?
    .replace(/what(?:'s|\s+is)\s+the\s+/g, '') // "what is the average" → "average"
    .replace(/\bplease\b|\bcan you\b|\bshow me\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function countFreq(data, col) {
  const freq = {};
  data.forEach(r => { const v = String(r[col] ?? 'null'); freq[v] = (freq[v] || 0) + 1; });
  return freq;
}

function compareValue(cellValue, op, targetVal) {
  const n = Number(cellValue), tn = Number(targetVal);
  const str = String(cellValue ?? '').toLowerCase();
  const tv  = targetVal.toLowerCase();
  if (op === '>'        ) return !isNaN(n) && !isNaN(tn) ? n > tn  : str > tv;
  if (op === '<'        ) return !isNaN(n) && !isNaN(tn) ? n < tn  : str < tv;
  if (op === '>='       ) return !isNaN(n) && !isNaN(tn) ? n >= tn : str >= tv;
  if (op === '<='       ) return !isNaN(n) && !isNaN(tn) ? n <= tn : str <= tv;
  if (op === '!='       ) return String(cellValue) !== targetVal;
  if (op === '='        ) return String(cellValue ?? '') === targetVal || (!isNaN(n) && n === tn);
  if (op === 'contains' ) return str.includes(tv);
  if (op === 'startswith') return str.startsWith(tv);
  if (op === 'endswith' ) return str.endsWith(tv);
  if (/^is not$/i.test(op)) return String(cellValue ?? '') !== targetVal;
  if (/^is$/i.test(op)    ) return String(cellValue ?? '') === targetVal;
  return false;
}

function aggregateBy(data, col, group, fn) {
  const map = {};
  data.forEach(r => {
    const g = String(r[group] ?? 'null');
    const v = Number(r[col]);
    if (!map[g]) map[g] = { sum: 0, count: 0 };
    if (!isNaN(v)) { map[g].sum += v; map[g].count++; }
  });
  const rows = Object.entries(map)
    .map(([g, { sum, count }]) => ({
      [group]: g,
      [col]: count ? (fn === 'mean' ? (sum / count).toFixed(4) : sum.toFixed(4)) : 'N/A',
      count
    }))
    .sort((a, b) => parseFloat(b[col]) - parseFloat(a[col]));
  const label = fn === 'mean' ? 'Average' : 'Sum';
  return { type: 'table', title: `${label} of "${col}" by "${group}"`, rows, cols: [group, col, 'count'] };
}

function pearson(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const dx  = Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0));
  const dy  = Math.sqrt(ys.reduce((s, y) => s + (y - my) ** 2, 0));
  return dx === 0 || dy === 0 ? 0 : +(num / (dx * dy)).toFixed(6);
}

module.exports = { executeQuery };
