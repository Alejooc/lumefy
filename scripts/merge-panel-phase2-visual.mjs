import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('docs/odd-evidence/panel-ui');
const read = file => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
const matrix = read('fase-2/matriz.json');
const expected = matrix.rutas.filter(r => r.panel).map(r => r.path);
const folder = 'cierre-ultima-build';
const latest = read('UI16/' + folder + '/rutas.json');
const rows = [];
for (const path of new Set(expected)) {
    const entry = latest.find(r => r.path === path);
    if (!entry || entry.sizes.length !== 4 || entry.error || entry.exceptions.length)
      throw new Error('Ruta sin captura válida: ' + path);
    rows.push({ ...entry, sizes: entry.sizes.map(size => {
      if (!size.screenshot) return size;
      if (!existsSync(resolve(root, 'UI16', folder, size.screenshot))) throw new Error('Captura ausente: ' + path);
      return { ...size, screenshot:'../' + folder + '/' + size.screenshot };
    }) });
}
if (new Set(rows.map(r => r.path)).size !== new Set(expected).size) throw new Error('Cobertura incompleta');
const uniqueRows = [...new Map(rows.map(r => [r.path,r])).values()];
const findings = uniqueRows.flatMap(r => r.sizes.map(s => ({
  path:r.path, width:s.width, overflow:s.overflow, unnamed:s.unnamed.length,
  covered:s.covered.length, small:s.small.length, primaryHeaders:s.primaryHeaders
})));
const report = { routes:uniqueRows.length, sizes:findings.length,
  overflow:findings.filter(r => r.overflow), unnamed:findings.filter(r => r.unnamed),
  covered:findings.filter(r => r.covered), duplicatePrimaryHeaders:findings.filter(r => r.primaryHeaders > 1),
  touchReview:findings.filter(r => r.width === 360 && r.small),
  limits:'Los objetivos pequeños incluyen casillas y controles con etiquetas asociadas. Requieren revisión visual.' };
mkdirSync(resolve(root,'UI16/cierre-final'), { recursive:true });
writeFileSync(resolve(root,'UI16/cierre-final/rutas.json'), JSON.stringify(uniqueRows,null,2) + '\n');
writeFileSync(resolve(root,'UI16/cierre-final/dom.json'), JSON.stringify(report,null,2) + '\n');
console.log(JSON.stringify({ routes:report.routes, sizes:report.sizes, overflow:report.overflow.length,
  unnamed:report.unnamed.length, covered:report.covered.length, duplicatePrimaryHeaders:report.duplicatePrimaryHeaders.length,
  touchReview:report.touchReview.length }));
if (report.overflow.length || report.unnamed.length || report.covered.length || report.duplicatePrimaryHeaders.length) process.exitCode = 1;
