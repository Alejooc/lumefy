import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';

// Independent of the matrix generator and recorder.
const directory = resolve('docs/odd-evidence/panel-ui/fase-2');
const matrixArgument = process.argv.find(arg => arg.startsWith('--matrix='))?.slice('--matrix='.length);
const matrix = JSON.parse(readFileSync(matrixArgument ? resolve(matrixArgument) : resolve(directory, 'matriz.json'), 'utf8'));
const errors = [];
const ids = new Set();
const counts = {};
const images = new Set();
function locate(value) {
  if (!value) return null;
  return [resolve(directory, value), resolve(value)].find(existsSync) || null;
}
for (const row of matrix.rows) {
  if (ids.has(row.id)) errors.push({ id: row.id, issue: 'ID duplicado' });
  ids.add(row.id);
  const key = row.panel + ' / ' + row.estado;
  counts[key] = (counts[key] || 0) + 1;
  if (['verificada local','excepción justificada'].includes(row.estado)) {
    if (!row.observado || !row.estadosProbados?.length || row.pendiente)
      errors.push({ id: row.id, issue: 'Verificación sin resultado, estados o cierre' });
    if (!locate(row.prueba?.split(' ')[0]))
      errors.push({ id: row.id, issue: 'Prueba inexistente', path: row.prueba });
    if (!row.evidenciaRuta || !row.capturas?.length ||
        ![360, 768, 1440].every(width => row.capturas.some(path => path.endsWith('-' + width + '.png'))))
      errors.push({ id: row.id, issue: 'Falta evidencia visual en los tres anchos' });
    if (row.evidenciaRol && (!row.evidenciaRol.coincide || !locate(row.evidenciaRol.archivo)))
      errors.push({ id: row.id, issue: 'Acceso de rol sin coincidencia o archivo' });
    if (!row.evidenciaRol && !(row.rol === 'PLATAFORMA' && ['/profile/view', '/profile/edit'].includes(row.ruta)))
      errors.push({ id: row.id, issue: 'Falta evidencia de acceso por rol' });
    if (row.estado === 'excepción justificada') {
      const file = locate(row.prueba?.split(' ')[0]);
      const proof = file && JSON.parse(readFileSync(file, 'utf8'));
      const proofRows = Array.isArray(proof) ? proof : proof?.results;
      const readOnly = Array.isArray(proofRows) &&
        proofRows.some(r => r.path === row.ruta && r.role === row.rol && r.verified && r.readOnly && r.manage === false);
      const salesWithoutPagination = row.tarea === 'paginación' && Array.isArray(proof) &&
        proof.some(r => r.path === (row.ruta === '/sales/edit/:id' ? '/sales/edit/venta-qa-00' : row.ruta) &&
          r.role === row.rol && r.verified && r.noPagination && r.stay && r.discard);
      const productWithoutPagination = row.tarea === 'paginación' && ['/products/create','/products/edit/:id'].includes(row.ruta) &&
        Array.isArray(proof) && proof.some(r => r.path === row.ruta && r.role === row.rol && r.verified && r.noPagination && r.fields > 0);
      const brandingWithoutSearch = row.tarea === 'lista y búsqueda' && ['/commerce/branding','/apps/ecommerce/branding'].includes(row.ruta) &&
        Array.isArray(proof) && proof.some(r => r.path === row.ruta && r.role === row.rol && r.verified && r.noSearch && r.retry);
      const designWithoutSearch = row.tarea === 'lista y búsqueda' && ['/commerce/design','/apps/ecommerce/design','/commerce/design/search','/apps/ecommerce/design/search'].includes(row.ruta) &&
        Array.isArray(proof) && proof.some(r => r.path === row.ruta && r.role === row.rol && r.verified && r.fixedPages && !r.previewSearch && r.pagePicker);
      const salesDetail = row.ruta === '/sales/view/:id' && Array.isArray(proof) &&
        proof.some(r => r.role === row.rol && r.verified && r.noSearch &&
          (row.tarea === 'lista y búsqueda' || (['formulario','diálogo'].includes(row.tarea) && !r.manage)));
      const returnDetail = row.ruta === '/returns/view/:id' && proof?.verified && proof.results?.some(r =>
        r.role === row.rol && r.detail && r.noSearch && (row.tarea === 'lista y búsqueda' || (row.tarea === 'diálogo' && !r.manage)));
      const transferReadOnly = row.ruta === '/inventory/transfers' && proof?.verified && proof.results?.some(r =>
        r.role === row.rol && r.search && r.pagination && !r.manage && ['acciones','formulario','diálogo'].includes(row.tarea));
      const dashboardWithoutSearch = row.ruta === '/dashboard/default' && row.tarea === 'lista y búsqueda' && proof?.verified &&
        proof.results?.some(r => r.role === row.rol && r.noSearch && r.filters && r.validation);
      const takeReadOnly = ['/inventory/stock-take','/inventory/stock-take/:id'].includes(row.ruta) && proof?.verified &&
        proof.results?.some(r => r.role === row.rol && r.detailRead && r.listPagination && !r.canManage && ['acciones','formulario'].includes(row.tarea));
      const warehouseReadOnly = row.ruta === '/inventory/warehouses' && proof?.verified && proof.results?.some(r =>
        r.role === row.rol && r.warehouseSearch && r.warehousePagination && !r.canManage && ['acciones','diálogo'].includes(row.tarea));
      const purchaseDetail = row.ruta === '/purchasing/orders/view/:id' && proof?.verified && proof.results?.some(r =>
        r.role === row.rol && r.detail && r.noSearch && (row.tarea === 'lista y búsqueda' || (!r.manage && ['acciones','diálogo'].includes(row.tarea))));
      const returnList = row.ruta === '/returns' && proof?.verified && proof.results?.some(r =>
        r.role === row.rol && r.listSearch && r.listPagination && !r.manage && ['acciones','diálogo'].includes(row.tarea));
      const printWithoutSearch = ['/logistics/picking/print/:id','/inventory/picking/print/:id'].includes(row.ruta) &&
        row.tarea === 'lista y búsqueda' && proof?.verified && proof.results?.some(r =>
          r.path?.replace('sale-qa', ':id') === row.ruta && r.role === row.rol && r.print && r.noSearch);
      const purchaseListReadOnly = row.ruta === '/purchasing/orders' && row.tarea === 'diálogo' && proof?.verified &&
        proof.results?.some(r => r.role === row.rol && r.search && r.filterExport && !r.canManage);
      const boardDenied = row.ruta === '/inventory/logistics-board' && row.rol === 'INVENTARIO_COMPRAS' &&
        ['acciones','navegación'].includes(row.tarea) && proof?.verified && proof.results?.some(r =>
          r.path === row.ruta && r.role === row.rol && r.allowed === false);
      const reportWithoutSearch = row.ruta === '/reports' && row.tarea === 'lista y búsqueda' && proof?.verified &&
        proof.results?.some(r => r.role === row.rol && r.allowed && r.filters && r.tabs && r.export && r.noSearch);
      const salesDialogReadOnly = row.ruta === '/sales' && row.tarea === 'diálogo' && Array.isArray(proof) &&
        proof.some(r => r.role === row.rol && r.verified && r.pdf && r.picking && r.export && !r.deleteCancel);
      const categoryException = proof?.verified && proof.results?.some(r => r.role === row.rol && r.search && r.actions &&
        ((row.ruta === '/categories' && row.tarea === 'acciones' && !r.manage) ||
         (['/categories/create','/categories/edit/:id'].includes(row.ruta) && row.tarea === 'lista y búsqueda' && r.forms && r.noSearch)));
      const supplierListReadOnly = row.ruta === '/purchasing/suppliers' && row.tarea === 'acciones' && proof?.verified &&
        proof.results?.some(r => r.role === row.rol && r.search && r.pagination && !r.manage);
      const planListDialog = row.ruta === '/admin/plans' && row.tarea === 'diálogo' &&
        proof?.verified && proof.path === row.ruta && proof.editNavigation && proof.cancelReturn && proof.noListDialog;
      const landingSource = row.ruta === '/admin/landing-cms' && row.tarea === 'lista y búsqueda'
        ? readFileSync(resolve('frontend_mantis/src/app/modules/admin/landing-cms/landing-cms/landing-cms.html'), 'utf8') : '';
      const landingSections = !!landingSource && landingSource.includes('landing-tab-panel') &&
        !/type=["']search["']|role=["']search["']/.test(landingSource) &&
        Array.isArray(proof?.landing?.features) && Array.isArray(proof?.landing?.clients);
      if (!row.excepcion || (!readOnly && !salesWithoutPagination && !productWithoutPagination && !brandingWithoutSearch && !designWithoutSearch && !salesDetail && !returnDetail && !transferReadOnly && !dashboardWithoutSearch && !takeReadOnly && !warehouseReadOnly && !purchaseDetail && !returnList && !printWithoutSearch && !purchaseListReadOnly && !boardDenied && !reportWithoutSearch && !salesDialogReadOnly && !categoryException && !supplierListReadOnly && !planListDialog && !landingSections))
        errors.push({ id: row.id, issue: 'Excepción sin prueba específica' });
    }
  }
  for (const capture of row.capturas || []) {
    const file = locate(capture);
    if (!file) { errors.push({ id: row.id, issue: 'Captura inexistente', path: capture }); continue; }
    if (images.has(file)) continue;
    images.add(file);
    const data = readFileSync(file);
    if (data.length < 24 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      errors.push({ id: row.id, issue: 'Captura no es PNG', path: capture });
      continue;
    }
    const expected = basename(file).match(/-(360|768|1440)\.png$/)?.[1];
    if (expected && data.readUInt32BE(16) !== Number(expected))
      errors.push({ id: row.id, issue: 'Ancho de captura inesperado', path: capture });
  }
}
const open = matrix.rows.filter(row => !['verificada local','excepción justificada'].includes(row.estado)).length;
const report = { rows: matrix.rows.length, uniqueCaptures: images.size, counts, open, errors,
  scope: 'Integridad de evidencias locales. No acredita revisión humana ni recorridos no registrados.' };
if (process.argv.includes('--report')) {
  writeFileSync(resolve('docs/odd-evidence/panel-ui/UI16/auditoria-evidencias.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
if (errors.length || (process.argv.includes('--complete') && open)) process.exitCode = 1;
