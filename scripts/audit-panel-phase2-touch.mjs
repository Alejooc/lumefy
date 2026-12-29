import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('docs/odd-evidence/panel-ui/UI16');
const read = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const visual = read('cierre-final/dom.json');
const final = read('touch-ultima-build/targets.json');
const byPath = new Map(final.map(row => [row.path, row]));
const missing = [...new Set(visual.touchReview.map(row => row.path))].filter(path => !byPath.has(path));
const findings = [...byPath.values()].filter(row => row.targets.length);
const report = {
  routesChecked: byPath.size, flaggedRoutes: visual.touchReview.length, missing, findings,
  scope: 'Controles HTML visibles a 360 px, considerando etiquetas asociadas. Se excluyen entradas internas de ng-select y controles ocultos. Los controles personalizados requieren revisión visual.'
};
writeFileSync(resolve(root, 'touch-audit.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ routes:report.routesChecked, missing:missing.length, findings:findings.length }));
if (missing.length || findings.length) process.exitCode = 1;
