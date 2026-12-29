import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const base = resolve('docs/odd-evidence/panel-ui/fase-2');
const read = path => JSON.parse(readFileSync(resolve(base, path), 'utf8'));
const matrix = read('matriz.json');
const failures = [];
const checked = [];
const checks = [
  ['/admin/plans', ['acciones','lista y búsqueda','diálogo'], '../UI15/planes-auditoria/planes.json',
    proof => proof.verified && proof.path === '/admin/plans' && proof.search && proof.emptySearch && proof.clear && proof.editNavigation && proof.cancelReturn],
  ['/inventory/stock-take/:id', ['acciones','lista y búsqueda','paginación','formulario','diálogo'], '../UI14/conteos-roles-238/resultado.json',
    (proof, row) => proof.verified && proof.results.some(r => r.role === row.rol && r.detailRead && r.search && r.detailPagination)],
  ['/crm', ['formulario'], '../UI14/crm-roles-288/roles.json',
    (proof, row) => proof.verified && proof.results.some(r => r.role === row.rol && r.create)],
  ['/manufacturing', ['formulario'], '../UI14/produccion-290/roles.json',
    (proof, row) => proof.verified && proof.results.some(r => r.role === row.rol && r.create)],
  ...['/inventory/picking/print/:id','/logistics/picking/print/:id'].map(path =>
    [path, ['lista y búsqueda'], '../UI14/impresion-preparacion-250/roles.json',
      (proof, row) => row.estado === 'excepción justificada' && proof.verified &&
        proof.results.some(r => r.path.replace('sale-qa', ':id') === row.ruta && r.role === row.rol && r.print && r.noSearch)])
];
for (const [path, tasks, expected, verify] of checks) {
  for (const row of matrix.rows.filter(r => r.ruta === path && tasks.includes(r.tarea) &&
      ['verificada local','excepción justificada'].includes(r.estado))) {
    const valid = row.prueba === expected && verify(read(expected), row);
    checked.push({ruta:row.ruta, rol:row.rol, tarea:row.tarea, valid});
    if (!valid) failures.push({id:row.id, ruta:row.ruta, rol:row.rol, tarea:row.tarea});
  }
}
const negative = checks[0][3]({verified:true,path:'/admin/plans',search:true});
if (negative) failures.push({issue:'El caso negativo fue aceptado'});
const report = { checked:checked.length, failures, negativeRejected:!negative, results:checked,
  scope:'Contraste independiente de operaciones de alto riesgo con resultados de navegador por ruta y rol.' };
writeFileSync(resolve(base, '../UI16/auditoria-operaciones.json'), JSON.stringify(report,null,2) + '\n');
console.log(JSON.stringify({checked:checked.length, failures:failures.length, negativeRejected:!negative}));
if (failures.length) process.exitCode = 1;
