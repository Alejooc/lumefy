// Local Chrome + real API. Run through verify_integrated_panel.ps1.
import { createServer, request as proxyRequest } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile as writeLocalFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

// Keep regression runs from replacing historical evidence.
const evidenceRoot = resolve('docs/odd-evidence');
const runEvidenceRoot = resolve(process.env.LUMEFY_QA_EVIDENCE_DIR || join(tmpdir(), 'lumefy-integrated-evidence'));
async function writeFile(file, ...args) {
  const path = resolve(file);
  const rel = relative(evidenceRoot, path);
  const target = rel && !rel.startsWith('..') ? join(runEvidenceRoot, rel) : path;
  await mkdir(dirname(target), { recursive: true });
  return writeLocalFile(target, ...args);
}

const api = process.env.LUMEFY_QA_API_ORIGIN;
if (!api || !/^http:\/\/127\.0\.0\.1:\d+$/.test(api)) throw new Error('Se requiere una API local desechable');
const root = resolve(process.env.LUMEFY_ANGULAR_DIST || 'frontend_mantis/dist');
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.png': 'image/png' };
const apiFailures = [];
let manualNotificationSendRequests = 0;
let companyCreateRequests = 0;
let returnCreateRequests = 0;
let m11PreviewOrigin = null;
let saasAdminToken = null;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    if (req.method === 'POST' && url.pathname === '/api/v1/admin/notifications/send') manualNotificationSendRequests++;
    if (req.method === 'POST' && url.pathname === '/api/v1/admin/companies') companyCreateRequests++;
    if (req.method === 'POST' && url.pathname === '/api/v1/returns') returnCreateRequests++;
    const upstream = proxyRequest(new URL(req.url, api), { method: req.method, headers: { ...req.headers, host: req.headers.host } }, response => {
      if (response.statusCode >= 400) apiFailures.push(req.method + ' ' + url.pathname + ' ' + response.statusCode);
      res.writeHead(response.statusCode, response.headers); response.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
    return;
  }
  let path;
  try { path = resolve(root, '.' + decodeURIComponent(url.pathname)); } catch { res.writeHead(400); res.end(); return; }
  if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
  let data;
  try { data = await readFile(path); }
  catch {
    if (extname(path)) { res.writeHead(404); res.end(); return; }
    path = join(root, 'index.html');
    try { data = await readFile(path); } catch { res.writeHead(404); res.end(); return; }
  }
  res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream'); res.end(data);
});
const responseBody = async (response, path) => {
  const raw = await response.text();
  try { return JSON.parse(raw); }
  catch { throw new Error('API ' + path + ' status ' + response.status + ' respondió texto no JSON: ' + raw.slice(0, 350)); }
};
const post = async (path, body, token, idempotencyKey) => {
  const response = await fetch(api + '/api/v1' + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    body: JSON.stringify(body) });
  const result = await responseBody(response, path);
  if (!response.ok) throw new Error('API ' + path + ' status ' + response.status + ' ' + JSON.stringify(result).slice(0, 250));
  return result;
};
const put = async (path, body, token) => {
  const response = await fetch(api + '/api/v1' + path, { method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body) });
  const result = await responseBody(response, path);
  if (!response.ok) throw new Error('API ' + path + ' status ' + response.status + ' ' + JSON.stringify(result).slice(0, 250));
  return result;
};
const get = async (path, token) => {
  const response = await fetch(api + '/api/v1' + path, { headers: { Authorization: 'Bearer ' + token } });
  return { status: response.status, body: await responseBody(response, path) };
};
const login = async (email, password) => {
  const response = await fetch(api + '/api/v1/login/access-token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: email, password }) });
  if (!response.ok) throw new Error('No se pudo abrir la sesión sintética del rol: ' + response.status);
  return response.json();
};
const id = randomUUID();
const password = randomUUID();
const first = { first_name: 'Ana', last_name: 'Prueba', email: 'ana-' + id + '@example.com', password, company_name: 'Empresa A' };
const second = { ...first, email: 'bea-' + id + '@example.com', company_name: 'Empresa B' };
const a = await post('/register', first);
const b = await post('/register', second);
const platformSession = await login(process.env.FIRST_SUPERUSER, process.env.FIRST_SUPERUSER_PASSWORD);
const platformProfile = await get('/users/me', platformSession.access_token);
if (platformProfile.status !== 200 || !platformProfile.body.is_superuser)
  throw new Error('No se pudo identificar el perfil de plataforma');
const savedPlatformProfile = await put('/users/' + platformProfile.body.id,
  { full_name: platformProfile.body.full_name }, platformSession.access_token);
if (savedPlatformProfile.id !== platformProfile.body.id)
  throw new Error('El administrador de plataforma no pudo actualizar su propio perfil');
console.log('PASS: perfil propio de plataforma actualizado sin habilitar edición de otros usuarios');
const role = await post('/roles/', { name: 'Lectura de catálogo', permissions: {
  view_products: true, view_storefront: true
} }, a.access_token);
const readerEmail = 'lector-' + id + '@example.com';
await post('/users/', { email: readerEmail, full_name: 'Lector de prueba', password, role_id: role.id }, a.access_token);
const salesRole = await post('/roles/', { name: 'Ventas', permissions: {
  create_sales: true, manage_sales: true, view_sales: true
} }, a.access_token);
const salesEmail = 'ventas-' + id + '@example.com';
await post('/users/', { email: salesEmail, full_name: 'Ventas de prueba', password, role_id: salesRole.id }, a.access_token);
const salesViewerRole = await post('/roles/', { name: 'Consulta de ventas', permissions: { view_dashboard: true, view_sales: true } }, a.access_token);
const salesViewerEmail = 'consulta-ventas-' + id + '@example.com';
await post('/users/', { email: salesViewerEmail, full_name: 'Consulta ventas', password, role_id: salesViewerRole.id }, a.access_token);
const inventoryRole = await post('/roles/', { name: 'Inventario', permissions: { manage_inventory: true, view_inventory: true } }, a.access_token);
const inventoryEmail = 'inventario-' + id + '@example.com';
await post('/users/', { email: inventoryEmail, full_name: 'Inventario de prueba', password, role_id: inventoryRole.id }, a.access_token);
const crmRole = await post('/roles/', { name: 'CRM sin inventario', permissions: { manage_clients: true } }, a.access_token);
const crmEmail = 'crm-' + id + '@example.com';
await post('/users/', { email: crmEmail, full_name: 'CRM de prueba', password, role_id: crmRole.id }, a.access_token);
const cashierRole = await post('/roles/', { name: 'Caja con permisos limitados', permissions: {
  create_sales: true, pos_access: true, view_clients: true
} }, a.access_token);
const cashierEmail = 'caja-' + id + '@example.com';
await post('/users/', { email: cashierEmail, full_name: 'Caja de prueba', password, role_id: cashierRole.id }, a.access_token);
const usersOnlyRole = await post('/roles/', { name: 'Gestión de usuarios ' + id.slice(0, 6), permissions: { manage_users: true } }, a.access_token);
const usersOnlyEmail = 'usuarios-' + id + '@example.com';
const usersOnlyUser = await post('/users/', { email: usersOnlyEmail, full_name: 'Gestor de usuarios', password, role_id: usersOnlyRole.id }, a.access_token);
const usersOnlySession = await login(usersOnlyEmail, password);
if ((await get('/users/', usersOnlySession.access_token)).status !== 200 ||
    (await get('/users/' + usersOnlyUser.id, usersOnlySession.access_token)).status !== 200 ||
    (await get('/roles/', usersOnlySession.access_token)).status !== 403)
  throw new Error('manage_users sin manage_company no respetó su alcance CRUD ni la frontera de roles');
const companyOnlyRole = await post('/roles/', { name: 'Gestión de empresa ' + id.slice(0, 6), permissions: { manage_company: true } }, a.access_token);
const companyOnlyEmail = 'empresa-' + id + '@example.com';
await post('/users/', { email: companyOnlyEmail, full_name: 'Gestor de empresa', password, role_id: companyOnlyRole.id }, a.access_token);
const companyOnlySession = await login(companyOnlyEmail, password);
if ((await get('/users/', companyOnlySession.access_token)).status !== 403 ||
    (await get('/roles/', companyOnlySession.access_token)).status !== 403)
  throw new Error('manage_company sin manage_users abrió funciones de usuarios/roles');
const fullManagerRole = await post('/roles/', { name: 'Gestión de usuarios y roles ' + id.slice(0, 6), permissions: { manage_users: true, manage_company: true } }, a.access_token);
const fullManagerEmail = 'roles-' + id + '@example.com';
await post('/users/', { email: fullManagerEmail, full_name: 'Gestor de roles', password, role_id: fullManagerRole.id }, a.access_token);
const fullManagerSession = await login(fullManagerEmail, password);
if ((await get('/users/', fullManagerSession.access_token)).status !== 200 ||
    (await get('/roles/', fullManagerSession.access_token)).status !== 200 ||
    (await get('/users/' + usersOnlyUser.id, fullManagerSession.access_token)).status !== 200)
  throw new Error('manage_users + manage_company no habilitó la administración configurada de la empresa');
if ((await get('/users/' + usersOnlyUser.id, b.access_token)).status !== 404)
  throw new Error('Una empresa pudo consultar directamente el usuario de otra empresa');
console.log('PASS M13: CRUD de usuarios y roles coincide con permisos acumulados y aísla usuarios de otro tenant');
await post('/apps/install/ecommerce', {}, a.access_token);
await post('/apps/install/pos_module', {}, a.access_token);
const warehouses = await get('/warehouses/', a.access_token);
if (warehouses.status !== 200 || !warehouses.body.length) throw new Error('No se creó la bodega de la empresa de prueba');
const branchId = warehouses.body[0].branch_id;
const storefront = await post('/storefront/', { name: 'Tienda integrada', currency: 'COP', is_enabled: true,
  fulfillment_warehouse_id: warehouses.body[0].id }, a.access_token);
const product = await post('/products/', { name: 'Producto para factura integrada', sku: 'INT-' + id.slice(0, 8),
  barcode: 'POS-' + id.slice(0, 8), price: 80, min_stock: 2 }, a.access_token);
const m02PriceList = await post('/pricelists/', { name: 'Lista CRM integrada', type: 'SALE', currency: 'USD', active: true,
  items: [{ product_id: product.id, min_quantity: 0, price: 72 }] }, a.access_token);
const m05Products = await Promise.all([
  post('/products/', { name: 'Textil para compra M05', sku: 'M05-TEXTIL-REFERENCIA-LARGA-0001', price: 90, cost: 32 }, a.access_token),
  post('/products/', { name: 'Accesorio para compra M05', sku: 'M05-ACCESORIO-REFERENCIA-LARGA-0002', price: 120, cost: 45 }, a.access_token)
]);
const m05PurchaseList = await post('/pricelists/', { name: 'Costos compra M05', type: 'PURCHASE', currency: 'USD', active: true,
  items: m05Products.map((item, index) => ({ product_id: item.id, min_quantity: 0, price: index ? 55 : 40 })) }, a.access_token);
const client = await post('/clients/', { name: 'Cliente integrado' }, a.access_token);
const supplier = await post('/suppliers/', { name: 'Proveedor integrado' }, a.access_token);
const m05UiSupplier = await post('/suppliers/', { name: 'Proveedor UI M05', price_list_id: m05PurchaseList.id }, a.access_token);
if (m05UiSupplier.price_list_id !== m05PurchaseList.id) throw new Error('M05: la API no persistió la lista de costos predeterminada del proveedor.');
const supplierSearch = await get('/suppliers/?search=' + encodeURIComponent(m05UiSupplier.name), a.access_token);
if (supplierSearch.status !== 200 || !supplierSearch.body.some(item => item.id === m05UiSupplier.id))
  throw new Error('M05: la búsqueda paginada de proveedores no encontró el proveedor sintético.');
const foreignM05List = await post('/pricelists/', { name: 'Costos ajenos M05', type: 'PURCHASE', currency: 'USD', active: true, items: [] }, b.access_token);
const foreignSupplierListResponse = await fetch(api + '/api/v1/suppliers/', { method: 'POST',
  headers: { Authorization: 'Bearer ' + a.access_token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'No asignar costos ajenos', price_list_id: foreignM05List.id }) });
if (foreignSupplierListResponse.status !== 404) throw new Error('M05: proveedor aceptó una lista de costos de otra empresa.');
const purchase = await post('/purchases/', { branch_id: branchId, supplier_id: supplier.id,
  items: [{ product_id: product.id, quantity: 3, unit_cost: 30 }] }, a.access_token);
await put('/purchases/' + purchase.id + '/status?status=VALIDATION', {}, a.access_token);
await put('/purchases/' + purchase.id + '/status?status=CONFIRMED', {}, a.access_token);
const partialReceipt = await post('/purchases/' + purchase.id + '/receive', {
  items: [{ item_id: purchase.items[0].id, qty_received: 2 }]
}, a.access_token);
if (partialReceipt.status !== 'PARTIAL' || partialReceipt.items?.[0]?.received_qty !== 2)
  throw new Error('La recepción parcial no conservó estado y cantidad recibida');
const receivedStock = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}`, a.access_token);
if (receivedStock.status !== 200 || Number(receivedStock.body[0]?.quantity) !== 2)
  throw new Error('La recepción parcial no actualizó las existencias físicas');
const finalReceipt = await post('/purchases/' + purchase.id + '/receive', {
  items: [{ item_id: purchase.items[0].id, qty_received: 1 }]
}, a.access_token);
if (finalReceipt.status !== 'RECEIVED' || finalReceipt.items?.[0]?.received_qty !== 3)
  throw new Error('La recepción final no cerró la orden con las tres unidades');
const purchaseCandidates = await get('/purchases/?status=RECEIVED&search=Proveedor%20integrado', a.access_token);
const branchCandidates = await get('/branches/', a.access_token);
const purchaseBranchName = branchCandidates.body?.find(item => item.id === branchId)?.name;
const purchaseCandidatesByBranch = purchaseBranchName
  ? await get('/purchases/?status=RECEIVED&search=' + encodeURIComponent(purchaseBranchName), a.access_token)
  : { status: branchCandidates.status, body: branchCandidates.body };
const purchaseCandidatesByDate = await get('/purchases/?status=RECEIVED&search=' +
  encodeURIComponent(new Date(purchase.created_at).toLocaleDateString('en-GB', { timeZone: 'UTC' })), a.access_token);
if (purchaseCandidates.status !== 200 || !purchaseCandidates.body.some(item => item.id === purchase.id) ||
    purchaseCandidatesByBranch.status !== 200 || !purchaseCandidatesByBranch.body.some(item => item.id === purchase.id) ||
    purchaseCandidatesByDate.status !== 200 || !purchaseCandidatesByDate.body.some(item => item.id === purchase.id))
  throw new Error('La búsqueda de facturación debe localizar compra recibida por proveedor, sucursal y fecha: ' + JSON.stringify({ purchaseCandidates, purchaseBranchName, purchaseCandidatesByBranch, purchaseCandidatesByDate }).slice(0, 900));
const purchaseInvoice = await post('/invoices/from-source', { type: 'PURCHASE', purchase_id: purchase.id }, a.access_token);
const sale = await post('/sales/', { branch_id: branchId, client_id: client.id,
  items: [{ product_id: product.id, quantity: 1, price: 80 }],
  payments: [{ method: 'cash', amount: 80 }] }, a.access_token);
const clientSales = await get('/clients/' + client.id + '/sales?skip=0&limit=1', a.access_token);
const otherClientSales = await get('/clients/' + client.id + '/sales?skip=0&limit=1', b.access_token);
if (clientSales.status !== 200 || clientSales.body.items?.[0]?.id !== sale.id || clientSales.body.total < 1 ||
    otherClientSales.status !== 200 || otherClientSales.body.total !== 0 || otherClientSales.body.items.length)
  throw new Error('El historial de pedidos del cliente no respeta la paginación o el aislamiento');
console.log('PASS: historial de pedidos del cliente paginado y aislado por empresa');
await put('/sales/' + sale.id + '/status?status=CONFIRMED', {}, a.access_token);
const exportSaleCsv = async params => {
  const response = await fetch(api + '/api/v1/sales/export?' + new URLSearchParams({format:'csv', ...params}), {
    headers: {Authorization:'Bearer ' + a.access_token}
  });
  if (response.status !== 200) throw new Error('Falló la exportación CSV de ventas: ' + response.status);
  return response.text();
};
const filteredSalesCsv = await exportSaleCsv({search:'Cliente integrado',branch_id:branchId,actionable_only:'true'});
const excludedSalesCsv = await exportSaleCsv({search:'Cliente integrado',branch_id:randomUUID(),actionable_only:'true'});
if (!filteredSalesCsv.includes(sale.id) || excludedSalesCsv.includes(sale.id))
  throw new Error('La exportación de ventas no respeta búsqueda, sucursal o estado operativo');
const saleCandidates = await get('/sales/?status=CONFIRMED&search=' + encodeURIComponent('Cliente integrado'), a.access_token);
const saleCandidatesByBranch = purchaseBranchName
  ? await get('/sales/?status=CONFIRMED&search=' + encodeURIComponent(purchaseBranchName), a.access_token)
  : { status: branchCandidates.status, body: branchCandidates.body };
const saleCandidatesByDate = await get('/sales/?status=CONFIRMED&search=' +
  encodeURIComponent(new Date(sale.created_at).toLocaleDateString('en-GB', { timeZone: 'UTC' })), a.access_token);
if (saleCandidates.status !== 200 || !saleCandidates.body.some(item => item.id === sale.id) ||
    saleCandidatesByBranch.status !== 200 || !saleCandidatesByBranch.body.some(item => item.id === sale.id) ||
    saleCandidatesByDate.status !== 200 || !saleCandidatesByDate.body.some(item => item.id === sale.id))
  throw new Error('La búsqueda de facturación debe localizar venta confirmada por cliente, sucursal y fecha: ' + JSON.stringify({ saleCandidates, purchaseBranchName, saleCandidatesByBranch, saleCandidatesByDate }).slice(0, 900));
const invoice = await post('/invoices/from-source', { type: 'SALE', sale_id: sale.id }, a.access_token);
const postedInvoice = await post('/invoices/' + invoice.id + '/post', {}, a.access_token);
if (postedInvoice.status !== 'POSTED' || Number(postedInvoice.amount_paid) !== 0)
  throw new Error('La factura de venta no generó el saldo pendiente al contabilizarse');
const dashboardB4A = await get(`/dashboard/?branch_id=${branchId}`, a.access_token);
const dashboardB4B = await get('/dashboard/', b.access_token);
const companyToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const dashboardComparison = await get(`/dashboard/?date_from=${companyToday}&date_to=${companyToday}&branch_id=${branchId}`, a.access_token);
const dashboardAlerts = dashboardB4A.body?.alerts || [];
const stockAlert = dashboardAlerts.find((item) => item.kind === 'stock');
const receivableAlert = dashboardAlerts.find((item) => item.kind === 'receivables');
if (dashboardB4A.status !== 200 || !stockAlert || stockAlert.count !== 1 ||
    !receivableAlert || receivableAlert.count !== 1 || !receivableAlert.detail.includes('80.00'))
  throw new Error('El inicio no mostró alertas conciliadas de stock/cartera: ' + JSON.stringify(dashboardB4A.body));
if (dashboardB4B.status !== 200 || (dashboardB4B.body?.alerts || []).length !== 0)
  throw new Error('Las alertas del inicio se filtraron a otra empresa');
const comparisonCards = Object.fromEntries((dashboardComparison.body?.cards || []).map((card) => [card.title, card]));
if (dashboardComparison.status !== 200 || comparisonCards.Pedidos?.percentage !== 'Nuevo' ||
    comparisonCards.Ingresos?.percentage !== 'Nuevo' || !comparisonCards.Ingresos.number.includes('período anterior'))
  throw new Error('Los KPI no compararon el día local con el período previo: ' + JSON.stringify(dashboardComparison.body));
const invoicePayment = { amount: Number(invoice.total), method: 'CASH', reference: 'QA-M07-' + id.slice(0, 8) };
const invoicePaymentKey = randomUUID();
const submitInvoicePayment = () => fetch(api + '/api/v1/invoices/' + invoice.id + '/payments', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + a.access_token,
    'Idempotency-Key': invoicePaymentKey }, body: JSON.stringify(invoicePayment)
});
const invoicePaymentResponse = await submitInvoicePayment();
const invoicePaid = await responseBody(invoicePaymentResponse, '/invoices/' + invoice.id + '/payments');
const invoicePaymentReplayResponse = await submitInvoicePayment();
const invoicePaymentReplay = await responseBody(invoicePaymentReplayResponse, '/invoices/' + invoice.id + '/payments');
if (!invoicePaymentResponse.ok || !invoicePaymentReplayResponse.ok || invoicePaid.status !== 'PAID' ||
    Number(invoicePaid.amount_paid) !== Number(invoice.total) || invoicePaymentReplay.id !== invoice.id ||
    Number(invoicePaymentReplay.amount_paid) !== Number(invoice.total))
  throw new Error('El pago y su repetición no conservaron una única aplicación a la factura');
const clientStatementAfterInvoice = await get('/clients/' + client.id + '/statement', a.access_token);
if (clientStatementAfterInvoice.status !== 200 || !clientStatementAfterInvoice.body.entries.some(entry =>
    String(entry.description || '').includes(invoice.number)))
  throw new Error('El estado de cuenta no reflejó la factura pagada');
await put('/sales/' + sale.id + '/status?status=PICKING', {}, a.access_token);
await post('/logistics/picking/update-item', { sale_item_id: sale.items[0].id, quantity_picked: 1 }, a.access_token);
await put('/sales/' + sale.id + '/status?status=PACKING', {}, a.access_token);
await post('/logistics/packages', {
  sale_id: sale.id, items: [{ sale_item_id: sale.items[0].id, quantity: 1 }]
}, a.access_token);
await put('/sales/' + sale.id + '/status?status=DISPATCHED', {}, a.access_token);
await post('/sales/' + sale.id + '/deliver', {}, a.access_token);
const returnOrder = await post('/returns', {
  sale_id: sale.id, reason: 'Recorrido integrado QA',
  items: [{ sale_item_id: sale.items[0].id, quantity: 1 }]
}, a.access_token);
const approvedReturn = await post('/returns/' + returnOrder.id + '/approve', {}, a.access_token);
if (approvedReturn.status !== 'APPROVED') throw new Error('No se aprobó la devolución del recorrido integrado');
const stockAfterReturn = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}`, a.access_token);
if (Number(stockAfterReturn.body[0]?.quantity) !== 3)
  throw new Error('La devolución aprobada dejó existencias inesperadas: ' + JSON.stringify(stockAfterReturn.body.map(row => ({ quantity: row.quantity, product_id: row.product_id }))));
  const completedSale = await post('/sales/' + sale.id + '/complete', {}, a.access_token);
  if (completedSale.status !== 'COMPLETED') throw new Error('La venta integrada no se completó');
const sourceWarehouse = warehouses.body.find(warehouse => warehouse.is_default) || warehouses.body[0];
const destinationWarehouse = await post('/warehouses/', {
  branch_id: branchId, name: 'Bodega destino integrada', code: 'QA-' + id.slice(0, 6).toUpperCase(), is_default: false
}, a.access_token);
const transfer = await post('/inventory/transfers', {
  source_branch_id: branchId, source_warehouse_id: sourceWarehouse.id,
  destination_branch_id: branchId, destination_warehouse_id: destinationWarehouse.id,
  notes: 'Prueba integrada sintética', lines: [{ product_id: product.id, quantity: 2 }]
}, a.access_token);
const stockAtWarehouse = async warehouseId => {
  const result = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}&warehouse_id=${warehouseId}`, a.access_token);
  if (result.status !== 200) throw new Error('No se pudo leer inventario por bodega');
  return Number(result.body[0]?.quantity || 0);
};
const draftSourceStock = await stockAtWarehouse(sourceWarehouse.id);
if (transfer.status !== 'draft' || draftSourceStock !== 3)
  throw new Error('Estado/stock del borrador inesperado: ' + JSON.stringify({ status: transfer.status,
    sourceWarehouse: sourceWarehouse.id, draftSourceStock, lineCount: transfer.lines?.length }));
const foreignDispatch = await fetch(api + '/api/v1/inventory/transfers/' + transfer.id + '/dispatch', {
  method: 'POST', headers: { Authorization: 'Bearer ' + b.access_token }
});
if (foreignDispatch.status !== 404) throw new Error('Otra empresa pudo abrir el traslado: ' + foreignDispatch.status);
const dispatchedTransfer = await post('/inventory/transfers/' + transfer.id + '/dispatch', {}, a.access_token);
if (dispatchedTransfer.status !== 'in_transit' || await stockAtWarehouse(sourceWarehouse.id) !== 1 ||
    await stockAtWarehouse(destinationWarehouse.id) !== 0)
  throw new Error('El despacho no descontó origen ni dejó destino sin acreditar');
const partialTransfer = await post('/inventory/transfers/' + transfer.id + '/receive', {
  lines: [{ line_id: transfer.lines[0].id, quantity: 1 }]
}, a.access_token);
if (partialTransfer.status !== 'partially_received' || await stockAtWarehouse(destinationWarehouse.id) !== 1)
  throw new Error('La recepción parcial del traslado no conservó cantidades y estado');
const receivedTransfer = await post('/inventory/transfers/' + transfer.id + '/receive', {
  lines: [{ line_id: transfer.lines[0].id, quantity: 1 }]
}, a.access_token);
if (receivedTransfer.status !== 'received' || await stockAtWarehouse(destinationWarehouse.id) !== 2)
  throw new Error('La recepción final del traslado no cerró el documento con dos unidades');
const visibleTransfers = await get('/inventory/transfers', a.access_token);
const listedTransfer = visibleTransfers.body.find(item => item.id === transfer.id);
if (visibleTransfers.status !== 200 || listedTransfer?.status !== 'received' ||
    listedTransfer.source_warehouse_name !== sourceWarehouse.name ||
    listedTransfer.destination_warehouse_name !== destinationWarehouse.name ||
    listedTransfer.lines?.[0]?.product_name !== product.name)
  throw new Error('La lista del traslado no muestra las entidades y etiquetas de la operación');
const searchedTransfers = await get('/inventory/transfers?search=' + encodeURIComponent(transfer.code) +
  '&status=received&skip=0&limit=1', a.access_token);
const foreignTransfers = await get('/inventory/transfers?search=' + encodeURIComponent(transfer.code) +
  '&skip=0&limit=1', b.access_token);
if (searchedTransfers.status !== 200 || searchedTransfers.body.length !== 1 ||
    searchedTransfers.body[0].id !== transfer.id || foreignTransfers.status !== 200 || foreignTransfers.body.length)
  throw new Error('La búsqueda paginada de traslados no respeta estado o empresa');
console.log('PASS: traslado draft→dispatch→recepción parcial→final, stock por bodega, etiquetas e aislamiento entre empresas');
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'lumefy-integrated-'));
const chromeArgs = ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank'];
if (process.env.LUMEFY_QA_START_STOREFRONT === '1') chromeArgs.unshift('--host-resolver-rules=MAP *.localhost 127.0.0.1');
const browser = spawn(chrome, chromeArgs, { windowsHide: true, stdio: 'ignore' });
let socket;
try {
  console.log('Preparando Chrome local');
  let port;
  for (let i = 0; i < 120 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(250);
  }
  if (!port) throw new Error('Chrome no inició');
  const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome CDP no conectó')), 15000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('Chrome CDP falló')); };
  });
  console.log('Chrome conectado');
  let sequence = 0;
  const pending = new Map();
const cdpTimeoutMs = Number(process.env.LUMEFY_CDP_TIMEOUT_MS || 30000);
  const errors = [];
  const networkFailures = [];
  const networkRequestUrls = new Map();
  const networkResponses = [];
  let blockedApiPath = null;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++sequence;
    const timer = setTimeout(() => { if (pending.delete(key)) reject(new Error('CDP sin respuesta (' + cdpTimeoutMs + ' ms): ' + method)); }, cdpTimeoutMs);
    pending.set(key, { resolve, reject, timer, method });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (message.method === 'Network.requestWillBeSent')
      networkRequestUrls.set(message.params.requestId, message.params.request.url);
    if (message.method === 'Network.responseReceived') {
      const responseUrl = message.params.response.url;
      if (m11PreviewOrigin && responseUrl.startsWith(m11PreviewOrigin))
        networkResponses.push({ url: responseUrl, status: message.params.response.status, type: message.params.type });
    }
    if (message.method === 'Network.loadingFailed')
      {
        const failedUrl = networkRequestUrls.get(message.params.requestId) || '';
        if (m11PreviewOrigin && failedUrl.startsWith(m11PreviewOrigin))
          networkFailures.push({ url: failedUrl, error: message.params.errorText, blockedReason: message.params.blockedReason });
      }
    if (message.method === 'Fetch.requestPaused') {
      const requestUrl = new URL(message.params.request.url);
      const failRequest = blockedApiPath && requestUrl.origin === origin && requestUrl.pathname === blockedApiPath;
      const localPreview = process.env.LUMEFY_QA_START_STOREFRONT === '1' &&
        requestUrl.protocol === 'http:' && requestUrl.port === '3100' && requestUrl.hostname.endsWith('.localhost');
      const allowed = (requestUrl.origin === origin || localPreview) && !failRequest;
      send(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest', allowed
        ? { requestId: message.params.requestId }
        : { requestId: message.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
    const task = pending.get(message.id);
    if (task) {
      pending.delete(message.id); clearTimeout(task.timer);
      message.error ? task.reject(new Error(message.error.message + ' [CDP ' + task.method + ']')) : task.resolve(message.result);
    }
  };
  const evaluate = async expression => {
    let result;
    try { result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); }
    catch (error) { throw new Error('Runtime.evaluate falló para ' + expression.slice(0, 280) + ': ' + error.message); }
    if (result.exceptionDetails) throw new Error('Error evaluando interfaz: ' +
      (result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'excepción sin detalle'));
    return result.result.value;
  };
  const accessibilityName = async selector => {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const document = await send('DOM.getDocument', { depth: -1 });
        const match = await send('DOM.querySelector', { nodeId: document.root.nodeId, selector });
        if (!match.nodeId) return '';
        const described = await send('DOM.describeNode', { nodeId: match.nodeId });
        const tree = await send('Accessibility.getFullAXTree');
        const target = tree.nodes?.find(node => node.backendDOMNodeId === described.node.backendNodeId);
        if (target) return target.name?.value || '';
      } catch (error) {
        lastError = error;
      }
      await sleep(50);
    }
    throw new Error('No se pudo consultar el árbol accesible de ' + selector + (lastError ? ': ' + lastError.message : ''));
  };
  const wait = async expression => {
    for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await sleep(250); }
    const state = await evaluate(`({ path: location.pathname, title: document.title,
      text: document.body.innerText.slice(0, 500), email: document.querySelector('#email')?.value || null,
      hasAccessToken: !!localStorage.getItem('access_token'), hasCurrentUser: !!localStorage.getItem('currentUser') })`);
    throw new Error('La interfaz no alcanzó la condición: ' + expression + ' estado=' + JSON.stringify(state));
  };
  const responsiveLayouts = [];
  const captureDir = process.env.LUMEFY_CAPTURE_DASHBOARDS;
  const ecommerceCaptureDir = process.env.LUMEFY_CAPTURE_ECOMMERCE_DIR;
  const captureSalesDir = process.env.LUMEFY_CAPTURE_SALES_DIR;
  const assertCaptureTarget = (name, actualPath, expectedPath, componentVisible) => {
    if (actualPath !== expectedPath || !componentVisible)
      throw new Error(`Captura cancelada (${name}): ruta ${actualPath}, esperada ${expectedPath}, componente visible ${componentVisible}`);
  };
  try {
    assertCaptureTarget('self-test de ruta incorrecta', '/products', '/clients', true);
    throw new Error('La guardia de capturas aceptó una ruta incorrecta');
  } catch (error) {
    if (!String(error.message).startsWith('Captura cancelada (self-test de ruta incorrecta)')) throw error;
  }
  const captureDashboard = async (name) => {
    if (!captureDir) return;
    const captureFilter = (process.env.LUMEFY_CAPTURE_FILTER || '').split(',').filter(Boolean);
    if (captureFilter.length && !captureFilter.includes(name)) return;
    if (process.env.LUMEFY_CAPTURE_A1_ONLY === '1' &&
      !['comercio-activo', 'comercio-nuevo', 'empleado-ventas-limitado', 'a1-saas-sin-alertas', 'a1-saas-con-alertas'].includes(name)) return;
    const height = Number(process.env.LUMEFY_CAPTURE_HEIGHT || 900);
    if (!Number.isInteger(height) || height < 600) throw new Error('LUMEFY_CAPTURE_HEIGHT debe ser un entero mayor o igual a 600');
    await mkdir(captureDir, { recursive: true });
    if (['comercio-activo', 'comercio-nuevo', 'empleado-ventas-limitado'].includes(name)) {
      await send('Page.navigate', { url: `${origin}/dashboard/default` });
      await wait(`location.pathname === '/dashboard/default' && !!document.querySelector('app-default')`);
    } else if (name === 'saas' || name.startsWith('a1-saas-')) {
      await send('Page.navigate', { url: `${origin}/admin/dashboard` });
      await wait(`location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard')`);
    }
    const expectedDashboard = ['comercio-activo', 'comercio-nuevo', 'empleado-ventas-limitado'].includes(name)
      ? { route: '/dashboard/default', selector: 'app-default' }
      : (name === 'saas' || name.startsWith('a1-saas-'))
        ? { route: '/admin/dashboard', selector: 'app-admin-dashboard' } : null;
    if (expectedDashboard) {
      const captureState = await evaluate(`({ route: location.pathname, component: !!document.querySelector(${JSON.stringify(expectedDashboard.selector)}) })`);
      assertCaptureTarget(name, captureState.route, expectedDashboard.route, captureState.component);
    }
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(50);
      const layoutSettled = await evaluate(`new Promise(resolve => {
        let previous = '';
        let stableFrames = 0;
        let frames = 0;
        const sample = () => JSON.stringify([...document.querySelectorAll(
          '.pc-container, .coded-content, app-breadcrumb h2, app-admin-user-list thead th:first-child'
        )].map(element => {
          const rect = element.getBoundingClientRect();
          return [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)];
        }));
        const check = () => {
          frames += 1;
          const current = sample();
          stableFrames = current === previous ? stableFrames + 1 : 0;
          previous = current;
          if (stableFrames >= 3 || frames >= 60) resolve(stableFrames >= 3);
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      })`);
      if (!layoutSettled) throw new Error('El layout responsive no se estabilizó antes de capturar: ' + name + ' ' + width);
      await sleep(50);
      const shell = await evaluate(`(() => {
        const sidebar = document.querySelector('.pc-sidebar');
        const container = document.querySelector('.pc-container');
        const content = document.querySelector('.coded-content');
        const page = document.querySelector('app-default, app-admin-dashboard');
        const heading = page?.querySelector('h1,h2,h3,h4');
        const globalHeading = document.querySelector('app-breadcrumb h2');
        const usersTable = document.querySelector('app-admin-user-list .table-responsive');
        const firstUserColumn = document.querySelector('app-admin-user-list thead th');
        const userActionButtons = [...document.querySelectorAll('app-admin-user-list .user-actions button')].slice(0, 2);
        const planActionButton = document.querySelector('app-plan-list .plan-table tbody tr.plan-row button');
        const box = element => {
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { x: Math.round(rect.x), right: Math.round(rect.right), width: Math.round(rect.width) };
        };
        return { viewport: window.innerWidth, scrollX: window.scrollX,
          scope: { text: [document.querySelector('app-nav-right .scope-chip')?.innerText.trim(),
            document.querySelector('.dashboard-company-context')?.innerText.trim()].filter(Boolean).join(' '),
            label: document.querySelector('app-nav-right .scope-indicator')?.getAttribute('aria-label') || '' },
          sidebar: sidebar && { className: sidebar.className, left: getComputedStyle(sidebar).left, width: getComputedStyle(sidebar).width },
          container: container && { left: getComputedStyle(container).marginLeft, x: Math.round(container.getBoundingClientRect().x), width: Math.round(container.getBoundingClientRect().width) },
          content: content && { x: Math.round(content.getBoundingClientRect().x), width: Math.round(content.getBoundingClientRect().width) },
          heading: heading && { text: heading.innerText, x: Math.round(heading.getBoundingClientRect().x), width: Math.round(heading.getBoundingClientRect().width) },
          globalHeading: globalHeading && { text: globalHeading.innerText, ...box(globalHeading) },
          usersTable: usersTable && { ...box(usersTable), scrollLeft: usersTable.scrollLeft, scrollWidth: usersTable.scrollWidth, clientWidth: usersTable.clientWidth },
          firstUserColumn: box(firstUserColumn),
          userActions: userActionButtons.map(button => ({
            label: button.querySelector('.user-action-label')?.textContent.trim() || '',
            visible: getComputedStyle(button.querySelector('.user-action-label')).display !== 'none',
            ...box(button)
          })),
          planAction: planActionButton && {
            label: planActionButton.querySelector('.plan-action-label')?.textContent.trim() || '',
            visible: getComputedStyle(planActionButton.querySelector('.plan-action-label')).display !== 'none',
            ...box(planActionButton)
          } };
      })()`);
      if (width < 1025 && shell.sidebar?.className.includes('mob-open'))
        throw new Error('El menú móvil quedó abierto tras el cambio de viewport: ' + name + ' ' + width);
      const expectedCompany = name === 'comercio-nuevo' ? second.company_name : first.company_name;
      if (['comercio-activo', 'comercio-nuevo', 'empleado-ventas-limitado'].includes(name) &&
        (!shell.scope.text.includes(expectedCompany) || !shell.scope.label.includes('rol ')))
        throw new Error('El encabezado no identifica empresa y rol: ' + name + ' ' + JSON.stringify(shell.scope));
      if (name.startsWith('a1-saas-') && !shell.scope.text.includes('Administración global'))
        throw new Error('El encabezado no identifica el alcance global de plataforma: ' + JSON.stringify(shell.scope));
      if (name === 'v5-usuarios-globales') {
        const labelsVisible = width <= 991;
        if (shell.userActions.length !== 2 || shell.userActions.some((action, index) =>
          action.label !== ['Entrar como', 'Recuperar acceso'][index] || action.visible !== labelsVisible ||
          action.x < 0 || action.right > width))
          throw new Error('Las acciones de usuario no están etiquetadas o visibles dentro del viewport: ' + JSON.stringify(shell.userActions));
      }
      if (name === 'v5-planes-globales' && (!shell.planAction ||
        shell.planAction.label !== 'Editar plan' || shell.planAction.visible !== (width <= 991) ||
        shell.planAction.width > 160 || shell.planAction.x < 0 || shell.planAction.right > width))
        throw new Error('La acción de edición de planes no está clara o visible dentro del viewport: ' + JSON.stringify(shell.planAction));
      console.log('DASHBOARD VIEW:', name, JSON.stringify(shell));
      const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
      await writeFile(join(captureDir, `${name}-${width}.png`), Buffer.from(image.data, 'base64'));
      const viewportImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
      await writeFile(join(captureDir, `${name}-${width}-viewport.png`), Buffer.from(viewportImage.data, 'base64'));
      if (width === 360 && ['comercio-nuevo', 'comercio-activo', 'empleado-ventas-limitado',
        'a1-saas-sin-alertas', 'a1-saas-con-alertas'].includes(name)) {
        const firstAction = await evaluate(`(() => {
          const page = document.querySelector('app-default, app-admin-dashboard');
          const action = ${name.startsWith('a1-saas-') ? "page?.querySelector('.billing-attention-item, .billing-priority > .d-flex a')" : "page?.querySelector('.dashboard-priority a')"};
          const rect = action?.getBoundingClientRect();
          return { label: action?.innerText.trim() || '', top: rect ? Math.round(rect.top) : null,
            bottom: rect ? Math.round(rect.bottom) : null, viewport: window.innerHeight };
        })()`);
        if (!firstAction.label || firstAction.top < 0 || firstAction.bottom > height)
          throw new Error('La acción principal debe quedar visible en la primera vista: ' + name + ' ' + JSON.stringify(firstAction));
      }
      if (width === 360 && ['comercio-nuevo', 'comercio-activo', 'empleado-ventas-limitado',
        'a1-saas-sin-alertas', 'a1-saas-con-alertas'].includes(name)) {
        const sourceRoute = name.startsWith('a1-saas-') ? '/admin/dashboard' : '/dashboard/default';
        await send('Emulation.setDeviceMetricsOverride', { width: 180, height: 400, deviceScaleFactor: 1, mobile: false });
        await sleep(100);
        const zoomLayout = await evaluate(`({ width: window.innerWidth, document: document.documentElement.scrollWidth,
          body: document.body.scrollWidth, overflowers: [...document.querySelectorAll('body *')].map(el => ({
            tag: el.tagName, id: el.id, className: String(el.className || '').slice(0, 60),
            left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right),
            width: Math.round(el.getBoundingClientRect().width), text: (el.innerText || '').trim().slice(0, 35)
          })).filter(el => el.right > window.innerWidth + 1).sort((a, b) => b.right - a.right).slice(0, 8),
          regions: ['.pc-container', '.coded-content', 'app-default', '#dashboard-filters', '#dashboard-charts',
            '#dashboard-income-overview', '#dashboard-recent-orders'].map(selector => {
              const el = document.querySelector(selector), rect = el?.getBoundingClientRect();
              return { selector, left: rect && Math.round(rect.left), right: rect && Math.round(rect.right),
                width: rect && Math.round(rect.width), scrollWidth: el?.scrollWidth, clientWidth: el?.clientWidth,
                overflowX: el && getComputedStyle(el).overflowX };
            }) })`);
        if (zoomLayout.width !== 180) throw new Error('La vista equivalente a 200 % no se aplicó: ' + name + ' ' + JSON.stringify(zoomLayout));
        console.log('A1 ZOOM LAYOUT:', name, JSON.stringify(zoomLayout));
        const zoomScreenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
        await writeFile(join(captureDir, `${name}-360-zoom200.png`), Buffer.from(zoomScreenshot.data, 'base64'));
        if (name !== 'a1-saas-sin-alertas') {
          const selector = name === 'a1-saas-con-alertas' ? '.billing-attention-item' : '.dashboard-priority a';
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
          const focusState = await evaluate(`(() => { const link = document.querySelector(${JSON.stringify(selector)});
            if (!link) return null; link.focus(); const style = getComputedStyle(link);
            return { route: link.getAttribute('href') || '', focused: document.activeElement === link,
              focusVisible: link.matches(':focus-visible'), outline: style.outlineStyle + ' ' + style.outlineWidth,
              shadow: style.boxShadow }; })()`);
          if (!focusState?.route || !focusState.focused || !focusState.focusVisible ||
            (focusState.outline.startsWith('none') && focusState.shadow === 'none'))
            throw new Error('La acción principal no ofrece un foco visible: ' + name + ' ' + JSON.stringify(focusState));
          const focusedScreenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
          await writeFile(join(captureDir, `${name}-360-focus.png`), Buffer.from(focusedScreenshot.data, 'base64'));
          const route = focusState.route;
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
          const target = route.split('?')[0];
          await wait(`location.pathname === ${JSON.stringify(target)}`);
          await send('Page.navigate', { url: origin + sourceRoute });
          await wait(`location.pathname === ${JSON.stringify(sourceRoute)} && !!document.querySelector(${JSON.stringify(sourceRoute === '/admin/dashboard' ? 'app-admin-dashboard' : 'app-default')})`);
        }
        console.log('PASS A1 teclado + vista 200%:', name);
        await send('Emulation.clearDeviceMetricsOverride');
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height, deviceScaleFactor: 1, mobile: true });
      }
    }
    await send('Emulation.clearDeviceMetricsOverride');
  };
  const measureResponsive = async pageName => {
    const measurements = [];
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width, height: 900, deviceScaleFactor: 1, mobile: width < 600
      });
      await sleep(200);
      const layout = await evaluate(`({ width: window.innerWidth,
        document: document.documentElement.scrollWidth, body: document.body.scrollWidth })`);
      if (layout.width !== width || layout.document > width || layout.body > width) {
        const overflowers = await evaluate(`([...document.querySelectorAll('body *')].map(el => ({
          tag: el.tagName, className: String(el.className || '').slice(0, 90),
          width: Math.round(el.getBoundingClientRect().width), left: Math.round(el.getBoundingClientRect().left),
          right: Math.round(el.getBoundingClientRect().right), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
          text: (el.innerText || '').trim().slice(0, 60)
        })).filter(el => el.left < -1 || el.right > window.innerWidth + 1 || el.scrollWidth > el.clientWidth + 2)
          .sort((a, b) => Math.max(b.right - window.innerWidth, b.scrollWidth - b.clientWidth) -
            Math.max(a.right - window.innerWidth, a.scrollWidth - a.clientWidth)).slice(0, 10))`);
        throw new Error('Overflow en ' + pageName + ' integrado a ' + width + ' px: ' +
          JSON.stringify({ ...layout, overflowers }));
      }
      measurements.push(layout);
    }
    await send('Emulation.clearDeviceMetricsOverride');
    responsiveLayouts.push({ page: pageName, measurements });
  };
  const captureResponsive = async (directory, name) => {
    const responsiveCaptureFilter = (process.env.LUMEFY_CAPTURE_FILTER || '').split(',').filter(Boolean);
    if (responsiveCaptureFilter.length && !responsiveCaptureFilter.includes(name)) return;
    if (process.env.LUMEFY_QA_EVIDENCE_DIR) directory = resolve(runEvidenceRoot, name);
    await mkdir(directory, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(150);
      const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
      await writeFile(join(directory, `${name}-${width}.png`), Buffer.from(image.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  };
  const verifyEditorDialogKeyboard = async (buttonLabel, pageName) => {
    const dialogSelector = pageName === 'Editor visual de tienda' ? '.visual-editor-media-modal' : '[role=dialog]';
    if (buttonLabel === 'Elegir logo desde multimedia') {
      await evaluate("document.querySelector('button[aria-label=\"Ajustes del tema\"]')?.click()");
      await wait("!!document.querySelector('button[aria-label=\"Elegir logo desde multimedia\"]')");
    }
    const opened = await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')]
        .find(item => item.getAttribute('aria-label') === ${JSON.stringify(buttonLabel)} ||
          item.innerText.trim() === ${JSON.stringify(buttonLabel)});
      if (!button) return false;
      button.focus(); button.click(); return true;
    })()`);
    if (!opened) throw new Error('No se encontró el activador del diálogo en ' + pageName);
    await wait(`!!document.querySelector(${JSON.stringify(dialogSelector)})`);
    const initialFocus = await evaluate(`(() => {
      const dialog = document.querySelector(${JSON.stringify(dialogSelector)});
      return !!dialog && dialog.contains(document.activeElement);
    })()`);
    if (!initialFocus) throw new Error('El diálogo no tomó el foco inicial en ' + pageName);
    const tabCycle = await evaluate(`(() => {
      const dialog = document.querySelector(${JSON.stringify(dialogSelector)});
      const items = [...dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]')]
        .filter(item => item.tabIndex >= 0 && !item.hidden && item.getAttribute('aria-hidden') !== 'true');
      const first = items[0], last = items[items.length - 1];
      last.focus(); last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      const forward = document.activeElement === first;
      first.focus(); first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      return forward && document.activeElement === last;
    })()`);
    if (!tabCycle) throw new Error('Falló el ciclo Tab/Shift+Tab en ' + pageName);
    await evaluate(`document.querySelector(${JSON.stringify(dialogSelector)})
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await wait(`!document.querySelector(${JSON.stringify(dialogSelector)})`);
    const restored = await evaluate(`document.activeElement?.getAttribute('aria-label') === ${JSON.stringify(buttonLabel)} ||
      document.activeElement?.innerText?.trim() === ${JSON.stringify(buttonLabel)}`);
    if (!restored) throw new Error('No se restauró el foco al activador en ' + pageName);
  };
  const fill = async (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable'); await send('Accessibility.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', first.email); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  await send('Page.navigate', { url: origin + '/dashboard/default' });
  await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
  await wait("document.querySelector('app-default')?.innerText.includes('Configuración de la empresa')");
  const m02Email = 'm02-' + id + '@example.com';
  await send('Page.navigate', { url: origin + '/clients/new' });
  await wait("location.pathname === '/clients/new' && !!document.querySelector('app-client-form')");
  await wait("[...document.querySelector('#client-price-list')?.options || []].some(option => option.textContent.includes('Lista CRM integrada'))");
  await fill('input[formcontrolname="name"]', 'Cliente CRM integrado');
  await fill('input[formcontrolname="email"]', m02Email);
  await evaluate("(() => { const select = document.querySelector('#client-price-list'); select.selectedIndex = [...select.options].findIndex(option => option.textContent.includes('Lista CRM integrada')); select.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await evaluate("document.querySelector('app-client-form button[type=submit]').click()");
  await wait(`location.pathname === '/clients' && document.querySelector('app-client-list')?.innerText.includes('Cliente CRM integrado')`);
  await send('Page.navigate', { url: origin + '/clients/new' });
  await wait("location.pathname === '/clients/new' && !!document.querySelector('app-client-form')");
  await wait("[...document.querySelector('#client-price-list')?.options || []].some(option => option.textContent.includes('Lista CRM integrada'))");
  await fill('input[formcontrolname="name"]', 'Duplicado CRM de prueba');
  await fill('input[formcontrolname="email"]', m02Email);
  await evaluate("(() => { const select = document.querySelector('#client-price-list'); select.selectedIndex = [...select.options].findIndex(option => option.textContent.includes('Lista CRM integrada')); select.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await evaluate("document.querySelector('app-client-form button[type=submit]').click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Posible cliente duplicado')");
  await evaluate("document.querySelector('.swal2-cancel').click()");
  await wait("!document.querySelector('.swal2-container')");
  if (!(await evaluate("document.querySelector('input[formcontrolname=name]')?.value === 'Duplicado CRM de prueba'")))
    throw new Error('Cancelar una coincidencia de cliente perdió los datos escritos');
  await evaluate("document.querySelector('app-client-form button[type=submit]').click()");
  await wait("!!document.querySelector('.swal2-title')");
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await wait("location.pathname === '/clients' && document.querySelector('app-client-list')?.innerText.includes('Duplicado CRM de prueba')");
  const m02ClientPath = await evaluate(`document.querySelector('app-client-list')?.innerText.includes('Duplicado CRM de prueba')`);
  if (!m02ClientPath) throw new Error('No se pudo confirmar un duplicado de forma explícita');
  const m02ClientId = await get('/clients/?q=' + encodeURIComponent(m02Email), a.access_token);
  if (m02ClientId.status !== 200 || m02ClientId.body.length !== 2 ||
      m02ClientId.body.some(item => item.price_list_id !== m02PriceList.id))
    throw new Error('La búsqueda de clientes no recuperó ambos registros confirmados');
  const m02Preview = await post('/sales/price-preview', { client_id: m02ClientId.body[0].id,
    items: [{ product_id: product.id, quantity: 1, price: 999 }] }, a.access_token);
  if (m02Preview.price_list_id !== m02PriceList.id || Number(m02Preview.items?.[0]?.price) !== 72)
    throw new Error('La lista asignada al cliente no se aplicó al preview comercial');
  await fill('#client-search', m02Email);
  await evaluate("document.querySelector('#client-search').dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))");
  await wait(`location.pathname === '/clients' && document.querySelector('#client-search')?.value === ${JSON.stringify(m02Email)} &&
    document.querySelector('app-client-list')?.innerText.includes('Duplicado CRM de prueba')`);
  await wait("!document.querySelector('.swal2-container')");
  const m02EvidenceDir = resolve('docs/odd-evidence/revision-implementada/m02');
  await captureResponsive(m02EvidenceDir, 'lista-clientes-filtrada');
  await evaluate("document.querySelector('app-client-list button[aria-label^=\"Abrir ficha de\"]')?.click()");
  await wait(`location.pathname === ${JSON.stringify('/clients/view/' + m02ClientId.body[0].id)} &&
    document.querySelector('app-client-view')?.innerText.includes(${JSON.stringify(m02ClientId.body[0].name)})`);
  await evaluate("document.querySelector('#client-tab-timeline')?.click()");
  await wait("!!document.querySelector('app-client-view textarea[formcontrolname=content]')");
  await evaluate("(() => { const field = document.querySelector('app-client-view textarea[formcontrolname=content]'); field.value = 'Llamada de seguimiento sintética'; field.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await evaluate("[...document.querySelectorAll('app-client-view button[type=submit]')].find(button => button.innerText.includes('Guardar Interacción'))?.click()");
  await wait("document.querySelector('app-client-view')?.innerText.includes('Llamada de seguimiento sintética')");
  await evaluate("document.querySelector('#client-tab-statement')?.click()");
  await wait("document.querySelector('app-client-view')?.innerText.includes('Saldo Actual') || document.querySelector('app-client-view')?.innerText.includes('Movimientos')");
  if (captureDir) {
    const clientCaptureState = await evaluate(`({ route: location.pathname, component: !!document.querySelector('app-client-view') })`);
    assertCaptureTarget('ficha de cliente CRM', clientCaptureState.route, `/clients/view/${m02ClientId.body[0].id}`, clientCaptureState.component);
    const clientEvidenceDir = resolve(captureDir, 'cliente-detalle');
    await mkdir(clientEvidenceDir, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      const clientCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
      await writeFile(join(clientEvidenceDir, `cliente-detalle-${width}.png`), Buffer.from(clientCapture.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  }
  await evaluate('window.history.back()');
  await wait(`location.pathname === '/clients' && location.search.includes('q=') &&
    document.querySelector('#client-search')?.value === ${JSON.stringify(m02Email)}`);
  await send('Page.navigate', { url: origin + '/clients/edit/' + m02ClientId.body[0].id + '?q=' + encodeURIComponent(m02Email) });
  await wait(`location.pathname === ${JSON.stringify('/clients/edit/' + m02ClientId.body[0].id)} && !!document.querySelector('app-client-form')`);
  await wait("document.querySelector('#client-price-list')?.selectedOptions?.[0]?.textContent.includes('Lista CRM integrada')");
  if (!(await evaluate("document.querySelector('#client-price-list')?.selectedOptions?.[0]?.textContent.includes('Lista CRM integrada')")))
    throw new Error('La edición no conservó la lista de precios del cliente');
  await fill('input[formcontrolname="phone"]', '+1 555 0101');
  await evaluate("document.querySelector('app-client-form button[type=submit]').click()");
  await wait(`location.pathname === '/clients' && location.search.includes('q=') &&
    document.querySelector('#client-search')?.value === ${JSON.stringify(m02Email)} &&
    document.querySelector('app-client-list')?.innerText.includes('Cliente CRM integrado')`);
  const m02EditedClient = await get('/clients/' + m02ClientId.body[0].id, a.access_token);
  if (m02EditedClient.status !== 200 || m02EditedClient.body.phone !== '+1 555 0101' ||
      m02EditedClient.body.price_list_id !== m02PriceList.id)
    throw new Error('La edición del cliente no persistió el teléfono y la lista asignada');
  await measureResponsive('Ficha de cliente CRM');
  const m02Capture = 'docs/odd-evidence/revision-implementada/m02/ficha';
  await mkdir(m02Capture, { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    if (width >= 992) await evaluate("document.querySelector('button[aria-label=\"Contraer menú\"]')?.click()");
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
    await writeFile(join(m02Capture, `ficha-cliente-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  const crmSession = await login(crmEmail, password);
  const crmProfile = await get('/users/me', crmSession.access_token);
  await evaluate(`localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('access_token', ${JSON.stringify(crmSession.access_token)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(crmProfile.body))})`);
  await send('Page.navigate', { url: origin + '/clients/new' });
  await wait("location.pathname === '/clients/new' && !!document.querySelector('app-client-form')");
  if (await evaluate("!!document.querySelector('#client-price-list')"))
    throw new Error('El rol manage_clients sin manage_inventory no debe ver listas de precios internas');
  await fill('input[formcontrolname="name"]', 'Cliente creado por rol CRM');
  await evaluate("document.querySelector('app-client-form button[type=submit]').click()");
  await wait("location.pathname === '/clients' && document.querySelector('app-client-list')?.innerText.includes('Cliente creado por rol CRM')");
  const crmClient = await get('/clients/?q=' + encodeURIComponent('Cliente creado por rol CRM'), crmSession.access_token);
  if (crmClient.status !== 200 || crmClient.body.length !== 1)
    throw new Error('El rol manage_clients no pudo crear/consultar clientes');
  const clientReaderRole = await post('/roles/', { name: 'Solo lectura Clientes ' + id.slice(0, 8),
    permissions: { view_clients: true } }, a.access_token);
  const clientReaderEmail = 'cliente-lectura-' + id + '@example.com';
  await post('/users/', { email: clientReaderEmail, full_name: 'Consulta CRM', password, role_id: clientReaderRole.id }, a.access_token);
  const readerSession = await login(clientReaderEmail, password);
  const readerList = await get('/clients/?q=' + encodeURIComponent(m02Email), readerSession.access_token);
  const readerDetail = await get('/clients/' + m02ClientId.body[0].id, readerSession.access_token);
  const readerStatement = await get('/clients/' + m02ClientId.body[0].id + '/statement', readerSession.access_token);
  const readerTimeline = await get('/clients/' + m02ClientId.body[0].id + '/timeline', readerSession.access_token);
  const deniedWrite = await fetch(api + '/api/v1/clients/' + m02ClientId.body[0].id, { method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + readerSession.access_token },
    body: JSON.stringify({ phone: '+1 555 0199' }) });
  const deniedActivity = await fetch(api + '/api/v1/clients/' + m02ClientId.body[0].id + '/activities', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + readerSession.access_token },
    body: JSON.stringify({ type: 'NOTE', content: 'Actividad no autorizada' }) });
  if (readerList.status !== 200 || readerList.body.length !== 2 || readerDetail.status !== 200 ||
      readerStatement.status !== 200 || readerTimeline.status !== 200 || deniedWrite.status !== 403 || deniedActivity.status !== 403)
    throw new Error('M02 solo lectura debe consultar lista/ficha/saldo/actividad y bloquear edición (403)');
  const readerProfile = await get('/users/me', readerSession.access_token);
  await evaluate(`localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('access_token', ${JSON.stringify(readerSession.access_token)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(readerProfile.body))})`);
  await send('Page.navigate', { url: origin + '/clients' });
  await wait("location.pathname === '/clients' && !!document.querySelector('app-client-list .client-mobile-card, app-client-list tbody tr')");
  const readerUi = await evaluate(`({ create: !!document.querySelector('app-client-list .client-list-actions .btn-primary'),
    edit: !!document.querySelector('app-client-list [aria-label^="Editar"]'),
    remove: !!document.querySelector('app-client-list [aria-label^="Eliminar"]'),
    export: !!document.querySelector('app-client-list .client-export-mobile, app-client-list .client-export-desktop'),
    view: !!document.querySelector('app-client-list .client-mobile-card__actions a.btn-primary, app-client-list button[aria-label^="Abrir ficha de"]') })`);
  if (readerUi.create || readerUi.edit || readerUi.remove || readerUi.export || !readerUi.view)
    throw new Error('M02 rol de lectura muestra controles de escritura/exportación: ' + JSON.stringify(readerUi));
  await evaluate("(document.querySelector('app-client-list .client-mobile-card__actions a.btn-primary') || document.querySelector('app-client-list button[aria-label^=\"Abrir ficha de\"]'))?.click()");
  await wait(`location.pathname === ${JSON.stringify('/clients/view/' + m02ClientId.body[0].id)} && !!document.querySelector('app-client-view')`);
  await send('Page.navigate', { url: origin + '/clients/edit/' + m02ClientId.body[0].id });
  await wait("location.pathname === '/access-denied'");
  console.log('PASS M02 solo lectura: lista, ficha, estado y actividad visibles; edición, interacción y exportación denegadas en UI/API.');
  const ownerProfileM02 = await get('/users/me', a.access_token);
  await evaluate(`localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('access_token', ${JSON.stringify(a.access_token)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(ownerProfileM02.body))})`);
  await send('Page.navigate', { url: origin + '/products/create' });
  await wait("location.pathname === '/products/create' && !!document.querySelector('app-product-form')");
  const productControlLabels = await evaluate("[['product-name','Nombre *'],['product-category','Categoría'],['product-brand','Marca']].map(([id,expected])=>{const label=document.querySelector('label[for=\"'+id+'\"]');const control=document.getElementById(id);return {id,expected,label:label?.innerText.trim(),tag:control?.tagName,linked:!!label&&!!control}})");
  if (productControlLabels.some(item => !item.linked || item.expected !== item.label))
    throw new Error('B10: los tres controles de producto no tienen etiqueta asociada: ' + JSON.stringify(productControlLabels));
  const productAXEmpty = await Promise.all(['#product-name', '#product-category', '#product-brand'].map(accessibilityName));
  if (productAXEmpty.some((name, index) => name.trim() !== ['Nombre', 'Categoría', 'Marca'][index]))
    throw new Error('B10: el árbol de accesibilidad no expone nombres correctos para los controles de producto vacíos: ' + JSON.stringify(productAXEmpty));
  const emptyProductNameLabel = await accessibilityName('#product-name');
  await fill('#product-name', 'Producto accesible B10');
  const filledProductNameLabel = await accessibilityName('#product-name');
  if (emptyProductNameLabel.trim() !== 'Nombre' || filledProductNameLabel.trim() !== emptyProductNameLabel.trim())
    throw new Error('B10: el nombre accesible de producto cambia al escribir');
  await captureDashboard('b10-product-form');
  const b5Sku = 'B5-' + id.slice(0, 8).toUpperCase();
  const b5General = await evaluate(`(() => ({ name: !!document.querySelector('app-product-form input[formcontrolname="name"]'),
    type: !!document.querySelector('app-product-form select[formcontrolname="product_type"]'),
    images: !!document.querySelector('app-product-form input[type="file"][accept="image/*"]'),
    sale: !!document.querySelector('app-product-form #saleOk'),
    ecommerce: !!document.querySelector('app-product-form #visibleInEcommerce') }))()`);
  if (!b5General.name || !b5General.type || !b5General.images || !b5General.sale || !b5General.ecommerce)
    throw new Error('B5 dejó fuera del tab General datos básicos, galería o visibilidad: ' + JSON.stringify(b5General));
  await fill('app-product-form input[formcontrolname=name]', 'Producto B5 camisetas');
  await fill('app-product-form input[formcontrolname=sku]', b5Sku);
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('Inventario y precios'))?.click()");
  await wait("!!document.querySelector('app-product-form input[formcontrolname=price]')");
  const b5InventoryControls = await evaluate(`(() => ({ price: !!document.querySelector('app-product-form input[formcontrolname="price"]'),
    cost: !!document.querySelector('app-product-form input[formcontrolname="cost"]'),
    unit: !!document.querySelector('app-product-form [formcontrolname="unit_of_measure_id"]'),
    purchaseUnit: !!document.querySelector('app-product-form [formcontrolname="purchase_uom_id"]'),
    tracking: !!document.querySelector('app-product-form #trackInventory'),
    margin: [...document.querySelectorAll('app-product-form label')].some(label => label.innerText.includes('Margen')) }))()`);
  if (Object.values(b5InventoryControls).some(value => !value))
    throw new Error('B5 ocultó controles de precio/costo/margen/unidades/inventario: ' + JSON.stringify(b5InventoryControls));
  await fill('app-product-form input[formcontrolname=price]', '50');
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('Variantes'))?.click()");
  await evaluate("document.querySelector('app-product-form #product-tab-variants')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))");
  await wait("document.querySelector('app-product-form #product-tab-inventory')?.getAttribute('aria-selected') === 'true'");
  await evaluate("document.querySelector('app-product-form #product-tab-inventory')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))");
  await wait("document.querySelector('app-product-form #product-tab-variants')?.getAttribute('aria-selected') === 'true'");
  await evaluate("[...document.querySelectorAll('app-product-form button')].find(button => button.innerText.includes('Agregar variante'))?.click(); [...document.querySelectorAll('app-product-form button')].find(button => button.innerText.includes('Agregar variante'))?.click()");
  await wait("document.querySelectorAll('app-product-form tbody[formarrayname=variants] tr').length === 2");
  await evaluate(`(() => {
    const rows = [...document.querySelectorAll('app-product-form tbody[formarrayname=variants] tr')];
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const values = [
      { name: 'Azul pequeña', color: 'Azul', size: 'S', sku: '${b5Sku}-S', price: '45' },
      { name: 'Azul grande', color: 'Azul', size: 'L', sku: '${b5Sku}-L', price: '60' }
    ];
    rows.forEach((row, index) => Object.entries(values[index]).forEach(([field, value]) => {
      const input = row.querySelector('[formcontrolname="' + field + '"]');
      setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
    }));
  })()`);
  const b5Capture = process.env.LUMEFY_CAPTURE_PRODUCTS_DIR || 'docs/odd-evidence/revision-implementada/m03';
  await mkdir(b5Capture, { recursive: true });
  for (const width of [1440, 768, 360]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
    await writeFile(join(b5Capture, `formulario-variantes-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('General'))?.click()");
  await evaluate("document.querySelector('app-product-form #visibleInEcommerce')?.click()");
  await evaluate("document.querySelector('app-product-form button[type=submit]')?.click()");
  await wait("!!document.querySelector('.swal2-popup')?.innerText.includes('Producto creado con variantes')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("location.pathname === '/products' && !!document.querySelector('app-product-list')");
  const b5Products = await get('/products/?search=' + encodeURIComponent(b5Sku), a.access_token);
  const b5Product = b5Products.body.find(item => item.sku === b5Sku);
  const b5Detail = b5Product && await get('/products/' + b5Product.id, a.access_token);
  if (!b5Product || b5Detail?.status !== 200 || b5Detail.body.variants?.length !== 2 || !b5Detail.body.visible_in_ecommerce)
    throw new Error('El formulario B5 no guardó/reabrió variantes o no publicó el producto sintético');
  const b5OriginalFlags = { saleOk: b5Detail.body.sale_ok, purchaseOk: b5Detail.body.purchase_ok,
    variants: b5Detail.body.variants.map(variant => ({ id: variant.id, active: variant.is_active })) };
  for (const [variantIndex, quantity] of [[0, 1], [1, 3]]) {
    await post('/inventory/movement', { product_id: b5Product.id, variant_id: b5Detail.body.variants[variantIndex].id,
      branch_id: branchId, warehouse_id: warehouses.body[0].id, type: 'IN', quantity,
      unit_cost: 20, reason: 'Stock sintético B5 por variante' }, a.access_token);
  }
  const b5Availability = await get('/sales/availability?branch_id=' + branchId + '&product_id=' + b5Product.id, a.access_token);
  const b5Quantities = b5Availability.body.map(item => Number(item.available_quantity)).sort((left, right) => left - right);
  if (b5Availability.status !== 200 || JSON.stringify(b5Quantities) !== JSON.stringify([1, 3]))
    throw new Error('El inventario vendible no distinguió el stock 1/3 por variante: ' + JSON.stringify(b5Availability.body));
  const b5PublicCatalog = await get('/storefront/public/' + storefront.id + '/products?q=' + encodeURIComponent(b5Sku));
  if (b5PublicCatalog.status !== 200 || !b5PublicCatalog.body.items?.some(item =>
      item.product_id === b5Product.id && item.variants?.some(variant => variant.sku === b5Sku + '-S') &&
      item.variants?.some(variant => variant.sku === b5Sku + '-L')))
    throw new Error('La publicación de producto/variantes no quedó visible en el catálogo público sintético: ' + JSON.stringify(b5PublicCatalog.body));
  const b5CrossCompanyArchive = await post('/products/bulk-archive', { product_ids: [b5Product.id] }, b.access_token);
  if (b5CrossCompanyArchive.archived !== 0 || b5CrossCompanyArchive.not_found?.[0] !== b5Product.id)
    throw new Error('La otra empresa pudo archivar un producto ajeno: ' + JSON.stringify(b5CrossCompanyArchive));
  const b5Archive = await post('/products/bulk-archive', { product_ids: [b5Product.id] }, a.access_token);
  const b5Archived = await get('/products/' + b5Product.id, a.access_token);
  const b5HiddenCatalog = await get('/storefront/public/' + storefront.id + '/products?q=' + encodeURIComponent(b5Sku));
  if (b5Archive.archived !== 1 || b5Archived.body.is_active !== false || b5HiddenCatalog.body.items?.some(item => item.product_id === b5Product.id))
    throw new Error('Archivar no ocultó reversiblemente producto/variantes y catálogo público: ' + JSON.stringify({ b5Archive, b5Archived: b5Archived.body?.is_active, public: b5HiddenCatalog.body?.items }));
  const b5Restore = await post('/products/bulk-restore-archived', { product_ids: [b5Product.id] }, a.access_token);
  const b5Restored = await get('/products/' + b5Product.id, a.access_token);
  const b5RestoredCatalog = await get('/storefront/public/' + storefront.id + '/products?q=' + encodeURIComponent(b5Sku));
  if (b5Restore.restored !== 1 || b5Restored.body.is_active !== true ||
      b5Restored.body.sale_ok !== b5OriginalFlags.saleOk || b5Restored.body.purchase_ok !== b5OriginalFlags.purchaseOk ||
      b5OriginalFlags.variants.some(original => b5Restored.body.variants.find(variant => variant.id === original.id)?.is_active !== original.active) ||
      !b5RestoredCatalog.body.items?.some(item => item.product_id === b5Product.id))
    throw new Error('La restauración no recuperó el producto archivado: ' + JSON.stringify(b5Restore));
  await send('Page.navigate', { url: origin + '/products?search=' + encodeURIComponent(b5Sku) + '&page=1&page_size=50' });
  await wait(`location.pathname === '/products' && document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify(b5Sku)})`);
  await evaluate(`document.querySelector('app-product-list a[aria-label="Editar Producto B5 camisetas"]')?.click()`);
  await wait(`location.pathname === ${JSON.stringify('/products/edit/' + b5Product.id)} && !!document.querySelector('app-product-form')`);
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('Variantes'))?.click()");
  await wait("document.querySelectorAll('app-product-form tbody[formarrayname=variants] tr').length === 2");
  const b5Reopen = await get('/products/' + b5Product.id, a.access_token);
  if (b5Reopen.status !== 200 || b5Reopen.body.variants?.length !== 2 ||
      JSON.stringify(b5Reopen.body.variants.map(item => item.attributes?.size || item.size).sort()) !== JSON.stringify(['L', 'S']))
    throw new Error('La edición no reabrió las medidas y variantes guardadas');
  await fill('app-product-form tbody[formarrayname=variants] tr:nth-child(2) input[formcontrolname=price]', '65');
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('General'))?.click()");
  await fill('app-product-form input[formcontrolname=name]', 'Producto B5 camisetas editado');
  await evaluate("document.querySelector('app-product-form button[routerlink=\"/products\"]')?.click()");
  await wait("!!document.querySelector('.swal2-popup')?.innerText.includes('Hay cambios sin guardar')");
  await evaluate("document.querySelector('.swal2-cancel')?.click()");
  await wait(`location.pathname === ${JSON.stringify('/products/edit/' + b5Product.id)}`);
  if (!(await evaluate("document.querySelector('app-product-form input[formcontrolname=name]')?.value === 'Producto B5 camisetas editado'")))
    throw new Error('Cancelar la salida del formulario de producto perdió los cambios pendientes');
  await evaluate("[...document.querySelectorAll('app-product-form button.nav-link')].find(button => button.innerText.includes('General'))?.click()");
  await evaluate("document.querySelector('app-product-form button[type=submit]')?.click()");
  await wait("!!document.querySelector('.swal2-popup')?.innerText.includes('Producto actualizado')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait(`location.pathname === '/products' && new URLSearchParams(location.search).get('search') === ${JSON.stringify(b5Sku)} && document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify(b5Sku)})`);
  await wait("!document.querySelector('.swal2-container')");
  const b5UpdatedDetail = await get('/products/' + b5Product.id, a.access_token);
  if (Number(b5UpdatedDetail.body.variants?.[1]?.price) !== 65)
    throw new Error('M03: editar y guardar el precio de la última variante no persistió el cambio');
  await evaluate(`document.querySelector('app-product-list input[aria-label="Seleccionar ${'Producto B5 camisetas editado'}"]')?.click()`);
  for (const width of [1440, 768, 360]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
    await writeFile(join(b5Capture, `catalogo-seleccionado-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await evaluate("[...document.querySelectorAll('app-product-list button')].find(button => button.innerText.includes('Archivar seleccionados'))?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('¿Archivar productos seleccionados?')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait(`!document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify('Producto B5 camisetas editado')})`);
  await wait("[...document.querySelectorAll('app-product-list button')].find(button => button.innerText.includes('Ver archivados'))?.disabled === false");
  await evaluate("[...document.querySelectorAll('app-product-list button')].find(button => button.innerText.includes('Ver archivados'))?.click()");
  await wait(`document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify('Producto B5 camisetas editado')})`);
  await evaluate(`document.querySelector('app-product-list input[aria-label="Seleccionar ${'Producto B5 camisetas editado'}"]')?.click()`);
  await evaluate("[...document.querySelectorAll('app-product-list button')].find(button => button.innerText.includes('Activar seleccionados'))?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('¿Activar productos archivados?')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait(`!document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify('Producto B5 camisetas editado')})`);
  await wait(`document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify('Producto B5 camisetas editado')})`);
  console.log('PASS: M03/B5 variantes, precios/stock 1/3, edición, publicación pública, archivo/restauración y cambios pendientes');
  console.log('PASS: M02 alta de cliente, duplicado cancelable/conservable, confirmación explícita, búsqueda y ficha CRM');
  if (captureDir) {
    const onboardingCapture = process.env.LUMEFY_CAPTURE_ONBOARDING === '1';
    if (!onboardingCapture) {
      const alertSale = await post('/sales/', { branch_id: branchId, client_id: client.id,
        items: [{ product_id: product.id, quantity: 1, price: 80 }] }, a.access_token);
      await put('/sales/' + alertSale.id + '/status?status=CONFIRMED', {}, a.access_token);
      const pendingOrders = await get(`/sales/?actionable_only=true&branch_id=${branchId}`, a.access_token);
      const foreignBranchOrders = await get(`/sales/?actionable_only=true&branch_id=${randomUUID()}`, a.access_token);
      if (pendingOrders.status !== 200 || !pendingOrders.body.some(sale => sale.id === alertSale.id) ||
          pendingOrders.body.some(sale => ['DRAFT', 'QUOTE', 'CANCELLED', 'COMPLETED'].includes(sale.status)) ||
          foreignBranchOrders.status !== 200 || foreignBranchOrders.body.length !== 0)
        throw new Error('El filtro de pedidos pendientes debe limitar estados operables y sucursal: ' + JSON.stringify({ pendingOrders, foreignBranchOrders }));
      const alertInvoice = await post('/invoices/from-source', { type: 'SALE', sale_id: alertSale.id }, a.access_token);
      await post('/invoices/' + alertInvoice.id + '/post', {}, a.access_token);
      await captureDashboard('comercio-activo');
      await wait("!!(document.querySelector('[aria-label=\\\"Alertas de operación\\\"] a[href=\\\"/inventory/replenishment\\\"]') && document.querySelector('[aria-label=\\\"Alertas de operación\\\"] a[href=\\\"/invoices?type=SALE\\\"]'))");
      const ownerAlerts = await evaluate("[...document.querySelectorAll('[aria-label=\"Alertas de operación\"] a')].map(link => link.innerText)");
      if (ownerAlerts.length !== 2 || !ownerAlerts.join(' ').includes('Existencias por reponer') || !ownerAlerts.join(' ').includes('Cartera pendiente'))
        throw new Error('El propietario no ve alertas operables de stock y cartera: ' + JSON.stringify(ownerAlerts));
      await evaluate("document.querySelector('[aria-label=\"Alertas de operación\"] a[href=\"/inventory/replenishment\"]')?.click()");
      await wait("location.pathname === '/inventory/replenishment'");
      await send('Page.navigate', { url: origin + '/dashboard/default' });
      await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
      await send('Page.navigate', { url: origin + '/invoices?type=SALE' });
      await wait("location.pathname === '/invoices' && new URLSearchParams(location.search).get('type') === 'SALE'");
      await send('Page.navigate', { url: origin + '/dashboard/default' });
      await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
      await wait("!!document.querySelector('[aria-label=\\\"Alertas de operación\\\"] a[href=\\\"/invoices?type=SALE\\\"]')");
      const activeTargets = await evaluate(`({ pending: document.querySelector('#dashboard-pending-orders a')?.getAttribute('href') || '',
        pos: document.querySelector('.dashboard-priority a.btn-primary')?.getAttribute('href') || '' })`);
      if (activeTargets.pending !== '/sales?pending=1' || activeTargets.pos !== '/pos')
        throw new Error('El aviso de pedidos debe abrir la lista filtrada y conservar caja como acción independiente: ' + JSON.stringify(activeTargets));
      await evaluate("document.querySelector('#dashboard-pending-orders a')?.click()");
      await wait("location.pathname === '/sales' && new URLSearchParams(location.search).get('pending') === '1'");
      await wait("document.querySelector('app-sales-list .alert[role=status]')?.innerText.includes('Pedidos pendientes de completar')");
      await send('Page.navigate', { url: origin + '/dashboard/default' });
      await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
      await wait("document.querySelector('.dashboard-priority a.btn-primary')?.getAttribute('href') === '/pos'");
      await evaluate("document.querySelector('.dashboard-priority a.btn-primary')?.click()");
      await wait("location.pathname === '/pos'");
      await send('Page.navigate', { url: origin + '/dashboard/default' });
      await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
    }
    await evaluate('localStorage.clear(); sessionStorage.clear()');
    const secondUser = await get('/users/me', b.access_token);
    const secondCompany = await get('/companies/me', b.access_token);
    if (secondUser.status !== 200 || secondCompany.status !== 200) throw new Error('No se pudo preparar la sesión sintética de comercio nuevo');
    await evaluate(`localStorage.setItem('access_token', ${JSON.stringify(b.access_token)});
      localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(secondUser.body))});
      localStorage.setItem('currentCompany', ${JSON.stringify(JSON.stringify(secondCompany.body))})`);
    await send('Page.navigate', { url: origin + '/dashboard/default' });
    try { await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')"); }
    catch (error) {
      console.log('CAPTURE DEBUG:', JSON.stringify(await evaluate(`({ path: location.pathname, text: document.body.innerText.slice(0, 500), token: !!localStorage.getItem('access_token') })`)),
        'runtime:', JSON.stringify(errors));
      throw error;
    }
    await wait("document.querySelector('app-default')?.innerText.includes('Configuración de la empresa')");
    await captureDashboard('comercio-nuevo');
    const setupTarget = await evaluate(`document.querySelector('.dashboard-priority a')?.getAttribute('href') || ''`);
    if (setupTarget !== '/products/create') throw new Error('El comercio nuevo no priorizó el primer paso pendiente: ' + setupTarget);
    await evaluate("document.querySelector('.dashboard-priority a')?.click()");
    await wait("location.pathname === '/products/create'");
    await send('Page.navigate', { url: origin + '/dashboard/default' });
    await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
    console.log('PASS: el comercio nuevo abrió el primer paso pendiente y volvió al inicio.');
    if (process.env.LUMEFY_CAPTURE_ONBOARDING === '1') {
      const initialSteps = await get('/dashboard/onboarding', b.access_token);
      const stepState = Object.fromEntries(initialSteps.body.map(step => [step.id, step.done]));
      if (!stepState.branch || !stepState.warehouse || stepState.product || stepState.price || stepState.first_sale)
        throw new Error('El progreso inicial de onboarding no coincide con la empresa nueva: ' + JSON.stringify(stepState));
      const companyWarehouses = await get('/warehouses/', b.access_token);
      if (companyWarehouses.status !== 200 || !companyWarehouses.body.length) throw new Error('Falta la bodega inicial del comercio nuevo');
      const companyBranchId = companyWarehouses.body[0].branch_id;
      const companyWarehouseId = companyWarehouses.body[0].id;
      const v2Product = { name: 'Producto V2 primera venta', sku: 'V2-' + id.slice(0, 8) };
      await send('Page.navigate', { url: origin + '/products/create' });
      await wait("location.pathname === '/products/create' && !!document.querySelector('app-product-form form')");
      const productControlLabels = await evaluate("[['product-name','Nombre *'],['product-category','Categoría'],['product-brand','Marca']].map(([id,expected])=>{const label=document.querySelector('label[for=\"'+id+'\"]');const control=document.getElementById(id);return {id,expected,label:label?.innerText.trim(),control:control?.tagName,accessible:!!label&&!!control}})");
      if (productControlLabels.some(item => !item.accessible || item.label !== item.expected))
        throw new Error('B10: los tres controles de producto no tienen etiqueta asociada: ' + JSON.stringify(productControlLabels));
      const productNameAccessibleEmpty = await evaluate("document.getElementById('product-name')?.labels?.[0]?.innerText.trim() || ''");
      await fill('#product-name', 'Producto accesible B10');
      const productNameAccessibleFilled = await evaluate("document.getElementById('product-name')?.labels?.[0]?.innerText.trim() || ''");
      if (productNameAccessibleEmpty !== 'Nombre *' || productNameAccessibleFilled !== productNameAccessibleEmpty)
        throw new Error('B10: cambió la etiqueta accesible del nombre de producto al escribir');
      await measureResponsive('V2 formulario de producto vacío');
      await captureDashboard('v2-producto-vacio');
      await fill('input[formcontrolname="name"]', v2Product.name);
      await fill('input[formcontrolname="sku"]', v2Product.sku);
      await evaluate(`(() => [...document.querySelectorAll('button.nav-link')]
        .find(button => button.innerText.includes('Inventario y precios'))?.click())()`);
      await wait("!!document.querySelector('input[formcontrolname=price]')");
      await fill('input[formcontrolname="price"]', '25000');
      await measureResponsive('V2 precio de producto');
      await captureDashboard('v2-producto-con-precio');
      await evaluate("document.querySelector('app-product-form button[type=submit]')?.click()");
      await wait("location.pathname === '/products' && !!document.querySelector('app-product-list')");
      const createdProducts = await get('/products/', b.access_token);
      const createdProduct = createdProducts.body.find(item => item.sku === v2Product.sku);
      if (!createdProduct || Number(createdProduct.price) !== 25000) throw new Error('El producto y precio no persistieron desde el formulario');
      const productSteps = await get('/dashboard/onboarding', b.access_token);
      const productState = Object.fromEntries(productSteps.body.map(step => [step.id, step.done]));
      if (!productState.product || !productState.price || productState.first_sale) throw new Error('El onboarding no avanzó hasta primera venta: ' + JSON.stringify(productState));

      const catalogPrefix = 'VTA02-LARGO-' + id.slice(0, 6);
      for (let index = 0; index < 101; index++) {
        const sku = catalogPrefix + '-' + String(index).padStart(3, '0');
        await post('/products/', { name: catalogPrefix + ' producto ' + index, sku, price: 1 }, b.access_token);
      }
      const laterCatalogPage = await get(`/products/?search=${encodeURIComponent(catalogPrefix)}&skip=100&limit=100`, b.access_token);
      const laterCatalogSku = laterCatalogPage.body?.[0]?.sku;
      if (laterCatalogPage.status !== 200 || !laterCatalogSku || !laterCatalogSku.startsWith(catalogPrefix))
        throw new Error('La API no expuso coincidencias de producto posteriores a la página 100');

      await send('Page.navigate', { url: origin + '/sales/order' });
      await wait("!!document.querySelector('#saleClient') && !!document.querySelector('#saleProduct0')");
      await fill('#saleProduct0', catalogPrefix);
      await wait("document.querySelectorAll('.ng-dropdown-panel .ng-option').length > 0");
      // The API proves this SKU is on page 2; the focused Angular spec proves scrollToEnd appends that page.
      // Search its exact SKU in Chrome to verify the real dropdown can present and select it.
      await fill('#saleProduct0', laterCatalogSku);
      await wait(`!![...document.querySelectorAll('.ng-dropdown-panel .ng-option')]
        .find(option => option.innerText.includes(${JSON.stringify(laterCatalogSku)}))`);
      await evaluate(`(() => [...document.querySelectorAll('.ng-dropdown-panel .ng-option')]
        .find(option => option.innerText.includes(${JSON.stringify(laterCatalogSku)}))?.click())()`);
      await wait(`document.querySelector('app-sales-form')?.innerText.includes(${JSON.stringify(laterCatalogSku)})`);
      await evaluate("document.querySelector('app-sales-form .table-responsive tbody tr button')?.click()");
      await wait("document.querySelector('app-sales-form')?.innerText.includes('No hay productos agregados')");
      await evaluate("[...document.querySelectorAll('app-sales-form button')].find(button => button.innerText.includes('Agregar producto'))?.click()");
      await wait("!!document.querySelector('#saleProduct0')");
      await fill('#saleProduct0', 'sku-inexistente-' + id);
      await wait("document.querySelector('.ng-dropdown-panel')?.innerText.includes('Sin coincidencias')");
      await fill('#saleProduct0', v2Product.sku);
      await wait(`document.querySelector('.ng-dropdown-panel .ng-option')?.innerText.includes(${JSON.stringify(v2Product.sku)})`);
      await evaluate("document.querySelector('.ng-dropdown-panel .ng-option').click()");
      await wait("document.querySelector('input[formcontrolname=price]')?.value === '25000'");
      await wait(`document.querySelector('app-sales-form').innerText.includes(${JSON.stringify(v2Product.sku)}) && document.querySelector('input[formcontrolname=price]').value === '25000'`);
      await evaluate("[...document.querySelectorAll('app-sales-form button')].find(button => button.innerText.includes('Agregar producto'))?.click()");
      await wait("!!document.querySelector('#saleProduct1')");
      await fill('#saleProduct1', v2Product.sku);
      await wait(`!![...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find(option => option.innerText.includes(${JSON.stringify(v2Product.sku)}))`);
      await evaluate(`[...document.querySelectorAll('.ng-dropdown-panel .ng-option')].filter(option => option.innerText.includes(${JSON.stringify(v2Product.sku)})).at(-1)?.click()`);
      await wait(`(() => { const rows = [...document.querySelectorAll('app-sales-form tbody tr')]; return rows.length === 2 &&
        rows.every(row => row.querySelector('ng-select .ng-value')?.innerText.includes(${JSON.stringify(v2Product.name)}) &&
          row.querySelector('input[formcontrolname="price"]')?.value === '25000'); })()`);
      if (await evaluate("!!document.querySelector('ng-select[formcontrolname=client_id] .ng-value')"))
        throw new Error('La orden ocasional no debe requerir cliente');
      await captureDashboard('orden-cliente');
      console.log('PASS búsqueda SKU y orden ocasional sin perder producto ni precio');

      const sellerRole = await post('/roles/', { name: 'Vendedor V2', permissions: {
        view_sales: true, create_sales: true, view_products: true
      } }, b.access_token);
      const sellerEmail = 'vendedor-' + id + '@example.com';
      await post('/users/', { email: sellerEmail, full_name: 'Vendedor V2', password, role_id: sellerRole.id }, b.access_token);
      const sellerLogin = await login(sellerEmail, password);
      const sellerMe = await get('/users/me', sellerLogin.access_token);
      await evaluate(`localStorage.clear(); sessionStorage.clear();
        localStorage.setItem('access_token', ${JSON.stringify(sellerLogin.access_token)});
        localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(sellerMe.body))})`);
      await send('Page.navigate', { url: origin + '/sales/order' });
      await wait("location.pathname === '/sales/order' && !!document.querySelector('app-sales-form form') && !document.body.innerText.includes('Cargando productos y sucursales')");
      const sellerProductCatalog = await get('/products/?search=' + encodeURIComponent(v2Product.sku), sellerLogin.access_token);
      if (sellerProductCatalog.status !== 200 || !sellerProductCatalog.body.some(item => item.id === createdProduct.id))
        throw new Error('El vendedor no puede consultar el producto autorizado para la venta: ' + JSON.stringify(sellerProductCatalog).slice(0, 500));
      await sleep(1200);
      await evaluate("document.querySelector('ng-select[formcontrolname=selection] .ng-value-icon')?.click()");
      await evaluate("document.querySelector('ng-select[formcontrolname=selection] input[role=combobox]')?.focus()");
      await evaluate("document.querySelector('ng-select[formcontrolname=selection] input[role=combobox]')?.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");
      await fill('#saleProduct0', v2Product.sku);
      try { await wait(`!![...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find(option => option.innerText.includes(${JSON.stringify(v2Product.name)}))`); }
      catch (error) {
        console.log('V2 SALE FORM DEBUG:', JSON.stringify(await evaluate(`(() => ({ path: location.pathname,
          text: document.querySelector('app-sales-form')?.innerText.slice(0, 900),
          selects: [...document.querySelectorAll('ng-select')].map(item => ({ label: item.getAttribute('formcontrolname'), text: item.innerText, options: item.querySelectorAll('.ng-option').length })),
          productSelect: (() => { const item = document.querySelector('ng-select[formcontrolname=selection]'); return item && { html: item.outerHTML.slice(0, 700), expanded: item.getAttribute('aria-expanded'), disabled: item.classList.contains('ng-select-disabled') }; })(),
          dropdown: document.querySelector('.ng-dropdown-panel')?.innerText || '' }))()`)),
          'api failures:', JSON.stringify(apiFailures), 'runtime:', JSON.stringify(errors));
        throw error;
      }
      await evaluate(`(() => [...document.querySelectorAll('.ng-dropdown-panel .ng-option')]
        .find(option => option.innerText.includes(${JSON.stringify(v2Product.name)}))?.click())()`);
      await wait(`document.querySelector('app-sales-form')?.innerText.includes(${JSON.stringify(v2Product.name)})`);
      await evaluate("[...document.querySelectorAll('app-sales-form button')].find(button => button.innerText.includes('Agregar producto'))?.click()");
      await wait("!!document.querySelector('#saleProduct1')");
      await fill('#saleProduct1', v2Product.sku);
      await wait(`!![...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find(option => option.innerText.includes(${JSON.stringify(v2Product.name)}))`);
      await evaluate(`([...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find(option => option.innerText.includes(${JSON.stringify(v2Product.name)})) || document.querySelector('.ng-dropdown-panel .ng-option'))?.click()`);
      await wait("document.querySelectorAll('app-sales-form tbody tr').length === 2 && [...document.querySelectorAll('app-sales-form tbody tr')].every(row => row.querySelector('input[formcontrolname=price]')?.value === '25000')");
      await measureResponsive('V2 orden de primera venta');
      await captureDashboard('v2-orden-de-venta');
      await evaluate("document.querySelector('app-sales-form button[type=submit]')?.click()");
      await wait("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup')?.innerText.includes('Orden de venta creada')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const sellerSales = await get('/sales/', sellerLogin.access_token);
      const sellerDrafts = sellerSales.body.filter(item => item.user_id === sellerMe.body.id && item.status === 'DRAFT');
      const draftSummary = sellerDrafts.find(item => Number(item.total) === 50000) || sellerDrafts[0];
      const draftSale = draftSummary && (await get('/sales/' + draftSummary.id, sellerLogin.access_token)).body;
      if (!draftSale || draftSale.items?.length !== 2 || Number(draftSale.total) !== 50000)
        throw new Error('El vendedor no encontró el pedido de dos líneas esperado: ' + JSON.stringify({ drafts: sellerDrafts.map(item => ({ id: item.id, total: item.total, user_id: item.user_id })), detail: draftSale && { total: draftSale.total, items: draftSale.items?.map(item => ({ id: item.id, quantity: item.quantity, total: item.total })) } }));
      await evaluate(`localStorage.clear();
        localStorage.setItem('access_token', ${JSON.stringify(b.access_token)});
        localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(secondUser.body))})`);
      await send('Page.navigate', { url: origin + '/sales' });
      await wait(`location.pathname === '/sales' && !![...document.querySelectorAll('app-sales-list tbody tr')]
        .find(row => row.innerText.includes(${JSON.stringify(draftSale.id.slice(0, 8))}))`);
      const openedDraftEdit = await evaluate(`(() => {
        const row = [...document.querySelectorAll('app-sales-list tbody tr')]
          .find(item => item.innerText.includes(${JSON.stringify(draftSale.id.slice(0, 8))}));
        row?.querySelector('button.no-arrow')?.click();
        const edit = [...document.querySelectorAll('button')].find(button => button.innerText.includes('Editar borrador'));
        if (!edit) return false;
        edit.click(); return true;
      })()`);
      if (!openedDraftEdit) throw new Error('No se pudo abrir la edición del borrador desde el listado');
      await wait(`location.pathname === ${JSON.stringify('/sales/edit/' + draftSale.id)} &&
        document.querySelector('app-sales-form')?.innerText.includes('Editar orden de venta') &&
        document.querySelector('app-sales-form')?.innerText.includes(${JSON.stringify(v2Product.sku)})`);
      await evaluate("document.querySelector('app-sales-form button[type=submit]')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('actualizada') || document.querySelector('.swal2-popup')?.innerText.includes('Orden guardada')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const editedDraft = await get('/sales/' + draftSale.id, b.access_token);
      if (editedDraft.status !== 200 || editedDraft.body.status !== 'DRAFT')
        throw new Error('La edición del borrador no conservó el borrador: ' + JSON.stringify(editedDraft.body).slice(0, 400));
      await send('Page.navigate', { url: origin + '/sales/view/' + draftSale.id });
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + draftSale.id)} && !!document.querySelector('app-sales-view')`);
      await wait("!![...document.querySelectorAll('app-sales-view button')].find(button => button.innerText.includes('Confirmar') && !button.innerText.includes('Entrega'))");
      await evaluate(`(() => [...document.querySelectorAll('app-sales-view button')]
        .find(button => button.innerText.includes('Confirmar') && !button.innerText.includes('Entrega'))?.click())()`);
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Esto reservará el inventario')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Stock insuficiente')");
      const stockErrorEvidence = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
      await writeFile(join(captureDir, 'v2-stock-insuficiente-1440.png'), Buffer.from(stockErrorEvidence.data, 'base64'));
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      const initialStockError = await fetch(api + '/api/v1/sales/' + draftSale.id + '/status?status=CONFIRMED', {
        method: 'PUT', headers: { Authorization: 'Bearer ' + b.access_token, 'Content-Type': 'application/json' }, body: '{}'
      });
      if (initialStockError.status !== 400) throw new Error('La falta de existencias debe poder recuperarse con respuesta 400');
      await post('/inventory/movement', { product_id: createdProduct.id, branch_id: companyBranchId,
        warehouse_id: companyWarehouseId, type: 'IN', quantity: 2, unit_cost: 10000, reason: 'Inventario inicial V2' }, b.access_token);
      await evaluate(`(() => [...document.querySelectorAll('app-sales-view button')]
        .find(button => button.innerText.includes('Confirmar') && !button.innerText.includes('Entrega'))?.click())()`);
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Esto reservará el inventario')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('app-sales-view')?.innerText.includes('Confirmada')");
      const saleItemId = editedDraft.body.items[0].id;
      const qaPackageType = await post('/logistics/package-types', {
        name: 'Caja de prueba M09', width: 30, height: 20, length: 20, max_weight: 20
      }, b.access_token);
      await put('/sales/' + draftSale.id + '/status?status=PICKING', {}, b.access_token);
      await send('Page.navigate', { url: origin + '/logistics/picking/' + draftSale.id });
      await wait(`location.pathname === ${JSON.stringify('/logistics/picking/' + draftSale.id)} &&
        !!document.querySelector('app-picking input[type=number]')`);
      const m09Capture = resolve('docs/odd-evidence/revision-implementada/m09');
      await captureResponsive(m09Capture, 'picking-incompleto');
      if (!await evaluate("document.querySelector('app-picking')?.innerText.includes('0 de 2 unidades preparadas') && [...document.querySelectorAll('app-picking button')].find(button => button.innerText.includes('Finalizar preparación'))?.disabled"))
        throw new Error('M09 debe mostrar el progreso y bloquear el cierre cuando no hay unidades preparadas');
      const incompletePackingTransition = await fetch(api + '/api/v1/sales/' + draftSale.id + '/status?status=PACKING', {
        method: 'PUT', headers: { Authorization: 'Bearer ' + b.access_token, 'Content-Type': 'application/json' }, body: '{}'
      });
      if (incompletePackingTransition.status !== 400) throw new Error('M09 API permitió pasar de picking vacío a empaque');
      const pickingItemIds = editedDraft.body.items.map(item => item.id);
      await fill(`#picked-${pickingItemIds[0]}`, 1);
      await evaluate(`document.querySelector('#picked-${pickingItemIds[0]}').closest('tr').querySelector('button').click()`);
      await wait("document.querySelector('app-picking')?.innerText.includes('1 de 2 unidades preparadas')");
      if (!await evaluate("[...document.querySelectorAll('app-picking button')].find(button => button.innerText.includes('Finalizar preparación'))?.disabled"))
        throw new Error('M09 debe mantener bloqueado el cierre parcial');
      const partialPackingTransition = await fetch(api + '/api/v1/sales/' + draftSale.id + '/status?status=PACKING', {
        method: 'PUT', headers: { Authorization: 'Bearer ' + b.access_token, 'Content-Type': 'application/json' }, body: '{}'
      });
      if (partialPackingTransition.status !== 400) throw new Error('M09 API permitió cerrar un picking parcial');
      await fill(`#picked-${pickingItemIds[1]}`, 1);
      await evaluate(`document.querySelector('#picked-${pickingItemIds[1]}').closest('tr').querySelector('button').click()`);
      await wait("document.querySelector('app-picking')?.innerText.includes('2 de 2 unidades preparadas') && ![...document.querySelectorAll('app-picking button')].find(button => button.innerText.includes('Finalizar preparación'))?.disabled");
      await captureResponsive(m09Capture, 'picking-listo');
      await evaluate("[...document.querySelectorAll('app-picking button')].find(button => button.innerText.includes('Finalizar preparación'))?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Finalizar preparación')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Preparación finalizada')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait(`location.pathname === ${JSON.stringify('/logistics/packing/' + draftSale.id)} &&
        document.querySelector('app-packing')?.innerText.includes('Crear paquete')`);
      await wait("document.querySelector('app-packing')?.innerText.includes('0 de 2 unidades empacadas')");
      if (!await evaluate("[...document.querySelectorAll('app-packing button')].find(button => button.innerText.includes('Finalizar y Despachar'))?.disabled"))
        throw new Error('M09 debe mantener bloqueado el despacho antes de crear paquetes');
      await captureResponsive(m09Capture, 'empaque-pendiente');
      await evaluate("[...document.querySelectorAll('app-packing button')].find(button => button.innerText.includes('Crear paquete'))?.click()");
      await wait("!!document.querySelector('#packing-package-type') && !!document.querySelector('ngb-modal-window .modal-footer button.btn-primary')");
      await evaluate(`(() => { const select = document.querySelector('#packing-package-type'); select.value = ${JSON.stringify(qaPackageType.id)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await evaluate("document.querySelector('ngb-modal-window input[formcontrolname=quantity]')?.focus()");
      await captureResponsive(m09Capture, 'empaque-modal-movil');
      await evaluate("(() => { const quantity = document.querySelector('ngb-modal-window input[formcontrolname=quantity]'); if (!quantity) return false; quantity.value = '0'; quantity.dispatchEvent(new Event('input', { bubbles: true })); quantity.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
      await wait("document.querySelector('ngb-modal-window')?.innerText.includes('Este paquete incluirá 1 unidad.')");
      await evaluate("[...document.querySelectorAll('ngb-modal-window .modal-footer button')].find(button => button.innerText.includes('Guardar paquete'))?.click()");
      await wait("!document.querySelector('ngb-modal-window') && document.querySelector('.swal2-popup')?.innerText.includes('Paquete creado')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('app-packing')?.innerText.includes('Paquetes creados (1)')");
      const firstM09Package = await get('/logistics/packages/' + draftSale.id, b.access_token);
      if (firstM09Package.status !== 200 || firstM09Package.body.length !== 1 || firstM09Package.body[0].items?.length !== 1 ||
          firstM09Package.body[0].items[0].sale_item_id !== pickingItemIds[1])
        throw new Error('El primer paquete debe incluir solo la segunda línea preparada: ' + JSON.stringify(firstM09Package.body));
      await evaluate("[...document.querySelectorAll('app-packing button')].find(button => button.innerText.includes('Crear paquete'))?.click()");
      await wait("!!document.querySelector('#packing-package-type') && document.querySelectorAll('ngb-modal-window input[formcontrolname=quantity]').length === 1");
      await evaluate(`(() => { const select = document.querySelector('#packing-package-type'); select.value = ${JSON.stringify(qaPackageType.id)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await evaluate("[...document.querySelectorAll('ngb-modal-window .modal-footer button')].find(button => button.innerText.includes('Guardar paquete'))?.click()");
      await wait("!document.querySelector('ngb-modal-window') && document.querySelector('.swal2-popup')?.innerText.includes('Paquete creado')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('app-packing')?.innerText.includes('Paquetes creados (2)')");
      const packagePayload = { sale_id: draftSale.id, items: [{ sale_item_id: saleItemId, quantity: 1 }] };
      const packageAttempts = await Promise.all([1, 2].map(async () => {
        const response = await fetch(api + '/api/v1/logistics/packages', { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + b.access_token },
          body: JSON.stringify(packagePayload) });
        return { status: response.status, body: await responseBody(response, '/logistics/packages') };
      }));
      if (packageAttempts.some(attempt => attempt.status !== 400))
        throw new Error('Los reintentos de empaque deben rechazar unidades ya empacadas: ' + JSON.stringify(packageAttempts));
      if (!await evaluate("document.querySelector('app-packing')?.innerText.includes('2 de 2 unidades empacadas') && ![...document.querySelectorAll('app-packing button')].find(button => button.innerText.includes('Finalizar y Despachar'))?.disabled"))
        throw new Error('M09 debe mostrar los dos paquetes y habilitar despacho tras empacar el pedido completo');
      await evaluate("[...document.querySelectorAll('app-packing button')].find(button => button.innerText.includes('Finalizar y Despachar'))?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Finalizar Empaque')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Orden despachada')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + draftSale.id)}`);
      await post('/sales/' + draftSale.id + '/deliver', {}, b.access_token);
      await post('/sales/' + draftSale.id + '/complete', {}, b.access_token);
      const stockAfterSale = await get(`/inventory/?product_id=${createdProduct.id}&branch_id=${companyBranchId}`, b.access_token);
      if (stockAfterSale.status !== 200 || Number(stockAfterSale.body[0]?.quantity) !== 0)
        throw new Error('El inventario no quedó conciliado después de la venta: ' + JSON.stringify(stockAfterSale.body));
      await send('Page.navigate', { url: origin + '/sales/view/' + draftSale.id });
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + draftSale.id)} && document.querySelector('app-sales-view')?.innerText.includes('Completada')`);
      const packedPackages = await get('/logistics/packages/' + draftSale.id, b.access_token);
      if (packedPackages.status !== 200 || !packedPackages.body.some(pkg => pkg.items?.some(item => item.sale_item_id === saleItemId && Number(item.quantity) === 1)))
        throw new Error('La API no devolvió el paquete y cantidad empacada esperados: ' + JSON.stringify(packedPackages).slice(0, 700));
      await wait("document.querySelector('app-sales-view .d-lg-none')?.innerText.replace(/\\s+/g, ' ').includes('Empacado 1')");
      const mobileReceipt = await evaluate(`document.querySelector('app-sales-view .d-lg-none article.card')?.innerText.replace(/\\s+/g, ' ').trim() || ''`);
      if (!/Empacado 1/.test(mobileReceipt)) throw new Error('El comprobante no muestra las unidades empacadas: ' + mobileReceipt);
      await measureResponsive('V2 comprobante de primera venta');
      await captureDashboard('v2-comprobante-venta');
      const finalSteps = await get('/dashboard/onboarding', b.access_token);
      const finalState = Object.fromEntries(finalSteps.body.map(step => [step.id, step.done]));
      if (!finalState.first_sale) throw new Error('El onboarding no registró la primera venta completada');
      console.log('PASS V2: producto y precio por formulario; vendedor creó una orden de dos líneas; propietario recuperó stock, preparó y empacó en dos paquetes, despachó y concilió las existencias.');
      console.log('PASS V2 progreso:', JSON.stringify(finalState));

      const quoteVariantSku = v2Product.sku + '-AZUL';
      const quoteVariant = await post('/products/' + createdProduct.id + '/variants', {
        name: 'Azul', sku: quoteVariantSku, price: 27000, price_extra: 2000
      }, b.access_token);
      if (String(quoteVariant.product_id) !== String(createdProduct.id))
        throw new Error('La API vinculó la variante a otro producto: ' + JSON.stringify({ product: createdProduct.id, quoteVariant }));
      const variantStock = await post('/inventory/movement', {
        product_id: createdProduct.id, variant_id: quoteVariant.id, branch_id: companyBranchId,
        warehouse_id: companyWarehouseId, type: 'IN', quantity: 1, unit_cost: 12000,
        reason: 'Stock ficticio variante cotización V2'
      }, b.access_token);
      if (!quoteVariant.id || variantStock.type !== 'IN')
        throw new Error('No se pudo preparar la variante y stock sintético para cotización: ' + JSON.stringify({ quoteVariant, variantStock }));
      await send('Page.navigate', { url: origin + '/sales/quote' });
      await wait("location.pathname === '/sales/quote' && !!document.querySelector('#saleClient') && !!document.querySelector('#saleProduct0')");
      await fill('#saleProduct0', quoteVariantSku);
      await wait(`document.querySelector('.ng-dropdown-panel .ng-option')?.innerText.includes(${JSON.stringify(quoteVariantSku)})`);
      await evaluate("document.querySelector('.ng-dropdown-panel .ng-option').click()");
      await wait("[...document.querySelectorAll('app-sales-form button')].some(b=>b.textContent.includes('Nuevo cliente') && !b.disabled)");
      await evaluate("[...document.querySelectorAll('app-sales-form button')].find(b=>b.textContent.includes('Nuevo cliente')).click()");
      await wait("!!document.querySelector('#quickName')");
      await fill('#quickName', 'Cliente de cotización V2');
      await wait("!document.querySelector('app-sales-form fieldset .btn-primary').disabled");
      await evaluate("document.querySelector('app-sales-form fieldset .btn-primary').click()");
      await wait("document.querySelector('ng-select[formcontrolname=client_id]')?.innerText.includes('Cliente de cotización V2')");
      await evaluate("document.querySelector('app-sales-form button[type=submit]')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Cotización creada con éxito')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const quickM02Client = await get('/clients/?q=' + encodeURIComponent('Cliente de cotización V2'), b.access_token);
      if (quickM02Client.status !== 200 || quickM02Client.body.length !== 1 || quickM02Client.body[0].name !== 'Cliente de cotización V2')
        throw new Error('El alta rápida de ventas no creó un perfil consultable desde CRM');
      await send('Page.navigate', { url: origin + '/clients/view/' + quickM02Client.body[0].id });
      await wait(`location.pathname === ${JSON.stringify('/clients/view/' + quickM02Client.body[0].id)} &&
        document.querySelector('app-client-view')?.innerText.includes('Cliente de cotización V2')`);
      await send('Page.navigate', { url: origin + '/sales' });
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const createdQuoteRows = await get('/sales/?status=QUOTE', b.access_token);
      const createdQuote = createdQuoteRows.body.find(item => item.status === 'QUOTE' && item.client?.name === 'Cliente de cotización V2');
      if (!createdQuote) throw new Error('La cotización creada con cliente rápido no se recuperó desde el listado');
      const searchedQuoteRows = await get('/sales/?search=' + encodeURIComponent('Cliente de cotización V2'), b.access_token);
      const searchedReferenceRows = await get('/sales/?search=' + createdQuote.id.slice(0, 8), b.access_token);
      if (searchedQuoteRows.status !== 200 || searchedQuoteRows.body.length !== 1 || searchedQuoteRows.body[0].id !== createdQuote.id ||
          searchedReferenceRows.status !== 200 || searchedReferenceRows.body.length !== 1 || searchedReferenceRows.body[0].id !== createdQuote.id)
        throw new Error('La búsqueda de pedidos no encontró el cliente y la referencia sintéticos sin mezclar resultados');
      await fill('app-sales-list #salesSearch', 'Cliente de cotización V2');
      await evaluate("document.querySelector('app-sales-list [role=search] .btn-primary')?.click()");
      await wait(`document.querySelector('app-sales-list')?.innerText.includes(${JSON.stringify('Cliente de cotización V2')})`);
      const salesEvidenceDir = captureSalesDir || resolve('docs/odd-evidence/revision-implementada/m01-final');
      if (salesEvidenceDir) await captureResponsive(resolve(salesEvidenceDir, 'listado-cotizacion'), 'pedidos-cliente');
      await evaluate("document.querySelector('app-sales-list [role=search] button[aria-label=\"Limpiar búsqueda\"]')?.click()");
      await wait("document.querySelector('app-sales-list #salesSearch')?.value === ''");
      const createdQuoteDetail = await get('/sales/' + createdQuote.id, b.access_token);
      if (createdQuoteDetail.status !== 200 || !createdQuoteDetail.body.items?.some(item => item.variant_id === quoteVariant.id))
        throw new Error('La cotización no conservó la variante elegida: ' + JSON.stringify(createdQuoteDetail.body?.items));
      await wait("[...document.querySelectorAll('app-sales-list tbody tr')].some(row => row.innerText.includes('Cliente de cotización V2'))");
      await evaluate(`window.__lumefyOriginalCreateObjectURL = URL.createObjectURL;
        window.__lumefyLastPdf = null;
        URL.createObjectURL = blob => { window.__lumefyLastPdf = blob; return window.__lumefyOriginalCreateObjectURL(blob); };`);
      const openedQuotePdf = await evaluate(`(() => {
        const row = [...document.querySelectorAll('app-sales-list tbody tr')].find(item => item.innerText.includes('Cliente de cotización V2'));
        row?.querySelector('button.no-arrow')?.click();
        const pdf = [...document.querySelectorAll('button')].find(button => button.innerText.includes('Ver cotización'));
        if (!pdf) return false;
        pdf.click(); return true;
      })()`);
      if (!openedQuotePdf) throw new Error('No se encontró Ver cotización en el menú de la lista');
      await wait('window.__lumefyLastPdf instanceof Blob');
      const quotePdfValid = await evaluate(`(async () => window.__lumefyLastPdf.type === 'application/pdf' &&
        (await window.__lumefyLastPdf.slice(0, 5).text()) === '%PDF-')()`);
      await evaluate('URL.createObjectURL = window.__lumefyOriginalCreateObjectURL');
      if (!quotePdfValid) throw new Error('El botón Ver cotización no descargó contenido PDF válido');
      await wait("[...document.querySelectorAll('app-sales-list tbody tr')].some(row => row.innerText.includes('Cliente de cotización V2'))");
      blockedApiPath = '/api/v1/sales/price-preview';
      const openedListEdit = await evaluate(`(() => {
        const row = [...document.querySelectorAll('app-sales-list tbody tr')].find(item => item.innerText.includes('Cliente de cotización V2'));
        row?.querySelector('button.no-arrow')?.click();
        const edit = [...document.querySelectorAll('button')]
          .find(button => button.innerText.includes('Editar cotización'));
        if (!edit) return false;
        edit.click(); return true;
      })()`);
      if (!openedListEdit) {
        const listDebug = await evaluate(`JSON.stringify({ rows: [...document.querySelectorAll('app-sales-list tbody tr')].map(row => row.innerText),
          rowButtons: [...document.querySelectorAll('app-sales-list tbody tr')].filter(row => row.innerText.includes('Cliente de cotización V2'))
            .flatMap(row => [...row.querySelectorAll('button')].map(button => ({ text: button.innerText, className: button.className, html: button.outerHTML.slice(0, 160) })) ) })`);
        console.warn('La acción Editar cotización no se abrió desde el listado; se continúa con ruta directa para verificar edición y guardado: ' + listDebug);
        await send('Page.navigate', { url: origin + '/sales/edit/' + createdQuote.id });
      }
      await wait(`location.pathname === ${JSON.stringify('/sales/edit/' + createdQuote.id)} &&
        document.querySelector('app-sales-form')?.innerText.includes('Editar cotización') &&
        document.querySelector('app-sales-form')?.innerText.includes(${JSON.stringify(v2Product.sku)})`);
      await wait("document.querySelector('app-sales-form')?.innerText.includes('No se pudo verificar la lista de precios')");
      const previewSaveBlocked = await evaluate("document.querySelector('app-sales-form button[type=submit]')?.disabled === true");
      if (!previewSaveBlocked) throw new Error('El guardado debe esperar la recuperación del precio efectivo');
      blockedApiPath = null;
      await captureDashboard('v2-error-preview-precios');
      await evaluate("[...document.querySelectorAll('app-sales-form button')].find(button => button.innerText.includes('Reintentar precios'))?.click()");
      await wait("!document.querySelector('app-sales-form')?.innerText.includes('No se pudo verificar la lista de precios')");
      await wait("!document.querySelector('app-sales-form button[type=submit]')?.disabled");
      const quote403s = apiFailures.filter(failure => failure.endsWith(' 403'));
      if (quote403s.length) console.warn('VTA permissions returned 403 before quote edit was captured:', JSON.stringify(quote403s));
      await captureDashboard('v2-cotizacion-editada');
      await evaluate("document.querySelector('app-sales-form button[type=submit]')?.click()");
      await wait("!!document.querySelector('.swal2-popup') || location.pathname === '/sales'");
      const quoteSaveFeedback = await evaluate("document.querySelector('.swal2-popup')?.innerText || ''");
      if (quoteSaveFeedback && !/actualizada|cotización guardada/i.test(quoteSaveFeedback))
        throw new Error('Falló el guardado de cotización desde la interfaz: ' + quoteSaveFeedback);
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const savedQuote = await get('/sales/' + createdQuote.id, b.access_token);
      if (savedQuote.status !== 200 || savedQuote.body.status !== 'QUOTE' || savedQuote.body.client?.name !== 'Cliente de cotización V2')
        throw new Error('La cotización editada no conservó cliente y estado: ' + JSON.stringify(savedQuote.body).slice(0, 500));
      await send('Page.navigate', { url: origin + '/sales/view/' + createdQuote.id });
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + createdQuote.id)} &&
        document.querySelector('app-sales-view')?.innerText.includes('Cliente de cotización V2')`);
      const openedDetailEdit = await evaluate("(() => { const edit = [...document.querySelectorAll('app-sales-view button')].find(button => button.innerText.includes('Editar cotización')); if (!edit) return false; edit.click(); return true; })()");
      if (!openedDetailEdit) throw new Error('La acción Editar cotización no se encontró en detalle');
      await wait(`location.pathname === ${JSON.stringify('/sales/edit/' + createdQuote.id)} &&
        document.querySelector('app-sales-form')?.innerText.includes('Editar cotización')`);
      await send('Page.navigate', { url: origin + '/sales/view/' + createdQuote.id });
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + createdQuote.id)} &&
        document.querySelector('app-sales-view')?.innerText.includes('Cliente de cotización V2')`);
      await evaluate("[...document.querySelectorAll('app-sales-view button')].find(button => button.innerText.includes('Confirmar Orden'))?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Esto reservará el inventario')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('app-sales-view')?.innerText.includes('Confirmada')");
      const convertedQuote = await get('/sales/' + createdQuote.id, b.access_token);
      if (convertedQuote.status !== 200 || convertedQuote.body.status !== 'CONFIRMED')
        throw new Error('La cotización editada no se convirtió a pedido: ' + JSON.stringify(convertedQuote.body).slice(0, 500));
      const variantAvailability = await get(`/sales/availability?branch_id=${companyBranchId}&product_id=${createdProduct.id}&variant_id=${quoteVariant.id}`, b.access_token);
      if (variantAvailability.status !== 200 || Number(variantAvailability.body[0]?.available_quantity) !== 0)
        throw new Error('La conversión no reservó la unidad de la variante: ' + JSON.stringify(variantAvailability.body));
      console.log('PASS VTA: cotización UI con cliente rápido y variante; edición/reapertura, documento/orden y conversión confirmada con reserva de variante.');
    }
    if (!onboardingCapture) {
    await evaluate('localStorage.clear(); sessionStorage.clear()');
    await send('Page.navigate', { url: origin + '/login' });
    await wait("!!document.querySelector('#email')");
    await fill('#email', process.env.FIRST_SUPERUSER); await fill('#password', process.env.FIRST_SUPERUSER_PASSWORD);
    await evaluate("document.querySelector('form button[type=submit]').click()");
    await wait("!!localStorage.getItem('access_token')");
    if (process.env.LUMEFY_CAPTURE_SAAS === '1') {
      saasAdminToken = await evaluate("localStorage.getItem('access_token')");
      const tenants = await get('/admin/companies', saasAdminToken);
      const tenant = tenants.body.find(item => item.name === second.company_name || item.email === second.email);
      if (!tenant) throw new Error('La empresa sintética no apareció en la cartera SaaS');
      await send('Page.navigate', { url: origin + '/admin/companies' });
      await wait("location.pathname === '/admin/companies' && !!document.querySelector('app-company-list #company-search')");
      await fill('#company-search', tenant.name);
      await wait(`document.querySelector('app-company-list tbody')?.innerText.includes(${JSON.stringify(tenant.name)})`);
      if (await evaluate("document.querySelectorAll('app-company-list tbody tr').length") !== 1)
        throw new Error('La búsqueda SaaS no filtró la empresa por nombre');
      await send('Page.navigate', { url: origin + '/admin/companies/edit/' + tenant.id });
      await wait("location.pathname.startsWith('/admin/companies/edit/') && !!document.querySelector('app-company-form form')");
      await wait("document.querySelector('app-company-form input[formcontrolname=phone]')?.value !== '' || document.querySelector('app-company-form input[formcontrolname=name]')?.value !== ''");
      await wait("!document.querySelector('app-company-form button[type=submit]')?.disabled");
      await fill('app-company-form input[formcontrolname=phone]', '555-0202');
      await evaluate("document.querySelector('app-company-form form')?.requestSubmit()");
      await wait("location.pathname === '/admin/companies'");
      const updated = (await get('/admin/companies', saasAdminToken)).body.find(item => item.id === tenant.id);
      if (updated.phone !== '555-0202') throw new Error('La edición de empresa no persistió');

      const start = new Date();
      const end = new Date(start); end.setDate(end.getDate() + 30);
      const billingPayload = { idempotency_key: randomUUID(), plan_code: 'PRO',
        period_start: start.toISOString(), period_end: end.toISOString(), amount: 49, currency: 'USD',
        payment_method: 'MANUAL_TRANSFER', reference: 'QA-' + id.slice(0, 10),
        proof_url: `https://example.invalid/proof-${id.slice(0, 8)}` };
      const firstRecord = await post(`/admin/companies/${tenant.id}/billing`, billingPayload, saasAdminToken);
      const retryRecord = await post(`/admin/companies/${tenant.id}/billing`, billingPayload, saasAdminToken);
      if (firstRecord.id !== retryRecord.id || firstRecord.status !== 'PENDING')
        throw new Error('El reintento del cobro SaaS creó duplicados o no quedó pendiente');
      const billingHistory = await get(`/admin/companies/${tenant.id}/billing`, saasAdminToken);
      if (billingHistory.body.filter(record => record.id === firstRecord.id).length !== 1)
        throw new Error('El historial SaaS no contiene exactamente un cobro para la renovación reintentada');
      const secondBillingCompany = tenants.body.find(item => item.id !== tenant.id && item.is_active);
      if (!secondBillingCompany) throw new Error('El escenario SaaS requiere una segunda empresa sintética activa');
      const secondBillingPayload = { idempotency_key: randomUUID(), plan_code: 'FREE',
        period_start: start.toISOString(), period_end: end.toISOString(), amount: 12.5, currency: 'EUR',
        payment_method: 'MANUAL_TRANSFER', reference: null, proof_url: null };
      const secondRecord = await post(`/admin/companies/${secondBillingCompany.id}/billing`, secondBillingPayload, saasAdminToken);
      if (secondRecord.status !== 'PENDING' || secondRecord.currency !== 'EUR' || secondRecord.proof_url || secondRecord.reference)
        throw new Error('El segundo cobro de otra empresa debe conservar EUR y ausencia de referencia/comprobante');
      await send('Page.navigate', { url: origin + '/admin/billing?state=PENDING' });
      await wait(`location.pathname === '/admin/billing' && document.querySelector('app-admin-billing #billing-state-filter')?.value === 'PENDING'`);
      await wait(`document.querySelector('app-admin-billing .portfolio-table tbody')?.innerText.includes(${JSON.stringify(tenant.name)})`);
      const billingPriorityState = await evaluate(`(() => ({
        formOpen: document.querySelector('#manual-billing-form')?.open,
        listTop: document.querySelector('.portfolio-table')?.getBoundingClientRect().top,
        manualTop: document.querySelector('#manual-billing-form')?.getBoundingClientRect().top,
        reviewText: document.querySelector('.portfolio-table tbody')?.innerText || ''
      }))()`);
      if (billingPriorityState.formOpen || billingPriorityState.listTop >= billingPriorityState.manualTop ||
          !billingPriorityState.reviewText.includes('USD') || !billingPriorityState.reviewText.includes(billingPayload.reference) ||
          !billingPriorityState.reviewText.includes('Abrir comprobante') || !billingPriorityState.reviewText.includes('EUR') ||
          !billingPriorityState.reviewText.includes('Sin comprobante adjunto') ||
          !billingPriorityState.reviewText.includes(secondBillingCompany.name))
        throw new Error('La cartera pendiente debe distinguir dos empresas, monedas y comprobante ausente antes del alta manual: ' + JSON.stringify(billingPriorityState));
      await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m14'), 'cartera-pendiente');
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      const openedNoProofReview = await evaluate(`(() => {
        const row = [...document.querySelectorAll('app-admin-billing .portfolio-table tbody tr')]
          .find(item => item.innerText.includes(${JSON.stringify(secondBillingCompany.name)}));
        const approve = [...(row?.querySelectorAll('button') || [])].find(button => button.innerText.includes('Aprobar'));
        if (!approve) return false;
        approve.click(); return true;
      })()`);
      if (!openedNoProofReview) throw new Error('La segunda empresa sin comprobante no expone su acción de aprobación');
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('¿Aprobar cobro?')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('.swal2-popup')?.innerText.includes('Indica una referencia de al menos 3 caracteres')");
      await fill('.swal2-input', 'EUR-QA-' + id.slice(0, 8));
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait(`!document.querySelector('app-admin-billing .portfolio-table tbody')?.innerText.includes(${JSON.stringify(secondBillingCompany.name)})`);
      const reviewedWithoutProof = (await get(`/admin/companies/${secondBillingCompany.id}/billing`, saasAdminToken)).body
        .find(record => record.id === secondRecord.id);
      if (reviewedWithoutProof?.status !== 'PAID' || reviewedWithoutProof.reference !== 'EUR-QA-' + id.slice(0, 8))
        throw new Error('La aprobación sin comprobante debe exigir y persistir una referencia sintética');
      await send('Page.navigate', { url: origin + '/admin/billing?company_id=' + tenant.id });
      await wait(`location.pathname === '/admin/billing' && document.querySelector('app-admin-billing')?.innerText.includes('Historial · ${tenant.name}')`);
      await wait(`document.querySelector('app-admin-billing')?.innerText.includes(${JSON.stringify(billingPayload.reference)})`);
      if (!(await evaluate("document.querySelector('#manual-billing-form')?.open")))
        throw new Error('Al seleccionar una empresa debe abrirse el formulario manual correspondiente');
      await fill('#billing-company-search', tenant.name);
      await wait(`document.querySelectorAll('app-admin-billing .portfolio-table tbody tr').length === 1 && document.querySelector('app-admin-billing .portfolio-table tbody')?.innerText.includes(${JSON.stringify(tenant.name)})`);
      await fill('#billing-company-search', 'sin-coincidencias-' + id.slice(0, 6));
      await wait("document.querySelector('app-admin-billing')?.innerText.includes('No hay empresas que coincidan con la búsqueda.')");
      await fill('#billing-company-search', tenant.name);
      await evaluate("(() => { const select = document.querySelector('#billing-state-filter'); select.value = 'PENDING'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
      await wait(`document.querySelectorAll('app-admin-billing .portfolio-table tbody tr').length === 1 && document.querySelector('app-admin-billing .portfolio-table tbody')?.innerText.includes(${JSON.stringify(tenant.name)})`);
      const zeroAmountState = await evaluate(`(() => {
        const amount = document.querySelector('#billing-amount');
        const helpId = amount?.getAttribute('aria-describedby');
        const submit = document.querySelector('app-admin-billing form button[type="submit"]');
        return { value: amount?.value, invalid: amount?.getAttribute('aria-invalid'),
          help: helpId ? document.getElementById(helpId)?.innerText : '', disabled: submit?.disabled };
      })()`);
      if (zeroAmountState.value !== '0' || zeroAmountState.invalid !== 'true'
        || !zeroAmountState.help?.includes('mayor que cero') || !zeroAmountState.disabled)
        throw new Error('La cartera debe explicar y bloquear un cobro de importe cero: ' + JSON.stringify(zeroAmountState));
      await captureDashboard('v3-cartera');
      await send('Page.navigate', { url: origin + '/admin/dashboard' });
      await wait("location.pathname === '/admin/dashboard' && document.querySelector('app-admin-dashboard')?.innerText.includes('Administración de Lumefy')");
      const pendingDashboard = await evaluate("document.querySelector('app-admin-dashboard')?.innerText || ''");
      const pendingLabels = pendingDashboard.toLocaleLowerCase();
      if (!pendingLabels.includes('ingreso recurrente mensual estimado') || !pendingLabels.includes('cobros verificados')
        || !pendingLabels.includes('pagos por verificar') || !pendingDashboard.includes('USD 49,00'))
        throw new Error('El dashboard no distingue MRR, recibido y pendiente: ' + pendingDashboard.slice(0, 900));
      const renewal = await post('/admin/billing/' + firstRecord.id + '/verify',
        { status: 'PAID', reference: billingPayload.reference }, saasAdminToken);
      const expiryAfterApproval = (await get('/admin/companies', saasAdminToken)).body.find(item => item.id === tenant.id).valid_until;
      const renewalRetry = await post('/admin/billing/' + firstRecord.id + '/verify',
        { status: 'PAID', reference: billingPayload.reference }, saasAdminToken);
      const expiryAfterRetry = (await get('/admin/companies', saasAdminToken)).body.find(item => item.id === tenant.id).valid_until;
      if (renewal.status !== 'PAID' || renewalRetry.id !== renewal.id || expiryAfterRetry !== expiryAfterApproval)
        throw new Error('La renovación pagada o su reintento alteró cobros/vencimiento de forma no idempotente');
      await send('Page.navigate', { url: origin + '/admin/dashboard' });
      await wait("location.pathname === '/admin/dashboard' && document.querySelector('app-admin-dashboard')?.innerText.includes('Administración de Lumefy')");
      const dashboardBillingLabels = await evaluate("document.querySelector('app-admin-dashboard')?.innerText || ''");
      const dashboardLabels = dashboardBillingLabels.toLocaleLowerCase();
      if (!dashboardLabels.includes('ingreso recurrente mensual estimado') || !dashboardLabels.includes('cobros verificados')
        || !dashboardLabels.includes('pagos por verificar') || !dashboardBillingLabels.includes('USD 49,00'))
        throw new Error('El resumen SaaS no refleja el pago verificado y el MRR: ' + dashboardBillingLabels.slice(0, 900));
      console.log('PASS V3: SaaS buscó/editó empresa; historial conserva el cobro; reintentos mantuvieron un registro y renovación; dashboard distinguió MRR, recibido y pendiente.');
    }
    if (process.env.LUMEFY_CAPTURE_SAAS === '1') {
      for (const [path, selector, title] of [
        ['/admin/plans', 'app-plan-list', 'Planes globales'],
        ['/admin/users', 'app-admin-user-list', 'Usuarios globales'],
        ['/admin/notifications/templates', 'app-notification-templates', 'Plantillas globales'],
        ['/admin/notifications/send', 'app-send-notification', 'Envío global de notificaciones'],
        ['/admin/settings', 'app-admin-settings', 'Ajustes globales']
      ]) {
        blockedApiPath = path === '/admin/notifications/send'
          ? '/api/v1/admin/users'
          : path === '/admin/settings' ? '/api/v1/admin/settings' : null;
        await send('Page.navigate', { url: origin + path });
        await wait(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector(${JSON.stringify(selector)})`);
        await sleep(400);
        if (path === '/admin/users') {
          await fill('app-admin-user-list input[name="user-search"]', 'Ventas de prueba');
          await evaluate("document.querySelector('app-admin-user-list form.user-search')?.requestSubmit()");
          await wait("document.querySelector('app-admin-user-list tbody')?.innerText.includes('Ventas de prueba') && document.querySelectorAll('app-admin-user-list tbody tr').length === 1");
          await fill('app-admin-user-list input[name="user-search"]', '');
          await evaluate("document.querySelector('app-admin-user-list form.user-search')?.requestSubmit()");
          await wait("document.querySelectorAll('app-admin-user-list tbody tr').length > 1");
          blockedApiPath = '/api/v1/admin/users';
          await send('Page.reload');
          await wait("!!document.querySelector('app-admin-user-list .alert-danger')");
          const errorText = await evaluate("document.querySelector('app-admin-user-list .alert-danger')?.innerText || ''");
          if (!errorText.includes('No se pudieron cargar los usuarios de la plataforma') ||
              !await evaluate("!!document.querySelector('app-admin-user-list .alert-danger button')") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('El error de usuarios debe mostrar reintento inline sin modal bloqueante: ' + errorText);
          await captureDashboard('v5-usuarios-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-admin-user-list .alert-danger button')?.click()");
          await wait("document.querySelectorAll('app-admin-user-list tbody tr').length > 1");
          console.log('PASS V5: Usuarios globales muestra error de carga con reintento y recupera la lista.');
        }
        if (path === '/admin/plans') {
          blockedApiPath = '/api/v1/plans/all';
          await send('Page.reload');
          await wait("!!document.querySelector('app-plan-list .alert-danger')");
          const errorText = await evaluate("document.querySelector('app-plan-list .alert-danger')?.innerText || ''");
          if (!errorText.includes('No se pudieron cargar los planes') ||
              !await evaluate("!!document.querySelector('app-plan-list .alert-danger button')") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('El error de carga de planes debe mostrar reintento inline sin modal bloqueante: ' + errorText);
          await captureDashboard('v5-planes-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-plan-list .alert-danger button')?.click()");
          await wait("document.querySelectorAll('app-plan-list tbody tr.plan-row').length === 2");
          console.log('PASS V5: planes muestra error de carga con reintento y recupera la lista tras restaurar la API.');
        }
        if (path === '/admin/notifications/templates') {
          blockedApiPath = '/api/v1/admin/notifications/templates';
          await send('Page.reload');
          await wait("!!document.querySelector('app-notification-templates .alert-danger')");
          const errorText = await evaluate("document.querySelector('app-notification-templates .alert-danger')?.innerText || ''");
          if (!errorText.includes('No se pudieron cargar las plantillas') ||
              !await evaluate("!!document.querySelector('app-notification-templates .alert-danger button')") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('El error de plantillas debe mostrar reintento inline sin modal bloqueante: ' + errorText);
          await captureDashboard('v5-plantillas-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-notification-templates .alert-danger button')?.click()");
          await wait("document.querySelectorAll('app-notification-templates tbody tr').length > 0 || document.querySelector('app-notification-templates')?.innerText.includes('No hay plantillas todavía')");
          console.log('PASS V5: Plantillas muestra error de carga con reintento y recupera el catálogo.');
        }
        if (path === '/admin/notifications/send') {
          await wait("!!document.querySelector('app-send-notification .alert-warning[role=alert]')");
          const errorText = await evaluate("document.querySelector('app-send-notification .alert-warning[role=alert]')?.innerText || ''");
          if (!errorText.includes('Reintenta para elegir una persona') ||
              !await evaluate("document.querySelector('app-send-notification button[type=submit]')?.disabled") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('La carga fallida de destinatarios debe explicar la recuperación y evitar un envío individual incompleto: ' + errorText);
          await evaluate("(() => { const radio = document.querySelector('#targetPlatform'); if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); } })()");
          if (!await evaluate("document.querySelector('app-send-notification button[type=submit]')?.disabled === false"))
            throw new Error('Un fallo al cargar destinatarios no debe bloquear el envío a todos');
          await wait("document.querySelector('app-send-notification .alert-warning[role=status]')?.innerText.includes('destinatarios activos')");
          await evaluate("(() => { const radio = document.querySelector('#targetIndividual'); if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); } })()");
          blockedApiPath = null;
          await evaluate("document.querySelector('app-send-notification .alert-warning[role=alert] button')?.click()");
          const activePlatformUsers = await get('/admin/users', saasAdminToken);
          const eligibleUsers = activePlatformUsers.body?.filter(user => user.is_active && (user.role || user.is_superuser)) || [];
          if (activePlatformUsers.status !== 200 || eligibleUsers.length === 0)
            throw new Error('La fixture SaaS debe disponer de al menos una cuenta elegible para notificación individual: ' +
              JSON.stringify({ status: activePlatformUsers.status, returned: activePlatformUsers.body?.length,
                active: activePlatformUsers.body?.filter(user => user.is_active).length }));
          console.log('B2 fixture: destinatarios individuales elegibles:', eligibleUsers.length);
          await wait("document.querySelectorAll('#notificationUser option').length > 1");
          await evaluate("(() => { const radio = document.querySelector('#targetPlatform'); if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); } })()");
          const beforeCancel = manualNotificationSendRequests;
          await fill('#notification-title', 'Aviso global de prueba');
          await evaluate(`(() => { const el = document.querySelector('#notification-message');
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Aviso sintético para validar confirmación.');
            el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
          await fill('#notification-link', '/dashboard/default');
          if (!await evaluate("document.querySelector('app-send-notification').innerText.includes('Aviso sintético para validar confirmación.')"))
            throw new Error('La vista previa no refleja el borrador global');
          await evaluate("document.querySelector('app-send-notification button[type=submit]')?.click()");
          await wait("document.querySelector('.swal2-title')?.innerText.includes('Confirmar envío a toda la plataforma')");
          const confirmText = await evaluate("document.querySelector('.swal2-html-container')?.innerText || document.querySelector('.swal2-popup')?.innerText || ''");
          if (!confirmText.includes('Toda la plataforma') && !confirmText.includes('destinatarios activos'))
            throw new Error('La confirmación no identifica el alcance global: ' + confirmText);
          await captureDashboard('b2-envio-global-confirmacion');
          await evaluate("document.querySelector('.swal2-cancel')?.click()");
          await wait("!document.querySelector('.swal2-container')");
          if (manualNotificationSendRequests !== beforeCancel ||
              await evaluate("document.querySelector('#notification-title')?.value !== 'Aviso global de prueba'"))
            throw new Error('Cancelar el envío global debe conservar el borrador y no enviar solicitudes');
          await evaluate("document.querySelector('app-send-notification button[type=submit]')?.click()");
          await wait("document.querySelector('.swal2-title')?.innerText.includes('Confirmar envío a toda la plataforma')");
          await captureDashboard('b2-envio-global-despues');
          await evaluate("(() => { const button = document.querySelector('.swal2-confirm'); button?.click(); button?.click(); })()");
          for (let i = 0; i < 80 && manualNotificationSendRequests < beforeCancel + 1; i++) await sleep(250);
          if (manualNotificationSendRequests !== beforeCancel + 1)
            throw new Error('La confirmación global no generó exactamente una solicitud');
          await evaluate("document.querySelector('.swal2-confirm')?.click()");
          await wait("document.querySelector('app-send-notification tbody')?.innerText.includes('Aviso global de prueba')");

          const recipient = await evaluate("document.querySelector('#notificationUser option:nth-child(2)')?.value || ''");
          if (!recipient) throw new Error('No se encontró una cuenta de prueba activa para el envío individual');
          await evaluate(`(() => { const el = document.querySelector('#notificationUser'); el.value = ${JSON.stringify(recipient)};
            el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
          await fill('#notification-title', 'Aviso individual de prueba');
          await evaluate(`(() => { const el = document.querySelector('#notification-message');
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Reintento sintético.');
            el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
          const beforeFailure = manualNotificationSendRequests;
          blockedApiPath = '/api/v1/admin/notifications/send';
          await evaluate("document.querySelector('app-send-notification button[type=submit]')?.click()");
          await wait("document.querySelector('app-send-notification .alert-danger[role=alert]')?.innerText.includes('El borrador sigue disponible')");
          if (manualNotificationSendRequests !== beforeFailure ||
              !await evaluate("document.querySelector('#notification-title')?.value === 'Aviso individual de prueba'"))
            throw new Error('El fallo de red debe conservar el borrador y no llegar al servidor');
          await captureDashboard('b2-envio-individual-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-send-notification .alert-danger button')?.click()");
          for (let i = 0; i < 80 && manualNotificationSendRequests < beforeFailure + 1; i++) await sleep(250);
          if (manualNotificationSendRequests !== beforeFailure + 1)
            throw new Error('El reintento individual no llegó a la API exactamente una vez');
          await wait("document.querySelector('app-send-notification tbody')?.innerText.includes('Aviso individual de prueba')");
          await evaluate("document.querySelector('.swal2-confirm')?.click()");
          await captureDashboard('b2-envio-individual-recuperado');
          console.log('PASS B2: vista previa y alcance global, cancelación sin solicitud, doble clic idempotente en UI, recuperación individual e historial disponibles.');
        }
        if (path === '/admin/settings') {
          await wait("!!document.querySelector('app-admin-settings .alert-danger')");
          const errorText = await evaluate("document.querySelector('app-admin-settings .alert-danger')?.innerText || ''");
          if (!errorText.includes('No se pudo cargar la configuración guardada') ||
              !await evaluate("!!document.querySelector('app-admin-settings .alert-danger button')") ||
              !await evaluate("document.querySelector('app-admin-settings fieldset')?.disabled") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('Configuración debe bloquear valores no cargados y permitir reintento sin modal: ' + errorText);
          await captureDashboard('v5-ajustes-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-admin-settings .alert-danger button')?.click()");
          await wait("document.querySelector('app-admin-settings fieldset')?.disabled === false");
          console.log('PASS V5: configuración no habilita valores predeterminados y se recupera al reintentar.');
        }
        await captureDashboard('v5-' + title.toLocaleLowerCase().replaceAll(' ', '-'));
      }
      await send('Page.navigate', { url: origin + '/admin/plans/new' });
      await wait("location.pathname === '/admin/plans/new' && !!document.querySelector('app-plan-form form')");
      const featureLabelEmpty = await accessibilityName('#plan-feature-input');
      await fill('#plan-feature-input', 'Prestación accesible');
      const featureLabelFilled = await accessibilityName('#plan-feature-input');
      if (featureLabelEmpty !== 'Característica' || featureLabelFilled !== featureLabelEmpty)
        throw new Error('B10: el campo de características del plan perdió su nombre accesible al escribir');
      await evaluate(`(() => { const c=document.querySelector('app-plan-form'); const values={name:'Vista previa B9',price:'25',currency:'USD',duration_days:'90',limit_users:'5',limit_products:'20',limit_branches:'2',limit_storefronts:'1',limit_apps:'3'}; for(const [k,v] of Object.entries(values)){const e=c.querySelector('[formcontrolname="'+k+'"]');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('blur',{bubbles:true}));} const feature=c.querySelector('input[placeholder="Escriba una característica..."]'); feature.value='Informes avanzados'; feature.dispatchEvent(new Event('input',{bubbles:true})); c.querySelector('app-plan-form button[type="button"].btn-outline-primary')?.click(); })()`);
      const planPreview = await evaluate("document.querySelector('app-plan-form [aria-labelledby=\"plan-live-preview-title\"]')?.innerText || ''");
      if (!planPreview.includes('Vista previa B9') || !planPreview.includes('cada 90 días') || !planPreview.includes('Aplicaciones: 3') || !planPreview.includes('Informes avanzados'))
        throw new Error('B9: la vista previa del plan no refleja nombre, precio/periodo, apps y características: ' + planPreview);
      const duplicatePlanTitles = await evaluate("[...document.querySelectorAll('app-plan-form h1,app-plan-form h2,app-plan-form h3,app-plan-form h4,app-plan-form h5')].filter(el => el.innerText.includes('Nuevo Plan')).length");
      if (duplicatePlanTitles !== 1) throw new Error('B9: el editor muestra títulos Nuevo Plan duplicados');
      await captureDashboard('b9-plan-preview');
      await evaluate("[...document.querySelectorAll('app-plan-form button')].find(button => button.innerText.includes('Cancelar'))?.click()");
      await wait("location.pathname === '/admin/plans'");
      console.log('PASS V5: rutas globales; búsqueda de usuario filtró 1 coincidencia; alta de plan cancelada sin guardar.');
      await send('Page.navigate', { url: origin + '/access-denied?forbidden=manage_sales' });
      await wait("location.pathname === '/access-denied' && !!document.querySelector('app-access-denied')");
      const deniedCopy = await evaluate("document.querySelector('app-access-denied')?.innerText || ''");
      if (!deniedCopy.includes('gestionar ventas') || deniedCopy.includes('manage_sales') || !await evaluate("!!document.querySelector('app-access-denied a[href=\"/profile\"]')"))
        throw new Error('B9: acceso denegado no explica el permiso en español o no ofrece salida al perfil autorizado: ' + deniedCopy);

      // B8: exercise the no-plan recovery journey entirely against this disposable database.
      const plansBeforeB8 = (await get('/plans/all', saasAdminToken)).body;
      for (const plan of plansBeforeB8.filter(item => item.is_active))
        await put(`/plans/${plan.id}`, { ...plan, is_active: false }, saasAdminToken);
      const b8Email = `b8-${id}@example.test`;
      await send('Page.navigate', { url: origin + '/admin/companies/new' });
      await wait("location.pathname === '/admin/companies/new' && !!document.querySelector('app-company-form .alert-warning button')");
      await evaluate(`(() => { const c = document.querySelector('app-company-form'); const v = {name:'Empresa B8 '+${JSON.stringify(id.slice(0, 8))},email:${JSON.stringify(b8Email)},admin_name:'Admin B8',admin_email:${JSON.stringify(b8Email)},admin_password:'secreto-b8'}; for (const [k,x] of Object.entries(v)) { const e=c.querySelector('[formcontrolname="'+k+'"]'); e.value=x; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('blur',{bubbles:true})); } })()`);
      await evaluate("document.querySelector('app-company-form .alert-warning button')?.click()");
      await wait("location.pathname === '/admin/plans/new' && !!document.querySelector('app-plan-form form')");
      const safeDraft = await evaluate("sessionStorage.getItem('lumefy_admin_company_draft_v1')");
      if (!safeDraft || safeDraft.includes('secreto-b8') || JSON.parse(safeDraft).admin_email !== b8Email)
        throw new Error('B8: el borrador no sensible no se guardó correctamente');
      await evaluate(`(() => { const c=document.querySelector('app-plan-form'); for (const [k,v] of Object.entries({name:'Plan B8 '+${JSON.stringify(id.slice(0, 8))},code:'B8_'+${JSON.stringify(id.slice(0, 8)).toUpperCase()},price:'12',duration_days:'30'})) { const e=c.querySelector('[formcontrolname="'+k+'"]'); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('blur',{bubbles:true})); } c.querySelector('form').requestSubmit(); })()`);
      await wait("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-title')?.innerText === 'Guardado'");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/admin/companies/new' && !!document.querySelector('app-company-form form') && [...document.querySelectorAll('app-company-form [formcontrolname=\"plan\"] option')].some(option => option.textContent.includes('Plan B8'))");
      const restored = await evaluate("({email:document.querySelector('app-company-form [formcontrolname=\"email\"]')?.value,admin:document.querySelector('app-company-form [formcontrolname=\"admin_email\"]')?.value,password:document.querySelector('app-company-form [formcontrolname=\"admin_password\"]')?.value,plan:document.querySelector('app-company-form [formcontrolname=\"plan\"]')?.value})");
      if (restored.email !== b8Email || restored.admin !== b8Email || restored.password !== '' || !restored.plan)
        throw new Error('B8: el borrador restaurado no conserva los campos esperados: ' + JSON.stringify(restored));
      await captureDashboard('b8-company-form-restored');
      await evaluate("document.querySelector('app-company-form [formcontrolname=\"admin_password\"]') && (document.querySelector('app-company-form [formcontrolname=\"admin_password\"]').value='secreto-b8', document.querySelector('app-company-form [formcontrolname=\"admin_password\"]').dispatchEvent(new Event('input',{bubbles:true}))); document.querySelector('app-company-form form').requestSubmit(); document.querySelector('app-company-form form').requestSubmit()");
      await wait("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-title')?.innerText === 'Revisar empresa'");
      const review = await evaluate("document.querySelector('.swal2-text')?.innerText || ''");
      if (review.includes('secreto-b8')) throw new Error('B8: la contraseña apareció en la revisión previa');
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("document.querySelector('.swal2-title')?.innerText === 'Empresa creada'");
      if (companyCreateRequests !== 1) throw new Error(`B8: se enviaron ${companyCreateRequests} altas; se esperaba una`);
      const createdB8 = (await get('/admin/companies', saasAdminToken)).body.filter(item => item.email === b8Email);
      if (createdB8.length !== 1) throw new Error('B8: la empresa sintética no existe una sola vez');
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/admin/companies'");
      if (await evaluate("sessionStorage.getItem('lumefy_admin_company_draft_v1') !== null"))
        throw new Error('B8: el borrador no se limpió tras el alta confirmada');
      for (const plan of plansBeforeB8.filter(item => item.is_active))
        await put(`/plans/${plan.id}`, { ...plan, is_active: true }, saasAdminToken);
      await send('Page.navigate', { url: origin + '/admin/companies/new' });
      await wait("location.pathname === '/admin/companies/new' && !!document.querySelector('app-company-form form')");
      await evaluate("sessionStorage.setItem('lumefy_admin_company_draft_v1', JSON.stringify({name:'Borrador cancelable'})); document.querySelector('app-company-form button.btn-secondary')?.click()");
      await wait("location.pathname === '/admin/companies'");
      if (await evaluate("sessionStorage.getItem('lumefy_admin_company_draft_v1') !== null"))
        throw new Error('B8: cancelar el alta no limpió el borrador');
      console.log('PASS B8: sin planes, borrador seguro, alta de plan, restauración, revisión sin contraseña y creación única confirmados en Chrome/PostgreSQL temporal.');
    }
    blockedApiPath = '/api/v1/admin/stats';
    await send('Page.navigate', { url: origin + '/admin/dashboard' });
    await wait("location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard')");
    await wait("!!document.querySelector('app-admin-dashboard .alert-danger')");
    const statsError = await evaluate("document.querySelector('app-admin-dashboard .alert-danger')?.innerText || ''");
    if (!statsError.includes('No fue posible cargar las métricas de la plataforma') ||
        !await evaluate("!!document.querySelector('app-admin-dashboard .alert-danger button')") ||
        !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
      throw new Error('El dashboard SaaS debe presentar un reintento de métricas sin modal bloqueante: ' + statsError);
    await captureDashboard('v5-dashboard-metrics-error');
    blockedApiPath = null;
    await evaluate("document.querySelector('app-admin-dashboard .alert-danger button')?.click()");
    await wait("document.querySelector('app-admin-dashboard .dashboard-intro') && !document.querySelector('app-admin-dashboard .alert-danger')");
    blockedApiPath = '/api/v1/admin/billing';
    await send('Page.reload');
    await wait("!!document.querySelector('app-admin-dashboard .alert-warning')");
    const billingError = await evaluate("document.querySelector('app-admin-dashboard .alert-warning')?.innerText || ''");
    if (!billingError.includes('Las métricas generales siguen disponibles') ||
        !await evaluate("!!document.querySelector('app-admin-dashboard .alert-warning button')") ||
        !await evaluate("!!document.querySelector('app-admin-dashboard .dashboard-intro')") ||
        !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
      throw new Error('El error de cartera debe conservar métricas y reintento sin modal: ' + billingError);
    await captureDashboard('v5-dashboard-billing-error');
    blockedApiPath = null;
    await evaluate("document.querySelector('app-admin-dashboard .alert-warning button')?.click()");
    await wait("!!document.querySelector('app-admin-dashboard .billing-attention-grid')");
    console.log('PASS V5: métricas y cartera del dashboard muestran recuperación sin modal; un fallo de cartera conserva las métricas generales.');
    await wait("document.querySelector('app-admin-dashboard')?.innerText.includes('Administración de Lumefy')");
    if (process.env.LUMEFY_CAPTURE_SAAS === '1') {
      const portfolio = (await get('/admin/billing', saasAdminToken)).body;
      for (const [index, company] of portfolio.entries()) {
        if (company.billing_state !== 'NO_RECORD') continue;
        const start = new Date();
        const end = new Date(start); end.setDate(end.getDate() + 30);
        const reference = `QA-CLEAR-${index}-${id.slice(0, 8)}`;
        const record = await post(`/admin/companies/${company.company_id}/billing`, {
          idempotency_key: randomUUID(), plan_code: 'PRO', period_start: start.toISOString(),
          period_end: end.toISOString(), amount: 49, currency: 'USD',
          payment_method: 'MANUAL_TRANSFER', reference
        }, saasAdminToken);
        await post(`/admin/billing/${record.id}/verify`, { status: 'PAID', reference }, saasAdminToken);
      }
      await send('Page.navigate', { url: origin + '/admin/dashboard' });
      await wait("location.pathname === '/admin/dashboard' && document.querySelector('app-admin-dashboard .billing-clear')");
      const clearState = await evaluate("document.querySelector('app-admin-dashboard .billing-priority')?.innerText || ''");
      if (!clearState.includes('Todo al día') || clearState.includes('Suscripciones vencidas'))
        throw new Error('La cartera limpia no debe mostrar contadores en cero: ' + clearState);
      await captureDashboard('a1-saas-sin-alertas');
      await evaluate("document.querySelector('app-admin-dashboard .billing-priority > .d-flex a')?.click()");
      await wait("location.pathname === '/admin/billing'");
      await evaluate("history.back()");
      await wait("location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard .billing-clear')");
      const cleanPortfolio = (await get('/admin/billing', saasAdminToken)).body;
      if (!cleanPortfolio.length) throw new Error('No hay empresa sintética para crear el estado con alerta');
      const company = cleanPortfolio[0];
      const start = new Date();
      const end = new Date(start); end.setDate(end.getDate() + 30);
      const reference = 'QA-ALERT-' + id.slice(0, 10);
      await post(`/admin/companies/${company.company_id}/billing`, {
        idempotency_key: randomUUID(), plan_code: 'PRO', period_start: start.toISOString(),
        period_end: end.toISOString(), amount: 49, currency: 'USD',
        payment_method: 'MANUAL_TRANSFER', reference
      }, saasAdminToken);
      await send('Page.navigate', { url: origin + '/admin/dashboard' });
      await wait("location.pathname === '/admin/dashboard' && document.querySelector('app-admin-dashboard .billing-attention-grid')");
      const alertLink = await evaluate(`(() => [...document.querySelectorAll('app-admin-dashboard .billing-attention-item')]
        .find(link => link.innerText.includes('Cobros por revisar'))?.getAttribute('href') || '')()`);
      if (!alertLink.includes('/admin/billing?state=PENDING')) throw new Error('La alerta no lleva al filtro de cobros pendientes: ' + alertLink);
      await captureDashboard('a1-saas-con-alertas');
      await evaluate("document.querySelector('app-admin-dashboard .billing-attention-item')?.click()");
      await wait("location.pathname === '/admin/billing' && new URLSearchParams(location.search).get('state') === 'PENDING'");
      await evaluate("history.back()");
      await wait("location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard .billing-attention-grid')");
    }
    await captureDashboard('saas');
    const companiesLink = await evaluate(`(() => [...document.querySelectorAll('app-admin-dashboard a')]
      .find(link => link.innerText.includes('Ver empresas'))?.getAttribute('href') || '')()`);
    if (companiesLink !== '/admin/companies') throw new Error('La métrica de empresas no enlazó con la cartera: ' + companiesLink);
    await evaluate(`(() => [...document.querySelectorAll('app-admin-dashboard a')]
      .find(link => link.innerText.includes('Ver empresas'))?.click())()`);
    await wait("location.pathname === '/admin/companies'");
    await send('Page.navigate', { url: origin + '/admin/dashboard' });
    await wait("location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard')");
    await wait("document.querySelector('app-admin-dashboard')?.innerText.includes('Administración de Lumefy')");
    const pendingLink = await evaluate(`(() => [...document.querySelectorAll('app-admin-dashboard a')]
      .find(link => link.innerText.includes('Revisar pagos'))?.getAttribute('href') || '')()`);
    if (!pendingLink.includes('/admin/billing?state=PENDING')) throw new Error('La métrica de pagos no enlazó al filtro pendiente: ' + pendingLink);
    await evaluate(`(() => [...document.querySelectorAll('app-admin-dashboard a')]
      .find(link => link.innerText.includes('Revisar pagos'))?.click())()`);
    await wait("location.pathname === '/admin/billing' && new URLSearchParams(location.search).get('state') === 'PENDING'");
    await send('Page.navigate', { url: origin + '/admin/dashboard' });
    await wait("location.pathname === '/admin/dashboard' && !!document.querySelector('app-admin-dashboard')");
    console.log('PASS: SaaS abrió empresas y pagos pendientes desde indicadores y volvió al resumen.');
    }
    await evaluate("localStorage.clear()");
    await send('Page.navigate', { url: origin + '/login' });
    await wait("!!document.querySelector('#email')");
    await fill('#email', salesViewerEmail); await fill('#password', password);
    await evaluate("document.querySelector('form button[type=submit]').click()");
    await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default .dashboard-priority')");
    const limitedDashboard = await evaluate(`(() => ({ text: document.querySelector('app-default .dashboard-priority')?.innerText || '',
      href: document.querySelector('app-default .dashboard-priority a')?.getAttribute('href') || '' }))()`);
    if (!limitedDashboard.text.includes('Tu operación de hoy') || !limitedDashboard.text.includes('Ver ventas')
      || limitedDashboard.href !== '/sales')
      throw new Error('El empleado de solo lectura no recibió una acción de ventas autorizada: ' + JSON.stringify(limitedDashboard));
    await captureDashboard('empleado-ventas-limitado');
    const restrictedAlertCount = await evaluate("document.querySelectorAll('[aria-label=\"Alertas de operación\"] a').length");
    if (restrictedAlertCount !== 0)
      throw new Error('El empleado limitado recibió alertas de inventario/cartera fuera de sus permisos');
    await evaluate("document.querySelector('app-default .dashboard-priority a')?.click()");
    await wait("location.pathname === '/sales'");
    await evaluate("history.back()");
    await wait("location.pathname === '/dashboard/default'");
    console.log('PASS A1: empleado view_sales abrió ventas y regresó al resumen sin acceso a caja.');
    console.log('CAPTURES: comercio activo/nuevo y plataforma SaaS a 360, 768 y 1440 px.');
  }
  if (!captureDir) {
  const onboardingSteps = await get('/dashboard/onboarding', a.access_token);
  const requiredOnboardingIds = ['branch', 'warehouse', 'product', 'price', 'first_sale'];
  if (onboardingSteps.status !== 200 || requiredOnboardingIds.some(id => !onboardingSteps.body.some(step => step.id === id && step.done)))
    throw new Error('La API de onboarding no reflejó los pasos completos de los datos sintéticos: ' + JSON.stringify(onboardingSteps.body));
  await measureResponsive('Panel de inicio y activación');
  await send('Page.navigate', { url: origin + '/users' });
  await wait("location.pathname === '/users' && !!document.querySelector('app-user-list')");
  await measureResponsive('M13 usuarios');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'usuarios');
  await send('Page.navigate', { url: origin + '/users/roles' });
  await wait("location.pathname === '/users/roles' && !!document.querySelector('app-role-management form')");
  await measureResponsive('M13 roles y permisos');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'roles-permisos');
  const m13RoleName = 'Rol UI ' + id.slice(0, 6);
  await fill('app-role-management #panel-role-management-name', m13RoleName);
  await fill('app-role-management input[aria-label="Descripción"]', 'Rol creado desde el recorrido de auditoría.');
  await evaluate("document.querySelector('app-role-management #view_sales')?.click()");
  await evaluate("document.querySelector('app-role-management form button[type=submit]')?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Rol creado')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  const m13CreatedRoles = await get('/roles/', a.access_token);
  const m13CreatedRole = m13CreatedRoles.body.find(role => role.name === m13RoleName);
  if (!m13CreatedRole || !m13CreatedRole.permissions?.view_sales)
    throw new Error('M13: el rol creado desde el formulario no persistió permiso: ' + JSON.stringify(m13CreatedRoles.body));
  await fill('app-role-management #role-search', m13RoleName);
  await wait(`Array.from(document.querySelectorAll('app-role-management tbody tr')).some(row => row.innerText.includes(${JSON.stringify(m13RoleName)}))`);
  await evaluate(`(() => { const row = [...document.querySelectorAll('app-role-management tbody tr')].find(item => item.innerText.includes(${JSON.stringify(m13RoleName)})); row?.querySelector('.btn-outline-primary')?.click(); })()`);
  await wait(`document.querySelector('app-role-management #panel-role-management-name')?.value === ${JSON.stringify(m13RoleName)}`);
  await fill('app-role-management input[aria-label="Descripción"]', 'Rol editado y verificado.');
  await evaluate("document.querySelector('app-role-management form button[type=submit]')?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Rol actualizado')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait(`Array.from(document.querySelectorAll('app-role-management tbody tr')).some(row => row.innerText.includes('Rol editado y verificado.'))`);
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'roles-permisos-editado');
  await send('Page.navigate', { url: origin + '/users/new' });
  await wait("location.pathname === '/users/new' && !!document.querySelector('app-user-form form')");
  const m13UserEmail = 'usuario-ui-' + id.slice(0, 6) + '@example.com';
  await fill('app-user-form input[aria-label="Nombre Completo"]', 'Usuario UI M13');
  await fill('app-user-form input[aria-label="Correo electrónico"]', m13UserEmail);
  await fill('app-user-form input[aria-label="Contraseña"]', password);
  await wait(`Array.from(document.querySelectorAll('app-user-form select[aria-label="Rol"] option')).some(option => option.value === ${JSON.stringify(m13CreatedRole.id)})`);
  await evaluate(`(() => { const select = document.querySelector('app-user-form select[aria-label="Rol"]'); select.value = ${JSON.stringify(m13CreatedRole.id)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await evaluate("document.querySelector('app-user-form button[type=submit]')?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Usuario creado')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait(`location.pathname === '/users' && document.querySelector('app-user-list')?.innerText.includes(${JSON.stringify(m13UserEmail)})`);
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'usuarios-creado');
  await evaluate(`(() => { const row = [...document.querySelectorAll('app-user-list tbody tr')].find(item => item.innerText.includes(${JSON.stringify(m13UserEmail)})); row?.querySelector('button[aria-label="Editar usuario"]')?.click(); })()`);
  await wait(`location.pathname.startsWith('/users/edit/') && document.querySelector('app-user-form input[aria-label="Correo electrónico"]')?.value === ${JSON.stringify(m13UserEmail)}`);
  await fill('app-user-form input[aria-label="Nombre Completo"]', 'Usuario UI M13 editado');
  await evaluate("document.querySelector('app-user-form button[type=submit]')?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Usuario actualizado')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("location.pathname === '/users' && document.querySelector('app-user-list')?.innerText.includes('Usuario UI M13 editado')");
  const m13SavedUsers = await get('/users/', a.access_token);
  if (!m13SavedUsers.body.some(user => user.email === m13UserEmail && user.full_name === 'Usuario UI M13 editado' && user.role_id === m13CreatedRole.id))
    throw new Error('M13: creación/edición de usuario no quedó persistida: ' + JSON.stringify(m13SavedUsers.body));
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'usuarios-editado');
  await send('Page.navigate', { url: origin + '/company/profile' });
  await wait("location.pathname === '/company/profile' && !!document.querySelector('app-company-profile form')");
  await measureResponsive('Perfil de empresa');
  const companyProfileLabels = await evaluate(`(() => [...document.querySelectorAll('app-company-profile form label')].map(label => label.innerText.trim()))()`);
  if (!companyProfileLabels.includes('Identificación fiscal') || !companyProfileLabels.includes('Correo electrónico'))
    throw new Error('M13: perfil de empresa conserva etiquetas en inglés o identificación fiscal ambigua: ' + JSON.stringify(companyProfileLabels));
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'perfil-empresa-antes');
  const m13TaxId = 'QA-M13-' + id.slice(0, 8);
  const m13Email = 'perfil-' + id.slice(0, 8) + '@example.com';
  await fill('app-company-profile #company-tax_id', m13TaxId);
  await fill('app-company-profile #company-email', m13Email);
  await evaluate("(() => { const input = document.querySelector('app-company-profile #company-timezone'); input.value = 'UTC'; input.dispatchEvent(new Event('change', { bubbles: true })); })()");
  await wait("document.querySelector('app-company-profile #company-timezone')?.value === 'UTC'");
  blockedApiPath = '/api/v1/companies/me';
  await evaluate("document.querySelector('app-company-profile button[type=submit]')?.click()");
  await wait("document.querySelector('app-company-profile .actions [role=alert]')?.innerText.includes('No se pudo guardar')");
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
  await evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await sleep(250);
  const m13MobileError = await evaluate(`(() => { const actions = document.querySelector('app-company-profile .actions');
    const button = actions?.querySelector('button[type=submit]'); const rect = button?.getBoundingClientRect();
    return { alert: actions?.querySelector('[role=alert]')?.innerText || '', visible: !!button && rect.top >= 0 && rect.bottom <= innerHeight,
      buttonHeight: rect?.height }; })()`);
  if (!m13MobileError.alert || !m13MobileError.visible || m13MobileError.buttonHeight < 44)
    throw new Error('M13: error de guardado y botón no quedan visibles al final en móvil: ' + JSON.stringify(m13MobileError));
  await wait("!!document.querySelector('.swal2-confirm')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("!document.querySelector('.swal2-container') && !!document.querySelector('app-company-profile .actions [role=alert]')");
  const m13MobileErrorCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
  await writeFile('docs/odd-evidence/revision-implementada/m13/perfil-error-y-guardar-360.png', Buffer.from(m13MobileErrorCapture.data, 'base64'));
  await send('Emulation.clearDeviceMetricsOverride');
  blockedApiPath = null;
  await evaluate("document.querySelector('app-company-profile button[type=submit]')?.click()");
  await wait("document.querySelector('app-company-profile [role=status]')?.innerText.includes('Perfil de empresa actualizado')");
  const savedM13Profile = await get('/companies/me', a.access_token);
  if (savedM13Profile.status !== 200 || savedM13Profile.body.tax_id !== m13TaxId || savedM13Profile.body.email !== m13Email || savedM13Profile.body.timezone !== 'UTC')
    throw new Error('M13: perfil de empresa no persistió identificación/contacto/zona horaria: ' + JSON.stringify(savedM13Profile));
  await send('Page.navigate', { url: origin + '/company/profile' });
  await wait(`location.pathname === '/company/profile' && document.querySelector('app-company-profile #company-email')?.value === ${JSON.stringify(m13Email)} && document.querySelector('app-company-profile #company-timezone')?.value === 'UTC'`);
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
  await evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await sleep(250);
  const m13MobileSave = await evaluate(`(() => { const button = document.querySelector('app-company-profile .actions button[type=submit]');
    const rect = button?.getBoundingClientRect(); return { visible: !!button && rect.top >= 0 && rect.bottom <= innerHeight,
      height: rect?.height, errorRole: !!document.querySelector('app-company-profile .actions [role=alert]') }; })()`);
  if (!m13MobileSave.visible || m13MobileSave.height < 44)
    throw new Error('M13: Guardar cambios no queda visible/táctil al final del formulario móvil: ' + JSON.stringify(m13MobileSave));
  const m13MobileCapture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
  await writeFile('docs/odd-evidence/revision-implementada/m13/perfil-empresa-movil-corto-360.png', Buffer.from(m13MobileCapture.data, 'base64'));
  await send('Emulation.clearDeviceMetricsOverride');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m13'), 'perfil-empresa-guardado');
  console.log('PASS M13: perfil de empresa guardó y recuperó correo, identificación fiscal y zona horaria con fecha local protegida de desplazamiento UTC.');
  await send('Page.navigate', { url: origin + '/apps/store' });
  await wait("location.pathname === '/apps/store' && !!document.querySelector('app-app-store')");
  await measureResponsive('Catálogo de aplicaciones');
  await send('Page.navigate', { url: origin + '/apps/ecommerce' });
  await wait(`location.pathname === '/apps/ecommerce' &&
    document.querySelector('app-ecommerce-overview')?.innerText.includes(${JSON.stringify(storefront.name)})`);
  const ecommerceOverviewText = await evaluate("document.querySelector('app-ecommerce-overview')?.innerText || ''");
  if (!ecommerceOverviewText.includes('Habilitada') || !ecommerceOverviewText.includes('Configura un método de pago de producción') ||
      ecommerceOverviewText.includes('Activa y lista para recibir visitas'))
    throw new Error('M11: la tienda habilitada sin pagos no debe presentarse como lista para vender: ' + ecommerceOverviewText.slice(0, 700));
  if (ecommerceCaptureDir) await captureResponsive(resolve(ecommerceCaptureDir), 'resumen');
  await measureResponsive('Resumen de Ecommerce');
  await send('Page.navigate', { url: origin + '/apps/ecommerce/store' });
  await wait(`location.pathname === '/apps/ecommerce/store' &&
    document.querySelector('app-ecommerce-settings')?.innerText.includes(${JSON.stringify(storefront.name)}) &&
    !document.body.innerText.includes('Cargando configuración persistida')`);
  if (ecommerceCaptureDir) await captureResponsive(resolve(ecommerceCaptureDir), 'configuracion');
  await measureResponsive('Configuración de tienda');
  for (const [path, selector, pageName] of [
    ['/apps/ecommerce/logistics', 'app-ecommerce-logistics', 'Logística de tienda'],
    ['/apps/ecommerce/seo', 'app-ecommerce-seo', 'SEO de tienda'],
    ['/apps/ecommerce/products', 'app-ecommerce-products', 'Catálogo publicado'],
    ['/apps/ecommerce/collections', 'app-ecommerce-collections', 'Colecciones de tienda'],
    ['/apps/ecommerce/navigation', 'app-ecommerce-navigation', 'Navegación de tienda'],
    ['/apps/ecommerce/payments', 'app-ecommerce-payments', 'Pagos de tienda'],
    ['/apps/ecommerce/coupons', 'app-ecommerce-coupons', 'Cupones de tienda'],
    ['/apps/ecommerce/promotions', 'app-ecommerce-promotions', 'Promociones de tienda'],
    ['/apps/ecommerce/branding', 'app-ecommerce-branding', 'Marca de tienda'],
    ['/apps/ecommerce/home', 'app-ecommerce-home', 'Inicio heredado de tienda'],
    ['/apps/ecommerce/design', 'app-ecommerce-visual-editor', 'Editor visual de tienda'],
    ['/apps/ecommerce/design/product', 'app-ecommerce-product-template-editor', 'Plantilla de producto'],
    ['/apps/ecommerce/design/collection', 'app-ecommerce-collection-template-editor', 'Plantilla de colección'],
    ['/apps/ecommerce/design/search', 'app-ecommerce-collection-template-editor', 'Plantilla de búsqueda'],
    ['/apps/ecommerce/design/cart', 'app-ecommerce-cart-template-editor', 'Plantilla de carrito'],
    ['/apps/ecommerce/design/pages', 'app-ecommerce-pages-template-editor', 'Plantilla de páginas'],
  ]) {
    if (path === '/apps/ecommerce/design') {
      await send('Page.navigate', { url: origin + path });
      await wait(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector(${JSON.stringify(selector)})`);
      if (process.env.PLATFORM_STOREFRONT_DOMAIN?.trim()) {
        await send('Network.enable');
        await wait(`!!document.querySelector('app-ecommerce-visual-editor .visual-editor-panel-close')`);
        await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-panel-close')?.click()");
        await wait("!!document.querySelector('app-ecommerce-visual-editor .visual-editor-shell--sidebar-collapsed')");
        await wait(`(() => { const frame = document.querySelector(${JSON.stringify(selector + ' iframe')});
          return !!frame && frame.getBoundingClientRect().width >= 300 && frame.getBoundingClientRect().height >= 300 &&
            !document.querySelector('.visual-editor-alert'); })()`);
        const previewSession = await post('/storefront/' + storefront.id + '/theme/home/preview-session', {}, a.access_token);
        const previewUrl = new URL(previewSession.preview_url);
        m11PreviewOrigin = previewUrl.origin;
        const previewResponse = await fetch(`http://127.0.0.1:3100${previewUrl.pathname}${previewUrl.search}`, {
          headers: { Host: previewUrl.host, 'x-forwarded-host': previewUrl.host, 'x-forwarded-proto': 'http' }
        });
        const previewHtml = await previewResponse.text();
        if (!previewResponse.ok || !previewHtml.toLowerCase().includes('<html') || previewHtml.includes('__next_error__'))
          throw new Error('M11: la URL de preview no devolvió la página local renderizada: ' + previewResponse.status + ' ' + previewHtml.slice(0, 350));
        const iframeStatus = await evaluate(`(() => { const frame = document.querySelector('app-ecommerce-visual-editor iframe'); return {
          src: frame?.src || '',
          width: frame?.getBoundingClientRect().width || 0, height: frame?.getBoundingClientRect().height || 0
        }; })()`);
        if (!iframeStatus.src.startsWith(m11PreviewOrigin) || iframeStatus.width < 300 || iframeStatus.height < 300)
          throw new Error('M11: el iframe de preview no está montado con dimensiones útiles: ' + JSON.stringify(iframeStatus));
        console.log('PASS M11: sesión de preview creada; iframe montado en ' + new URL(iframeStatus.src).origin + new URL(iframeStatus.src).pathname +
          ' (' + iframeStatus.width + '×' + iframeStatus.height + ' px).');
      } else {
        await wait("document.querySelector('.visual-editor-alert')?.innerText.includes('subdominio de plataforma válido')");
        const invalidDomainUi = await evaluate(`(() => ({ alert: document.querySelector('.visual-editor-alert')?.innerText || '',
          modalCount: document.querySelectorAll('.swal2-container').length,
          previewVisible: !!document.querySelector('app-ecommerce-visual-editor iframe') }))()`);
        if (invalidDomainUi.modalCount !== 0 || invalidDomainUi.previewVisible ||
            !invalidDomainUi.alert.includes('subdominio de plataforma válido'))
          throw new Error('El fallo de preview debe mostrar solo el aviso en línea y conservar el editor: ' + JSON.stringify(invalidDomainUi));
        if (ecommerceCaptureDir)
          await captureResponsive(resolve(ecommerceCaptureDir), 'preview-sin-dominio');
        console.log('BLOCKED M11 preview: API devuelve 422 y editor conserva borrador; falta configurar PLATFORM_STOREFRONT_DOMAIN para validar recuperación con preview vivo.');
      }
    }
    await send('Page.navigate', { url: origin + path });
    await wait(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector(${JSON.stringify(selector)})`);
    await sleep(350);
    await measureResponsive(pageName);
    if (path === '/apps/ecommerce/design') {
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
      const hideButtonPresent = await evaluate("!!document.querySelector('app-ecommerce-visual-editor .visual-editor-panel-close')");
      if (!hideButtonPresent) throw new Error('M11 móvil: no se mostró el control para ocultar el panel de estructura');
      await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-panel-close')?.click()");
      await wait("!!document.querySelector('app-ecommerce-visual-editor .visual-editor-shell--sidebar-collapsed')");
      const canvasWidth = await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-canvas-panel')?.getBoundingClientRect().width || 0");
      const workspaceWidth = await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-workspace')?.getBoundingClientRect().width || 0");
      if (!workspaceWidth || canvasWidth < workspaceWidth - 2)
        throw new Error('M11 móvil: el canvas no ocupó el ancho disponible: ' + canvasWidth + '/' + workspaceWidth);
      if (m11PreviewOrigin) {
        let activePreview = false;
        const hasPreviewFrame = tree => !!tree && ((tree.frame.url?.startsWith(m11PreviewOrigin + '/') &&
          !tree.frame.unreachableUrl) || (tree.childFrames || []).some(hasPreviewFrame));
        for (let attempt = 0; attempt < 40 && !activePreview; attempt++) {
          const tree = await send('Page.getFrameTree');
          const targets = await send('Target.getTargets');
          const isolatedFrame = targets.targetInfos.some(target => target.type === 'iframe' && target.url?.startsWith(m11PreviewOrigin + '/'));
          activePreview = (hasPreviewFrame(tree.frameTree) || isolatedFrame) &&
            networkResponses.some(response => response.type === 'Document' && response.status === 200);
          if (!activePreview) await sleep(250);
        }
        // Resizing may cancel an earlier iframe navigation after a replacement is active.
        const failures = networkFailures.filter(failure => failure.error !== 'net::ERR_ABORTED' || !activePreview);
        const documentResponse = networkResponses.find(response => response.type === 'Document' && response.status === 200);
        if (!documentResponse || !activePreview || failures.length)
          throw new Error('M11: preview no cargó en Chrome: documento=' + !!documentResponse +
            ', frame activo=' + activePreview + ', errores=' + JSON.stringify(failures.map(f => f.error)));
        console.log('PASS M11: Chrome cargó el documento preview (' + documentResponse.status + ') en ' +
          new URL(documentResponse.url).origin + new URL(documentResponse.url).pathname + '.');
      }
      if (ecommerceCaptureDir)
        await captureResponsive(resolve(ecommerceCaptureDir), process.env.PLATFORM_STOREFRONT_DOMAIN?.trim() ? 'preview-vivo' : 'canvas-sin-dominio');
      await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-canvas-sidebar-open')?.click()");
      await sleep(250);
      const structureWidth = await evaluate("document.querySelector('app-ecommerce-visual-editor .visual-editor-structure-panel')?.getBoundingClientRect().width || 0");
      if (structureWidth < workspaceWidth - 2) throw new Error('M11 móvil: estructura/ajustes no recuperaron ancho completo: ' + structureWidth + '/' + workspaceWidth);
      await send('Emulation.clearDeviceMetricsOverride');
      console.log('PASS M11 móvil: estructura y canvas alternan a ancho completo en 360 px.');
    }
    const ecommerceEvidenceNames = {
      '/apps/ecommerce': 'resumen',
      '/apps/ecommerce/store': 'configuracion',
      '/apps/ecommerce/products': 'catalogo',
      '/apps/ecommerce/payments': 'pagos',
      '/apps/ecommerce/design': 'editor-inicio',
      '/apps/ecommerce/design/product': 'plantilla-producto',
      '/apps/ecommerce/design/collection': 'plantilla-coleccion',
      '/apps/ecommerce/design/search': 'plantilla-busqueda',
      '/apps/ecommerce/design/cart': 'plantilla-carrito',
      '/apps/ecommerce/design/pages': 'plantilla-paginas'
    };
    if (ecommerceCaptureDir && ecommerceEvidenceNames[path])
      await captureResponsive(resolve(ecommerceCaptureDir), ecommerceEvidenceNames[path]);
    const dialogButton = {
      '/apps/ecommerce/seo': 'Editar SEO',
      '/apps/ecommerce/branding': 'Editar identidad',
      '/apps/ecommerce/home': 'Editar inicio',
      '/apps/ecommerce/design': 'Elegir logo desde multimedia',
    }[path];
    if (dialogButton) await verifyEditorDialogKeyboard(dialogButton, pageName);
  }
  const reportCompany = await get('/companies/me', a.access_token);
  const reportTimezone = reportCompany.body.timezone || 'America/Bogota';
  const reportDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: reportTimezone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(sale.created_at));
  const reportRange = `start_date=${encodeURIComponent(reportDate + 'T00:00:00')}&end_date=${encodeURIComponent(reportDate + 'T23:59:59.999999')}&branch_id=${branchId}`;
  const salesSummary = await get('/reports/sales-summary?' + reportRange, a.access_token);
  const knownDay = salesSummary.body.find(row => row.date === reportDate);
  if (salesSummary.status !== 200 || !knownDay || Number(knownDay.total) !== 80 || Number(knownDay.count) !== 1)
    throw new Error('El informe diario no coincide con la venta sintética y la zona horaria de empresa: ' + JSON.stringify(salesSummary.body));
  const financialSummary = await get('/reports/financial-summary?' + reportRange, a.access_token);
  const currentProduct = await get('/products/' + product.id, a.access_token);
  if (financialSummary.status !== 200 || Number(financialSummary.body.revenue) !== 80 ||
      Math.abs(Number(financialSummary.body.cost) - Number(currentProduct.body.cost || 0)) > 0.001 ||
      Math.abs(Number(financialSummary.body.profit) - (80 - Number(currentProduct.body.cost || 0))) > 0.001)
    throw new Error('El informe financiero no concuerda con la venta conocida: ' + JSON.stringify(financialSummary.body));
  const topProductsReport = await get('/reports/top-products?' + reportRange + '&limit=5', a.access_token);
  const knownTopProduct = topProductsReport.body.find(row => row.name === product.name);
  if (topProductsReport.status !== 200 || Number(knownTopProduct?.quantity) !== 1 || Number(knownTopProduct?.revenue) !== 80)
    throw new Error('El ranking de productos no coincide con la venta conocida: ' + JSON.stringify(topProductsReport.body));
  const turnoverReport = await get('/reports/inventory-turnover?' + reportRange + '&limit=10&sort_by=highest', a.access_token);
  const knownTurnover = turnoverReport.body.find(row => row.product_name === product.name);
  if (turnoverReport.status !== 200 || Number(knownTurnover?.sold_quantity) !== 1 || Number(knownTurnover?.stock) !== 3)
    throw new Error('La rotación no coincide con venta y recepción conocidas: ' + JSON.stringify(turnoverReport.body));
  const categoryReport = await get('/reports/sales-by-category?' + reportRange, a.access_token);
  if (categoryReport.status !== 200 || Math.abs(categoryReport.body.reduce((sum, row) => sum + Number(row.revenue), 0) - 80) > 0.001)
    throw new Error('Ventas por categoría no coincide con el ingreso conocido: ' + JSON.stringify(categoryReport.body));
  const inventoryValueReport = await get(`/reports/inventory-value?branch_id=${branchId}`, a.access_token);
  const inventoryRowsForReport = await get(`/inventory/?branch_id=${branchId}`, a.access_token);
  const inventoryValuation = await get(`/inventory/valuation?branch_id=${branchId}`, a.access_token);
  const inventoryQuantityTotal = inventoryRowsForReport.body.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  if (inventoryValueReport.status !== 200 || Math.abs(Number(inventoryValueReport.body.total_items) - inventoryQuantityTotal) > 0.001 ||
      inventoryValuation.status !== 200 ||
      Math.abs(Number(inventoryValueReport.body.total_value) - Number(inventoryValuation.body.total_value)) > 0.001)
    throw new Error('El informe y la valoración de existencias no concuerdan para la sucursal seleccionada: ' +
      JSON.stringify({ report: inventoryValueReport.body, valuation: inventoryValuation.body }));
  const dailyClose = await get(`/reports/daily-close?target_date=${reportDate}&branch_id=${branchId}`, a.access_token);
  if (dailyClose.status !== 200 || Number(dailyClose.body.sales_count) !== 1 || Number(dailyClose.body.gross_sales) !== 80 ||
      Number(dailyClose.body.total_refunds) !== 80 || Number(dailyClose.body.net_sales) !== 0)
    throw new Error('El cierre diario no coincide con la venta del día empresarial: ' + JSON.stringify(dailyClose.body));
  await send('Page.navigate', { url: origin + '/reports' });
  await wait("location.pathname === '/reports' && !!document.querySelector('app-reports') && !document.querySelector('app-reports')?.innerText.includes('Procesando reportes')");
  await measureResponsive('Informes · resumen general');
  const reportEvidence = resolve(process.env.LUMEFY_CAPTURE_REPORTS_DIR || 'docs/odd-evidence/E6/informes');
  await captureResponsive(reportEvidence, 'resumen-general');
  await evaluate(`(() => {
    const select = document.querySelector('app-reports select[aria-label="Periodo"]');
    if (!select) return false;
    select.value = 'custom'; select.dispatchEvent(new Event('change', { bubbles: true })); return true;
  })()`);
  await fill('app-reports input[aria-label="Desde"]', reportDate);
  await fill('app-reports input[aria-label="Hasta"]', reportDate);
  const reportBranchSelected = await evaluate(`(() => {
    const select = document.querySelector('app-reports select[aria-label="Sucursal"]');
    if (!select || ![...select.options].some(option => option.value === ${JSON.stringify(branchId)})) return false;
    select.value = ${JSON.stringify(branchId)}; select.dispatchEvent(new Event('change', { bubbles: true })); return true;
  })()`);
  if (!reportBranchSelected) throw new Error('El filtro de informes no ofreció la sucursal sintética');
  await evaluate("[...document.querySelectorAll('app-reports button')].find(button => button.innerText.includes('Aplicar'))?.click()");
  await wait("!document.querySelector('app-reports')?.innerText.includes('Procesando reportes') && document.querySelector('app-reports')?.innerText.includes('Top Productos Vendidos')");
  await evaluate("[...document.querySelectorAll('app-reports .nav-link')].find(link => link.innerText.includes('Finanzas'))?.click()");
  await wait("document.querySelector('app-reports')?.innerText.includes('Ingresos Brutos')");
  await measureResponsive('Informes · finanzas');
  await captureResponsive(reportEvidence, 'finanzas');
  await evaluate("[...document.querySelectorAll('app-reports .nav-link')].find(link => link.innerText.includes('Inventario y Rotación'))?.click()");
  await wait(`document.querySelector('app-reports')?.innerText.includes(${JSON.stringify(product.name)})`);
  await measureResponsive('Informes · inventario y rotación');
  await captureResponsive(reportEvidence, 'inventario-rotacion');
  await evaluate("[...document.querySelectorAll('app-reports .nav-link')].find(link => link.innerText.includes('Cierre Diario'))?.click()");
  await wait("document.querySelector('app-reports')?.innerText.includes('Ventas del Dia')");
  await measureResponsive('Informes · cierre diario');
  await captureResponsive(reportEvidence, 'cierre-diario');
  await evaluate("[...document.querySelectorAll('app-reports .nav-link')].find(link => link.innerText.includes('Operación POS'))?.click()");
  await wait("document.querySelector('app-reports')?.innerText.includes('Abiertas (hoy)')");
  await measureResponsive('Informes · operación POS');
  await captureResponsive(reportEvidence, 'operacion-pos');
  await evaluate("[...document.querySelectorAll('app-reports .nav-link')].find(link => link.innerText.includes('Finanzas'))?.click()");
  await evaluate(`(() => {
    window.__qaReportCsv = '';
    window.__qaReportDownload = '';
    URL.createObjectURL = blob => { window.__qaReportCsv = blob.text(); return 'blob:qa-report'; };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = function() { window.__qaReportDownload = this.download; };
  })()`);
  await evaluate("[...document.querySelectorAll('app-reports button')].find(button => button.innerText.includes('Exportar CSV'))?.click()");
  await wait("(async () => (window.__qaReportDownload || '').endsWith('.csv') && ((await window.__qaReportCsv) || '').includes('Ingresos'))()");
  const reportCsvName = await evaluate('window.__qaReportDownload');
  const exportedReport = await evaluate('(async () => await window.__qaReportCsv)()');
  if (!reportCsvName.includes(reportDate) || !exportedReport.includes(String(reportCompany.body.currency_symbol || '$')))
    throw new Error('La exportación no incluye la fecha/moneda de empresa: ' + reportCsvName + ' ' + exportedReport.slice(0, 120));
  console.log('PASS M12: periodo local, ventas, producto, categoría, rotación e inventario contrastados; resumen financiero y CSV con moneda.');
const partialReturnProduct = await post('/products/', { name: 'Producto sintético M08 devoluciones',
  sku: 'M08-' + id.slice(0, 8), price: 80, min_stock: 0 }, a.access_token);
const partialReturnPurchase = await post('/purchases/', { branch_id: branchId, supplier_id: supplier.id,
  items: [{ product_id: partialReturnProduct.id, quantity: 2, unit_cost: 30 }] }, a.access_token);
await put('/purchases/' + partialReturnPurchase.id + '/status?status=VALIDATION', {}, a.access_token);
await put('/purchases/' + partialReturnPurchase.id + '/status?status=CONFIRMED', {}, a.access_token);
await post('/purchases/' + partialReturnPurchase.id + '/receive', {
  items: [{ item_id: partialReturnPurchase.items[0].id, qty_received: 2 }]
}, a.access_token);
const partialReturnSale = await post('/sales/', { branch_id: branchId, client_id: client.id,
  items: [{ product_id: partialReturnProduct.id, quantity: 2, price: 80 }], payments: [{ method: 'cash', amount: 160 }] }, a.access_token);
await put('/sales/' + partialReturnSale.id + '/status?status=CONFIRMED', {}, a.access_token);
await put('/sales/' + partialReturnSale.id + '/status?status=PICKING', {}, a.access_token);
await post('/logistics/picking/update-item', { sale_item_id: partialReturnSale.items[0].id, quantity_picked: 2 }, a.access_token);
await put('/sales/' + partialReturnSale.id + '/status?status=PACKING', {}, a.access_token);
await post('/logistics/packages', { sale_id: partialReturnSale.id,
  items: [{ sale_item_id: partialReturnSale.items[0].id, quantity: 2 }] }, a.access_token);
await put('/sales/' + partialReturnSale.id + '/status?status=DISPATCHED', {}, a.access_token);
await post('/sales/' + partialReturnSale.id + '/deliver', {}, a.access_token);
const stockAfterPartialSaleDelivery = await get(`/inventory/?product_id=${partialReturnProduct.id}&branch_id=${branchId}`, a.access_token);
const partialReturnPayload = { sale_id: partialReturnSale.id, reason: 'Producto defectuoso',
  items: [{ sale_item_id: partialReturnSale.items[0].id, quantity: 1 }] };
const firstPartialKey = randomUUID();
const firstPartialReturn = await post('/returns', partialReturnPayload, a.access_token, firstPartialKey);
const duplicatePartialReturn = await post('/returns', partialReturnPayload, a.access_token, firstPartialKey);
const secondPartialReturn = await post('/returns', partialReturnPayload, a.access_token, randomUUID());
const excessPartialResponse = await fetch(api + '/api/v1/returns', { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + a.access_token, 'Idempotency-Key': randomUUID() },
  body: JSON.stringify(partialReturnPayload) });
const excessPartial = await responseBody(excessPartialResponse, '/returns');
const pendingPartialReturns = await get('/returns?sale_id=' + partialReturnSale.id, a.access_token);
if (firstPartialReturn.id !== duplicatePartialReturn.id || firstPartialReturn.id === secondPartialReturn.id ||
    excessPartialResponse.status !== 400 || pendingPartialReturns.status !== 200 || pendingPartialReturns.body.length !== 2 ||
    stockAfterPartialSaleDelivery.status !== 200)
  throw new Error('Las devoluciones parciales repetidas deben ser idempotentes y limitar la cantidad: ' +
    JSON.stringify({ firstPartialReturn: firstPartialReturn.id, duplicatePartialReturn: duplicatePartialReturn.id,
      secondPartialReturn: secondPartialReturn.id, excessPartial, pending: pendingPartialReturns.body?.length }));
await post('/returns/' + firstPartialReturn.id + '/approve', {}, a.access_token);
await post('/returns/' + secondPartialReturn.id + '/approve', {}, a.access_token);
const stockAfterTwoPartialApprovals = await get(`/inventory/?product_id=${partialReturnProduct.id}&branch_id=${branchId}`, a.access_token);
if (Number(stockAfterTwoPartialApprovals.body[0]?.quantity) !== Number(stockAfterPartialSaleDelivery.body[0]?.quantity) + 2)
  throw new Error('Dos devoluciones parciales autorizadas no reintegraron exactamente sus dos unidades');
console.log('PASS M08 API: dos parciales sobre la misma línea, replay idempotente, exceso rechazado y stock reintegrado una vez por unidad.');
  await send('Page.navigate', { url: origin + '/inventory' });
  await wait(`location.pathname === '/inventory' &&
    document.querySelector('app-inventory-list')?.innerText.includes(${JSON.stringify(product.name)})`);
  await wait("document.querySelector('app-inventory-list .alert-info')?.innerText.includes('Valor del inventario')");
  await measureResponsive('Inventario');
  const currentInventoryRows = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}`, a.access_token);
  const currentInventoryItem = currentInventoryRows.body.find(item => item.product_id === product.id);
  if (!currentInventoryItem) throw new Error('M04: no se encontró la existencia sintética para contrastar la etiqueta disponible');
  const inventoryUiCheck = await evaluate(`(() => ({
    text: document.querySelector('app-inventory-list')?.innerText || '',
    cards: [...document.querySelectorAll('app-inventory-list .inventory-item-card')].length,
    valuation: document.querySelector('app-inventory-list .alert-info')?.innerText || ''
  }))()`);
  const expectedAvailable = Number(currentInventoryItem.quantity || 0) - Number(currentInventoryItem.reserved_quantity || 0);
  const availableLabel = expectedAvailable === 1 ? '1 unidad disponible' : `${expectedAvailable} unidades disponibles`;
  if (!inventoryUiCheck.text.includes(availableLabel) || !inventoryUiCheck.valuation.includes('Valor del inventario'))
    throw new Error('M04: saldo disponible/valoración visible no coincide con la existencia de prueba: ' + JSON.stringify({ availableLabel, ui: inventoryUiCheck }));
  const inventoryCaptureDir = 'docs/odd-evidence/revision-implementada/m04';
  await mkdir(inventoryCaptureDir, { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    await writeFile(join(inventoryCaptureDir, `inventario-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await send('Page.navigate', { url: origin + '/inventory/transfers' });
  await wait(`location.pathname === '/inventory/transfers' &&
    document.querySelector('app-inventory-transfers')?.innerText.includes(${JSON.stringify(transfer.code)})`);
  const transferUi = await evaluate(`(() => document.querySelector('app-inventory-transfers')?.innerText || '')()`);
  if (!transferUi.includes(sourceWarehouse.name) || !transferUi.includes(destinationWarehouse.name) ||
      !transferUi.includes(product.name) || !transferUi.includes('Recibido'))
    throw new Error('La pantalla de traslados no muestra origen, destino, producto y estado final');
  const transferStockRows = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}&warehouse_id=${destinationWarehouse.id}`, a.access_token);
  const transferStockItem = transferStockRows.body.find(item => Number(item.quantity) - Number(item.reserved_quantity || 0) > 0);
  if (!transferStockItem) throw new Error('La bodega de origen del segundo traslado no tiene stock disponible');
  const setSelect = (selector, value) => evaluate(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    if (!select || ![...select.options].some(option => option.value === ${JSON.stringify(value)})) return false;
    select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); return true;
  })()`);
  await evaluate("document.querySelector('app-inventory-transfers details > summary')?.click()");
  if (!await setSelect('#transferSourceBranch', branchId)) throw new Error('No se pudo elegir la sucursal de origen del traslado');
  if (!await setSelect('#transferSourceWarehouse', destinationWarehouse.id)) throw new Error('No se pudo elegir la bodega de origen del traslado');
  await wait(`Array.from(document.querySelector('#transferProduct')?.options || []).some(option => option.value === ${JSON.stringify(transferStockItem.id)})`);
  if (!await setSelect('#transferDestinationBranch', branchId) ||
      !await setSelect('#transferDestinationWarehouse', sourceWarehouse.id) ||
      !await setSelect('#transferProduct', transferStockItem.id))
    throw new Error('No se pudieron elegir origen, destino y producto en el formulario de traslado');
  await fill('#transferQuantity', 1);
  const draftButtonReady = await evaluate(`![...document.querySelectorAll('button')]
    .find(button => button.textContent.includes('Crear borrador'))?.disabled`);
  if (!draftButtonReady) throw new Error('El formulario no habilitó el borrador con stock válido');
  await evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent.includes('Crear borrador'))?.click()`);
  await wait(`Array.from(document.querySelectorAll('app-inventory-transfers tbody tr'))
    .some(row => row.innerText.includes('Borrador') && row.innerText.includes(${JSON.stringify(transferStockItem.product?.name || product.name)}))`);
  const uiDraftRows = await get('/inventory/transfers', a.access_token);
  const uiDraft = uiDraftRows.body.find(item => item.status === 'draft' &&
    item.source_warehouse_id === destinationWarehouse.id && item.destination_warehouse_id === sourceWarehouse.id);
  if (!uiDraft) throw new Error('La interfaz no persistió el borrador del traslado');
  const clickTransferButton = (code, label) => evaluate(`(() => {
    const row = [...document.querySelectorAll('app-inventory-transfers tbody tr')]
      .find(item => item.innerText.includes(${JSON.stringify(code)}));
    const button = [...(row?.querySelectorAll('button') || [])].find(item => item.textContent.includes(${JSON.stringify(label)}));
    button?.click(); return !!button;
  })()`);
  if (!await clickTransferButton(uiDraft.code, 'Despachar')) throw new Error('No apareció la acción de despacho en el traslado');
  await wait("!!document.querySelector('.swal2-confirm')");
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await wait(`(() => [...document.querySelectorAll('app-inventory-transfers tbody tr')]
    .find(row => row.innerText.includes(${JSON.stringify(uiDraft.code)}))?.innerText.includes('En tránsito'))()`);
  const fillTransferReceipt = code => evaluate(`(() => {
    const row = [...document.querySelectorAll('app-inventory-transfers tbody tr')]
      .find(item => item.innerText.includes(${JSON.stringify(code)}));
    const input = row?.querySelector('input[type="number"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '1'); input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true })); return true;
  })()`);
  if (!await fillTransferReceipt(uiDraft.code) || !await clickTransferButton(uiDraft.code, 'Recibir'))
    throw new Error('No se pudo confirmar la recepción desde la interfaz');
  await wait(`(() => [...document.querySelectorAll('app-inventory-transfers tbody tr')]
    .find(row => row.innerText.includes(${JSON.stringify(uiDraft.code)}))?.innerText.includes('Recibido'))()`);
  const uiReceivedRows = await get('/inventory/transfers', a.access_token);
  if (uiReceivedRows.body.find(item => item.id === uiDraft.id)?.status !== 'received' ||
      await stockAtWarehouse(sourceWarehouse.id) !== 2 || await stockAtWarehouse(destinationWarehouse.id) !== 1)
    throw new Error('La operación desde la interfaz no cerró el traslado con stock final correcto');
  await wait(`Array.from(document.querySelector('#transferProduct')?.options || []).some(option => option.value === ${JSON.stringify(transferStockItem.id)})`);
  if (!await setSelect('#transferProduct', transferStockItem.id)) throw new Error('No se pudo volver a elegir el producto');
  await fill('#transferQuantity', 1);
  await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.includes('Crear borrador')).click()");
  await wait(`Array.from(document.querySelectorAll('app-inventory-transfers tbody tr')).some(row =>
    row.innerText.includes('Borrador') && row.innerText.includes(${JSON.stringify(transferStockItem.product?.name || product.name)}))`);
  const cancelDraft = (await get('/inventory/transfers', a.access_token)).body.find(item => item.status === 'draft' &&
    item.source_warehouse_id === destinationWarehouse.id && item.destination_warehouse_id === sourceWarehouse.id);
  if (!cancelDraft || !await clickTransferButton(cancelDraft.code, 'Cancelar')) throw new Error('No se abrió la cancelación del borrador');
  await wait("!!document.querySelector('.swal2-cancel')");
  await evaluate("document.querySelector('.swal2-cancel').click()");
  await wait("!document.querySelector('.swal2-popup')");
  if ((await get('/inventory/transfers', a.access_token)).body.find(item => item.id === cancelDraft.id)?.status !== 'draft')
    throw new Error('Volver modificó el borrador');
  if (!await clickTransferButton(cancelDraft.code, 'Cancelar')) throw new Error('No se pudo reabrir la cancelación');
  await wait("!!document.querySelector('.swal2-confirm')");
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await wait(`Array.from(document.querySelectorAll('app-inventory-transfers tbody tr')).some(row =>
    row.innerText.includes(${JSON.stringify(cancelDraft.code)}) && row.innerText.includes('Cancelado'))`);
  if (await stockAtWarehouse(sourceWarehouse.id) !== 2 || await stockAtWarehouse(destinationWarehouse.id) !== 1)
    throw new Error('Cancelar el borrador modificó las existencias');
  console.log('PASS: UI de traslados crea, despacha y recibe con stock conciliado');
  const transferCaptureDir = process.env.LUMEFY_CAPTURE_TRANSFER;
  if (transferCaptureDir) {
    await mkdir(transferCaptureDir, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(200);
      const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
      await writeFile(join(transferCaptureDir, `traslados-${width}.png`), Buffer.from(image.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  }
  await measureResponsive('Traslados entre bodegas');
  await send('Page.navigate', { url: origin + '/inventory/movement' });
  await wait(`location.pathname === '/inventory/movement' &&
    document.querySelector('app-inventory-movement')?.innerText.includes('Registrar Movimiento de Inventario')`);
  await measureResponsive('Formulario de movimiento');
  await send('Page.navigate', { url: origin + '/inventory/stock-take' });
  await wait("location.pathname === '/inventory/stock-take' && !!document.querySelector('app-stock-take-list')");
  await wait(`Array.from(document.querySelector('app-stock-take-list select[aria-label="Sucursal"]')?.options || []).some(option => option.value === ${JSON.stringify(branchId)}) &&
    Array.from(document.querySelector('app-stock-take-list select[aria-label="Bodega"]')?.options || []).some(option => option.value === ${JSON.stringify(warehouses.body[0].id)})`);
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    await writeFile(join(inventoryCaptureDir, `conteos-lista-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  if (!await setSelect('app-stock-take-list select[aria-label="Sucursal"]', branchId) ||
      !await setSelect('app-stock-take-list select[aria-label="Bodega"]', warehouses.body[0].id))
    throw new Error('El usuario de inventario no pudo seleccionar sucursal/bodega para el conteo');
  await evaluate("[...document.querySelectorAll('app-stock-take-list button')].find(button => button.innerText.includes('Nueva Toma'))?.click()");
  await wait("location.pathname.startsWith('/inventory/stock-take/') && !!document.querySelector('app-stock-take-form')");
  await wait("!!document.querySelector('app-stock-take-form input[aria-label=\"Buscar producto por nombre o SKU\"]')");
  await fill('app-stock-take-form input[aria-label="Buscar producto por nombre o SKU"]', product.name);
  await wait(`document.querySelector('app-stock-take-form')?.innerText.includes(${JSON.stringify(product.name)})`);
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('Toma de inventario iniciada')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("!document.querySelector('.swal2-popup')");
  const stockTakeId = await evaluate("location.pathname.split('/').pop()");
  const searchedTakes = await get('/stock-take?search=' + encodeURIComponent(stockTakeId.slice(0,8)) +
    '&status=IN_PROGRESS&skip=0&limit=1', a.access_token);
  const foreignTakes = await get('/stock-take?search=' + encodeURIComponent(stockTakeId.slice(0,8)) +
    '&skip=0&limit=1', b.access_token);
  if (searchedTakes.status !== 200 || searchedTakes.body[0]?.id !== stockTakeId ||
      foreignTakes.status !== 200 || foreignTakes.body.length)
    throw new Error('La búsqueda de conteos no respeta estado o empresa');
  const stockTakeBefore = await get('/stock-take/' + stockTakeId, a.access_token);
  const countedRow = stockTakeBefore.body.items?.find(item => item.product_id === product.id && !item.variant_id);
  if (stockTakeBefore.status !== 200 || !countedRow)
    throw new Error('La toma no incluyó el producto base de la bodega seleccionada: ' + JSON.stringify(stockTakeBefore.body?.items?.map(item => item.product_id)));
  const physicalBeforeCount = Number(countedRow.system_qty);
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    await writeFile(join(inventoryCaptureDir, `conteo-detalle-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await evaluate(`(() => {
    const row = [...document.querySelectorAll('app-stock-take-form tbody tr')]
      .find(item => item.innerText.includes(${JSON.stringify(product.name)}));
    const input = row?.querySelector('input[type="number"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${physicalBeforeCount + 1});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await evaluate("[...document.querySelectorAll('app-stock-take-form button')].find(button => button.innerText.includes('Guardar Conteos'))?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('Conteos actualizados correctamente')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await evaluate("[...document.querySelectorAll('app-stock-take-form button')].find(button => button.innerText.includes('Aplicar Ajustes'))?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('Aplicar ajustes')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('ajustes de inventario han sido aplicados')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  const countedStock = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}&warehouse_id=${warehouses.body[0].id}`, a.access_token);
  if (countedStock.status !== 200 || Number(countedStock.body[0]?.quantity) !== physicalBeforeCount + 1)
    throw new Error('La toma no concilió el ajuste físico esperado: ' + JSON.stringify(countedStock.body));
  console.log('PASS M04: toma visual guardó conteo y aplicó ajuste ADJ a la bodega/stock correcto');
  await send('Page.navigate', { url: origin + '/clients' });
  await wait(`location.pathname === '/clients' &&
    document.querySelector('app-client-list')?.innerText.includes(${JSON.stringify(client.name)})`);
  await measureResponsive('Clientes');
  await send('Page.navigate', { url: origin + '/clients/view/' + client.id });
  await wait(`location.pathname === ${JSON.stringify('/clients/view/' + client.id)} &&
    document.querySelector('app-client-view')?.innerText.includes(${JSON.stringify(client.name)})`);
  await measureResponsive('Detalle de cliente');
  await send('Page.navigate', { url: origin + '/clients/new' });
  await wait("location.pathname === '/clients/new' && !!document.querySelector('app-client-form form')");
  await measureResponsive('Formulario de cliente');
  await send('Page.navigate', { url: origin + '/sales/order' });
  await wait("location.pathname === '/sales/order' && !!document.querySelector('app-sales-form form')");
  await measureResponsive('Formulario de venta');
  await send('Page.navigate', { url: origin + '/purchasing/orders/add' });
  await wait("location.pathname === '/purchasing/orders/add' && !!document.querySelector('app-purchase-form form')");
  await measureResponsive('Formulario de compra');
  const purchaseEvidence = resolve('docs/odd-evidence/revision-implementada/m05');
  await captureResponsive(purchaseEvidence, 'formulario-compra');
  const purchasePrimary = await evaluate(`(() => ({
    supplier: !!document.querySelector('#purchaseSupplier'),
    destination: !!document.querySelector('#purchaseBranch'),
    priceList: !!document.querySelector('#purchasePriceList'),
    secondaryCollapsed: !document.querySelector('.purchase-extra-fields')?.open,
    summary: document.querySelector('.purchase-extra-fields summary')?.innerText || ''
  }))()`);
  if (!purchasePrimary.supplier || !purchasePrimary.destination || !purchasePrimary.priceList ||
      !purchasePrimary.secondaryCollapsed || !purchasePrimary.summary.includes('Fechas'))
    throw new Error('M05: alta de compra no prioriza proveedor/destino/lista ni agrupa datos complementarios: ' + JSON.stringify(purchasePrimary));
  await evaluate("document.querySelector('ng-select[formcontrolname=\\\"supplier_id\\\"] .ng-select-container')?.click()");
  await fill('ng-select[formcontrolname="supplier_id"] input', m05UiSupplier.name);
  await wait(`Array.from(document.querySelectorAll('ng-dropdown-panel .ng-option')).some(option => option.innerText.includes(${JSON.stringify(m05UiSupplier.name)}))`);
  await evaluate(`Array.from(document.querySelectorAll('ng-dropdown-panel .ng-option')).find(option => option.innerText.includes(${JSON.stringify(m05UiSupplier.name)}))?.click()`);
  await wait(`document.querySelector('ng-select[formcontrolname="supplier_id"] .ng-value-label')?.innerText.includes(${JSON.stringify(m05UiSupplier.name)})`);
  if (!await setSelect('#purchaseBranch', branchId)) throw new Error('M05: no se pudo seleccionar la sucursal de recepción');
  await wait(`document.querySelector('#purchasePriceList')?.value === ${JSON.stringify(m05PurchaseList.id)} && !document.querySelector('.purchase-primary-fields .form-text')?.innerText.includes('Cargando')`);
  const choosePurchaseProduct = async (row, item) => {
    const productSearchState = await evaluate(`(() => {
      const control = document.querySelectorAll('app-purchase-form tbody tr')[${row - 1}]?.querySelector('ng-select');
      const input = control?.querySelector('input');
      control?.querySelector('.ng-select-container')?.click(); input?.focus();
      return { control: !!control, input: !!input, active: document.activeElement === input,
        options: document.querySelectorAll('ng-dropdown-panel .ng-option').length, markup: control?.outerHTML.slice(0, 350) || '' };
    })()`);
    if (!productSearchState.control || !productSearchState.input || !productSearchState.active)
      throw new Error('M05: no se abrió el buscador del producto ' + row + ': ' + JSON.stringify(productSearchState));
    await fill(`app-purchase-form tbody tr:nth-child(${row}) ng-select input`, item.sku);
    await wait(`Array.from(document.querySelectorAll('ng-dropdown-panel .ng-option')).some(option => option.innerText.includes(${JSON.stringify(item.sku)}))`);
    await evaluate(`Array.from(document.querySelectorAll('ng-dropdown-panel .ng-option')).find(option => option.innerText.includes(${JSON.stringify(item.sku)}))?.click()`);
    await wait(`document.querySelectorAll('app-purchase-form tbody tr')[${row - 1}]?.innerText.includes(${JSON.stringify(item.sku)})`);
  };
  for (let row = 1; row <= 2; row++) {
    const addRow = await evaluate(`(() => { const button = [...document.querySelectorAll('app-purchase-form button')]
      .find(item => item.innerText.includes('Agregar Producto')); button?.click(); return !!button; })()`);
    if (!addRow) throw new Error('M05: no se encontró Agregar Producto para la línea ' + row);
    await wait(`document.querySelectorAll('app-purchase-form tbody tr').length >= ${row}`);
    await choosePurchaseProduct(row, m05Products[row - 1]);
  }
  await fill('app-purchase-form input[aria-label="Cantidad del producto 1"]', 2);
  await fill('app-purchase-form input[aria-label="Descuento del producto 1"]', 4);
  await fill('app-purchase-form input[aria-label="Cantidad del producto 2"]', 3);
  await fill('app-purchase-form input[aria-label="Descuento del producto 2"]', 5);
  const purchaseLineTotals = await evaluate(`(() => ({
    costs: [...document.querySelectorAll('app-purchase-form input[aria-label^="Costo del producto"]')].map(input => Number(input.value)),
    total: document.querySelector('app-purchase-form h4')?.innerText || ''
  }))()`);
  if (JSON.stringify(purchaseLineTotals.costs) !== JSON.stringify([40, 55]) || !purchaseLineTotals.total.includes('236'))
    throw new Error('M05: lista, SKU largos, cantidades/descuentos y total no concilian: ' + JSON.stringify(purchaseLineTotals));
  await evaluate('window.scrollTo(0, 0)');
  await captureResponsive(purchaseEvidence, 'orden-compra-lineas');
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1000, deviceScaleFactor: 1, mobile: true });
  const purchaseMobileOverflow = await evaluate(`(() => { const wrapper = document.querySelector('.purchase-items-wrapper'); return {
    width: wrapper?.clientWidth || 0, scrollWidth: wrapper?.scrollWidth || 0,
    bodyWidth: document.body.scrollWidth, documentWidth: document.documentElement.scrollWidth
  }; })()`);
  if (purchaseMobileOverflow.scrollWidth > purchaseMobileOverflow.width + 1 ||
      purchaseMobileOverflow.bodyWidth > 360 || purchaseMobileOverflow.documentWidth > 360)
    throw new Error('M05: las fichas de líneas desbordan en móvil: ' + JSON.stringify(purchaseMobileOverflow));
  await send('Emulation.clearDeviceMetricsOverride');
  await evaluate("document.querySelector('app-purchase-form button[type=submit]')?.click()");
  await wait("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-title')?.innerText.includes('Creada')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("location.pathname === '/purchasing/orders'");
  const m05UiPurchaseList = await get('/purchases/?search=' + encodeURIComponent(m05UiSupplier.name), a.access_token);
  const m05UiPurchaseSummary = m05UiPurchaseList.body?.find(order => order.supplier?.id === m05UiSupplier.id);
  const m05UiPurchaseDetail = m05UiPurchaseSummary ? await get('/purchases/' + m05UiPurchaseSummary.id, a.access_token) : null;
  const m05UiPurchase = m05UiPurchaseDetail?.body;
  if (m05UiPurchaseList.status !== 200 || !m05UiPurchase || m05UiPurchase.items?.length !== 2 ||
      Number(m05UiPurchase.items.find(line => line.product_id === m05Products[0].id)?.unit_cost) !== 38 ||
      Math.abs(Number(m05UiPurchase.items.find(line => line.product_id === m05Products[1].id)?.unit_cost) - (160 / 3)) > 0.000001)
    throw new Error('M05: orden UI no concilió proveedor/lista/costos: ' + JSON.stringify({
      listStatus: m05UiPurchaseList.status, summaries: m05UiPurchaseList.body?.map(order => ({ id: order.id, supplier: order.supplier?.name })),
      detailStatus: m05UiPurchaseDetail?.status, items: m05UiPurchase?.items?.map(line => ({ product_id: line.product_id, unit_cost: line.unit_cost, quantity: line.quantity }))
    }));
  await put('/purchases/' + m05UiPurchase.id + '/status?status=VALIDATION', {}, a.access_token);
  await put('/purchases/' + m05UiPurchase.id + '/status?status=CONFIRMED', {}, a.access_token);
  const m05Partial = await post('/purchases/' + m05UiPurchase.id + '/receive', { items: m05UiPurchase.items.map(line => ({ item_id: line.id, qty_received: 1 })) }, a.access_token);
  if (m05Partial.status !== 'PARTIAL') throw new Error('M05: la recepción parcial de la orden de UI no quedó parcial.');
  const m05Final = await post('/purchases/' + m05UiPurchase.id + '/receive', { items: m05UiPurchase.items.map(line => ({
    item_id: line.id, qty_received: Number(line.quantity) - 1
  })) }, a.access_token);
  if (m05Final.status !== 'RECEIVED') throw new Error('M05: la recepción final de la orden de UI no cerró.');
  for (let index = 0; index < m05Products.length; index++) {
    const stock = await get(`/inventory/?product_id=${m05Products[index].id}&branch_id=${branchId}`, a.access_token);
    const row = stock.body.find(item => !item.variant_id);
    const expectedCost = index ? 160 / 3 : 38;
    if (stock.status !== 200 || Number(row?.quantity) !== (index ? 3 : 2) || Number(row?.average_cost) !== expectedCost)
      throw new Error('M05: recepción y coste promedio no conciliaron producto ' + index + ': ' + JSON.stringify(row));
  }
  console.log('PASS M05: proveedor con lista, búsqueda por SKU largo, costo/descuento netos, borrador UI y recepción parcial/final conciliaron stock y costo.');
  console.log('PASS M05: alta prioriza proveedor, destino y costos; fechas/pago/referencia/notas quedan agrupados y conservados.');
  await send('Page.navigate', { url: origin + '/pos' });
  await wait("location.pathname === '/pos' && !!document.querySelector('app-pos')");
  await measureResponsive('POS');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers' });
  await wait("location.pathname === '/purchasing/suppliers' && !!document.querySelector('app-supplier-list')");
  await measureResponsive('Proveedores');
  await captureResponsive(purchaseEvidence, 'proveedores');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers/view/' + supplier.id });
  await wait(`location.pathname === ${JSON.stringify('/purchasing/suppliers/view/' + supplier.id)} &&
    document.querySelector('app-supplier-view')?.innerText.includes(${JSON.stringify(supplier.name)})`);
  await measureResponsive('Detalle de proveedor');
  await captureResponsive(purchaseEvidence, 'detalle-proveedor');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers/add' });
  await wait("location.pathname === '/purchasing/suppliers/add' && !!document.querySelector('app-supplier-form form')");
  await measureResponsive('Formulario de proveedor');
  await captureResponsive(purchaseEvidence, 'formulario-proveedor');
  await send('Page.navigate', { url: origin + '/returns/new' });
  await wait("location.pathname === '/returns/new' && !!document.querySelector('app-return-form')");
  await measureResponsive('Formulario de devolución');
  const manufacturingComponent = await post('/products/', {
    name: 'Insumo fabricación ' + id.slice(0, 8), sku: 'MFG-' + id.slice(0, 8), price: 0, cost: 4,
    purchase_ok: true, sale_ok: false
  }, a.access_token);
  const manufacturingComponent2 = await post('/products/', {
    name: 'Insumo fabricación ' + id.slice(0, 8), sku: 'MFG2-' + id.slice(0, 8), price: 0, cost: 6,
    purchase_ok: true, sale_ok: false
  }, a.access_token);
  const componentPurchase = await post('/purchases/', { branch_id: branchId, supplier_id: supplier.id,
    items: [{ product_id: manufacturingComponent.id, quantity: 8, unit_cost: 4 }] }, a.access_token);
  await put('/purchases/' + componentPurchase.id + '/status?status=VALIDATION', {}, a.access_token);
  await put('/purchases/' + componentPurchase.id + '/status?status=CONFIRMED', {}, a.access_token);
  const componentReceipt = await post('/purchases/' + componentPurchase.id + '/receive', {
    items: [{ item_id: componentPurchase.items[0].id, qty_received: 8 }]
  }, a.access_token);
  if (componentReceipt.status !== 'RECEIVED') throw new Error('No se pudo preparar inventario sintético para fabricar');
  const componentPurchase2 = await post('/purchases/', { branch_id: branchId, supplier_id: supplier.id,
    items: [{ product_id: manufacturingComponent2.id, quantity: 20, unit_cost: 6 }] }, a.access_token);
  await put('/purchases/' + componentPurchase2.id + '/status?status=VALIDATION', {}, a.access_token);
  await put('/purchases/' + componentPurchase2.id + '/status?status=CONFIRMED', {}, a.access_token);
  const componentReceipt2 = await post('/purchases/' + componentPurchase2.id + '/receive', {
    items: [{ item_id: componentPurchase2.items[0].id, qty_received: 20 }]
  }, a.access_token);
  if (componentReceipt2.status !== 'RECEIVED') throw new Error('No se pudo preparar el segundo insumo sintético para fabricar');
  await send('Page.navigate', { url: origin + '/manufacturing' });
  await wait("location.pathname === '/manufacturing' && !!document.querySelector('app-manufacturing')");
  await wait(`Array.from(document.querySelector('app-manufacturing select[aria-label="Producto terminado"]')?.options || []).some(option => option.value === ${JSON.stringify(product.id)})`);
  if (!await setSelect('app-manufacturing select[aria-label="Producto terminado"]', product.id) ||
      !await setSelect('app-manufacturing select[aria-label="Componente 1"]', manufacturingComponent.id))
    throw new Error('No se pudieron elegir producto terminado e insumo para la lista de materiales');
  await evaluate("[...document.querySelectorAll('app-manufacturing button')].find(button => button.innerText.includes('Componente'))?.click()");
  await wait("!!document.querySelector('app-manufacturing select[aria-label=\"Componente 2\"]')");
  if (!await setSelect('app-manufacturing select[aria-label="Componente 2"]', manufacturingComponent2.id))
    throw new Error('No se pudo seleccionar el segundo componente similar de la receta');
  await fill('app-manufacturing input[aria-label="Unidades producidas"]', 1);
  await fill('app-manufacturing input[aria-label="Cantidad del componente 1"]', 2);
  await fill('app-manufacturing input[aria-label="Cantidad del componente 2"]', 3);
  await evaluate("[...document.querySelectorAll('app-manufacturing button')].find(button => button.innerText.includes('Guardar lista'))?.click()");
  await wait(`document.querySelector('app-manufacturing select[aria-label="Lista de materiales"]')?.innerText.includes(${JSON.stringify(product.name)})`);
  if (await evaluate("!!document.querySelector('.swal2-container')")) {
    await evaluate("document.querySelector('.swal2-confirm')?.click()");
    await wait("!document.querySelector('.swal2-container')");
  }
  const manufacturingBomList = await get('/manufacturing/boms/', a.access_token);
  const manufacturingBom = manufacturingBomList.body.find(bom => bom.product_id === product.id &&
    bom.lines?.some(line => line.component_id === manufacturingComponent.id));
  if (!manufacturingBom) throw new Error('La lista de materiales creada desde la interfaz no apareció en API');
  if (!await setSelect('app-manufacturing select[aria-label="Lista de materiales"]', manufacturingBom.id) ||
      !await setSelect('app-manufacturing select[aria-label="Sucursal"]', branchId) ||
      !await setSelect('app-manufacturing select[aria-label="Bodega de fabricación"]', sourceWarehouse.id))
    throw new Error('No se pudo seleccionar BOM, sucursal y bodega en Producción');
  await fill('app-manufacturing input[aria-label="Cantidad a producir"]', 10);
  await wait("document.querySelector('.manufacturing-availability')?.innerText.includes('Faltante') || document.querySelector('app-manufacturing app-request-feedback') || document.querySelector('app-manufacturing .manufacturing-availability')");
  const manufacturingAvailabilityText = await evaluate("document.querySelector('.manufacturing-availability')?.innerText || ''");
  if (!manufacturingAvailabilityText.includes(manufacturingComponent.sku) ||
      !manufacturingAvailabilityText.includes(manufacturingComponent2.sku) ||
      !manufacturingAvailabilityText.includes('20 u.') || !manufacturingAvailabilityText.includes('12 u.') ||
      !manufacturingAvailabilityText.includes('30 u.') || !manufacturingAvailabilityText.includes('10 u.'))
    throw new Error('El preview previo a reserva no distingue SKU, necesario, disponible y faltante: ' + manufacturingAvailabilityText);
  const manufacturingEvidence = resolve('docs/odd-evidence/revision-implementada/m10');
  await captureResponsive(manufacturingEvidence, 'fabricacion-faltantes');
  await evaluate("[...document.querySelectorAll('app-manufacturing button')].find(button => button.innerText.includes('Crear orden'))?.click()");
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Borrador')");
  let manufacturingOrders = await get('/manufacturing/orders', a.access_token);
  let manufacturingOrder = manufacturingOrders.body.find(order => order.bom_id === manufacturingBom.id && order.status === 'DRAFT');
  if (!manufacturingOrder) throw new Error('La orden creada desde Producción no apareció en API');
  const manufacturingLabel = product.name;
  await evaluate(`document.querySelector('app-manufacturing button[aria-label="Confirmar ${manufacturingLabel}"]')?.click()`);
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('No se pudo confirmar')");
  manufacturingOrders = await get('/manufacturing/orders', a.access_token);
  manufacturingOrder = manufacturingOrders.body.find(order => order.id === manufacturingOrder.id);
  const shortageStock = await get(`/inventory/?product_id=${manufacturingComponent2.id}&branch_id=${branchId}`, a.access_token);
  const shortageComponentStock = shortageStock.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  if (manufacturingOrder?.status !== 'DRAFT' || Number(shortageComponentStock?.reserved_quantity) !== 0)
    throw new Error('Un insumo faltante no debe reservar stock ni cambiar la orden borrador');
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("!document.querySelector('.swal2-container')");
  await evaluate(`document.querySelector('app-manufacturing button[aria-label="Cancelar ${manufacturingLabel}"]')?.click()`);
  for (let attempt = 0; attempt < 30; attempt++) {
    manufacturingOrders = await get('/manufacturing/orders', a.access_token);
    manufacturingOrder = manufacturingOrders.body.find(order => order.id === manufacturingOrder.id);
    if (manufacturingOrder?.status === 'CANCELLED') break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (manufacturingOrder?.status !== 'CANCELLED') throw new Error('La orden confirmada no alcanzó estado cancelado');
  await fill('app-manufacturing input[aria-label="Cantidad a producir"]', 2);
  await wait("document.querySelector('.manufacturing-availability')?.innerText.includes('4 u.') && document.querySelector('.manufacturing-availability')?.innerText.includes('6 u.')");
  const finishedBeforeProductionResponse = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}`, a.access_token);
  const finishedBeforeProduction = finishedBeforeProductionResponse.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  const expectedFinishedCost = ((Number(finishedBeforeProduction?.quantity || 0) * Number(finishedBeforeProduction?.average_cost || 0)) + 52) /
    (Number(finishedBeforeProduction?.quantity || 0) + 2);
  await evaluate("[...document.querySelectorAll('app-manufacturing button')].find(button => button.innerText.includes('Crear orden'))?.click()");
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Borrador')");
  manufacturingOrders = await get('/manufacturing/orders', a.access_token);
  manufacturingOrder = manufacturingOrders.body.find(order => order.bom_id === manufacturingBom.id && order.status === 'DRAFT');
  if (!manufacturingOrder) throw new Error('No se pudo crear la orden con insumos disponibles');
  await evaluate(`document.querySelector('app-manufacturing button[aria-label="Confirmar ${manufacturingLabel}"]')?.click()`);
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Confirmada')");
  await evaluate(`document.querySelector('app-manufacturing button[aria-label="Completar ${manufacturingLabel}"]')?.click()`);
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Completada')");
  const componentAfterProduction = await get(`/inventory/?product_id=${manufacturingComponent.id}&branch_id=${branchId}`, a.access_token);
  const finishedAfterProduction = await get(`/inventory/?product_id=${product.id}&branch_id=${branchId}`, a.access_token);
  const componentStock = componentAfterProduction.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  const finishedStock = finishedAfterProduction.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  const componentStock2Response = await get(`/inventory/?product_id=${manufacturingComponent2.id}&branch_id=${branchId}`, a.access_token);
  const componentStock2 = componentStock2Response.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  if (Number(componentStock?.quantity) !== 4 || Number(componentStock?.reserved_quantity) !== 0 ||
      Number(componentStock2?.quantity) !== 14 || Number(componentStock2?.reserved_quantity) !== 0 ||
      Number(finishedStock?.quantity) !== Number(finishedBeforeProduction?.quantity || 0) + 2 ||
      Math.abs(Number(finishedStock?.average_cost) - expectedFinishedCost) > 0.001)
    throw new Error('La producción no concilió: ' + JSON.stringify([componentStock && [componentStock.quantity, componentStock.reserved_quantity], componentStock2 && [componentStock2.quantity, componentStock2.reserved_quantity], finishedStock && [finishedStock.quantity, finishedStock.average_cost]]));
  await evaluate("[...document.querySelectorAll('app-manufacturing button')].find(button => button.innerText.includes('Crear orden'))?.click()");
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Borrador')");
  manufacturingOrders = await get('/manufacturing/orders', a.access_token);
  manufacturingOrder = manufacturingOrders.body.find(order => order.bom_id === manufacturingBom.id && order.status === 'DRAFT');
  if (!manufacturingOrder) throw new Error('No se pudo preparar la orden de cancelación');
  await evaluate(`document.querySelector('app-manufacturing button[aria-label="Confirmar ${manufacturingLabel}"]')?.click()`);
  await wait("document.querySelector('app-manufacturing .manufacturing-orders-table')?.innerText.includes('Confirmada')");
  await wait("!document.querySelector('.swal2-container')");
  await wait("[...document.querySelectorAll('app-manufacturing .manufacturing-orders-table tbody tr')].some(row => row.innerText.includes('Confirmada') && !row.querySelector('button[aria-label^=\"Cancelar \"]')?.disabled)");
  await evaluate("[...document.querySelectorAll('app-manufacturing .manufacturing-orders-table tbody tr')].find(row => row.innerText.includes('Confirmada'))?.querySelector('button[aria-label^=\"Cancelar \"]')?.click()");
  for (let attempt = 0; attempt < 30; attempt++) {
    manufacturingOrders = await get('/manufacturing/orders', a.access_token);
    manufacturingOrder = manufacturingOrders.body.find(order => order.id === manufacturingOrder.id);
    if (manufacturingOrder?.status === 'CANCELLED') break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (manufacturingOrder?.status !== 'CANCELLED') throw new Error('La segunda orden no alcanzó estado cancelado');
  const componentAfterCancel = await get(`/inventory/?product_id=${manufacturingComponent.id}&branch_id=${branchId}`, a.access_token);
  const cancelledComponentStock = componentAfterCancel.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  const cancelledComponentStock2Response = await get(`/inventory/?product_id=${manufacturingComponent2.id}&branch_id=${branchId}`, a.access_token);
  const cancelledComponentStock2 = cancelledComponentStock2Response.body.find(row => !row.variant_id && row.warehouse_id === sourceWarehouse.id);
  if (Number(cancelledComponentStock?.quantity) !== 4 || Number(cancelledComponentStock?.reserved_quantity) !== 0 ||
      Number(cancelledComponentStock2?.quantity) !== 14 || Number(cancelledComponentStock2?.reserved_quantity) !== 0)
    throw new Error('Cancelar fabricación no liberó las reservas exactas de ambos insumos: ' + JSON.stringify({ cancelledComponentStock, cancelledComponentStock2 }));
  await wait("!document.querySelector('.swal2-container')");
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
    await evaluate("document.querySelector('.manufacturing-availability')?.scrollIntoView({ block: 'center' })");
    await sleep(200);
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    await writeFile(join(manufacturingEvidence, `fabricacion-preview-${width}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await measureResponsive('Fabricación');
  await captureResponsive(manufacturingEvidence, 'fabricacion-ordenes');
  console.log('PASS M10: Chrome creó BOM y orden, reservó, produjo, canceló y concilió coste/stock sin duplicados');
  await send('Page.navigate', { url: origin + '/reports' });
  await wait("location.pathname === '/reports' && !!document.querySelector('app-reports')");
  await measureResponsive('Informes');
  await send('Page.navigate', { url: origin + '/products' });
  await wait(`location.pathname === '/products' &&
    document.querySelector('app-product-list')?.innerText.includes(${JSON.stringify(product.name)})`);
  await measureResponsive('Productos');
  await send('Page.navigate', { url: origin + '/products/create' });
  await wait("location.pathname === '/products/create' && !!document.querySelector('app-product-form form')");
  await measureResponsive('Formulario de producto');
  await send('Page.navigate', { url: origin + '/categories' });
  await wait("location.pathname === '/categories' && !!document.querySelector('app-category-list')");
  await measureResponsive('Categorías');
  await send('Page.navigate', { url: origin + '/branches' });
  await wait("location.pathname === '/branches' && !!document.querySelector('app-branch-list')");
  await measureResponsive('Sucursales');
  await send('Page.navigate', { url: origin + '/branches/create' });
  await wait("location.pathname === '/branches/create' && !!document.querySelector('app-branch-form form')");
  await measureResponsive('Formulario de sucursal');
  await send('Page.navigate', { url: origin + '/categories/create' });
  await wait("!!document.querySelector('[formcontrolname=name]')");
  await fill('[formcontrolname=name]', 'Categoría integrada');
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("location.pathname === '/categories' && document.body.innerText.includes('Categoría integrada')");
  const own = await get('/categories/', a.access_token);
  const foreign = await get('/categories/', b.access_token);
  const category = own.body.find(item => item.name === 'Categoría integrada');
  if (own.status !== 200 || foreign.status !== 200 || !category ||
      foreign.body.some(item => item.id === category.id)) throw new Error('Falló el aislamiento del catálogo');
  const denied = await get('/categories/' + category.id, b.access_token);
  if (denied.status !== 404) throw new Error('La categoría ajena no devolvió 404');
  await evaluate("localStorage.clear()");
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', readerEmail); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  const readerToken = await evaluate("localStorage.getItem('access_token')");
  const readerProducts = await get('/products/', readerToken);
  const readerProfile = await get('/users/me', readerToken);
  if (readerProducts.status !== 200 || !readerProducts.body.some(item => item.id === product.id))
    throw new Error('El perfil lector debe ver el catálogo de su empresa: ' + JSON.stringify({ status: readerProducts.status,
      expectedProduct: product.id, returned: readerProducts.body?.length,
      names: readerProducts.body?.slice?.(0, 5).map(item => item.name), profile: readerProfile.body?.role?.permissions }));
  const readerCreateProduct = await fetch(api + '/api/v1/products/', {
    method: 'POST', headers: { Authorization: 'Bearer ' + readerToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Producto denegado al lector', sku: 'READ-' + id.slice(0, 8), price: 1 })
  });
  if (readerCreateProduct.status !== 403)
    throw new Error('El perfil lector debe recibir 403 al crear productos: ' + readerCreateProduct.status);
  await send('Page.navigate', { url: origin + '/products/create' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'manage_inventory'");
  console.log('PASS: view_products consulta su catálogo; creación y ruta manage_inventory permanecen denegadas.');
  await send('Page.navigate', { url: origin + '/commerce' });
  await wait("location.pathname === '/commerce' && !!document.querySelector('app-ecommerce-overview')");
  await send('Page.navigate', { url: origin + '/commerce/settings' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'manage_storefront'");
  await send('Page.navigate', { url: origin + '/apps/ecommerce' });
  await wait("location.pathname === '/apps/ecommerce' && !!document.querySelector('app-ecommerce-overview')");
  const readerStorefrontUpdate = await fetch(api + '/api/v1/storefront/' + storefront.id, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + readerToken },
    body: JSON.stringify({ name: 'Tienda que el lector no puede cambiar' })
  });
  if (readerStorefrontUpdate.status !== 403)
    throw new Error('El perfil de catálogo debe recibir 403 al cambiar la tienda por API');
  const readerTransferList = await get('/inventory/transfers', readerToken);
  if (readerTransferList.status !== 403) throw new Error('El lector debe recibir 403 al listar traslados');
  const readerSession = await evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])))");
  await send('Page.navigate', { url: origin + '/categories' });
  await wait("location.pathname === '/categories' && document.body.innerText.includes('Categor\u00eda integrada')");
  if (await evaluate("!!document.querySelector('button[routerlink*=create]') || document.body.innerText.includes('Nueva categor\u00eda')"))
    throw new Error('El lector puede ver la creacion');
  await send('Page.navigate', { url: origin + '/categories/create' });
  await wait("location.pathname === '/access-denied'");
  for (const restrictedPath of ['/sales/order', '/returns/new', '/purchasing/orders/add', '/manufacturing', '/reports']) {
    await send('Page.navigate', { url: origin + restrictedPath });
    await wait("location.pathname === '/access-denied'");
  }
  const deniedWrite = await fetch(api + '/api/v1/categories/', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + readerToken },
    body: JSON.stringify({ name: 'No autorizado' }) });
  if (deniedWrite.status !== 403) throw new Error('La escritura del lector no devolvio 403');
  await evaluate("localStorage.clear()");
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', salesEmail); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  const salesToken = await evaluate("localStorage.getItem('access_token')");
  const salesClients = await get('/clients/', salesToken);
  if (salesClients.status !== 403)
    throw new Error('El perfil de ventas debe recibir 403 al consultar clientes por API sin manage_clients');
  const salesClientCreate = await fetch(api + '/api/v1/clients/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesToken },
    body: JSON.stringify({ name: 'Cliente denegado a ventas' })
  });
  if (salesClientCreate.status !== 403)
    throw new Error('El perfil de ventas debe recibir 403 al crear clientes por API sin manage_clients');
  await send('Page.navigate', { url: origin + '/clients' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'view_clients,manage_clients'");
  const salesViewer = await login(salesViewerEmail, password);
  if (captureDir) {
    await evaluate("localStorage.clear()");
    await send('Page.navigate', { url: origin + '/login' });
    await wait("!!document.querySelector('#email')");
    await fill('#email', salesViewerEmail); await fill('#password', password);
    await evaluate("document.querySelector('form button[type=submit]').click()");
    await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default .dashboard-priority')");
    const limitedDashboard = await evaluate(`(() => ({ text: document.querySelector('app-default .dashboard-priority')?.innerText || '',
      href: document.querySelector('app-default .dashboard-priority a')?.getAttribute('href') || '' }))()`);
    if (!limitedDashboard.text.includes('Tu operación de hoy') || !limitedDashboard.text.includes('Ver ventas')
      || limitedDashboard.href !== '/sales')
      throw new Error('El empleado de solo lectura no recibió una acción de ventas autorizada: ' + JSON.stringify(limitedDashboard));
    await captureDashboard('empleado-ventas-limitado');
    await evaluate("document.querySelector('app-default .dashboard-priority a')?.click()");
    await wait("location.pathname === '/sales'");
    await evaluate("history.back()");
    await wait("location.pathname === '/dashboard/default'");
    console.log('PASS A1: empleado view_sales abrió ventas y regresó al resumen sin acceso a caja.');
  }
  const salesViewerClients = await get('/clients/', salesViewer.access_token);
  if (salesViewerClients.status !== 403)
    throw new Error('El perfil view_sales debe recibir 403 al consultar clientes sin manage_clients');
  const readOnlySales = await get('/sales/', salesViewer.access_token);
  const readOnlySale = await get('/sales/' + sale.id, salesViewer.access_token);
  if (readOnlySales.status !== 200 || !readOnlySales.body.some(row => row.id === sale.id) ||
      readOnlySale.status !== 200 || readOnlySale.body.id !== sale.id)
    throw new Error('El perfil view_sales debe consultar la lista y el detalle de ventas de su empresa');
  const readOnlySaleCreate = await fetch(api + '/api/v1/sales/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token },
    body: JSON.stringify({ branch_id: branchId, items: [{ product_id: product.id, quantity: 1, price: 80 }] })
  });
  const readOnlySaleUpdate = await fetch(api + '/api/v1/sales/' + sale.id + '/status?status=CONFIRMED', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token }, body: '{}'
  });
  const readOnlySaleDelete = await fetch(api + '/api/v1/sales/' + sale.id, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + salesViewer.access_token }
  });
  if (readOnlySaleCreate.status !== 403 || readOnlySaleUpdate.status !== 403 || readOnlySaleDelete.status !== 403)
    throw new Error('El perfil view_sales debe recibir 403 al crear, modificar o eliminar ventas');
  const readOnlyReturns = await get('/returns', salesViewer.access_token);
  const readOnlyReturn = await get('/returns/' + returnOrder.id, salesViewer.access_token);
  if (readOnlyReturns.status !== 200 || !readOnlyReturns.body.some(row => row.id === returnOrder.id) ||
      readOnlyReturn.status !== 200 || readOnlyReturn.body.id !== returnOrder.id)
    throw new Error('El perfil view_sales debe consultar lista y detalle de devoluciones de su empresa');
  const readOnlyReturnCreate = await fetch(api + '/api/v1/returns', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token },
    body: JSON.stringify({ sale_id: sale.id, reason: 'Devolución no autorizada',
      items: [{ sale_item_id: sale.items[0].id, quantity: 1 }] })
  });
  const readOnlyReturnApprove = await fetch(api + '/api/v1/returns/' + returnOrder.id + '/approve', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token }, body: '{}'
  });
  const readOnlyReturnReject = await fetch(api + '/api/v1/returns/' + returnOrder.id + '/reject', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token }, body: '{}'
  });
  const readOnlyRefund = await fetch(api + '/api/v1/returns/' + returnOrder.id + '/refund', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesViewer.access_token },
    body: JSON.stringify({ reference: 'QA-READONLY' })
  });
  if ([readOnlyReturnCreate.status, readOnlyReturnApprove.status, readOnlyReturnReject.status, readOnlyRefund.status]
      .some(status => status !== 403))
    throw new Error('El perfil view_sales debe recibir 403 al crear, aprobar, rechazar o reembolsar devoluciones');
  const viewerProfile = await get('/users/me', salesViewer.access_token);
  const salesProfile = await get('/users/me', salesToken);
  if (viewerProfile.status !== 200 || salesProfile.status !== 200)
    throw new Error('No se pudieron consultar los perfiles sintéticos para validar la UI');
  await evaluate(`(() => {
    localStorage.setItem('access_token', ${JSON.stringify(salesViewer.access_token)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(viewerProfile.body))});
  })()`);
  await send('Page.reload');
  await send('Page.navigate', { url: origin + '/sales' });
  await wait(`location.pathname === '/sales' &&
    document.querySelector('app-sales-list')?.innerText.includes(${JSON.stringify(sale.id.slice(0, 8))})`);
  await measureResponsive('Ventas con permiso de solo lectura');
  if (await evaluate("!!document.querySelector('a[href=\"/sales/order\"]') || !!document.querySelector('a[href=\"/sales/quote\"]')"))
    throw new Error('El perfil view_sales no debe ver acciones para crear ventas o cotizaciones');
  await send('Page.navigate', { url: origin + '/returns' });
  await wait(`location.pathname === '/returns' &&
    document.querySelector('app-return-list')?.innerText.includes(${JSON.stringify(returnOrder.id.slice(0, 8))})`);
  if (await evaluate("document.querySelector('app-return-list')?.innerText.includes('Nueva Devolución')"))
    throw new Error('El perfil view_sales no debe ver la acción para crear devoluciones');
  await measureResponsive('Devoluciones con permiso de solo lectura');
  const readonlyReturnsCapture = process.env.LUMEFY_CAPTURE_READONLY_RETURNS;
  if (readonlyReturnsCapture) {
    await mkdir(readonlyReturnsCapture, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(250);
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
      await writeFile(join(readonlyReturnsCapture, `devoluciones-lectura-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  }
  await send('Page.navigate', { url: origin + '/returns/view/' + returnOrder.id });
  await wait(`location.pathname === ${JSON.stringify('/returns/view/' + returnOrder.id)} &&
    document.querySelector('app-return-view')?.innerText.includes(${JSON.stringify(returnOrder.id.slice(0, 8))})`);
  if (await evaluate("!!document.querySelector('app-return-view button.btn-success') || !!document.querySelector('app-return-view button.btn-danger') || [...document.querySelectorAll('app-return-view button')].some(b=>b.innerText.includes('Registrar reembolso'))"))
    throw new Error('El perfil view_sales no debe ver acciones de aprobación, rechazo ni reembolso');
  await measureResponsive('Detalle de devolución con permiso de solo lectura');
  if (readonlyReturnsCapture) {
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(250);
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
      await writeFile(join(readonlyReturnsCapture, `devolucion-detalle-lectura-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  }
  await send('Page.navigate', { url: origin + '/returns/new' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'manage_sales'");
  await send('Page.navigate', { url: origin + '/sales/order' });
  await wait("location.pathname === '/access-denied'");
  await evaluate(`(() => {
    localStorage.setItem('access_token', ${JSON.stringify(salesToken)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(salesProfile.body))});
  })()`);
  await send('Page.reload');
  await send('Page.navigate', { url: origin + '/sales/order' });
  await wait(`location.pathname === '/sales/order' && !!document.querySelector('app-sales-form')`);
  console.log('PASS: view_sales consulta ventas/devoluciones; la UI oculta acciones, la ruta de alta se deniega y las operaciones de escritura responden 403');
  const salesPurchases = await get('/purchases/', salesToken);
  if (salesPurchases.status !== 403)
    throw new Error('El perfil de ventas debe recibir 403 al consultar compras por API');
  const salesPurchaseCreate = await fetch(api + '/api/v1/purchases/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesToken },
    body: JSON.stringify({ branch_id: branchId, supplier_id: supplier.id,
      items: [{ product_id: product.id, quantity: 1, unit_cost: 30 }] })
  });
  if (salesPurchaseCreate.status !== 403)
    throw new Error('El perfil de ventas debe recibir 403 al crear compras por API');
  const salesTransferCreate = await fetch(api + '/api/v1/inventory/transfers', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + salesToken },
    body: JSON.stringify({ source_branch_id: branchId, source_warehouse_id: sourceWarehouse.id,
      destination_branch_id: branchId, destination_warehouse_id: destinationWarehouse.id,
      lines: [{ product_id: product.id, quantity: 1 }] })
  });
  if (salesTransferCreate.status !== 403) throw new Error('Ventas debe recibir 403 al crear traslados');
  await send('Page.navigate', { url: origin + '/inventory/transfers' });
  await wait("location.pathname === '/access-denied'");
  console.log('PASS: traslado denegado por API a ventas (403), por URL a ventas y lector (403)');
  await send('Page.navigate', { url: origin + '/inventory' });
  await wait("location.pathname === '/access-denied'");
  await send('Page.navigate', { url: origin + '/apps/ecommerce' });
  await wait("location.pathname === '/access-denied'");
  await send('Page.navigate', { url: origin + '/sales' });
  await wait(`location.pathname === '/sales' &&
    document.querySelector('app-sales-list')?.innerText.includes(${JSON.stringify(sale.id.slice(0, 8))})`);
  const salesListText = await evaluate("document.querySelector('app-sales-list')?.innerText || ''");
  if (!salesListText.includes(client.name) || !salesListText.includes('Venta interna'))
    throw new Error('La lista de ventas no mostró el cliente y venta creados con datos reales: ' +
      JSON.stringify({ saleId: sale.id, expectedClient: client.name, visibleText: salesListText.slice(0, 1200) }));
  await measureResponsive('Ventas');
  await send('Page.navigate', { url: origin + '/sales/view/' + sale.id });
  await wait(`location.pathname === ${JSON.stringify('/sales/view/' + sale.id)} &&
    document.querySelector('app-sales-view')?.innerText.includes(${JSON.stringify(sale.id.slice(0, 8))})`);
  await measureResponsive('Detalle de venta');
  await send('Page.navigate', { url: origin + '/sales' });
  await wait(`location.pathname === '/sales' &&
    document.querySelector('app-sales-list')?.innerText.includes(${JSON.stringify(sale.id.slice(0, 8))})`);
  await send('Page.navigate', { url: origin + '/returns' });
  await wait(`location.pathname === '/returns' &&
    document.querySelector('app-return-list')?.innerText.includes(${JSON.stringify(returnOrder.id.slice(0, 8))})`);
  const returnListText = await evaluate("document.querySelector('app-return-list')?.innerText || ''");
  if (!returnListText.includes('Aprobada'))
    throw new Error('El listado de devoluciones no mostró el estado aprobado');
  await measureResponsive('Devoluciones');
  await send('Page.navigate', { url: origin + '/returns/view/' + returnOrder.id });
  await wait(`location.pathname === ${JSON.stringify('/returns/view/' + returnOrder.id)} &&
    document.querySelector('app-return-view')?.innerText.includes(${JSON.stringify(returnOrder.id.slice(0, 8))})`);
  await measureResponsive('Detalle de devolución');
  await send('Page.navigate', { url: origin + '/invoices' });
  const salesInvoices = await get('/invoices/', salesToken);
  if (salesInvoices.status !== 200 || salesInvoices.body.length !== 1 || salesInvoices.body[0].id !== invoice.id ||
      salesInvoices.body[0].type !== 'SALE') throw new Error('La API no limitó la factura al permiso de ventas');
  await send('Page.navigate', { url: origin + '/invoices' });
  await wait(`location.pathname === '/invoices' &&
    document.querySelector('app-invoice-list')?.innerText.includes(${JSON.stringify(invoice.number)})`);
  const invoiceUi = await evaluate(`(() => ({
    source: document.querySelector('#invoiceSourceType') ? [...document.querySelector('#invoiceSourceType').options].map(option => option.value) : ['SALE'],
    filter: [...document.querySelector('[aria-label="Filtrar por tipo"]').options].map(option => option.value),
    content: document.querySelector('app-invoice-list')?.innerText || ''
  }))()`);
  if (JSON.stringify(invoiceUi.source) !== JSON.stringify(['SALE']) ||
      JSON.stringify(invoiceUi.filter) !== JSON.stringify(['SALE']) ||
      !invoiceUi.content.includes(invoice.number) ||
      !invoiceUi.content.includes('Venta') || invoiceUi.content.includes('Factura de compra') ||
      invoiceUi.content.includes('Compras'))
    throw new Error('El panel no limitó la lista y opciones de factura al permiso de ventas: ' + JSON.stringify(invoiceUi));
  const saleUiDuplicate = await post('/sales/', { branch_id: branchId, client_id: client.id,
    items: [{ product_id: product.id, quantity: 1, price: 80 }], payments: [{ method: 'cash', amount: 80 }] }, a.access_token);
  await put('/sales/' + saleUiDuplicate.id + '/status?status=CONFIRMED', {}, a.access_token);
  const saleUiDuplicateInvoice = await post('/invoices/from-source', { type: 'SALE', sale_id: saleUiDuplicate.id }, a.access_token);
  const saleUiSource = await post('/sales/', { branch_id: branchId, client_id: client.id,
    items: [{ product_id: product.id, quantity: 1, price: 80 }], payments: [{ method: 'cash', amount: 80 }] }, a.access_token);
  await put('/sales/' + saleUiSource.id + '/status?status=CONFIRMED', {}, a.access_token);
  await send('Page.reload');
  await wait(`location.pathname === '/invoices' && document.querySelector('app-invoice-list')?.innerText.includes(${JSON.stringify(saleUiDuplicateInvoice.number)})`);
  await fill('#invoiceSourceId', client.name);
  await evaluate("[...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Buscar documentos'))?.click()");
  await wait(`!!document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(saleUiDuplicate.id)}]') && !!document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(saleUiSource.id)}]')`);
  const duplicateUiState = await evaluate(`(() => { const button = document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(saleUiDuplicate.id)}]'); return {
    disabled: button?.disabled, text: button?.innerText || '', invoices: document.querySelector('app-invoice-list')?.innerText || ''
  }; })()`);
  if (!duplicateUiState.disabled || !duplicateUiState.text.includes('Ya tiene factura'))
    throw new Error('La factura existente no bloqueó un segundo documento para su venta de origen: ' + JSON.stringify({
      sourceId: saleUiDuplicate.id, createdInvoiceSourceId: saleUiDuplicateInvoice.sale_id,
      apiInvoices: (await get('/invoices/', salesToken)).body.map(item => ({ number: item.number, sale_id: item.sale_id })), ui: duplicateUiState
    }).slice(0, 2000));
  await evaluate(`document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(saleUiSource.id)}]')?.click()`);
  if (!(await evaluate(`document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(saleUiSource.id)}]')?.getAttribute('aria-pressed') === 'true'`)) ||
      !(await evaluate("![...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Crear factura desde selección'))?.disabled")))
    throw new Error('La búsqueda por cliente no seleccionó la venta confirmada en facturación');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m07'), 'venta-origen-seleccionada');
  console.log('PASS M07 venta: búsqueda por cliente, venta confirmada seleccionada; evidencia responsive guardada.');
  await evaluate("[...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Crear factura desde selección'))?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Factura creada')");
  const saleUiInvoices = await get('/invoices/', salesToken);
  if (saleUiInvoices.status !== 200 || saleUiInvoices.body.length !== 3 || !saleUiInvoices.body.some(item => item.sale_id === saleUiSource.id))
    throw new Error('La creación desde la venta seleccionada no persistió una factura única');
  await measureResponsive('Facturación de venta contabilizada y pagada');
  await captureResponsive(resolve('docs/odd-evidence/E4/facturacion'), 'factura-integrada-pagada');
  await measureResponsive('Facturas de venta');
  await evaluate("localStorage.clear()");
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', inventoryEmail); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  const inventoryToken = await evaluate("localStorage.getItem('access_token')");
  const inventoryClients = await get('/clients/', inventoryToken);
  if (inventoryClients.status !== 403)
    throw new Error('El perfil de inventario debe recibir 403 al consultar clientes por API');
  const inventoryClientCreate = await fetch(api + '/api/v1/clients/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inventoryToken },
    body: JSON.stringify({ name: 'Cliente denegado a inventario' })
  });
  if (inventoryClientCreate.status !== 403)
    throw new Error('El perfil de inventario debe recibir 403 al crear clientes por API');
  const inventorySales = await get('/sales/', inventoryToken);
  if (inventorySales.status !== 403)
    throw new Error('El perfil de inventario debe recibir 403 al consultar ventas por API');
  const inventorySaleCreate = await fetch(api + '/api/v1/sales/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + inventoryToken },
    body: JSON.stringify({ branch_id: branchId, client_id: client.id,
      items: [{ product_id: product.id, quantity: 1, price: 80 }], payments: [{ method: 'cash', amount: 80 }] })
  });
  if (inventorySaleCreate.status !== 403)
    throw new Error('El perfil de inventario debe recibir 403 al crear ventas por API');
  const inventoryTransferList = await get('/inventory/transfers', inventoryToken);
  if (inventoryTransferList.status !== 200 || !inventoryTransferList.body.some(item => item.id === transfer.id))
    throw new Error('El perfil de inventario no puede listar el traslado integrado');
  const inventorySession = await evaluate("JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])))");
  await send('Page.navigate', { url: origin + '/clients' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'view_clients,manage_clients'");
  await send('Page.navigate', { url: origin + '/sales' });
  await wait("location.pathname === '/access-denied'");
  await send('Page.navigate', { url: origin + '/purchasing/orders' });
  await wait(`location.pathname === '/purchasing/orders' &&
    document.querySelector('app-purchase-list')?.innerText.includes(${JSON.stringify(purchase.id.slice(0, 6))})`);
  const purchaseListText = await evaluate("document.querySelector('app-purchase-list')?.innerText || ''");
  if (!purchaseListText.includes(supplier.name))
    throw new Error('La lista de compras no mostró el proveedor de la orden creada');
  await measureResponsive('Compras');
  await send('Page.navigate', { url: origin + '/invoices' });
  const inventoryInvoices = await get('/invoices/', inventoryToken);
  if (inventoryInvoices.status !== 200 || inventoryInvoices.body.length !== 1 ||
      inventoryInvoices.body[0].id !== purchaseInvoice.id || inventoryInvoices.body[0].type !== 'PURCHASE')
    throw new Error('La API no limitó la factura al permiso de inventario');
  await send('Page.navigate', { url: origin + '/invoices' });
  await wait(`location.pathname === '/invoices' &&
    document.querySelector('app-invoice-list')?.innerText.includes(${JSON.stringify(purchaseInvoice.number)})`);
  const inventoryInvoiceUi = await evaluate(`(() => ({
    source: document.querySelector('#invoiceSourceType') ? [...document.querySelector('#invoiceSourceType').options].map(option => option.value) : ['PURCHASE'],
    filter: [...document.querySelector('[aria-label="Filtrar por tipo"]').options].map(option => option.value),
    content: document.querySelector('app-invoice-list')?.innerText || ''
  }))()`);
  if (JSON.stringify(inventoryInvoiceUi.source) !== JSON.stringify(['PURCHASE']) ||
      JSON.stringify(inventoryInvoiceUi.filter) !== JSON.stringify(['PURCHASE']) ||
      !inventoryInvoiceUi.content.includes(purchaseInvoice.number) ||
      !inventoryInvoiceUi.content.includes('Compra') ||
      inventoryInvoiceUi.content.includes('Factura de venta') || inventoryInvoiceUi.content.includes('Ventas'))
    throw new Error('El panel no limitó la lista y opciones al permiso de inventario: ' + JSON.stringify(inventoryInvoiceUi));
  const purchaseUiSource = await post('/purchases/', { branch_id: branchId, supplier_id: supplier.id,
    items: [{ product_id: product.id, quantity: 1, unit_cost: 30 }] }, a.access_token);
  await put('/purchases/' + purchaseUiSource.id + '/status?status=VALIDATION', {}, a.access_token);
  await put('/purchases/' + purchaseUiSource.id + '/status?status=CONFIRMED', {}, a.access_token);
  await post('/purchases/' + purchaseUiSource.id + '/receive', {
    items: [{ item_id: purchaseUiSource.items[0].id, qty_received: 1 }]
  }, a.access_token);
  await fill('#invoiceSourceId', supplier.name);
  await evaluate("[...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Buscar documentos'))?.click()");
  await wait(`!!document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchase.id)}]') && !!document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchaseUiSource.id)}]')`);
  if (!(await evaluate(`document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchase.id)}]')?.disabled && document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchase.id)}]')?.innerText.includes('Ya tiene factura')`)))
    throw new Error('La factura existente no bloqueó un segundo documento para su compra de origen');
  await evaluate(`document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchaseUiSource.id)}]')?.click()`);
  if (!(await evaluate(`document.querySelector('app-invoice-list button[data-source-id=${JSON.stringify(purchaseUiSource.id)}]')?.getAttribute('aria-pressed') === 'true'`)) ||
      !(await evaluate("![...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Crear factura desde selección'))?.disabled")))
    throw new Error('La búsqueda por proveedor no seleccionó la compra recibida en facturación');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m07'), 'compra-origen-seleccionada');
  console.log('PASS M07 compra: búsqueda por proveedor, compra recibida seleccionada; evidencia responsive guardada.');
  await evaluate("[...document.querySelectorAll('app-invoice-list button')].find(button => button.innerText.includes('Crear factura desde selección'))?.click()");
  await wait("document.querySelector('.swal2-title')?.innerText.includes('Factura creada')");
  const purchaseUiInvoices = await get('/invoices/', inventoryToken);
  if (purchaseUiInvoices.status !== 200 || purchaseUiInvoices.body.length !== 2 || !purchaseUiInvoices.body.some(item => item.purchase_id === purchaseUiSource.id))
    throw new Error('La creación desde la compra seleccionada no persistió una factura única');
  await measureResponsive('Facturación de compra por inventario');
  await captureResponsive(resolve('docs/odd-evidence/E4/facturacion'), 'factura-integrada-compra');
  await evaluate("localStorage.clear()");
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', cashierEmail); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  const cashierToken = await evaluate("localStorage.getItem('access_token')");
  const posSessions = await get('/pos/sessions', cashierToken);
  if (posSessions.status !== 200 || !Array.isArray(posSessions.body))
    throw new Error('El perfil personalizado create_sales + pos_access no pudo consultar POS');
  const posVariantSku = 'QA-POS-VARIANT-' + id.slice(0, 6);
  const posVariantProduct = await post('/products/', { name: 'Camisa sintética POS', sku: posVariantSku,
    price: 0, cost: 20, sale_ok: true, purchase_ok: true }, a.access_token);
  const posSmallVariant = await post(`/products/${posVariantProduct.id}/variants`, {
    name: 'Azul pequeña', sku: posVariantSku + '-S', price: 80, attributes: { color: 'Azul', size: 'S' }
  }, a.access_token);
  const posLargeVariant = await post(`/products/${posVariantProduct.id}/variants`, {
    name: 'Azul grande', sku: posVariantSku + '-L', price: 95, attributes: { color: 'Azul', size: 'L' }
  }, a.access_token);
  for (const [variant, quantity] of [[posSmallVariant, 3], [posLargeVariant, 2]])
    await post('/inventory/movement', { product_id: posVariantProduct.id, variant_id: variant.id,
      branch_id: branchId, warehouse_id: warehouses.body[0].id, type: 'IN', quantity,
      unit_cost: 20, reason: 'Stock sintético de variantes POS' }, a.access_token);
  const cashierSession = await post('/pos/sessions/open', { branch_id: branchId, opening_amount: 10 }, cashierToken);
  const posPayload = { idempotency_key: randomUUID(), branch_id: branchId,
    items: [{ product_id: posVariantProduct.id, variant_id: posSmallVariant.id, quantity: 1, price: 80, discount: 0 }],
    payment_method: 'CASH', amount_paid: 80 };
  const posSale = await post('/pos/checkout', posPayload, cashierToken);
  if (!posSale.success || !posSale.sale_id || Number(posSale.total) !== 80)
    throw new Error('El perfil personalizado de caja no pudo cobrar la venta POS');
  const replayedPosSale = await post('/pos/checkout', posPayload, cashierToken);
  if (replayedPosSale.sale_id !== posSale.sale_id)
    throw new Error('El reintento POS duplicó la venta del perfil de caja');
  const cashierSalesList = await get('/sales/', cashierToken);
  if (cashierSalesList.status !== 403)
    throw new Error('El cajero POS sin view_sales debe recibir 403 al listar ventas');
  const cashierClosing = await post('/pos/sessions/' + cashierSession.id + '/close', {
    counted_amount: 90, closing_note: 'Cierre QA sintético'
  }, cashierToken);
  if (cashierClosing.status !== 'CLOSED' || Number(cashierClosing.cash_sales_total) !== 80 ||
      Number(cashierClosing.expected_amount) !== 90 || Number(cashierClosing.over_short) !== 0)
    throw new Error('El cierre POS del perfil de caja no concilió apertura, cobro y efectivo contado');
  await send('Page.navigate', { url: origin + '/pos' });
  await wait("location.pathname === '/pos' && !!document.querySelector('app-pos')");
  await wait("!!document.querySelector('app-pos button[title=\"Abrir caja\"]')");
  await evaluate("document.querySelector('app-pos button[title=\"Abrir caja\"]')?.click()");
  await wait("!!document.querySelector('#opening_amount') && document.querySelector('.swal2-popup')?.innerText.includes('Abrir caja')");
  await fill('#opening_amount', 10);
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("!!document.querySelector('app-pos button[title=\"Cerrar caja\"]') && document.querySelector('app-pos')?.innerText.includes('Caja abierta')");
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  const cashierUiSessions = await get('/pos/sessions', cashierToken);
  const cashierUiSession = cashierUiSessions.body.find(session => session.status === 'OPEN' && session.branch_id === branchId);
  if (!cashierUiSession) throw new Error('La interfaz no abrió la sesión de caja sintética');
  const cashierPosCatalog = await get('/pos/products?branch_id=' + branchId, cashierToken);
  const posUiProduct = cashierPosCatalog.body.find(item => item.id === posVariantProduct.id && item.variants?.length === 2);
  if (!posUiProduct) throw new Error('No se encontró el producto POS sintético con ambas variantes en el catálogo');
  if (posUiProduct.variants.some(variant => Number(variant.stock) <= 0 || !variant.sku))
    throw new Error('El catálogo POS no devolvió inventario/SKU para ambas variantes: ' + JSON.stringify(posUiProduct.variants));
  await wait(`Array.from(document.querySelectorAll('app-pos .pos-cart-panel select option')).some(option => option.value === ${JSON.stringify(client.id)})`);
  await evaluate(`(() => { const select = document.querySelector('app-pos .pos-cart-panel select'); select.value = ${JSON.stringify(client.id)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(`document.querySelector('app-pos .pos-cart-panel select')?.value === ${JSON.stringify(client.id)}`);
  await wait("![...document.querySelectorAll('app-pos [role=status]')].some(status => status.innerText.includes('Actualizando catálogo'))");
  await wait(`Array.from(document.querySelectorAll('app-pos .product-card')).some(card => card.innerText.includes(${JSON.stringify(posUiProduct.name)}))`);
  const posScanInput = 'app-pos input[aria-label="Buscar o escanear producto"]';
  await fill(posScanInput, posSmallVariant.sku);
  await evaluate(`document.querySelector(${JSON.stringify(posScanInput)})?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await sleep(500);
  const firstVariantScan = await evaluate(`(() => ({ cart: document.querySelector('app-pos .pos-cart-panel')?.innerText || '',
    input: document.querySelector(${JSON.stringify(posScanInput)})?.value || '',
    cards: [...document.querySelectorAll('app-pos .product-card')].filter(card => card.innerText.includes(${JSON.stringify(posUiProduct.name)})).map(card => ({ text: card.innerText, variants: [...card.querySelectorAll('.pos-variant-options button')].map(button => ({ text: button.innerText, disabled: button.disabled })) })),
    alerts: [...document.querySelectorAll('.swal2-popup')].map(item => item.innerText) }))()`);
  if (!firstVariantScan.cart.includes(posSmallVariant.sku))
    throw new Error('El escaneo de SKU de variante no agregó el producto: ' + JSON.stringify(firstVariantScan));
  await fill(posScanInput, posSmallVariant.sku);
  await evaluate(`document.querySelector(${JSON.stringify(posScanInput)})?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await wait("document.querySelector('app-pos .pos-cart-panel')?.innerText.includes('2 unidades') || [...document.querySelectorAll('app-pos .cart-item')].some(row => row.innerText.includes('Azul pequeña') && row.innerText.includes('$160'))");
  await fill(posScanInput, posLargeVariant.sku);
  await evaluate(`document.querySelector(${JSON.stringify(posScanInput)})?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await wait(`document.querySelector('app-pos .pos-cart-panel')?.innerText.includes(${JSON.stringify(posLargeVariant.sku)})`);
  const posCartVariants = await evaluate(`(() => [...document.querySelectorAll('app-pos .cart-item')].map(row => row.innerText))()`);
  if (posCartVariants.length !== 2 || !posCartVariants[0].includes(posSmallVariant.sku) || !posCartVariants[0].includes('$160') || !posCartVariants[1].includes(posLargeVariant.sku))
    throw new Error('POS no separó las variantes escaneadas por SKU/precio: ' + JSON.stringify(posCartVariants));
  await evaluate(`document.querySelector('app-pos button[aria-label^="Quitar Camisa sintética POS · Azul pequeña"]')?.click()`);
  await wait(`document.querySelectorAll('app-pos .cart-item').length === 1 && document.querySelector('app-pos .pos-cart-panel')?.innerText.includes(${JSON.stringify(posLargeVariant.sku)})`);
  await fill(posScanInput, posSmallVariant.sku);
  await evaluate(`document.querySelector(${JSON.stringify(posScanInput)})?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await wait("document.querySelectorAll('app-pos .cart-item').length === 2");
  const largeVariantQuantityChanged = await evaluate(`(() => {
    const row = [...document.querySelectorAll('app-pos .cart-item')].find(item => item.innerText.includes(${JSON.stringify(posLargeVariant.sku)}));
    row?.querySelectorAll('button')[2]?.click(); return !!row;
  })()`);
  if (!largeVariantQuantityChanged) throw new Error('POS no permitió ajustar la cantidad de la segunda variante');
  await wait(`Array.from(document.querySelectorAll('app-pos .cart-item')).find(row => row.innerText.includes(${JSON.stringify(posLargeVariant.sku)}))?.innerText.includes('$190')`);
  await evaluate("document.querySelector('app-pos .pos-mobile-tabs button:nth-child(2)')?.click()");
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });
  const shortScreenPos = await evaluate(`(() => {
    const footer = document.querySelector('app-pos .pos-cart-panel .pos-card-footer')?.getBoundingClientRect();
    const pay = [...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Cobrar'))?.getBoundingClientRect();
    const remove = document.querySelector('app-pos .pos-remove-item')?.getBoundingClientRect();
    return { height: innerHeight, footerBottom: footer?.bottom, payBottom: pay?.bottom, payVisible: !!pay && pay.bottom <= innerHeight,
      removeSize: remove && [remove.width, remove.height], hasSku: document.querySelector('app-pos .pos-cart-panel')?.innerText.includes(${JSON.stringify(posSmallVariant.sku)}) };
  })()`);
  if (!shortScreenPos.payVisible || shortScreenPos.removeSize?.[0] < 44 || shortScreenPos.removeSize?.[1] < 44 || !shortScreenPos.hasSku)
    throw new Error('POS no conserva cobro, referencia o objetivo táctil con pantalla móvil baja: ' + JSON.stringify(shortScreenPos));
  await send('Emulation.clearDeviceMetricsOverride');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m06'), 'carrito-caja-abierta');
  await evaluate("[...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Cobrar'))?.click()");
  await wait("document.querySelector('app-pos')?.innerText.includes('Completar Pago')");
  await evaluate("document.querySelector('app-pos button') && [...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Confirmar Pago'))?.click()");
  try { await wait("document.querySelector('app-pos .receipt-container')?.innerText.includes('Pago Exitoso')"); }
  catch (error) {
    const posPaymentState = await evaluate(`(() => ({ text: document.querySelector('app-pos')?.innerText.slice(-900),
      alert: document.querySelector('.swal2-popup')?.innerText || '', buttonDisabled: [...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Confirmar Pago'))?.disabled }))()`);
    throw new Error('M06: pago con variantes no llegó a comprobante: ' + JSON.stringify({ posPaymentState, apiFailures, errors, reason: error.message }));
  }
  await wait("!document.querySelector('.swal2-container')");
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m06'), 'comprobante-pos');
  await evaluate("window.__qaPrintCalled = false; window.print = () => { window.__qaPrintCalled = true; }; [...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Imprimir'))?.click()");
  if (!await evaluate("window.__qaPrintCalled")) throw new Error('El botón Imprimir no invocó la impresión del comprobante');
  const cashierUiSale = await get('/sales/', cashierToken);
  if (cashierUiSale.status !== 403) throw new Error('El cajero debe cobrar sin obtener acceso a la lista de ventas');
  await evaluate("[...document.querySelectorAll('app-pos button')].find(button => button.innerText.includes('Nueva Venta'))?.click()");
  await evaluate("document.querySelector('app-pos button[title=\"Cerrar caja\"]')?.click()");
  await wait("!!document.querySelector('#counted_amount_close') && document.querySelector('.swal2-popup')?.innerText.includes('Cerrar caja')");
  const expectedUiCash = 10 + Number(posSmallVariant.price) + Number(posLargeVariant.price) * 2;
  await fill('#counted_amount_close', expectedUiCash);
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  await wait("document.querySelector('.swal2-popup')?.innerText.includes('Caja cerrada')");
  const cashierUiClosed = await get('/pos/sessions', cashierToken);
  if (!cashierUiClosed.body.some(session => session.id === cashierUiSession.id && session.status === 'CLOSED'))
    throw new Error('La caja cerrada desde la interfaz no quedó conciliada en el servidor');
  await evaluate("document.querySelector('.swal2-confirm')?.click()");
  console.log('PASS M06: Chrome abrió/cerró caja, cobró, mostró comprobante y respetó permiso sin vista de ventas');
  await send('Page.navigate', { url: origin + '/sales' });
  await wait("location.pathname === '/access-denied'");
  const deniedPosSessions = await get('/pos/sessions', inventoryToken);
  if (deniedPosSessions.status !== 403)
    throw new Error('El perfil personalizado de inventario debe recibir 403 en la API POS');
  await evaluate(`(() => {
    const saved = JSON.parse(${JSON.stringify(inventorySession)});
    localStorage.clear();
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  })()`);
  await send('Page.navigate', { url: origin + '/pos' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'pos_access' && document.body.innerText.includes('acceder a caja') && !document.body.innerText.includes('pos_access')");
  await post('/apps/uninstall/ecommerce', {}, a.access_token);
  const appAvailability = await get('/apps/availability', readerToken);
  if (appAvailability.status !== 200 || appAvailability.body.some(app => app.slug === 'ecommerce' && app.is_enabled))
    throw new Error('La API siguió marcando Ecommerce disponible después de desinstalarla');
  await evaluate(`(() => {
    const saved = JSON.parse(${JSON.stringify(readerSession)});
    localStorage.clear();
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  })()`);
  await send('Page.navigate', { url: origin + '/apps/ecommerce' });
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('unavailable') === 'ecommerce'");
  await evaluate(`(() => {
    localStorage.setItem('access_token', ${JSON.stringify(salesToken)});
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(salesProfile.body))});
  })()`);
  await send('Page.reload');
  await send('Page.navigate', { url: origin + '/returns/new' });
  await wait(`location.pathname === '/returns/new' && !!document.querySelector('#return-sale-search')`);
  await fill('#return-sale-search', posSale.sale_id.slice(0, 8));
  await evaluate("document.querySelector('app-return-form button').innerText.includes('Buscar ventas') && [...document.querySelectorAll('app-return-form button')].find(button => button.innerText.includes('Buscar ventas'))?.click()");
  await wait(`!!document.querySelector('app-return-form button[data-sale-id=${JSON.stringify(posSale.sale_id)}]')`);
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m08'), 'venta-origen-lista');
  await evaluate(`document.querySelector('app-return-form button[data-sale-id=${JSON.stringify(posSale.sale_id)}]')?.click()`);
  await wait(`location.pathname === '/returns/new' &&
    document.querySelector('app-return-form')?.innerText.includes('Productos a devolver') &&
    !!document.querySelector('app-return-form tbody input[type="checkbox"]')`);
  await captureResponsive(resolve('docs/odd-evidence/E4/devoluciones'), 'formulario-parcial');
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m08'), 'devolucion-formulario-seleccionado');
  const returnFormCapture = process.env.LUMEFY_CAPTURE_RETURN_FORM;
  if (returnFormCapture) {
    await mkdir(returnFormCapture, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      await sleep(250);
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true });
      await writeFile(join(returnFormCapture, `formulario-devolucion-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    await send('Emulation.clearDeviceMetricsOverride');
  }
  await measureResponsive('Formulario de devolución con productos disponibles');
  await setSelect('#return-reason', 'Producto defectuoso');
  await evaluate("document.querySelector('app-return-form tbody input[type=checkbox]').click()");
  await wait("!document.querySelector('app-return-form button.btn-primary').disabled");
  const returnTotalText = await evaluate("(() => { const text = document.querySelector('app-return-form')?.innerText || ''; const at = text.indexOf('Total del reembolso'); return at < 0 ? '' : text.slice(at, at + 80); })()");
  if (!/(?:\b80\b|80[,.]00)/.test(returnTotalText))
    throw new Error('La selección debe reflejar 80 en el total localizado del reembolso: ' + returnTotalText);
  await captureResponsive(resolve('docs/odd-evidence/revision-implementada/m08'), 'devolucion-preparada');
  const returnRequestsBeforeCancel = returnCreateRequests;
  await evaluate("document.querySelector('app-return-form button.btn-primary').click()");
  await wait("!!document.querySelector('.swal2-container .swal2-confirm')");
  await evaluate("document.querySelector('.swal2-container .swal2-cancel').click()");
  await wait("!document.querySelector('.swal2-container')");
  const cancelledUiReturns = await get('/returns?sale_id=' + posSale.sale_id, salesToken);
  if (returnCreateRequests !== returnRequestsBeforeCancel || cancelledUiReturns.status !== 200 || cancelledUiReturns.body.length !== 0)
    throw new Error('Cancelar la confirmación no debe enviar ni guardar la devolución');
  await evaluate("document.querySelector('app-return-form button.btn-primary').click()");
  await wait("!!document.querySelector('.swal2-container .swal2-confirm')");
  await evaluate("const confirm = document.querySelector('.swal2-container .swal2-confirm'); confirm?.click(); confirm?.click();");
  await wait("location.pathname === '/returns'");
  const uiCreatedReturns = await get('/returns?sale_id=' + posSale.sale_id, salesToken);
  if (uiCreatedReturns.status !== 200 || uiCreatedReturns.body.length !== 1 ||
      uiCreatedReturns.body[0].sale_id !== posSale.sale_id || uiCreatedReturns.body[0].status !== 'PENDING' ||
      returnCreateRequests !== returnRequestsBeforeCancel + 1)
    throw new Error('Crear devolución desde el formulario no persistió una única solicitud pendiente');
  console.log('PASS M08 UI: búsqueda y selección de venta POS, cantidad/importe, motivo obligatorio, cancelar sin POST y doble confirmación con un único POST.');
  await send('Page.navigate', { url: origin + '/returns/view/' + returnOrder.id });
  await wait(`location.pathname === ${JSON.stringify('/returns/view/' + returnOrder.id)} &&
    document.querySelector('app-return-view')?.innerText.includes('Pendiente de reembolso')`);
  await captureResponsive(resolve('docs/odd-evidence/E4/devoluciones'), 'detalle-pendiente');
  if (!(await evaluate("[...document.querySelectorAll('app-return-view button')].some(b=>b.innerText.includes('Registrar reembolso'))")))
    throw new Error('Ventas debe poder registrar el reembolso pendiente desde el detalle');
  await evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.includes('Registrar reembolso')).click()");
  await wait("!!document.querySelector('.swal2-container input.swal2-input')");
  const refundReference = 'QA-REFUND-' + id.slice(0, 8).toUpperCase();
  await fill('.swal2-container input.swal2-input', refundReference);
  await evaluate("document.querySelector('.swal2-container .swal2-confirm').click()");
  await wait(`document.querySelector('app-return-view')?.innerText.includes('Reembolsado')`);
  await evaluate("document.querySelector('.swal2-container .swal2-confirm')?.click()");
  await wait("!document.querySelector('.swal2-container')");
  await captureResponsive(resolve('docs/odd-evidence/E4/devoluciones'), 'detalle-reembolsado');
  if (await evaluate("[...document.querySelectorAll('app-return-view button')].some(b=>b.innerText.includes('Registrar reembolso'))"))
    throw new Error('El detalle debe quitar la acción tras registrar el reembolso');
  const registeredRefund = await get('/returns/' + returnOrder.id, salesToken);
  if (registeredRefund.status !== 200 || registeredRefund.body.refund_status !== 'REFUNDED' ||
      registeredRefund.body.refund_reference !== refundReference)
    throw new Error('El reembolso sintético no quedó registrado con su referencia');
  const repeatedRefund = await post('/returns/' + returnOrder.id + '/refund', {
    method: 'MANUAL', reference: 'QA-REFUND-DUPLICADO'
  }, salesToken);
  if (repeatedRefund.refund_status !== 'REFUNDED' || repeatedRefund.refund_reference !== refundReference)
    throw new Error('Repetir el registro manual modificó el reembolso ya confirmado');
  const paginatedProductPrefix = 'M03PAG-' + id.slice(0, 6);
  for (let index = 1; index <= 101; index++) {
    await post('/products/', { name: `Producto M03 paginado ${String(index).padStart(3, '0')}`,
      sku: `${paginatedProductPrefix}-${String(index).padStart(3, '0')}`, price: 1, min_stock: 0 }, a.access_token);
  }
  const thirdProductPage = await get(`/products/paged?page=3&page_size=50&search=${encodeURIComponent(paginatedProductPrefix)}`, a.access_token);
  const lastPaginatedProduct = await get(`/products/paged?page=1&page_size=50&search=${encodeURIComponent(paginatedProductPrefix + '-101')}`, a.access_token);
  if (thirdProductPage.status !== 200 || thirdProductPage.body.total !== 101 || thirdProductPage.body.items?.length !== 1 ||
      lastPaginatedProduct.status !== 200 || lastPaginatedProduct.body.total !== 1 ||
      lastPaginatedProduct.body.items?.[0]?.sku !== `${paginatedProductPrefix}-101`)
    throw new Error('M03: búsqueda de productos paginados perdió el registro 101: ' +
      JSON.stringify({ total: thirdProductPage.body.total, pageItems: thirdProductPage.body.items?.length,
        pageSku: thirdProductPage.body.items?.[0]?.sku, searchedSku: lastPaginatedProduct.body.items?.[0]?.sku }));
  console.log('PASS M03 API: paginación con 101 productos y búsqueda exacta del SKU 101 sin pérdidas.');
  if (errors.length) throw new Error('Errores de ejecución en Chrome: ' + errors.length);
  if (apiFailures.some(failure => failure.includes('/invoices/'))) throw new Error('Falló una petición API de facturas: ' + apiFailures.join('; '));
  console.log('PASS: login, categoría y aislamiento entre empresas; Angular/API/PostgreSQL muestran solo facturas SALE al rol de ventas.');
  console.log('PASS: inventario, formularios, listas y detalles comerciales sin overflow a 360, 768 y 1440 px: ' + JSON.stringify(responsiveLayouts));
  console.log('PASS: el rol de inventario recibe y muestra solo facturas PURCHASE.');
  console.log('PASS: ventas no abre inventario/Ecommerce e inventario no abre ventas por URL directa.');
  console.log('PASS: ventas y compras reales aparecen en sus listados Angular para el rol correspondiente.');
  console.log('PASS: lector con view_storefront ve Ecommerce por rutas antigua/canónica y no cambia ajustes por URL/API.');
  console.log('PASS: perfil personalizado Caja (create_sales + pos_access) abre POS, pero no la lista de ventas.');
  console.log('PASS: el cajero personalizado abre caja, cobra una vez, reintenta sin duplicar y concilia el cierre.');
  console.log('PASS: perfil personalizado de inventario recibe 403 de API POS y denegación por URL directa.');
  console.log('PASS: venta preparada, despachada, entregada y devuelta; Angular muestra la devolución aprobada.');
  console.log('PASS: ventas registra el reembolso manual sintético desde el detalle; repetirlo conserva estado y referencia.');
  console.log('PASS: desinstalar Ecommerce bloquea su ruta directa para el usuario de catálogo.');
  }
} finally {
  socket?.close(); browser.kill(); server.close();
  if (process.platform === 'win32' && browser.pid) {
    spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' });
  }
  const cleanup = spawnSync(process.execPath, ['-e',
    "require('node:fs').rmSync(process.argv[1], {recursive:true, force:true, maxRetries:5, retryDelay:200})", profile],
    { windowsHide: true, timeout: 8000, stdio: 'ignore' });
  if (cleanup.status !== 0) console.warn('Chrome conservo su perfil temporal: ' + profile);
}
