import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('docs/odd-evidence/panel-ui');
const read = file => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
const expected = new Set(read('fase-2/matriz.json').rutas.filter(r => r.panel).map(r => r.path));
const results = read('UI16/zoom-200/zoom.json');
const errors = [];
const seen = new Set();
const previous = new Map();
for (const row of results) {
  if (!expected.has(row.path)) errors.push({path:row.path, issue:'Ruta inesperada'});
  const prior = previous.get(row.path);
  if (prior && ['width','outer','dpr','scale','scroll','screenshot'].some(key => prior[key] !== row[key]))
    errors.push({path:row.path, issue:'Visitas duplicadas con medidas distintas'});
  previous.set(row.path, row);
  seen.add(row.path);
  if (row.dpr !== 2 || row.scale !== 1 || row.width < 700 || row.width > 730 ||
      row.outer !== 1440 || row.overflow || row.scroll > row.width + 1)
    errors.push({path:row.path, issue:'Zoom o reflujo incorrecto'});
  const file = resolve(root, 'UI16/zoom-200', row.screenshot);
  if (!existsSync(file)) { errors.push({path:row.path, issue:'Captura ausente'}); continue; }
  const png = readFileSync(file);
  if (png.length < 24 || png.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' ||
      png.readUInt32BE(16) < 1300 || png.readUInt32BE(20) < 700)
    errors.push({path:row.path, issue:'Captura inválida'});
}
const missing = [...expected].filter(path => !seen.has(path));
const report = {expected:expected.size, checked:seen.size, visits:results.length, missing, errors,
  scope:'Zoom de navegador al 200 %, con DPR 2 y escala visual 1 en un perfil temporal de Chrome.'};
writeFileSync(resolve(root, 'UI16/zoom-audit.json'), JSON.stringify(report,null,2) + '\n');
console.log(JSON.stringify({expected:report.expected, checked:report.checked, missing:missing.length, errors:errors.length}));
if (missing.length || errors.length) process.exitCode = 1;
