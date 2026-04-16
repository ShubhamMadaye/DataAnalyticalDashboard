// services/cleaning.js — All data cleaning operations (server-side)

function dropNullRows(data, columns) {
  const before  = data.length;
  const cleaned = data.filter(row =>
    columns.every(col =>
      row[col] !== null && row[col] !== undefined && row[col] !== ''
    )
  );
  return { data: cleaned, message: `Dropped ${before - cleaned.length} row(s) with nulls. ${cleaned.length} rows remain.` };
}

function fillNulls(data, col, strategy, customValue) {
  const vals = data.map(r=>r[col]).filter(v => v!==null && v!==undefined && v!=='');
  const nums = vals.map(Number).filter(v => !isNaN(v));
  let fillVal;

  if      (strategy==='mean'   && nums.length) fillVal = nums.reduce((a,b)=>a+b,0)/nums.length;
  else if (strategy==='median' && nums.length) {
    const s = [...nums].sort((a,b)=>a-b);
    const m = Math.floor(s.length/2);
    fillVal = s.length%2 ? s[m] : (s[m-1]+s[m])/2;
  }
  else if (strategy==='mode') {
    const freq = {};
    vals.forEach(v => freq[v]=(freq[v]||0)+1);
    fillVal = Object.keys(freq).reduce((a,b)=>freq[a]>freq[b]?a:b, vals[0]);
  }
  else if (strategy==='custom') fillVal = customValue;
  else throw new Error(`Unknown fill strategy: ${strategy}`);

  let filled = 0;
  const newData = data.map(row => {
    if (row[col]===null||row[col]===undefined||row[col]==='') { filled++; return {...row,[col]:fillVal}; }
    return row;
  });
  const display = strategy==='custom' ? `"${customValue}"` : `${strategy} (${typeof fillVal==='number'?fillVal.toFixed(4):fillVal})`;
  return { data: newData, message: `Filled ${filled} null(s) in "${col}" with ${display}.` };
}

function removeDuplicates(data) {
  const seen = new Set();
  const cleaned = data.filter(row => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
  return { data: cleaned, message: `Removed ${data.length - cleaned.length} duplicate row(s). ${cleaned.length} remain.` };
}

function normalizeColumn(data, col) {
  const nums = data.map(r=>Number(r[col])).filter(v=>!isNaN(v));
  if (!nums.length) throw new Error(`No numeric values in "${col}"`);
  const min = Math.min(...nums), max = Math.max(...nums), range = max - min;
  const newData = data.map(row => {
    const v = Number(row[col]);
    return { ...row, [col]: isNaN(v) ? row[col] : (range===0 ? 0 : +((v-min)/range).toFixed(6)) };
  });
  return { data: newData, message: `Normalized "${col}" to [0,1] (was [${min}, ${max}]).` };
}

function dropColumn(data, col, columns) {
  const newData    = data.map(row => { const r={...row}; delete r[col]; return r; });
  const newColumns = columns.filter(c => c!==col);
  return { data: newData, columns: newColumns, message: `Dropped column "${col}".` };
}

function renameColumn(data, oldName, newName, columns) {
  if (!newName?.trim())          throw new Error('New column name cannot be empty');
  if (columns.includes(newName)) throw new Error(`Column "${newName}" already exists`);
  const newData    = data.map(row => { const r={...row}; r[newName]=r[oldName]; delete r[oldName]; return r; });
  const newColumns = columns.map(c => c===oldName ? newName : c);
  return { data: newData, columns: newColumns, message: `Renamed "${oldName}" → "${newName}".` };
}

function standardizeText(data, col, caseType) {
  const transforms = {
    upper: v => v.toUpperCase(),
    lower: v => v.toLowerCase(),
    title: v => v.replace(/\b\w/g, c => c.toUpperCase()),
    trim:  v => v.trim()
  };
  const fn = transforms[caseType];
  if (!fn) throw new Error(`Unknown case type: ${caseType}`);
  const newData = data.map(row => ({ ...row, [col]: fn(String(row[col]??'')) }));
  return { data: newData, message: `Applied "${caseType}" case to "${col}".` };
}

function clipOutliers(data, col) {
  const nums = data.map(r=>Number(r[col])).filter(v=>!isNaN(v)).sort((a,b)=>a-b);
  if (nums.length < 4) throw new Error('Not enough data for outlier clipping');
  const q1  = nums[Math.floor(nums.length*0.25)];
  const q3  = nums[Math.floor(nums.length*0.75)];
  const iqr = q3 - q1;
  const lo  = q1 - 1.5*iqr, hi = q3 + 1.5*iqr;
  let clipped = 0;
  const newData = data.map(row => {
    const v = Number(row[col]);
    if (isNaN(v)) return row;
    if (v < lo) { clipped++; return {...row, [col]: lo}; }
    if (v > hi) { clipped++; return {...row, [col]: hi}; }
    return row;
  });
  return { data: newData, message: `Clipped ${clipped} outlier(s) in "${col}" to IQR bounds [${lo.toFixed(3)}, ${hi.toFixed(3)}].` };
}

function oneHotEncode(data, col, columns) {
  const uniqueVals = [...new Set(data.map(r => String(r[col]??'')))];
  const newCols    = uniqueVals.map(v => `${col}_${v}`);
  const newData    = data.map(row => {
    const r = {...row}; delete r[col];
    uniqueVals.forEach((v,i) => { r[newCols[i]] = String(row[col])===v ? 1 : 0; });
    return r;
  });
  const newColumns = columns.filter(c=>c!==col).concat(newCols);
  return { data: newData, columns: newColumns, message: `One-hot encoded "${col}" → ${uniqueVals.length} binary columns.` };
}

function extractDateParts(data, col, parts, columns) {
  const partFns = {
    year:      d => d.getFullYear(),
    month:     d => d.getMonth()+1,
    day:       d => d.getDate(),
    dayofweek: d => d.getDay(),
    hour:      d => d.getHours()
  };
  const newCols  = parts.map(p => `${col}_${p}`);
  const newData  = data.map(row => {
    const r = {...row};
    const d = new Date(row[col]);
    if (!isNaN(d)) {
      parts.forEach(p => { if (partFns[p]) r[`${col}_${p}`] = partFns[p](d); });
    }
    return r;
  });
  const addedCols  = newCols.filter(c => !columns.includes(c));
  const newColumns = [...columns, ...addedCols];
  return { data: newData, columns: newColumns, message: `Extracted [${parts.join(', ')}] from "${col}".` };
}

module.exports = {
  dropNullRows, fillNulls, removeDuplicates, normalizeColumn,
  dropColumn, renameColumn, standardizeText, clipOutliers,
  oneHotEncode, extractDateParts
};
