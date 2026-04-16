// routes/datasets.js — All dataset CRUD + operations
const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const XLSX = require('xlsx');

const { pool } = require('../db/init');
const upload = require('../middleware/upload');
const { requireAuth, logAudit } = require('../middleware/auth');
const { parseFile } = require('../services/parser');
const { detectColumnTypes, getStats, getColumnStatistics, getCorrelationMatrix } = require('../services/analytics');
const { runInsights } = require('../services/insights');
const { getMLSuggestion, prepareCodeForExecution } = require('../services/mlSuggestions');
const { executeQuery } = require('../services/nlquery');
const cleaning = require('../services/cleaning');

const PROCESSED_DIR = path.join(__dirname, '..', 'uploads', 'processed');
const SAMPLES_DIR = path.join(__dirname, '..', 'public', 'datasets');
fs.mkdirSync(PROCESSED_DIR, { recursive: true });

// ── In-memory cache (key = dataset id) ──────────────────────────────────────
const cache = new Map();

async function loadDataset(id) {
  if (cache.has(id)) return cache.get(id);

  const [rows] = await pool.query('SELECT * FROM datasets WHERE id = ?', [id]);
  const meta = rows[0];
  if (!meta) throw new Error('Dataset not found');

  const processedPath = meta.processed_path;
  if (!processedPath || !fs.existsSync(processedPath))
    throw new Error('Processed data file missing — please re-upload');

  const raw = JSON.parse(fs.readFileSync(processedPath, 'utf8'));
  const columns = Object.keys(raw[0]);
  const columnTypes = typeof meta.columns_info === 'string' ? JSON.parse(meta.columns_info || '{}') : (meta.columns_info || {});
  const entry = { data: raw, rawData: raw, columns, columnTypes, filename: meta.original_name };
  cache.set(id, entry);
  return entry;
}

async function saveDataset(id, entry) {
  cache.set(id, entry);
  const [rows] = await pool.query('SELECT processed_path FROM datasets WHERE id = ?', [id]);
  const meta = rows[0];
  if (meta?.processed_path) {
    fs.writeFileSync(meta.processed_path, JSON.stringify(entry.data));
  }
  // Update metadata
  await pool.query(
    'UPDATE datasets SET \`rows\`=?, \`cols\`=?, columns_info=?, last_accessed=CURRENT_TIMESTAMP WHERE id=?',
    [entry.data.length, entry.columns.length, JSON.stringify(entry.columnTypes), id]
  );
}

async function processAndStore(rawData, originalName, userId, givenId) {
  const id = givenId || uuidv4();
  const columns = Object.keys(rawData[0]);
  const columnTypes = detectColumnTypes(rawData);
  const processedPath = path.join(PROCESSED_DIR, `${id}.json`);

  fs.writeFileSync(processedPath, JSON.stringify(rawData));

  await pool.query(`
    REPLACE INTO datasets
      (id, user_id, original_name, file_path, processed_path, \`rows\`, \`cols\`, columns_info)
    VALUES (?,?,?,?,?,?,?,?)
  `, [id, userId, originalName, '', processedPath, rawData.length, columns.length, JSON.stringify(columnTypes)]);

  const entry = { data: rawData, rawData, columns, columnTypes, filename: originalName };
  cache.set(id, entry);
  return { id, entry };
}

// ══ Routes ══════════════════════════════════════════════════════════════════

// POST /api/datasets/upload
router.post('/upload', requireAuth(['admin', 'analyst']), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const rawData = parseFile(req.file.path, req.file.originalname);
    const { id, entry } = await processAndStore(rawData, req.file.originalname, req.user.id);
    await pool.query('UPDATE datasets SET file_path=? WHERE id=?', [req.file.path, id]);
    await logAudit(req.user.id, 'upload', id, { originalName: req.file.originalname, rows: rawData.length }, req.ip);
    res.json({ id, filename: req.file.originalname, rows: entry.data.length, cols: entry.columns.length });
  } catch (err) {
    fs.unlink(req.file.path, () => { });
    res.status(422).json({ error: 'Parse error: ' + err.message });
  }
});

// POST /api/datasets/sample/:name
router.post('/sample/:name', requireAuth(), async (req, res) => {
  const name = req.params.name.replace(/[^a-z0-9_-]/gi, '');
  const csvPath = path.join(SAMPLES_DIR, `${name}.csv`);
  if (!fs.existsSync(csvPath)) return res.status(404).json({ error: 'Sample not found' });
  try {
    const rawData = parseFile(csvPath, `${name}.csv`);
    const { id, entry } = await processAndStore(rawData, `${name}.csv`, req.user.id);
    res.json({ id, filename: `${name}.csv`, rows: entry.data.length, cols: entry.columns.length });
  } catch (err) {
    res.status(422).json({ error: err.message });
  }
});

// GET /api/datasets — list user's datasets
router.get('/', requireAuth(), async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  try {
    const [rows] = isAdmin
      ? await pool.query('SELECT d.*, u.name as owner FROM datasets d JOIN users u ON d.user_id=u.id ORDER BY d.created_at DESC')
      : await pool.query('SELECT * FROM datasets WHERE user_id=? ORDER BY created_at DESC', [req.user.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/datasets/:id — full data + stats
router.get('/:id', requireAuth(), async (req, res) => {
  try {
    const entry = await loadDataset(req.params.id);
    const [metaRows] = await pool.query('SELECT user_id FROM datasets WHERE id=?', [req.params.id]);
    const meta = metaRows[0];

    if (req.user.role !== 'admin' && meta.user_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    await pool.query('UPDATE datasets SET last_accessed=CURRENT_TIMESTAMP WHERE id=?', [req.params.id]);
    const stats = getStats(entry.data, entry.columns, entry.columnTypes);
    const colStats = getColumnStatistics(entry.data, entry.columns, entry.columnTypes);
    const numCols = entry.columns.filter(c => entry.columnTypes[c] === 'numeric');
    const corrMatrix = numCols.length >= 2 ? getCorrelationMatrix(entry.data, numCols) : {};

    res.json({
      id: req.params.id,
      filename: entry.filename,
      columns: entry.columns,
      columnTypes: entry.columnTypes,
      data: entry.data.slice(0, 1000),  // cap at 1000 rows for preview
      totalRows: entry.data.length,
      stats, colStats, corrMatrix
    });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// POST /api/datasets/:id/clean
router.post('/:id/clean', requireAuth(['admin', 'analyst']), async (req, res) => {
  try {
    const entry = await loadDataset(req.params.id);
    const { op, col, strategy, customValue, caseType, parts, newName } = req.body;
    let result;

    if (op === 'drop-nulls') result = cleaning.dropNullRows(entry.data, entry.columns);
    else if (op === 'fill-nulls') result = cleaning.fillNulls(entry.data, col, strategy, customValue);
    else if (op === 'remove-duplicates') result = cleaning.removeDuplicates(entry.data);
    else if (op === 'normalize') result = cleaning.normalizeColumn(entry.data, col);
    else if (op === 'drop-column') result = cleaning.dropColumn(entry.data, col, entry.columns);
    else if (op === 'rename-column') result = cleaning.renameColumn(entry.data, col, newName, entry.columns);
    else if (op === 'standardize-text') result = cleaning.standardizeText(entry.data, col, caseType);
    else if (op === 'clip-outliers') result = cleaning.clipOutliers(entry.data, col);
    else if (op === 'one-hot-encode') result = cleaning.oneHotEncode(entry.data, col, entry.columns);
    else if (op === 'extract-date') result = cleaning.extractDateParts(entry.data, col, parts || ['year', 'month'], entry.columns);
    else if (op === 'reset') { entry.data = [...entry.rawData]; result = { data: entry.data, message: 'Reset to original data.' }; }
    else return res.status(400).json({ error: `Unknown op: ${op}` });

    entry.data = result.data;
    entry.columns = result.columns || entry.columns;
    entry.columnTypes = detectColumnTypes(entry.data);
    await saveDataset(req.params.id, entry);
    await logAudit(req.user.id, 'clean', req.params.id, { op, col }, req.ip);

    res.json({
      message: result.message,
      rows: entry.data.length,
      cols: entry.columns.length,
      columns: entry.columns,
      columnTypes: entry.columnTypes
    });
  } catch (err) {
    res.status(422).json({ error: err.message });
  }
});

// GET /api/datasets/:id/insights
router.get('/:id/insights', requireAuth(), async (req, res) => {
  try {
    const entry = await loadDataset(req.params.id);
    const insights = runInsights(entry.data, entry.columns, entry.columnTypes);
    const ml = getMLSuggestion(entry.data, entry.columns, entry.columnTypes);
    res.json({ insights, ml });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// POST /api/datasets/:id/query
router.post('/:id/query', requireAuth(), async (req, res) => {
  const { query } = req.body;
  if (!query?.trim()) return res.status(400).json({ error: 'Query cannot be empty' });
  try {
    const entry = await loadDataset(req.params.id);
    const result = executeQuery(query, entry.data, entry.columns, entry.columnTypes);
    await logAudit(req.user.id, 'query', req.params.id, { query }, req.ip);
    res.json(result);
  } catch (err) {
    res.status(422).json({ error: err.message });
  }
});

// POST /api/datasets/:id/run-ml
router.post('/:id/run-ml', requireAuth(['admin', 'analyst']), async (req, res) => {
  const { modelId, targetCol } = req.body;
  if (!modelId) return res.status(400).json({ error: 'modelId is required' });

  try {
    const entry = await loadDataset(req.params.id);
    const tempCsvPath = path.join(PROCESSED_DIR, `${req.params.id}-${Date.now()}.csv`);
    const pyPath = path.join(PROCESSED_DIR, `run-${req.params.id}-${Date.now()}.py`);

    // Write data to CSV using XLSX
    const ws = XLSX.utils.json_to_sheet(entry.data);
    const csv = XLSX.utils.sheet_to_csv(ws);
    fs.writeFileSync(tempCsvPath, csv);

    // Pass the path as-is — prepareCodeForExecution wraps it in a Python r'' raw string
    const pyCode = prepareCodeForExecution(modelId, targetCol || '', tempCsvPath);
    fs.writeFileSync(pyPath, pyCode);

    const { exec } = require('child_process');

    function runPython(executable, callback) {
      exec(`"${executable}" "${pyPath}"`, { timeout: 60000, maxBuffer: 1024 * 1024 * 10 }, callback);
    }

    function handleResult(error, stdout, stderr) {
      // Cleanup temp files
      try { if (fs.existsSync(tempCsvPath)) fs.unlinkSync(tempCsvPath); } catch { }
      try { if (fs.existsSync(pyPath)) fs.unlinkSync(pyPath); } catch { }

      if (error) {
        const details = (stderr || '') + (stdout ? '\n--- stdout ---\n' + stdout : '') || error.message;
        return res.status(422).json({ error: 'Model execution failed', details });
      }

      logAudit(req.user.id, 'run-ml', req.params.id, { modelId, targetCol }, req.ip).catch(() => {});

      // Combine stdout + any warnings from stderr (exit code was 0)
      const warnings = stderr ? `\n\n--- Warnings (non-fatal) ---\n${stderr}` : '';
      const output = (stdout || '').trim() + warnings;
      res.json({ output: output || 'Model ran successfully but produced no output.' });
    }

    // Try 'python' first; if the binary is missing (ENOENT / code 127) retry with 'python3'
    runPython('python', (error, stdout, stderr) => {
      const isMissing = error && (error.code === 'ENOENT' ||
        (stderr || '').toLowerCase().includes('not recognized') ||
        (stderr || '').toLowerCase().includes('no such file'));

      if (isMissing) {
        runPython('python3', handleResult);
      } else {
        handleResult(error, stdout, stderr);
      }
    });
  } catch (err) {
    res.status(422).json({ error: err.message });
  }
});


// GET /api/datasets/:id/export?format=csv|json|xlsx
router.get('/:id/export', requireAuth(), async (req, res) => {
  try {
    const entry = await loadDataset(req.params.id);
    const fmt = (req.query.format || 'csv').toLowerCase();
    const name = entry.filename.replace(/\.[^.]+$/, '');

    if (fmt === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="${name}_cleaned.json"`);
      res.setHeader('Content-Type', 'application/json');
      return res.send(JSON.stringify(entry.data, null, 2));
    }

    if (fmt === 'xlsx') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(entry.data), 'Data');
      const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
      res.setHeader('Content-Disposition', `attachment; filename="${name}_cleaned.xlsx"`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return res.send(buf);
    }

    // Default: CSV
    const ws = XLSX.utils.json_to_sheet(entry.data);
    const csv = XLSX.utils.sheet_to_csv(ws);
    res.setHeader('Content-Disposition', `attachment; filename="${name}_cleaned.csv"`);
    res.setHeader('Content-Type', 'text/csv');
    res.send(csv);

    await logAudit(req.user.id, 'export', req.params.id, { format: fmt }, req.ip);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// DELETE /api/datasets/:id
router.delete('/:id', requireAuth(['admin', 'analyst']), async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM datasets WHERE id=?', [req.params.id]);
    const meta = rows[0];
    if (!meta) return res.status(404).json({ error: 'Not found' });
    if (req.user.role !== 'admin' && meta.user_id !== req.user.id)
      return res.status(403).json({ error: 'Access denied' });

    if (meta.file_path && fs.existsSync(meta.file_path)) fs.unlinkSync(meta.file_path);
    if (meta.processed_path && fs.existsSync(meta.processed_path)) fs.unlinkSync(meta.processed_path);

    await pool.query('DELETE FROM datasets WHERE id=?', [req.params.id]);
    cache.delete(req.params.id);
    await logAudit(req.user.id, 'delete', req.params.id, {}, req.ip);
    res.json({ message: 'Dataset deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
