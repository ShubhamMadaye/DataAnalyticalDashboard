// test_ml.js - Full integration test for ML execution
const { prepareCodeForExecution } = require('./services/mlSuggestions');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const csvPath = path.join(__dirname, 'uploads', 'processed', 'test-live.csv');
const pyPath = path.join(__dirname, 'uploads', 'processed', 'test-live.py');

// Write a test CSV (iris-like, 12 rows, 3 classes)
const csv = [
  'sepal_length,sepal_width,petal_length,petal_width,species',
  '5.1,3.5,1.4,0.2,setosa', '4.9,3.0,1.4,0.2,setosa', '4.7,3.2,1.3,0.2,setosa',
  '5.0,3.6,1.4,0.2,setosa', '5.4,3.9,1.7,0.4,setosa',
  '7.0,3.2,4.7,1.4,versicolor', '6.4,3.2,4.5,1.5,versicolor',
  '6.9,3.1,4.9,1.5,versicolor', '5.5,2.3,4.0,1.3,versicolor',
  '6.3,2.9,5.6,1.8,virginica', '6.5,3.0,5.2,2.0,virginica',
  '6.2,3.4,5.4,2.3,virginica', '5.9,3.0,5.1,1.8,virginica',
  '6.7,3.1,5.6,2.4,virginica', '6.3,2.7,4.9,1.8,virginica',
].join('\n');

fs.writeFileSync(csvPath, csv);

const code = prepareCodeForExecution('random-forest-clf', 'species', csvPath);
fs.writeFileSync(pyPath, code);

console.log('=== Generated script (first 8 lines) ===');
console.log(code.split('\n').slice(0, 8).join('\n'));
console.log('...\n');
console.log('=== Running python script ===');

exec(`python "${pyPath}"`, { timeout: 30000 }, (err, stdout, stderr) => {
  try { fs.unlinkSync(csvPath); } catch { }
  try { fs.unlinkSync(pyPath); } catch { }

  if (err) {
    console.log('FAIL - exit code:', err.code);
    console.log('STDERR:\n', stderr);
    console.log('STDOUT:\n', stdout);
  } else {
    console.log('SUCCESS!\nOUTPUT:\n', stdout);
    if (stderr) console.log('Warnings:\n', stderr.substring(0, 300));
  }
});
