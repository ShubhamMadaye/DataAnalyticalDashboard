// services/parser.js — File parsing (CSV / JSON / Excel)
const XLSX = require('xlsx');
const path = require('path');
const fs   = require('fs');

function parseFile(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.json') return parseJSON(filePath);
  return parseSpreadsheet(filePath);
}

function parseSpreadsheet(filePath) {
  const wb   = XLSX.readFile(filePath, { raw: false, defval: '' });
  const ws   = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
  if (!data.length) throw new Error('File is empty or has no data rows');
  return data;
}

function parseJSON(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const parsed  = JSON.parse(content);
  if (Array.isArray(parsed)) return parsed;
  if (parsed.data && Array.isArray(parsed.data)) return parsed.data;
  throw new Error('JSON must be an array of objects or { data: [...] }');
}

module.exports = { parseFile };
