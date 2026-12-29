// Browser verification against a local static build and fictional API.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { auditPanelRoutes, auditRoleRoutes } from './panel-route-audit.mjs';

const auditMode = !!(process.env.PANEL_ROUTE_AUDIT || process.env.PANEL_ROLE_AUDIT);
const root = resolve(process.env.LUMEFY_ANGULAR_DIST || 'frontend_mantis/dist');
const profile = await mkdtemp(join(tmpdir(), 'lumefy-panel-'));
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let failNext = !auditMode;
let failNextSales = !auditMode;
let failNextInventory = !auditMode;
let saleDetailRequests = 0;
let purchaseDetailRequests = 0;
let auditPurchaseDraftDeleted = false;
const receiptRequests = [];
let paymentFixture = false;
const paymentRequests = [];
const invoiceListRequests = [];
const returnRequests = [];
const receiptPurchase = { id: 'demo-receipt', branch_id: 'branch-1', status: 'CONFIRMED',
  created_at: '2026-01-01T00:00:00Z', total_amount: 20, payment_method: 'CASH',
  items: [{ id: 'line-1', product_id: 'product-1', quantity: 2, received_qty: 0,
    unit_cost: 10, subtotal: 20, product: { name: 'Producto', sku: 'SKU' } }] };
let returnsRequests = 0;
let transfersRequests = 0;
let failClientList = false;
let failClientDetail = false;
let posFixture = false;
let failPosSession = false;
let manufacturingFixture = false;
let failManufacturingOrders = false;
let appFixture = false;
let ecommerceEnabled = false;
let stockFixture = false;
let stockCreateBody;
let stockCountBody;
let stockApplied = false;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const auditResponses = {
  '/api/v1/admin/companies': [
    { id: 'audit-company-1', name: 'Café de Prueba', tax_id: '900000001', plan: 'PRO', is_active: true,
      email: 'equipo@cafe.test', valid_until: '2027-01-31T00:00:00Z' },
    { id: 'audit-company-2', name: 'Tienda Norte Sintética', tax_id: '900000002', plan: 'FREE', is_active: false,
      email: 'hola@norte.test', valid_until: null }
  ],
  '/api/v1/purchases': [{ id: 'audit-purchase-1', supplier_id: 'audit-supplier', branch_id: 'audit-branch',
    status: 'PARTIAL', payment_method: 'CASH', total_amount: 252500, created_at: '2026-12-17T12:00:00Z',
    expected_date: '2026-12-22T12:00:00Z', reference_number: 'OC-PRUEBA-24', items: [],
    supplier: { id: 'audit-supplier', name: 'Distribuidora de Prueba' }, branch: { id: 'audit-branch', name: 'Sucursal Centro' } },
    { id: 'audit-draft', supplier_id: 'audit-supplier', branch_id: 'audit-branch', status: 'DRAFT',
      total_amount: 95000, created_at: '2026-12-17T12:00:00Z', expected_date: null, reference_number: 'BORRADOR-DEMO',
      items: [], supplier: { id: 'audit-supplier', name: 'Distribuidora de Prueba' },
      branch: { id: 'audit-branch', name: 'Sucursal Centro' } }],
  '/api/v1/inventory': [{ id: 'audit-stock-1', branch_id: 'audit-branch', warehouse_id: 'audit-warehouse',
    product_id: 'audit-product', variant_id: null, quantity: 14, reserved_quantity: 3, average_cost: 12500,
    location: 'A-03-02', batch_number: 'LOTE-DEMO-12', expiry_date: '2027-06-30',
    product: { id: 'audit-product', name: 'Camisa de prueba', sku: 'CAM-001', tracking_type: 'LOT' },
    variant: null, branch: { id: 'audit-branch', name: 'Sucursal Centro' },
    warehouse: { id: 'audit-warehouse', name: 'Bodega Principal' } }],
  '/api/v1/dashboard': { cards: [], recent_orders: [], transactions: [], monthly_sales: { categories: [], series: [] }, income_overview: { categories: [], series: [] } },
  '/api/v1/admin/stats': { total_companies: 0, active_companies: 0, total_users: 0, mrr: 0, mrr_currency: null, mrr_by_currency: {}, active_subscriptions: {}, subscription_statuses: {}, active_subscription_count: 0, paid_subscription_count: 0, unpriced_active_subscriptions: 0 },
  '/api/v1/system/health': { cpu: { percent: 0, count: 1 }, memory: { percent: 0, used: 0, total: 1 }, disk: { percent: 0, free: 1 }, uptime_seconds: 0 },
  '/api/v1/system/landing': { enabled: false, hero: { title: '', subtitle: '', cta_text: '', cta_link: '', image_url: '' }, features: [], clients: [], social: {}, contact: {}, pricing_visible: false },
  '/api/v1/products/paged': { items: [], total: 0, total_catalog: 0, page: 1, page_size: 50, total_pages: 0 },
  '/api/v1/storefront/operations/exceptions': { storefront_exceptions: [], integration_failures: [], storefront_exception_count: 0, integration_failure_count: 0 },
  '/api/v1/companies/me': { plan: 'FREE', subscription_status: 'ACTIVE' },
  '/api/v1/companies/me/plan-usage': { plan_code: 'FREE', plan_name: 'Gratis', usage: {}, limits: {} },
  '/api/v1/pos/config': { show_sessions_manager: true, session_visibility_scope: 'branch', allow_multiple_open_sessions_per_branch: true, allow_enter_other_user_session: false, require_manager_for_void: true, allow_reopen_closed_sessions: true, over_short_alert_threshold: 20 },
  '/api/v1/pos/sessions/current': null,
  '/api/v1/pos/sessions': [],
  '/api/v1/reports/daily-close': { date: '2026-12-15', sales_count: 0, gross_sales: 0, payments_cash: 0, payments_card: 0, payments_credit: 0, returns_count: 0, total_refunds: 0, net_sales: 0, sessions_opened_count: 0, sessions_closed_count: 0, opening_amount_total: 0, expected_amount_total: 0, counted_amount_total: 0, over_short_total: 0, open_sessions_now: 0 },
  '/api/v1/branches': [{ id: 'audit-branch', name: 'Sucursal de prueba', address: 'Calle Principal 123',
    phone: '3000000000', is_warehouse: true, allow_pos: true }],
  '/api/v1/warehouses/': [{ id: 'audit-warehouse', branch_id: 'audit-branch', name: 'Bodega de prueba', code: 'QA', is_default: true, allows_ecommerce: true }],
  '/api/v1/suppliers/audit-supplier': { id: 'audit-supplier', name: 'Proveedor de prueba', tax_id: 'QA-1', email: 'proveedor@example.test', phone: '3000000000', address: 'Calle de prueba', credit_limit: 1000 },
  '/api/v1/suppliers/audit-supplier/statement': { current_balance: 500, entries: [] },
  '/api/v1/clients/audit-client': { id: 'audit-client', name: 'Cliente de prueba', is_active: true, status: 'active', credit_limit: 1000, current_balance: 500, tags: {} },
  '/api/v1/clients/audit-client/statement': { current_balance: 500, entries: [] },
  '/api/v1/clients/audit-client/stats': { total_sales: 0, order_count: 0, average_order_value: 0, last_sale_at: null },
  '/api/v1/clients/audit-client/timeline': [],
  '/api/v1/clients/audit-client/sales': { items: [] },
  '/api/v1/sales/audit-sale': { id: 'audit-sale', branch_id: 'audit-branch', user_id: 'audit-user', status: 'DISPATCHED', subtotal: 500, tax: 0, discount: 0, shipping_cost: 0, total: 500, created_at: '2026-12-15T12:00:00Z', branch: { name: 'Sucursal de prueba' }, client: { name: 'Cliente de prueba' }, items: [{ id: 'audit-sale-item', quantity: 1, quantity_picked: 1, price: 500, product: { name: 'Producto de prueba', sku: 'QA-1' } }], payments: [] },
  '/api/v1/sales/audit-sale/timeline': [],
  '/api/v1/logistics/packages/audit-sale': [],
  '/api/v1/logistics/package-types': [{ id: 'audit-package-type', name: 'Caja ficticia', width: 10, height: 10, length: 10 }]
};
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (path.startsWith('/api/v1/')) {
    res.setHeader('Content-Type', 'application/json');
    if (auditMode && path === '/api/v1/purchases/audit-draft' && req.method === 'DELETE') {
      auditPurchaseDraftDeleted = true;
      return res.end('{}');
    }
    if (auditMode && path === '/api/v1/purchases' && req.method === 'GET' && auditPurchaseDraftDeleted) {
      return res.end(JSON.stringify(auditResponses[path].filter(po => po.id !== 'audit-draft')));
    }
    if (auditMode && Object.hasOwn(auditResponses, path)) {
      return res.end(JSON.stringify(auditResponses[path]));
    }
    if (appFixture && path === '/api/v1/apps/availability') {
      return res.end(JSON.stringify([{ slug: 'ecommerce', is_enabled: ecommerceEnabled }]));
    }
    if (stockFixture && path === '/api/v1/branches') return res.end('[{"id":"branch-1","name":"Sucursal"}]');
    if (stockFixture && path === '/api/v1/warehouses/') return res.end('[{"id":"warehouse-1","branch_id":"branch-1","name":"Bodega","is_default":true}]');
    if (stockFixture && path === '/api/v1/stock-take' && req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      stockCreateBody = JSON.parse(body); return res.end('{"id":"take-1"}');
    }
    if (stockFixture && path === '/api/v1/stock-take/take-1/count') {
      let body = ''; for await (const chunk of req) body += chunk;
      stockCountBody = JSON.parse(body); return res.end('{}');
    }
    if (stockFixture && path === '/api/v1/stock-take/take-1/apply') {
      stockApplied = true; return res.end(JSON.stringify({ id: 'take-1', status: 'COMPLETED', items: [] }));
    }
    if (stockFixture && path === '/api/v1/stock-take/take-1') return res.end(JSON.stringify({
      id: 'take-1', branch_id: 'branch-1', warehouse_id: 'warehouse-1', warehouse: { name: 'Bodega' },
      branch: { name: 'Sucursal' }, status: 'IN_PROGRESS', created_at: '2026-01-01T00:00:00Z',
      items: [{ id: 'item-1', product_id: 'product-1', system_qty: 5, counted_qty: null,
        difference: 0, product: { name: 'Producto', sku: 'SKU' } }]
    }));
    if (manufacturingFixture && path === '/api/v1/warehouses/') return res.end('[{"id":"warehouse-1","branch_id":"branch-1","name":"Bodega A"},{"id":"warehouse-2","branch_id":"branch-2","name":"Bodega B"}]');
    if (manufacturingFixture && path === '/api/v1/products') return res.end('[{"id":"product-1","name":"Producto","variants":[{"id":"variant-1","name":"Rojo"}]}]');
    if (manufacturingFixture && path === '/api/v1/branches') return res.end('[{"id":"branch-1","name":"Sucursal"},{"id":"branch-2","name":"Otra sucursal"}]');
    if (manufacturingFixture && path === '/api/v1/manufacturing/orders' && failManufacturingOrders) {
      res.statusCode = 503; return res.end('{"detail":"Error de prueba"}');
    }
    if (posFixture && path === '/api/v1/pos/config') return res.end(JSON.stringify({
      show_sessions_manager: true, over_short_alert_threshold: 20
    }));
    if (posFixture && path === '/api/v1/branches') return res.end('[{"id":"branch-1","name":"Sucursal"}]');
    if (posFixture && path === '/api/v1/pos/sessions/current') {
      if (failPosSession) { res.statusCode = 503; return res.end('{"detail":"Error de prueba"}'); }
      return res.end('null');
    }
    if (path === '/api/v1/clients' && failClientList ||
        path === '/api/v1/clients/demo-client' && failClientDetail) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (path === '/api/v1/clients/demo-client') {
      return res.end(JSON.stringify({ id: 'demo-client', name: 'Cliente de prueba', current_balance: 0 }));
    }
    if (path === '/api/v1/clients/demo-client/statement') return res.end('{"current_balance":0,"entries":[]}');
    if (path === '/api/v1/clients/demo-client/stats') return res.end('{"total_sales":0,"order_count":0}');
    if (path === '/api/v1/clients/demo-client/sales') return res.end('{"items":[],"total":0}');
    if (paymentFixture && path === '/api/v1/invoices' && req.method === 'GET') {
      const query = new URL(req.url, 'http://localhost').searchParams;
      const skip = Number(query.get('skip') || 0), limit = Number(query.get('limit') || 100);
      invoiceListRequests.push({ skip, limit });
      const invoices = Array.from({ length: 101 }, (_, index) => ({ id: `invoice-${index + 1}`, number: `F-${index + 1}`,
        type: 'SALE', status: 'POSTED', total: 100, amount_paid: 0, issue_date: '2026-01-01T00:00:00Z' }));
      return res.end(JSON.stringify(invoices.slice(skip, skip + limit)));
    }
    if (paymentFixture && path === '/api/v1/invoices/invoice-1/payments' && req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      paymentRequests.push({ key: req.headers['idempotency-key'], body: JSON.parse(body) });
      if (paymentRequests.length === 1) {
        res.statusCode = 503; return res.end('{"detail":"Respuesta interrumpida"}');
      }
      return res.end('{"id":"invoice-1"}');
    }
    if (path.startsWith('/api/v1/invoices') && failNext) {
      failNext = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (path === '/api/v1/sales' && failNextSales) {
      failNextSales = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (path === '/api/v1/inventory' && failNextInventory) {
      failNextInventory = false;
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (path === '/api/v1/sales/demo-sale') {
      saleDetailRequests++;
      if (saleDetailRequests === 1) {
        res.statusCode = 503;
        return res.end(JSON.stringify({ detail: 'Error de prueba' }));
      }
      return res.end(JSON.stringify({ id: 'demo-sale', branch_id: 'audit-branch', user_id: 'audit-user',
        status: 'COMPLETED', subtotal: 500, tax: 0, discount: 0, shipping_cost: 0, total: 500,
        created_at: '2026-12-18T02:00:01Z', delivered_at: '2026-12-18T02:00:02+00:00',
        completed_at: '2026-12-18T02:00:03+00:00', branch: { name: 'Sucursal de prueba' },
        client: { name: 'Cliente de prueba' }, items: [], payments: [] }));
    }
    if (path === '/api/v1/sales/demo-sale/timeline') return res.end(JSON.stringify([
      { id: 'created', event_type: 'ORDER_CREATED', title: 'Venta creada', description: 'Venta creada desde el panel administrativo.', status: 'info', created_at: '2026-12-18T02:00:01Z' },
      { id: 'delivered', event_type: 'SALE_STATUS_CHANGED', title: 'Orden entregada', status: 'success', metadata: { to: 'DELIVERED' }, created_at: '2026-12-18T02:00:02+00:00' },
      { id: 'completed', event_type: 'SALE_STATUS_CHANGED', title: 'Venta completada', status: 'success', metadata: { to: 'COMPLETED' }, created_at: '2026-12-18T02:00:03+00:00' }
    ]));
    if (path === '/api/v1/logistics/packages/demo-sale') return res.end('[]');
    if (path === '/api/v1/sales/demo-return-sale') return res.end(JSON.stringify({
      id: 'demo-return-sale', status: 'COMPLETED', total: 20,
      items: [{ id: 'sale-line', product_id: 'product-1', quantity: 2, total: 20,
        product: { name: 'Producto', sku: 'SKU' } }]
    }));
    if (path === '/api/v1/returns' && req.method === 'GET' && new URL(req.url, 'http://localhost').searchParams.has('sale_id')) {
      return res.end('[]');
    }
    if (path === '/api/v1/returns' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      returnRequests.push({ key: req.headers['idempotency-key'], body });
      if (returnRequests.length === 1) {
        res.statusCode = 503;
        return res.end('{"detail":"Respuesta interrumpida"}');
      }
      return res.end('{"id":"demo-return"}');
    }
    if (path === '/api/v1/purchases/demo-purchase') {
      purchaseDetailRequests++;
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (path === '/api/v1/purchases/demo-receipt') return res.end(JSON.stringify(receiptPurchase));
    if (path === '/api/v1/purchases/demo-receipt/receive') {
      let body = '';
      for await (const chunk of req) body += chunk;
      receiptRequests.push({ key: req.headers['idempotency-key'], body });
      if (receiptRequests.length === 1) {
        res.statusCode = 503;
        return res.end('{"detail":"Respuesta interrumpida"}');
      }
      return res.end(JSON.stringify({ ...receiptPurchase, status: 'RECEIVED',
        items: receiptPurchase.items.map(item => ({ ...item, received_qty: 2 })) }));
    }
    if (!auditMode && path === '/api/v1/returns' && ++returnsRequests === 1) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (!auditMode && path === '/api/v1/inventory/transfers' && ++transfersRequests === 1) {
      res.statusCode = 503;
      return res.end(JSON.stringify({ detail: 'Error de prueba' }));
    }
    if (auditMode && path === '/api/v1/storefront/') {
      return res.end(JSON.stringify([{ id: 'audit-storefront', name: 'Tienda ficticia', language: 'es', currency: 'COP' }]));
    }
    if (auditMode && path === '/api/v1/storefront/shipping/config') {
      return res.end(JSON.stringify({ destinations: [], rules: [], methods: [{
        id: 'audit-shipping-method', code: 'standard', name: 'Envío estándar', description: '',
        method_type: 'delivery', is_enabled: true, sort_order: 1,
        estimate_min_days: 2, estimate_max_days: 4
      }] }));
    }
    if (auditMode && path === '/api/v1/storefront/audit-storefront/readiness') {
      return res.end(JSON.stringify({ ready: false, sandbox_ready: false, published_products: 0,
        out_of_stock_products: 0, enabled_payment_gateways: 0, sandbox_payment_gateways: 0,
        production_payment_gateways: 0, primary_custom_domain: null,
        primary_custom_domain_status: 'not_configured', issues: [] }));
    }
    return res.end('[]');
  }
  let file = resolve(root, '.' + path);
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); return res.end(); }
  try {
    if (!(await stat(file)).isFile()) file = join(root, 'index.html');
  } catch {
    if (extname(path)) { res.writeHead(404); return res.end(); }
    file = join(root, 'index.html');
  }
  try { res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream'); res.end(await readFile(file)); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let socket;
try {
  let port;
  for (let i = 0; i < 120 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(500);
  }
  if (!port) throw new Error('Chrome no inició');
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const runtimeErrors = [];
  const apiPaths = new Set();
  const assetRequests = new Set();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; pending.set(key, { resolve, reject });
    socket.send(JSON.stringify({ id: key, method, params }));
    const timer = setTimeout(() => {
      if (pending.delete(key)) reject(new Error('Chrome no respondió a ' + method));
    }, 15000);
    timer.unref();
    pending.get(key).timer = timer;
  });
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (auditMode && msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId) {
      runtimeErrors.length = 0;
      apiPaths.clear();
      assetRequests.clear();
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const detail = msg.params.exceptionDetails;
      runtimeErrors.push((detail.exception?.description || detail.text || 'Error').split('\n')[0]);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      runtimeErrors.push(msg.params.args.map(arg => String(arg.value ?? arg.description ?? '')).join(' ').slice(0, 200));
    }
    if (msg.method === 'Fetch.requestPaused') {
      const url = msg.params.request.url;
      const parsed = new URL(url);
      if (parsed.origin === origin && parsed.pathname.startsWith('/api/v1/')) apiPaths.add(parsed.pathname);
      else if (parsed.pathname.endsWith('.svg')) assetRequests.add(parsed.origin + parsed.pathname);
      if (process.env.PANEL_DEBUG && url.includes('/api/v1/')) console.error('request', new URL(url).pathname);
      send(url.startsWith(origin + '/') ? 'Fetch.continueRequest' : 'Fetch.failRequest',
        url.startsWith(origin + '/') ? { requestId: msg.params.requestId } :
          { requestId: msg.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    } else if (pending.has(msg.id)) {
      const task = pending.get(msg.id); pending.delete(msg.id); clearTimeout(task.timer);
      msg.error ? task.reject(new Error(msg.error.message)) : task.resolve(msg.result);
    }
  };
  await send('Page.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] });
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  if (auditMode) {
    appFixture = true;
    ecommerceEnabled = true;
    posFixture = true;
    await send('Runtime.enable');
    if (process.env.PANEL_ROLE_AUDIT) {
      await auditRoleRoutes({ send, evaluate, origin, sleep });
    } else {
      await auditPanelRoutes({ send, evaluate, origin, sleep, runtimeErrors, apiPaths, assetRequests });
    }
  } else {
  const checkViewports = async () => {
    const widths = [360, 390, 768, 1440];
    for (const width of widths) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: false });
      await sleep(100);
      if (await evaluate(`document.documentElement.scrollWidth > innerWidth + 1`)) {
        throw new Error(`Desbordamiento a ${width}px en ${await evaluate('location.pathname')}`);
      }
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  };
  const captureState = async name => {
    const captureDir = process.env.PANEL_STATE_CAPTURE_DIR;
    if (!captureDir) return;
    await mkdir(captureDir, { recursive: true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: false
      });
      await sleep(150);
      const screenshot = await send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: false, fromSurface: true
      });
      await writeFile(join(captureDir, `${name}-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  };
  const results = [];
  if (process.env.PANEL_DEBUG) console.error('Verificando facturas');
  if (!process.env.PANEL_B1_ONLY) {
  for (const [permissions, expected] of [
    [{ manage_sales: true }, ['Venta confirmada']],
    [{ manage_inventory: true }, ['Compra recibida']],
    [{ manage_sales: true, manage_inventory: true }, ['Venta confirmada', 'Compra recibida']]
  ]) {
    const user = { id: 'user', company_id: 'company', email: 'demo@example.test', full_name: 'Demo',
      role: { permissions }, company: { id: 'company', currency: 'COP' } };
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(user))});
      localStorage.setItem('currentCompany', ${JSON.stringify(JSON.stringify(user.company))});
      localStorage.setItem('access_token', 'fixture');
    ` });
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: origin + '/invoices' });
    let options;
    for (let i = 0; i < 60; i++) {
      await sleep(500);
      options = await evaluate(`Array.from(document.querySelectorAll('#invoiceSourceType option')).map(o => o.textContent.trim())`);
      if (options?.length || (expected.length === 1 && await evaluate(`!!document.querySelector('#invoiceSourceId')`))) break;
    }
    const visibleExpected = expected.length === 1 ? [] : expected;
    if (JSON.stringify(options) !== JSON.stringify(visibleExpected)) throw new Error(`Opciones inesperadas: ${JSON.stringify(options)}`);
    for (let i = 0; i < 60; i++) {
      if (await evaluate(`document.body.innerText.includes('Aún no hay facturas')`)) break;
      if (await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`)) {
        await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
      }
      await sleep(250);
    }
    const checks = await evaluate(`({ labels: !!document.querySelector('label[for=invoiceSourceId]'),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      empty: document.body.innerText.includes('Aún no hay facturas') })`);
    await evaluate(`document.querySelector('${expected.length > 1 ? '#invoiceSourceType' : '#invoiceSourceId'}').focus()`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    checks.keyboard = await evaluate(`${expected.length > 1 ? "document.activeElement?.id === 'invoiceSourceId'" : "document.activeElement?.textContent.includes('Buscar documentos')"}`);
    checks.contrast = await evaluate(`(() => {
      const s = getComputedStyle(document.querySelector('button.btn-primary'));
      const luminance = color => {
        const c = color.match(/[\\d.]+/g).slice(0, 3).map(Number).map(v => {
          v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
        });
        return .2126*c[0] + .7152*c[1] + .0722*c[2];
      };
      const a = luminance(s.color), b = luminance(s.backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    })()`);
    if (!checks.labels || !checks.empty || checks.overflow || !checks.keyboard || checks.contrast < 4.5) {
      throw new Error(`Piloto incompleto: ${JSON.stringify(checks)}`);
    }
    await checkViewports();
    await captureState(`facturas-vacio-${expected.length}`);
    results.push({ options, ...checks });
  }
  paymentFixture = true;
  await send('Page.navigate', { url: origin + '/invoices' });
  const waitForPayment = async (expression) => {
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      if (await evaluate(expression)) return;
    }
    throw new Error('No se cumplió la condición del pago: ' + expression);
  };
  await waitForPayment(`Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Registrar pago'))`);
  await waitForPayment(`Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Cargar más facturas'))`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cargar más facturas')).click()`);
  await waitForPayment(`document.body.innerText.includes('F-101')`);
  if (!invoiceListRequests.some(request => request.skip === 100 && request.limit === 100))
    throw new Error('La interfaz no solicitó la siguiente página de facturas');
  await captureState('facturas-cartera-101');
  await captureState('facturas-cartera-pendiente');
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Registrar pago')).click()`);
  await waitForPayment(`!!document.querySelector('#paymentAmount')`);
  await evaluate(`document.querySelector('#paymentAmount').value = '42'; document.querySelector('#paymentReference').value = 'R1'; document.querySelector('.swal2-confirm').click()`);
  for (let i = 0; i < 60 && !paymentRequests.length; i++) await sleep(250);
  if (!paymentRequests.length) throw new Error('No se envió el pago inicial');
  await send('Page.navigate', { url: origin + '/invoices' });
  await waitForPayment(`Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Revisar pago'))`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Revisar pago')).click()`);
  await waitForPayment(`!!document.querySelector('.swal2-confirm')`);
  await evaluate(`document.querySelector('.swal2-confirm').click()`);
  for (let i = 0; i < 60 && paymentRequests.length < 2; i++) await sleep(250);
  if (paymentRequests.length !== 2 || !paymentRequests[0].key ||
      JSON.stringify(paymentRequests[0]) !== JSON.stringify(paymentRequests[1]) ||
      paymentRequests[0].body.amount !== 42) throw new Error('El reintento cambió el pago original');
  paymentFixture = false;
  results.push({ paymentRecovery: 'original payload and key preserved after reload' });
  }

  const salesUser = { id: 'user', company_id: 'company', email: 'demo@example.test', full_name: 'Demo',
    role: { permissions: { view_sales: true, create_sales: true } }, company: { id: 'company', currency: 'COP', timezone: 'America/Bogota' } };
  failNextSales = true;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(salesUser))});
    localStorage.setItem('currentCompany', ${JSON.stringify(JSON.stringify(salesUser.company))});
    localStorage.setItem('access_token', 'fixture');
  ` });
  await send('Page.navigate', { url: origin + '/sales' });
  let salesError = false;
  for (let i = 0; i < 60 && !salesError; i++) {
    await sleep(500);
    salesError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!salesError) throw new Error('No apareció el error de pedidos');
  await captureState('pedidos-error');
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let salesEmpty = false;
  for (let i = 0; i < 30 && !salesEmpty; i++) {
    await sleep(500);
    salesEmpty = await evaluate(`document.body.innerText.includes('No hay pedidos para mostrar')`);
  }
  const salesChecks = await evaluate(`({ labels: !!document.querySelector('label[for=salesStatus]') &&
    !!document.querySelector('label[for=salesPaymentStatus]') && !!document.querySelector('label[for=salesPaymentProvider]'),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 })`);
  if (!salesEmpty || !salesChecks.labels || salesChecks.overflow) throw new Error('Verificación de pedidos incompleta');
  await captureState('pedidos-vacio');
  await checkViewports();
  results.push({ salesError, salesEmpty, ...salesChecks });
  await send('Page.navigate', { url: origin + '/sales/view/demo-sale' });
  let detailError = false;
  for (let i = 0; i < 60 && !detailError; i++) {
    await sleep(500);
    detailError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!detailError) throw new Error('No apareció el error del detalle');
  for (let i = 0; i < 20 && !await evaluate(`!!document.querySelector('.swal2-confirm')`); i++) await sleep(100);
  if (await evaluate(`!!document.querySelector('.swal2-confirm')`)) {
    await evaluate(`document.querySelector('.swal2-confirm').click()`);
  }
  const beforeRetry = saleDetailRequests;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  for (let i = 0; i < 20 && saleDetailRequests <= beforeRetry; i++) await sleep(250);
  if (saleDetailRequests <= beforeRetry) throw new Error('El detalle no reintentó');
  let bogotaDates;
  for (let i = 0; i < 30; i++) {
    bogotaDates = await evaluate(`({ loaded: document.body.innerText.includes('Entrega Confirmada'),
      localDay: document.body.innerText.includes('17 de dic de 2026'),
      utcDay: document.body.innerText.includes('18 de dic de 2026'),
      seconds: document.body.innerText.includes('9:00:01') && document.body.innerText.includes('9:00:02') && document.body.innerText.includes('9:00:03') })`);
    if (bogotaDates.loaded && bogotaDates.seconds) break;
    await sleep(250);
  }
  if (!bogotaDates.loaded || !bogotaDates.localDay || bogotaDates.utcDay || !bogotaDates.seconds) {
    throw new Error('La venta no conserva las horas locales de Bogotá: ' + JSON.stringify(bogotaDates));
  }
  await captureState('venta-fechas-bogota');
  const utcCompany = { id: 'company', currency: 'COP', timezone: 'UTC' };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentCompany', ${JSON.stringify(JSON.stringify(utcCompany))});
  ` });
  await evaluate(`localStorage.setItem('currentCompany', ${JSON.stringify(JSON.stringify(utcCompany))})`);
  await send('Page.navigate', { url: origin + '/sales/view/demo-sale' });
  let utcDates;
  for (let i = 0; i < 30; i++) {
    utcDates = await evaluate(`({ loaded: document.body.innerText.includes('Entrega Confirmada'),
      utcDay: document.body.innerText.includes('18 de dic de 2026'),
      seconds: document.body.innerText.includes('2:00:01') && document.body.innerText.includes('2:00:02') && document.body.innerText.includes('2:00:03') })`);
    if (utcDates.loaded && utcDates.seconds) break;
    await sleep(250);
  }
  if (!utcDates.loaded || !utcDates.utcDay || !utcDates.seconds) {
    throw new Error('La venta no conserva las horas locales de UTC: ' + JSON.stringify(utcDates));
  }
  await captureState('venta-fechas-utc');
  results.push({ detailError, detailRetried: true, bogotaDates, utcDates });
  if (!process.env.PANEL_B1_ONLY) {
  await send('Page.navigate', { url: origin + '/inventory' });
  let denied = false;
  for (let i = 0; i < 60 && !denied; i++) {
    await sleep(500);
    denied = await evaluate(`location.pathname === '/access-denied'`);
  }
  if (!denied) throw new Error('La URL de inventario no denegó acceso a ventas');
  results.push({ directUrlDenied: true });
  await send('Page.navigate', { url: origin + '/sales/order' });
  let formReady = false;
  for (let i = 0; i < 60 && !formReady; i++) {
    await sleep(500);
    formReady = await evaluate(`!!document.querySelector('#salePaymentMethod')`);
  }
  const formChecks = await evaluate(`({ labels: !!document.querySelector('label[for=saleBranch]') &&
    !document.querySelector('label[for=saleClient]') && !!document.querySelector('label[for=salePaymentMethod]'),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 })`);
  if (!formReady || !formChecks.labels || formChecks.overflow) throw new Error('Formulario de venta incompleto');
  await checkViewports();
  results.push({ formReady, ...formChecks });
  const inventoryUser = { ...salesUser, role: { permissions: { view_inventory: true } } };
  failNextInventory = true;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(inventoryUser))});
  ` });
  await send('Page.navigate', { url: origin + '/inventory' });
  let inventoryError = false;
  for (let i = 0; i < 60 && !inventoryError; i++) {
    await sleep(500);
    inventoryError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!inventoryError) throw new Error('No apareció el error de inventario');
  await captureState('inventario-error');
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let inventoryEmpty = false;
  for (let i = 0; i < 30 && !inventoryEmpty; i++) {
    await sleep(500);
    inventoryEmpty = await evaluate(`document.body.innerText.includes('No hay existencias registradas')`);
  }
  const inventoryChecks = await evaluate(`({ labels: !!document.querySelector('label[for=inventoryBranch]') &&
    !!document.querySelector('label[for=inventoryWarehouse]'),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 })`);
  await captureState('inventario-vacio');
  if (!inventoryEmpty || !inventoryChecks.labels || inventoryChecks.overflow) {
    throw new Error('Verificación de inventario incompleta: ' + JSON.stringify({ inventoryEmpty, ...inventoryChecks,
      text: await evaluate('document.body.innerText.slice(0, 1200)') }));
  }
  await checkViewports();
  results.push({ inventoryError, inventoryEmpty, ...inventoryChecks });
  if (process.env.PANEL_INLINE_STATES_ONLY) {
    console.log(JSON.stringify({ salesError, salesEmpty, inventoryError, inventoryEmpty, labels: salesChecks.labels && inventoryChecks.labels,
      overflow: salesChecks.overflow || inventoryChecks.overflow }));
  } else {
  const purchaseUser = { ...salesUser, role: { permissions: { view_inventory: true, manage_inventory: true } } };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(purchaseUser))});
  ` });
  await send('Page.navigate', { url: origin + '/purchasing/orders/add' });
  let purchaseReady = false;
  for (let i = 0; i < 60 && !purchaseReady; i++) {
    await sleep(500);
    purchaseReady = await evaluate(`!!document.querySelector('#purchaseSupplier')`);
  }
  const purchaseChecks = await evaluate(`({ labels: !!document.querySelector('label[for=purchaseSupplier]') &&
    !!document.querySelector('label[for=purchaseBranch]') && !!document.querySelector('label[for=purchasePaymentMethod]'),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 })`);
  if (!purchaseReady || !purchaseChecks.labels || purchaseChecks.overflow) throw new Error('Formulario de compra incompleto');
  await checkViewports();
  results.push({ purchaseReady, ...purchaseChecks });
  await send('Page.navigate', { url: origin + '/purchasing/orders/view/demo-purchase' });
  let purchaseError = false;
  for (let i = 0; i < 60 && !purchaseError; i++) {
    await sleep(500);
    purchaseError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!purchaseError) throw new Error('No apareció el error de compra');
  const purchaseBefore = purchaseDetailRequests;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  for (let i = 0; i < 20 && purchaseDetailRequests <= purchaseBefore; i++) await sleep(250);
  if (purchaseDetailRequests <= purchaseBefore) throw new Error('La compra no reintentó');
  const waitFor = async expression => {
    for (let i = 0; i < 60; i++) {
      if (await evaluate(expression)) return;
      await sleep(250);
    }
    throw new Error('No apareció el elemento esperado de recepción');
  };
  const clickText = text => evaluate(`[...document.querySelectorAll('button')]
    .find(button => button.textContent.includes(${JSON.stringify(text)}))?.click()`);
  await send('Page.navigate', { url: origin + '/purchasing/orders/view/demo-receipt' });
  await waitFor(`document.body.innerText.includes('Recibir Productos')`);
  await clickText('Recibir Productos');
  await waitFor(`document.body.innerText.includes('Confirmar Recepción')`);
  await clickText('Confirmar Recepción');
  await waitFor(`!!document.querySelector('.swal2-confirm')`);
  await evaluate(`document.querySelector('.swal2-confirm').click()`);
  await waitFor(`document.body.innerText.includes('Recuperar recepción')`);
  const receiptTimeOrigin = await evaluate('performance.timeOrigin');
  await send('Page.reload');
  await waitFor(`performance.timeOrigin !== ${receiptTimeOrigin}`);
  await waitFor(`document.body.innerText.includes('Recuperar recepción')`);
  await clickText('Recuperar recepción');
  for (let i = 0; i < 60 && receiptRequests.length < 2; i++) await sleep(250);
  if (receiptRequests.length !== 2 || !receiptRequests[0].key ||
      receiptRequests[0].key !== receiptRequests[1].key || receiptRequests[0].body !== receiptRequests[1].body) {
    throw new Error('La recepción no recuperó la misma clave y contenido tras recargar');
  }
  results.push({ purchaseReceiptRecovered: true });
  stockFixture = true;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(purchaseUser))});
  ` });
  await send('Page.navigate', { url: origin + '/inventory/stock-take' });
  await waitFor(`!!document.querySelector('select[aria-label=Bodega] option[value="warehouse-1"]')`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Nueva Toma')).click()`);
  await waitFor(`location.pathname.endsWith('/take-1') && !!document.querySelector('input[type=number]')`);
  await evaluate(`(() => { const input = document.querySelector('input[type=number]'); input.value = '6';
    input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await clickText('Aplicar Ajustes');
  await waitFor(`!!document.querySelector('.swal2-confirm')`);
  await evaluate(`document.querySelector('.swal2-confirm').click()`);
  for (let i = 0; i < 40 && !stockApplied; i++) await sleep(250);
  if (stockCreateBody?.warehouse_id !== 'warehouse-1' || stockCountBody?.items?.[0]?.counted_qty !== 6 || !stockApplied) {
    throw new Error('El conteo no guardó la bodega y la cantidad antes de aplicar');
  }
  stockFixture = false;
  results.push({ stockTakeWarehouseApplied: true });
  await send('Page.navigate', { url: origin + '/inventory/transfers' });
  let transferError = false;
  for (let i = 0; i < 60 && !transferError; i++) {
    await sleep(500);
    transferError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!transferError) throw new Error('No apareció el error de traslados');
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let transferEmpty = false;
  for (let i = 0; i < 30 && !transferEmpty; i++) {
    await sleep(500);
    transferEmpty = await evaluate(`document.body.innerText.includes('Aún no hay traslados.')`);
  }
  const transferLabels = await evaluate(`!!document.querySelector('label[for=transferSourceBranch]') &&
    !!document.querySelector('label[for=transferQuantity]')`);
  if (!transferEmpty || !transferLabels) throw new Error('Traslados incompletos');
  await checkViewports();
  const returnUser = { ...salesUser, role: { permissions: { view_sales: true, manage_sales: true } } };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(returnUser))});
  ` });
  await send('Page.navigate', { url: origin + '/returns' });
  let returnError = false;
  for (let i = 0; i < 60 && !returnError; i++) {
    await sleep(500);
    returnError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!returnError) throw new Error('No apareció el error de devoluciones');
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let returnEmpty = false;
  for (let i = 0; i < 30 && !returnEmpty; i++) {
    await sleep(500);
    returnEmpty = await evaluate(`document.body.innerText.includes('Aún no hay devoluciones registradas.')`);
  }
  if (!returnEmpty) throw new Error('Devoluciones no reintentó');
  await checkViewports();
  await send('Page.navigate', { url: origin + '/returns/new?sale_id=demo-return-sale' });
  await waitFor(`!!document.querySelector('.return-item-cards input[aria-label]')`);
  await evaluate(`document.querySelector('.return-item-cards input[aria-label]').click();
    const reason = document.querySelector('#return-reason'); reason.value = 'Producto defectuoso';
    reason.dispatchEvent(new Event('change', { bubbles: true }))`);
  await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Crear Devolución') && !b.disabled)`);
  await clickText('Crear Devolución');
  await waitFor(`!!document.querySelector('.swal2-confirm')`);
  await evaluate(`document.querySelector('.swal2-confirm').click()`);
  await waitFor(`document.body.innerText.includes('Recuperar devolución')`);
  const returnTimeOrigin = await evaluate('performance.timeOrigin');
  await send('Page.reload');
  await waitFor(`performance.timeOrigin !== ${returnTimeOrigin}`);
  await waitFor(`document.body.innerText.includes('Recuperar devolución')`);
  await clickText('Recuperar devolución');
  for (let i = 0; i < 60 && returnRequests.length < 2; i++) await sleep(250);
  if (returnRequests.length !== 2 || !returnRequests[0].key ||
      returnRequests[0].key !== returnRequests[1].key || returnRequests[0].body !== returnRequests[1].body) {
    throw new Error('La devolución no recuperó la misma clave y contenido tras recargar');
  }
  results.push({ saleReturnRecovered: true });
  const clientUser = { ...salesUser, role: { permissions: { manage_clients: true } } };
  failClientList = true;
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(clientUser))});
  ` });
  await send('Page.navigate', { url: origin + '/clients' });
  let clientError = false;
  for (let i = 0; i < 60 && !clientError; i++) {
    await sleep(500);
    clientError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!clientError) throw new Error('No apareció el error de clientes: ' + JSON.stringify(await evaluate(
    `({ path: location.pathname, text: document.body.innerText.slice(0, 800), feedback: document.querySelectorAll('app-request-feedback').length })`)));
  failClientList = false;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let clientEmpty = false;
  for (let i = 0; i < 30 && !clientEmpty; i++) {
    await sleep(500);
    clientEmpty = await evaluate(`document.body.innerText.includes('No hay clientes registrados')`);
  }
  if (!clientEmpty) throw new Error('Clientes no reintentó');
  failClientDetail = true;
  await send('Page.navigate', { url: origin + '/clients/view/demo-client' });
  let clientDetailError = false;
  for (let i = 0; i < 60 && !clientDetailError; i++) {
    await sleep(500);
    clientDetailError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!clientDetailError) throw new Error('No apareció el error de perfil');
  failClientDetail = false;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let clientDetailReady = false;
  for (let i = 0; i < 30 && !clientDetailReady; i++) {
    await sleep(500);
    clientDetailReady = await evaluate(`document.body.innerText.includes('Cliente de prueba')`);
  }
  if (!clientDetailReady) throw new Error('Perfil de cliente no reintentó');
  await checkViewports();
  posFixture = true;
  failPosSession = true;
  const posUser = { ...salesUser, branch_id: 'branch-1', role: { permissions: { manage_sales: true } } };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(posUser))});
  ` });
  await send('Page.navigate', { url: origin + '/pos' });
  let posError = false;
  for (let i = 0; i < 60 && !posError; i++) {
    await sleep(500);
    posError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!posError || await evaluate(`document.body.innerText.includes('Abrir caja')`)) {
    throw new Error('POS permitió abrir una caja sin verificarla');
  }
  failPosSession = false;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let posReady = false;
  for (let i = 0; i < 30 && !posReady; i++) {
    await sleep(500);
    posReady = await evaluate(`document.body.innerText.includes('Abrir caja')`);
  }
  if (!posReady) throw new Error('POS no recuperó el estado de caja');
  await checkViewports();
  posFixture = false;
  manufacturingFixture = true;
  failManufacturingOrders = true;
  const manufacturingUser = { ...salesUser, role: { permissions: { manage_inventory: true } } };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(manufacturingUser))});
  ` });
  await send('Page.navigate', { url: origin + '/manufacturing' });
  let manufacturingError = false;
  for (let i = 0; i < 60 && !manufacturingError; i++) {
    await sleep(500);
    manufacturingError = await evaluate(`!!document.querySelector('app-request-feedback [role=alert] button')`);
  }
  if (!manufacturingError) throw new Error('No apareció el error de fabricación');
  failManufacturingOrders = false;
  await evaluate(`document.querySelector('app-request-feedback [role=alert] button').click()`);
  let manufacturingReady = false;
  for (let i = 0; i < 30 && !manufacturingReady; i++) {
    await sleep(500);
    manufacturingReady = await evaluate(`document.body.innerText.includes('No hay órdenes de fabricación todavía.') &&
      !!document.querySelector('[aria-label="Producto terminado"]') && !!document.querySelector('[aria-label="Cantidad a producir"]')`);
  }
  if (!manufacturingReady) throw new Error('Fabricación no recuperó sus datos o etiquetas');
  await evaluate(`(() => {
    const product = document.querySelector('[aria-label="Producto terminado"]');
    product.value = 'product-1'; product.dispatchEvent(new Event('change', { bubbles: true }));
    const branch = document.querySelector('[aria-label="Sucursal"]');
    branch.value = 'branch-1'; branch.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  let manufacturingOptions = false;
  for (let i = 0; i < 30 && !manufacturingOptions; i++) {
    await sleep(300);
    manufacturingOptions = await evaluate(`!!document.querySelector('[aria-label="Variante del producto terminado"]') &&
      Array.from(document.querySelector('[aria-label="Bodega de fabricación"]')?.options || []).some(o => o.value === 'warehouse-1')`);
  }
  if (!manufacturingOptions) throw new Error('No aparecen las opciones de variante y bodega');
  await evaluate(`(() => {
    const warehouse = document.querySelector('[aria-label="Bodega de fabricación"]');
    warehouse.value = 'warehouse-1'; warehouse.dispatchEvent(new Event('change', { bubbles: true }));
    const branch = document.querySelector('[aria-label="Sucursal"]');
    branch.value = 'branch-2'; branch.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(300);
  if (!await evaluate(`document.querySelector('[aria-label="Bodega de fabricación"]').value === '' &&
    Array.from(document.querySelector('[aria-label="Bodega de fabricación"]').options).some(o => o.value === 'warehouse-2')`)) {
    throw new Error('La bodega no se reinició al cambiar de sucursal');
  }
  await checkViewports();
  appFixture = true;
  manufacturingFixture = false;
  const companyAdmin = { ...salesUser, role: { permissions: { manage_company: true } } };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('currentUser', ${JSON.stringify(JSON.stringify(companyAdmin))});
  ` });
  const appRoutes = [];
  for (const route of ['/commerce', '/apps/ecommerce']) {
    ecommerceEnabled = false;
    await send('Page.navigate', { url: origin + route });
    let denied = false;
    for (let i = 0; i < 60 && !denied; i++) {
      await sleep(500);
      denied = await evaluate(`location.pathname === '/apps/store'`);
    }
    if (!denied) throw new Error('La aplicación deshabilitada permitió ' + route);
    ecommerceEnabled = true;
    await send('Page.navigate', { url: origin + route });
    let enabled = false;
    for (let i = 0; i < 60 && !enabled; i++) {
      await sleep(500);
      enabled = await evaluate(`location.pathname === ${JSON.stringify(route)} && !!document.querySelector('app-ecommerce-overview')`);
    }
    if (!enabled) throw new Error('La aplicación habilitada no abrió ' + route);
    appRoutes.push({ route, denied, enabled });
  }
  results.push({ purchaseError, transferEmpty, transferLabels, returnEmpty, clientEmpty, clientDetailReady,
    posError, posReady, manufacturingReady, appRoutes });
  }
  console.log(JSON.stringify(results));
  }
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 2147483647, method: 'Browser.close' }));
  await sleep(1000);
  socket?.close(); browser.kill(); server.closeAllConnections(); server.close();
  await sleep(1000);
  // Bound cleanup on Windows, where Chrome can retain profile files briefly.
  if (dirname(resolve(profile)) === resolve(tmpdir()) && /^lumefy-panel-[A-Za-z0-9]+$/.test(basename(profile))) {
    const cleanup = spawnSync(process.execPath, ['-e',
      'require("node:fs").rmSync(process.argv[1], {recursive:true, force:true})', profile
    ], { timeout: 8000, windowsHide: true });
    if (cleanup.status !== 0) console.error('No se pudo limpiar el perfil temporal:', profile,
      cleanup.error?.message || cleanup.stderr?.toString().slice(0, 400));
  }
}
