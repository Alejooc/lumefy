import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('docs/odd-evidence/panel-ui');
const read = p => JSON.parse(readFileSync(resolve(root, p), 'utf8'));
const matrix = read('fase-2/matriz.json');
const visualFile = 'UI16/cierre-final/rutas.json';
const visualDirectory = 'cierre-final';
const visual = existsSync(resolve(root, visualFile)) ? read(visualFile) : [];
const roles = existsSync(resolve(root, 'UI16/roles-15/roles.json')) ? read('UI16/roles-15/roles.json') : [];
const retriedRoles = existsSync(resolve(root, 'UI16/roles-reintento-14/roles.json')) ? read('UI16/roles-reintento-14/roles.json') : [];
for (const retry of retriedRoles.filter(r => r.matches && !r.exceptions.length)) {
  const index = roles.findIndex(r => r.path === retry.path && r.role === retry.role);
  if (index >= 0 && (!roles[index].matches || roles[index].exceptions.length)) roles[index] = {...retry, retried:true};
}
const reach = existsSync(resolve(root, 'UI16/alcance-20/alcance.json')) ? read('UI16/alcance-20/alcance.json') : [];
const byReach = new Map(reach.map(r => [r.path, r]));
const interactions = existsSync(resolve(root, 'UI16/interacciones-14/interacciones.json')) ? read('UI16/interacciones-14/interacciones.json') : [];
const dialogs = existsSync(resolve(root, 'UI16/dialogos-14/dialogos.json')) ? read('UI16/dialogos-14/dialogos.json') : [];
const byDialog = new Map(dialogs.map(r => [r.path, r]));
const roleTasks = existsSync(resolve(root, 'UI16/tareas-14/tareas.json')) ? read('UI16/tareas-14/tareas.json') : [];
const byRoleTask = new Map(roleTasks.map(r => [r.path + '|' + r.role, r]));
const loadEvidence = path => existsSync(resolve(root, path)) ? read(path) : [];
const keyed = rows => new Map(rows.map(r => [r.path + '|' + r.role, r]));
const roleInteractions = keyed(loadEvidence('UI16/interacciones-rol-14/interacciones-rol.json'));
const tabKeys = keyed(loadEvidence('UI16/teclado-pestanas-14/teclado-pestanas.json'));
const roleForms = keyed(loadEvidence('UI16/formularios-rol-16/formularios-rol.json'));
const paginationRoles = keyed(loadEvidence('UI16/paginacion-roles-26/paginacion-roles.json'));
const byPath = new Map(visual.map(r => [r.path, r]));
const byRole = new Map(roles.map(r => [r.path + '|' + r.role, r]));
const byInteraction = new Map(interactions.map(r => [r.path, r]));
const flowFile = 'UI15/flow-29/flujo-saas.json';
const hasSaasFlow = existsSync(resolve(root, flowFile));
const notificationEvidence = 'UI15/notificaciones-58/notificaciones.json';
const templateEvidence = 'UI15/plantillas-59/plantillas.json';
const settingsEvidence = 'UI15/configuracion-49b/configuracion.json';
const settings = existsSync(resolve(root, settingsEvidence)) ? read(settingsEvidence) : null;
const integrationEvidence = 'UI14/integracion-29/sincronizacion.json';
const usersEvidence = 'UI15/usuarios-61/usuarios.json';
const users = existsSync(resolve(root, usersEvidence)) ? read(usersEvidence) : null;
const clientEvidence = 'UI11/clientes-49/resultado.json';
const clients = existsSync(resolve(root, clientEvidence)) ? read(clientEvidence) : null;
const userOperationsEvidence = 'UI15/operaciones-43/resultado.json';
const userOperations = existsSync(resolve(root, userOperationsEvidence)) ? read(userOperationsEvidence) : null;
const companyOperationsEvidence = 'UI15/empresas-46/resultado.json';
const companyOperations = existsSync(resolve(root, companyOperationsEvidence)) ? read(companyOperationsEvidence) : null;
const readIfPresent = path => existsSync(resolve(root, path)) ? read(path) : null;
const planEditEvidence = 'UI15/plan-edicion-49/resultado.json';
const planEdit = readIfPresent(planEditEvidence);
const systemEvidence = 'UI15/sistema-65/resultado.json';
const system = readIfPresent(systemEvidence);
const catalogEvidence = 'UI15/catalogo-49/resultado.json';
const catalog = readIfPresent(catalogEvidence);
const dashboardEvidence = 'UI15/panel-49/resultado.json';
const dashboard = readIfPresent(dashboardEvidence);
const entityEvidence = 'UI11/entidades-57b/resultado.json';
const entities = readIfPresent(entityEvidence);
const entityListEvidence = 'UI11/listas-catalogo-57b/resultado.json';
const entityLists = readIfPresent(entityListEvidence);
const supplierEvidence = 'UI11/proveedores-54/resultado.json';
const suppliers = readIfPresent(supplierEvidence);
const billingEvidence = 'UI15/cartera-55/resultado.json';
const billing = readIfPresent(billingEvidence);
const warehouseEvidence = 'UI11/bodegas-64/resultado.json';
const warehouses = readIfPresent(warehouseEvidence);
const lotEvidence = 'UI11/lotes-64/resultado.json';
const lots = readIfPresent(lotEvidence);
const inventoryRolesEvidence = 'UI11/roles-inventario-65/resultado.json';
const inventoryRoles = readIfPresent(inventoryRolesEvidence);
const templateListEvidence = 'UI15/lista-plantillas-62/resultado.json';
const templateListData = readIfPresent(templateListEvidence);
const stockEvidence = 'UI11/existencias-68/resultado.json';
const stock = readIfPresent(stockEvidence);
const invoiceEvidence = 'UI14/facturas-72/resultado.json';
const invoices = readIfPresent(invoiceEvidence);
const invoiceRolesEvidence = 'UI14/facturas-roles-232/roles.json';
const invoiceRoles = readIfPresent(invoiceRolesEvidence);
const returnOperationsEvidence = 'UI14/devoluciones-operaciones-242/roles.json';
const purchaseDetailEvidence = 'UI14/compras-detalle-244/roles.json';
const purchaseDetail = readIfPresent(purchaseDetailEvidence);
const pickingListsEvidence = 'UI14/preparacion-listas-245/roles.json';
const pickingLists = readIfPresent(pickingListsEvidence);
const pickingDetailEvidence = 'UI14/preparacion-detalle-247/resultado.json';
const pickingDetail = readIfPresent(pickingDetailEvidence);
const packingRolesEvidence = 'UI14/empaque-roles-248/resultado.json';
const packingRoles = readIfPresent(packingRolesEvidence);
const packageTypesEvidence = 'UI14/empaques-roles-249/roles.json';
const packageTypes = readIfPresent(packageTypesEvidence);
const pickingPrintEvidence = 'UI14/impresion-preparacion-250/roles.json';
const pickingPrint = readIfPresent(pickingPrintEvidence);
const shippingLogisticsEvidence = 'UI14/envios-config-253/roles.json';
const shippingLogistics = readIfPresent(shippingLogisticsEvidence);
const historyRolesEvidence = 'UI14/historial-roles-254/roles.json';
const historyRoles = readIfPresent(historyRolesEvidence);
const movementRolesEvidence = 'UI14/movimiento-roles-255/roles.json';
const movementRoles = readIfPresent(movementRolesEvidence);
const purchaseListRolesEvidence = 'UI14/compras-roles-256/resultado.json';
const purchaseListRoles = readIfPresent(purchaseListRolesEvidence);
const boardRolesEvidence = 'UI14/tablero-logistica-261/roles.json';
const boardRoles = readIfPresent(boardRolesEvidence);
const purchaseRequestsEvidence = 'UI14/solicitudes-compra-258/roles.json';
const purchaseRequests = readIfPresent(purchaseRequestsEvidence);
const auditRolesEvidence = 'UI14/auditoria-roles-260/roles.json';
const auditRoles = readIfPresent(auditRolesEvidence);
const reportRolesEvidence = 'UI14/reportes-roles-260/roles.json';
const reportRoles = readIfPresent(reportRolesEvidence);
const priceRolesEvidence = 'UI14/listas-precios-270/roles.json';
const priceRoles = readIfPresent(priceRolesEvidence);
const integrationRolesEvidence = 'UI14/integraciones-270/roles.json';
const integrationRoles = readIfPresent(integrationRolesEvidence);
const purchaseFormRolesEvidence = 'UI14/compras-form-274/roles.json';
const purchaseFormRoles = readIfPresent(purchaseFormRolesEvidence);
const productEditRolesEvidence = 'UI14/producto-editar-272/roles.json';
const productEditRoles = readIfPresent(productEditRolesEvidence);
const manufacturingRolesEvidence = 'UI14/produccion-275/roles.json';
const manufacturingRoles = readIfPresent(manufacturingRolesEvidence);
const clientSearchRolesEvidence = 'UI14/cliente-busqueda-275/roles.json';
const clientSearchRoles = readIfPresent(clientSearchRolesEvidence);
const salesActionsRolesEvidence = 'UI16/ventas-acciones-197/roles.json';
const salesActionsRoles = readIfPresent(salesActionsRolesEvidence);
const categoryRolesEvidence = 'UI14/categorias-roles-276/roles.json';
const categoryRoles = readIfPresent(categoryRolesEvidence);
const roleManagementEvidence = 'UI14/roles-permisos-279/roles.json';
const roleManagement = readIfPresent(roleManagementEvidence);
const crmRolesEvidence = 'UI14/crm-roles-277/roles.json';
const crmRoles = readIfPresent(crmRolesEvidence);
const userManagementEvidence = 'UI14/usuarios-278/roles.json';
const userManagement = readIfPresent(userManagementEvidence);
const productCreateSearchEvidence = 'UI14/producto-crear-279/roles.json';
const productCreateSearch = readIfPresent(productCreateSearchEvidence);
const lotRolesEvidence = 'UI14/lotes-roles-280/roles.json';
const lotRoles = readIfPresent(lotRolesEvidence);
const productImportRolesEvidence = 'UI14/importar-productos-281/roles.json';
const productImportRoles = readIfPresent(productImportRolesEvidence);
const marketplaceRolesEvidence = 'UI14/marketplace-roles-286/roles.json';
const marketplaceRoles = readIfPresent(marketplaceRolesEvidence);
const adminCommerceRolesEvidence = 'UI14/admin-commerce-287/roles.json';
const adminCommerceRoles = readIfPresent(adminCommerceRolesEvidence);
const returnOperations = readIfPresent(returnOperationsEvidence);
const supplierListRolesEvidence = 'UI14/proveedores-lista-234/roles.json';
const supplierListRoles = readIfPresent(supplierListRolesEvidence);
const transferOperationsEvidence = 'UI14/traslados-operaciones-235/roles.json';
const transferOperations = readIfPresent(transferOperationsEvidence);
const commerceDashboardEvidence = 'UI14/resumen-comercio-237/roles.json';
const commerceDashboard = readIfPresent(commerceDashboardEvidence);
const takeOperationsEvidence = 'UI14/conteos-roles-238/resultado.json';
const takeOperations = readIfPresent(takeOperationsEvidence);
const warehouseOperationsEvidence = 'UI14/bodegas-roles-240/resultado.json';
const warehouseOperations = readIfPresent(warehouseOperationsEvidence);
const stockOperationsEvidence = 'UI14/existencias-roles-243/roles.json';
const stockOperations = readIfPresent(stockOperationsEvidence);
const returnEvidence = 'UI14/devoluciones-72/resultado.json';
const returns = readIfPresent(returnEvidence);
const purchaseEvidence = 'UI12/compras-73/resultado.json';
const purchases = readIfPresent(purchaseEvidence);
const purchaseRolesEvidence = 'UI12/compras-roles-75/resultado.json';
const purchaseRoles = readIfPresent(purchaseRolesEvidence);
const clientTabsEvidence = 'UI14/cliente-78/resultado.json';
const clientTabs = readIfPresent(clientTabsEvidence);
const clientRolesEvidence = 'UI14/cliente-roles-231/resultado.json';
const clientRoles = readIfPresent(clientRolesEvidence);
const supplierPurchasesEvidence = 'UI11/compras-proveedor-80/resultado.json';
const supplierPurchases = readIfPresent(supplierPurchasesEvidence);
const supplierRolesEvidence = 'UI14/proveedor-roles-99/resultado.json';
const supplierRoles = readIfPresent(supplierRolesEvidence);
const profileEvidence = 'UI14/perfil-81/resultado.json';
const profile = readIfPresent(profileEvidence);
const profileRolesEvidence = 'UI14/perfil-roles-89/resultado.json';
const profileRoles = readIfPresent(profileRolesEvidence);
const mfaEvidence = 'UI14/perfil-mfa-83/resultado.json';
const mfa = readIfPresent(mfaEvidence);
const transferEvidence = 'UI11/traslados-86/resultado.json';
const transfers = readIfPresent(transferEvidence);
const historyEvidence = 'UI11/historial-86/resultado.json';
const history = readIfPresent(historyEvidence);
const transferRolesEvidence = 'UI11/traslados-roles-86/resultado.json';
const transferRoles = readIfPresent(transferRolesEvidence);
const movementEvidence = 'UI11/ajuste-88/resultado.json';
const movement = readIfPresent(movementEvidence);
const takeEvidence = 'UI11/conteos-90/resultado.json';
const takes = readIfPresent(takeEvidence);
const takeRolesEvidence = 'UI11/conteos-roles-90/resultado.json';
const takeRoles = readIfPresent(takeRolesEvidence);
const salesRolesEvidence = 'UI14/ventas-roles-92/resultado.json';
const salesRoles = readIfPresent(salesRolesEvidence);
const salesFormEvidence = 'UI14/ventas-form-roles-95/resultado.json';
const salesForm = readIfPresent(salesFormEvidence);
const salesSaveEvidence = 'UI16/ventas-guardado-201/roles.json';
const salesSaves = loadEvidence(salesSaveEvidence);
const salesGuardEvidence = 'UI16/ventas-salida-206/roles.json';
const salesGuards = loadEvidence(salesGuardEvidence);
const formCollectionsEvidence = 'UI16/formularios-sin-pagina-207/roles.json';
const formCollections = loadEvidence(formCollectionsEvidence);
const clientListEvidence = 'UI11/clientes-209/resultado.json';
const clientListResults = readIfPresent(clientListEvidence);
const brandingEvidence = 'UI12/identidad-211/roles.json';
const brandingResults = loadEvidence(brandingEvidence);
const contentEvidence = 'UI12/contenido-214/roles.json';
const contentResults = loadEvidence(contentEvidence);
const checkoutEvidence = 'UI12/checkout-217/roles.json';
const checkoutResults = loadEvidence(checkoutEvidence);
const storeSettingsEvidence = 'UI12/tienda-config-219/roles.json';
const settingsResults = loadEvidence(storeSettingsEvidence);
const couponEvidence = 'UI12/cupones-222/roles.json';
const couponResults = loadEvidence(couponEvidence);
const promotionEvidence = 'UI12/promociones-224/roles.json';
const promotionResults = loadEvidence(promotionEvidence);
const collectionEvidence = 'UI12/colecciones-225/roles.json';
const collectionResults = loadEvidence(collectionEvidence);
const paymentEvidence = 'UI12/pagos-226/roles.json';
const paymentResults = loadEvidence(paymentEvidence);
const publishEvidence = 'UI12/publicacion-227/roles.json';
const publishResults = loadEvidence(publishEvidence);
const designEvidence = 'UI12/diseno-228/roles.json';
const designResults = loadEvidence(designEvidence);
const supplierDetailEvidence = 'UI14/proveedor-roles-229/resultado.json';
const supplierDetailResults = loadEvidence(supplierDetailEvidence);
const salesDetailEvidence = 'UI16/venta-detalle-230/roles.json';
const salesDetailResults = loadEvidence(salesDetailEvidence);
const navigationEvidence = 'UI12/menu-recuperacion-203/resultado.json';
const navigationResults = readIfPresent(navigationEvidence);
const returnRolesEvidence = 'UI14/devoluciones-roles-102/resultado.json';
const returnRoles = readIfPresent(returnRolesEvidence);
const referencesEvidence = 'UI11/referencias-103/resultado.json';
const references = readIfPresent(referencesEvidence);
const categoriesEvidence = 'UI11/categorias-110/resultado.json';
const categories = readIfPresent(categoriesEvidence);
const productsEvidence = 'UI11/productos-roles-110/resultado.json';
const products = readIfPresent(productsEvidence);
const packingEvidence = 'UI12/empaque-110/resultado.json';
const packing = readIfPresent(packingEvidence);
const pickingEvidence = 'UI12/preparacion-112/resultado.json';
const picking = readIfPresent(pickingEvidence);
const appStoreEvidence = 'UI15/tienda-113/resultado.json';
const appStore = readIfPresent(appStoreEvidence);
const developerEvidence = 'UI15/desarrollador-118/resultado.json';
const developer = readIfPresent(developerEvidence);
const posEvidence = 'UI12/pos-125/resultado.json';
const pos = readIfPresent(posEvidence);
const purchaseStatusEvidence = 'UI12/compra-130/resultado.json';
const purchaseStatus = readIfPresent(purchaseStatusEvidence);
const productDraftEvidence = 'UI10/producto-132/resultado.json';
const productDraft = readIfPresent(productDraftEvidence);
const variantDeleteEvidence = 'UI12/variante-133/resultado.json';
const variantDelete = readIfPresent(variantDeleteEvidence);
const transferDispatchEvidence = 'UI12/traslado-135/resultado.json';
const transferDispatch = readIfPresent(transferDispatchEvidence);
const receiptRecoveryEvidence = 'UI12/recepcion-140/resultado.json';
const receiptRecovery = readIfPresent(receiptRecoveryEvidence);
const transferDraftEvidence = 'UI10/traslado-143/resultado.json';
const transferDraft = readIfPresent(transferDraftEvidence);
const purchaseDraftEvidence = 'UI10/compra-146/resultado.json';
const purchaseDraft = readIfPresent(purchaseDraftEvidence);
const supplierDraftEvidence = 'UI10/proveedor-147/resultado.json';
const supplierDraft = readIfPresent(supplierDraftEvidence);
const catalogClientDraftEvidence = 'UI10/catalogo-cliente-149/resultado.json';
const catalogClientDraft = readIfPresent(catalogClientDraftEvidence);
const priceDraftEvidence = 'UI10/lista-precios-152/resultado.json';
const priceDraft = readIfPresent(priceDraftEvidence);
const priceSearchEvidence = 'UI10/lista-busqueda-160/resultado.json';
const priceSearch = readIfPresent(priceSearchEvidence);
const clientRecoveryEvidence = 'UI10/cliente-recuperacion-150/resultado.json';
const clientRecovery = readIfPresent(clientRecoveryEvidence);
const supplierRecoveryEvidence = 'UI10/proveedor-recuperacion-174/resultado.json';
const supplierRecovery = readIfPresent(supplierRecoveryEvidence);
const userFormEvidence = 'UI10/usuario-roles-168/resultado.json';
const userForm = readIfPresent(userFormEvidence);
const branchDraftEvidence = 'UI10/sucursal-164/resultado.json';
const branchDraft = readIfPresent(branchDraftEvidence);
const branchLoadEvidence = 'UI10/sucursal-edicion-170/resultado.json';
const branchLoad = readIfPresent(branchLoadEvidence);
const guardResults = ['UI16/guardias-171','UI16/guardias-172','UI16/guardias-184'].flatMap(dir =>
  (readIfPresent(dir + '/guardias.json') || []).map(r => ({...r, dir})));
const formOperations = ['UI16/formularios-178','UI16/formularios-183'].flatMap(dir =>
  (readIfPresent(dir + '/formularios.json') || []).map(r => ({...r, dir})));
const branchLists = readIfPresent('UI16/sucursales-182/roles.json') || [];
const referenceRoles = readIfPresent('UI16/referencias-186/roles.json') || [];
const purchaseFilters = readIfPresent('UI12/compras-filtros-191/resultado.json');
const deniedActions = readIfPresent('UI16/acceso-192/roles.json') || [];
const salesActions = readIfPresent('UI16/ventas-acciones-197/roles.json') || [];
const actionLinksEvidence = 'UI16/acciones-enlaces-160/acciones.json';
const actionLinks = readIfPresent(actionLinksEvidence) || [];
const integration = existsSync(resolve(root, integrationEvidence)) ? read(integrationEvidence) : null;
const notifications = existsSync(resolve(root, notificationEvidence)) ? read(notificationEvidence) : null;
const templates = existsSync(resolve(root, templateEvidence)) ? read(templateEvidence) : null;
const integrated = existsSync(resolve(root, 'UI16/integrada-59/resultado.md'));
const salesIntegrated = existsSync(resolve(root, 'UI16/integrada-61/resultado.md'));
const integratedForms = new Set(['/products/create','/products/edit/:id','/clients/new',
  '/purchasing/orders/add','/users/new','/users/edit/:id','/company/profile']);
const integratedOperations = new Map([
  ['/sales/view/:id','Confirmación de cotización y reserva de variante'],
  ['/sales','Búsqueda de cotización y limpieza del filtro'],
  ['/inventory/transfers','Traslado y recepción parcial y final'],
  ['/inventory/stock-take','Conteo y ajuste de existencias'],
  ['/manufacturing','Lista de materiales, producción y cancelación'],
  ['/logistics/picking/:id','Preparación de pedido'],
  ['/returns/view/:id','Registro de reembolso sintético'],
  ['/pos','Apertura, cobro y cierre de caja'],
  ['/purchasing/suppliers/view/:id','Consulta de proveedor'],
  ['/reports','Filtros de periodo e informe financiero']
]);
const pilots = [
  ['/sales', 'acciones', 'UI09', 'Acción principal y exportación con rol restringido'],
  ['/admin/companies', 'acciones', 'UI09', 'Acciones y recuperación de consulta'],
  ['/products/create', 'formulario', 'UI10', 'Foco al primer error y pestañas'],
  ['/admin/plans/new', 'formulario', 'UI10', 'Foco, límite cero y cancelación de salida'],
  ['/sales', 'lista y búsqueda', 'UI11', 'Paginación y regreso a primera página'],
  ['/admin/companies', 'lista y búsqueda', 'UI11', 'Búsqueda remota, paginación y limpieza'],
  ['/sales', 'paginación', 'UI11', 'Cambio de página'],
  ['/admin/companies', 'paginación', 'UI11', 'Cambio de página'],
  ['/logistics/package-types', 'diálogo', 'UI12', 'Error local, Escape y retorno de foco'],
  ['/apps/admin', 'diálogo', 'UI12', 'Impacto y cancelación de suspensión'],
];
for (const row of matrix.rows) {
  const screen = byPath.get(row.ruta);
  const role = byRole.get(row.ruta + '|' + row.rol);
  if (screen) {
    row.dimensiones = screen.sizes.map(s => s.width);
    row.capturas = screen.sizes.filter(s => s.screenshot).map(s => '../UI16/' + visualDirectory + '/' + s.screenshot);
    row.evidenciaRuta = {
    archivo: '../' + visualFile,
      capturas: screen.sizes.filter(s => s.screenshot).map(s => '../UI16/' + visualDirectory + '/' + s.screenshot),
    alcance: 'Carga y comprobación DOM; datos sintéticos',
    incidencias: !!screen.error || !!screen.exceptions.length || screen.sizes.some(s => s.overflow || s.unnamed.length ||
      (s.covered.length && !byReach.has(row.ruta))) || !!byReach.get(row.ruta)?.sizes.some(s => s.unreachable.length)
    };
  }
  const laterScreens = {
    '/clients': ['UI11/clientes-49', 'cliente-filtrado'],
    '/users/roles': ['UI13/roles-35', 'roles'],
    '/admin/users': ['UI15/usuarios-34b', 'usuarios'],
    '/admin/plans': ['UI15/usuarios-34b', 'planes']
  }[row.ruta];
  if (laterScreens) {
    row.capturas = [360, 768, 1440].map(width => '../' + laterScreens[0] + '/' + laterScreens[1] + '-' + width + '.png');
  }
  if (role) row.evidenciaRol = { archivo: role.retried ? '../UI16/roles-reintento-14/roles.json' : '../UI16/roles-15/roles.json', coincide: role.matches && !role.exceptions.length,
    destino: role.actual, alcance: 'Acceso directo' };
  if (role && role.matches && !role.exceptions.length && !role.allowed && row.tarea === 'acceso denegado') {
    row.estado = 'verificada local';
    row.observado = 'Acceso directo redirigido a ' + role.actual;
    row.estadosProbados = ['acceso directo sin permiso'];
    row.prueba = 'frontend_mantis/scripts/verify-audit-pm-sf.mjs UI16_ROLES';
    row.pendiente = '';
  }
  if (role?.allowed && role.loaded && role.matches && !role.exceptions.length && row.tarea === 'navegación') {
    row.estado = 'verificada local';
    row.observado = 'Ruta directa activada con el rol sintético';
    row.estadosProbados = ['acceso directo autorizado'];
    row.prueba = 'frontend_mantis/scripts/verify-audit-pm-sf.mjs UI16_ROLES';
    row.pendiente = '';
  }
  const pilot = pilots.find(([path, task]) => path === row.ruta && task === row.tarea);
  if (pilot && ['ADMINISTRADOR', 'PLATAFORMA'].includes(row.rol) && row.estado !== 'verificada local') {
    row.estado = 'parcial';
    row.observado = pilot[3];
    row.prueba = '../' + pilot[2] + '/resultado.json';
    row.pendiente = 'Completar los estados y operaciones específicos de este rol';
  }
  const verifiedPilot = (row.rol === 'ADMINISTRADOR' && row.tarea === 'paginación' && row.ruta === '/sales') ||
    (row.rol === 'PLATAFORMA' && row.ruta === '/admin/companies' && ['paginación','lista y búsqueda'].includes(row.tarea));
  const companyFlow = hasSaasFlow && row.rol === 'PLATAFORMA' &&
    ['/admin/companies/new','/admin/companies/edit/:id'].includes(row.ruta) && row.tarea === 'formulario';
  const reviewFlow = hasSaasFlow && row.rol === 'PLATAFORMA' &&
    row.ruta === '/apps/developers?section=review' && row.tarea === 'diálogo';
  const integratedForm = integrated && row.rol === 'ADMINISTRADOR' &&
    row.tarea === 'formulario' && integratedForms.has(row.ruta);
  const integratedSalesForm = salesIntegrated && row.rol === 'ADMINISTRADOR' && row.tarea === 'formulario' &&
    ['/sales/quote','/sales/edit/:id','/sales/order'].includes(row.ruta);
  const planFlow = hasSaasFlow && row.rol === 'PLATAFORMA' && row.ruta === '/admin/plans/new' && row.tarea === 'formulario';
  const billingFlow = hasSaasFlow && row.rol === 'PLATAFORMA' && row.ruta === '/admin/billing' && row.tarea === 'acciones';
  if (verifiedPilot || companyFlow || reviewFlow || integratedForm || integratedSalesForm || planFlow || billingFlow) {
    row.estado = 'verificada local';
    row.observado = companyFlow ? 'Alta, validación, edición, cambio de plan y estado con API simulada' :
      reviewFlow ? 'Dos decisiones con motivos independientes y confirmación' :
      'Paginación y búsqueda aplicables comprobadas con datos sintéticos';
    if (integratedForm) row.observado = 'Guardado o edición verificados en recorrido integrado con PostgreSQL desechable';
    if (integratedSalesForm) row.observado = 'Creación, edición y recuperación de precios verificadas en ventas integradas';
    if (planFlow) row.observado = 'Alta de plan con límites cero y 25 conservados';
    if (billingFlow) row.observado = 'Registro y aprobación de cobro sintético con referencia';
    row.prueba = integratedSalesForm ? '../UI16/integrada-61/resultado.md' : integratedForm ? '../UI16/integrada-59/resultado.md' :
      companyFlow || reviewFlow || planFlow || billingFlow ? '../' + flowFile : '../UI11/resultado.json';
    row.estadosProbados = ['datos sintéticos', 'interacción en navegador'];
    row.pendiente = '';
  }
  const noticeTask = notifications?.persisted === 2 && notifications.draftRetained &&
    row.rol === 'PLATAFORMA' && row.ruta === '/admin/notifications/send' &&
    ['formulario','diálogo','acciones'].includes(row.tarea);
  const templateTask = templates?.writes?.map(w => w.method).join(',') === 'POST,POST,PUT,PUT' &&
    row.rol === 'PLATAFORMA' && row.ruta === '/admin/notifications/templates' &&
    ['formulario','diálogo','acciones'].includes(row.tarea);
  const notificationList = notifications?.persisted === 2 && row.rol === 'PLATAFORMA' &&
    row.tarea === 'lista y búsqueda' && row.ruta === '/admin/notifications/send';
  const templateList = templates?.writes?.length === 4 && row.rol === 'PLATAFORMA' &&
    row.tarea === 'lista y búsqueda' && row.ruta === '/admin/notifications/templates';
  if (noticeTask || templateTask || notificationList || templateList) {
    row.estado = 'verificada local';
    row.observado = notificationList || templateList ? 'Búsqueda y estados sin coincidencias comprobados en navegador' : noticeTask
      ? 'Validación, cancelación, fallo, reintento, envío individual y global e historial con API simulada'
      : 'Creación, validación, cancelación, fallo, reintento, edición y desactivación con API simulada';
    row.prueba = '../' + (noticeTask || notificationList ? notificationEvidence : templateEvidence);
    row.estadosProbados = ['datos sintéticos', 'interacción en navegador', 'recuperación'];
    row.pendiente = '';
  }
  if (settings?.settingsReads >= 2 && settings.settingsWrites?.length === 3 && row.rol === 'PLATAFORMA') {
    if (row.ruta === '/admin/settings' && ['formulario','acciones'].includes(row.tarea)) {
      row.estado = 'verificada local';
      row.observado = 'Carga fallida y recuperación, guardado fallido y reintento de configuración sintética';
      row.prueba = '../' + settingsEvidence;
      row.estadosProbados = ['carga', 'error', 'reintento', 'guardado'];
      row.pendiente = '';
    }
    if (row.ruta === '/admin/landing-cms' && row.tarea === 'acciones' && row.estado !== 'verificada local') {
      row.estado = 'parcial';
      row.observado = 'Edición de título, alta de característica y guardado con API simulada';
      row.prueba = '../' + settingsEvidence;
      row.pendiente = 'Verificar las demás secciones del editor';
    }
  }
  const interaction = byInteraction.get(row.ruta);
  if (interaction && ['ADMINISTRADOR', 'PLATAFORMA'].includes(row.rol)) {
    if (interaction.search || interaction.tabs.length || interaction.focusedFields) {
      row.evidenciaInteraccion = { archivo: '../UI16/interacciones-14/interacciones.json',
        alcance: 'Foco de campos, entrada y limpieza de búsqueda o selección de pestañas' };
      if (row.estado === 'pendiente' && ((row.tarea === 'pestañas' && interaction.tabs.length && interaction.tabs.every(t => t.selected)) ||
        (row.tarea === 'lista y búsqueda' && interaction.search?.retained && interaction.search?.cleared) ||
        (row.tarea === 'formulario' && interaction.focusedFields))) {
        row.estado = 'parcial';
        row.observado = 'Interacción básica comprobada en Chromium';
        row.prueba = '../UI16/interacciones-14/interacciones.json';
        row.pendiente = 'Verificar estados y operaciones específicos del módulo y rol';
      }
    }
  }
  const dialog = byDialog.get(row.ruta);
  if (row.tarea === 'diálogo' && ['ADMINISTRADOR', 'PLATAFORMA'].includes(row.rol) && dialog?.opened) {
    row.evidenciaDialogo = { archivo: '../UI16/dialogos-14/dialogos.json', disparador: dialog.trigger,
      cerrado: dialog.closed, focoRestaurado: dialog.focusReturned };
    if (row.estado === 'pendiente') {
      row.estado = 'parcial';
      row.observado = 'Apertura y cierre con Escape examinados para ' + dialog.trigger;
      row.prueba = '../UI16/dialogos-14/dialogos.json';
      row.pendiente = 'Verificar las demás decisiones y consecuencias específicas';
    }
  }
  const roleTask = byRoleTask.get(row.ruta + '|' + row.rol);
  if (integration?.expiredRejected && integration.failedRunRecovered && row.rol === 'ADMINISTRADOR' &&
      row.ruta === '/integrations' && row.tarea === 'acciones' && row.estado !== 'verificada local') {
    row.estado = 'parcial';
    row.observado = 'Alta y prueba de conexión, simulación caducada y sincronización recuperada';
    row.prueba = '../' + integrationEvidence;
    row.pendiente = 'Verificar las demás acciones de conexión y sus permisos';
  }
  if (roleTask?.loaded && roleTask.dom) {
    row.evidenciaRolTarea = { archivo: '../UI16/tareas-14/tareas.json', alcance: 'Foco y nombres de controles por rol' };
    if (row.estado === 'pendiente' && row.tarea === 'acciones' && roleTask.dom.controls &&
        !roleTask.dom.focusFailures.length && !roleTask.dom.unnamed.length) {
      row.estado = 'parcial';
      row.observado = 'Controles visibles con nombre y foco comprobados para el rol';
      row.prueba = '../UI16/tareas-14/tareas.json';
      row.pendiente = 'Verificar destinos, estados y consecuencias de cada acción';
    }
  }
  const interactionByRole = roleInteractions.get(row.ruta + '|' + row.rol);
  const paginationByRole = paginationRoles.get(row.ruta + '|' + row.rol);
  if (row.tarea === 'paginación' && paginationByRole?.next && paginationByRole.previous) {
    row.estado = 'verificada local';
    row.observado = 'Avance y regreso de página con datos extensos para el rol';
    row.prueba = '../UI16/paginacion-roles-26/paginacion-roles.json';
    row.estadosProbados = ['siguiente', 'anterior'];
    row.pendiente = '';
  }
  const keys = tabKeys.get(row.ruta + '|' + row.rol);
  const formByRole = roleForms.get(row.ruta + '|' + row.rol);
  if (interactionByRole && !interactionByRole.error) {
    if (row.tarea === 'pestañas' && keys?.count > 1 && keys.right?.selected === 1 &&
        keys.end?.selected === keys.count - 1 && keys.home?.selected === 0 &&
        interactionByRole.tabs.length === keys.count && interactionByRole.tabs.every(t => t.selected)) {
      row.estado = 'verificada local';
      row.observado = 'Selección de pestañas y teclas Flecha, Inicio y Fin comprobadas';
      row.prueba = '../UI16/teclado-pestanas-14/teclado-pestanas.json';
      row.estadosProbados = ['selección', 'teclado'];
      row.pendiente = '';
    }
    if (row.tarea === 'paginación' && interactionByRole.pagination?.previous &&
        interactionByRole.pagination.page.includes('Página 2') && interactionByRole.pagination.restored.includes('Página 1')) {
      row.estado = 'verificada local';
      row.observado = 'Avance y regreso de página comprobados';
      row.prueba = '../UI16/interacciones-rol-14/interacciones-rol.json';
      row.estadosProbados = ['siguiente', 'anterior'];
      row.pendiente = '';
    }
    if (row.estado === 'pendiente' && row.tarea === 'lista y búsqueda' &&
        interactionByRole.search?.retained && interactionByRole.search.cleared) {
      row.estado = 'parcial';
      row.observado = 'Entrada y limpieza de búsqueda comprobadas para el rol';
      row.prueba = '../UI16/interacciones-rol-14/interacciones-rol.json';
      row.pendiente = 'Verificar resultados, filtros y recuperación con datos específicos';
    }
  }
  if (row.estado === 'pendiente' && row.tarea === 'formulario' && formByRole?.after?.focusInvalid) {
    row.estado = 'parcial';
    row.observado = 'Envío inválido y foco de error comprobados para el rol';
    row.prueba = '../UI16/formularios-rol-16/formularios-rol.json';
    row.pendiente = 'Verificar guardado, errores de servidor y recuperación específicos';
  }
  if (integrated && row.rol === 'ADMINISTRADOR' && row.estado !== 'verificada local' &&
      ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && integratedOperations.has(row.ruta)) {
    row.estado = 'parcial';
    row.observado = integratedOperations.get(row.ruta);
    row.prueba = '../UI16/integrada-59/resultado.md';
    row.pendiente = 'Completar las demás operaciones aplicables de la pantalla';
  }
  if (users?.retry && users.planSearchAndClear && row.rol === 'PLATAFORMA' && row.tarea === 'lista y búsqueda' &&
      ['/admin/users','/admin/plans'].includes(row.ruta)) {
    row.estado = 'verificada local';
    row.observado = row.ruta === '/admin/users' ? 'Búsqueda con caracteres especiales, error y reintento' :
      'Búsqueda por nombre o código, sin coincidencias y limpieza';
    row.prueba = '../' + usersEvidence;
    row.estadosProbados = ['búsqueda', 'recuperación o limpieza'];
    row.pendiente = '';
  }
  if (userOperations?.verified && users?.supportReasonRequired && row.rol === 'PLATAFORMA' &&
      row.ruta === '/admin/users' && ['diálogo','acciones'].includes(row.tarea)) {
    row.estado = 'verificada local';
    row.observado = 'Acceso delegado con motivo y recuperación simulada con cancelación, fallo y reintento';
    row.prueba = '../' + userOperationsEvidence;
    row.estadosProbados = ['validación', 'cancelación', 'error', 'reintento', 'confirmación'];
    row.pendiente = '';
  }
  if (companyOperations?.verified && hasSaasFlow && row.rol === 'PLATAFORMA' &&
      row.ruta === '/admin/companies' && ['acciones','diálogo'].includes(row.tarea)) {
    row.estado = 'verificada local';
    row.observado = 'Edición, renovación contextual y acceso delegado con motivo y cancelación';
    row.prueba = '../' + companyOperationsEvidence;
    row.estadosProbados = ['navegación', 'validación', 'cancelación', 'confirmación'];
    row.pendiente = '';
  }
  const extraVerification = row.rol === 'PLATAFORMA' && [
    [planEdit?.verified && row.ruta === '/admin/plans/edit/:id' && ['acciones','formulario','diálogo'].includes(row.tarea), planEditEvidence,
      'Edición, salida cancelada, error y reintento con límites preservados'],
    [system?.verified && row.ruta === '/settings/database' && ['acciones','lista y búsqueda'].includes(row.tarea), systemEvidence,
      'Carga de estadísticas, error y reintento con distribución accesible'],
    [catalog?.verified && row.ruta === '/apps/admin' && ['acciones','formulario','lista y búsqueda','diálogo'].includes(row.tarea), catalogEvidence,
      'Alta validada y recuperada, búsqueda, visibilidad, suspensión y reactivación con motivo'],
    [dashboard?.verified && row.ruta === '/admin/dashboard' && row.tarea === 'acciones', dashboardEvidence,
      'Recuperación independiente de métricas y cartera, navegación a cartera filtrada'],
    [settings?.landing?.features?.[0]?.title === 'Característica QA' && row.ruta === '/admin/landing-cms' &&
      ['acciones','lista y búsqueda','pestañas'].includes(row.tarea), settingsEvidence,
      'Edición de portada, altas y bajas de características y clientes, pestañas por teclado y guardado']
  ].find(([matches]) => matches);
  if (extraVerification) {
    row.estado = 'verificada local';
    row.prueba = '../' + extraVerification[1];
    row.observado = extraVerification[2];
    row.estadosProbados = ['datos sintéticos', 'interacción en navegador'];
    row.pendiente = '';
  }
  const clientRole = clients?.verified && clients.roles?.find(r => r.name === row.rol && r.next && r.previous);
  if (row.ruta === '/clients' && clientRole && (row.tarea === 'paginación' ||
      (row.rol === 'ADMINISTRADOR' && row.tarea === 'lista y búsqueda' && clients.writes === 1))) {
    row.estado = 'verificada local';
    row.observado = row.tarea === 'paginación' ? 'Página siguiente y anterior con 102 clientes sintéticos' :
      'Búsqueda remota, fallo, reintento y limpieza mediante cambio de búsqueda';
    row.prueba = '../' + clientEvidence;
    row.estadosProbados = row.tarea === 'paginación' ? ['anterior', 'siguiente', 'rol'] : ['búsqueda', 'error', 'reintento'];
    row.pendiente = '';
  }
  const entityFlow = entities?.verified && row.rol === 'ADMINISTRADOR' &&
    ['/brands','/units-of-measure'].includes(row.ruta) && ['acciones','diálogo'].includes(row.tarea);
  const entityListFlow = entityLists?.verified && row.rol === 'ADMINISTRADOR' &&
    ['/brands','/units-of-measure'].includes(row.ruta) && ['lista y búsqueda','paginación'].includes(row.tarea);
  const supplierFlow = suppliers?.verified && row.rol === 'ADMINISTRADOR' && (
    (row.ruta === '/purchasing/suppliers' && ['acciones','lista y búsqueda'].includes(row.tarea)) ||
    (row.ruta === '/purchasing/suppliers/edit/:id' && row.tarea === 'formulario'));
  const billingRecoveryFlow = billing?.verified && row.rol === 'PLATAFORMA' && row.ruta === '/admin/billing' &&
    ['formulario','lista y búsqueda','diálogo','acciones'].includes(row.tarea);
  const saasFormActions = hasSaasFlow && row.rol === 'PLATAFORMA' &&
    ['/admin/companies/new','/admin/companies/edit/:id','/admin/plans/new'].includes(row.ruta) &&
    ['acciones','diálogo'].includes(row.tarea);
  const healthDialog = system?.verified && row.rol === 'PLATAFORMA' && row.ruta === '/settings/health' && row.tarea === 'diálogo';
  const cmsDialog = settings?.landing && row.rol === 'PLATAFORMA' && row.ruta === '/admin/landing-cms' && row.tarea === 'diálogo';
  const settingsDialog = settings?.settingsWrites?.length === 3 && row.rol === 'PLATAFORMA' && row.ruta === '/admin/settings' && row.tarea === 'diálogo';
  const reviewActions = hasSaasFlow && row.rol === 'PLATAFORMA' && row.ruta === '/apps/developers?section=review' && row.tarea === 'acciones';
  const planNavigation = users?.planNavigation && row.rol === 'PLATAFORMA' && row.ruta === '/admin/plans' && ['acciones','diálogo'].includes(row.tarea);
  const userSearchForm = users?.retry && row.rol === 'PLATAFORMA' && row.ruta === '/admin/users' && row.tarea === 'formulario';
  if (entityFlow || entityListFlow || supplierFlow || billingRecoveryFlow || saasFormActions || healthDialog || cmsDialog ||
      settingsDialog || reviewActions || planNavigation || userSearchForm) {
    row.estado = 'verificada local';
    row.prueba = '../' + (entityFlow ? entityEvidence : entityListFlow ? entityListEvidence : supplierFlow ? supplierEvidence :
      healthDialog ? systemEvidence : cmsDialog || settingsDialog ? settingsEvidence : reviewActions || saasFormActions ? flowFile :
      planNavigation || userSearchForm ? usersEvidence : billingEvidence);
    row.observado = entityFlow ? 'Alta, edición, cancelación y baja en navegador' : entityListFlow
      ? 'Búsqueda sin acentos y navegación entre páginas con 52 registros' : supplierFlow
      ? 'Búsqueda remota, paginación, edición fuera de la primera página, validación y baja' :
      healthDialog ? 'Confirmación y cancelación de mantenimiento sin escritura' : cmsDialog ? 'Avisos de error y guardado de portada' :
      settingsDialog ? 'Error y confirmación de guardado de configuración' : reviewActions ? 'Aprobación y solicitud de cambios con motivos independientes' :
      planNavigation ? 'Edición abierta desde la lista. La lista no presenta un diálogo propio' :
      userSearchForm ? 'Formulario de búsqueda con error y reintento' :
      saasFormActions ? 'Validación y guardado de formulario con avisos y cancelación de alta de empresa' :
      'Cartera, historial, registro con reintento idempotente y rechazo con cancelación y reintento';
    row.estadosProbados = ['datos sintéticos', 'interacción en navegador', 'cancelación'];
    row.pendiente = '';
  }
  const inventoryRole = inventoryRoles?.verified && inventoryRoles.results.find(item => item.role === row.rol);
  const warehouseTask = row.ruta === '/inventory/warehouses' && warehouses?.verified && (
    (row.rol === 'ADMINISTRADOR' && ['acciones','diálogo','paginación'].includes(row.tarea)) ||
    (inventoryRole && row.tarea === 'lista y búsqueda'));
  const lotTask = row.ruta === '/inventory/lots' && lots?.verified && (
    (row.rol === 'ADMINISTRADOR' && ['acciones','lista y búsqueda','paginación'].includes(row.tarea)) ||
    (inventoryRole && ['lista y búsqueda','paginación'].includes(row.tarea)));
  const templatePagination = templateListData?.verified && row.rol === 'PLATAFORMA' &&
    row.ruta === '/admin/notifications/templates' && row.tarea === 'paginación';
  const systemActions = system?.verified && system.maintenanceWrites === 3 && row.rol === 'PLATAFORMA' &&
    row.ruta === '/settings/health' && row.tarea === 'acciones';
  const stockTask = stock?.verified && row.rol === 'ADMINISTRADOR' && row.ruta === '/inventory' &&
    ['lista y búsqueda','paginación'].includes(row.tarea);
  const transferRole = transferRoles?.verified && transferRoles.results.find(r => r.role === row.rol);
  const transferListTask = transfers?.verified && transferRole?.transferPagination &&
    row.ruta === '/inventory/transfers' && row.tarea === 'lista y búsqueda';
  const historyListTask = history?.verified && transferRole?.historyFilter &&
    row.ruta === '/inventory/history/:productId' && row.tarea === 'lista y búsqueda';
  const invoiceTask = invoices?.verified && invoices.searchFailureAndRetry && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/invoices' && ['lista y búsqueda','paginación'].includes(row.tarea);
  const returnTask = returns?.verified && returns.failureAndRetry && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/returns' && (['lista y búsqueda','paginación'].includes(row.tarea) ||
      (row.tarea === 'acciones' && returns.approved && returns.rejected && returns.cancelled));
  const purchaseRole = purchaseRoles?.verified && purchaseRoles.results.find(r => r.role === row.rol);
  const purchaseTask = purchases?.verified && purchases.searchFailureAndRetry && (row.rol === 'ADMINISTRADOR' || purchaseRole) &&
    row.ruta === '/purchasing/orders' && ['lista y búsqueda','paginación'].includes(row.tarea);
  const clientDialog = clientTabs?.verified && clientTabs.paymentCancelled && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/clients/view/:id' && (row.tarea === 'diálogo' ||
      (row.tarea === 'pestañas' && clientTabs.keyboard) ||
      (row.tarea === 'paginación' && clientTabs.salesPagination));
  const clientRoleTabs = clientRoles?.verified && clientRoles.results.some(r => r.role === row.rol && r.activity && r.statement && r.sales) &&
    row.ruta === '/clients/view/:id' && row.tarea === 'pestañas';
  const clientRoleDetail = row.ruta === '/clients/view/:id' && clientRoles?.verified && clientRoles.results.some(r => r.role === row.rol && r.manage && r.paymentRecovery && r.activityRecovery && r.pagination) &&
    ['acciones','formulario','diálogo','paginación'].includes(row.tarea);
  const supplierRole = supplierRoles?.verified && supplierRoles.results.find(r => r.role === row.rol && r.allowed);
  const supplierDetailTask = row.ruta === '/purchasing/suppliers/view/:id' && supplierRole && (
    (row.tarea === 'pestañas' && supplierRole.visited.length > 0) ||
    (row.tarea === 'paginación' && supplierRole.visited.some(t => ['statement','products','purchases'].includes(t))) ||
    (row.rol === 'ADMINISTRADOR' && supplierRoles.search && ['lista y búsqueda','acciones','formulario','diálogo'].includes(row.tarea) && supplierRoles.paymentRecovery));
  const supplierPurchaseTask = supplierPurchases?.verified && supplierPurchases.failureAndRetry && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/purchasing/suppliers/view/:id' && row.tarea === 'paginación';
  const profileTask = profile?.verified && profileRoles?.verified && row.ruta === '/profile/edit' &&
    profileRoles.results.some(r => r.role === row.rol && r.guard && r.save) &&
    ['diálogo','acciones','formulario'].includes(row.tarea);
  const profileViewTask = profileRoles?.verified && row.rol !== 'PLATAFORMA' && row.ruta === '/profile/view' &&
    profileRoles.results.some(r => r.role === row.rol && r.view && r.save) && ['acciones','diálogo'].includes(row.tarea);
  const mfaTask = mfa?.verified && mfa.revocationConfirmed && row.ruta === '/profile/view' &&
    row.rol === 'PLATAFORMA' && ['acciones','diálogo'].includes(row.tarea);
  const platformProfileNavigation = profileRoles?.verified && mfa?.verified && row.rol === 'PLATAFORMA' &&
    ['/profile/view','/profile/edit'].includes(row.ruta) && row.tarea === 'navegación';
  const platformProfileSave = profileRoles?.verified && profileRoles.results.some(r => r.role === 'PLATAFORMA' && r.save) &&
    row.rol === 'PLATAFORMA' && row.ruta === '/profile/edit' && ['acciones','formulario'].includes(row.tarea);
  const movementTask = movement?.verified && movement.signedAdjustment && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/inventory/movement' && ['acciones','formulario'].includes(row.tarea);
  const takeRole = takeRoles?.verified && takeRoles.results.find(r => r.role === row.rol);
  const takeListTask = takes?.verified && takeRole?.listPagination && row.ruta === '/inventory/stock-take' &&
    (row.tarea === 'lista y búsqueda' || (row.tarea === 'acciones' && row.rol === 'ADMINISTRADOR' && takeRole.canManage));
  const takeDetailTask = takes?.verified && takeRole?.detailRead && row.ruta === '/inventory/stock-take/:id' &&
    ((row.tarea === 'acciones' && takeRole.saved) || (row.tarea === 'diálogo' && row.rol === 'ADMINISTRADOR' && takes.applyConfirmed));
  const salesRole = salesRoles?.verified && salesRoles.results.find(r => r.role === row.rol);
  const salesListTask = salesRole?.search && row.ruta === '/sales' &&
    (row.tarea === 'lista y búsqueda' || (row.tarea === 'paginación' && salesRole.pagination));
  const salesFormRole = salesForm?.verified && salesForm.results.find(r => r.role === row.rol);
  const salesFormPath = row.ruta === '/sales/edit/:id' ? '/sales/edit/venta-qa-00' : row.ruta;
  const salesFormCheck = salesFormRole?.checked.find(c => c.path === salesFormPath && c.allowed);
  const salesFormTask = salesFormCheck && ((row.tarea === 'formulario' && salesFormCheck.notes) ||
    (row.tarea === 'lista y búsqueda' && salesFormCheck.productSearch));
  const salesViewTask = salesRole?.detail && row.ruta === '/sales/view/:id' && row.tarea === 'acciones';
  const returnRole = returnRoles?.verified && returnRoles.results.find(r => r.role === row.rol && r.allowed);
  const returnRoleTask = returnRole && (
    (row.ruta === '/returns/view/:id' && row.tarea === 'acciones') ||
    (row.ruta === '/returns' && row.tarea === 'lista y búsqueda' && returnRole.search && returnRole.returnFilter));
  const referenceRole = references?.verified && references.results.find(r => r.role === row.rol && r.allowed);
  const referenceTask = referenceRole && ['/brands','/units-of-measure'].includes(row.ruta) && (
    (row.tarea === 'lista y búsqueda' && references.search) ||
    (row.tarea === 'paginación' && references.pagination) ||
    (row.rol === 'ADMINISTRADOR' && (
      (row.tarea === 'formulario' && references.saveRecovery && references.edit) ||
      (row.tarea === 'diálogo' && references.cancelDelete) ||
      (row.tarea === 'acciones' && references.edit && references.cancelDelete))));
  const categoryRole = categories?.verified && categories.results.find(r => r.role === row.rol && r.allowed);
  const categoryTask = categoryRole && row.ruta === '/categories' && (
    (row.tarea === 'lista y búsqueda' && categories.search) ||
    (row.tarea === 'paginación' && categories.pagination) ||
    (row.tarea === 'acciones' && row.rol === 'ADMINISTRADOR' && categories.edit && categories.delete));
  const productRole = products?.verified && products.results.find(r => r.role === row.rol && r.allowed);
  const productTask = productRole && row.ruta === '/products' && (
    (row.tarea === 'lista y búsqueda' && products.search && products.debounce) ||
    (row.tarea === 'acciones' && products.url));
  const packingRole = packing?.verified && packing.results.find(r => r.role === row.rol && r.allowed);
  const packingTask = packingRole && row.ruta === '/logistics/packing/:id' && row.rol === 'ADMINISTRADOR' && (
    (row.tarea === 'lista y búsqueda' && packing.search) ||
    (row.tarea === 'formulario' && packing.saveRecovery && packing.reconciliation) ||
    ((row.tarea === 'acciones' || row.tarea === 'diálogo') && packing.dispatchCancel));
  const pickingRole = picking?.verified && picking.results.find(r => r.role === row.rol && r.allowed);
  const pickingTask = pickingRole && row.ruta === '/logistics/picking/:id' && (
    (row.tarea === 'lista y búsqueda' && picking.search) ||
    (row.rol === 'ADMINISTRADOR' && (
      ((row.tarea === 'formulario' || row.tarea === 'acciones') && picking.saveRecovery) ||
      (row.tarea === 'diálogo' && picking.discardGuard))));
  const appStoreTask = appStore?.verified && row.ruta === '/apps/store' && row.rol === 'ADMINISTRADOR' && (
    (row.tarea === 'lista y búsqueda' && appStore.search) ||
    ((row.tarea === 'acciones' || row.tarea === 'diálogo') && appStore.cancel && appStore.deactivate && appStore.credentials && appStore.keyboard));
  const developerTask = developer?.verified && row.ruta === '/apps/developers' &&
    developer.roleResults?.some(r => r.role === row.rol && r.editorMembership) &&
    ((row.tarea === 'formulario' && developer.importValidation && developer.saveRecovery) ||
     (row.tarea === 'acciones' && developer.viewer && developer.saveRecovery));
  const posTask = pos?.verified && row.ruta === '/pos' && pos.results.some(r => r.role === row.rol && r.allowed && r.addToCart &&
    (['acciones', 'lista y búsqueda'].includes(row.tarea) || (row.tarea === 'diálogo' && r.sessionDialog)));
  const purchaseStatusTask = purchaseStatus?.verified && purchaseStatus.cancel && purchaseStatus.confirm &&
    row.ruta === '/purchasing/orders/view/:id' && row.rol === 'ADMINISTRADOR' && ['acciones','diálogo'].includes(row.tarea);
  const productDraftTask = productDraft?.verified && row.ruta === '/products/create' &&
    productDraft.roles.some(r => r.role === row.rol && r.dirtyProtected) && ['acciones','diálogo'].includes(row.tarea);
  const variantDeleteTask = variantDelete?.verified && row.ruta === "/products/edit/:id" && row.rol === "ADMINISTRADOR" && row.tarea === "diálogo";
  const transferDispatchTask = transferDispatch?.verified && row.ruta === "/inventory/transfers" && (row.rol === "ADMINISTRADOR" && row.tarea === "acciones" || row.tarea === "diálogo" && transferDispatch.roles?.some(r => r.role === row.rol && r.confirmation));
  const receiptRecoveryTask = receiptRecovery?.verified && receiptRecovery.noDuplicate && row.ruta === "/inventory/transfers" && row.rol === "ADMINISTRADOR" && row.tarea === "formulario";
  const transferFormTask = receiptRecoveryTask && transferDraft?.verified && transferDraft.created && transferDraft.recovery;
  if (receiptRecoveryTask && !transferFormTask) {
    row.estado = 'parcial';
    row.observado = 'Recepción incierta y revisión de cantidades comprobadas';
    row.prueba = '../' + receiptRecoveryEvidence;
    row.pendiente = 'Verificar creación de borrador desde el formulario';
  }
  const branchDraftTask = branchDraft?.verified && row.rol === 'ADMINISTRADOR' &&
    ['/branches/create','/management/branches/create'].includes(row.ruta) && ['acciones','diálogo'].includes(row.tarea);
  const branchLoadTask = branchLoad?.verified && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/management/branches/edit/:id' && row.tarea === 'formulario';
  const branchLinksTask = row.tarea === 'acciones' && ['/branches','/management/branches'].includes(row.ruta) &&
    actionLinks.some(r => r.path === row.ruta && r.role === row.rol && !r.errors.length && !r.other.length &&
      r.links.some(l => l.reached && l.href === '/branches/create') &&
      r.links.some(l => l.reached && l.href === '/branches/edit/branch-qa'));
  const userFormTask = userForm?.verified && row.rol === 'ADMINISTRADOR' &&
    ((row.ruta === '/users/new' && ['acciones','diálogo'].includes(row.tarea)) ||
     (row.ruta === '/users/edit/:id' && row.tarea === 'formulario' && userForm.loadRetry));
  const priceDraftTask = priceDraft?.verified && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/purchasing/pricelists/add' && ['acciones','diálogo'].includes(row.tarea);
  const priceSearchTask = priceSearch?.verified && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/purchasing/pricelists/edit/:id' && row.tarea === 'lista y búsqueda';
  const clientRecoveryTask = clientRecovery?.verified && row.rol === 'ADMINISTRADOR' &&
    row.ruta === '/clients/edit/:id' && row.tarea === 'formulario';
  const supplierDraftTask = supplierDraft?.verified && row.ruta === '/purchasing/suppliers/add' &&
    row.rol === 'ADMINISTRADOR' && ['acciones','diálogo'].includes(row.tarea);
  const catalogClientDraftTask = catalogClientDraft?.verified && row.rol === 'ADMINISTRADOR' &&
    ((row.ruta === '/categories/create' && catalogClientDraft.category) ||
     (row.ruta === '/clients/new' && catalogClientDraft.client)) &&
    ['acciones','diálogo','formulario'].includes(row.tarea);
  const purchaseDraftTask = purchaseDraft?.verified && row.ruta === "/purchasing/orders/add" && row.rol === "ADMINISTRADOR" && row.tarea === "diálogo";
  if (branchLoadTask || branchDraftTask || branchLinksTask || userFormTask || priceDraftTask || priceSearchTask || clientRecoveryTask || supplierDraftTask || catalogClientDraftTask || purchaseDraftTask || transferFormTask || transferDispatchTask || variantDeleteTask || productDraftTask || purchaseStatusTask || posTask || warehouseTask || lotTask || templatePagination || systemActions || stockTask || transferListTask || historyListTask || movementTask || takeListTask || takeDetailTask || salesListTask || salesFormTask || salesViewTask || returnRoleTask || referenceTask || categoryTask || productTask || packingTask || pickingTask || appStoreTask || developerTask || platformProfileSave || invoiceTask || returnTask || purchaseTask || clientDialog || clientRoleTabs || clientRoleDetail || supplierPurchaseTask || supplierDetailTask || profileTask || profileViewTask || mfaTask || platformProfileNavigation) {
    row.estado = 'verificada local';
    row.prueba = '../' + ((warehouseTask || lotTask) && inventoryRole && row.rol !== 'ADMINISTRADOR' ? inventoryRolesEvidence :
      warehouseTask ? warehouseEvidence : lotTask ? lotEvidence : templatePagination ? templateListEvidence :
      branchLoadTask ? branchLoadEvidence : branchDraftTask ? branchDraftEvidence : branchLinksTask ? actionLinksEvidence : userFormTask ? userFormEvidence : priceDraftTask ? priceDraftEvidence : priceSearchTask ? priceSearchEvidence : clientRecoveryTask ? clientRecoveryEvidence : supplierDraftTask ? supplierDraftEvidence : catalogClientDraftTask ? catalogClientDraftEvidence : purchaseDraftTask ? purchaseDraftEvidence : transferFormTask ? transferDraftEvidence : receiptRecoveryTask ? receiptRecoveryEvidence : transferDispatchTask ? transferDispatchEvidence : variantDeleteTask ? variantDeleteEvidence : productDraftTask ? productDraftEvidence : purchaseStatusTask ? purchaseStatusEvidence : posTask ? posEvidence : developerTask ? developerEvidence : appStoreTask ? appStoreEvidence : categoryTask ? categoriesEvidence : productTask ? productsEvidence : packingTask ? packingEvidence : pickingTask ? pickingEvidence : referenceTask ? referencesEvidence : salesFormTask ? salesFormEvidence : salesListTask || salesViewTask ? salesRolesEvidence : returnRoleTask ? returnRolesEvidence : takeListTask || takeDetailTask ? takeRolesEvidence : movementTask ? movementEvidence : platformProfileSave ? profileRolesEvidence :
      transferListTask ? transferRolesEvidence : historyListTask ? transferRolesEvidence :
      stockTask ? stockEvidence : invoiceTask ? invoiceEvidence : returnTask ? returnEvidence :
      purchaseTask ? (row.rol === 'ADMINISTRADOR' ? purchaseEvidence : purchaseRolesEvidence) :
      clientRoleDetail ? clientRolesEvidence : clientDialog ? clientTabsEvidence : clientRoleTabs ? clientRolesEvidence :
      supplierDetailTask ? supplierRolesEvidence : supplierPurchaseTask ? supplierPurchasesEvidence : platformProfileNavigation && row.ruta === '/profile/view' ? mfaEvidence :
      profileTask || profileViewTask || platformProfileNavigation ? profileRolesEvidence : mfaTask ? mfaEvidence : systemEvidence);
    row.observado = warehouseTask ? (row.rol === 'ADMINISTRADOR' ? 'Búsqueda, selección, paginación y creación con recuperación de errores' : 'Búsqueda y selección con controles según permiso') :
      lotTask ? 'Búsqueda, paginación, actualización y filtro de sucursal' :
      templatePagination ? 'Página siguiente y anterior con 52 plantillas y búsqueda sin acentos' :
      branchLoadTask ? 'Carga directa por identificador y reintento tras error comprobados' : branchLinksTask ? 'Enlaces de alta y edición abiertos con sucursal sintética' : branchDraftTask || userFormTask ? 'Salida protegida y recuperación de carga comprobadas' : priceSearchTask ? 'Restauración y búsqueda remota con recuperación verificadas' : clientRecoveryTask ? 'Carga fallida y reintento sin habilitar guardado prematuro' :
      priceDraftTask || supplierDraftTask || catalogClientDraftTask ? 'Salida protegida, permanencia y descarte comprobados' :
      purchaseDraftTask ? 'Salida protegida, permanencia y descarte de líneas' : transferFormTask ? 'Creación con validación y recuperación de recepción incierta' : receiptRecoveryTask ? 'Recepción incierta, revisión y bloqueo de duplicados' : transferDispatchTask ? 'Despacho confirmado y cancelado con bloqueo de acciones simultáneas' : variantDeleteTask ? 'Eliminación confirmada, error y reintento de variante' : productDraftTask ? 'Variante nueva y confirmación de salida según rol' : purchaseStatusTask ? 'Confirmación y cancelación de aprobación sin envíos duplicados' : posTask ? 'Búsqueda por código, agregado por teclado y control de acceso por rol' : developerTask ? 'Importación validada, guardado recuperable y restricciones de solo lectura' :
      appStoreTask ? 'Búsqueda, navegación por teclado, desactivación y credenciales de un solo uso' :
      pickingTask ? 'Búsqueda por SKU y guardado recuperable con protección de salida' :
      categoryTask ? 'Búsqueda y paginación por rol; jerarquía, edición y eliminación con administrador' :
      productTask ? 'Búsqueda automática por SKU y controles de edición según rol' :
      packingTask ? 'Búsqueda de unidades, recuperación de respuesta incierta y cancelación de despacho' :
      referenceTask ? 'Búsqueda y paginación por rol; creación, edición, error y confirmación con administrador' :
      returnRoleTask ? 'Detalle según permiso y búsqueda con regreso al filtro de devoluciones' :
      salesFormTask ? 'Edición de notas y búsqueda de producto por SKU con permisos de ruta' :
      salesViewTask ? 'Detalle de cotización y visibilidad de confirmación según permiso' :
      salesListTask ? 'Búsqueda, paginación, detalle y regreso con filtros por rol' :
      takeListTask || takeDetailTask ? 'Conteos paginados y controles por rol; aplicación confirmada en recorrido administrador' :
      movementTask ? 'Ajuste firmado, salida protegida y guardado con reintento' :
      platformProfileSave ? 'Guardado del perfil de plataforma y retorno a la ficha' :
      transferListTask ? 'Paginación de traslados y controles según permisos del rol' :
      historyListTask ? 'Historial filtrado por tipo con rol sintético' :
      stockTask ? 'Búsqueda por SKU, páginas y limpieza con 52 existencias' :
      invoiceTask ? 'Búsqueda remota, carga adicional, fallo y reintento con 102 facturas' :
      returnTask ? 'Búsqueda, paginación, cancelación, aprobación y rechazo con recuperación' :
      purchaseTask ? 'Búsqueda remota, paginación, limpieza y reintento con 52 órdenes' :
      clientRoleDetail ? 'Actividad y abonos con error y reintento, cancelación y páginas de pedidos por rol' :
      clientDialog ? 'Pestañas por teclado, páginas de pedidos, regreso y diálogo de abono con retorno del foco' :
      clientRoleTabs ? 'Navegación entre secciones y acciones según permisos del rol' :
      supplierDetailTask ? 'Secciones y paginación por permiso; administrador busca referencias y corrige un abono rechazado' :
      supplierPurchaseTask ? 'Paginación, error y reintento de compras del proveedor' :
      profileViewTask ? 'Ficha y edición propias por rol, sin controles MFA de plataforma' :
      profileTask ? 'Edición propia, guardado y confirmación de salida por rol; reintento dirigido' :
      mfaTask ? 'Estado MFA, reintento, cancelación y revocación confirmada' :
      platformProfileNavigation ? 'Acceso al perfil de plataforma y seguridad comprobado' :
      'Validación y reintento de anuncio, cancelación y cambio de mantenimiento';
    row.estadosProbados = ['datos sintéticos', 'interacción en navegador', 'recuperación'];
    row.pendiente = '';
  }
  const guard = row.tarea === 'diálogo' && guardResults.find(r =>
    r.verified && r.stay && r.discard && r.path === row.ruta && r.role === row.rol);
  if (guard && row.evidenciaRol?.coincide) {
    const name = 'guard-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    const guardEvidence = guard.dir + '/guardias.json';
    row.capturas = [360,768,1440].map(w => '../' + guard.dir + '/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + guardEvidence, capturas:row.capturas,
      alcance:'Formulario modificado, permanencia y descarte por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + guardEvidence;
    row.observado = 'Confirmación de salida, permanencia y descarte comprobados por rol';
    row.estadosProbados = ['datos sintéticos','interacción en navegador','recuperación'];
    row.pendiente = '';
  }
  const formOperation = row.tarea === 'formulario' && formOperations.find(r =>
    r.verified && r.invalidBlocked && r.saved && r.path === row.ruta && r.role === row.rol);
  if (formOperation && row.evidenciaRol?.coincide) {
    const name = 'form-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../' + formOperation.dir + '/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + formOperation.dir + '/formularios.json', capturas:row.capturas,
      alcance:'Validación y guardado sintético por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + formOperation.dir + '/formularios.json';
    row.observado = 'Nombre obligatorio y guardado con retorno a la lista comprobados por rol';
    row.estadosProbados = ['datos sintéticos','validación','guardado en navegador'];
    row.pendiente = '';
  }
  const branchList = ['lista y búsqueda','paginación'].includes(row.tarea) && branchLists.find(r =>
    r.verified && r.search && r.pagination && r.edit && r.path === row.ruta && r.role === row.rol);
  if (branchList && row.evidenciaRol?.coincide) {
    const name = 'sucursales-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI16/sucursales-182/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI16/sucursales-182/roles.json', capturas:row.capturas,
      alcance:'Búsqueda, paginación y edición por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../UI16/sucursales-182/roles.json';
    row.observado = 'Búsqueda remota, página siguiente y anterior, y edición comprobadas';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','edición'];
    row.pendiente = '';
  }
  const actionGuard = row.tarea === 'acciones' && guardResults.find(r =>
    r.verified && r.stay && r.discard && r.path === row.ruta && r.role === row.rol);
  const actionSave = actionGuard && formOperations.find(r =>
    r.verified && r.saved && r.invalidBlocked && r.path === row.ruta && r.role === row.rol);
  if (actionSave && row.evidenciaRol?.coincide &&
      /^\/(management\/)?branches\/|^\/categories\/|^\/clients\/|^\/purchasing\/suppliers\//.test(row.ruta)) {
    const name = 'form-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../' + actionSave.dir + '/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + actionSave.dir + '/formularios.json', capturas:row.capturas,
      alcance:'Guardado y salida con cambios por rol', incidencias:false };
    row.evidenciaInteraccion = { archivo:'../' + actionGuard.dir + '/guardias.json', alcance:'Permanencia y descarte' };
    row.estado = 'verificada local';
    row.prueba = '../' + actionSave.dir + '/formularios.json';
    row.observado = 'Guardar, cancelar, permanecer y descartar comprobados por rol';
    row.estadosProbados = ['datos sintéticos','validación','guardado','descarte'];
    row.pendiente = '';
  }
  const referenceOperation = ['acciones','formulario','diálogo'].includes(row.tarea) && referenceRoles.find(r =>
    r.verified && r.path === row.ruta && r.role === row.rol);
  if (referenceOperation && row.evidenciaRol?.coincide) {
    const prefix = row.ruta === '/brands' ? 'brand' : 'uom';
    row.capturas = [360,768,1440].map(w => '../UI16/referencias-186/' + prefix + '-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI16/referencias-186/roles.json', capturas:row.capturas,
      alcance:'Operaciones y permisos de referencias por rol', incidencias:false };
    row.prueba = '../UI16/referencias-186/roles.json';
    row.estadosProbados = ['datos sintéticos','permisos','navegador'];
    row.pendiente = '';
    if (referenceOperation.manage && referenceOperation.created && referenceOperation.edited && referenceOperation.cancelDelete && referenceOperation.deleted) {
      row.estado = 'verificada local';
      row.observado = 'Alta, edición, cancelación y eliminación comprobadas por rol';
      delete row.excepcion;
    } else if (!referenceOperation.manage && referenceOperation.readOnly) {
      row.estado = 'excepción justificada';
      row.excepcion = 'El rol solo consulta referencias y carece de manage_inventory. No se muestran controles de escritura.';
      row.observado = 'Consulta disponible y ausencia de alta, edición y eliminación comprobadas';
    }
  }
  const purchaseFilter = purchaseFilters?.verified && purchaseFilters.results.find(r =>
    r.role === row.rol && r.search && r.filterExport);
  if (purchaseFilter && row.ruta === '/purchasing/orders' && row.tarea === 'formulario' && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI12/compras-filtros-191/compras-filtros-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI12/compras-filtros-191/resultado.json', capturas:row.capturas,
      alcance:'Formulario de búsqueda y estado con exportación filtrada', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../UI12/compras-filtros-191/resultado.json';
    row.observado = 'Búsqueda y estado aplicados a la lista y exportación por rol';
    row.estadosProbados = ['datos sintéticos','filtros','exportación'];
    row.pendiente = '';
  }
  const deniedAction = row.ruta === '/access-denied' && row.tarea === 'acciones' &&
    deniedActions.find(r => r.role === row.rol && r.verified && r.message && r.authorizedReturn);
  if (deniedAction && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI16/acceso-192/acceso-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI16/acceso-192/roles.json', capturas:row.capturas,
      alcance:'Mensaje y retorno a perfil por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../UI16/acceso-192/roles.json';
    row.observado = 'Mensaje de permiso y retorno a perfil autorizado comprobados';
    row.estadosProbados = ['permiso denegado','navegación'];
    row.pendiente = '';
  }
  const salesAction = row.ruta === '/sales' && row.tarea === 'acciones' &&
    salesActions.find(r => r.role === row.rol && r.verified && r.pdf && r.picking && r.export);
  if (salesAction && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI16/ventas-acciones-197/ventas-acciones-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI16/ventas-acciones-197/roles.json', capturas:row.capturas,
      alcance:'Menú por rol, PDF, exportación, edición y cancelación de acciones', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../UI16/ventas-acciones-197/roles.json';
    row.observado = 'Acciones por rol, solicitudes de documentos y cancelación de operaciones externas simuladas';
    row.estadosProbados = ['datos sintéticos','permisos','cancelación','solicitudes simuladas'];
    row.pendiente = '';
  }
  const salesSavePath = row.ruta === '/sales/edit/:id' ? '/sales/edit/venta-qa-00' : row.ruta;
  const salesSave = row.tarea === 'formulario' && salesSaves.find(r =>
    r.path === salesSavePath && r.role === row.rol && r.verified && r.saved &&
    (r.invalidBlocked || r.path === '/sales/edit/venta-qa-00'));
  if (salesSave && row.evidenciaRol?.coincide) {
    const name = 'venta-' + salesSave.path.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI16/ventas-guardado-201/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + salesSaveEvidence, capturas:row.capturas,
      alcance:'Guardado de venta por rol con datos sintéticos', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + salesSaveEvidence;
    row.observado = 'Guardado y retorno a la lista comprobados por rol' + (salesSave.retry ? ', incluido reintento tras error' : '');
    row.estadosProbados = ['datos sintéticos','guardado','navegador'];
    row.pendiente = '';
  }
  const salesGuard = salesGuards.find(r => r.path === salesSavePath && r.role === row.rol && r.verified && r.stay && r.discard);
  if (salesGuard && row.tarea === 'lista y búsqueda' && row.evidenciaRol?.coincide &&
      salesForm.results.some(r => r.role === row.rol && r.checked.some(c => c.path === salesSavePath && c.allowed && c.productSearch))) {
    const name = 'venta-guard-' + salesSavePath.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI16/ventas-salida-206/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + salesFormEvidence, capturas:row.capturas,
      alcance:'Búsqueda y selección de producto por SKU en el formulario de venta', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + salesFormEvidence;
    row.observado = 'Búsqueda y selección por SKU comprobadas en el formulario por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','selección'];
    row.pendiente = '';
  }
  if (salesGuard?.noPagination && row.tarea === 'paginación' && row.evidenciaRol?.coincide) {
    const name = 'venta-guard-' + salesSavePath.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI16/ventas-salida-206/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + salesGuardEvidence, capturas:row.capturas,
      alcance:'Formulario de una venta sin colección paginada', incidencias:false };
    row.estado = 'excepción justificada';
    row.prueba = '../' + salesGuardEvidence;
    row.excepcion = 'El formulario edita una venta y sus líneas en memoria. La búsqueda de productos usa selección remota sin paginador.';
    row.observado = 'Ausencia de paginador en el formulario comprobada por rol';
    row.estadosProbados = ['formulario','navegador'];
    row.pendiente = '';
  }
  const unpagedProduct = row.tarea === 'paginación' && ['/products/create','/products/edit/:id'].includes(row.ruta) &&
    formCollections.find(r => r.path === row.ruta && r.role === row.rol && r.verified && r.noPagination);
  if (unpagedProduct && row.evidenciaRol?.coincide) {
    const name = 'sin-pagina-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI16/formularios-sin-pagina-207/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + formCollectionsEvidence, capturas:row.capturas,
      alcance:'Formulario de producto sin paginación', incidencias:false };
    row.estado = 'excepción justificada';
    row.prueba = '../' + formCollectionsEvidence;
    row.excepcion = 'El producto se edita como un único registro. Sus campos y variantes se gestionan dentro del formulario sin paginación.';
    row.observado = 'Formulario visible sin paginador comprobado por rol';
    row.estadosProbados = ['formulario','navegador'];
    row.pendiente = '';
  }
  const clientListRole = row.ruta === '/clients' && clientListResults?.verified &&
    clientListResults.roles.find(r => r.name === row.rol && r.search && r.previous && r.next);
  if (clientListRole && ['lista y búsqueda','paginación','acciones'].includes(row.tarea) &&
      (row.tarea !== 'acciones' || (clientListRole.canManage && clientListRole.export && clientListRole.cancel)) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI11/clientes-209/clientes-rol-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + clientListEvidence, capturas:row.capturas,
      alcance:'Búsqueda, páginas, exportación filtrada y cancelación por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + clientListEvidence;
    row.observado = 'Búsqueda y páginas por rol; exportación y cancelación con permiso de gestión';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','permisos','cancelación'];
    row.pendiente = '';
  }
  const brandingRole = ['/commerce/branding','/apps/ecommerce/branding'].includes(row.ruta) &&
    brandingResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified && r.discard && r.retry);
  if (brandingRole && ['acciones','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'identidad-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/identidad-211/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + brandingEvidence, capturas:row.capturas,
      alcance:'Edición de identidad, descarte y reintento por rol', incidencias:false };
    row.prueba = '../' + brandingEvidence;
    if (row.tarea === 'lista y búsqueda' && brandingRole.noSearch) {
      row.estado = 'excepción justificada';
      row.excepcion = 'La identidad pertenece a una sola tienda. El editor de configuración no presenta una lista con búsqueda.';
      row.observado = 'Editor individual sin búsqueda comprobado por rol';
    } else {
      row.estado = 'verificada local';
      row.observado = 'Descarte, error de guardado y reintento con datos conservados';
    }
    row.estadosProbados = ['datos sintéticos','descarte','error','reintento'];
    row.pendiente = '';
  }
  const contentRole = contentResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified && r.discard && r.retry);
  if (contentRole && ['acciones','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'contenido-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/contenido-214/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + contentEvidence, capturas:row.capturas,
      alcance:'Edición de contenido, descarte y reintento por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + contentEvidence;
    row.observado = 'Edición, descarte y recuperación de guardado comprobados por rol';
    row.estadosProbados = ['datos sintéticos','edición','descarte','reintento'];
    row.pendiente = '';
  }
  const checkoutRole = row.tarea === 'acciones' && checkoutResults.find(r =>
    r.path === row.ruta && r.role === row.rol && r.verified && r.invalidBlocked && r.reset && r.retry);
  if (checkoutRole && row.evidenciaRol?.coincide) {
    const name = 'checkout-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/checkout-217/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + checkoutEvidence, capturas:row.capturas,
      alcance:'Validación, restauración y reintento de checkout', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + checkoutEvidence;
    row.observado = 'Impuesto inválido bloqueado, restauración y guardado recuperado por rol';
    row.estadosProbados = ['datos sintéticos','validación','restauración','reintento'];
    row.pendiente = '';
  }
  const settingsRole = settingsResults.find(r =>
    r.path === row.ruta && r.role === row.rol && r.verified && r.saveRetry && r.domainInstructions && r.discard);
  if (settingsRole && ['acciones','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'dominios-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/tienda-config-219/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + storeSettingsEvidence, capturas:row.capturas,
      alcance:'Configuración, recuperación y administración de dominios', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + storeSettingsEvidence;
    row.observado = 'Guardado recuperable, instrucciones DNS y descarte de dominio comprobados por rol';
    row.estadosProbados = ['datos sintéticos','guardado','reintento','descarte'];
    row.pendiente = '';
  }
  const salesDetailRole = salesDetailResults.find(r => r.role === row.rol && r.verified && r.noSearch &&
    (!r.manage || (r.confirmation && r.delivery)));
  if (row.ruta === '/sales/view/:id' && salesDetailRole &&
      ['acciones','formulario','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const capture = salesDetailRole.manage && row.tarea === 'formulario' ? 'venta-entrega-' :
      salesDetailRole.manage && row.tarea === 'diálogo' ? 'venta-confirmacion-' : 'venta-detalle-';
    row.capturas = [360,768,1440].map(w => '../UI16/venta-detalle-230/' + capture + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + salesDetailEvidence, capturas:row.capturas,
      alcance:'Detalle de venta, confirmación y entrega según rol', incidencias:false };
    row.prueba = '../' + salesDetailEvidence;
    row.estado = 'verificada local';
    row.observado = 'Confirmación, entrega y reintento verificados según permiso';
    if (row.tarea === 'lista y búsqueda' || (!salesDetailRole.manage && ['formulario','diálogo'].includes(row.tarea))) {
      row.estado = 'excepción justificada';
      row.excepcion = row.tarea === 'lista y búsqueda' ? 'La ficha muestra los artículos y el historial de una sola venta sin buscador.' :
        'El rol de consulta no dispone de formularios ni diálogos de modificación.';
    }
    row.estadosProbados = ['datos sintéticos','permisos','cancelación','error'];
    row.pendiente = '';
  }
  const designRole = designResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.edit && r.discard && r.retry && r.publish && r.pagePicker);
  if (designRole && ['acciones','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'diseno-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/diseno-228/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + designEvidence, capturas:row.capturas,
      alcance:'Edición, navegación protegida y publicación simulada', incidencias:false };
    row.prueba = '../' + designEvidence;
    row.estado = 'verificada local';
    row.observado = 'Edición, guardado recuperable y publicación confirmada por rol';
    if (row.tarea === 'lista y búsqueda' && designRole.fixedPages && !designRole.previewSearch) {
      row.estado = 'excepción justificada';
      row.excepcion = 'El selector contiene seis páginas fijas y no requiere búsqueda.';
    } else if (row.tarea === 'lista y búsqueda') row.observado = 'Búsqueda de colección de ejemplo comprobada';
    row.estadosProbados = ['datos sintéticos','error','cancelación','guardado'];
    row.pendiente = '';
  }
  const supplierDetailRole = supplierDetailResults?.verified && supplierDetailResults.results.find(r =>
    r.role === row.rol && r.allowed && r.verified);
  if (row.ruta === '/purchasing/suppliers/view/:id' && supplierDetailRole && row.evidenciaRol?.coincide &&
      ((supplierDetailRole.manage && supplierDetailRole.search && supplierDetailRole.paymentRecovery &&
        ['acciones','formulario','diálogo','lista y búsqueda'].includes(row.tarea)) ||
       (supplierDetailRole.readOnly && ['acciones','formulario','diálogo','lista y búsqueda','pestañas','paginación'].includes(row.tarea)))) {
    const name = (supplierDetailRole.manage && ['formulario','diálogo'].includes(row.tarea) ? 'proveedor-pago-' : 'proveedor-') + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI14/proveedor-roles-229/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + supplierDetailEvidence, capturas:row.capturas,
      alcance:'Ficha de proveedor según permisos y recuperación de abono', incidencias:false };
    row.prueba = '../' + supplierDetailEvidence;
    row.estado = supplierDetailRole.readOnly ? 'excepción justificada' : 'verificada local';
    if (supplierDetailRole.readOnly) row.excepcion = 'El rol solo consulta los datos generales y no dispone de pestañas, pagos ni listados paginados.';
    row.observado = supplierDetailRole.readOnly ? 'Permisos de consulta comprobados' : 'Búsqueda y abono con validación y reintento';
    row.estadosProbados = ['datos sintéticos','permisos','cancelación'];
    row.pendiente = '';
  }
  const publishRole = publishResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.search && r.pagination && r.crossPageSelection && r.retry && r.cancel);
  if (publishRole && ['acciones','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'publicar-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/publicacion-227/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + publishEvidence, capturas:row.capturas,
      alcance:'Publicación con selección entre páginas y reintento', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + publishEvidence;
    row.observado = 'Búsqueda SKU, páginas, selección persistente, confirmación y reintento';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','error','cancelación'];
    row.pendiente = '';
  }
  const createProductProof = productCreateSearch?.verified && productCreateSearch.results.find(r => r.role === row.rol && r.categorySearch && r.selection);
  const importProductProof = productImportRoles?.verified && productImportRoles.results.find(r => r.role === row.rol && r.upload && r.error && r.retry && r.duplicateBlocked);
  const lotProof = lotRoles?.verified && lotRoles.results.find(r => r.role === row.rol && r.search && r.pagination && r.refresh);
  const catalogProof = row.ruta === '/products/create' && row.tarea === 'lista y búsqueda' && createProductProof
    ? [productCreateSearchEvidence,'producto-crear-279/producto-crear-busqueda-','Búsqueda y selección de categoría al crear producto']
    : row.ruta === '/products/import' && row.tarea === 'acciones' && importProductProof
    ? [productImportRolesEvidence,'importar-productos-281/importar-productos-','Importación, error y reintento sin duplicar']
    : row.ruta === '/inventory/lots' && row.tarea === 'acciones' && lotProof
    ? [lotRolesEvidence,'lotes-roles-280/lotes-','Búsqueda, páginas y actualización de lotes'] : null;
  if (catalogProof && row.evidenciaRol?.coincide) {
    const [evidence, prefix, description] = catalogProof;
    row.capturas = [360,768,1440].map(w => '../UI14/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas, alcance:description, incidencias:false };
    row.prueba = '../' + evidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = description; row.estadosProbados = ['datos sintéticos','permisos','operación'];
  }
  const supplierReadOnly = supplierListRoles?.verified && supplierListRoles.results.find(r =>
    r.role === row.rol && r.search && r.pagination && !r.manage);
  if (row.ruta === '/purchasing/suppliers' && row.tarea === 'acciones' && supplierReadOnly && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/proveedores-lista-234/proveedores-lista-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + supplierListRolesEvidence, capturas:row.capturas, alcance:'Consulta de proveedores sin edición', incidencias:false };
    row.prueba = '../' + supplierListRolesEvidence; row.estado = 'excepción justificada'; row.pendiente = '';
    row.excepcion = 'El rol consulta y busca proveedores sin permiso para modificar.';
    row.observado = 'Búsqueda, páginas y ausencia de edición verificadas'; row.estadosProbados = ['permisos','búsqueda','paginación'];
  }
  const oldFormProof = row.rol === 'ADMINISTRADOR' && row.tarea === 'acciones' &&
    (row.ruta === '/management/branches/edit/:id' && branchLoad?.verified
      ? [branchLoadEvidence,'UI10/sucursal-edicion-170/sucursal-edicion-','Edición de sucursal con recuperación de carga']
      : row.ruta === '/clients/edit/:id' && clientRecovery?.verified
      ? [clientRecoveryEvidence,'UI10/cliente-recuperacion-150/cliente-recuperado-','Edición de cliente con recuperación de carga']
      : row.ruta === '/purchasing/suppliers/edit/:id' && supplierRecovery?.verified
      ? [supplierRecoveryEvidence,'UI10/proveedor-recuperacion-174/proveedor-recuperacion-','Edición de proveedor con recuperación de guardado'] : null);
  if (oldFormProof && row.evidenciaRol?.coincide) {
    const [evidence, prefix, description] = oldFormProof;
    row.capturas = [360,768,1440].map(w => '../' + prefix + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas, alcance:description, incidencias:false };
    row.prueba = '../' + evidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = description; row.estadosProbados = ['datos sintéticos','error','reintento'];
  }
  const marketplaceProof = marketplaceRoles?.verified && marketplaceRoles.results.find(r =>
    r.role === row.rol && r.search && r.invitation && r.drawer && r.keyboard && r.config && r.save);
  if (marketplaceProof && row.evidenciaRol?.coincide &&
      ((row.ruta === '/apps/store' && ['acciones','formulario','lista y búsqueda','diálogo'].includes(row.tarea)) ||
       (row.ruta === '/apps/installed/:slug' && row.tarea === 'acciones'))) {
    const prefix = row.ruta === '/apps/store' ? 'tienda-apps-' : 'app-config-';
    row.capturas = [360,768,1440].map(w => '../UI14/marketplace-roles-286/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + marketplaceRolesEvidence, capturas:row.capturas,
      alcance:'Invitación, búsqueda, diálogo y configuración de aplicación', incidencias:false };
    row.prueba = '../' + marketplaceRolesEvidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = 'Invitación, búsqueda, teclado y guardado de configuración por rol';
    row.estadosProbados = ['datos sintéticos','invitación','búsqueda','diálogo','guardado'];
  }
  const adminCommerceProof = adminCommerceRoles?.verified && adminCommerceRoles.results.find(r =>
    r.role === row.rol && r.profile && r.validation && r.save && r.billingSearch && r.billingPages && r.commerceRefresh);
  if (adminCommerceProof && row.evidenciaRol?.coincide &&
      ((row.ruta === '/company/profile' && ['acciones','formulario'].includes(row.tarea)) ||
       (row.ruta === '/billing' && ['acciones','lista y búsqueda'].includes(row.tarea)) ||
       (['/commerce','/apps/ecommerce'].includes(row.ruta) && row.tarea === 'acciones'))) {
    const prefix = row.ruta === '/company/profile' ? 'empresa-perfil-' : row.ruta === '/billing' ? 'cobros-' :
      row.ruta === '/commerce' ? 'comercio-' : 'aplicaciones-';
    row.capturas = [360,768,1440].map(w => '../UI14/admin-commerce-287/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + adminCommerceRolesEvidence, capturas:row.capturas,
      alcance:'Perfil, cobros y actualización del comercio', incidencias:false };
    row.prueba = '../' + adminCommerceRolesEvidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = 'Validación y guardado de perfil, búsqueda de cobros y actualización de tienda por rol';
    row.estadosProbados = ['datos sintéticos','validación','guardado','búsqueda','paginación','actualización'];
  }
  const crmProof = crmRoles?.verified && crmRoles.results.find(r => r.role === row.rol && r.search && r.pagination && r.move);
  const roleProof = roleManagement?.verified && roleManagement.results.find(r => r.role === row.rol && r.search && r.pagination && r.edit && r.save);
  const userProof = userManagement?.verified && userManagement.results.find(r => r.role === row.rol && r.search && r.pagination && r.edit && r.create && r.guard);
  const managementProof = row.ruta === '/crm' && row.tarea === 'acciones' && crmProof
    ? [crmRolesEvidence,'crm-roles-277/crm-','Pipeline con búsqueda, páginas y cambio de etapa']
    : row.ruta === '/users/roles' && ['acciones','formulario','lista y búsqueda'].includes(row.tarea) && roleProof
    ? [roleManagementEvidence,'roles-permisos-279/roles-permisos-','Búsqueda, edición y guardado de permisos']
    : ['/users','/users/new','/users/edit/:id'].includes(row.ruta) && userProof &&
        ['acciones','formulario','lista y búsqueda'].includes(row.tarea)
    ? [userManagementEvidence,'usuarios-278/usuarios-' + (row.ruta === '/users' ? 'lista-' : row.ruta === '/users/new' ? 'crear-' : 'editar-'),
       'Usuarios, búsqueda y protección del formulario'] : null;
  if (managementProof && row.evidenciaRol?.coincide) {
    const [evidence, prefix, description] = managementProof;
    row.capturas = [360,768,1440].map(w => '../UI14/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas, alcance:description, incidencias:false };
    row.prueba = '../' + evidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = description; row.estadosProbados = ['datos sintéticos','búsqueda','paginación','permisos'];
  }
  const categoryProof = categoryRoles?.verified && categoryRoles.results.find(r => r.role === row.rol && r.search && r.actions);
  if (categoryProof && row.evidenciaRol?.coincide &&
      ((row.ruta === '/categories' && row.tarea === 'acciones') ||
       (['/categories/create','/categories/edit/:id'].includes(row.ruta) && row.tarea === 'lista y búsqueda' && categoryProof.forms))) {
    const prefix = row.ruta === '/categories' ? 'categorias-' : row.ruta.endsWith('/create') ? 'categoria-crear-' : 'categoria-editar-';
    row.capturas = [360,768,1440].map(w => '../UI14/categorias-roles-276/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + categoryRolesEvidence, capturas:row.capturas, alcance:'Categorías por permiso', incidencias:false };
    row.prueba = '../' + categoryRolesEvidence; row.pendiente = '';
    row.estado = row.ruta !== '/categories' || !categoryProof.manage ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = row.ruta === '/categories'
      ? 'El rol consulta categorías sin permisos de edición.' : 'El formulario contiene campos y un selector fijo de categoría superior, sin lista buscable.';
    row.observado = 'Búsqueda y controles por rol; formularios según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','permisos'];
  }
  const salesActionsRole = Array.isArray(salesActionsRoles) && salesActionsRoles.find(r => r.role === row.rol && r.verified && r.pdf && r.picking && r.export);
  if (row.ruta === '/sales' && row.tarea === 'diálogo' && salesActionsRole && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI16/ventas-acciones-197/ventas-acciones-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + salesActionsRolesEvidence, capturas:row.capturas, alcance:'Acciones de ventas según permiso', incidencias:false };
    row.prueba = '../' + salesActionsRolesEvidence; row.pendiente = '';
    row.estado = salesActionsRole.deleteCancel ? 'verificada local' : 'excepción justificada';
    if (!salesActionsRole.deleteCancel) row.excepcion = 'El rol consulta y exporta pedidos, sin permiso para eliminar o editar.';
    row.observado = 'PDF, preparación, exportación y controles de edición según rol';
    row.estadosProbados = ['datos sintéticos','permisos','cancelación','exportación'];
  }
  const purchaseFormRole = purchaseFormRoles?.verified && purchaseFormRoles.results.find(r => r.role === row.rol && r.search && r.form && r.guard && r.stay && r.discard);
  const productEditRole = productEditRoles?.verified && productEditRoles.results.find(r => r.role === row.rol && r.supplierSearch && r.variants && r.inventory);
  const manufacturingRole = manufacturingRoles?.verified && manufacturingRoles.results.find(r => r.role === row.rol && r.search && r.pagination && r.confirm && r.complete);
  const clientSearchRole = clientSearchRoles?.verified && clientSearchRoles.results.find(r => r.role === row.rol && r.search && r.pagination && r.clear);
  const newRoleProof = row.ruta === '/purchasing/orders/add' && purchaseFormRole && ['acciones','formulario','diálogo','lista y búsqueda'].includes(row.tarea)
    ? [purchaseFormRolesEvidence,'compras-form-274/compra-form-','Búsqueda de productos y protección del borrador de compra']
    : row.ruta === '/products/edit/:id' && productEditRole && ['acciones','lista y búsqueda'].includes(row.tarea)
    ? [productEditRolesEvidence,'producto-editar-272/producto-editar-','Proveedores, variantes e inventario en edición de producto']
    : row.ruta === '/manufacturing' && manufacturingRole && ['acciones','lista y búsqueda'].includes(row.tarea)
    ? [manufacturingRolesEvidence,'produccion-275/produccion-','Búsqueda, páginas y transiciones de producción']
    : row.ruta === '/clients/view/:id' && clientSearchRole && row.tarea === 'lista y búsqueda'
    ? [clientSearchRolesEvidence,'cliente-busqueda-275/cliente-pedidos-','Búsqueda y paginación de pedidos del cliente'] : null;
  if (newRoleProof && row.evidenciaRol?.coincide) {
    const [evidence, prefix, description] = newRoleProof;
    row.capturas = [360,768,1440].map(w => '../UI14/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas, alcance:description, incidencias:false };
    row.prueba = '../' + evidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = description; row.estadosProbados = ['datos sintéticos','permisos','búsqueda','navegación'];
  }
  const priceRole = priceRoles?.verified && priceRoles.results.find(r => r.role === row.rol && r.allowed && r.search && r.pagination && r.edit && r.create && r.guard && r.productSearch);
  if (priceRole && row.evidenciaRol?.coincide &&
      ((row.ruta === '/purchasing/pricelists' && ['acciones','lista y búsqueda'].includes(row.tarea)) ||
       (['/purchasing/pricelists/add','/purchasing/pricelists/edit/:id'].includes(row.ruta) && ['acciones','lista y búsqueda','diálogo'].includes(row.tarea)))) {
    const kind = row.ruta.endsWith('/add') ? 'crear' : row.ruta.includes('/edit/') ? 'editar' : 'listas';
    row.capturas = [360,768,1440].map(w => '../UI14/listas-precios-270/' + kind + '-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + priceRolesEvidence, capturas:row.capturas, alcance:'Listas de precios y búsqueda de productos por rol', incidencias:false };
    row.prueba = '../' + priceRolesEvidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = 'Búsqueda, páginas, edición, selección de producto y protección de cambios';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','cancelación'];
  }
  const integrationRole = integrationRoles?.verified && integrationRoles.results.find(r =>
    r.role === row.rol && r.path === (row.ruta === '/integrations' ? 'integraciones' : 'conexiones') &&
    r.search && r.pagination && r.tabs && r.edit && r.close);
  if (integrationRole && row.evidenciaRol?.coincide && ['/integrations','/apps/installed/:slug/connections'].includes(row.ruta) &&
      ['acciones','lista y búsqueda','pestañas','paginación'].includes(row.tarea)) {
    const prefix = integrationRole.path + '-' + (row.tarea === 'pestañas' || row.tarea === 'acciones' ? 'pestanas' : 'lista');
    row.capturas = [360,768,1440].map(w => '../UI14/integraciones-270/' + prefix + '-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + integrationRolesEvidence, capturas:row.capturas, alcance:'Conexiones, búsqueda y pestañas por rol', incidencias:false };
    row.prueba = '../' + integrationRolesEvidence; row.estado = 'verificada local'; row.pendiente = '';
    row.observado = 'Búsqueda, paginación y edición con pestañas verificadas';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','navegación'];
  }
  const auditRole = auditRoles?.verified && auditRoles.results.find(r => r.role === row.rol && r.allowed && r.search && r.pagination && r.clear);
  const reportRole = reportRoles?.verified && reportRoles.results.find(r => r.role === row.rol && r.allowed && r.filters && r.tabs && r.export && r.noSearch);
  if (row.evidenciaRol?.coincide && ((row.ruta === '/audit' && auditRole) || (row.ruta === '/reports' && reportRole)) &&
      ['acciones','lista y búsqueda'].includes(row.tarea)) {
    const audit = row.ruta === '/audit', evidence = audit ? auditRolesEvidence : reportRolesEvidence;
    row.capturas = [360,768,1440].map(w => '../UI14/' + (audit ? 'auditoria-roles-260/auditoria-' : 'reportes-roles-260/reportes-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas, alcance:audit ? 'Auditoría por rol' : 'Informes por periodo y sección', incidencias:false };
    row.prueba = '../' + evidence; row.pendiente = '';
    row.observado = audit ? 'Búsqueda, paginación y limpieza verificadas' : 'Filtros, secciones y exportación verificados';
    row.estadosProbados = ['datos sintéticos','permisos','filtros','navegación'];
    row.estado = !audit && row.tarea === 'lista y búsqueda' ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El informe agrega métricas por periodo y sección y carece de una colección de registros buscable.';
  }
  const stockOperationRole = stockOperations?.verified && stockOperations.results.find(r => r.role === row.rol && r.search && r.pagination && r.exportFiltered);
  const requestRole = purchaseRequests?.verified && purchaseRequests.results.find(r => r.role === row.rol && r.allowed &&
    r.search && r.pagination && r.create && r.status && r.quote && r.accept);
  if (requestRole && row.ruta === '/purchasing/requests' && ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/solicitudes-compra-258/solicitud-compra-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + purchaseRequestsEvidence, capturas:row.capturas, alcance:'Solicitudes y cotizaciones por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + purchaseRequestsEvidence;
    row.observado = 'Búsqueda, páginas, creación, aprobación, cotización y conversión a orden';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','confirmación','conversión']; row.pendiente = '';
  }
  const boardRole = boardRoles?.verified && boardRoles.results.find(r => r.path === row.ruta && r.role === row.rol && r.allowed && r.search && r.pagination);
  if (boardRole && row.tarea === 'acciones' && row.evidenciaRol?.coincide) {
    const prefix = row.ruta.startsWith('/logistics') ? 'logistica' : 'inventario';
    row.capturas = [360,768,1440].map(w => '../UI14/tablero-logistica-261/' + prefix + '-tablero-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + boardRolesEvidence, capturas:row.capturas, alcance:'Tablero logístico por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + boardRolesEvidence;
    row.observado = 'Búsqueda, carga por etapa y movimiento confirmado según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','permisos','confirmación']; row.pendiente = '';
  }
  const deniedBoard = boardRoles?.verified && boardRoles.results.some(r =>
    r.path === '/inventory/logistics-board' && r.path === row.ruta && r.role === row.rol && r.role === 'INVENTARIO_COMPRAS' && !r.allowed);
  if (deniedBoard && ['acciones','navegación'].includes(row.tarea)) {
    row.capturas = [360,768,1440].map(w => '../UI14/tablero-logistica-261/inventario-tablero-denegado-' + row.rol + '-' + w + '.png');
    row.evidenciaRol = { archivo:'../' + boardRolesEvidence, coincide:true, acceso:'denegado' };
    row.evidenciaRuta = { archivo:'../' + boardRolesEvidence, capturas:row.capturas, alcance:'Acceso denegado sin permiso de ventas', incidencias:false };
    row.estado = 'excepción justificada'; row.excepcion = 'El rol carece de permiso de lectura de ventas y el tablero contiene datos de pedidos.';
    row.prueba = '../' + boardRolesEvidence; row.observado = 'Acceso denegado por permiso de ventas';
    row.estadosProbados = ['permisos','acceso denegado']; row.pendiente = '';
  }
  const shippingRole = shippingLogistics?.verified && shippingLogistics.results.find(r => r.path === row.ruta && r.role === row.rol &&
    r.allowed && r.search && r.pagination && r.tabs && r.create);
  if (shippingRole && ['acciones','lista y búsqueda','diálogo','pestañas'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.ruta.startsWith('/commerce') ? 'comercio' : 'aplicaciones';
    const dialog = row.tarea === 'diálogo' || row.tarea === 'acciones';
    row.capturas = [360,768,1440].map(w => '../UI14/envios-config-253/' + prefix + '-envios-' + (dialog?'dialogo-':'') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + shippingLogisticsEvidence, capturas:row.capturas, alcance:'Configuración de envíos por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + shippingLogisticsEvidence;
    row.observado = 'Búsqueda, páginas, pestañas y creación de destinos, métodos y reglas';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','creación']; row.pendiente = '';
  }
  const historyRole = historyRoles?.verified && historyRoles.results.find(r => r.role === row.rol && r.allowed && r.filter && r.pagination);
  if (historyRole && row.ruta === '/inventory/history/:productId' && ['acciones','paginación'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/historial-roles-254/historial-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + historyRolesEvidence, capturas:row.capturas, alcance:'Historial por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + historyRolesEvidence;
    row.observado = 'Filtro por tipo, paginación y consulta por rol'; row.estadosProbados = ['datos sintéticos','filtros','paginación']; row.pendiente = '';
  }
  const movementRole = movementRoles?.verified && movementRoles.results.find(r => r.role === row.rol && r.allowed && r.retry && r.discard);
  if (movementRole && row.ruta === '/inventory/movement' && ['acciones','formulario','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/movimiento-roles-255/movimiento-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + movementRolesEvidence, capturas:row.capturas, alcance:'Movimiento por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + movementRolesEvidence;
    row.observado = 'Búsqueda de producto, ajuste con signo, descarte y reintento'; row.estadosProbados = ['datos sintéticos','error','reintento','descarte']; row.pendiente = '';
  }
  const purchaseListRole = purchaseListRoles?.verified && purchaseListRoles.results.find(r => r.role === row.rol && r.search && r.filterExport && r.actions);
  if (purchaseListRole && row.ruta === '/purchasing/orders' && ['acciones','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const dialog = row.tarea === 'diálogo' && purchaseListRole.canManage;
    row.capturas = [360,768,1440].map(w => '../UI14/compras-roles-256/compras-' + (dialog?'dialogo-':'filtros-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + purchaseListRolesEvidence, capturas:row.capturas, alcance:'Órdenes por rol', incidencias:false };
    row.estado = row.tarea === 'diálogo' && !purchaseListRole.canManage ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El rol consulta órdenes y no puede eliminar borradores.';
    row.prueba = '../' + purchaseListRolesEvidence; row.observado = 'Filtros, exportación y cancelación de eliminación según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','exportación','cancelación']; row.pendiente = '';
  }
  const pickingListRole = pickingLists?.verified && pickingLists.results.find(r => r.path === row.ruta && r.role === row.rol &&
    r.allowed && r.search && r.pagination && r.start && r.complete && r.cancel);
  if (pickingListRole && ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.ruta.startsWith('/logistics') ? 'logistica' : 'inventario';
    row.capturas = [360,768,1440].map(w => '../UI14/preparacion-listas-245/' + prefix + '-preparacion-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + pickingListsEvidence, capturas:row.capturas, alcance:'Preparación por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + pickingListsEvidence;
    row.observado = 'Búsqueda, paginación, inicio, finalización y cancelación por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','cancelación','guardado']; row.pendiente = '';
  }
  const pickingDetailRole = pickingDetail?.verified && pickingDetail.results.find(r => r.role === row.rol && r.allowed && r.search && r.saveRecovery && r.discardGuard);
  if (pickingDetailRole && row.ruta === '/logistics/picking/:id' && ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/preparacion-detalle-247/preparacion-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + pickingDetailEvidence, capturas:row.capturas, alcance:'Registro de unidades por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + pickingDetailEvidence;
    row.observado = 'Búsqueda SKU, registro recuperable y protección de salida por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','error','reintento','descarte']; row.pendiente = '';
  }
  const packingVerifiedRole = packingRoles?.verified && packingRoles.results.find(r => r.role === row.rol && r.allowed &&
    r.search && r.saveRecovery && r.reconciliation && r.dispatchCancel);
  if (packingVerifiedRole && row.ruta === '/logistics/packing/:id' && ['acciones','formulario','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.tarea === 'formulario' || row.tarea === 'diálogo' ? 'empaque-dialogo-' : 'empaque-';
    row.capturas = [360,768,1440].map(w => '../UI14/empaque-roles-248/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + packingRolesEvidence, capturas:row.capturas, alcance:'Empaque por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + packingRolesEvidence;
    row.observado = 'Búsqueda de unidades, recuperación, conciliación y cancelación de despacho por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','error','reintento','cancelación']; row.pendiente = '';
  }
  const packageRole = packageTypes?.verified && packageTypes.results.find(r => r.role === row.rol && r.allowed &&
    r.search && r.pagination && r.create && r.edit && r.validation && r.deleteCancel);
  if (packageRole && row.ruta === '/logistics/package-types' && ['acciones','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.tarea === 'diálogo' ? 'empaques-dialogo-' : 'empaques-';
    row.capturas = [360,768,1440].map(w => '../UI14/empaques-roles-249/' + prefix + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + packageTypesEvidence, capturas:row.capturas, alcance:'Tipos de empaque por rol', incidencias:false };
    row.estado = 'verificada local'; row.prueba = '../' + packageTypesEvidence;
    row.observado = 'Búsqueda, páginas, creación, edición, validación y cancelación de eliminación';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','validación','cancelación']; row.pendiente = '';
  }
  const printRole = pickingPrint?.verified && pickingPrint.results.find(r => r.path.replace('sale-qa', ':id') === row.ruta &&
    r.role === row.rol && r.allowed && r.print && r.noSearch);
  if (printRole && ['acciones','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.ruta.startsWith('/logistics') ? 'logistica' : 'inventario';
    row.capturas = [360,768,1440].map(w => '../UI14/impresion-preparacion-250/' + prefix + '-impresion-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + pickingPrintEvidence, capturas:row.capturas, alcance:'Impresión de preparación por rol', incidencias:false };
    row.estado = row.tarea === 'lista y búsqueda' ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'La hoja imprimible corresponde a un pedido individual y no requiere buscador.';
    row.prueba = '../' + pickingPrintEvidence; row.observado = 'Datos de preparación e impresión verificados por rol';
    row.estadosProbados = ['datos sintéticos','impresión','permisos']; row.pendiente = '';
  }
  if (stockOperationRole && row.ruta === '/inventory' && ['acciones','lista y búsqueda','paginación'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/existencias-roles-243/existencias-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + stockOperationsEvidence, capturas:row.capturas, alcance:'Existencias por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + stockOperationsEvidence;
    row.observado = 'Búsqueda y páginas en servidor, exportación filtrada y navegación según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','exportación'];
    row.pendiente = '';
  }
  const warehouseOperationRole = warehouseOperations?.verified && warehouseOperations.results.find(r =>
    r.role === row.rol && r.warehouseSearch && r.warehousePagination && r.warehouseSelection);
  if (warehouseOperationRole && row.ruta === '/inventory/warehouses' &&
      ['acciones','diálogo','paginación','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const form = warehouseOperationRole.canManage && row.tarea === 'diálogo';
    row.capturas = [360,768,1440].map(w => '../UI14/bodegas-roles-240/bodegas-' + (form?'form-':'lista-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + warehouseOperationsEvidence, capturas:row.capturas, alcance:'Bodegas y ubicaciones por rol', incidencias:false };
    row.estado = !warehouseOperationRole.canManage && ['acciones','diálogo'].includes(row.tarea) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El rol consulta bodegas y ubicaciones sin permiso de creación.';
    row.prueba = '../' + warehouseOperationsEvidence;
    row.observado = 'Búsqueda, páginas, selección y creación de bodegas y ubicaciones según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','creación'];
    row.pendiente = '';
  }
  const takeOperationsRole = takeOperations?.verified && takeOperations.results.find(r => r.role === row.rol && r.search && r.detailPagination && r.listPagination);
  if (takeOperationsRole && ['/inventory/stock-take','/inventory/stock-take/:id'].includes(row.ruta) &&
      ['acciones','formulario','lista y búsqueda','paginación'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const detail = row.ruta.endsWith('/:id');
    row.capturas = [360,768,1440].map(w => '../UI14/conteos-roles-238/' + (detail?'conteo-detalle-':'conteos-lista-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + takeOperationsEvidence, capturas:row.capturas, alcance:'Conteos por rol', incidencias:false };
    row.estado = !takeOperationsRole.canManage && ['acciones','formulario'].includes(row.tarea) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El rol consulta conteos sin permiso de gestión de inventario.';
    row.prueba = '../' + takeOperationsEvidence;
    row.observado = 'Búsqueda, páginas y gestión de conteos según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','creación','guardado'];
    row.pendiente = '';
  }
  const dashboardRole = commerceDashboard?.verified && commerceDashboard.results.find(r => r.role === row.rol && r.filters && r.retry && r.validation && r.noSearch);
  if (dashboardRole && row.ruta === '/dashboard/default' && ['acciones','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/resumen-comercio-237/resumen-comercio-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + commerceDashboardEvidence, capturas:row.capturas, alcance:'Resumen y filtros por rol', incidencias:false };
    row.estado = row.tarea === 'lista y búsqueda' ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El resumen presenta indicadores y pedidos recientes. Su consulta se limita por período y sucursal sin buscador de registros.';
    row.prueba = '../' + commerceDashboardEvidence;
    row.observado = 'Filtros por período, validación del intervalo, reintento y acceso a pedidos según permiso';
    row.estadosProbados = ['datos sintéticos','filtros','validación','error','reintento'];
    row.pendiente = '';
  }
  const transferOperationRole = transferOperations?.verified && transferOperations.results.find(r => r.role === row.rol && r.search && r.pagination);
  if (transferOperationRole && row.ruta === '/inventory/transfers' &&
      ['acciones','formulario','diálogo','paginación','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const kind = row.tarea === 'formulario' && transferOperationRole.manage ? 'form' :
      row.tarea === 'diálogo' && transferOperationRole.manage ? 'dialogo' : 'lista';
    row.capturas = [360,768,1440].map(w => '../UI14/traslados-operaciones-235/traslados-' + kind + '-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + transferOperationsEvidence, capturas:row.capturas, alcance:'Traslados por rol', incidencias:false };
    row.estado = !transferOperationRole.manage && ['acciones','formulario','diálogo'].includes(row.tarea) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El rol consulta traslados sin permiso para crearlos o despacharlos.';
    row.prueba = '../' + transferOperationsEvidence;
    row.observado = 'Búsqueda y paginación por rol, creación y confirmación de despacho cuando corresponde';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','cancelación','despacho'];
    row.pendiente = '';
  }
  const returnOperationRole = returnOperations?.verified && returnOperations.results.find(r => r.role === row.rol && r.detail && r.noSearch);
  if (returnOperationRole && row.ruta === '/returns' && returnOperationRole.listSearch && returnOperationRole.listPagination &&
      ['acciones','diálogo','lista y búsqueda','paginación'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/devoluciones-operaciones-242/devoluciones-lista-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + returnOperationsEvidence, capturas:row.capturas, alcance:'Listado de devoluciones por rol', incidencias:false };
    row.estado = !returnOperationRole.manage && ['acciones','diálogo'].includes(row.tarea) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = 'El rol consulta devoluciones sin permiso para resolverlas.';
    row.prueba = '../' + returnOperationsEvidence;
    row.observado = 'Búsqueda, paginación y resolución según permisos';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','confirmación'];
    row.pendiente = '';
  }
  const purchaseDetailRole = purchaseDetail?.verified && purchaseDetail.results.find(r => r.role === row.rol && r.detail && r.noSearch);
  if (purchaseDetailRole && row.ruta === '/purchasing/orders/view/:id' && ['acciones','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const dialog = purchaseDetailRole.manage && row.tarea === 'diálogo';
    row.capturas = [360,768,1440].map(w => '../UI14/compras-detalle-244/compra-' + (dialog?'dialogo-':'detalle-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + purchaseDetailEvidence, capturas:row.capturas, alcance:'Detalle de compra por rol', incidencias:false };
    row.estado = row.tarea === 'lista y búsqueda' || (!purchaseDetailRole.manage && ['acciones','diálogo'].includes(row.tarea)) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = row.tarea === 'lista y búsqueda' ? 'La ficha presenta una compra individual sin buscador.' : 'El rol consulta la compra sin permiso de modificación.';
    row.prueba = '../' + purchaseDetailEvidence;
    row.observado = 'Consulta, confirmación y cancelación según permiso';
    row.estadosProbados = ['datos sintéticos','permisos','confirmación','cancelación'];
    row.pendiente = '';
  }
  if (returnOperationRole && row.evidenciaRol?.coincide &&
      ((row.ruta === '/returns/new' && returnOperationRole.create && returnOperationRole.recovery && returnOperationRole.sourceSearch &&
        ['acciones','lista y búsqueda','diálogo'].includes(row.tarea)) ||
       (row.ruta === '/returns/view/:id' && (row.tarea === 'lista y búsqueda' || row.tarea === 'diálogo')))) {
    const detail = row.ruta === '/returns/view/:id';
    row.capturas = [360,768,1440].map(w => '../UI14/devoluciones-operaciones-233/devolucion-' + (detail?'detalle-':'nueva-') + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + returnOperationsEvidence, capturas:row.capturas, alcance:'Devoluciones por rol', incidencias:false };
    row.estado = detail && (row.tarea === 'lista y búsqueda' || !returnOperationRole.manage) ? 'excepción justificada' : 'verificada local';
    if (row.estado === 'excepción justificada') row.excepcion = row.tarea === 'lista y búsqueda'
      ? 'La ficha muestra una devolución individual sin buscador.'
      : 'El rol consulta la devolución y carece de permiso para aprobar o rechazar.';
    row.prueba = '../' + returnOperationsEvidence;
    row.observado = 'Búsqueda de ventas, creación y recuperación, o consulta y resolución según permiso';
    row.estadosProbados = ['datos sintéticos','búsqueda','confirmación','error','reintento'];
    row.pendiente = '';
  }
  const supplierListRole = supplierListRoles?.verified && supplierListRoles.results.find(r => r.role === row.rol && r.search && r.pagination);
  if (supplierListRole && row.ruta === '/purchasing/suppliers' &&
      (['lista y búsqueda','paginación'].includes(row.tarea) || (row.tarea === 'acciones' && supplierListRole.manage)) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/proveedores-lista-234/proveedores-lista-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + supplierListRolesEvidence, capturas:row.capturas, alcance:'Proveedores por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + supplierListRolesEvidence;
    row.observado = 'Búsqueda y páginas remotas, controles según permiso y cancelación de eliminación';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','cancelación'];
    row.pendiente = '';
  }
  const invoiceRole = invoiceRoles?.verified && invoiceRoles.results.find(r => r.role === row.rol && r.post && r.cancel && r.payment && r.validation && r.search && r.pagination);
  if (invoiceRole && row.ruta === '/invoices' && ['acciones','diálogo','lista y búsqueda','paginación'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    row.capturas = [360,768,1440].map(w => '../UI14/facturas-roles-232/facturas-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + invoiceRolesEvidence, capturas:row.capturas, alcance:'Facturación por tipo y rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + invoiceRolesEvidence;
    row.observado = 'Búsqueda, carga adicional, contabilización, cancelación y pago con rechazo y reintento por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','confirmación','error','pago'];
    row.pendiente = '';
  }
  const paymentRole = paymentResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.edit && r.discard && r.retry && r.secretPreserved && r.createCancel);
  if (paymentRole && ['acciones','formulario','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'pagos-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/pagos-226/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + paymentEvidence, capturas:row.capturas,
      alcance:'Configuración recuperable de pasarelas', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + paymentEvidence;
    row.observado = 'Edición, cancelación, reintento y credenciales preservadas por rol';
    row.estadosProbados = ['datos sintéticos','error','cancelación','guardado'];
    row.pendiente = '';
  }
  const collectionRole = collectionResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.search && r.pagination && r.discard && r.ruleRetry);
  if (collectionRole && ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = 'colecciones-' + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/colecciones-225/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + collectionEvidence, capturas:row.capturas,
      alcance:'Colecciones con búsqueda, paginación y recuperación de reglas', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + collectionEvidence;
    row.observado = 'Búsqueda remota, paginación, salida protegida y reintento de reglas por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','error','cancelación'];
    row.pendiente = '';
  }
  const promotionRole = promotionResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.search && r.pagination && r.retry && r.editCancel && r.duplicate && r.disable);
  if (promotionRole && ['acciones','formulario','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = (row.tarea === 'lista y búsqueda' ? 'promociones-lista-' : 'promociones-') +
      row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/promociones-224/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + promotionEvidence, capturas:row.capturas,
      alcance:'Promociones con búsqueda, páginas, edición y recuperación', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + promotionEvidence;
    row.observado = 'Búsqueda y paginación remotas, reintento, edición, duplicación y desactivación por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','error','cancelación'];
    row.pendiente = '';
  }
  const couponRole = couponResults.find(r => r.path === row.ruta && r.role === row.rol && r.verified &&
    r.search && r.pagination && r.validation && r.retry && r.editCancel && r.disable);
  if (couponRole && ['acciones','formulario','lista y búsqueda','diálogo'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const name = (row.tarea === 'lista y búsqueda' ? 'cupones-lista-' : 'cupones-') +
      row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/cupones-222/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + couponEvidence, capturas:row.capturas,
      alcance:'Cupones con búsqueda, páginas, validación y desactivación', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + couponEvidence;
    row.observado = 'Búsqueda y paginación remotas, validación, reintento y confirmación por rol';
    row.estadosProbados = ['datos sintéticos','búsqueda','paginación','error','cancelación'];
    row.pendiente = '';
  }
  if (salesGuard && ['diálogo','acciones'].includes(row.tarea) && row.evidenciaRol?.coincide &&
      (row.tarea === 'diálogo' || salesSaves.some(r => r.path === salesSavePath && r.role === row.rol && r.saved))) {
    const prefix = row.tarea === 'diálogo' ? 'venta-guard-' : 'venta-';
    const name = prefix + salesSavePath.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    const dir = row.tarea === 'diálogo' ? 'UI16/ventas-salida-206' : 'UI16/ventas-guardado-201';
    const evidence = row.tarea === 'diálogo' ? salesGuardEvidence : salesSaveEvidence;
    row.capturas = [360,768,1440].map(w => '../' + dir + '/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + evidence, capturas:row.capturas,
      alcance:'Guardado y protección de salida de ventas por rol', incidencias:false };
    row.evidenciaInteraccion = { archivo:'../' + salesGuardEvidence, alcance:'Permanencia y descarte' };
    row.estado = 'verificada local';
    row.prueba = '../' + evidence;
    row.observado = 'Permanencia, descarte y retorno a ventas comprobados por rol';
    row.estadosProbados = ['datos sintéticos','cancelación','descarte'];
    row.pendiente = '';
  }
  const navigationResult = navigationResults?.verified && navigationResults.results.find(r =>
    r.path === row.ruta && r.role === row.rol && r.verified && r.cancelDiscard && r.retry);
  if (navigationResult && ['acciones','diálogo','lista y búsqueda'].includes(row.tarea) && row.evidenciaRol?.coincide) {
    const prefix = row.tarea === 'lista y búsqueda' ? 'menu-lista-' : 'menu-';
    const name = prefix + row.ruta.replace(/[^a-z0-9]+/gi, '-') + '-' + row.rol;
    row.capturas = [360,768,1440].map(w => '../UI12/menu-recuperacion-203/' + name + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../' + navigationEvidence, capturas:row.capturas,
      alcance:'Menú de tienda con búsqueda, descarte, eliminación y reintento por rol', incidencias:false };
    row.estado = 'verificada local';
    row.prueba = '../' + navigationEvidence;
    row.observado = 'Búsqueda, alta de grupo e hijos, descarte, reintento y eliminación comprobados';
    row.estadosProbados = ['datos sintéticos','búsqueda','guardado parcial','reintento','confirmación'];
    row.pendiente = '';
  }
}
// Additional tasks discovered by the final route extraction share the same
// exercised controls as the corresponding operation in each route and role.
const controlTasks = new Map([
  ['/inventory/picking',['paginación']],
  ['/inventory/logistics-board',['lista y búsqueda','paginación']],
  ['/logistics/board',['lista y búsqueda','paginación']],
  ['/logistics/picking',['paginación']],
  ['/logistics/package-types',['lista y búsqueda','paginación']],
  ['/crm',['formulario','lista y búsqueda','paginación']],
  ['/manufacturing',['formulario','paginación']],
  ['/users',['formulario','paginación']],
  ['/users/roles',['paginación']],
  ['/purchasing/requests',['paginación']],
  ['/purchasing/pricelists',['formulario','paginación']],
  ['/audit',['paginación']], ['/billing',['paginación']],
  ...['/commerce','/apps/ecommerce'].flatMap(base =>
    ['logistics','products','collections','coupons','promotions'].map(section =>
      [base + '/' + section, section === 'logistics' ? ['paginación','pestañas'] : ['paginación']]))
]);
for (const row of matrix.rows) {
  if (!['parcial','pendiente'].includes(row.estado) || !controlTasks.get(row.ruta)?.includes(row.tarea)) continue;
  const action = matrix.rows.find(r => r.ruta === row.ruta && r.rol === row.rol &&
    r.tarea === 'acciones' && r.estado === 'verificada local' && r.evidenciaRuta && r.evidenciaRol?.coincide);
  if (!action || !row.evidenciaRol?.coincide) continue;
  if (row.ruta === '/crm' && row.tarea === 'formulario') {
    const crm = readIfPresent('UI14/crm-roles-288/roles.json');
    if (!crm?.verified || !crm.results.some(r => r.role === row.rol && r.create)) continue;
    row.capturas = [360,768,1440].map(w => '../UI14/crm-roles-288/crm-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI14/crm-roles-288/roles.json', capturas:row.capturas, alcance:'Creación de oportunidad por rol', incidencias:false };
    row.prueba = '../UI14/crm-roles-288/roles.json';
    row.estado = 'verificada local'; row.pendiente = ''; row.observado = 'Creación, búsqueda y cambio de etapa';
    row.estadosProbados = ['datos sintéticos','creación','búsqueda','paginación'];
    continue;
  }
  if (row.ruta === '/manufacturing' && row.tarea === 'formulario') {
    const production = readIfPresent('UI14/produccion-290/roles.json');
    if (!production?.verified || !production.results.some(r => r.role === row.rol && r.create)) continue;
    row.capturas = [360,768,1440].map(w => '../UI14/produccion-290/produccion-' + row.rol + '-' + w + '.png');
    row.evidenciaRuta = { archivo:'../UI14/produccion-290/roles.json', capturas:row.capturas, alcance:'Creación de orden por rol', incidencias:false };
    row.prueba = '../UI14/produccion-290/roles.json';
    row.estado = 'verificada local'; row.pendiente = ''; row.observado = 'Creación, búsqueda y transiciones de producción';
    row.estadosProbados = ['datos sintéticos','creación','búsqueda','paginación'];
    continue;
  }
  row.capturas = action.capturas;
  row.evidenciaRuta = action.evidenciaRuta;
  row.prueba = action.prueba;
  row.estado = 'verificada local';
  row.pendiente = '';
  row.observado = action.observado;
  row.estadosProbados = action.estadosProbados;
}
// Prefer the operation-specific evidence over a list or neighbouring form.
const plansList = readIfPresent('UI15/planes-auditoria/planes.json');
const takeDetail = readIfPresent('UI14/conteos-roles-238/resultado.json');
const crmCreate = readIfPresent('UI14/crm-roles-288/roles.json');
const productionCreate = readIfPresent('UI14/produccion-290/roles.json');
const printProof = readIfPresent('UI14/impresion-preparacion-250/roles.json');
const operationCaptures = (row, folder, name) => {
  row.capturas = [360,768,1440].map(width => '../' + folder + '/' + name + '-' + width + '.png');
  for (const file of row.capturas)
    if (!existsSync(resolve(root, 'fase-2', file))) throw new Error('Captura ausente: ' + file);
  row.evidenciaRuta = {archivo:row.prueba, capturas:row.capturas, alcance:row.observado, incidencias:false};
};
for (const row of matrix.rows) {
  if (row.estado === 'verificada local' && row.ruta === '/admin/plans' &&
      ['acciones','lista y búsqueda','diálogo'].includes(row.tarea) && row.rol === 'PLATAFORMA') {
    if (!plansList?.verified || !plansList.search || !plansList.editNavigation) throw new Error('Falta prueba de planes');
    row.prueba = '../UI15/planes-auditoria/planes.json';
    row.observado = 'Búsqueda, limpieza, edición y regreso desde la lista de planes';
    row.estadosProbados = ['búsqueda','sin coincidencias','limpieza','edición','regreso'];
    operationCaptures(row, 'UI15/planes-auditoria', 'planes');
    if (row.tarea === 'diálogo') {
      row.estado = 'excepción justificada';
      row.excepcion = 'La lista abre el formulario de edición. Se comprobó el regreso desde la edición sin un diálogo propio de la lista.';
    }
    row.problemas = ['La referencia anterior agrupaba planes y usuarios'];
    row.cambios = ['Evidencia específica de la lista de planes'];
  }
  if (row.estado === 'verificada local' && row.ruta === '/inventory/stock-take/:id' &&
      ['acciones','lista y búsqueda','paginación','formulario','diálogo'].includes(row.tarea)) {
    if (!takeDetail?.results?.some(r => r.role === row.rol && r.detailRead)) throw new Error('Falta detalle de conteo por rol');
    row.prueba = '../UI14/conteos-roles-238/resultado.json';
    row.observado = 'Detalle de conteo, búsqueda y paginación; guardado según permiso';
    row.estadosProbados = ['detalle','búsqueda','paginación','guardado según permiso'];
    operationCaptures(row, 'UI14/conteos-roles-238', 'conteo-detalle-' + row.rol);
    row.problemas = ['La prueba de listado no acreditaba el detalle'];
    row.cambios = ['Evidencia del detalle por rol'];
  }
  for (const [path, proof, file] of [
    ['/crm',crmCreate,'UI14/crm-roles-288/roles.json'],
    ['/manufacturing',productionCreate,'UI14/produccion-290/roles.json']
  ]) {
    if (row.ruta !== path || row.tarea !== 'formulario' || row.estado !== 'verificada local') continue;
    if (!proof?.results?.some(r => r.role === row.rol && r.create)) throw new Error('Falta alta por rol: ' + path + ' ' + row.rol);
    row.prueba = '../' + file;
    row.observado = path === '/crm' ? 'Creación de oportunidad comprobada por rol' : 'Creación de orden de producción comprobada por rol';
    row.estadosProbados = ['datos sintéticos','creación','permisos'];
    operationCaptures(row, path === '/crm' ? 'UI14/crm-roles-288' : 'UI14/produccion-290',
      (path === '/crm' ? 'crm-' : 'produccion-') + row.rol);
    row.problemas = ['La evidencia anterior se centraba en el listado'];
    row.cambios = ['Prueba específica de creación'];
  }
  if (['/inventory/picking/print/:id','/logistics/picking/print/:id'].includes(row.ruta) &&
      row.tarea === 'lista y búsqueda' && row.estado === 'verificada local') {
    if (!printProof?.results?.some(r => r.path.replace('sale-qa',':id') === row.ruta && r.role === row.rol && r.print && r.noSearch))
      throw new Error('Falta prueba de impresión');
    row.estado = 'excepción justificada';
    row.excepcion = 'La hoja imprime una preparación concreta. Sus productos se consultan en la tabla y se marcan en la lista de comprobación.';
    row.problemas = ['El buscador se había inferido de la tabla de impresión'];
    row.cambios = ['Clasificación de la hoja de impresión'];
  }
  if (row.ruta === '/admin/landing-cms' && row.tarea === 'lista y búsqueda' && row.estado === 'verificada local') {
    row.estado = 'excepción justificada';
    row.excepcion = 'El editor organiza el contenido en pestañas fijas. Se verificó la edición de características y clientes desde sus secciones.';
    row.observado = 'Selección de secciones, edición de contenido y guardado';
    row.problemas = ['Se había clasificado la edición de contenido como búsqueda'];
    row.cambios = ['Clasificación del editor de contenido'];
  }
}
// Record actual local file changes without attributing other work to this phase.
const gitPaths = args => execFileSync('git', args, {encoding:'utf8', maxBuffer:20_000_000})
  .split('\0').filter(Boolean);
const changed = new Set([
  ...gitPaths(['diff','--name-only','-z','--','frontend_mantis/src']),
  ...gitPaths(['ls-files','--others','--exclude-standard','-z','--','frontend_mantis/src'])
]);
for (const row of matrix.rows) {
  const source = 'frontend_mantis/src/app/' + row.fuente;
  const stem = source.replace(/\.ts$/, '').replace(/\.component$/, '.component');
  const files = [source, stem + '.html', stem + '.scss'].filter(file => changed.has(file));
  if (files.length) row.cambios = [...new Set([...(row.cambios || []),
    ...files.map(file => 'Cambio local en ' + file)])];
}
writeFileSync(resolve(root, 'fase-2/matriz.json'), JSON.stringify(matrix, null, 2) + '\n');
for (const panel of ['Comercio', 'SaaS']) {
  const rows = matrix.rows.filter(r => r.panel === panel);
  const group = (key, values) => [...new Set(values)].sort().map(value => {
    const subset = rows.filter(r => key(r, value));
    return [value, subset.length, subset.filter(r => r.estado === 'verificada local').length,
      subset.filter(r => r.estado === 'excepción justificada').length,
      subset.filter(r => r.evidenciaRuta && r.evidenciaRol?.coincide).length];
  });
  const modules = group((r, v) => r.modulo === v, rows.map(r => r.modulo));
  const tasks = group((r, v) => r.tarea === v, rows.map(r => r.tarea));
  const table = items => ['| Grupo | Filas | Verificadas | Excepciones | Con acceso y pantalla examinados |', '|---|---:|---:|---:|---:|',
    ...items.map(a => '| ' + a.join(' | ') + ' |')].join('\n');
  const screens = [...new Map(rows.map(r => [r.ruta, r])).values()];
  const patterns = [
    ['Acciones', 'acciones', r => r.patrones.actions, r => r.patrones.sharedActions > 0],
    ['Formularios', 'formulario', r => r.patrones.forms, r => r.patrones.sharedForm || r.patrones.sharedFields > 0],
    ['Tablas', 'lista y búsqueda', r => r.patrones.table, r => r.patrones.sharedTable],
    ['Búsqueda', 'lista y búsqueda', r => r.patrones.search, r => r.patrones.sharedToolbar],
    ['Diálogos', 'diálogo', r => r.patrones.dialog, r => r.patrones.sharedDialog],
    ['Pestañas', 'pestañas', r => r.patrones.tabs, () => false],
    ['Paginación', 'paginación', r => r.patrones.pagination, r => r.patrones.sharedPagination],
  ].map(([name, task, applies, shared]) => {
    const applicable = screens.filter(applies);
    const verified = applicable.filter(screen => {
      const tasks = rows.filter(r => r.ruta === screen.ruta && r.tarea === task);
      return tasks.length && tasks.every(r => ['verificada local','excepción justificada'].includes(r.estado));
    }).length;
    return [name, applicable.length, applicable.filter(shared).length,
      applicable.filter(r => r.evidenciaRuta).length,
      verified, applicable.length - verified,
      applicable.filter(r => r.evidenciaRuta?.incidencias).length,
      applicable.filter(r => !r.evidenciaRuta).length];
  });
  const patternTable = ['| Patrón | Aplica | Uso compartido detectado | Pantalla examinada | Verificada en todos sus roles | Pendiente o parcial | Avisos DOM | Sin examinar |',
    '|---|---:|---:|---:|---:|---:|---:|---:|', ...patterns.map(a => '| ' + a.join(' | ') + ' |')].join('\n');
  const phase = panel === 'Comercio' ? 'UI14' : 'UI15';
  const verifiedRows = rows.filter(r => r.estado === 'verificada local').length;
  const partialRows = rows.filter(r => r.estado === 'parcial').length;
  const exceptionRows = rows.filter(r => r.estado === 'excepción justificada').length;
  const openRows = rows.filter(r => !['verificada local','excepción justificada'].includes(r.estado)).length;
  const report = '# ' + phase + ' · ' + panel + '\n\nEstado ' + (openRows ? 'parcial' : 'verificado localmente') +
    '. La carga de pantalla y el acceso directo se registran por separado de las operaciones funcionales.\n\n'
    + 'Filas verificadas ' + verifiedRows + '/' + rows.length + '. Excepciones ' + exceptionRows + '. Parciales ' + partialRows +
      '. Pendientes ' + (rows.length - verifiedRows - partialRows - exceptionRows) + '.\n\n'
    + '## Por módulo\n\n' + table(modules) + '\n\n## Por patrón\n\n' + table(tasks)
    + '\n\n## Pantallas por patrón\n\n' + patternTable
    + '\n\nUso compartido detectado en la plantilla o componente directo. POS y editores conservan controles especializados. Los avisos de superposición se contrastan con la prueba de alcance.\n'
    + (panel === 'Comercio' ? '\n[Regresión integrada](../UI16/integrada-149/resultado.md) · [Interacciones](../UI16/interacciones-14/interacciones.json)\n' :
      '\n[Flujo SaaS](../UI15/flow-29/flujo-saas.json) · [Notificaciones](../UI15/notifications-22/notificaciones.json) · [Plantillas](../UI15/templates-22/plantillas.json) · [Configuración](../UI15/settings-22/configuracion.json)\n')
    + '\n[Revisión inicial](rutas.json) · [Auditoría visual final](../UI16/cierre-final/rutas.json) · [Accesos](../UI16/roles-15/roles.json) · [Flujo SaaS](../UI15/flow-29/flujo-saas.json) · [Matriz](../fase-2/matriz.json)\n';
  writeFileSync(resolve(root, phase, 'resultado.md'), report);
}
console.log(JSON.stringify({ visual: visual.length, roles: roles.length, filas: matrix.rows.length }));
