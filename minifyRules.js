const fs = require('fs');
let code = fs.readFileSync('firestore.rules', 'utf8');

code = code
  .replace(/\/\/.*/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .map(l => l.trim())
  .filter(l => l.length > 0)
  .join('');

console.log('Size before compression:', code.length);

code = code
  .replace(/\s*([{}()\[\.,;+\-*/%=<>!&|])\s*/g, '$1');

console.log('Final minified size:', code.length);
fs.writeFileSync('firestore.rules', code);
