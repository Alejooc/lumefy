// Local Chrome + real API. Run through verify_integrated_panel.ps1.
import { createServer, request as proxyRequest } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

const api = process.env.LUMEFY_QA_API_ORIGIN;
if (!api || !/^http:\/\/127\.0\.0\.1:\d+$/.test(api)) throw new Error('Se requiere una API local desechable');
const root = resolve('frontend_mantis/dist');
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.png': 'image/png' };
const apiFailures = [];
let saasAdminToken = null;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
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
const post = async (path, body, token) => {
  const response = await fetch(api + '/api/v1' + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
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
const cashierRole = await post('/roles/', { name: 'Caja con permisos limitados', permissions: {
  create_sales: true, pos_access: true
} }, a.access_token);
const cashierEmail = 'caja-' + id + '@example.com';
await post('/users/', { email: cashierEmail, full_name: 'Caja de prueba', password, role_id: cashierRole.id }, a.access_token);
await post('/apps/install/ecommerce', {}, a.access_token);
await post('/apps/install/pos_module', {}, a.access_token);
const storefront = await post('/storefront/', { name: 'Tienda integrada', currency: 'COP' }, a.access_token);
const warehouses = await get('/warehouses/', a.access_token);
if (warehouses.status !== 200 || !warehouses.body.length) throw new Error('No se creó la bodega de la empresa de prueba');
const branchId = warehouses.body[0].branch_id;
const product = await post('/products/', { name: 'Producto para factura integrada', sku: 'INT-' + id.slice(0, 8), price: 80 }, a.access_token);
const client = await post('/clients/', { name: 'Cliente integrado' }, a.access_token);
const supplier = await post('/suppliers/', { name: 'Proveedor integrado' }, a.access_token);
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
const purchaseInvoice = await post('/invoices/from-source', { type: 'PURCHASE', purchase_id: purchase.id }, a.access_token);
const sale = await post('/sales/', { branch_id: branchId, client_id: client.id,
  items: [{ product_id: product.id, quantity: 1, price: 80 }],
  payments: [{ method: 'cash', amount: 80 }] }, a.access_token);
await put('/sales/' + sale.id + '/status?status=CONFIRMED', {}, a.access_token);
const invoice = await post('/invoices/from-source', { type: 'SALE', sale_id: sale.id }, a.access_token);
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
console.log('PASS: traslado draft→dispatch→recepción parcial→final, stock por bodega, etiquetas e aislamiento entre empresas');
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'lumefy-integrated-'));
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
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
  const errors = [];
  let blockedApiPath = null;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++sequence;
    const timer = setTimeout(() => { if (pending.delete(key)) reject(new Error('CDP sin respuesta: ' + method)); }, 15000);
    pending.set(key, { resolve, reject, timer });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (message.method === 'Fetch.requestPaused') {
      const requestUrl = new URL(message.params.request.url);
      const failRequest = blockedApiPath && requestUrl.origin === origin && requestUrl.pathname === blockedApiPath;
      const allowed = requestUrl.origin === origin && !failRequest;
      send(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest', allowed
        ? { requestId: message.params.requestId }
        : { requestId: message.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
    const task = pending.get(message.id);
    if (task) {
      pending.delete(message.id); clearTimeout(task.timer);
      message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result);
    }
  };
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error('Error evaluando interfaz');
    return result.result.value;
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
  const captureDashboard = async (name) => {
    if (!captureDir) return;
    if (process.env.LUMEFY_CAPTURE_A1_ONLY === '1' &&
      !['comercio-activo', 'comercio-nuevo', 'empleado-ventas-limitado', 'a1-saas-sin-alertas', 'a1-saas-con-alertas'].includes(name)) return;
    const height = Number(process.env.LUMEFY_CAPTURE_HEIGHT || 900);
    if (!Number.isInteger(height) || height < 600) throw new Error('LUMEFY_CAPTURE_HEIGHT debe ser un entero mayor o igual a 600');
    await mkdir(captureDir, { recursive: true });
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
          scope: { text: document.querySelector('app-nav-right .scope-chip')?.innerText.trim() || '',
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
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.navigate', { url: origin + '/login' });
  await wait("!!document.querySelector('#email')");
  await fill('#email', first.email); await fill('#password', password);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await wait("!!localStorage.getItem('access_token') && !!localStorage.getItem('currentUser')");
  await send('Page.navigate', { url: origin + '/dashboard/default' });
  await wait("location.pathname === '/dashboard/default' && !!document.querySelector('app-default')");
  await wait("document.querySelector('app-default')?.innerText.includes('Configuración de la empresa')");
  if (captureDir) {
    const onboardingCapture = process.env.LUMEFY_CAPTURE_ONBOARDING === '1';
    if (!onboardingCapture) {
      await captureDashboard('comercio-activo');
      const activeTarget = await evaluate(`document.querySelector('.dashboard-priority a')?.getAttribute('href') || ''`);
      if (activeTarget !== '/pos') throw new Error('El comercio activo no priorizó la operación de caja autorizada: ' + activeTarget);
      await evaluate("document.querySelector('.dashboard-priority a')?.click()");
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
      const sellerProductCatalog = await get('/products/', sellerLogin.access_token);
      if (sellerProductCatalog.status !== 200 || !sellerProductCatalog.body.some(item => item.id === createdProduct.id))
        throw new Error('El vendedor no puede consultar el producto autorizado para la venta: ' + JSON.stringify(sellerProductCatalog).slice(0, 500));
      await sleep(1200);
      await evaluate("document.querySelector('ng-select[formcontrolname=product_id] .ng-value-icon')?.click()");
      await evaluate("document.querySelector('ng-select[formcontrolname=product_id] input[role=combobox]')?.focus()");
      await evaluate("document.querySelector('ng-select[formcontrolname=product_id] input[role=combobox]')?.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");
      try { await wait(`!![...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find(option => option.innerText.includes(${JSON.stringify(v2Product.name)}))`); }
      catch (error) {
        console.log('V2 SALE FORM DEBUG:', JSON.stringify(await evaluate(`(() => ({ path: location.pathname,
          text: document.querySelector('app-sales-form')?.innerText.slice(0, 900),
          selects: [...document.querySelectorAll('ng-select')].map(item => ({ label: item.getAttribute('formcontrolname'), text: item.innerText, options: item.querySelectorAll('.ng-option').length })),
          productSelect: (() => { const item = document.querySelector('ng-select[formcontrolname=product_id]'); return item && { html: item.outerHTML.slice(0, 700), expanded: item.getAttribute('aria-expanded'), disabled: item.classList.contains('ng-select-disabled') }; })(),
          dropdown: document.querySelector('.ng-dropdown-panel')?.innerText || '' }))()`)),
          'api failures:', JSON.stringify(apiFailures), 'runtime:', JSON.stringify(errors));
        throw error;
      }
      await evaluate(`(() => [...document.querySelectorAll('.ng-dropdown-panel .ng-option')]
        .find(option => option.innerText.includes(${JSON.stringify(v2Product.name)}))?.click())()`);
      await wait(`document.querySelector('app-sales-form')?.innerText.includes(${JSON.stringify(v2Product.name)})`);
      await measureResponsive('V2 orden de primera venta');
      await captureDashboard('v2-orden-de-venta');
      await evaluate("document.querySelector('app-sales-form button[type=submit]')?.click()");
      await wait("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup')?.innerText.includes('Orden de venta creada')");
      await evaluate("document.querySelector('.swal2-confirm')?.click()");
      await wait("location.pathname === '/sales' && !!document.querySelector('app-sales-list')");
      const sellerSales = await get('/sales/', sellerLogin.access_token);
      const draftSummary = sellerSales.body.find(item => item.user_id === sellerMe.body.id && item.status === 'DRAFT'
        && Number(item.total) === 25000);
      const draftSale = draftSummary && (await get('/sales/' + draftSummary.id, sellerLogin.access_token)).body;
      if (!draftSale) throw new Error('El vendedor no encontró la venta creada en la lista');
      await evaluate(`localStorage.clear();
        localStorage.setItem('access_token', ${JSON.stringify(b.access_token)});
        localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(secondUser.body))})`);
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
      const saleItemId = draftSale.items[0].id;
      await put('/sales/' + draftSale.id + '/status?status=PICKING', {}, b.access_token);
      await post('/logistics/picking/update-item', { sale_item_id: saleItemId, quantity_picked: 1 }, b.access_token);
      await put('/sales/' + draftSale.id + '/status?status=PACKING', {}, b.access_token);
      await post('/logistics/packages', { sale_id: draftSale.id, items: [{ sale_item_id: saleItemId, quantity: 1 }] }, b.access_token);
      await put('/sales/' + draftSale.id + '/status?status=DISPATCHED', {}, b.access_token);
      await post('/sales/' + draftSale.id + '/deliver', {}, b.access_token);
      await post('/sales/' + draftSale.id + '/complete', {}, b.access_token);
      const stockAfterSale = await get(`/inventory/?product_id=${createdProduct.id}&branch_id=${companyBranchId}`, b.access_token);
      if (stockAfterSale.status !== 200 || Number(stockAfterSale.body[0]?.quantity) !== 1)
        throw new Error('El inventario no quedó conciliado después de la venta: ' + JSON.stringify(stockAfterSale.body));
      await send('Page.navigate', { url: origin + '/sales/view/' + draftSale.id });
      await wait(`location.pathname === ${JSON.stringify('/sales/view/' + draftSale.id)} && document.querySelector('app-sales-view')?.innerText.includes('Completada')`);
      const mobileReceipt = await evaluate(`document.querySelector('app-sales-view .d-lg-none article.card')?.innerText.replace(/\\s+/g, ' ').trim() || ''`);
      if (!/Empacado 1/.test(mobileReceipt)) throw new Error('El comprobante no muestra las unidades empacadas: ' + mobileReceipt);
      await measureResponsive('V2 comprobante de primera venta');
      await captureDashboard('v2-comprobante-venta');
      const finalSteps = await get('/dashboard/onboarding', b.access_token);
      const finalState = Object.fromEntries(finalSteps.body.map(step => [step.id, step.done]));
      if (!finalState.first_sale) throw new Error('El onboarding no registró la primera venta completada');
      console.log('PASS V2: producto y precio por formulario; vendedor creó la orden; propietario recuperó stock, completó la venta, abrió el comprobante y verificó 1 unidad restante.');
      console.log('PASS V2 progreso:', JSON.stringify(finalState));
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
        payment_method: 'MANUAL_TRANSFER', reference: 'QA-' + id.slice(0, 10) };
      const firstRecord = await post(`/admin/companies/${tenant.id}/billing`, billingPayload, saasAdminToken);
      const retryRecord = await post(`/admin/companies/${tenant.id}/billing`, billingPayload, saasAdminToken);
      if (firstRecord.id !== retryRecord.id || firstRecord.status !== 'PENDING')
        throw new Error('El reintento del cobro SaaS creó duplicados o no quedó pendiente');
      const billingHistory = await get(`/admin/companies/${tenant.id}/billing`, saasAdminToken);
      if (billingHistory.body.filter(record => record.id === firstRecord.id).length !== 1)
        throw new Error('El historial SaaS no contiene exactamente un cobro para la renovación reintentada');
      await send('Page.navigate', { url: origin + '/admin/billing?company_id=' + tenant.id });
      await wait(`location.pathname === '/admin/billing' && document.querySelector('app-admin-billing')?.innerText.includes('Historial · ${tenant.name}')`);
      await wait(`document.querySelector('app-admin-billing')?.innerText.includes(${JSON.stringify(billingPayload.reference)})`);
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
          if (!errorText.includes('Puedes reintentar o enviar a todos') ||
              !await evaluate("document.querySelector('app-send-notification button[type=submit]')?.disabled") ||
              !await evaluate("!Array.from(document.querySelectorAll('.swal2-container')).some(el => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')"))
            throw new Error('La carga fallida de destinatarios debe explicar la recuperación y evitar un envío individual incompleto: ' + errorText);
          await evaluate("document.querySelector('#targetAll')?.click()");
          if (!await evaluate("document.querySelector('app-send-notification button[type=submit]')?.disabled === false"))
            throw new Error('Un fallo al cargar destinatarios no debe bloquear el envío a todos');
          await evaluate("document.querySelector('#targetAll')?.click()");
          await captureDashboard('v5-envio-usuarios-error');
          blockedApiPath = null;
          await evaluate("document.querySelector('app-send-notification .alert-warning button')?.click()");
          await wait("document.querySelectorAll('app-send-notification select[aria-label=\"Seleccionar Usuario\"] option').length > 1");
          console.log('PASS V5: destinatarios fallidos explican reintento; envío global sigue disponible y la lista se recupera.');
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
      await evaluate("[...document.querySelectorAll('app-plan-form button')].find(button => button.innerText.includes('Cancelar'))?.click()");
      await wait("location.pathname === '/admin/plans'");
      console.log('PASS V5: rutas globales; búsqueda de usuario filtró 1 coincidencia; alta de plan cancelada sin guardar.');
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
    await evaluate("document.querySelector('app-default .dashboard-priority a')?.click()");
    await wait("location.pathname === '/sales'");
    await evaluate("history.back()");
    await wait("location.pathname === '/dashboard/default'");
    console.log('PASS A1: empleado view_sales abrió ventas y regresó al resumen sin acceso a caja.');
    console.log('CAPTURES: comercio activo/nuevo y plataforma SaaS a 360, 768 y 1440 px.');
  }
  if (!captureDir) {
  const onboardingSteps = await evaluate(`(() => {
    const card = [...document.querySelectorAll('app-default .card')]
      .find(item => item.innerText.includes('Configuración de la empresa'));
    return [...(card?.querySelectorAll('.list-group-item') || [])]
      .map(item => item.innerText.replace(/\\s+/g, ' ').trim());
  })()`);
  for (const expectedStep of ['Crear sucursal', 'Crear bodega', 'Crear producto', 'Definir precio', 'Completar primera venta']) {
    const step = onboardingSteps.find(item => item.includes(expectedStep));
    if (!step?.includes('Completo'))
      throw new Error('El onboarding no mostró el avance desde datos reales: ' + expectedStep);
  }
  await measureResponsive('Panel de inicio y activación');
  await send('Page.navigate', { url: origin + '/company/profile' });
  await wait("location.pathname === '/company/profile' && !!document.querySelector('app-company-profile form')");
  await measureResponsive('Perfil de empresa');
  await send('Page.navigate', { url: origin + '/apps/store' });
  await wait("location.pathname === '/apps/store' && !!document.querySelector('app-app-store')");
  await measureResponsive('Catálogo de aplicaciones');
  await send('Page.navigate', { url: origin + '/apps/ecommerce' });
  await wait(`location.pathname === '/apps/ecommerce' &&
    document.querySelector('app-ecommerce-overview')?.innerText.includes(${JSON.stringify(storefront.name)})`);
  await measureResponsive('Resumen de Ecommerce');
  await send('Page.navigate', { url: origin + '/apps/ecommerce/store' });
  await wait(`location.pathname === '/apps/ecommerce/store' &&
    document.querySelector('app-ecommerce-settings')?.innerText.includes(${JSON.stringify(storefront.name)}) &&
    !document.body.innerText.includes('Cargando configuración persistida')`);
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
    await send('Page.navigate', { url: origin + path });
    await wait(`location.pathname === ${JSON.stringify(path)} && !!document.querySelector(${JSON.stringify(selector)})`);
    await sleep(350);
    await measureResponsive(pageName);
    const dialogButton = {
      '/apps/ecommerce/seo': 'Editar SEO',
      '/apps/ecommerce/branding': 'Editar identidad',
      '/apps/ecommerce/home': 'Editar inicio',
      '/apps/ecommerce/design': 'Elegir logo desde multimedia',
    }[path];
    if (dialogButton) await verifyEditorDialogKeyboard(dialogButton, pageName);
  }
  await send('Page.navigate', { url: origin + '/inventory' });
  await wait(`location.pathname === '/inventory' &&
    document.querySelector('app-inventory-list')?.innerText.includes(${JSON.stringify(product.name)})`);
  await measureResponsive('Inventario');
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
  await send('Page.navigate', { url: origin + '/pos' });
  await wait("location.pathname === '/pos' && !!document.querySelector('app-pos')");
  await measureResponsive('POS');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers' });
  await wait("location.pathname === '/purchasing/suppliers' && !!document.querySelector('app-supplier-list')");
  await measureResponsive('Proveedores');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers/view/' + supplier.id });
  await wait(`location.pathname === ${JSON.stringify('/purchasing/suppliers/view/' + supplier.id)} &&
    document.querySelector('app-supplier-view')?.innerText.includes(${JSON.stringify(supplier.name)})`);
  await measureResponsive('Detalle de proveedor');
  await send('Page.navigate', { url: origin + '/purchasing/suppliers/add' });
  await wait("location.pathname === '/purchasing/suppliers/add' && !!document.querySelector('app-supplier-form form')");
  await measureResponsive('Formulario de proveedor');
  await send('Page.navigate', { url: origin + '/returns/new' });
  await wait("location.pathname === '/returns/new' && !!document.querySelector('app-return-form')");
  await measureResponsive('Formulario de devolución');
  await send('Page.navigate', { url: origin + '/manufacturing' });
  await wait("location.pathname === '/manufacturing' && !!document.querySelector('app-manufacturing')");
  await measureResponsive('Fabricación');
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
  if (readerProducts.status !== 200 || !readerProducts.body.some(item => item.id === product.id))
    throw new Error('El perfil lector debe ver el catálogo de su empresa');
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
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'manage_clients'");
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
  if (await evaluate("!!document.querySelector('app-return-view button.btn-success') || !!document.querySelector('app-return-view button.btn-danger') || !!document.querySelector('app-return-view button.btn-warning')"))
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
    throw new Error('La lista de ventas no mostró el cliente y venta creados con datos reales');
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
    source: [...document.querySelector('#invoiceSourceType').options].map(option => option.value),
    filter: [...document.querySelector('[aria-label="Filtrar por tipo"]').options].map(option => option.value),
    content: document.querySelector('app-invoice-list')?.innerText || ''
  }))()`);
  if (JSON.stringify(invoiceUi.source) !== JSON.stringify(['SALE']) ||
      JSON.stringify(invoiceUi.filter) !== JSON.stringify(['SALE']) ||
      !invoiceUi.content.includes(invoice.number) ||
      !invoiceUi.content.includes('Venta') || invoiceUi.content.includes('Factura de compra') ||
      invoiceUi.content.includes('Compras'))
    throw new Error('El panel no limitó la lista y opciones de factura al permiso de ventas: ' + JSON.stringify(invoiceUi));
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
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'manage_clients'");
  await send('Page.navigate', { url: origin + '/sales' });
  await wait("location.pathname === '/access-denied'");
  await send('Page.navigate', { url: origin + '/purchasing/orders' });
  await wait(`location.pathname === '/purchasing/orders' &&
    document.querySelector('app-purchase-list')?.innerText.includes(${JSON.stringify(purchase.id.slice(0, 8))})`);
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
    source: [...document.querySelector('#invoiceSourceType').options].map(option => option.value),
    filter: [...document.querySelector('[aria-label="Filtrar por tipo"]').options].map(option => option.value),
    content: document.querySelector('app-invoice-list')?.innerText || ''
  }))()`);
  if (JSON.stringify(inventoryInvoiceUi.source) !== JSON.stringify(['PURCHASE']) ||
      JSON.stringify(inventoryInvoiceUi.filter) !== JSON.stringify(['PURCHASE']) ||
      !inventoryInvoiceUi.content.includes(purchaseInvoice.number) ||
      !inventoryInvoiceUi.content.includes('Compra') ||
      inventoryInvoiceUi.content.includes('Factura de venta') || inventoryInvoiceUi.content.includes('Ventas'))
    throw new Error('El panel no limitó la lista y opciones al permiso de inventario: ' + JSON.stringify(inventoryInvoiceUi));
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
  const cashierSession = await post('/pos/sessions/open', { branch_id: branchId, opening_amount: 10 }, cashierToken);
  const posPayload = { idempotency_key: randomUUID(), branch_id: branchId,
    items: [{ product_id: product.id, quantity: 1, price: 80, discount: 0 }],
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
  await wait("location.pathname === '/access-denied' && new URLSearchParams(location.search).get('forbidden') === 'pos_access' && document.body.innerText.includes('pos_access')");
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
  await send('Page.navigate', { url: origin + '/returns/new?sale_id=' + posSale.sale_id });
  await wait(`location.pathname === '/returns/new' &&
    document.querySelector('app-return-form')?.innerText.includes('Productos a devolver') &&
    !!document.querySelector('app-return-form tbody input[type="checkbox"]')`);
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
  await evaluate("document.querySelector('app-return-form tbody input[type=checkbox]').click()");
  await wait("!document.querySelector('app-return-form button.btn-primary').disabled");
  await evaluate("document.querySelector('app-return-form button.btn-primary').click()");
  await wait("!!document.querySelector('.swal2-container .swal2-confirm')");
  await evaluate("document.querySelector('.swal2-container .swal2-confirm').click()");
  await wait("location.pathname === '/returns'");
  const uiCreatedReturns = await get('/returns?sale_id=' + posSale.sale_id, salesToken);
  if (uiCreatedReturns.status !== 200 || uiCreatedReturns.body.length !== 1 ||
      uiCreatedReturns.body[0].sale_id !== posSale.sale_id || uiCreatedReturns.body[0].status !== 'PENDING')
    throw new Error('Crear devolución desde el formulario no persistió una única solicitud pendiente');
  console.log('PASS: el formulario de devolución carga la venta POS, selecciona producto, confirma y crea una solicitud pendiente.');
  await send('Page.navigate', { url: origin + '/returns/view/' + returnOrder.id });
  await wait(`location.pathname === ${JSON.stringify('/returns/view/' + returnOrder.id)} &&
    document.querySelector('app-return-view')?.innerText.includes('Pendiente de reembolso')`);
  if (!(await evaluate("!!document.querySelector('app-return-view button.btn-warning')")))
    throw new Error('Ventas debe poder registrar el reembolso pendiente desde el detalle');
  await evaluate("document.querySelector('app-return-view button.btn-warning').click()");
  await wait("!!document.querySelector('.swal2-container input.swal2-input')");
  const refundReference = 'QA-REFUND-' + id.slice(0, 8).toUpperCase();
  await fill('.swal2-container input.swal2-input', refundReference);
  await evaluate("document.querySelector('.swal2-container .swal2-confirm').click()");
  await wait(`document.querySelector('app-return-view')?.innerText.includes('Reembolsado')`);
  if (await evaluate("!!document.querySelector('app-return-view button.btn-warning')"))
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
