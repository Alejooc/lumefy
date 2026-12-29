import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Chromium and the production Angular build are required. All API responses are synthetic.
const root = resolve(process.env.LUMEFY_ANGULAR_DIST || 'dist');
const evidence = resolve(process.env.LUMEFY_PM_EVIDENCE_DIR || '../docs/odd-evidence/revision-pm-sf');
async function capturePanel(name, width, send, evaluate) {
  if (!process.env.LUMEFY_PANEL_EVIDENCE_DIR || process.env.LUMEFY_PANEL_VALIDATE_ONLY) return;
  const directory = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
  await mkdir(directory, { recursive: true });
  await evaluate("window.scrollTo({top:0,behavior:'instant'})");
  await sleep(900);
  const fits = await evaluate('document.documentElement.scrollWidth <= window.innerWidth');
  if (!fits) {
    const shot = await send('Page.captureScreenshot', {format:'png'});
    await writeFile(join(directory, 'overflow-' + name + '-' + width + '.png'), Buffer.from(shot.data,'base64'));
    const overflow = await evaluate(`[innerWidth,document.documentElement.scrollWidth,[...document.querySelectorAll('*')]
      .filter(e=>e.getBoundingClientRect().right>document.documentElement.clientWidth+3 && e.getBoundingClientRect().width>0)
      .slice(0,30).map(e=>[e.tagName,e.className?.toString().slice(0,80),e.scrollWidth,e.clientWidth,Math.round(e.getBoundingClientRect().right)])]`);
    assert.fail(name + ' ' + width + ' overflow ' + JSON.stringify(overflow));
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(directory, name + '-' + width + '.png'), Buffer.from(shot.data, 'base64'));
}
const profile = await mkdtemp(join(tmpdir(), 'lumefy-audit-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function panelTestPath(path) {
  const ids = [
    ['/management/branches/', 'branch-qa'], ['/branches/', 'branch-qa'], ['/categories/', 'category-qa'],
    ['/apps/installed/', 'native-qa'], ['/products/', 'product-qa'], ['/sales/', 'venta-qa'],
    ['/returns/', 'return-qa'], ['/clients/', 'client-qa'], ['/purchasing/suppliers/', 'supplier-qa'],
    ['/purchasing/orders/', 'purchase-qa'], ['/purchasing/pricelists/edit/', 'price-qa'], ['/admin/companies/', 'company-qa-0'], ['/admin/plans/', 'plan-qa']
  ];
  const id = ids.find(([prefix]) => path.startsWith(prefix))?.[1] || 'qa-id';
  return path.replace(/:[\w]+/g, id);
}

async function wait(fn, label) {
  for (let i = 0; i < 120; i++) { try { const v = await fn(); if (v) return v; } catch {} await sleep(250); }
  throw new Error('Tiempo agotado: ' + label);
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path === '/qa-preview.html') {
      res.setHeader('Content-Type','text/html');
      res.end('<!doctype html><html lang="es"><title>Vista previa QA</title><body><main>Vista previa sintética de tienda</main></body></html>');
      return;
    }
    const file = resolve(root, '.' + path);
    if (file !== root && !file.startsWith(root + sep)) throw new Error();
    const data = await readFile(extname(file) ? file : join(root, 'index.html'));
    res.setHeader('Content-Type', mime[extname(file)] || 'text/html'); res.end(data);
  } catch (error) { console.error('Archivo local no disponible', req.url, root, error.message); res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const zoomAudit = process.env.LUMEFY_PANEL_PHASE === 'UI16_ZOOM';
if (zoomAudit) {
  await mkdir(join(profile, 'Default'), {recursive:true});
  await writeFile(join(profile, 'Default', 'Preferences'),
    JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
}
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-background-networking', '--no-proxy-server', '--no-first-run',
    ...(zoomAudit ? ['--window-size=1440,900'] : []), '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
let socket, debug;
const runtimeExceptions = [];
try {
  const port = await wait(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]), 'Chrome');
  const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; const timer = setTimeout(() => { pending.delete(key); reject(new Error(method)); }, 10000);
    pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params }));
  });
  const offers = [], calls = [];
  const stressFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_STRESS';
  const stressRequests = [];
  const stressProducts = Array.from({length:120}, (_, i) => ({
    id:'stress-'+i, sku:'CAT-'+String(i).padStart(3,'0'),
    name:'CATALOGO QA '+String(i).padStart(3,'0')+' — Producto de referencia con descripción extensa para sucursales y variantes',
    price:100, variants:[], is_active:true, sale_ok:true
  }));
  const source = { id: 'source-qa', name: 'Catálogo QA', provider_key: 'custom_rest', source_type: 'REST',
    base_url: 'https://provider.example.test', status: 'CONNECTED', is_active: true, configuration: {}, credentials_configured: true };
  const purchase = { id: 'purchase-qa', supplier_id: 'supplier-qa', branch_id: 'branch-qa', status: 'RECEIVED',
    supplier: { name: 'Distribuidora Norte' }, payment_method: 'CREDIT', total_amount: 90000,
    created_at: '2026-12-01T15:00:00Z', order_date: '2026-12-01T15:00:00Z',
    items: [{ id: 'line-qa', product_id: 'product-qa', product: { name: 'Sábana QA', sku: 'QA-160', tracking_type: 'LOT' },
      variant: { name: '160 cm', sku: 'QA-160' }, quantity: 2, received_qty: 2, returned_qty: 1, unit_cost: 45000, subtotal: 90000 }] };
  const adminApps = [{ id: 'app-qa', slug: 'native-qa', name: 'App QA', version: '1.0.0', is_listed: true, is_active: true }];
  const sale = { id: 'venta-qa', status: 'QUOTE', total: 120000, created_at: '2026-12-01T15:00:00Z',
    client: { name: 'Cliente de prueba' }, branch: { name: 'Sucursal Norte' }, items: [] };
  let createAttempts = 0;
  let companyMode = 'one';
  let salesLarge = false;
  let alertWrites = 0;
  let userSearchAttempts = 0, userWrites = 0;
  const supportWrites=[]; let recoveryAttempts=0;
  const saasFlow = ['UI15_FLOW','UI15_COMPANY_ACTIONS','UI15_PLAN_EDIT','UI15_BILLING_RECOVERY'].includes(process.env.LUMEFY_PANEL_PHASE);
  const billingAttempts=[]; let billingHistoryReads=0, billingVerifications=0;
  const notificationFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_NOTIFICATIONS';
  const templateFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_TEMPLATES';
  const templateListFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_TEMPLATE_LIST';
  const warehouseFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_WAREHOUSES';
  const transferReceiptRecovery = process.env.LUMEFY_PANEL_PHASE === 'UI12_TRANSFER_RECEIPT_RECOVERY';
  const transferDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_TRANSFER_DRAFT';
  let transferDraftWrites=0;
  const transferFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_TRANSFERS' || transferReceiptRecovery || transferDraftFlow;
  const transferRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_TRANSFER_ROLES';
  const transferOperationsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_TRANSFER_OPERATIONS';
  const commerceDashboardFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_COMMERCE_DASHBOARD';
  let commerceDashboardReads=0;
  const transferDispatchFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_TRANSFER_DISPATCH';
  const movementFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_MOVEMENT';
  const movementRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_MOVEMENT_ROLES';
  const historyRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_HISTORY_ROLES';
  const movementWrites = [];
  const stockTakeFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_STOCK_TAKE';
  const stockTakeRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_STOCK_TAKE_ROLES';
  const referenceFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_CATALOG_REFERENCES';
  const referenceRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_REFERENCE_ROLES';
  const categoryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_CATEGORIES';
  const categoryRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_CATEGORY_ROLES';
  const packingFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PACKING_ROLES';
  const pickingFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PICKING_ROLES';
  const pickingListFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PICKING_LIST';
  const pickingPrintFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PICKING_PRINT';
  const packageTypesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PACKAGE_TYPES';
  const logisticsBoardFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_LOGISTICS_BOARD';
  const shippingLogisticsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_SHIPPING_LOGISTICS';
  const purchaseRequestsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PURCHASE_REQUESTS';
  const auditRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_AUDIT_ROLES';
  const reportsRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_REPORTS_ROLES';
  const priceListsRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PRICE_LISTS';
  const integrationRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_INTEGRATION_ROLES';
  const purchaseFormRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PURCHASE_FORM_ROLES';
  const manufacturingRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_MANUFACTURING_ROLES';
  const productEditRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PRODUCT_EDIT_ROLES';
  const roleManagementFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_ROLE_MANAGEMENT';
  const crmRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_CRM_ROLES';
  const userManagementFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_USER_MANAGEMENT';
  const lotRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_LOT_ROLES';
  const productCreateSearchFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PRODUCT_CREATE_SEARCH';
  const productImportRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PRODUCT_IMPORT_ROLES';
  let productImportAttempts = 0;
  const qaOpportunities = Array.from({length:27},(_,i)=>({id:'opp-'+i,name:'Oportunidad QA '+String(i).padStart(2,'0'),
    stage:'NEW',expected_revenue:100,probability:10,contact_name:'Contacto QA'}));
  const qaManagedRoles = [{id:'admin-qa',name:'ADMINISTRADOR',permissions:{all:true}},
    ...Array.from({length:12},(_,i)=>({id:'role-qa-'+i,name:'Rol QA '+String(i).padStart(2,'0'),description:'Prueba',permissions:{view_products:true}}))];
  let reportQueries = [];
  let purchaseRequests = [];
  let boardRows = [];
  let shippingConfig = { destinations:[], methods:[], rules:[] };
  let packageTypes = [];
  let fulfillmentTasks = [];
  const appStoreFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_APP_STORE_ROLES';
  const marketplaceRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_MARKETPLACE_ROLES';
  const adminCommerceFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_ADMIN_COMMERCE_ROLES';
  const developerFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_DEVELOPER_DRAFT';
  const posFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_POS_ROLES';
  const productDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_PRODUCT_DRAFT';
  const purchaseDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_PURCHASE_DRAFT';
  let clientEditReads=0;
  let userFormReads=0, userRoleReads=0;
  const salesLeaveFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_SALES_LEAVE';
  const branchSaveFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_BRANCH_SAVE';
  const branchLoadFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_BRANCH_LOAD';
  let branchLoadReads = 0;
  const supplierRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_SUPPLIER_RECOVERY';
  const formOperationsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_FORM_OPERATIONS';
  const branchListRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_BRANCH_LIST_ROLES';
  const branchListFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_BRANCH_LIST' || branchListRolesFlow;
  let branchSearchReads = 0;
  const branchRows=Array.from({length:52},(_,i)=>({id:'branch-'+i,name:i===51?'Fallo QA':'Sucursal QA '+String(i).padStart(2,'0'),
    address:'Dirección QA',phone:'5550100',is_warehouse:true,allow_pos:true}));
  const formOperationWrites = [];
  let supplierPriceReads = 0;
  const supplierRecoveryWrites = [];
  const branchWrites=[];
  const branchDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_BRANCH_DRAFT';
  const userFormFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_USER_FORM';
  let priceSearchFailures=0;
  const priceSearchFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_PRICE_SEARCH';
  const priceDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_PRICE_DRAFT';
  const clientEditRecovery = process.env.LUMEFY_PANEL_PHASE === 'UI10_CLIENT_LOAD';
  const catalogClientDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_CATALOG_CLIENT_DRAFT';
  const supplierDraftFlow = process.env.LUMEFY_PANEL_PHASE === 'UI10_SUPPLIER_DRAFT';
  const variantDeleteFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_VARIANT_DELETE';
  let variantDeletes=0;
  const purchaseDetailRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PURCHASE_DETAIL_ROLES';
  const purchaseStatusFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PURCHASE_STATUS' || purchaseDetailRolesFlow;
  let purchaseStatusWrites=0;
  let developerRole='EDITOR', developerSaves=0;
  const developerVersions=[{id:'version-qa',version:'1.0.0',status:'DRAFT',history:[],
    manifest:{name:'App QA',description:'Descripción de prueba',screenshots:[],requested_scopes:['products:read'],capabilities:['external_api']}}];
  const storeApp={id:'app-qa',slug:'analytics-qa',name:'Analítica QA',description:'Medición sintética',
    category:'Analítica',version:'1',is_active:true,is_listed:true,requested_scopes:['products:read'],
    capabilities:['Reportes'],pricing_model:'included',monthly_price:0,setup_url:'/apps/installed/analytics-qa'};
  let storeInstalled=true, storeUninstalls=0;
  let qaAppSettings={account:'Cuenta QA'};
  let qaCompany={id:'qa',name:'Empresa QA',email:'qa@example.test',currency:'COP',
    currency_symbol:'$',timezone:'America/Bogota',plan:'PRO',subscription_status:'ACTIVE'};
  const pickingSale={id:'sale-qa',status:'PICKING',items:Array.from({length:52},(_,i)=>({
    id:'line-'+i,quantity:2,quantity_picked:0,product:{name:'Producto Ágil '+String(i+1).padStart(2,'0'),
      sku:'SKU-'+i,product_type:'PRODUCT'}
  }))};
  let pickingWrites=0;
  const packingType={id:'type-qa',name:'Caja QA',width:20,height:20,length:30,max_weight:10};
  const packingSale={id:'sale-qa',status:'PACKING',items:[
    {id:'line-qa',quantity:2,quantity_picked:2,product:{name:'Producto QA',sku:'SKU-QA',product_type:'PRODUCT'}}
  ]};
  const packingPackages=[];
  let packingWrites=0;
  const categoryRows = Array.from({length:52},(_,i)=>({id:'category-'+i,name:'Ágil QA '+String(i+1).padStart(2,'0'),description:'Categoría QA',parent_id:null}));
  let categoryWrites=0;
  const referenceRows = Object.fromEntries(['brands','units-of-measure'].map(kind=>[kind,
    Array.from({length:52},(_,i)=>({id:kind+'-'+i,name:'Ágil QA '+String(i+1).padStart(2,'0'),
      description:'Referencia QA',abbreviation:'kg'}))]));
  const referenceAttempts = new Map();
  const supplierPaymentWrites=[]; let supplierPaymentBalance=120;
  const supplierRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_SUPPLIER_ROLES';
  const supplierListRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_SUPPLIER_LIST_ROLES';
  const salesFormRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_SALES_FORM_ROLES';
  const salesActionsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_SALES_ACTIONS';
  const salesDetailFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_SALES_DETAIL';
  const salesDetailWrites=[];
  const salesSaveFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_SALES_SAVE';
  const salesGuardFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_SALES_GUARD';
  const formCollectionsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI16_FORM_COLLECTIONS';
  const navigationRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_NAVIGATION_RECOVERY';
  const brandingRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_BRANDING_RECOVERY';
  const contentRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_CONTENT_RECOVERY';
  const checkoutRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_CHECKOUT_RECOVERY';
  const settingsRecoveryFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_STORE_SETTINGS';
  const couponFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_COUPONS';
  const promotionFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PROMOTIONS';
  const collectionFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_COLLECTIONS';
  const paymentFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PAYMENTS';
  const publishFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PUBLISH';
  const designFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_DESIGN';
  let designThemes={}, designWrites=[];
  let publishRows=[], publishWrites=[];
  let paymentRows=[], paymentWrites=[];
  let collectionRows=[], collectionWrites=[];
  let promotionRows=[], promotionWrites=[];
  let couponRows=[], couponWrites=[];
  let settingsDomain = null;
  const domainWrites = [];
  const brandingWrites = [];
  const navigationWrites = [];
  const navigationItems = new Map();
  let navigationId = 0;
  const salesRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_SALES_ROLES' || salesFormRolesFlow || salesActionsFlow || salesSaveFlow || salesDetailFlow;
  const roleSales = Array.from({length:52},(_,i)=>({id:'venta-qa-'+String(i).padStart(2,'0'),status:'QUOTE',
    branch_id:'branch-qa',client_id:'client-qa',total:100,subtotal:100,tax:0,discount:0,shipping_cost:0,
    created_at:'2026-12-22T12:00:00Z',client:{name:'Cliente QA '+String(i+1).padStart(2,'0')},
    branch:{name:'Sucursal QA'},items:[{product_id:'product-qa',product:{name:'Café QA',sku:'CAF-QA'},quantity:1,price:100,discount:0,total:100}]}));
  if(salesActionsFlow) roleSales[1].status='CONFIRMED';
  const salesActionRequests=[];
  const salesSaveWrites=[];
  const takeWrites = [];
  const takeRows = Array.from({length:52},(_,i)=>({id:'take-'+i,status:'IN_PROGRESS',
    branch:{name:'Sucursal QA'},warehouse:{name:'Bodega QA'},warehouse_id:'warehouse-qa',
    created_at:'2026-12-22T12:00:00Z',item_count:52}));
  const takeDetail = {...takeRows[0],items:Array.from({length:52},(_,i)=>({id:'item-'+i,
    product:{name:'Producto Ágil '+String(i+1).padStart(2,'0'),sku:'SKU'+i},
    system_qty:10,counted_qty:null,difference:0}))};
  const historyFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_HISTORY';
  let historyFailures = 0;
  const historyRows = Array.from({length: 52}, (_, i) => ({
    id:'movement-' + i, type:i % 2 ? 'OUT' : 'IN', quantity:i % 2 ? -1 : 1,
    previous_stock:10, new_stock:11, reference_id:'REF-QA-' + String(i + 1).padStart(2,'0'),
    created_at:'2026-12-22T12:00:00Z', user:{full_name:'Ana QA'}
  }));
  let transferReads = 0, transferReceipts = 0, transferFailures = 0;
  const transferRows = Array.from({length: 52}, (_, i) => ({
    id: 'transfer-' + i, code: 'TR-QA-' + String(i + 1).padStart(2, '0'),
    source_branch_id: 'branch-qa', destination_branch_id: 'branch-qa',
    source_warehouse_id: 'warehouse-a', destination_warehouse_id: 'warehouse-b',
    source_warehouse_name: 'Origen QA', destination_warehouse_name: 'Destino QA',
    status: 'in_transit', created_at: '2026-12-22T12:00:00Z',
    lines: [{id: 'line-' + i, product_id: 'product-qa', product_name: 'Café QA', quantity: 4, received_quantity: 0}]
  }));
  if (transferDispatchFlow) transferRows[0].status='draft';
  const lotFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_LOTS';
  const inventoryRoleFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_INVENTORY_ROLES';
  const stockRoleFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_STOCK_ROLES';
  const stockExports=[];
  const stockFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_STOCK' || stockRoleFlow;
  const invoiceRoleFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_INVOICE_ROLES';
  const invoiceFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_INVOICE_SEARCH' || invoiceRoleFlow;
  const returnOperationsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_RETURN_OPERATIONS';
  const returnRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_RETURN_ROLES';
  const returnFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_RETURN_LIST' || returnRolesFlow || returnOperationsFlow;
  const purchaseListFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PURCHASE_LIST';
  const purchaseRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI12_PURCHASE_ROLES';
  const purchaseExportRequests = [];
  const supplierPurchasesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI11_SUPPLIER_PURCHASES';
  const profileFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PROFILE_EDIT';
  const profileRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PROFILE_ROLES';
  let platformProfileWrites = 0;
  let activeProfileRole = null;
  const mfaFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_PROFILE_MFA';
  let mfaReads=0, mfaRevokes=0, mfaSetups=0;
  let profileWrites=0, profileName='Ana QA';
  let supplierPurchaseReads=0, supplierPurchaseSecondReads=0;
  const clientTabsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_CLIENT_TABS';
  const clientRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_CLIENT_ROLES';
  const clientSearchRolesFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_CLIENT_SEARCH_ROLES';
  let clientActivityWrites=0;
  let clientPaymentWrites=0;
  let clientSalesReads=0;
  const clientSearchQueries=[];
  const clientSalesRows=Array.from({length:45},(_,i)=>({id:'pedido-'+String(i+1).padStart(3,'0'),
    created_at:'2026-12-22T12:00:00Z',branch_id:'branch-qa',status:'CONFIRMED',total:10,items:[]}));
  let purchaseListReads=0, purchaseSearchReads=0;
  const purchaseListRows=Array.from({length:52},(_,i)=>({id:'purchase-'+i,reference_number:'REF-'+String(i+1).padStart(2,'0'),
    supplier_id:'supplier-qa',supplier:{name:'Proveedor QA'},branch_id:'branch-qa',branch:{name:'Principal QA'},
    status:i%2?'DRAFT':'CONFIRMED',total_amount:10,created_at:'2026-12-22T12:00:00Z',items:[]}));
  let returnWrites=0, returnCreateWrites=0;
  const returnSale={id:'sale-qa-123',status:'DELIVERED',created_at:'2026-12-22T12:00:00Z',total:30,client:{name:'Cliente QA'},branch:{name:'Principal QA'},items:[{id:'item-qa',quantity:3,total:30,product:{name:'Producto QA',sku:'QA'}}]};
  const returnRows=Array.from({length:52},(_,i)=>({id:'return-'+String(i+1).padStart(3,'0'),sale_id:'sale-'+i,
    return_type:'PARTIAL',status:'PENDING',reason:'Motivo Ágil '+String(i+1).padStart(2,'0'),total_refund:10,
    refund_status:'NOT_REQUIRED',created_at:'2026-12-22T12:00:00Z',items:[]}));
  let invoiceReads=0, invoiceSearchFailures=0;
  let invoiceRoleName='', invoiceRoleRows=[], invoicePaymentWrites=0;
  const invoiceRows=Array.from({length:102},(_,i)=>({id:'invoice-'+i,number:'FAC-'+String(i+1).padStart(3,'0'),
    type:'SALE',status:'DRAFT',issue_date:'2026-12-22',total:10,amount_paid:0,items:[],payments:[]}));
  const stockRows=Array.from({length:52},(_,i)=>({id:'stock-'+i,product_id:'product-'+i,branch_id:'branch-qa',
    product:{name:'Producto Ágil '+String(i+1).padStart(2,'0'),sku:'SKU'+i},
    variant:{name:'Azul',sku:'AZUL'+i},branch:{name:'Principal QA'},warehouse:{name:'Bodega QA'},
    quantity:10,reserved_quantity:2,average_cost:20,batch_number:'L'+i}));
  let lotReads=0;
  const lotRows=Array.from({length:52},(_,i)=>({id:'lot-'+i,product_id:'product-qa',product_name:'Producto Ágil',
    branch_id:'branch-qa',branch_name:'Principal QA',lot_number:'Lote '+String(i+1).padStart(2,'0'),quantity:i+1,unit_cost:10}));
  const warehouseRows = Array.from({length:52},(_,i)=>({id:'warehouse-'+i,branch_id:'branch-qa',name:'Bodega Ágil '+String(i+1).padStart(2,'0'),code:'B'+i,allows_ecommerce:true}));
  const locationRows = Array.from({length:52},(_,i)=>({id:'location-'+i,warehouse_id:'warehouse-0',name:'Ubicación Ágil '+String(i+1).padStart(2,'0'),code:'U'+i,location_type:'STORAGE',is_dispatch_location:false}));
  let warehouseWrites=0, locationWrites=0, locationReads=0;
  const integrationFlow = process.env.LUMEFY_PANEL_PHASE === 'UI14_INTEGRATION';
  let integrationPlans = 0;
  const integrationConfirms = [];
  let integrationRun = null;
  let createdIntegration = null;
  const settingsFlow = process.env.LUMEFY_PANEL_PHASE === 'UI15_SETTINGS';
  let settingsReads = 0;
  const settingsWrites = [];
  const settingsFixture = [
    ['system_name','Lumefy QA'],['logo_url',''],['primary_color','#083b77'],['default_currency','USD'],
    ['default_language','es'],['maintenance_mode','false'],['allow_registrations','true']
  ].map(([key,value])=>({key,value,group:'system',is_public:false}));
  let landingFixture = {enabled:true,hero:{title:'Inicio QA',subtitle:'Prueba',cta_text:'Ver',cta_link:'/',image_url:''},
    features:[],clients:[],social:{},contact:{},pricing_visible:false};
  const templates = [];
  const templateWrites = [];
  const notificationAttempts = [];
  const notificationHistory = [];
  let notificationHistoryReads = 0;
  const saasCompanies = [{ id: 'company-qa-0', name: 'Comercio QA', tax_id: '900000001',
    email: 'comercio@example.test', plan: 'QA', is_active: true }];
  const saasReviews = [
    { id: 'review-1', app_slug: 'app-qa', publisher: 'Editor QA', version: '1.0.0', status: 'IN_REVIEW', manifest: { name: 'App QA', requested_scopes: [] }, changes: {} },
    { id: 'review-2', app_slug: 'app-b', publisher: 'Editor B', version: '2.0.0', status: 'IN_REVIEW', manifest: { name: 'App B', requested_scopes: [] }, changes: {} }
  ];
  const saasWrites = [];
  const saasPlans = [
    { id: 'plan-qa', name: 'Plan QA', code: 'QA', price: 0, currency: 'COP', duration_days: 30, is_active: true, limits: {} },
    { id: 'plan-pro', name: 'Plan Pro QA', code: 'PRO', price: 100, currency: 'COP', duration_days: 30, is_active: true, limits: {} }
  ];
  const saasBilling = [];
  const companySupport=[];
  let planLoadAttempts=0, planSaveAttempts=0;
  const healthReads={health:0,database:0,maintenanceWrites:0,broadcastReads:0,broadcastWrites:0};
  let broadcastFixture={message:'',is_active:false,type:'info'};
  let maintenanceFixture=false;
  let catalogReads=0;
  const dashboardReads={stats:0,billing:0};
  const catalogEntities={brands:[],'units-of-measure':[]}; let entityWrites=0;
  const supplierRows=Array.from({length:102},(_,i)=>({id:'supplier-'+i,name:'Proveedor QA '+String(i+1).padStart(3,'0'),
    email:'proveedor'+i+'@example.test',phone:'5550100',address:'Dirección QA'}));
  let supplierDetailReads=0, supplierSearchFailures=0, supplierWrites=0;
  const clientFlowRows=Array.from({length:102},(_,i)=>({id:'client-'+i,name:'Cliente QA '+String(i+1).padStart(3,'0'),
    status:i%2?'inactive':'active',email:'cliente'+i+'@example.test',tax_id:'QA'+i}));
  const clientFlowWrites=[]; let clientFlowReads=0, clientFlowFailure=0;
  const clientExports=[];
  const fixture = (path, request) => {
    if (stressFlow && path === '/products') {
      const params=new URL(request.url).searchParams, term=(params.get('search') || '').toUpperCase();
      const skip=Number(params.get('skip') || 0), limit=Number(params.get('limit') || 100);
      const rows=term==='LENTO' || term==='RAPIDO'
        ? [{...stressProducts[0], id:term, name:'Producto '+term, sku:term}]
        : stressProducts.filter(p => (p.name+' '+p.sku).toUpperCase().includes(term));
      return rows.slice(skip,skip+limit);
    }
    if (designFlow) {
      if(request.method==='OPTIONS') return {};
      if(path==='/storefront/') return [{id:'store-qa',name:'Tienda QA',is_enabled:true}];
      if(path==='/storefront/collections') return Array.from({length:12},(_,i)=>({id:'collection-qa-'+i,name:'Colección QA '+i,slug:'qa-'+i,is_visible:true}));
      if(path==='/storefront/published-products') return [{id:'product-qa',product_name:'Producto QA',slug:'qa',is_published:true}];
      if(path==='/storefront/store-qa/media') return [];
      if(path==='/storefront/store-qa/theme/components') return {components:[]};
      const match=path.match(/^\/storefront\/store-qa\/theme\/([^/]+)(?:\/(draft|publish|preview-session|revisions))?$/);
      if(match) {
        const key=match[1], action=match[2];
        const theme=designThemes[key] ||= {draft_document:{},draft_version:1,published_version:1,preview_url:origin+'/qa-preview.html'};
        if(action==='preview-session') return {preview_url:origin+'/qa-preview.html'};
        if(action==='revisions') return [];
        if(action==='draft' || action==='publish') {
          const payload=JSON.parse(request.postData||'{}'); designWrites.push({key,action,payload});
          if(action==='draft' && designWrites.filter(w=>w.action==='draft').length>1) {
            theme.draft_document=payload.document; theme.draft_version++;
          }
          return theme;
        }
        return theme;
      }
    }
    if (publishFlow) {
      if(request.method==='OPTIONS') return {};
      if(path==='/storefront/') return [{id:'store-qa',name:'Tienda QA',currency:'COP'}];
      if(path==='/products/ecommerce-publishable') {
        const params=new URL(request.url).searchParams, search=(params.get('search')||'').toLowerCase();
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||101);
        return publishRows.filter(p=>(p.name+' '+p.sku).toLowerCase().includes(search)).slice(skip,skip+limit);
      }
      if(path==='/products/bulk-publish') {
        const payload=JSON.parse(request.postData||'{}'); publishWrites.push(payload);
        if(publishWrites.length>1) publishRows=publishRows.map(p=>payload.product_ids.includes(p.id)?{...p,is_published:true}:p);
        return {published:payload.product_ids.length};
      }
    }
    if (paymentFlow) {
      if (request.method==='OPTIONS') return {};
      if (path==='/storefront/') return [{id:'store-qa',name:'Tienda QA'}];
      if (path==='/storefront/payment-gateways' || /^\/storefront\/payment-gateways\/[^/]+$/.test(path)) {
        if(request.method==='GET') return paymentRows;
        const payload=JSON.parse(request.postData||'{}'), id=path.split('/')[3] || 'gateway-new';
        paymentWrites.push({method:request.method,payload});
        const saved={...payload,id,secret_key_encrypted:null};
        if(paymentWrites.length!==1) {
          if(request.method==='PUT') paymentRows=paymentRows.map(p=>p.id===id?saved:p);
          else paymentRows.push(saved);
        }
        return saved;
      }
    }
    if (collectionFlow) {
      if (request.method==='OPTIONS') return {};
      if (path==='/storefront/') return [{id:'store-qa',name:'Tienda QA'}];
      if (path==='/storefront/collections') {
        if(request.method==='GET') {
          const params=new URL(request.url).searchParams, search=(params.get('search')||'').toLowerCase();
          const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||101);
          return collectionRows.filter(c=>(c.name+' '+c.slug).toLowerCase().includes(search)).slice(skip,skip+limit);
        }
        const payload=JSON.parse(request.postData||'{}'), saved={...payload,id:'collection-new'};
        collectionWrites.push({method:request.method,path,payload}); collectionRows.unshift(saved); return saved;
      }
      if (/^\/storefront\/collections\/[^/]+\/rules$/.test(path)) {
        if(request.method==='GET') return [];
        collectionWrites.push({method:request.method,path,payload:JSON.parse(request.postData||'{}')});
        return {added_count:0,removed_count:0,excluded_count:0};
      }
      if (/^\/storefront\/collections\/[^/]+\/products$/.test(path)) return [];
      if (/^\/storefront\/collections\/[^/]+$/.test(path)) {
        const payload=JSON.parse(request.postData||'{}'), id=path.split('/').pop(), saved={...payload,id};
        collectionWrites.push({method:request.method,path,payload});
        collectionRows=collectionRows.map(c=>c.id===id?saved:c); return saved;
      }
    }
    if (promotionFlow && /^\/storefront\/promotions\/(?:[^/]+(?:\/duplicate)?)?$/.test(path)) {
      const params=new URL(request.url).searchParams;
      if(request.method==='OPTIONS') return {};
      if(request.method==='GET') {
        const search=(params.get('search')||'').toLowerCase(), enabled=params.get('enabled');
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||101);
        return promotionRows.filter(p=>(p.name+' '+(p.code||'')).toLowerCase().includes(search) && (enabled===null || p.is_enabled===(enabled==='true'))).slice(skip,skip+limit);
      }
      const payload=JSON.parse(request.postData || '{}'), id=path.split('/')[3];
      promotionWrites.push({method:request.method,payload});
      const saved={...payload,id:id || 'promotion-new',is_enabled:true};
      if(promotionWrites.length!==1) {
        if(path.endsWith('/duplicate')) { saved.id='promotion-copy'; saved.is_enabled=false; promotionRows.unshift(saved); }
        else if(request.method==='POST') promotionRows.unshift(saved);
        else if(request.method==='PUT') promotionRows=promotionRows.map(p=>p.id===id?saved:p);
        else if(request.method==='DELETE') promotionRows=promotionRows.map(p=>p.id===id?{...p,is_enabled:false}:p);
      }
      return saved;
    }
    if (couponFlow && /^\/storefront\/coupons\/?(?:[^/]+)?$/.test(path)) {
      const params=new URL(request.url).searchParams;
      if(request.method==='OPTIONS') return {};
      if(request.method==='GET') {
        const search=(params.get('search')||'').toLowerCase(), enabled=params.get('enabled');
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||101);
        return couponRows.filter(c=>c.code.toLowerCase().includes(search) && (enabled===null || c.is_enabled===(enabled==='true'))).slice(skip,skip+limit);
      }
      const payload=JSON.parse(request.postData || '{}'), id=path.split('/').pop() || 'coupon-new';
      couponWrites.push({method:request.method,payload});
      const saved={...payload,id:request.method==='POST'?'coupon-new':id,is_active:true};
      if(couponWrites.length!==1) {
        if(request.method==='POST') couponRows.unshift(saved);
        else if(request.method==='PUT') couponRows=couponRows.map(c=>c.id===id?saved:c);
        else if(request.method==='DELETE') couponRows=couponRows.map(c=>c.id===id?{...c,is_enabled:false}:c);
      }
      return saved;
    }
    if (settingsRecoveryFlow && path === '/storefront/domains') {
      if(request.method==='GET') return settingsDomain?[settingsDomain]:[];
      if(request.method==='POST') {
        const payload=JSON.parse(request.postData || '{}'); domainWrites.push(payload);
        settingsDomain={...payload,id:'domain-qa',is_verified:false,verification_record:'_lumefy.tienda.example.test',verification_value:'qa-token'};
        return settingsDomain;
      }
    }
    if ((brandingRecoveryFlow || contentRecoveryFlow || checkoutRecoveryFlow || settingsRecoveryFlow) && path === '/storefront/store-qa' && request.method === 'PUT') {
      const payload=JSON.parse(request.postData || '{}'); brandingWrites.push(payload);
      return {id:'store-qa',name:'Tienda QA',...payload};
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CLIENT_FLOW' && path === '/clients/export' && request.method === 'GET') {
      clientExports.push(Object.fromEntries(new URL(request.url).searchParams)); return {synthetic:true};
    }
    if (navigationRecoveryFlow && /^\/storefront\/navigation(?:\/[^/]+)?$/.test(path)) {
      if (request.method === 'GET') return [...navigationItems.values()];
      if (request.method === 'OPTIONS') return {};
      if (request.method === 'DELETE') {
        const id=path.split('/').pop(); navigationItems.delete(id);
        navigationWrites.push({method:'DELETE',id}); return {ok:true};
      }
      const payload = JSON.parse(request.postData || '{}');
      const id = request.method === 'PUT' ? path.split('/').pop() : 'nav-qa-' + (++navigationId);
      navigationWrites.push({method:request.method,id,label:payload.label});
      if (navigationWrites.length !== 3) navigationItems.set(id,{...payload,id});
      return {...payload,id};
    }
    if (navigationRecoveryFlow && path === '/storefront/collections') return [];
    if(salesSaveFlow && ((path==='/sales' && request.method==='POST') || (/^\/sales\/venta-qa-\d+$/.test(path) && request.method==='PUT'))) {
      const key=Object.entries(request.headers).find(([name])=>name.toLowerCase()==='idempotency-key')?.[1];
      const payload=JSON.parse(request.postData || '{}'); salesSaveWrites.push({path,key,payload});
      return {id:'venta-qa-new',...payload};
    }
    if(salesActionsFlow && path==='/integrations/sources') return [{id:'source-qa',name:'Conexión QA',provider_key:'eleganthome',is_active:true}];
    if(salesActionsFlow && /^\/integrations\/sales\/venta-qa-\d+\/supplier-order-plan$/.test(path)) {
      return {groups:[{source_id:'source-qa',supplier_id:'supplier-qa',lines:[{sku:'QA-01',quantity:1}]}],pending:[]};
    }
    if(salesActionsFlow && (path==='/sales/export' || /^\/sales\/venta-qa-\d+\/pdf\//.test(path))) {
      salesActionRequests.push(path); return {content:'Documento sintético QA'};
    }
    if(purchaseRolesFlow && path==='/purchases/export') {
      purchaseExportRequests.push(Object.fromEntries(new URL(request.url).searchParams));
      return {content:'Exportación sintética QA'};
    }
    if(branchListFlow && path==='/branches') {
      const q=new URL(request.url).searchParams, search=(q.get('search')||'').toLowerCase();
      const rows=branchRows.filter(b=>b.name.toLowerCase().includes(search));
      const skip=Number(q.get('skip')||0), limit=Number(q.get('limit')||100);
      return rows.slice(skip,skip+limit);
    }
    if(branchListFlow && path.startsWith('/branches/')) return branchRows.find(b=>b.id===path.split('/')[2]);
    if(formOperationsFlow && ['POST','PUT'].includes(request.method) &&
      /^\/(branches|categories|clients|suppliers|products|pricelists)(\/[^/]+)?\/?$/.test(path)) {
      const payload=JSON.parse(request.postData); formOperationWrites.push({path,method:request.method,payload});
      return {...payload,id:'record-qa'};
    }
    if(formOperationsFlow && path==='/pricelists') return [];
    if(formOperationsFlow && path==='/pricelists/price-qa') return {id:'price-qa',name:'Lista QA',type:'SALE',currency:'USD',
      active:true,pricing_mode:'FIXED',base_source:'INTERNAL_PRICE',adjustment_value:0,rounding_mode:'NEAREST',rounding_step:0,items:[],source_rules:[]};
    if(formOperationsFlow && path==='/products/product-qa') return {id:'product-qa',name:'Producto QA',sku:'QA-01',price:20,cost:10,
      tax_rate:0,product_type:'STORABLE',is_active:true,variants:[],images:[]};
    if(supplierRecoveryFlow && path==='/pricelists') return [{id:'cost-qa',name:'Costos QA',currency:'COP'}];
    if(supplierRecoveryFlow && path==='/suppliers' && request.method==='POST') {
      const data=JSON.parse(request.postData); supplierRecoveryWrites.push(data); return {...data,id:'supplier-new-qa'};
    }
    if(process.env.LUMEFY_PANEL_GUARD_BATCH==='extended') {
      if(path==='/products/product-qa') return {id:'product-qa',name:'Producto QA',sku:'SKU-QA',price:20,is_active:true,variants:[]};
      if(path==='/pricelists/price-qa') return {id:'price-qa',name:'Lista QA',type:'SALE',currency:'COP',
        active:true,pricing_mode:'FIXED',base_source:'INTERNAL_PRICE',items:[],source_rules:[]};
    }
    if(path==='/branches/branch-qa') return {id:'branch-qa',name:'Sucursal fuera de primera página QA',is_warehouse:true,allow_pos:true};
    if(path==='/categories/category-qa') return {id:'category-qa',name:'Categoría QA',description:'Datos sintéticos',parent_id:null};
    if(branchSaveFlow && path==='/branches' && request.method==='POST') {
      const payload=JSON.parse(request.postData); branchWrites.push(payload); return {...payload,id:'branch-new-qa'};
    }
    if (userFormFlow) {
      if(path==='/roles') return [{id:'role-qa',name:'Ventas QA',description:'Acceso comercial'}];
      if(path==='/users/user-qa') return {id:'user-qa',full_name:'Usuario QA',email:'usuario@example.test',
        role_id:'role-qa',is_active:true};
    }
    if (priceSearchFlow) {
      const first={id:'product-qa',name:'Producto inicial QA',sku:'SKU-001',variants:[]};
      const second={id:'product-102',name:'Producto remoto QA',sku:'SKU-102',variants:[]};
      if(path==='/pricelists/price-qa') return {id:'price-qa',name:'Lista QA',type:'SALE',currency:'COP',
        active:true,pricing_mode:'FIXED',base_source:'INTERNAL_PRICE',items:[{id:'item-qa',product_id:first.id,min_quantity:1,price:10}],source_rules:[]};
      if(path==='/products/product-qa') return first;
      if(path==='/products') {
        const term=new URL(request.url).searchParams.get('search') || '';
        return term.includes('102') ? [second] : [first];
      }
    }
    if (variantDeleteFlow) {
      if(path==='/products/product-qa') return {id:'product-qa',name:'Café QA',is_active:true,
        variants:[{id:'variant-qa',name:'Talla S',sku:'QA-S',price:100}]};
      if(path==='/products/product-qa/variants/variant-qa' && request.method==='DELETE') { variantDeletes++; return {}; }
    }
    if (purchaseStatusFlow) {
      if (path==='/purchases/purchase-qa/status' && request.method==='PUT') {
        purchaseStatusWrites++;
        return {...purchase,status:new URL(request.url).searchParams.get('status') || 'CONFIRMED'};
      }
      if (path==='/purchases/purchase-qa') return {...purchase,status:'VALIDATION',
        items:purchase.items.map(item=>({...item,received_qty:0,returned_qty:0}))};
    }
    if (posFlow) {
      if (path==='/pos/config') return {show_sessions_manager:true,session_visibility_scope:'branch',allow_multiple_open_sessions_per_branch:true,over_short_alert_threshold:20};
      if (path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path==='/clients') return [];
      if (path==='/pos/sessions/current') return {id:'session-qa',branch_id:'branch-qa',user_id:'qa',status:'OPEN',opened_at:'2026-12-20T10:00:00Z',opening_amount:100,expected_amount:100};
      if (path==='/pos/products') return [{id:'product-qa',name:'Producto caja QA',sku:'SKU-CAJA',barcode:'123456',price:25,stock:5,variants:[]}];
      if (path==='/pos/sessions') return [];
    }
    if (developerFlow) {
      if (path==='/developer-marketplace/workspace') return [{id:'org-qa',name:'Editor QA',role:developerRole}];
      if (path==='/developer-marketplace/organizations/org-qa/apps') return [{id:'dev-app-qa',slug:'app-qa'}];
      if (path==='/developer-marketplace/apps/dev-app-qa/versions') {
        if (request.method==='POST') {
          developerSaves++;
          const data=JSON.parse(request.postData);
          if (developerSaves>1) developerVersions.push({id:'version-new',...data,status:'DRAFT',history:[]});
          return developerVersions.at(-1);
        }
        return developerVersions;
      }
    }
    if (appStoreFlow || marketplaceRolesFlow) {
      if (path==='/apps/catalog') return [storeApp];
      if (path==='/apps/installed') return storeInstalled ? [{slug:storeApp.slug,name:storeApp.name,is_enabled:true,
        installed_version:'1',setup_url:storeApp.setup_url}] : [];
      if (path==='/apps/uninstall/analytics-qa' && request.method==='POST') {
        storeUninstalls++; storeInstalled=false; return {slug:storeApp.slug,is_enabled:false};
      }
      if (path==='/apps/install/analytics-qa' && request.method==='POST') {
        storeInstalled=true; return {slug:storeApp.slug,is_enabled:true,new_api_key:'synthetic-key-qa'};
      }
      if (path==='/apps/invitations/redeem' && request.method==='POST') return {slug:'analytics-qa'};
      if (path==='/apps/installed/analytics-qa') return {
        ...storeApp,install_id:'install-qa',app_id:'app-qa',is_enabled:true,installed_version:'1',
        settings:qaAppSettings,default_config:{},config_schema:{type:'object',
          properties:{account:{type:'string',title:'Cuenta',}},required:['account']},capabilities:[],
        granted_scopes:[],billing_status:'included'
      };
      if (path==='/apps/installed/analytics-qa/events') return [];
      if (path==='/apps/installed/analytics-qa/billing') return {status:'included',amount:0,currency:'USD'};
      if (path==='/apps/config/analytics-qa' && request.method==='PUT') {
        qaAppSettings=JSON.parse(request.postData).settings;return {slug:'analytics-qa',settings:qaAppSettings};
      }
    }
    if (adminCommerceFlow) {
      if (path==='/companies/me') {
        if(request.method==='PUT') Object.assign(qaCompany,JSON.parse(request.postData));
        return qaCompany;
      }
      if (path==='/companies/me/plan-usage') return {plan_code:'PRO',plan_name:'Profesional',limits:{users:20},usage:{users:3}};
      if (path==='/companies/me/billing') return Array.from({length:15},(_,i)=>({id:'bill-'+i,plan_code:'PRO',
        period_start:'2026-01-01',period_end:'2026-01-31',amount:100,currency:'COP',status:'PAID',reference:'QA-'+i}));
      if (path==='/storefront/' || path==='/storefront') return [{id:'store-qa',name:'Tienda QA',is_enabled:true,
        theme_key:'default',language:'es',currency:'COP',subdomain:'qa'}];
      if (path==='/storefront/operations/exceptions') return {storefront_exceptions:[],integration_failures:[],
        storefront_exception_count:0,integration_failure_count:0};
      if (path.endsWith('/readiness')) return {ready:false,issues:[],checks:[]};
      if (path.startsWith('/storefront/')) return [];
    }
    if (productImportRolesFlow && path==='/products/import' && request.method==='POST') {
      productImportAttempts++;
      return productImportAttempts%2 ? {success:false,count:0,errors:['Fila QA inválida']} :
        {success:true,count:1,products_created:1,errors:[]};
    }
    if (productCreateSearchFlow) {
      if(path==='/categories') return [{id:'category-qa',name:'Categoría QA'}];
      if(path==='/brands') return [{id:'brand-qa',name:'Marca QA'}];
    }
    if (userManagementFlow) {
      if(path==='/roles') return [{id:'role-qa',name:'Ventas QA',permissions:{view_sales:true}}];
      const rows=Array.from({length:27},(_,i)=>({id:'user-qa-'+i,full_name:'Usuario QA '+String(i).padStart(2,'0'),
        email:'usuario'+i+'@example.test',role_id:'role-qa',role:{name:'Ventas QA'},is_active:true}));
      if(path==='/users'){
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase();
        const filtered=rows.filter(r=>[r.full_name,r.email,r.role.name].join(' ').toLowerCase().includes(term));
        const skip=Number(p.get('skip') || 0);return filtered.slice(skip,skip+Number(p.get('limit') || 100));
      }
      if(path.startsWith('/users/user-qa-')) return rows.find(r=>r.id===path.split('/').at(-1));
    }
    if (crmRolesFlow && path.startsWith('/crm/opportunities')) {
      if(request.method==='POST'){const row={...JSON.parse(request.postData),id:'opp-new'};qaOpportunities.unshift(row);return row;}
      if(request.method==='PUT'){const row=qaOpportunities.find(r=>r.id===path.split('/').at(-1));Object.assign(row,JSON.parse(request.postData));return row;}
      const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase(),stage=p.get('stage');
      const rows=qaOpportunities.filter(r=>(!stage || r.stage===stage) && [r.name,r.contact_name].join(' ').toLowerCase().includes(term));
      const skip=Number(p.get('skip') || 0);return rows.slice(skip,skip+Number(p.get('limit') || 100));
    }
    if (roleManagementFlow) {
      if (path==='/roles') return qaManagedRoles;
      if (path.startsWith('/roles/') && request.method==='PUT') return {...JSON.parse(request.postData),id:path.split('/').at(-1)};
    }
    if (productEditRolesFlow) {
      if (path==='/products/product-qa') return {id:'product-qa',name:'Producto QA',sku:'SKU-QA',price:20,cost:10,
        is_active:true,sale_ok:true,purchase_ok:true,variants:[{id:'variant-qa',name:'Talla S',sku:'QA-S',price:20}],images:[]};
      if (path==='/suppliers') return [{id:'supplier-qa',name:'Proveedor remoto QA'}];
      if (path.startsWith('/supplier-product-links')) return [];
    }
    if (manufacturingRolesFlow) {
      if (path==='/products') return [{id:'product-qa',name:'Producto QA',sku:'SKU-QA',variants:[]}];
      if (path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path==='/warehouses' || path==='/warehouses/') return [{id:'warehouse-qa',name:'Bodega QA',branch_id:'branch-qa',is_active:true}];
      if (path==='/manufacturing/boms') return [{id:'bom-qa',product_id:'product-qa',quantity:1,lines:[]}];
      if (path==='/manufacturing/orders') {
        if(request.method==='POST') return {id:'orden-nueva-qa',...JSON.parse(request.postData),status:'DRAFT'};
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase();
        const rows=Array.from({length:27},(_,i)=>({id:'orden-qa-'+String(i).padStart(2,'0'),bom_id:'bom-qa',
          branch_id:'branch-qa',warehouse_id:'warehouse-qa',quantity:1,status:'DRAFT'}))
          .filter(r=>[r.id,r.status,'Producto QA SKU-QA Sucursal QA'].join(' ').toLowerCase().includes(term));
        const skip=Number(p.get('skip') || 0);return rows.slice(skip,skip+Number(p.get('limit') || 100));
      }
      const action=path.match(/^\/manufacturing\/orders\/([^/]+)\/(confirm|cancel|complete)$/);
      if (action) return {id:action[1],bom_id:'bom-qa',branch_id:'branch-qa',warehouse_id:'warehouse-qa',quantity:1,
        status:action[2]==='confirm'?'CONFIRMED':action[2]==='cancel'?'CANCELLED':'DONE'};
      if (path==='/inventory') return [];
    }
    if (purchaseFormRolesFlow) {
      if (path==='/suppliers') return [{id:'supplier-qa',name:'Proveedor QA'}];
      if (path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path==='/products') return [{id:'product-qa',name:'Producto remoto QA',sku:'SKU-REMOTO',variants:[]}];
      if (path==='/pricelists' || path==='/suppliers/supplier-qa/offers') return [];
      if (path==='/purchases' && request.method==='POST') return {id:'purchase-qa'};
    }
    if (integrationRolesFlow) {
      if (path==='/apps/availability') return [{slug:'eleganthome',is_enabled:true}];
      if (path==='/integrations/connectors') return [{provider_key:'eleganthome',app_slug:'eleganthome',name:'ElegantHome',
        version:'1',capabilities:[],entities:[],auth_types:[],pagination_modes:[]}];
      if (path==='/integrations/available-suppliers' || /^\/integrations\/sources\/[^/]+\/runs$/.test(path)) return [];
      if (path==='/integrations/sources') return Array.from({length:15},(_,i)=>({id:'source-qa-'+i,name:'Conexión QA '+String(i).padStart(2,'0'),
        provider_key:'eleganthome',source_type:'REST',base_url:'https://example.test',auth_type:'api_key',configuration:{},
        credentials_configured:true,status:'CONNECTED',is_active:true,inventory_sync_mode:'MANUAL'}));
    }
    if (priceListsRolesFlow) {
      if (path==='/products') return [{id:'product-qa',name:'Producto QA',sku:'SKU-QA'}];
      if (path==='/pricelists' || path==='/pricelists/') {
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase();
        const rows=Array.from({length:52},(_,i)=>({id:'price-qa-'+i,name:'Lista QA '+String(i).padStart(2,'0'),
          type:i%2?'SALE':'PURCHASE',currency:'COP',active:true,pricing_mode:'FIXED',base_source:'INTERNAL_PRICE',items:[],source_rules:[]}))
          .filter(r=>r.name.toLowerCase().includes(term) && (!p.get('type') || r.type===p.get('type')));
        const skip=Number(p.get('skip') || 0);return rows.slice(skip,skip+Number(p.get('limit') || 100));
      }
      if (/^\/pricelists\/price-qa-\d+$/.test(path)) return {id:path.split('/').at(-1),name:'Lista QA',type:'SALE',
        currency:'COP',active:true,pricing_mode:'FIXED',base_source:'INTERNAL_PRICE',items:[],source_rules:[]};
    }
    if (reportsRolesFlow) {
      if (path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path.startsWith('/reports/')) {
        reportQueries.push({path,params:Object.fromEntries(new URL(request.url).searchParams)});
        if (path==='/reports/financial-summary') return {revenue:100,cost:40,profit:60,margin:60};
        if (path==='/reports/inventory-value') return {total_items:5,total_value:100,low_stock_items:1};
        if (path==='/reports/daily-close') return {date:'2026-01-01',sales_count:1,gross_sales:100,net_sales:100};
        if (path==='/reports/pos-operations') return {date:'2026-01-01',top_cashiers:[],alert_threshold:20};
        return [];
      }
    }
    if (auditRolesFlow) {
      if (path==='/audit/users') return [{id:'user-qa',full_name:'Ana QA',email:'qa@example.test'}];
      if (path==='/audit' || path==='/audit/') {
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase(),skip=Number(p.get('skip') || 0);
        return Array.from({length:52},(_,i)=>({id:'log-'+i,user_id:'user-qa',company_id:'qa',action:i%2?'UPDATE':'CREATE',
          entity_type:'Product',entity_id:'REF-QA-'+String(i).padStart(2,'0'),created_at:'2026-01-01T12:00:00Z',
          user:{full_name:'Ana QA',email:'qa@example.test'},details:{nota:'Prueba QA'}}))
          .filter(r=>(!p.get('action') || r.action===p.get('action')) && [r.entity_id,r.action,r.entity_type,r.user.full_name].join(' ').toLowerCase().includes(term))
          .slice(skip,skip+Number(p.get('limit') || 50));
      }
    }
    if (purchaseRequestsFlow) {
      if (path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path==='/products') return [{id:'product-qa',name:'Café QA',sku:'CAF-QA',purchase_ok:true}];
      if (path==='/suppliers') return [{id:'supplier-qa',name:'Proveedor QA'}];
      if (path==='/procurement/requests') {
        if (request.method==='POST') {
          const body=JSON.parse(request.postData), row={id:'request-new',...body,status:'DRAFT',created_at:'2026-01-01T12:00:00Z',
            items:body.items.map((i,n)=>({...i,id:'line-new-'+n,product:{id:'product-qa',name:'Café QA'}})),quotes:[]};
          purchaseRequests.unshift(row);return row;
        }
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase(),status=p.get('status');
        const rows=purchaseRequests.filter(r=>(!status || r.status===status) && [r.id,r.notes,...r.items.map(i=>i.product?.name)].join(' ').toLowerCase().includes(term));
        const skip=Number(p.get('skip') || 0);return rows.slice(skip,skip+Number(p.get('limit') || 500));
      }
      const status=path.match(/^\/procurement\/requests\/([^/]+)\/status$/);
      if (status && request.method==='PUT') { const r=purchaseRequests.find(r=>r.id===status[1]);r.status=JSON.parse(request.postData).status;return r; }
      const quote=path.match(/^\/procurement\/requests\/([^/]+)\/quotes$/);
      if (quote && request.method==='POST') {
        const r=purchaseRequests.find(r=>r.id===quote[1]),body=JSON.parse(request.postData);
        const q={id:'quote-qa',...body,status:'SUBMITTED',total_amount:10,supplier:{name:'Proveedor QA'}};
        r.quotes.push(q);return q;
      }
      if (path==='/procurement/quotes/quote-qa/accept' && request.method==='POST') return {purchase_id:'purchase-qa'};
    }
    if (logisticsBoardFlow) {
      if (path === '/logistics/metrics') return [{warehouse_id:'wh-qa',warehouse_name:'Bodega QA',available_stock:20,reserved_stock:2,picking:1,packing:0,delayed:0}];
      if (path === '/logistics/board') {
        const p=new URL(request.url).searchParams, term=(p.get('search') || '').toLowerCase();
        const skip=Number(p.get('skip') || 0), limit=Number(p.get('limit') || 500);
        return Object.fromEntries(['CONFIRMED','PICKING','PACKING','DISPATCHED'].filter(s=>!p.get('stage') || p.get('stage')===s)
          .map(s=>[s,boardRows.filter(r=>r.status===s && [r.id,r.client_name,r.warehouse_name].join(' ').toLowerCase().includes(term)).slice(skip,skip+limit)]));
      }
      if (path==='/logistics/board/move' && request.method==='POST') {
        const body=JSON.parse(request.postData);boardRows.find(r=>r.id===body.sale_id).status=body.status;return {ok:true};
      }
    }
    if (shippingLogisticsFlow) {
      if (path==='/apps/availability' || path==='/apps/installed') return [{slug:'ecommerce',is_enabled:true}];
      if (path==='/storefront/') return [{id:'store-qa',name:'Tienda QA',is_active:true}];
      if (path==='/storefront/shipping/config') return shippingConfig;
      const match=path.match(/^\/storefront\/shipping\/(destinations|methods|rules)(?:\/([^/]+))?$/);
      if (match && ['POST','PUT','DELETE'].includes(request.method)) {
        const list=shippingConfig[match[1]];
        if (request.method==='DELETE') { const i=list.findIndex(r=>r.id===match[2]); if (i>=0) list.splice(i,1); return {ok:true}; }
        const body=JSON.parse(request.postData);
        if (request.method==='PUT') { const row=list.find(r=>r.id===match[2]);Object.assign(row,body);return row; }
        const row={id:'new-'+match[1],...body};list.push(row);return row;
      }
    }
    if (packageTypesFlow) {
      if (path === '/logistics/package-types') {
        if (request.method==='POST') {
          const item={id:'created-qa',...JSON.parse(request.postData)};packageTypes.push(item);return item;
        }
        const params=new URL(request.url).searchParams, term=(params.get('search') || '').toLowerCase();
        const skip=Number(params.get('skip') || 0), limit=Number(params.get('limit') || 100);
        return packageTypes.filter(t=>t.name.toLowerCase().includes(term)).slice(skip,skip+limit);
      }
      const match=path.match(/^\/logistics\/package-types\/([^/]+)$/);
      if (match && request.method==='PUT') {
        const item=packageTypes.find(t=>t.id===match[1]);Object.assign(item,JSON.parse(request.postData));return item;
      }
      if (match && request.method==='DELETE') { packageTypes=packageTypes.filter(t=>t.id!==match[1]);return {ok:true}; }
    }
    if (pickingPrintFlow) {
      if (path==='/sales/sale-qa') return {...pickingSale,branch_id:'branch-qa',branch:{name:'Sucursal QA'},
        client:{name:'Cliente QA'},items:pickingSale.items.slice(0,2).map(item=>({...item,product_id:item.id}))};
      if (path==='/inventory/' || path==='/inventory') {
        const product=new URL(request.url).searchParams.get('product_id');
        return [{product_id:product,branch_id:'branch-qa',quantity:8,location:'Pasillo QA'}];
      }
    }
    if (pickingListFlow) {
      if (path === '/logistics/fulfillment-tasks') {
        const params = new URL(request.url).searchParams;
        const term = (params.get('search') || '').toLowerCase();
        const rows = fulfillmentTasks.filter(t => ['OPEN','IN_PROGRESS'].includes(t.status) &&
          [t.sale.id,t.sale.client_name,t.warehouse_name].join(' ').toLowerCase().includes(term));
        const skip = Number(params.get('skip') || 0), limit = Number(params.get('limit') || 50);
        return rows.slice(skip,skip+limit);
      }
      const match = path.match(/^\/logistics\/fulfillment-tasks\/([^/]+)\/(start|complete)$/);
      if (match && request.method === 'POST') {
        const task=fulfillmentTasks.find(t=>t.id===match[1]);
        task.status=match[2]==='start'?'IN_PROGRESS':'COMPLETED';
        return {ok:true};
      }
    }
    if (pickingFlow) {
      if (path==='/sales/sale-qa') return pickingSale;
      if (path==='/logistics/picking/update-item' && request.method==='POST') {
        const body=JSON.parse(request.postData); pickingWrites++;
        if (pickingWrites>1) pickingSale.items.find(item=>item.id===body.sale_item_id).quantity_picked=body.quantity_picked;
        return true;
      }
    }
    if (packingFlow) {
      if (path==='/sales/sale-qa') return packingSale;
      if (path==='/logistics/package-types') return [packingType];
      if (path==='/logistics/packages/sale-qa') return packingPackages;
      if (path==='/logistics/packages' && request.method==='POST') {
        packingWrites++;
        const body=JSON.parse(request.postData);
        const pkg={id:'package-qa',...body,package_type:packingType,
          items:body.items.map(item=>({...item,sale_item:packingSale.items[0]}))};
        if (packingWrites===2) packingPackages.push(pkg);
        return pkg;
      }
      if (path==='/sales/sale-qa/status' && request.method==='PUT') {
        packingSale.status='DISPATCHED'; return packingSale;
      }
    }
    if ((categoryFlow || categoryRolesFlow) && /^\/categories(?:\/[^/]+)?$/.test(path)) {
      const id=path.split('/')[2], row=categoryRows.find(r=>r.id===id);
      if (request.method==='GET' && id) return row;
      if (request.method==='GET') {
        const params=new URL(request.url).searchParams;
        const normalize=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
        const q=normalize(params.get('search')), skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
        return categoryRows.filter(r=>normalize(r.name+' '+r.description).includes(q)).slice(skip,skip+limit);
      }
      if (request.method==='POST') {
        categoryWrites++;
        const created={...JSON.parse(request.postData),id:'category-new'};
        if(categoryWrites>1) categoryRows.push(created);
        return created;
      }
      if (request.method==='PUT' && row) { Object.assign(row,JSON.parse(request.postData)); return row; }
      if (request.method==='DELETE' && row) { categoryRows.splice(categoryRows.indexOf(row),1); return row; }
    }
    if (referenceFlow || referenceRolesFlow) {
      const [,kind,id]=path.split('/'), rows=referenceRows[kind];
      if (rows) {
        if (request.method==='GET') {
          const params=new URL(request.url).searchParams;
          const normalize=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
          const q=normalize(params.get('search')), skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
          return rows.filter(r=>normalize([r.name,r.description,r.abbreviation].join(' ')).includes(q)).slice(skip,skip+limit);
        }
        if (request.method==='POST') {
          referenceAttempts.set(kind,(referenceAttempts.get(kind)||0)+1);
          const row={...JSON.parse(request.postData),id:kind+'-new'};
          if (referenceRolesFlow || referenceAttempts.get(kind)>1) rows.push(row);
          return row;
        }
        if (request.method==='PUT') { const row=rows.find(r=>r.id===id); Object.assign(row,JSON.parse(request.postData)); return row; }
        if (request.method==='DELETE') { const index=rows.findIndex(r=>r.id===id); if(index>=0) rows.splice(index,1); return {}; }
      }
    }
    if (supplierRolesFlow) {
      const params=new URL(request.url).searchParams;
      const skip=Number(params.get('skip') || 0), limit=Number(params.get('limit') || 100);
      const search=(params.get('search') || '').toLowerCase();
      if (path==='/suppliers/supplier-qa') return {id:'supplier-qa',name:'Proveedor QA',credit_limit:500};
      if (path==='/suppliers/supplier-qa/payments' && request.method==='POST') {
        const body=JSON.parse(request.postData); supplierPaymentWrites.push(body);
        if (supplierPaymentWrites.length>1) supplierPaymentBalance-=body.amount;
        return {id:'payment-qa'};
      }
      if (path==='/suppliers/supplier-qa/statement') return {current_balance:supplierPaymentBalance,entries:Array.from({length:51},(_,i)=>({
        created_at:'2026-12-22T12:00:00Z',type:'CHARGE',description:'Cargo QA '+i,amount:10,balance_after:120
      })).filter(row=>row.description.toLowerCase().includes(search)).slice(skip,skip+limit)};
      if (path==='/supplier-product-links/') return Array.from({length:51},(_,i)=>({
        id:'offer-'+i,product_id:'product-'+i,product_name:'Producto QA '+i,is_preferred:false
      })).filter(row=>row.product_name.toLowerCase().includes(search)).slice(skip,skip+limit);
      if (['/purchases','/purchases/'].includes(path)) return Array.from({length:51},(_,i)=>({
        id:'purchase-'+i,status:'DRAFT',created_at:'2026-12-22T12:00:00Z',total_amount:10,reference_number:'Compra QA '+i
      })).slice(skip,skip+limit);
      if (path==='/integrations/sources') return [];
    }
    if (salesRolesFlow || salesGuardFlow) {
      if (salesDetailFlow && /^\/sales\/venta-qa-00\/(status|deliver)$/.test(path) && request.method!=='OPTIONS') {
        const action=path.split('/').pop(), status=action==='deliver'?'DELIVERED':new URL(request.url).searchParams.get('status');
        salesDetailWrites.push({action,status,body:request.postData});
        if(action!=='deliver' || salesDetailWrites.filter(w=>w.action==='deliver').length>1) roleSales[0].status=status;
        return roleSales[0];
      }
      if (path==='/products') return [{id:'product-qa',name:'Café QA',sku:'CAF-QA',price:100,variants:[],is_active:true,sale_ok:true}];
      if (path==='/branches' || path==='/branches/') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (path==='/clients') return [{id:'client-qa',name:'Cliente QA'}];
      if (path==='/sales/availability') return [{variant_id:null,state:'AVAILABLE',available_quantity:20}];
      if (path==='/sales/price-preview') return {price_list_id:null,items:JSON.parse(request.postData || '{"items":[]}').items.map(i=>({...i,price:100}))};
      if (path==='/sales') {
        const params=new URL(request.url).searchParams, skip=Number(params.get('skip') || 0);
        const search=(params.get('search') || '').toLowerCase();
        return roleSales.filter(row=>(row.client.name+' '+row.id).toLowerCase().includes(search))
          .slice(skip,skip+Number(params.get('limit') || 100));
      }
      const match=path.match(/^\/sales\/(venta-qa-\d+)(\/timeline)?$/);
      if (match) return match[2] ? [] : roleSales.find(row=>row.id===match[1]);
    }
    if (stockTakeFlow || stockTakeRolesFlow) {
      if (stockTakeRolesFlow && path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if (stockTakeRolesFlow && path==='/warehouses/') return [{id:'warehouse-qa',branch_id:'branch-qa',name:'Bodega QA',is_default:true}];
      if (stockTakeRolesFlow && path==='/stock-take' && request.method==='POST') return takeDetail;
      if (['/stock-take','/stock-take/'].includes(path) && request.method==='GET') {
        const params=new URL(request.url).searchParams, skip=Number(params.get('skip') || 0);
        const search=(params.get('search') || '').toLowerCase();
        return takeRows.filter(row=>(!params.get('status') || row.status===params.get('status')) &&
          [row.id,row.branch.name,row.warehouse.name].join(' ').toLowerCase().includes(search))
          .slice(skip,skip+Number(params.get('limit') || 100));
      }
      if (path==='/stock-take/take-0') return takeDetail;
      if (path==='/stock-take/take-0/count' && request.method==='PUT') {
        const body=JSON.parse(request.postData); takeWrites.push(body);
        if (stockTakeRolesFlow || takeWrites.length>1) for (const update of body.items) {
          const item=takeDetail.items.find(row=>row.id===update.id);
          item.counted_qty=update.counted_qty; item.difference=update.counted_qty===null?0:update.counted_qty-item.system_qty;
        }
        return takeDetail;
      }
      if (path==='/stock-take/take-0/apply' && request.method==='POST') {
        takeDetail.status='COMPLETED'; return takeDetail;
      }
      if (path==='/stock-take/take-0/cancel' && request.method==='POST') {
        takeDetail.status='CANCELLED'; return takeDetail;
      }
    }
    if (profileRolesFlow) {
      if (path === '/users/qa' && request.method === 'PUT') {
        if (activeProfileRole?.platform) platformProfileWrites++;
        return {id:'qa',full_name:JSON.parse(request.postData).full_name,email:'qa@example.test'};
      }
      if (path === '/users/me') return {id:'qa',company_id:'qa',full_name:'Cambio QA',email:'qa@example.test',
        is_superuser:!!activeProfileRole?.platform,is_active:true,role:{name:activeProfileRole?.name,permissions:activeProfileRole?.permissions || {}}};
    }
    if (movementFlow || movementRolesFlow) {
      if (path === '/products') return [{id:'product-qa',name:'Café QA',sku:'CAF-QA',variants:[]}];
      if (path === '/inventory/movement' && request.method === 'POST') {
        movementWrites.push(JSON.parse(request.postData));
        return {previous_stock:10,new_stock:8};
      }
    }
    if ((historyFlow || historyRolesFlow || transferRolesFlow) && path === '/inventory/movements') {
      const params = new URL(request.url).searchParams;
      assert.equal(params.get('product_id'), 'product-qa');
      const rows = historyRows.filter(row => !params.get('movement_type') || row.type === params.get('movement_type'));
      const skip = Number(params.get('skip') || 0);
      return rows.slice(skip, skip + Number(params.get('limit') || 50));
    }
    if (transferFlow || transferRolesFlow || transferDispatchFlow || transferOperationsFlow) {
      if ((transferDraftFlow || transferOperationsFlow) && path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if ((transferDraftFlow || transferOperationsFlow) && path==='/inventory') return [{id:'stock-qa',product_id:'product-qa',
        product:{name:'Café QA'},quantity:10,reserved_quantity:2}];
      if (transferDraftFlow && path==='/inventory/transfers' && request.method==='POST') {
        transferDraftWrites++;
        if(transferDraftWrites>1) transferRows.unshift({...transferRows[0],id:'transfer-new',code:'TR-NUEVO-QA',status:'draft'});
        return transferRows[0];
      }
      if (transferOperationsFlow && path==='/inventory/transfers' && request.method==='POST') {
        const row={...transferRows[0],id:'transfer-new',code:'TR-NUEVO-QA',status:'draft'};
        transferRows.unshift(row); return row;
      }
      if (transferOperationsFlow && path==='/inventory/transfers/transfer-new/dispatch' && request.method==='POST') {
        transferRows[0].status='in_transit'; return transferRows[0];
      }
      if (transferDispatchFlow && path==='/inventory/transfers/transfer-0/dispatch' && request.method==='POST') {
        transferRows[0].status='in_transit'; return transferRows[0];
      }
      if (path === '/warehouses/') return [{id:'warehouse-a',branch_id:'branch-qa',name:'Origen QA'},
        {id:'warehouse-b',branch_id:'branch-qa',name:'Destino QA'}];
      if (path === '/inventory/transfers' && request.method === 'GET') {
        transferReads++;
        const params = new URL(request.url).searchParams;
        const term = (params.get('search') || '').toLowerCase();
        const rows = transferRows.filter(row => [row.code, row.source_warehouse_name, row.lines[0].product_name]
          .some(value => value.toLowerCase().includes(term)) && (!params.get('status') || row.status === params.get('status')));
        const skip = Number(params.get('skip') || 0);
        return rows.slice(skip, skip + Number(params.get('limit') || 100));
      }
      if (/^\/inventory\/transfers\/transfer-\d+\/receive$/.test(path) && request.method === 'POST') {
        transferReceipts++;
        const row = transferRows.find(item => item.id === path.split('/')[3]);
        row.lines[0].received_quantity += JSON.parse(request.postData).lines[0].quantity;
        row.status = row.lines[0].received_quantity === 4 ? 'received' : 'partially_received';
        return row;
      }
    }
    if (mfaFlow) {
      if (path==='/login/mfa/status') { mfaReads++; return {enabled:false,configured:false,recovery_codes_remaining:0}; }
      if (path==='/login/mfa/setup') { mfaSetups++; return {secret:'QA-SECRET',otpauth_uri:'otpauth://totp/QA'}; }
      if (path==='/login/sessions/revoke') { mfaRevokes++; return {msg:'Sesiones revocadas'}; }
    }
    if (profileFlow) {
      if (path==='/users/qa' && request.method==='PUT') {
        profileWrites++; const data=JSON.parse(request.postData); if (profileWrites>1) profileName=data.full_name;
        return {id:'qa',full_name:profileName,email:'qa@example.test'};
      }
      if (path==='/users/me') return {id:'qa',company_id:'qa',full_name:profileName,email:'qa@example.test',role:{permissions:{all:true}}};
      if (path==='/companies/me') return {id:'qa',name:'Comercio QA',currency:'COP'};
    }
    if (supplierPurchasesFlow && path === '/suppliers/supplier-qa/statement') return {current_balance:0,entries:[]};
    if (supplierPurchasesFlow && ['/purchases','/purchases/'].includes(path) && request.method==='GET') {
      supplierPurchaseReads++; const params=new URL(request.url).searchParams;
      const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||50);
      if (skip) supplierPurchaseSecondReads++;
      assert.equal(params.get('supplier_id'),'supplier-qa');
      return Array.from({length:53},(_,i)=>({id:'oc-'+i,reference_number:'OC-QA-'+String(i+1).padStart(2,'0'),
        created_at:'2026-12-22T12:00:00Z',status:'DRAFT',total_amount:10})).slice(skip,skip+limit);
    }
    if ((clientTabsFlow || clientRolesFlow || clientSearchRolesFlow) && path.startsWith('/clients/client-qa')) {
      if (path === '/clients/client-qa') return {id:'client-qa',name:'Cliente Ágil QA',status:'active',
        email:'cliente@example.test',current_balance:20,credit_limit:100,created_at:'2026-12-22T12:00:00Z'};
      if (path.endsWith('/statement')) return {current_balance:20,entries:[]};
      if (path.endsWith('/stats')) return {total_sales:50,average_order_value:25,order_count:2};
      if (path.endsWith('/sales')) {
        clientSalesReads++; const params=new URL(request.url).searchParams;
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||20);
        const term=(params.get('search') || '').toLowerCase();
        clientSearchQueries.push(term);
        const rows=clientSalesRows.filter(r=>[r.id,r.status].join(' ').toLowerCase().includes(term));
        return {items:rows.slice(skip,skip+limit),total:rows.length};
      }
      if (path.endsWith('/timeline')) return [];
      if (path.endsWith('/payments') && request.method==='POST') {
        clientPaymentWrites++;
        return {current_balance:10,entries:[]};
      }
      if (path.endsWith('/activities') && request.method==='POST') {
        clientActivityWrites++;
        return {id:'activity-qa',...JSON.parse(request.postData)};
      }
    }
    if ((purchaseListFlow || purchaseRolesFlow) && ['/purchases','/purchases/'].includes(path) && request.method==='GET') {
      purchaseListReads++;
      const params=new URL(request.url).searchParams, search=(params.get('search')||'').toLowerCase(), status=params.get('status');
      if (search==='ref-52') purchaseSearchReads++;
      const rows=purchaseListRows.filter(row=>(!status || row.status===status) && row.reference_number.toLowerCase().includes(search));
      const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
      return rows.slice(skip,skip+limit);
    }
    if (returnOperationsFlow) {
      if (path==='/sales' && request.method==='GET') return [returnSale];
      if (path==='/sales/sale-qa-123' && request.method==='GET') return returnSale;
      if (path==='/returns' && request.method==='GET' && new URL(request.url).searchParams.has('sale_id'))
        return [{status:'APPROVED',items:[{sale_item_id:'item-qa',quantity_returned:1}]}];
      if (path==='/returns' && request.method==='POST') { returnCreateWrites++; return {...returnRows[0],...JSON.parse(request.postData)}; }
      if (/^\/returns\/return-\d+\/(approve|reject)$/.test(path) && request.method==='POST') {
        returnWrites++; const [, ,id,action]=path.split('/'),row=returnRows.find(r=>r.id===id);
        if(returnWrites>1) row.status=action==='approve'?'APPROVED':'REJECTED';
        return row;
      }
    }
    if (returnFlow) {
      if (request.method==='GET' && /^\/returns\/return-\d+$/.test(path)) return returnRows.find(row=>row.id===path.split('/').pop());
      if (path==='/returns' && request.method==='GET') {
        const params=new URL(request.url).searchParams, status=params.get('status');
        const normalize=s=>(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
        const search=normalize(params.get('search'));
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
        return returnRows.filter(row=>(!status || row.status===status) && normalize([row.id,row.sale_id,row.reason,row.refund_reference].join(' ')).includes(search)).slice(skip,skip+limit);
      }
      if (/^\/returns\/[^/]+\/(approve|reject)$/.test(path) && request.method==='POST') {
        returnWrites++; const [, ,id,action]=path.split('/');
        const row=returnRows.find(item=>item.id===id);
        if(returnWrites>1) row.status=action==='approve'?'APPROVED':'REJECTED';
        return row;
      }
    }
    if (invoiceRoleFlow) {
      if (path==='/invoices' && request.method==='GET') {
        invoiceReads++;
        const q=new URL(request.url).searchParams, type=q.get('type'), status=q.get('status'), search=(q.get('search')||'').toLowerCase();
        const skip=Number(q.get('skip')||0), limit=Number(q.get('limit')||100);
        return invoiceRoleRows.filter(r=>(!type||r.type===type)&&(!status||r.status===status)&&r.number.toLowerCase().includes(search)).slice(skip,skip+limit);
      }
      const match=path.match(/^\/invoices\/([^/]+)\/(post|cancel|payments)$/);
      if(match && request.method==='POST') {
        const row=invoiceRoleRows.find(r=>r.id===match[1]);
        if(match[2]==='post') row.status='POSTED';
        if(match[2]==='cancel') row.status='CANCELLED';
        if(match[2]==='payments') {invoicePaymentWrites++; if(invoicePaymentWrites%2===0) {row.status='PAID';row.amount_paid=row.total;}}
        return row;
      }
    }
    if (invoiceFlow && path==='/invoices' && request.method==='GET') {
      invoiceReads++; const params=new URL(request.url).searchParams, search=(params.get('search')||'').toLowerCase();
      if (search==='fac-102') invoiceSearchFailures++;
      const rows=invoiceRows.filter(row=>row.number.toLowerCase().includes(search));
      const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
      return rows.slice(skip,skip+limit);
    }
    if (stockFlow) {
      if (path==='/inventory/export') { stockExports.push(Object.fromEntries(new URL(request.url).searchParams)); return {}; }
      if (path==='/branches') return [{id:'branch-qa',name:'Principal QA'}];
      if (path==='/warehouses/') return [{id:'warehouse-qa',branch_id:'branch-qa',name:'Bodega QA',code:'QA'}];
      if (path==='/inventory') {
        const params=new URL(request.url).searchParams, term=(params.get('search')||'').toLowerCase();
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||stockRows.length);
        return stockRows.filter(r=>[r.product.name,r.product.sku,r.variant.name,r.variant.sku,r.branch.name,r.warehouse.name,r.batch_number].join(' ').toLowerCase().includes(term)).slice(skip,skip+limit);
      }
      if (path==='/inventory/valuation') return {total_value:10400,branches:[]};
      if (path==='/inventory/replenishment') return [];
    }
    if (lotFlow || inventoryRoleFlow || lotRolesFlow) {
      if (path==='/branches' || path==='/branches/') return [{id:'branch-qa',name:'Principal QA'},{id:'branch-2',name:'Secundaria QA'}];
      if (path==='/inventory/lots' && request.method==='GET') {
        lotReads++; const branch=new URL(request.url).searchParams.get('branch_id');
        const p=new URL(request.url).searchParams,term=(p.get('search') || '').toLowerCase();
        const rows=branch==='branch-2' ? [] : lotRows.filter(r=>[r.product_name,r.lot_number,r.serial_number,r.branch_name].join(' ').toLowerCase().includes(term));
        const skip=Number(p.get('skip') || 0);return rows.slice(skip,skip+Number(p.get('limit') || 500));
      }
    }
    if (warehouseFlow || inventoryRoleFlow) {
      if (path==='/branches') return [{id:'branch-qa',name:'Principal QA'}];
      if (path==='/warehouses/' && request.method==='GET') return warehouseRows;
      if (path==='/warehouses/' && request.method==='POST') {
        warehouseWrites++; const row={...JSON.parse(request.postData),id:'warehouse-new'};
        if (warehouseWrites>1) warehouseRows.push(row); return row;
      }
      if (path==='/inventory/locations/' && request.method==='GET') {
        locationReads++; const id=new URL(request.url).searchParams.get('warehouse_id');
        return locationRows.filter(row=>row.warehouse_id===id);
      }
      if (path==='/inventory/locations/' && request.method==='POST') {
        locationWrites++; const row={...JSON.parse(request.postData),id:'location-new'};
        if (locationWrites>1) locationRows.push(row); return row;
      }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI11_SUPPLIERS' || supplierListRolesFlow) {
      if (path === '/suppliers' && request.method === 'GET') {
        const q=new URL(request.url).searchParams, term=(q.get('search')||'').toLowerCase();
        const rows=supplierRows.filter(r=>(r.name+' '+r.email).toLowerCase().includes(term));
        const skip=Number(q.get('skip')||0); return rows.slice(skip,skip+Number(q.get('limit')||100));
      }
      if (path === '/suppliers' && request.method === 'POST') {
        supplierWrites++; const row={...JSON.parse(request.postData),id:'supplier-new'}; supplierRows.push(row); return row;
      }
      if (path.startsWith('/suppliers/')) {
        const row=supplierRows.find(r=>r.id===path.split('/')[2]);
        if (request.method==='GET') { supplierDetailReads++; return row; }
        supplierWrites++;
        if (request.method==='PUT') { Object.assign(row,JSON.parse(request.postData)); return row; }
        if (request.method==='DELETE') { supplierRows.splice(supplierRows.indexOf(row),1); return {}; }
      }
    }
    if (['UI11_CATALOG_ENTITIES','UI11_CATALOG_READONLY','UI11_CATALOG_LIST'].includes(process.env.LUMEFY_PANEL_PHASE)) {
      const [,kind,id]=path.split('/'); const rows=catalogEntities[kind];
      if (rows) {
        if (request.method==='GET') return rows;
        entityWrites++;
        if (request.method==='POST') { const row={...JSON.parse(request.postData),id:kind+'-qa'}; rows.push(row); return row; }
        const index=rows.findIndex(r=>r.id===id);
        if (request.method==='PUT' && index>=0) { Object.assign(rows[index],JSON.parse(request.postData)); return rows[index]; }
        if (request.method==='DELETE' && index>=0) return rows.splice(index,1)[0];
      }
    }
    if (commerceDashboardFlow) {
      if(path==='/dashboard/onboarding') return [{id:'branch',done:true},{id:'product',done:true},{id:'first_sale',done:true}];
      if(path==='/branches') return [{id:'branch-qa',name:'Sucursal QA'}];
      if(path==='/dashboard' || path==='/dashboard/') {
        commerceDashboardReads++;
        return {cards:[],recent_orders:[{id:'sale-qa',name:'Cliente QA',status:'Pendiente',status_type:'text-warning',quantity:1,amount:'10'}],
          transactions:[],monthly_sales:{categories:[],series:[]},income_overview:{categories:[],series:[]},alerts:[]};
      }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI15_DASHBOARD') {
      if (path === '/admin/stats') { dashboardReads.stats++; return {total_companies:1,active_companies:1,total_users:2,
        mrr:0,mrr_currency:null,mrr_by_currency:{},mrr_is_estimate:true,active_subscription_count:1,
        paid_subscription_count:0,unpriced_active_subscriptions:1,active_subscriptions:{QA:1},subscription_statuses:{}}; }
      if (path === '/admin/billing') { dashboardReads.billing++; return [{company_id:'company-qa-0',company_name:'Comercio QA',
        plan:'QA',is_active:true,billing_state:'PENDING',latest_record:null}]; }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI15_SYSTEM_RECOVERY') {
      if (path === '/system/health') { healthReads.health++; return {cpu:{percent:20,count:4},
        memory:{percent:50,used:536870912,total:1073741824},disk:{percent:30,free:1073741824},uptime_seconds:3600}; }
      if (path === '/system/database-stats') { healthReads.database++; return [
        {table_name:'ventas_qa',row_count:12,total_size:'2 MB',total_size_bytes:2097152},
        {table_name:'clientes_qa',row_count:6,total_size:'1 MB',total_size_bytes:1048576}]; }
      if (path === '/system/maintenance') {
        if(request.method==='POST') {
          healthReads.maintenanceWrites++;
          if(healthReads.maintenanceWrites>1) maintenanceFixture=JSON.parse(request.postData).enabled;
        }
        return {enabled:maintenanceFixture};
      }
      if (path === '/system/broadcast') {
        if(request.method==='POST') { healthReads.broadcastWrites++; if(healthReads.broadcastWrites>1) broadcastFixture=JSON.parse(request.postData); }
        else if(request.method==='GET') healthReads.broadcastReads++;
        return broadcastFixture;
      }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI15_PLAN_EDIT') {
      if (path === '/plans/all') { planLoadAttempts++; return saasPlans; }
      if (path === '/plans/plan-qa' && request.method === 'PUT') {
        planSaveAttempts++; const body=JSON.parse(request.postData);
        if (planSaveAttempts>1) Object.assign(saasPlans[0],body);
        return saasPlans[0];
      }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CLIENT_FLOW') {
      if (path === '/clients' && request.method === 'GET') {
        clientFlowReads++;
        const params=new URL(request.url).searchParams, q=(params.get('q')||'').toLowerCase(), status=params.get('status');
        const skip=Number(params.get('skip')||0), limit=Number(params.get('limit')||100);
        return clientFlowRows.filter(c=>(!status||c.status===status)&&c.name.toLowerCase().includes(q)).slice(skip,skip+limit);
      }
      if (path.startsWith('/clients/client-') && request.method === 'DELETE') {
        clientFlowWrites.push(path); const index=clientFlowRows.findIndex(c=>path==='/clients/'+c.id);
        return index<0 ? {} : clientFlowRows.splice(index,1)[0];
      }
    }
    if (integrationFlow && path === '/integrations/sources' && request.method === 'POST') {
      createdIntegration={...JSON.parse(request.postData),id:'source-new-qa',status:'CONNECTED'}; return createdIntegration;
    }
    if (integrationFlow && path === '/integrations/sources/source-qa/catalog-plan/confirm') {
      const body=JSON.parse(request.postData); integrationConfirms.push(body.configuration_fingerprint);
      if(integrationConfirms.length === 1) return {detail:'La configuración cambió. Simula de nuevo.'};
      integrationRun={id:'run-qa-' + integrationConfirms.length,source_id:'source-qa',sync_type:'CATALOG',
        status:'QUEUED',products_created:0,products_updated:0,items_failed:0};
      return integrationRun;
    }
    if (integrationFlow && path === '/integrations/sources/source-qa/runs') return integrationRun ? [{...integrationRun,
      status:integrationConfirms.length === 2 ? 'FAILED' : 'SUCCESS', error_message:'Proveedor QA no disponible.',
      products_created:1,products_updated:2}] : [];
    if (settingsFlow && path === '/admin/settings') { settingsReads++; return settingsFixture; }
    if (settingsFlow && path === '/admin/settings/bulk' && request.method === 'PUT') {
      const body=JSON.parse(request.postData); settingsWrites.push({path,body});
      if(settingsWrites.length>1) for(const update of body) Object.assign(settingsFixture.find(s=>s.key===update.key),update);
      return body;
    }
    if (settingsFlow && path === '/system/landing') {
      if(request.method === 'PUT') {landingFixture=JSON.parse(request.postData); settingsWrites.push({path});}
      return landingFixture;
    }
    if (templateFlow && path === '/admin/notifications/templates' && request.method === 'POST') {
      const body = JSON.parse(request.postData); templateWrites.push({method:'POST', code:body.code});
      if (templateWrites.length === 1) return {detail:'Servicio temporalmente no disponible.'};
      const item = {...body,id:'template-qa'}; templates.push(item); return item;
    }
    if (templateFlow && path === '/admin/notifications/templates/template-qa' && request.method === 'PUT') {
      const body = JSON.parse(request.postData); templateWrites.push({method:'PUT', code:body.code});
      Object.assign(templates[0],body); return templates[0];
    }
    if ((templateFlow || templateListFlow) && path === '/admin/notifications/templates') return templates;
    if (['UI15_USERS','UI15_USER_OPERATIONS'].includes(process.env.LUMEFY_PANEL_PHASE) && path === '/admin/users') {
      const search=new URL(request.url).searchParams.get('search') || '';
      const users=[{id:'user-qa',full_name:'Ana+ventas & soporte',email:'ana@example.test',
        is_active:true,is_superuser:false,role:{name:'Ventas'},company:{name:'Comercio QA'}}];
      return users.filter(u=>(u.full_name+' '+u.email).toLowerCase().includes(search.toLowerCase()));
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI15_USER_OPERATIONS') {
      if (path === '/admin/users/user-qa/impersonate' && request.method === 'POST') {
        supportWrites.push(JSON.parse(request.postData));
        return {access_token:'synthetic-delegated',user:{email:'ana@example.test'}};
      }
      if (path === '/users/me') return {id:'user-qa',email:'ana@example.test',full_name:'Ana QA',is_superuser:true,role:{permissions:{all:true}}};
      if (path === '/users/user-qa/recovery-email' && request.method === 'POST') { recoveryAttempts++; return {ok:true}; }
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI13_ROLE_LAYOUT' && path === '/roles') {
      return [{id:'role-qa',name:'Operador QA',description:'Rol de prueba',permissions:{view_sales:true}}];
    }
    if (notificationFlow && path === '/admin/users') {
      const user={ id:'user-qa', full_name:'Usuario QA', email:'usuario@example.test', is_active:true, role:{ name:'ADMINISTRADOR' } };
      const search=(new URL(request.url).searchParams.get('search') || '').toLowerCase();
      return !search || (user.full_name+' '+user.email).toLowerCase().includes(search) ? [user] : [];
    }
    if (notificationFlow && path === '/admin/notifications/recipients/count') return { count: 2 };
    if (notificationFlow && path === '/admin/notifications/history') { notificationHistoryReads++; return notificationHistory; }
    if (notificationFlow && path === '/admin/notifications/send' && request.method === 'POST') {
      const body = JSON.parse(request.postData);
      notificationAttempts.push(body);
      if (notificationAttempts.length > 1) notificationHistory.push({ ...body, id:'notice-qa-' + notificationAttempts.length,
        created_at:'2026-12-01T15:00:00Z', target_name:body.target_all ? 'Plataforma QA' : 'Usuario QA', target_count:body.target_all ? 2 : 1 });
      return { message:'Aviso de prueba guardado', target_count:body.target_all ? 2 : 1 };
    }
    if (process.env.LUMEFY_PANEL_PHASE === 'UI15_COMPANY_ACTIONS') {
      if (path === '/admin/users/impersonate-company/company-qa-0' && request.method === 'POST') {
        companySupport.push(JSON.parse(request.postData));
        return {access_token:'synthetic-company',user:{email:'comercio@example.test'}};
      }
      if (path === '/users/me') return {id:'company-user-qa',company_id:'company-qa-0',email:'comercio@example.test',
        full_name:'Administrador QA',is_superuser:false,role:{permissions:{all:true}}};
      if (path === '/companies/me') return {id:'company-qa-0',name:'Comercio QA',currency:'COP'};
    }
    if (saasFlow && path === '/plans/' && request.method === 'POST') {
      const body=JSON.parse(request.postData); const plan={...body,id:'plan-new'}; saasPlans.push(plan);
      saasWrites.push({path, method:request.method, limits:body.limits}); return plan;
    }
    if (saasFlow && path === '/admin/billing') return saasCompanies.map(c=>({
      company_id:c.id,company_name:c.name,plan:c.plan,is_active:c.is_active,
      billing_state:saasBilling.find(b=>b.company_id===c.id)?.status || 'NO_RECORD',
      latest_record:saasBilling.find(b=>b.company_id===c.id) || null
    }));
    if (saasFlow && /^\/admin\/companies\/[^/]+\/billing$/.test(path)) {
      const company_id=path.split('/')[3];
      if(request.method==='POST') {
        const body=JSON.parse(request.postData); const record={...body,id:'billing-qa',company_id,status:'PENDING'};
        saasBilling.push(record); saasWrites.push({path,method:request.method,amount:body.amount,key:body.idempotency_key}); return record;
      }
      return saasBilling.filter(b=>b.company_id===company_id);
    }
    if (saasFlow && path === '/admin/billing/billing-qa/verify') {
      const body=JSON.parse(request.postData); Object.assign(saasBilling[0],body); saasWrites.push({path,...body}); return saasBilling[0];
    }
    if (saasFlow && path === '/admin/companies' && request.method === 'POST') {
      const body = JSON.parse(request.postData); saasWrites.push({ path, method: request.method, name: body.name });
      const company = { ...body, id: 'company-qa-1' }; delete company.admin_password; saasCompanies.push(company); return company;
    }
    if (saasFlow && path === '/admin/companies') return saasCompanies;
    if (saasFlow && path.startsWith('/admin/companies/')) {
      const company = saasCompanies.find(c => c.id === path.split('/').pop());
      if (company && request.method === 'PUT') {
        const body = JSON.parse(request.postData); Object.assign(company, body);
        saasWrites.push({ path, method: request.method, plan: body.plan });
      }
      return company || {};
    }
    if (saasFlow && path === '/plans/all') return saasPlans;
    if (saasFlow && path === '/developer-marketplace/review') return saasReviews;
    if (saasFlow && path.startsWith('/developer-marketplace/review/') && request.method === 'POST') {
      const body = JSON.parse(request.postData); saasWrites.push({ path, ...body });
      const review = saasReviews.find(r => r.id === path.split('/').pop());
      if (review) review.status = body.action === 'request_changes' ? 'CHANGES_REQUESTED' : 'APPROVED';
      return review || {};
    }
    if (path === '/storefront/') return [{ id: 'store-qa', name: 'Tienda QA', is_active: true, currency: 'COP' }];
    if (path === '/storefront/store-qa/theme/components') return { template_key: 'home', components: [] };
    if (path === '/storefront/store-qa/theme/home') return { draft_document: {}, draft_version: 1 };
    if (path === '/storefront/store-qa/theme/home/preview-session') return {};
    if (path === '/admin/companies') {
      const params = new URL(request.url).searchParams;
      const all = Array.from({ length: companyMode === 'empty' ? 0 : companyMode === 'large' ? 120 : companyMode === 'many' ? 30 : 1 }, (_, index) => ({
        id: 'company-qa-' + index, name: index ? 'Comercio QA con nombre extendido ' + index : 'Comercio QA',
        tax_id: '900000001', email: 'comercio@example.test', plan: 'QA', is_active: true, valid_until: '2027-01-31T00:00:00Z' }));
      const search = (params.get('search') || '').toLowerCase();
      return all.filter(c => [c.name, c.tax_id, c.email].some(v => v.toLowerCase().includes(search)))
        .slice(Number(params.get('skip') || 0), Number(params.get('skip') || 0) + Number(params.get('limit') || 100));
    }
    if (path.startsWith('/admin/companies/company-qa-')) return { id: path.split('/').pop(), name: 'Comercio QA', plan: 'QA', is_active: true };
    if (path === '/plans/all') return [{ id: 'plan-qa', name: 'Plan QA', code: 'QA', price: 0, currency: 'COP',
      duration_days: 30, is_active: true, is_public: true, limits: {} }];
    if (path === '/admin/stats') return { total_companies: 1, active_companies: 1, total_users: 1,
      mrr: 0, mrr_by_currency: {}, active_subscriptions: { QA: 1 }, subscription_statuses: { ACTIVE: 1 },
      active_subscription_count: 1, paid_subscription_count: 0, unpriced_active_subscriptions: 0 };
    if (path === '/apps/availability') return [{ slug: 'ecommerce', is_enabled: true }, { slug: 'native-qa', is_enabled: true }];
    if (path === '/apps/catalog') return [{ id: 'app-qa', slug: 'native-qa', name: 'App QA', description: 'Aplicación de prueba',
      category: 'Operaciones', version: '1.0.0', is_active: true, is_listed: true, requested_scopes: [], capabilities: [],
      pricing_model: 'free', monthly_price: 0, installed: true, is_enabled: true, config_schema: {} }];
    if (path === '/apps/installed') return [{ install_id: 'install-qa', app_id: 'app-qa', slug: 'native-qa', name: 'App QA', is_enabled: true, settings: {}, granted_scopes: [] }];
    if (path === '/clients/client-qa') return { id: 'client-qa', name: 'Cliente de prueba', status: 'active', email: 'cliente@example.test', current_balance: 0, credit_limit: 0 };
    if (path === '/clients/client-qa/statement') return { current_balance: 0, movements: [] };
    if (path === '/clients/client-qa/stats') return { total_sales: 0, average_order_value: 0 };
    if (path === '/clients/client-qa/sales') return { items: [], total: 0 };
    if (path === '/returns/return-qa') return { id: 'return-qa', sale_id: 'venta-qa', created_by: 'qa',
      return_type: 'PARTIAL', status: 'APPROVED', refund_status: 'PENDING', total_refund: 100,
      created_at: '2026-12-01T15:00:00Z', reason: 'Producto de prueba',
      items: [{ sale_item_id: 'line-qa', product_id: 'product-qa', quantity_returned: 1,
        unit_price: 100, subtotal: 100, product: { name: 'Sábana QA', sku: 'QA-160' } }] };
    if (path === '/apps/installed/native-qa') return { install_id: 'install-qa', app_id: 'app-qa', slug: 'native-qa', name: 'App QA', settings: {}, is_enabled: true, version: '1.0.0', config_schema: {}, requested_scopes: [], granted_scopes: [], capabilities: [] };
    if (path === '/sales') {
      const params = new URL(request.url).searchParams;
      const all = salesLarge ? Array.from({ length: 120 }, (_, i) => ({ ...sale, id: 'venta-qa-' + i })) : [sale];
      return all.slice(Number(params.get('skip') || 0), Number(params.get('skip') || 0) + Number(params.get('limit') || 100));
    }
    if (path === '/sales/venta-qa') return sale;
    if (path === '/branches') return [{ id: 'branch-qa', name: 'Sucursal QA', address: 'Dirección QA', phone: '00000000', is_warehouse: true, allow_pos: true }];
    if (path === '/plans/plan-qa') return { id: 'plan-qa', name: 'Plan QA', code: 'QA', price: 0, currency: 'COP', duration_days: 30, is_active: true, is_public: true, limits: {} };
    if (path === '/apps/installed' || path === '/apps/availability') return [{ slug: 'eleganthome', is_enabled: true }];
    if (path === '/apps/catalog') return [{ id: 'app-qa', slug: 'eleganthome', name: 'ElegantHome QA',
      description: 'Catálogo de prueba', category: 'Proveedores', version: '1.0.0', is_active: true, is_listed: true,
      pricing_model: 'included', monthly_price: 0, connector_provider_key: 'eleganthome', requested_scopes: ['products:read'], capabilities: ['catalog'] }];
    if (path === '/developer-marketplace/workspace') return [{ id: 'org-qa', name: 'Editor QA', role: 'OWNER' }];
    if (path === '/developer-marketplace/review') return [
      { id: 'review-1', app_slug: 'app-qa', publisher: 'Editor QA', version: '1.0.0', status: 'SUBMITTED', active_companies: 2,
        manifest: { name: 'App QA', description: 'Catálogo', requested_scopes: ['products:read'], pricing_model: 'free' }, changes: {} },
      { id: 'review-2', app_slug: 'app-b', publisher: 'Editor B', version: '2.0.0', status: 'IN_REVIEW',
        manifest: { name: 'App B', description: 'Prueba', requested_scopes: [] }, changes: {} }
    ];
    if (path === '/developer-marketplace/organizations/org-qa/apps') return [{ id: 'dev-app-qa', slug: 'app-qa' }];
    if (path === '/developer-marketplace/apps/dev-app-qa/versions') return [{
      id: 'version-qa', version: '1.0.0', status: 'CHANGES_REQUESTED', history: [],
      manifest: { name: 'App QA', description: 'Descripción de prueba', screenshots: [], requested_scopes: ['products:read'], capabilities: ['external_api'] }
    }];
    if (path === '/integrations/available-suppliers') return [{ id: 'supplier-qa', name: 'Distribuidora Norte' }];
    if (path === '/integrations/test-draft') return { success: true, message: 'Conexión de prueba correcta', sample_count: 2 };
    if (path === '/integrations/sources') return createdIntegration ? [source,createdIntegration] : [source];
    if (path === '/integrations/sources/source-qa/mapping-suggestion') return {
      source_id: source.id, success: true, message: 'Campos detectados', sample_count: 2, detected_shape: 'simple',
      mapping: { 'product.sku': 'sku' }, collections: {}, attribute_selection: {}, warnings: [],
      suggestions: [{ canonical: 'product.sku', source_path: 'sku', confidence: 55, required: true,
        kind: 'text', candidates: ['code'], attribute_keys: [], source_example: 'QA-1' }]
    };
    if (path === '/integrations/sources/source-qa/catalog-plan') return {
      counts: { create: 1, update: 0, keep: 0, conflict: 1, invalid: 0, explicit_removal: 0 },
      field_states: {}, received_count: 2, snapshot_complete: false, detached_count: 0, warnings: [],
      conflicts: [{ external_id: 'p2', sku: 'REP', reason: 'SKU duplicado en la respuesta.', homologation_allowed: false }],
      configuration_fingerprint: (integrationFlow ? String(++integrationPlans) : 'a').repeat(64)
    };
    if (path === '/integrations/connectors') return [
      { provider_key: 'custom_rest', app_slug: null, name: 'REST', version: '1.0', capabilities: [], entities: [], auth_types: [], pagination_modes: [] },
      { provider_key: 'eleganthome', app_slug: 'eleganthome', name: 'ElegantHome', version: '1.0', capabilities: [], entities: [], auth_types: [], pagination_modes: [] }
    ];
    if (path === '/apps/admin/catalog') return adminApps;
    if (path === '/apps/admin/catalog/native-qa' && request.method === 'PUT') {
      Object.assign(adminApps[0], JSON.parse(request.postData)); return adminApps[0];
    }
    if (path.endsWith('/native-qa/impact')) return { active_companies: 2 };
    if (path.endsWith('/native-qa/lifecycle')) {
      const body = JSON.parse(request.postData); adminApps[0].is_active = body.action === 'reactivate'; return adminApps[0];
    }
    if (path === '/products/paged' && ['UI11_PRODUCTS_PAGINATION', 'UI16_PAGINATION_ROLES', 'UI09_ALERTS', 'UI13_NAVIGATION_KEYS', 'UI11_PRODUCT_CARDS','UI11_PRODUCT_SEARCH_ROLES'].includes(process.env.LUMEFY_PANEL_PHASE)) {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('page') || 1), size = Number(params.get('page_size') || 50);
      let items = Array.from({ length: 120 }, (_, i) => ({
        id: 'product-qa-' + i, name: 'Producto QA ' + i, sku: 'QA-' + i, price: 100, cost: 50, is_active: true
      }));
      if (process.env.LUMEFY_PANEL_PHASE==='UI11_PRODUCT_SEARCH_ROLES') {
        const q=(params.get('search')||'').toLowerCase();
        items=items.filter(item=>(item.name+' '+item.sku).toLowerCase().includes(q));
      }
      const total=items.length;
      return { items: items.slice((page - 1) * size, page * size), total, total_catalog: 120,
        page, page_size: size, total_pages: Math.ceil(total / size) };
    }
    if (path === '/products/paged') {
      const items = Array.from({ length: 3 }, (_, i) => ({
        id: 'product-qa-' + i, name: 'Producto QA ' + i, sku: 'QA-' + i,
        price: 100, cost: 50, is_active: true, visible_in_ecommerce: i === 0
      }));
      return { items, total: items.length, total_catalog: items.length, page: 1, page_size: 50, total_pages: 1 };
    }
    if (path === '/products/product-qa') return { id: 'product-qa', name: 'Sábana QA', sku: 'QA-160', price: 100, cost: 50, variants: [], images: [] };
    if (path === '/suppliers/supplier-qa') return { id: 'supplier-qa', name: 'Distribuidora Norte', contacts: [] };
    if (path === '/purchases/purchase-qa') return purchase;
    if (path === '/suppliers') return [{ id: 'supplier-qa', name: 'Distribuidora Norte' }];
    if (path === '/supplier-product-links/' && request.method === 'POST') {
      const data = JSON.parse(request.postData); calls.push(data);
      const offer = { id: 'offer-' + calls.length, ...data }; offers.push(offer); return offer;
    }
    if (path === '/supplier-product-links/offer-1' && request.method === 'PATCH') {
      Object.assign(offers[0], JSON.parse(request.postData)); return offers[0];
    }
    if (path === '/supplier-product-links/') return offers;
    return [];
  };
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') runtimeExceptions.push(msg.params.exceptionDetails.text);
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params; const url = new URL(request.url);
      let action;
      if (url.pathname.startsWith('/api/v1/')) {
        const path = url.pathname.slice('/api/v1'.length);
        if (stressFlow && path === '/products') {
          const term=url.searchParams.get('search') || '';
          stressRequests.push({term,skip:Number(url.searchParams.get('skip') || 0)});
          if (term === 'LENTO') {
            const body=Buffer.from(JSON.stringify(fixture(path,request))).toString('base64');
            setTimeout(() => { void send('Fetch.fulfillRequest',{requestId,responseCode:200,
              responseHeaders:[{name:'Content-Type',value:'application/json'}],body}).catch(()=>{}); },1200);
            return;
          }
        }
        if (process.env.LUMEFY_PANEL_PHASE === 'UI09_ALERTS' && request.method !== 'GET') alertWrites++;
        if (process.env.LUMEFY_PANEL_PHASE === 'UI15_USERS' && request.method !== 'GET') userWrites++;
        const userSearchFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_USERS' && path === '/admin/users' &&
          !!url.searchParams.get('search') && ++userSearchAttempts === 1;
        const branchSaveFailure = branchSaveFlow && path === '/branches' && request.method === 'POST' && branchWrites.length === 0;
        const branchLoadFailure = branchLoadFlow && path === '/branches/branch-qa' && request.method === 'GET' && ++branchLoadReads === 1;
        const branchSearchFailure = branchListFlow && path === '/branches' &&
          url.searchParams.get('search') === 'Fallo' && ++branchSearchReads === 1;
        const supplierPriceFailure = supplierRecoveryFlow && path === '/pricelists' && request.method === 'GET' && ++supplierPriceReads === 1;
        const supplierSaveFailure = supplierRecoveryFlow && path === '/suppliers' && request.method === 'POST' && supplierRecoveryWrites.length === 0;
        const userRolesFailure = userFormFlow && path === '/roles' && request.method === 'GET' && ++userRoleReads === 1;
        const userFormFailure = userFormFlow && path === '/users/user-qa' && request.method === 'GET' && ++userFormReads === 1;
        const priceSearchFailure = priceSearchFlow && path === '/products' &&
          url.searchParams.get('search') === 'fallo' && ++priceSearchFailures === 1;
        const clientEditFailure = clientEditRecovery && path === '/clients/client-qa' && request.method === 'GET' && ++clientEditReads === 1;
        const clientSearchFailure = process.env.LUMEFY_PANEL_PHASE === 'UI11_CLIENT_FLOW' && path === '/clients' &&
          url.searchParams.get('q') === 'Fallo QA' && ++clientFlowFailure === 1;
        const supplierFailure = process.env.LUMEFY_PANEL_PHASE === 'UI11_SUPPLIERS' && request.method === 'GET' &&
          ((path === '/suppliers' && url.searchParams.get('search') === 'Proveedor QA 102' && ++supplierSearchFailures === 1) ||
           (path === '/suppliers/supplier-101' && supplierDetailReads === 0));
        const billingRecovery = process.env.LUMEFY_PANEL_PHASE === 'UI15_BILLING_RECOVERY';
        let billingFailure = false;
        if (billingRecovery && /^\/admin\/companies\/[^/]+\/billing$/.test(path)) {
          if (request.method === 'GET') billingFailure = ++billingHistoryReads === 1;
          if (request.method === 'POST') { billingAttempts.push(JSON.parse(request.postData)); billingFailure = billingAttempts.length === 1; }
        }
        if (billingRecovery && path.endsWith('/verify')) billingFailure = ++billingVerifications === 1;
        const value = billingFailure ? {} : fixture(path, request);
        const navigationFailure = navigationRecoveryFlow && path === '/storefront/navigation' &&
          request.method === 'POST' && navigationWrites.length === 3;
        const salesDetailFailure = salesDetailFlow && path.endsWith('/deliver') && request.method==='POST' && salesDetailWrites.filter(w=>w.action==='deliver').length===1;
        const designFailure = designFlow && path.endsWith('/draft') && request.method==='PUT' && designWrites.filter(w=>w.action==='draft').length===1;
        const publishFailure = publishFlow && path==='/products/bulk-publish' && request.method==='POST' && publishWrites.length===1;
        const paymentFailure = paymentFlow && path.startsWith('/storefront/payment-gateways/') && request.method==='PUT' && paymentWrites.length===1;
        const collectionFailure = collectionFlow && path.endsWith('/rules') && request.method === 'PUT' && collectionWrites.filter(w=>w.path.endsWith('/rules')).length === 1;
        const promotionFailure = promotionFlow && path === '/storefront/promotions/' && request.method === 'POST' && promotionWrites.length === 1;
        const couponFailure = couponFlow && path === '/storefront/coupons/' && request.method === 'POST' && couponWrites.length === 1;
        const brandingFailure = (brandingRecoveryFlow || contentRecoveryFlow || checkoutRecoveryFlow || settingsRecoveryFlow) && path === '/storefront/store-qa' &&
          request.method === 'PUT' && brandingWrites.length === 1;
        const salesSaveFailure = salesSaveFlow && path==='/sales' && request.method==='POST' && salesSaveWrites.length===1;
        const developerFailure = developerFlow && path==='/developer-marketplace/apps/dev-app-qa/versions' && request.method==='POST' && developerSaves===1;
        const pickingFailure = pickingFlow && path==='/logistics/picking/update-item' && request.method==='POST' && pickingWrites===1;
        const packingFailure = packingFlow && path==='/logistics/packages' && request.method==='POST' && packingWrites<=2;
        const categoryFailure = categoryFlow && request.method==='POST' && path==='/categories' && categoryWrites===1;
        const referenceFailure = referenceFlow && request.method==='POST' &&
          ['brands','units-of-measure'].some(kind=>path==='/'+kind && referenceAttempts.get(kind)===1);
        const supplierPaymentFailure = supplierRolesFlow && path==='/suppliers/supplier-qa/payments' && request.method==='POST' && supplierPaymentWrites.length===1;
        const recoveryFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_USER_OPERATIONS' &&
          path === '/users/user-qa/recovery-email' && recoveryAttempts === 1;
        const planFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_PLAN_EDIT' &&
          ((path === '/plans/all' && planLoadAttempts===1) || (path === '/plans/plan-qa' && request.method==='PUT' && planSaveAttempts===1));
        const systemFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_SYSTEM_RECOVERY' &&
          ((path === '/system/health' && healthReads.health===1) || (path === '/system/database-stats' && healthReads.database===1) ||
           (path === '/system/broadcast' && ((request.method==='POST' && healthReads.broadcastWrites===1) ||
             (request.method==='GET' && healthReads.broadcastReads<=2))) ||
           (path === '/system/maintenance' && request.method==='POST' && healthReads.maintenanceWrites===1));
        const warehouseFailure = warehouseFlow && request.method==='POST' &&
          ((path==='/warehouses/' && warehouseWrites===1) || (path==='/inventory/locations/' && locationWrites===1));
        const lotFailure = lotFlow && path==='/inventory/lots' && request.method==='GET' && lotReads===1;
        const invoiceFailure = invoiceFlow && !invoiceRoleFlow && path==='/invoices' && invoiceSearchFailures===1;
        const invoicePaymentFailure = invoiceRoleFlow && request.method==='POST' && path.endsWith('/payments') && invoicePaymentWrites%2===1;
        const commerceDashboardFailure = commerceDashboardFlow && (path==='/dashboard' || path==='/dashboard/') && commerceDashboardReads===1;
        const returnFailure = (returnFlow || returnOperationsFlow) && request.method==='POST' && path.startsWith('/returns/') && returnWrites===1;
        const returnCreateFailure = returnOperationsFlow && request.method==='POST' && path==='/returns' && returnCreateWrites%2===1;
        const catalogFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_CATALOG_RECOVERY' &&
          path === '/apps/admin/catalog' && request.method==='GET' && ++catalogReads===1;
        const dashboardFailure = process.env.LUMEFY_PANEL_PHASE === 'UI15_DASHBOARD' &&
          ((path === '/admin/stats' && dashboardReads.stats===1) || (path === '/admin/billing' && dashboardReads.billing===1));
        const createFailure = path === '/apps/admin/catalog' && request.method === 'POST' && ++createAttempts === 1;
        const companyFailure = path === '/admin/companies' && companyMode === 'error';
        const notificationFailure = notificationFlow && path === '/admin/notifications/send' && notificationAttempts.length === 1;
        const templateFailure = templateFlow && path === '/admin/notifications/templates' && request.method === 'POST' && templateWrites.length === 1;
        const settingsFailure = settingsFlow && ((path === '/admin/settings' && settingsReads === 1) ||
          (path === '/admin/settings/bulk' && request.method === 'PUT' && settingsWrites.length === 1));
        const integrationConflict = integrationFlow && path.endsWith('/catalog-plan/confirm') && integrationConfirms.length === 1;
        if (companyFailure) companyMode = 'one';
        if (path === '/apps/admin/catalog' && request.method === 'POST' && !createFailure) {
          adminApps.push({ ...JSON.parse(request.postData), id: 'created-qa', is_listed: true, is_active: true });
        }
        const purchaseListFailure = purchaseListFlow && ['/purchases','/purchases/'].includes(path) && purchaseSearchReads===1;
        const clientActivityFailure = (clientTabsFlow || clientRolesFlow) && request.method==='POST' && path.endsWith('/activities') && (clientTabsFlow ? clientActivityWrites===1 : clientActivityWrites%2===1);
        const clientPaymentFailure = clientRolesFlow && request.method==='POST' && path.endsWith('/payments') && clientPaymentWrites%2===1;
        const supplierPurchaseFailure = supplierPurchasesFlow && ['/purchases','/purchases/'].includes(path) && supplierPurchaseSecondReads===1;
        const profileFailure = profileFlow && path==='/users/qa' && request.method==='PUT' && profileWrites===1;
        const mfaFailure = mfaFlow && path==='/login/mfa/status' && mfaReads===1;
        const transferFailure = transferFlow && path === '/inventory/transfers' && request.method === 'GET' &&
          url.searchParams.get('search') === 'TR-QA-52' && ++transferFailures === 1;
        const historyFailure = historyFlow && path === '/inventory/movements' &&
          url.searchParams.get('movement_type') === 'OUT' && ++historyFailures === 1;
        const movementFailure = (movementFlow || movementRolesFlow) && path === '/inventory/movement' && request.method === 'POST' && movementWrites.length === 1;
        const takeFailure = stockTakeFlow && path === '/stock-take/take-0/count' && request.method === 'PUT' && takeWrites.length === 1;
        action = send('Fetch.fulfillRequest', { requestId, responseCode: salesDetailFailure ? 503 : designFailure ? 503 : publishFailure ? 503 : paymentFailure ? 503 : collectionFailure ? 503 : promotionFailure ? 503 : couponFailure ? 503 : brandingFailure ? 503 : navigationFailure ? 503 : salesSaveFailure ? 503 : transferDraftFlow && path==='/inventory/transfers' && request.method==='POST' && transferDraftWrites===1 ? 400 : transferReceiptRecovery && path.endsWith('/receive') && transferReceipts===1 ? 503 : variantDeleteFlow && request.method==='DELETE' && variantDeletes===1 ? 503 : developerFailure ? 400 : pickingFailure ? 400 : packingFailure ? (packingWrites===1 ? 400 : 503) : categoryFailure || referenceFailure || clientPaymentFailure || invoicePaymentFailure ? 400 : supplierPaymentFailure ? 400 : integrationConflict ? 409 : branchSearchFailure || supplierPriceFailure || supplierSaveFailure || branchLoadFailure || branchSaveFailure || userRolesFailure || userFormFailure || priceSearchFailure || clientEditFailure || createFailure || companyFailure || notificationFailure || templateFailure || settingsFailure || userSearchFailure || clientSearchFailure || supplierFailure || billingFailure || recoveryFailure || planFailure || systemFailure || takeFailure || movementFailure || historyFailure || transferFailure || warehouseFailure || lotFailure || invoiceFailure || returnFailure || returnCreateFailure || commerceDashboardFailure || purchaseListFailure || clientActivityFailure || supplierPurchaseFailure || profileFailure || mfaFailure || catalogFailure || dashboardFailure ? 503 : request.method === 'POST' ? 201 : 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }],
          body: Buffer.from(JSON.stringify(developerFailure ? {detail:'Versión rechazada QA'} : pickingFailure ? {detail:'Cantidad rechazada QA'} : packingFailure ? {detail:'Respuesta de empaque simulada QA'} : invoicePaymentFailure ? {detail:'Pago rechazado QA'} : clientPaymentFailure ? {detail:'Saldo rechazado QA'} : categoryFailure || referenceFailure ? {detail:'Nombre rechazado QA'} : supplierPaymentFailure ? {detail:'Saldo actualizado QA'} : branchSearchFailure || supplierPriceFailure || supplierSaveFailure || branchLoadFailure || branchSaveFailure || userRolesFailure || userFormFailure || priceSearchFailure || clientEditFailure || createFailure || clientSearchFailure || supplierFailure || billingFailure || recoveryFailure || planFailure || systemFailure || takeFailure || movementFailure || historyFailure || transferFailure || warehouseFailure || lotFailure || invoiceFailure || returnFailure || returnCreateFailure || catalogFailure || dashboardFailure ? { detail: 'Servicio temporalmente no disponible.' } : value)).toString('base64') });
      } else if (url.origin === origin) action = send('Fetch.continueRequest', { requestId });
      else action = send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      void action.catch(() => {});
    }
    const task = pending.get(msg.id);
    if (task) { pending.delete(msg.id); clearTimeout(task.timer); msg.error ? task.reject(new Error(msg.error.message)) : task.resolve(msg.result); }
  };
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  debug = () => evaluate("({url:location.href,text:document.body.innerText.slice(0,2500)})");
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `if(location.origin===${JSON.stringify(origin)}) {
    localStorage.setItem('access_token','synthetic');
    localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Ana QA',company_id:'qa',role:{permissions:{all:true}},company:{currency:'COP'}}));
    localStorage.setItem('currentCompany',JSON.stringify({id:'qa',name:'Comercio QA',currency:'COP'}));
    localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Ana QA',company_id:'qa',is_active:true,is_superuser:${mfaFlow} || location.pathname.startsWith('/admin') || location.pathname.startsWith('/settings/') || location.pathname.startsWith('/apps/admin') || location.search.includes('section=review'),role:{permissions:${process.env.LUMEFY_PANEL_PHASE === 'UI11_CATALOG_READONLY' ? '{view_products:true}' : '{all:true}'}},company:{currency:'COP'}}));
  }` });
  if (!zoomAudit) await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  if (stressFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const type=term=>evaluate(`(() => {const e=document.querySelector('#saleProduct0');e.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(term)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/sales/quote'});
    await waitFor("!!document.querySelector('#saleProduct0')");
    await type('LENTO'); await wait(()=>stressRequests.some(r=>r.term==='LENTO'),'consulta lenta');
    await type('RAPIDO'); await waitFor("document.querySelector('.ng-dropdown-panel')?.innerText.includes('Producto RAPIDO')");
    await sleep(1400);
    assert.equal(await evaluate("document.querySelector('.ng-dropdown-panel')?.innerText.includes('Producto LENTO')"),false);
    await type('CATALOGO'); await waitFor("document.querySelectorAll('.ng-option').length===100");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await sleep(250);
      await evaluate("document.querySelector('#saleProduct0').scrollIntoView({block:'center'})");
      await type('CATALOGO'); await waitFor("document.querySelectorAll('.ng-option').length===100");
      await sleep(200);
      const panelBounds=await evaluate("(() => {const r=document.querySelector('.ng-dropdown-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:innerWidth,height:innerHeight,scrollY}})()");
      assert.ok(panelBounds.top < panelBounds.height && panelBounds.bottom > 0 && panelBounds.left >= -1 && panelBounds.right <= panelBounds.width+1, 'Opciones fuera de pantalla '+JSON.stringify(panelBounds));
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'opciones-'+width+'.png'),Buffer.from(shot.data,'base64'));
      const bounds=await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth,
        elements:[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+2)
          .slice(0,12).map(e=>[e.tagName,String(e.className).slice(0,80),Math.round(e.getBoundingClientRect().right)])})`);
      assert.ok(bounds.scroll<=bounds.width+1,JSON.stringify(bounds));
    }
    await evaluate("(() => {const e=document.querySelector('.ng-dropdown-panel-items');e.scrollTop=e.scrollHeight;e.dispatchEvent(new Event('scroll'));})()");
    await waitFor("document.querySelectorAll('.ng-option').length===120");
    assert.ok(stressRequests.some(r=>r.term==='CATALOGO' && r.skip===100));
    await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('CAT-119') || e.innerText.includes('CATALOGO QA 119')).click()");
    await waitFor("document.querySelector('input[formcontrolname=price]')?.value==='100'");
    await waitFor("document.querySelector('#saleProduct0')?.closest('ng-select')?.innerText.includes('CATALOGO QA 119')");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,staleRejected:true,
      options:120,firstPage:100,lastSelected:'CAT-119',requests:stressRequests,widths:[360,768,1440]},null,2));
  } else if (zoomAudit) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const results=[];
    for (const route of new Map(matrix.rutas.filter(r=>r.panel).map(r=>[r.path,r])).values()) {
      const path=panelTestPath(route.path);
      await send('Page.navigate',{url:origin+path});
      await wait(()=>evaluate(`location.pathname+location.search===${JSON.stringify(path)} && document.body.innerText.trim().length>15`),path);
      await sleep(250);
      const state=await evaluate(`({width:innerWidth,outer:outerWidth,dpr:devicePixelRatio,
        scale:visualViewport.scale,scroll:document.documentElement.scrollWidth,
        heading:document.querySelector('h1,h2,h3')?.textContent.trim().slice(0,100)||''})`);
      assert.ok(state.dpr >= 1.99 && state.dpr <= 2.01 && state.scale === 1, 'Zoom real no aplicado: '+JSON.stringify(state));
      const id=createHash('sha256').update(route.path).digest('hex').slice(0,12);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,id+'.png'),Buffer.from(shot.data,'base64'));
      results.push({path:route.path,...state,screenshot:id+'.png',overflow:state.scroll>state.width+1});
      await writeFile(join(dir,'zoom.json'),JSON.stringify(results,null,2));
    }
    const failures=results.filter(r=>r.overflow);
    console.log('Zoom 200%: '+results.length+' rutas, '+failures.length+' desbordamientos.');
    if(failures.length) process.exitCode=1;
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CATALOG_LIST') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    for (const kind of ['brands','units-of-measure']) {
      catalogEntities[kind]=Array.from({length:52},(_,i)=>({id:kind+i,name:'Diseño QA '+String(i+1).padStart(2,'0')}));
    }
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    for (const [route,selector,kind] of [['/brands','#brand-search','brands'],['/units-of-measure','#uom-search','units-of-measure']]) {
      await send('Page.navigate',{url:origin+route});
      await wait(()=>evaluate("document.querySelector('table')?.innerText.includes('Diseño QA 01')"),route);
      await button('Siguiente'); await wait(()=>evaluate("document.querySelector('table')?.innerText.includes('Diseño QA 52')"),'segunda página');
      await button('Anterior');
      await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'diseno QA 52');
        e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await wait(()=>evaluate("document.querySelector('table')?.innerText.includes('Diseño QA 52') && !document.querySelector('table')?.innerText.includes('Diseño QA 01')"),'búsqueda sin acentos');
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel(kind,width,send,evaluate);
      }
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,rows:52,search:true,pagination:true,widths:[360,768,1440]},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CATALOG_READONLY') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    catalogEntities.brands.push({id:'brand-qa',name:'Marca QA'});
    catalogEntities['units-of-measure'].push({id:'unit-qa',name:'Unidad QA',abbreviation:'u'});
    for (const [route,name] of [['/brands','Marca QA'],['/units-of-measure','Unidad QA']]) {
      await send('Page.navigate',{url:origin+route});
      await wait(()=>evaluate(`document.querySelector('table')?.innerText.includes(${JSON.stringify(name)})`),route);
      assert.equal(await evaluate("!!document.querySelector('#brand-name,#uom-name')"),false);
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>['Editar','Eliminar','Crear Marca','Crear Unidad'].includes(b.innerText.trim()))"),false);
    }
    assert.equal(entityWrites,0);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,role:'view_products',writes:entityWrites},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_BILLING_RECOVERY') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/admin/billing'});
    await wait(()=>evaluate("document.body.innerText.includes('Comercio QA') && !!document.querySelector('.portfolio-row')"),'cartera');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('cartera',width,send,evaluate);
    }
    await fill('#billing-company-search','Sin coincidencias QA');
    await wait(()=>evaluate("document.body.innerText.includes('No hay empresas que coincidan')"),'búsqueda sin resultados');
    await fill('#billing-company-search','');
    await evaluate("(() => {const e=document.querySelector('#billing-state-filter'); e.value='NO_RECORD'; e.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await wait(()=>evaluate("!!document.querySelector('.portfolio-row')"),'filtro sin registro');
    await button('Registrar');
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo consultar el historial')"),'fallo historial');
    await button('Reintentar'); await wait(()=>evaluate("!document.body.innerText.includes('No se pudo consultar el historial')"),'recuperar historial');
    await fill('#billing-amount','100'); await fill('#billing-reference','REF-QA');
    await click('#manual-billing-form button[type=submit]');
    await wait(()=>evaluate("!!document.querySelector('#manual-billing-form [role=alert]')"),'error de registro');
    assert.equal(saasBilling.length,0);
    await click('#manual-billing-form button[type=submit]');
    await wait(()=>saasBilling.length===1,'registro recuperado');
    assert.equal(billingAttempts[0].idempotency_key,billingAttempts[1].idempotency_key);
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'aviso de registro'); await click('.swal2-confirm');
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Rechazar')"),'cobro pendiente');
    await button('Rechazar'); await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmación');
    await click('.swal2-cancel'); await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelación');
    assert.equal(saasBilling[0].status,'PENDING');
    await button('Rechazar'); await fill('.swal2-textarea','Referencia incorrecta'); await click('.swal2-confirm');
    await wait(()=>evaluate("document.body.innerText.includes('Servicio temporalmente no disponible')"),'fallo de rechazo');
    await button('Rechazar'); await fill('.swal2-textarea','Referencia incorrecta'); await click('.swal2-confirm');
    await wait(()=>saasBilling[0].status==='REJECTED','rechazo recuperado');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,historyReads:billingHistoryReads,
      attempts:billingAttempts.length,verifications:billingVerifications,idempotencyRetained:true,widths:[360,768,1440]},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_SUPPLIERS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('blur',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/purchasing/suppliers'});
    await wait(()=>evaluate("document.body.innerText.includes('Proveedor QA 001')"),'lista proveedores');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('proveedores',width,send,evaluate);
    }
    await button('Siguiente'); await wait(()=>evaluate("document.body.innerText.includes('Proveedor QA 051')"),'segunda página');
    await fill('#supplier-search','Proveedor QA 102'); await button('Buscar');
    await wait(()=>evaluate("document.body.innerText.includes('No se pudieron cargar los proveedores')"),'fallo búsqueda');
    await button('Reintentar'); await wait(()=>evaluate("document.body.innerText.includes('Proveedor QA 102')"),'búsqueda recuperada');
    await evaluate("[...document.querySelectorAll('a')].find(a=>a.innerText.trim()==='Editar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo cargar el proveedor')"),'fallo detalle');
    await button('Reintentar');
    await wait(()=>evaluate("document.querySelector('#panel-supplier-form-name')?.value==='Proveedor QA 102'"),'detalle recuperado');
    await fill('#panel-supplier-form-email','incorrecto'); await button('Actualizar proveedor');
    await wait(()=>evaluate("document.body.innerText.includes('Introduce un correo electrónico válido')"),'validación correo');
    await fill('#panel-supplier-form-email','correcto@example.test'); await button('Actualizar proveedor');
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'guardado'); await click('.swal2-confirm');
    await wait(()=>evaluate("!!document.querySelector('#supplier-search')"),'regreso a proveedores');
    assert.equal(supplierRows[101].email,'correcto@example.test');
    await fill('#supplier-search','Proveedor QA 102'); await button('Buscar');
    await wait(()=>evaluate("document.body.innerText.includes('correcto@example.test')"),'resultado editado');
    await button('Eliminar'); await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmación baja');
    await click('.swal2-cancel'); await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelación');
    assert.equal(supplierWrites,1);
    await button('Eliminar'); await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmación');
    await click('.swal2-confirm'); await wait(()=>supplierWrites===2,'baja');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,supplierWrites,supplierDetailReads,
      widths:[360,768,1440],cases:['búsqueda','paginación','recuperación','edición','validación','cancelación','baja']},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CATALOG_ENTITIES') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    const close=async()=>{await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'aviso'); await click('.swal2-confirm');
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar aviso');};
    for (const [route,kind,input,create,editLabel,deleteLabel] of [
      ['/brands','brands','#brand-name','Crear Marca','Editar marca','Eliminar marca'],
      ['/units-of-measure','units-of-measure','#uom-name','Crear Unidad','Editar unidad','Eliminar unidad']]) {
      await send('Page.navigate',{url:origin+route});
      await wait(()=>evaluate(`!!document.querySelector(${JSON.stringify(input)})`),route);
      await fill(input,'Registro QA'); await button(create);
      await wait(()=>catalogEntities[kind].length===1,'alta '+kind); await close();
      await click(`button[aria-label="${editLabel} Registro QA"]`); await fill(input,'Registro editado QA');
      await button('Cancelar'); assert.equal(catalogEntities[kind][0].name,'Registro QA');
      await click(`button[aria-label="${editLabel} Registro QA"]`); await fill(input,'Registro editado QA'); await button('Actualizar');
      await wait(()=>catalogEntities[kind][0]?.name==='Registro editado QA','edición '+kind); await close();
      for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel(kind,width,send,evaluate); }
      const before=entityWrites; await click(`button[aria-label="${deleteLabel} Registro editado QA"]`);
      await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmar baja'); await click('.swal2-cancel');
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelar baja'); assert.equal(entityWrites,before);
      await click(`button[aria-label="${deleteLabel} Registro editado QA"]`); await click('.swal2-confirm');
      await wait(()=>catalogEntities[kind].length===0,'baja '+kind); await close();
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,entityWrites,widths:[360,768,1440],cases:['alta','edición','cancelación','baja']},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_CLIENT_FLOW') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/clients'});
    await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 001')"),'primera página de clientes');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('app-panel-pagination').scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(300);
      assert.ok(await evaluate(`(() => {const nav=document.querySelector('app-panel-pagination nav');
        const bounds=nav.getBoundingClientRect(); return [...nav.querySelectorAll('button')].every(b=>{
          const r=b.getBoundingClientRect(); return r.left>=bounds.left-1 && r.right<=bounds.right+1 && b.scrollWidth<=b.clientWidth+1;
        });})()`),'paginación sin recorte '+width);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'paginacion-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Siguiente').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 101')"),'segunda página');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Anterior').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 001')"),'página anterior');
    await evaluate(`(() => {const el=document.querySelector('#client-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Fallo QA');
      el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()`);
    await wait(()=>evaluate("document.body.innerText.includes('No se pudieron cargar los clientes')"),'error de búsqueda');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false,'error localizado sin diálogo global');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Sin coincidencias') && document.querySelector('#client-search').value==='Fallo QA'"),'reintento con filtro');
    assert.ok(clientFlowFailure >= 2, 'La búsqueda fallida se reintentó');
    await evaluate(`(() => {const el=document.querySelector('#client-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'QA 002');
      el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()`);
    await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 002') && !document.body.innerText.includes('Cliente QA 001')"),'búsqueda remota');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('cliente-filtrado',width,send,evaluate);
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Eliminar Cliente QA 002' && b.getBoundingClientRect().width).click()");
    await wait(()=>evaluate("document.activeElement?.classList.contains('swal2-cancel')"),'confirmación segura');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelación');
    assert.equal(clientFlowWrites.length,0);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Eliminar Cliente QA 002' && b.getBoundingClientRect().width).click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmación');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Sin coincidencias')"),'lista tras eliminar');
    assert.equal(clientFlowWrites.length,1); assert.ok(clientFlowReads>=4);
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const checkedRoles=[];
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-client-role') || '{}');
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){if(!this.href.startsWith('blob:')) click.call(this);};
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));`});
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR']) {
      const role=matrix.roles.find(r=>r.name===name); assert.ok(role,name);
      await evaluate("sessionStorage.setItem('qa-client-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/clients'});
      await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 001')"),'clientes '+name);
      const canManage=!!(role.permissions.all || role.permissions.manage_clients);
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Nuevo cliente')"),canManage,name);
      await evaluate("document.querySelector('app-panel-pagination nav > button:last-child').click()");
      await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 102') && document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')"),'página siguiente '+name);
      await evaluate("document.querySelector('app-panel-pagination nav > button:first-child').click()");
      await wait(()=>evaluate("document.body.innerText.includes('Cliente QA 001')"),'página anterior '+name);
      await evaluate("(() => {const e=document.querySelector('#client-search');e.value='QA 003';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()");
      await wait(()=>evaluate("document.querySelector('app-client-list')?.innerText.includes('Cliente QA 003') && !document.querySelector('app-client-list')?.innerText.includes('Cliente QA 001')"),'búsqueda '+name);
      const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('clientes-rol-'+name,width,send,evaluate);
      }
      if(canManage) {
        const start=clientExports.length;
        await evaluate("[...document.querySelectorAll('.client-export-desktop button')].find(b=>b.innerText.trim()==='CSV').click()");
        await wait(async()=>clientExports.length>start,'exportación '+name);
        assert.deepEqual(clientExports.at(-1),{format:'csv',q:'QA 003'});
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Eliminar Cliente QA 003' && b.getBoundingClientRect().width).click()");
        await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmación '+name);
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-container')"),'cancelación '+name);
      }
      checkedRoles.push({name,canManage,previous:true,next:true,search:true,export:canManage,cancel:canManage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,widths:[360,768,1440],reads:clientFlowReads,
      writes:clientFlowWrites.length,roles:checkedRoles,cases:['paginación anterior y siguiente','búsqueda, error y reintento','cancelación y eliminación']},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_EMPTY_STATES') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/clients'});
    await wait(()=>evaluate("document.body.innerText.includes('No hay clientes registrados')"),'clientes vacíos');
    assert.equal(await evaluate("[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='Nuevo cliente').length"),1);
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('clientes-vacios',width,send,evaluate);
    }
    await evaluate(`(() => {const el=document.querySelector('#client-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Sin resultado QA');
      el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()`);
    await wait(()=>evaluate("document.body.innerText.includes('Sin coincidencias')"),'búsqueda vacía');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Limpiar filtros').click()");
    await wait(()=>evaluate("document.body.innerText.includes('No hay clientes registrados') && document.querySelector('#client-search').value===''"),'limpiar filtros');
    await send('Page.navigate',{url:origin+'/logistics/package-types'});
    await wait(()=>evaluate("document.body.innerText.includes('No hay tipos de empaque creados')"),'tipos vacíos');
    assert.equal(await evaluate("[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='Nuevo Tipo').length"),1);
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('tipos-vacios',width,send,evaluate);
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,widths:[360,768,1440],cases:['clientes vacíos','búsqueda y limpieza','tipos de empaque sin acción duplicada']},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI13_ROLE_LAYOUT') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const results=[];
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await send('Page.navigate',{url:origin+'/users/roles'});
      await wait(() => evaluate("!!document.querySelector('button[aria-label=\"Editar rol Operador QA\"]')"),'rol de prueba');
      const layout=await evaluate(`(() => {const root=document.querySelector('app-role-management');
        const columns=[...root.querySelectorAll('.row > div')].map(e=>{const r=e.getBoundingClientRect();return {top:r.top,width:r.width}});
        return {stacked:columns[1].top>columns[0].top+5,overflow:document.documentElement.scrollWidth>innerWidth};})()`);
      assert.equal(layout.stacked,width<1200); assert.equal(layout.overflow,false);
      await capturePanel('roles',width,send,evaluate);
      await evaluate("document.querySelector('button[aria-label=\"Editar rol Operador QA\"]').click()");
      await wait(() => evaluate("document.activeElement?.id==='panel-role-management-name'"),'foco de edición');
      assert.equal(await evaluate("document.querySelector('#panel-role-management-name').value"),'Operador QA');
      results.push({width,...layout,editFocus:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    console.log('UI13: distribución y foco de edición de roles verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_USER_OPERATIONS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/admin/users'});
    await wait(()=>evaluate("!!document.querySelector('.user-table button[title^=Enviar]')"),'usuarios');
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const recovery='.user-table button[title^=Enviar]';
    await click(recovery); await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmación');
    await click('.swal2-cancel'); await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelar');
    assert.equal(recoveryAttempts,0);
    await click(recovery); await click('.swal2-confirm');
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Error'"),'fallo simulado');
    await click('.swal2-confirm'); await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar error');
    await click(recovery); await click('.swal2-confirm');
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Enviado'"),'reintento');
    assert.equal(recoveryAttempts,2);
    await click('.swal2-confirm'); await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar éxito');
    await click('.user-table button[title^=Iniciar]');
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'motivo');
    assert.equal(supportWrites.length,0);
    await evaluate("document.querySelector('.swal2-textarea').value='Soporte QA'");
    await click('.swal2-confirm');
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Sesión delegada iniciada'"),'sesión simulada');
    assert.deepEqual(supportWrites,[{reason:'Soporte QA'}]);
    await wait(()=>evaluate("Number(getComputedStyle(document.querySelector('.swal2-popup')).opacity)>0.99"),'diálogo visible');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await sleep(300);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'sesion-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,recoveryAttempts,supportWrites:supportWrites.length,
      cases:['cancelación','error y reintento de recuperación','sesión delegada con motivo']},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_USERS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const captureWidths = async name => {
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel(name,width,send,evaluate);
      }
    };
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:origin+'/admin/users'});
    await wait(() => evaluate("!!document.querySelector('.user-search input')"),'búsqueda usuarios');
    await wait(() => evaluate("!!document.querySelector('.user-table tbody tr')"),'usuarios cargados');
    await captureWidths('usuarios');
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await evaluate(`(() => {const e=document.querySelector('.user-search input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Ana+ventas & soporte');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate("document.querySelector('.user-search button').click()");
    await wait(() => evaluate("!!document.querySelector('[role=alert] button')"),'error recuperable');
    await evaluate("document.querySelector('[role=alert] button').click()");
    await wait(() => evaluate("!!document.querySelector('.user-table button[title^=Iniciar]')"),'resultado recuperado');
    await evaluate("document.querySelector('.user-table button[title^=Iniciar]').click()");
    await wait(() => evaluate("!!document.querySelector('.swal2-textarea')"),'motivo de soporte');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(() => evaluate("!!document.querySelector('.swal2-validation-message:not([style*=none])')"),'motivo obligatorio');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(() => evaluate("!document.querySelector('.swal2-popup')"),'cancelar acceso');
    await evaluate("document.querySelector('.user-table button[title^=Enviar]').click()");
    await wait(() => evaluate("!!document.querySelector('.swal2-popup')"),'confirmación de recuperación');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(() => evaluate("!document.querySelector('.swal2-popup')"),'cancelar recuperación');
    assert.equal(userWrites,0);
    await send('Page.navigate',{url:origin+'/admin/plans'});
    await wait(() => evaluate("!!document.querySelector('#plan-search')"),'búsqueda de planes');
    const planSearch = value => evaluate(`(() => {const e=document.querySelector('#plan-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await planSearch('QA');
    await wait(() => evaluate("!!document.querySelector('.plan-table tbody tr.plan-row')"),'plan encontrado');
    await planSearch('sin coincidencias');
    await wait(() => evaluate("document.body.innerText.includes('No hay planes que coincidan')"),'sin coincidencias');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Limpiar').click()");
    await wait(() => evaluate("!!document.querySelector('.plan-table tbody tr.plan-row')"),'planes restaurados');
    await captureWidths('planes');
    await evaluate("document.querySelector('.plan-table button[title=\"Editar plan\"]').click()");
    await wait(()=>evaluate("!!document.querySelector('#plan-name')"),'edición desde lista');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await wait(()=>evaluate("location.pathname==='/admin/plans'"),'regreso a planes');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup, [role=dialog]')"),false);
    await writeFile(join(dir,'planes.json'),JSON.stringify({
      verified:true, path:'/admin/plans', role:'PLATAFORMA',
      search:true, emptySearch:true, clear:true, editNavigation:true, cancelReturn:true,
      noListDialog:true
    },null,2));
    await writeFile(join(dir,'usuarios.json'),JSON.stringify({searchAttempts:userSearchAttempts,retry:true,
      supportReasonRequired:true,cancelWrites:userWrites,planSearchAndClear:true,planNavigation:true},null,2));
    console.log('UI15: búsqueda especial, reintento y confirmaciones de usuarios verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_PRODUCT_CARDS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:origin+'/products'});
    await wait(() => evaluate("!!document.querySelector('.product-table tbody tr td[data-label=Ecommerce]')"),'tarjetas');
    assert.ok(await evaluate(`(() => {
      const row=document.querySelector('.product-table tbody tr'), rect=row.getBoundingClientRect();
      const checkbox=row.querySelector('input').getBoundingClientRect();
      const thumbnail=row.querySelector('.product-thumbnail').getBoundingClientRect();
      return getComputedStyle(row).display==='grid' &&
        checkbox.right <= thumbnail.left &&
        [...row.querySelectorAll('[data-label=Ecommerce],[data-label=Precio],td.text-center button')].every(e=>{
          const r=e.getBoundingClientRect(); return r.width>0 && r.left>=rect.left && r.right<=rect.right+1;
        }) && document.documentElement.scrollWidth<=innerWidth;
    })()`),'estado, precio y acciones visibles');
    await evaluate("document.querySelector('.product-mobile-select input').click()");
    await wait(() => evaluate("document.querySelector('.product-table tbody input').checked"),'selección múltiple');
    await evaluate("document.querySelector('.product-mobile-select input').click()");
    await evaluate("document.querySelector('.product-table tbody tr').scrollIntoView({block:'start',behavior:'instant'})");
    await sleep(400);
    const shot=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(join(dir,'tarjetas-360.png'),Buffer.from(shot.data,'base64'));
    await writeFile(join(dir,'tarjetas.json'),JSON.stringify({width:360,status:true,price:true,actions:true,selection:true},null,2));
    console.log('UI11: tarjetas móviles y selección verificadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI09_ALERTS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir, { recursive:true });
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await send('Page.navigate',{url:origin + '/products'});
      await wait(() => evaluate(`!!document.querySelector('button[title="Eliminar producto"]')`),'acción eliminar');
      await evaluate(`window.__deleteTrigger=document.querySelector('button[title="Eliminar producto"]'); window.__deleteTrigger.focus(); window.__deleteTrigger.click()`);
      await wait(() => evaluate("document.activeElement?.classList.contains('swal2-cancel')"),'foco seguro');
      await wait(() => evaluate("Number(getComputedStyle(document.querySelector('.swal2-popup')).opacity) > 0.99"),'confirmación visible');
      assert.ok(await evaluate(`(() => {
        const probe=document.createElement('span'); probe.style.backgroundColor='var(--bs-danger)';
        document.body.appendChild(probe);
        const matches=getComputedStyle(probe).backgroundColor === getComputedStyle(document.querySelector('.swal2-confirm')).backgroundColor;
        probe.remove(); return matches;
      })()`),'color de acción destructiva');
      assert.equal(alertWrites,0);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'confirmacion-' + width + '.png'),Buffer.from(shot.data,'base64'));
      for (const modifiers of [0,8]) {
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers});
        assert.ok(await evaluate("!!document.activeElement?.closest('.swal2-popup')"),'foco contenido');
      }
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await wait(() => evaluate("!document.querySelector('.swal2-popup')"),'cancelación');
      await wait(() => evaluate("document.activeElement === window.__deleteTrigger"),'retorno del foco');
      assert.equal(alertWrites,0);
    }
    await evaluate(`document.querySelector('button[title="Eliminar producto"]').click()`);
    await wait(() => evaluate("!!document.querySelector('.swal2-confirm')"),'confirmación');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(() => alertWrites === 1,'escritura única');
    await writeFile(join(dir,'confirmaciones.json'),JSON.stringify({widths:[360,768,1440],safeFocus:true,focusTrapped:true,focusReturned:true,cancelWrites:0,confirmWrites:alertWrites},null,2));
    console.log('UI09: foco seguro, cancelación y escritura única verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI13_NAVIGATION_KEYS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir, { recursive: true });
    await send('Page.navigate', { url: origin + '/products' });
    await wait(() => evaluate("!!document.querySelector('button[title=\"Eliminar producto\"]')"),'catálogo cargado');
    const link = `[role="button"].nav-link`;
    await wait(() => evaluate(`[...document.querySelectorAll('${link}')].some(e=>e.textContent.includes('Configuración de catálogo'))`), 'menú catálogo');
    await evaluate(`window.__menu=[...document.querySelectorAll('${link}')].find(e=>e.textContent.includes('Configuración de catálogo')); window.__menu.focus()`);
    const key = async (key, code, keyCode) => {
      await send('Input.dispatchKeyEvent', { type:'keyDown', key, code, windowsVirtualKeyCode:keyCode });
      await send('Input.dispatchKeyEvent', { type:'keyUp', key, code, windowsVirtualKeyCode:keyCode });
    };
    await key(' ', 'Space', 32);
    await wait(() => evaluate("window.__menu.getAttribute('aria-expanded') === 'true'"), 'menú expandido');
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format:'png' });
    await writeFile(join(dir,'menu-expandido-1440.png'),Buffer.from(shot.data,'base64'));
    await key(' ', 'Space', 32);
    await wait(() => evaluate("window.__menu.getAttribute('aria-expanded') === 'false'"), 'menú contraído');
    await evaluate("window.__menu.querySelector('i,span')?.click()");
    await wait(() => evaluate("window.__menu.getAttribute('aria-expanded') === 'true'"), 'clic en icono');
    await writeFile(join(dir,'navegacion.json'),JSON.stringify({ keyboard:true, expanded:true, collapsed:true, iconClick:true },null,2));
    console.log('UI13: expansión por teclado y clic en icono verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI11_PRODUCTS_PAGINATION') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir, { recursive: true });
    const results = [];
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: origin + '/products' });
      await wait(() => evaluate("!!document.querySelector('app-panel-pagination button[aria-label=\"Página 2\"]')"), 'paginación catálogo');
      await evaluate("document.querySelector('app-panel-pagination button[aria-label=\"Página 2\"]').click()");
      await wait(() => evaluate("document.querySelector('app-panel-pagination [aria-current=page]')?.textContent.trim() === '2'"), 'página 2');
      await evaluate("document.querySelector('app-panel-pagination').scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(500);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'desbordamiento ' + width);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(dir, 'catalogo-pagina-2-' + width + '.png'), Buffer.from(shot.data, 'base64'));
      await evaluate("document.querySelector('app-panel-pagination nav > button:first-child').click()");
      await wait(() => evaluate("document.querySelector('app-panel-pagination [aria-current=page]')?.textContent.trim() === '1'"), 'página 1');
      results.push({ width, next: true, previous: true, noHorizontalOverflow: true });
    }
    await writeFile(join(dir, 'paginacion.json'), JSON.stringify(results, null, 2));
    console.log('UI11: paginación de catálogo verificada en tres anchos.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_PAGINATION_ROLES') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const roles=new Map(matrix.roles.map(r=>[r.name,r]));
    const cases=matrix.rows.filter(r=>r.tarea==='paginación' && ['/sales','/admin/companies','/products'].includes(r.ruta));
    salesLarge=true; companyMode='large';
    await send('Page.navigate',{url:origin + '/sales'});
    await wait(()=>evaluate('location.origin === ' + JSON.stringify(origin)),'origen de paginación');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const test of cases) {
      await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.rol))) + ')');
      await send('Page.navigate',{url:origin + test.ruta});
      await wait(()=>evaluate(`location.pathname === ${JSON.stringify(test.ruta)} &&
        !!document.querySelector('app-panel-pagination nav > button:last-child:not([disabled])')`),test.ruta + ' ' + test.rol);
      await evaluate("document.querySelector('app-panel-pagination nav > button:last-child').click()");
      await wait(()=>evaluate("document.querySelector('app-panel-pagination')?.textContent.includes('Página 2')"),'página 2');
      await evaluate("document.querySelector('app-panel-pagination nav > button:first-child').click()");
      await wait(()=>evaluate("document.querySelector('app-panel-pagination')?.textContent.includes('Página 1')"),'página 1');
      results.push({path:test.ruta,role:test.rol,next:true,previous:true});
    }
    await writeFile(join(dir,'paginacion-roles.json'),JSON.stringify(results,null,2));
    console.log('UI16: paginación con datos extensos verificada en ' + results.length + ' casos por rol.');
  } else if (integrationFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const click = text => evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(text)}) && !b.disabled)?.click()`);
    const waitFor = expression => wait(() => evaluate(expression),expression);
    await send('Page.navigate',{url:origin + '/integrations'});
    const simulate = async () => {
      await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Simular catálogo') && !b.disabled)");
      await click('Simular catálogo');
      await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Confirmar sincronización de catálogo') && !b.disabled)");
    };
    await simulate(); await click('Confirmar sincronización de catálogo');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('La simulación caducó')");
    assert.equal(integrationConfirms[0],'1'.repeat(64)); await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('Confirmar sincronización de catálogo'))"),false);
    await simulate();
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await sleep(500);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Confirmar sincronización de catálogo')).scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(300); const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'catalogo-revisado-' + width + '.png'),Buffer.from(shot.data,'base64'));
    }
    await click('Confirmar sincronización de catálogo');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('Sincronización fallida')");
    await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-popup')");
    await simulate(); await click('Confirmar sincronización de catálogo');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('Catálogo actualizado')");
    assert.deepEqual(integrationConfirms,['1','2','3'].map(n=>n.repeat(64)));
    await waitFor("!document.querySelector('.swal2-popup')");
    await click('Nueva conexión'); await waitFor("!!document.querySelector('#integration-name')");
    const fill = (selector,value) => evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await fill('#integration-name','Proveedor nuevo QA'); await fill('#integration-base-url','https://provider.example.test');
    await click('Probar y continuar'); await waitFor("!!document.querySelector('#integration-products-path')");
    await click('Guardar borrador'); await wait(() => !!createdIntegration,'conexión creada');
    assert.equal(createdIntegration.name,'Proveedor nuevo QA');
    assert.equal(createdIntegration.base_url,'https://provider.example.test');
    await writeFile(join(dir,'sincronizacion.json'),JSON.stringify({plans:integrationPlans,
      confirmations:integrationConfirms.length,expiredRejected:true,failedRunRecovered:true,successfulRun:integrationRun.id,
      connectionCreated:createdIntegration.name},null,2));
    console.log('UI14: simulación caducada, fallo de proveedor y sincronización recuperados.');
  } else if (settingsFlow) {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
    const waitFor = expression => wait(() => evaluate(expression),expression);
    const fill = (selector,value) => evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      if(!e)throw Error('Control ausente'); e.value=${JSON.stringify(value)};
      e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin + '/admin/settings'});
    await waitFor("document.body.innerText.includes('No se pudo cargar la configuración guardada.')");
    await click('app-admin-settings [role=alert] button');
    await waitFor("document.querySelector('#panel-admin-settings-system_name')?.value === 'Lumefy QA'");
    await fill('#panel-admin-settings-system_name','Lumefy Prueba QA');
    await fill('#panel-admin-settings-default_currency','COP'); await click('#allowReg');
    await click('app-admin-settings button[type=submit]');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('Error')");
    await click('.swal2-confirm');
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(await evaluate("document.querySelector('#panel-admin-settings-system_name').value"),'Lumefy Prueba QA');
    await click('app-admin-settings button[type=submit]');
    await wait(() => settingsWrites.length === 2,'configuración guardada');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('Guardado')"); await click('.swal2-confirm');
    assert.deepEqual(settingsWrites[0].body,settingsWrites[1].body);
    assert.equal(settingsFixture.find(s=>s.key==='default_currency').value,'COP');
    assert.equal(settingsFixture.find(s=>s.key==='allow_registrations').value,'false');
    await send('Page.navigate',{url:origin + '/admin/landing-cms'});
    await waitFor("!!document.querySelector('app-landing-cms input[aria-label=\"Título Principal\"]')");
    await fill('app-landing-cms input[aria-label="Título Principal"]','Inicio actualizado QA');
    await evaluate("document.querySelector('#landing-tab-hero').focus()");
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await waitFor("document.activeElement?.id==='landing-tab-features' && document.querySelector('#landing-tab-features').getAttribute('aria-selected')==='true'");
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.includes('Agregar Característica')).click()");
    await waitFor("!!document.querySelector('button[aria-label=\"Eliminar característica 1\"]')");
    await click('button[aria-label="Eliminar característica 1"]');
    await waitFor("!document.querySelector('button[aria-label=\"Eliminar característica 1\"]')");
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.includes('Agregar Característica')).click()");
    await waitFor("!!document.querySelector('input[aria-label=\"Título de característica 1\"]')");
    await fill('input[aria-label="Título de característica 1"]','Característica QA');
    await click('#landing-tab-clients');
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.includes('Agregar Cliente')).click()");
    await waitFor("!!document.querySelector('input[aria-label=\"Nombre Cliente\"]')");
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.trim()==='Eliminar').click()");
    await waitFor("!document.querySelector('input[aria-label=\"Nombre Cliente\"]')");
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.includes('Agregar Cliente')).click()");
    await waitFor("!!document.querySelector('input[aria-label=\"Nombre Cliente\"]')");
    await fill('input[aria-label="Nombre Cliente"]','Cliente CMS QA');
    await click('#landing-tab-settings');
    await fill('app-landing-cms input[aria-label="Email"]','landing@example.test');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('landing-configuracion',width,send,evaluate);
    }
    await evaluate("[...document.querySelectorAll('app-landing-cms button')].find(e=>e.textContent.includes('Guardar Cambios')).click()");
    await wait(() => landingFixture.hero.title === 'Inicio actualizado QA' && landingFixture.features.length === 1 &&
      landingFixture.features[0].title==='Característica QA' && landingFixture.clients.length === 1 &&
      landingFixture.clients[0].name==='Cliente CMS QA' && landingFixture.contact.email === 'landing@example.test','landing guardada');
    await writeFile(join(dir,'configuracion.json'),JSON.stringify({settingsReads,settingsWrites,settings:settingsFixture,landing:landingFixture},null,2));
    console.log('UI15: configuración, recuperación y editor de página pública verificados.');
  } else if (mfaFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const click=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    await send('Page.navigate',{url:origin+'/profile/view'});
    await waitFor("document.body.innerText.includes('No se pudo consultar el estado de MFA.')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Configurar MFA'))"),false);
    await click('Reintentar'); await waitFor("document.body.innerText.includes('MFA pendiente')");
    await click('Configurar MFA'); await waitFor("document.body.innerText.includes('QA-SECRET')");
    await click('Cancelar configuración'); await waitFor("!document.body.innerText.includes('QA-SECRET')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('seguridad-perfil',width,send,evaluate);
    }
    await click('Revocar todas las sesiones'); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(mfaRevokes,0);
    await click('Revocar todas las sesiones'); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Sesiones'");
    await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("location.pathname==='/login'");
    assert.equal(mfaRevokes,1); assert.equal(mfaSetups,1);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,statusRetry:mfaReads===2,
      setupCancelled:true,revocationConfirmed:true,widths:[360,768,1440]},null,2));
  } else if (profileRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/profile/edit'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen perfil');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaProfileRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',full_name:'Ana QA',email:'qa@example.test',
        is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const role of matrix.roles) {
      activeProfileRole=role;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/profile/edit'});
      await wait(()=>evaluate(`window.__qaProfileRole===${JSON.stringify(role.name)} && !!document.querySelector('#panel-profile-edit-full_name')`),role.name);
      assert.equal(await evaluate("document.querySelector('#panel-profile-edit-email').disabled"),true);
      await evaluate("(() => {const e=document.querySelector('#panel-profile-edit-full_name');e.value='Cambio QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),role.name+' confirmación');
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),role.name+' retorno');
      assert.equal(await evaluate("document.querySelector('#panel-profile-edit-full_name').value"),'Cambio QA');
      if (role.platform) {
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('editar-perfil-plataforma',width,send,evaluate);
        }
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar Cambios').click()");
        await wait(()=>evaluate("location.pathname==='/profile/view' && !!document.querySelector('.swal2-confirm')"),'guardar perfil plataforma');
        assert.equal(platformProfileWrites,1);
        await evaluate("document.querySelector('.swal2-confirm').click()");
      } else {
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
        await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),role.name+' salir');
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await wait(()=>evaluate("location.pathname==='/profile/view' && document.body.innerText.includes('Editar Perfil')"),role.name+' ficha');
        assert.equal(await evaluate("document.body.innerText.includes('Protección de la cuenta dueña')"),false);
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Editar Perfil').click()");
        await wait(()=>evaluate("location.pathname==='/profile/edit' && !!document.querySelector('#panel-profile-edit-full_name')"),role.name+' editar');
        await evaluate("(() => {const e=document.querySelector('#panel-profile-edit-full_name');e.value='Cambio QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar Cambios').click()");
        await wait(()=>evaluate("location.pathname==='/profile/view' && !!document.querySelector('.swal2-confirm')"),role.name+' guardar');
        await evaluate("document.querySelector('.swal2-confirm').click()");
      }
      results.push({role:role.name,edit:true,guard:true,emailReadonly:true,save:true,view:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (profileFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const fill=(id,value)=>evaluate(`(() => {const e=document.getElementById(${JSON.stringify(id)});
      e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const click=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    await send('Page.navigate',{url:origin+'/profile/edit'});
    await waitFor("!!document.querySelector('#panel-profile-edit-full_name')");
    await fill('panel-profile-edit-full_name','Ana editada QA');
    await click('Cancelar'); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('editar-perfil',width,send,evaluate);
    }
    await click('Guardar Cambios'); await waitFor("document.body.innerText.includes('No se pudo actualizar el perfil')");
    assert.equal(await evaluate("document.querySelector('#panel-profile-edit-full_name').value"),'Ana editada QA');
    await click('Guardar Cambios'); await waitFor("location.pathname==='/profile/view' && !!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await send('Page.navigate',{url:origin+'/profile/edit'});
    await waitFor("!!document.querySelector('#panel-profile-edit-password')");
    await fill('panel-profile-edit-password','password-qa-123');
    await fill('panel-profile-edit-confirm_password','distinta');
    await click('Guardar Cambios'); await waitFor("document.body.innerText.includes('Las contraseñas no coinciden.')");
    assert.equal(profileWrites,2);
    await fill('panel-profile-edit-confirm_password','password-qa-123'); await click('Guardar Cambios');
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Contraseña actualizada'");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/login'");
    assert.equal(profileWrites,3);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,cancelGuard:true,saveRetry:true,
      passwordValidation:true,passwordLogout:true,writes:profileWrites},null,2));
  } else if (supplierPurchasesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/suppliers/view/supplier-qa'});
    await waitFor("!!document.querySelector('#supplier-tab-purchases')");
    await evaluate("document.querySelector('#supplier-tab-purchases').click()");
    await waitFor("document.body.innerText.includes('OC-QA-01') && !!document.querySelector('app-panel-pagination')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('No se pudieron cargar las compras de este proveedor.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.body.innerText.includes('OC-QA-53') && !document.body.innerText.includes('OC-QA-01')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('compras-proveedor',width,send,evaluate);
    }
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
    await waitFor("document.body.innerText.includes('OC-QA-01')");
    assert.equal(supplierPurchaseSecondReads,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:53,pagination:true,
      failureAndRetry:true,scoped:true,reads:supplierPurchaseReads},null,2));
  } else if (clientRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const names=[...matrix.rows.filter(r=>r.ruta==='/clients/view/:id' && r.tarea==='navegación').map(r=>r.rol), 'LECTOR_CLIENTES'];
    await send('Page.navigate',{url:origin+'/clients/view/client-qa'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen clientes');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaClientRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of names) {
      const role=matrix.roles.find(r=>r.name===name) || {name,permissions:{view_clients:true}};
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/clients/view/client-qa'});
      await wait(()=>evaluate(`window.__qaClientRole===${JSON.stringify(name)} && !!document.querySelector('#client-tab-general') && document.body.innerText.includes('Cliente Ágil QA')`),name+' ficha');
      const manage=!!(role.permissions.all || role.permissions.manage_clients);
      const viewSales=!!(role.permissions.all || role.permissions.view_sales || role.permissions.manage_sales);
      await evaluate("document.querySelector('#client-tab-timeline').click()");
      await wait(()=>evaluate("document.querySelector('#client-tab-timeline').getAttribute('aria-selected')==='true'"),name+' actividad');
      assert.equal(await evaluate("!!document.querySelector('#panel-client-view-content')"),manage);
      if (manage) {
        await evaluate("(() => {const e=document.querySelector('#panel-client-view-content');e.value='Nota QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        const save=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Guardar Interacción')).click()");
        await save();
        await wait(()=>evaluate("document.body.innerText.includes('No se pudo guardar la actividad.')"),name+' error actividad');
        await save();
        await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),name+' actividad guardada');
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cierre');
      }
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('cliente-actividad-'+name,width,send,evaluate);
      }
      await evaluate("document.querySelector('#client-tab-statement').click()");
      await wait(()=>evaluate("document.querySelector('#client-tab-statement').getAttribute('aria-selected')==='true'"),name+' cuenta');
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Registrar abono'))"),manage);
      if (manage) {
        await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Registrar abono') && !b.disabled)"),name+' abono disponible');
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Registrar abono')).click()");
        await wait(()=>evaluate("!!document.querySelector('.modal.show')"),name+' modal');
        await evaluate("document.querySelector('.modal.show').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
        await wait(()=>evaluate("!document.querySelector('.modal.show')"),name+' cancelar');
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Registrar abono')).click()");
        const pay=()=>evaluate("[...document.querySelectorAll('.modal.show button')].find(b=>b.innerText.includes('Registrar Pago')).click()");
        await pay();
        await wait(()=>evaluate("document.querySelector('.modal.show [role=alert]')?.innerText.includes('Saldo rechazado QA')"),name+' error abono');
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('cliente-pago-'+name,width,send,evaluate);
        }
        await pay();
        await wait(()=>evaluate("!document.querySelector('.modal.show') && !!document.querySelector('.swal2-confirm')"),name+' abono guardado');
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cierre abono');
      }
      await evaluate("document.querySelector('#client-tab-sales').click()");
      await wait(()=>evaluate("!!document.querySelector('app-panel-pagination')"),name+' pedidos');
      assert.equal(await evaluate("!!document.querySelector('a[href*=\"/sales/view/pedido-001\"]')"),viewSales);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('Página 2')"),name+' página siguiente');
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('cliente-lista-'+name,width,send,evaluate);
      }
      results.push({role:name,manage,viewSales,activity:true,statement:true,sales:true,pagination:true,paymentRecovery:manage,activityRecovery:manage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (purchaseRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/purchasing/orders'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen compras');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaPurchaseRole=role.name;
      const originalClick=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){if(!this.href.startsWith('blob:')) originalClick.call(this);};
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/orders'});
      await wait(()=>evaluate(`window.__qaPurchaseRole===${JSON.stringify(name)} && document.body.innerText.includes('REF-01')`),name+' lista');
      const canManage=!!(role.permissions.all || role.permissions.manage_inventory);
      assert.equal(await evaluate("[...document.querySelectorAll('a')].some(a=>a.innerText.includes('Nueva Orden de Compra'))"),canManage);
      await evaluate("(() => {const e=document.querySelector('input[name=search]'); e.value='REF-52'; e.dispatchEvent(new Event('input',{bubbles:true})); e.form.requestSubmit();})()");
      await wait(()=>evaluate("document.body.innerText.includes('REF-52') && !document.body.innerText.includes('REF-01')"),name+' búsqueda');
      await evaluate("(() => {const e=document.querySelector('select[name=status]');e.value='DRAFT';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await wait(()=>evaluate("document.body.innerText.includes('REF-52') && document.querySelector('select[name=status]')?.value==='DRAFT'"),name+' filtro');
      const exportsBefore=purchaseExportRequests.length;
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='CSV').click()");
      await wait(()=>purchaseExportRequests.length>exportsBefore,name+' exportación');
      assert.deepEqual(purchaseExportRequests.at(-1),{format:'csv',search:'REF-52',status:'DRAFT'});
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('compras-filtros-'+name,width,send,evaluate);
      }
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Eliminar borrador'))"),canManage);
      if (canManage) {
        await evaluate("[...document.querySelectorAll('app-purchase-list button')].find(b=>b.innerText.includes('Eliminar borrador')).click()");
        await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),name+' confirmación');
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          const shot=await send('Page.captureScreenshot',{format:'png'});
          await writeFile(join(dir,'compras-dialogo-'+name+'-'+width+'.png'),Buffer.from(shot.data,'base64'));
        }
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cancelar');
      }
      results.push({role:name,canManage,search:true,filterExport:true,actions:true,deleteCancel:canManage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (clientTabsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/clients/view/client-qa?q=Agil&status=active&skip=50'});
    await waitFor("document.body.innerText.includes('Cliente Ágil QA') && !!document.querySelector('#client-tab-general')");
    assert.equal(await evaluate("document.querySelector('a[href*=\"/clients?\"]')?.getAttribute('href')?.includes('skip=50')"),true);
    await evaluate("document.querySelector('#client-tab-general').focus(); document.querySelector('#client-tab-general').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));");
    await waitFor("document.activeElement?.id==='client-tab-timeline' && document.querySelector('#client-tab-timeline').getAttribute('aria-selected')==='true'");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('cliente-actividad',width,send,evaluate);
    }
    await evaluate("document.querySelector('#client-tab-timeline').dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));");
    await waitFor("document.activeElement?.id==='client-tab-statement' && document.querySelector('#client-tab-statement').getAttribute('aria-selected')==='true'");
    await evaluate("document.querySelector('#client-tab-statement').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));");
    await waitFor("document.activeElement?.id==='client-tab-general'");
    await evaluate("document.querySelector('#client-tab-timeline').click()");
    await waitFor("!!document.querySelector('#panel-client-view-content')");
    await evaluate("(() => {const e=document.querySelector('#panel-client-view-content'); e.value='Nota sintética QA'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    const saveActivity=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Guardar Interacción')).click()");
    await saveActivity();
    await waitFor("document.body.innerText.includes('No se pudo guardar la actividad.')");
    assert.equal(await evaluate("document.querySelector('#panel-client-view-content').value"),'Nota sintética QA');
    await saveActivity();
    await waitFor("document.querySelector('#panel-client-view-content')?.value==='' && !!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await evaluate("document.querySelector('#client-tab-statement').click()");
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Registrar abono') && !b.disabled)");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Registrar abono')).click()");
    await waitFor("document.activeElement?.id==='client-payment-amount'");
    await evaluate("document.querySelector('.modal.show').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));");
    await waitFor("!document.querySelector('.modal.show') && document.activeElement?.innerText.includes('Registrar abono')");
    await evaluate("document.querySelector('#client-tab-sales').click()");
    await waitFor("!!document.querySelector('a[href*=\"/sales/view/pedido-001\"]') && !!document.querySelector('app-panel-pagination')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("!!document.querySelector('a[href*=\"/sales/view/pedido-021\"]')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("!!document.querySelector('a[href*=\"/sales/view/pedido-045\"]') && document.body.innerText.includes('Página 3')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
    await waitFor("document.body.innerText.includes('Página 2')");
    const returnUrl=await evaluate("new URL(document.querySelector('a[href*=\"/sales/view/pedido-021\"]').href).searchParams.get('returnTo')");
    assert.ok(returnUrl.includes('tab=sales') && returnUrl.includes('salesPage=1') && returnUrl.includes('skip=50'));
    await send('Page.navigate',{url:origin+returnUrl});
    await waitFor("document.querySelector('#client-tab-sales')?.getAttribute('aria-selected')==='true' && !!document.querySelector('a[href*=\"/sales/view/pedido-021\"]')");
    assert.equal(clientActivityWrites,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,keyboard:true,returnFilters:true,
      activityFailureAndRetry:true,paymentCancelled:true,salesPagination:true,salesReturn:true,salesReads:clientSalesReads,widths:[360,768,1440]},null,2));
  } else if (purchaseListFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/orders'});
    await waitFor("document.body.innerText.includes('REF-01') && !!document.querySelector('input[name=search]')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('REF-52')");
    await evaluate("(() => {const e=document.querySelector('input[name=search]'); e.value='REF-52'; e.dispatchEvent(new Event('input',{bubbles:true})); e.form.requestSubmit();})()");
    await waitFor("!!document.querySelector('app-request-feedback button')");
    await evaluate("document.querySelector('app-request-feedback button').click()");
    await waitFor("document.body.innerText.includes('REF-52') && !document.body.innerText.includes('REF-01')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('orden-buscada',width,send,evaluate);
      await evaluate("document.querySelector('input[name=search]').scrollIntoView({block:'center'})"); await sleep(250);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'busqueda-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Limpiar').click()");
    await waitFor("document.body.innerText.includes('REF-01')");
    assert.equal(purchaseSearchReads,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:52,pagination:true,searchFailureAndRetry:true,clear:true,reads:purchaseListReads},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE==='UI11_PRODUCT_SEARCH_ROLES') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const search=value=>evaluate(`(() => {const e=document.querySelector('#product-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/products'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaProductRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      const allowed=!!(p.all || p.view_products), manage=!!(p.all || p.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/products'});
      if (!allowed) { await waitFor(`window.__qaProductRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`); results.push({role:name,allowed,manage}); continue; }
      await waitFor(`window.__qaProductRole===${JSON.stringify(name)} && !!document.querySelector('#product-search') && document.body.innerText.includes('Producto QA 0')`);
      assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.includes('Nuevo producto'))"),manage);
      await search('QA-11'); await search('QA-119');
      await waitFor("document.body.innerText.includes('Producto QA 119') && !document.body.innerText.includes('Producto QA 0') && location.search.includes('QA-119')");
      assert.equal(await evaluate("!![...document.querySelectorAll('[aria-label]')].find(b=>b.getAttribute('aria-label')==='Editar Producto QA 119')"),manage);
      if (name==='ADMINISTRADOR') {
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('productos-busqueda',width,send,evaluate);
        }
      }
      results.push({role:name,allowed,manage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,search:true,debounce:true,url:true},null,2));
  } else if (transferDispatchFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/inventory/transfers'});
    await waitFor("document.body.innerText.includes('TR-QA-01')");
    const dispatch=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Despachar' && b.getBoundingClientRect().width).click()");
    await dispatch(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await dispatch(); await waitFor("document.body.innerText.includes('¿Despachar este traslado?')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await sleep(800);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'despacho-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup') && ![...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Despachar' && b.getBoundingClientRect().width)");
    assert.equal(transferRows[0].status,'in_transit');
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-transfer-dispatch-role') || '{}'); window.__qaDispatchRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const roles=[];
    for(const role of matrix.roles) {
      const allowed=!!(role.permissions.all || role.permissions.view_inventory);
      const manage=!!(role.permissions.all || role.permissions.manage_inventory);
      transferRows[0].status='draft';
      await evaluate("sessionStorage.setItem('qa-transfer-dispatch-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/transfers'});
      if(!allowed) await waitFor(`window.__qaDispatchRole===${JSON.stringify(role.name)} && location.pathname==='/access-denied'`);
      else {
        await waitFor(`window.__qaDispatchRole===${JSON.stringify(role.name)} && document.body.innerText.includes('TR-QA-01')`);
        assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Despachar')"),manage);
        if(manage) {
          await dispatch(); await waitFor("!!document.querySelector('.swal2-cancel')");
          await evaluate("document.querySelector('.swal2-cancel').click()");
          await waitFor("!document.querySelector('.swal2-popup')");
        }
      }
      roles.push({role:role.name,allowed,manage,confirmation:manage && allowed});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,cancel:true,dispatch:true,roles},null,2));
  } else if (variantDeleteFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/products/edit/product-qa'});
    await waitFor("!!document.querySelector('#product-tab-variants')");
    await evaluate("document.querySelector('#product-tab-variants').click()");
    await waitFor("!!document.querySelector('[aria-label=\"Eliminar variante\"]')");
    const remove=()=>evaluate("document.querySelector('[aria-label=\"Eliminar variante\"]').click()");
    await remove(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(variantDeletes,0);
    await remove(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.body.innerText.includes('No se pudo eliminar la variante')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await remove(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('[aria-label=\"Eliminar variante\"]')");
    assert.equal(variantDeletes,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,cancel:true,recovery:true,variantDeletes},null,2));
  } else if (productDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/products/create'});
    await waitFor("!!document.querySelector('#product-tab-variants')");
    await evaluate("document.querySelector('#product-tab-variants').click()");
    await waitFor("document.body.innerText.includes('Agregar variante')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar variante')).click()");
    await waitFor("!!document.querySelector('#product-panel-variants table')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('#product-panel-variants').scrollIntoView({block:'start',behavior:'instant'})");
      await sleep(500);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'variantes-producto-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Volver al catálogo')).click()");
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && location.pathname==='/products/create'");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Volver al catálogo')).click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/products'");
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-product-draft-role') || '{}'); window.__qaDraftRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const roles=[];
    for(const role of matrix.roles) {
      const allowed=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-product-draft-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/products/create'});
      if(!allowed) await waitFor(`window.__qaDraftRole===${JSON.stringify(role.name)} && location.pathname==='/access-denied'`);
      else {
        await waitFor(`window.__qaDraftRole===${JSON.stringify(role.name)} && !!document.querySelector('#product-tab-variants')`);
        await evaluate("document.querySelector('#product-tab-variants').click()");
        await waitFor("document.body.innerText.includes('Agregar variante')");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar variante')).click()");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Volver al catálogo')).click()");
        await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
      }
      roles.push({role:role.name,allowed,dirtyProtected:allowed});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,variantDirty:true,stay:true,discard:true,roles},null,2));
  } else if (purchaseDetailRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/purchasing/orders/view/purchase-qa'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPurchaseDetailRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/orders/view/purchase-qa'});
      await waitFor("window.__qaPurchaseDetailRole==="+JSON.stringify(name)+" && document.body.innerText.includes('Pendiente Validación')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.replace(/\\s+/g,' ').trim()==='Aprobar y Confirmar')"),manage);
      assert.equal(await evaluate("!!document.querySelector('app-purchase-view input[type=search]')"),false);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('compra-detalle-'+name,width,send,evaluate);
      }
      if(manage) {
        const approve=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Aprobar') && b.innerText.includes('Confirmar')).click()");
        await approve(); await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
        await approve(); await waitFor("!!document.querySelector('.swal2-confirm')");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('compra-dialogo-'+name,width,send,evaluate);
        }
        const before=purchaseStatusWrites;
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Actualizado'");
        assert.equal(purchaseStatusWrites,before+1);
        await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-popup')");
      }
      results.push({role:name,manage,detail:true,noSearch:true,confirm:manage,cancel:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (purchaseStatusFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/orders/view/purchase-qa'});
    await waitFor("document.body.innerText.includes('Aprobar y Confirmar')");
    const click=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.replace(/\\s+/g,' ').trim()===${JSON.stringify(text)}).click()`);
    await click('Aprobar y Confirmar');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(purchaseStatusWrites,0);
    await click('Aprobar y Confirmar');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await sleep(800);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'confirmacion-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.body.innerText.includes('El estado de la orden ha sido actualizado.')");
    assert.equal(purchaseStatusWrites,1);
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-purchase-role') || '{}'); window.__qaPurchaseRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const roles=[];
    for(const role of matrix.roles) {
      const p=role.permissions, allowed=!!(p.all || p.view_inventory), manage=!!(p.all || p.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-purchase-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/orders/view/purchase-qa'});
      if(!allowed) await waitFor(`window.__qaPurchaseRole===${JSON.stringify(role.name)} && location.pathname==='/access-denied'`);
      else {
        await waitFor(`window.__qaPurchaseRole===${JSON.stringify(role.name)} && document.body.innerText.includes('Pendiente Validación')`);
        assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.replace(/\\s+/g,' ').trim()==='Aprobar y Confirmar')"),manage);
      }
      roles.push({role:role.name,allowed,manage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,cancel:true,confirm:true,writes:purchaseStatusWrites,roles},null,2));
  } else if (posFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/dashboard/default'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-pos-role') || '{}'); window.__qaPosRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const role of matrix.roles) {
      const p=role.permissions, allowed=!!(p.all || p.manage_sales || (p.create_sales && p.pos_access));
      await evaluate("sessionStorage.setItem('qa-pos-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/pos'});
      if(!allowed) {
        await waitFor(`window.__qaPosRole===${JSON.stringify(role.name)} && location.pathname==='/access-denied'`);
      } else {
        await waitFor(`window.__qaPosRole===${JSON.stringify(role.name)} && !!document.querySelector('[aria-label="Agregar Producto caja QA al carrito"]:not([disabled])')`);
        await evaluate(`(() => {const e=document.querySelector('[aria-label="Buscar o escanear producto"]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'NO-EXISTE');
          e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
        await waitFor("document.body.innerText.includes('No se encontró un producto con ese código')");
        await evaluate("document.querySelector('[aria-label=\"Buscar o escanear producto\"]').value=''; document.querySelector('[aria-label=\"Buscar o escanear producto\"]').dispatchEvent(new Event('input',{bubbles:true}));");
        await evaluate("document.querySelector('[aria-label=\"Agregar Producto caja QA al carrito\"]').click()");
        await waitFor("document.body.innerText.includes('Producto caja QA') && !!document.querySelector('.pos-cart-panel .pos-card')");
        await evaluate(`(() => {const e=document.querySelector('[aria-label="Buscar o escanear producto"]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'123456');
          e.dispatchEvent(new Event('input',{bubbles:true}));
          e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
        await waitFor("document.querySelector('[aria-label=\"Buscar o escanear producto\"]')?.value === ''");
        await waitFor("document.querySelector('.cart-item input[readonly]')?.value === '2'");
        await evaluate("document.querySelector('[aria-label=\"Gestionar cajas POS\"]').click()");
        await waitFor("document.querySelector('#pos-sessions-modal')?.getAttribute('aria-modal') === 'true'");
        await waitFor("!!document.activeElement?.closest('#pos-sessions-modal')");
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await waitFor("document.querySelector('#pos-sessions-modal')?.getAttribute('aria-hidden') === 'true'");
        await waitFor("document.activeElement?.getAttribute('aria-label') === 'Gestionar cajas POS'");
        if(role.name==='ADMINISTRADOR') for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('pos-carrito',width,send,evaluate);
          if(width<=768) {
            await evaluate("[...document.querySelectorAll('.pos-mobile-tabs button')].find(b=>b.innerText.includes('Carrito')).click()");
            await capturePanel('pos-carrito-movil',width,send,evaluate);
            await evaluate("[...document.querySelectorAll('.pos-mobile-tabs button')].find(b=>b.innerText.includes('Productos')).click()");
          }
        }
      }
      results.push({role:role.name,allowed,addToCart:allowed,sessionDialog:allowed});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (developerFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const select=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      const option=[...e.options].find(o=>o.value===${JSON.stringify(value)});
      if(e.disabled || !option) throw new Error('Selector no disponible');
      e.selectedIndex=option.index;e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`);
    const upload=data=>evaluate(`(() => {const e=document.querySelector('input[type=file][accept*=".json"]');
      const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(JSON.stringify(data))}],'manifest.json',{type:'application/json'}));
      e.files=dt.files;e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/apps/developers'});
    await waitFor("!!document.querySelector('#org option[value=org-qa]')");
    await select('#org','org-qa'); await waitFor("!!document.querySelector('select option[value=dev-app-qa]')");
    await waitFor("!!document.querySelector('select:has(option[value=dev-app-qa]):not(:disabled)')");
    await select('select:has(option[value=dev-app-qa])','dev-app-qa');
    await waitFor("document.body.innerText.includes('Enviar a revisión')");
    await button('Nuevo borrador'); await waitFor("!!document.querySelector('form')");
    await upload({version:'1.0.1',manifest:{requested_scopes:'incorrecto'}});
    await waitFor("document.body.innerText.includes('El archivo no contiene un manifiesto válido.')");
    await upload({version:'1.0.1',manifest:{name:'App nueva QA',description:'Descripción sintética válida',
      category:'Integraciones',support_url:'https://example.test/support',privacy_url:'https://example.test/privacy',
      docs_url:'https://example.test/docs',requested_scopes:['products:read'],capabilities:['external_api'],screenshots:[]}});
    await waitFor("document.querySelector('input[name=name]')?.value==='App nueva QA'");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('form').scrollIntoView({block:'start',behavior:'instant'})");
      await sleep(600);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'borrador-desarrollador-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await button('Guardar borrador');
    await waitFor("document.body.innerText.includes('Versión rechazada QA')");
    await button('Guardar borrador');
    await waitFor("document.body.innerText.includes('Borrador guardado.') && !document.querySelector('form')");
    assert.equal(developerSaves,2);
    developerRole='VIEWER'; await send('Page.navigate',{url:origin+'/apps/developers'});
    await waitFor("!!document.querySelector('#org option[value=org-qa]')");
    await select('#org','org-qa'); await waitFor("!!document.querySelector('select option[value=dev-app-qa]')");
    await select('select:has(option[value=dev-app-qa])','dev-app-qa');
    await waitFor("document.body.innerText.includes('Borrador')");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Enviar a revisión')"),false);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Importar manifiesto').disabled"),true);
    const roleResults=[];
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-dev-role') || '{}');
      window.__qaDevRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        is_superuser:role.name==='PLATAFORMA',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    for (const role of matrix.roles) {
      await evaluate("sessionStorage.setItem('qa-dev-role',"+JSON.stringify(JSON.stringify(role))+")");
      developerRole='EDITOR';
      await send('Page.navigate',{url:origin+'/apps/developers'});
      await waitFor(`window.__qaDevRole===${JSON.stringify(role.name)} && !!document.querySelector('#org option[value=org-qa]')`);
      await select('#org','org-qa');
      await waitFor("!!document.querySelector('select:has(option[value=dev-app-qa]):not(:disabled)')");
      await select('select:has(option[value=dev-app-qa])','dev-app-qa');
      await waitFor("document.body.innerText.includes('Enviar a revisión')");
      assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Nuevo borrador' && !b.disabled)"),true);
      await send('Page.navigate',{url:origin+'/apps/developers?section=review'});
      if(role.name!=='PLATAFORMA') await waitFor(`window.__qaDevRole===${JSON.stringify(role.name)} && location.pathname==='/access-denied'`);
      else await waitFor("document.body.innerText.includes('Revisión de aplicaciones')");
      roleResults.push({role:role.name,editorMembership:true,reviewAllowed:role.name==='PLATAFORMA'});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,importValidation:true,saveRecovery:true,viewer:true,roleResults},null,2));
  } else if (appStoreFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/dashboard/default'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaStoreRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const admin=matrix.roles.find(r=>r.name==='ADMINISTRADOR');
    await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(admin))+")");
    await send('Page.navigate',{url:origin+'/apps/store'});
    await waitFor("window.__qaStoreRole==='ADMINISTRADOR' && !!document.querySelector('.tile-open')");
    await evaluate("(() => {const e=document.querySelector('#app-store-search');e.value='analitica';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.querySelectorAll('.app-tile').length===1 && document.querySelector('.app-tile')?.innerText.includes('Analítica QA')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('tienda-apps',width,send,evaluate);
    }
    await evaluate("document.querySelector('.tile-open').click()");
    await waitFor("!!document.querySelector('.detail-drawer') && document.activeElement?.classList.contains('detail-close')");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await waitFor("!document.querySelector('.detail-drawer') && document.activeElement?.classList.contains('tile-open')");
    await evaluate("document.querySelector('.tile-open').click()");
    await waitFor("!!document.querySelector('.detail-drawer')");
    const deactivate="[...document.querySelectorAll('.detail-drawer button')].find(b=>b.innerText.includes('Desactivar app')).click()";
    await evaluate(deactivate); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(storeUninstalls,0);
    await evaluate(deactivate); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.detail-drawer') && !![...document.querySelectorAll('.app-tile')].find(e=>!e.innerText.includes('Instalada'))");
    assert.equal(storeUninstalls,1);
    await evaluate("document.querySelector('.tile-open').click()");
    await waitFor("!!document.querySelector('.detail-drawer')");
    await evaluate("[...document.querySelectorAll('.detail-drawer button')].find(b=>b.innerText.includes('Instalar app')).click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('#credential-dialog input')?.value==='synthetic-key-qa' && document.activeElement===document.querySelector('#credential-dialog input')");
    await evaluate("document.querySelector('#credential-dialog button').click()");
    await waitFor("location.pathname==='/apps/installed/analytics-qa'");
    const caja=matrix.roles.find(r=>r.name==='CAJA');
    await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(caja))+")");
    await send('Page.navigate',{url:origin+'/apps/store'});
    await waitFor("window.__qaStoreRole==='CAJA' && location.pathname==='/access-denied'");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,search:true,keyboard:true,cancel:true,deactivate:true,credentials:true,permission:true},null,2));
  } else if (adminCommerceFlow || marketplaceRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const shot=async prefix=>{for(const width of [360,768,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel(prefix,width,send,evaluate);
    }};
    await send('Page.navigate',{url:origin+'/dashboard/default'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaAdminRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA']){
      qaCompany.name='Empresa QA';
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      if(marketplaceRolesFlow){
        storeInstalled=true;
        await send('Page.navigate',{url:origin+'/apps/store'});
        await waitFor('window.__qaAdminRole==='+JSON.stringify(name)+' && !!document.querySelector(".tile-open")');
        await evaluate("document.querySelector('#private-invite').closest('details').open=true");
        await evaluate("(() => {const e=document.querySelector('#private-invite');e.value='QA-INVITE';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
        await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
        await evaluate("(() => {const e=document.querySelector('#app-store-search');e.value='analitica';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("document.querySelectorAll('.app-tile').length===1 && document.querySelector('.app-tile')?.innerText.includes('Analítica QA')");
        await shot('tienda-apps-'+name);
        await evaluate("document.querySelector('.tile-open').click()");
        await waitFor("!!document.querySelector('.detail-drawer')");
        await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
        await waitFor("!document.querySelector('.detail-drawer')");
        await send('Page.navigate',{url:origin+'/apps/installed/analytics-qa'});
        await waitFor("!!document.querySelector('#field-account')");
        await shot('app-config-'+name);
        await evaluate("(() => {const e=document.querySelector('#field-account');e.value='Cuenta actualizada';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await evaluate("document.querySelector('.config-save-button').click()");
        await waitFor("!!document.querySelector('.swal2-popup')");
        await send('Page.navigate',{url:origin+'/apps/installed/analytics-qa'});
        await waitFor("document.querySelector('#field-account')?.value==='Cuenta actualizada'");
        results.push({role:name,search:true,invitation:true,drawer:true,keyboard:true,config:true,save:true});
      } else {
        await send('Page.navigate',{url:origin+'/company/profile'});
        await waitFor('window.__qaAdminRole==='+JSON.stringify(name)+' && document.querySelector("#company-name")?.value==="Empresa QA"');
        await shot('empresa-perfil-'+name);
        await evaluate("(() => {const e=document.querySelector('#company-name');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
        await waitFor("document.querySelector('#company-name')?.classList.contains('ng-invalid')");
        await evaluate("(() => {const e=document.querySelector('#company-name');e.value='Empresa QA editada';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
        await waitFor("document.body.innerText.includes('Perfil de empresa actualizado correctamente')");
        await send('Page.navigate',{url:origin+'/billing'});
        await waitFor("!!document.querySelector('#billing-search')");
        await evaluate("[...document.querySelectorAll('nav[aria-label=\"Páginas de cobros\"] button')].find(b=>b.innerText.includes('Siguiente')).click()");
        await waitFor("document.body.innerText.includes('Página 2 de 2')");
        await evaluate("(() => {const e=document.querySelector('#billing-search');e.value='QA-14';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("document.body.innerText.includes('QA-14') && !document.querySelector('tbody')?.innerText.includes('QA-13')");
        await shot('cobros-'+name);
        for(const route of ['commerce','apps/ecommerce']){
          await send('Page.navigate',{url:origin+'/'+route});
          await waitFor("!!document.querySelector('.ecommerce-overview-page') && document.body.innerText.includes('Tienda QA')");
          await shot((route==='commerce'?'comercio':'aplicaciones')+'-'+name);
          await evaluate("document.querySelector('[aria-label=\"Actualizar información\"]').click()");
          await waitFor("document.body.innerText.includes('Tienda QA')");
        }
        results.push({role:name,profile:true,validation:true,save:true,billingSearch:true,billingPages:true,commerceRefresh:true});
      }
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (productImportRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fixture=join(profile,'productos-qa.csv');await writeFile(fixture,'name,sku\nProducto QA,SKU-QA\n');
    await send('DOM.enable');await send('Page.navigate',{url:origin+'/products/import'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaImportRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/products/import'});
      await waitFor(`window.__qaImportRole===${JSON.stringify(name)} && !!document.querySelector('#fileInput')`);
      const doc=await send('DOM.getDocument');const node=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#fileInput'});
      await send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[fixture]});
      const submit=()=>evaluate("document.querySelector('app-product-import button').click()");
      await waitFor("!!document.querySelector('#fileInput').files.length");await submit();
      await waitFor("document.body.innerText.includes('Fila QA inválida')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('importar-productos-'+name,width,send,evaluate);
      }
      await submit();await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("document.querySelector('app-product-import button').disabled===true && document.body.innerText.includes('1 filas procesadas')");
      results.push({role:name,upload:true,error:true,retry:true,duplicateBlocked:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (productCreateSearchFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/products/create'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaProductCreate=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/products/create'});
      await waitFor(`window.__qaProductCreate===${JSON.stringify(name)} && !!document.querySelector('#product-category')`);
      await evaluate("document.querySelector('#product-category').closest('ng-select').querySelector('.ng-select-container').click()");
      await waitFor("!!document.querySelector('#product-category')");
      await evaluate("(() => {const e=document.querySelector('#product-category');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Categoría QA');e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Categoría QA'))");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('producto-crear-busqueda-'+name,width,send,evaluate);
      }
      await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Categoría QA')).click()");
      await waitFor("document.querySelector('ng-select .ng-value-label')?.innerText.includes('Categoría QA')");
      results.push({role:name,categorySearch:true,selection:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (lotRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/inventory/lots'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaLotRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/lots'});
      await waitFor(`window.__qaLotRole===${JSON.stringify(name)} && document.body.innerText.includes('Lote 01')`);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Lote 51')");
      await evaluate("(() => {const e=document.querySelector('#lot-search');e.value='Lote 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Lote 52') && !document.body.innerText.includes('Lote 51')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('lotes-'+name,width,send,evaluate);
      }
      const before=lotReads;
      await evaluate("[...document.querySelectorAll('app-inventory-lots button')].find(b=>b.textContent.includes('Actualizar')).click()");
      await wait(()=>lotReads>before,name+' actualización');
      results.push({role:name,search:true,pagination:true,refresh:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (userManagementFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/users'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaUserManagement=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const shot=async prefix=>{for(const width of [360,768,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel(prefix,width,send,evaluate);
    }};
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/users'});
      await waitFor(`window.__qaUserManagement===${JSON.stringify(name)} && !!document.querySelector('#user-search') && document.body.innerText.includes('Usuario QA 00')`);
      await evaluate("[...document.querySelectorAll('nav button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Usuario QA 25')");
      await evaluate("(() => {const e=document.querySelector('#user-search');e.value='Usuario QA 26';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('Usuario QA 26') && !document.body.innerText.includes('Usuario QA 25')");
      await shot('usuarios-lista-'+name);
      await evaluate("document.querySelector('[aria-label=\"Editar usuario\"]').click()");
      await waitFor("document.querySelector('#panel-user-form-full_name')?.value==='Usuario QA 26'");
      await shot('usuarios-editar-'+name);
      await evaluate("(() => {const e=document.querySelector('#panel-user-form-full_name');e.value='Cambio QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await cancel();await waitFor("!!document.querySelector('.swal2-cancel')");await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-popup')");await cancel();await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("location.pathname==='/users'");
      await send('Page.navigate',{url:origin+'/users/new'});await waitFor("!!document.querySelector('#panel-user-form-full_name')");
      await shot('usuarios-crear-'+name);
      results.push({role:name,search:true,pagination:true,edit:true,create:true,guard:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (crmRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/crm'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaCrmRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/crm'});
      await waitFor(`window.__qaCrmRole===${JSON.stringify(name)} && !!document.querySelector('#crm-search')`);
      await evaluate("[...document.querySelectorAll('nav button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Oportunidad QA 26')");
      await evaluate("(() => {const e=document.querySelector('#crm-search');e.value='Oportunidad QA 26';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('Oportunidad QA 26') && !document.body.innerText.includes('Oportunidad QA 25')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('crm-'+name,width,send,evaluate);
      }
      await evaluate("(() => {const e=document.querySelector('[aria-label=\"Etapa de Oportunidad QA 26\"]');e.value='QUALIFIED';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await waitFor("!![...document.querySelectorAll('select')].find(e=>e.getAttribute('aria-label')==='Etapa de Oportunidad QA 26' && e.value==='QUALIFIED')");
      await evaluate("(() => {const e=document.querySelector('#lead-name');e.value='Oportunidad nueva '+"+JSON.stringify(name)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Agregar').click()");
      await waitFor("document.querySelector('#lead-name')?.value===''");
      results.push({role:name,search:true,pagination:true,move:true,create:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (roleManagementFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/users/roles'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaRoleManagement=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/users/roles'});
      await waitFor(`window.__qaRoleManagement===${JSON.stringify(name)} && !!document.querySelector('#role-search')`);
      await evaluate("[...document.querySelectorAll('nav button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Página 2')");
      await evaluate("(() => {const e=document.querySelector('#role-search');e.value='Rol QA 11';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("!!document.querySelector('[aria-label=\"Editar rol Rol QA 11\"]')");
      await evaluate("document.querySelector('[aria-label=\"Editar rol Rol QA 11\"]').click()");
      await waitFor("document.querySelector('#panel-role-management-name')?.value==='Rol QA 11'");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('roles-permisos-'+name,width,send,evaluate);
      }
      await evaluate("document.querySelector('app-role-management form').requestSubmit()");
      await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("!document.querySelector('.swal2-popup')");
      results.push({role:name,search:true,pagination:true,edit:true,save:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (categoryRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/categories'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaCategoryRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const shot=async prefix=>{for(const width of [360,768,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel(prefix,width,send,evaluate);
    }};
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name),manage=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/categories'});
      await waitFor(`window.__qaCategoryRole===${JSON.stringify(name)} && document.body.innerText.includes('Ágil QA 01')`);
      assert.equal(await evaluate("!!document.querySelector('a[href*=\"/categories/create\"]')"),manage);
      await evaluate("(() => {const e=document.querySelector('#category-search');e.value='Ágil QA 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Ágil QA 52')");
      await shot('categorias-'+name);
      if(manage){
        await send('Page.navigate',{url:origin+'/categories/create'});await waitFor("!!document.querySelector('#panel-category-form-name')");
        await shot('categoria-crear-'+name);
        await send('Page.navigate',{url:origin+'/categories/edit/category-0'});await waitFor("document.querySelector('#panel-category-form-name')?.value==='Ágil QA 01'");
        await shot('categoria-editar-'+name);
      }
      results.push({role:name,manage,search:true,actions:true,forms:manage,noSearch:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (clientSearchRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/clients/view/client-qa'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaClientSearchRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/clients/view/client-qa'});
      await waitFor(`window.__qaClientSearchRole===${JSON.stringify(name)} && !!document.querySelector('#client-tab-sales')`);
      await evaluate("document.querySelector('#client-tab-sales').click()");
      await waitFor("!!document.querySelector('#client-sales-search') && !!document.querySelector('app-panel-pagination')");
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Página 2')");
      await evaluate("(() => {const e=document.querySelector('#client-sales-search');e.value='pedido-045';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('Página 1 de 1') && document.querySelector('#client-sales-search')?.value==='pedido-045'");
      assert.ok(clientSearchQueries.includes('pedido-045'));
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('cliente-pedidos-'+name,width,send,evaluate);
      }
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Limpiar').click()");
      await waitFor("document.body.innerText.includes('Página 1 de 3') && document.querySelector('#client-sales-search')?.value===''");
      results.push({role:name,search:true,pagination:true,clear:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (productEditRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/products/edit/product-qa'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaProductRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/products/edit/product-qa'});
      await waitFor(`window.__qaProductRole===${JSON.stringify(name)} && !!document.querySelector('#product-tab-suppliers') && !document.querySelector('.spinner-border')`);
      await evaluate("document.querySelector('#product-tab-suppliers').click()");
      await waitFor("!!document.querySelector('#supplier-search')");
      await evaluate("(() => {const e=document.querySelector('#supplier-search');e.value='remoto';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Proveedor remoto QA')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('producto-editar-'+name,width,send,evaluate);
      }
      await evaluate("document.querySelector('#product-tab-variants').click()");
      await waitFor("document.body.innerText.includes('Talla S') || !!document.querySelector('#product-panel-variants')");
      await evaluate("document.querySelector('#product-tab-inventory').click()");
      await waitFor("!!document.querySelector('#product-panel-inventory')");
      results.push({role:name,supplierSearch:true,variants:true,inventory:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (manufacturingRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/manufacturing'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaManufacturingRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/manufacturing'});
      await waitFor(`window.__qaManufacturingRole===${JSON.stringify(name)} && !!document.querySelector('#manufacturing-search') && document.body.innerText.includes('Producto QA')`);
      await evaluate("[...document.querySelectorAll('nav button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Página 2')");
      await evaluate("(() => {const e=document.querySelector('#manufacturing-search');e.value='orden-qa-26';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('Página 1') && [...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Confirmar')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('produccion-'+name,width,send,evaluate);
      }
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Confirmar').click()");
      await waitFor("document.body.innerText.includes('Completar')");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Completar').click()");
      await waitFor("document.body.innerText.includes('Completada')");
      await evaluate("(() => {for(const [id,value] of [['manufacturing-bom','bom-qa'],['manufacturing-branch','branch-qa']]){const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change',{bubbles:true}));}})()");
      await waitFor("!!document.querySelector('#manufacturing-warehouse option[value=\"warehouse-qa\"]')");
      await evaluate("(() => {const e=document.querySelector('#manufacturing-warehouse');e.value='warehouse-qa';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Crear orden').click()");
      await waitFor("!!document.querySelector('.swal2-popup')");
      results.push({role:name,search:true,pagination:true,confirm:true,complete:true,create:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (purchaseFormRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/purchasing/orders/add'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPurchaseRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS']){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/orders/add'});
      await waitFor(`window.__qaPurchaseRole===${JSON.stringify(name)} && !!document.querySelector('#purchaseBranch')`);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar Producto')).click()");
      await waitFor("!!document.querySelector('#purchaseProduct0')");
      await evaluate("document.querySelector('#purchaseProduct0').closest('ng-select').querySelector('.ng-select-container').click()");
      await waitFor("!!document.querySelector('#purchaseProduct0')");
      await evaluate("(() => {const e=document.querySelector('#purchaseProduct0');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'SKU-REMOTO');e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Producto remoto QA'))");
      await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Producto remoto QA')).click()");
      await waitFor("document.body.innerText.includes('SKU-REMOTO')");
      for(const width of [360,768,1440]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('compra-form-'+name,width,send,evaluate);
      }
      const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await cancel();await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()");await waitFor("!document.querySelector('.swal2-popup') && !!document.querySelector('#purchaseProduct0')");
      await cancel();await waitFor("!!document.querySelector('.swal2-confirm')");await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("location.pathname==='/purchasing/orders'");
      results.push({role:name,search:true,form:true,guard:true,stay:true,discard:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (integrationRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/integrations'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaIntegrationRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const shot=async name=>{for(const width of [360,768,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel(name,width,send,evaluate);
    }};
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA']) for(const [key,path] of [
      ['integraciones','/integrations'],['conexiones','/apps/installed/eleganthome/connections']]){
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor(`window.__qaIntegrationRole===${JSON.stringify(name)} && !!document.querySelector('#source-search')`);
      const close=async()=>{await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cerrar').click()");
        await sleep(250);if(await evaluate("!!document.querySelector('.swal2-confirm')")) await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("!document.querySelector('#integration-tab-connection')");};
      if(await evaluate("!!document.querySelector('#integration-tab-connection')")) await close();
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Siguiente').click()");
      await waitFor("document.body.innerText.includes('Conexión QA 12')");
      await evaluate("(() => {const e=document.querySelector('#source-search');e.value='Conexión QA 14';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Conexión QA 14') && !document.body.innerText.includes('Conexión QA 12')");
      await shot(key+'-lista-'+name);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Editar').click()");
      await waitFor("!!document.querySelector('#integration-tab-connection')");
      await evaluate("document.querySelector('#integration-tab-catalog').click()");
      await waitFor("document.querySelector('#integration-tab-catalog').getAttribute('aria-selected')==='true'");
      await evaluate("document.querySelector('#integration-tab-inventory').click()");
      await waitFor("document.querySelector('#integration-tab-inventory').getAttribute('aria-selected')==='true'");
      await shot(key+'-pestanas-'+name);await close();
      results.push({path:key,role:name,search:true,pagination:true,tabs:true,edit:true,close:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (priceListsRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/purchasing/pricelists'});await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPriceRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const shot=async name=>{for(const width of [360,768,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel(name,width,send,evaluate);
    }};
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS','SIN_PERMISOS']){
      const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/pricelists'});
      if(!allowed){await waitFor(`window.__qaPriceRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);results.push({role:name,allowed});continue;}
      await waitFor(`window.__qaPriceRole===${JSON.stringify(name)} && !!document.querySelector('#price-list-search') && document.body.innerText.includes('Lista QA 00')`);
      await evaluate("[...document.querySelectorAll('nav button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Lista QA 25')");
      await evaluate("(() => {const e=document.querySelector('#price-list-search');e.value='Lista QA 51';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('Lista QA 51') && !document.body.innerText.includes('Lista QA 25')");
      await shot('listas-'+name);
      await evaluate("document.querySelector('a[aria-label=\"Editar Lista QA 51\"]').click()");
      await waitFor("document.querySelector('#panel-pricelist-form-name')?.value==='Lista QA'");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar excepción')).click()");
      await waitFor("!!document.querySelector('ng-select .ng-select-container')");
      await evaluate("document.querySelector('ng-select .ng-select-container').click()");
      await waitFor("!!document.querySelector('ng-select .ng-input input')");
      await evaluate("(() => {const e=document.querySelector('ng-select .ng-input input');e.value='SKU-QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Producto QA'))");
      await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Producto QA')).click()");
      await shot('editar-'+name);
      const dirty=()=>evaluate("(() => {const e=document.querySelector('#panel-pricelist-form-name');e.value='Cambio QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await dirty();await cancel();await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()");await waitFor("!document.querySelector('.swal2-popup')");
      await cancel();await waitFor("!!document.querySelector('.swal2-confirm')");await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("location.pathname==='/purchasing/pricelists'");
      await send('Page.navigate',{url:origin+'/purchasing/pricelists/add'});
      await waitFor("!!document.querySelector('#panel-pricelist-form-name') && location.pathname.endsWith('/add')");
      await shot('crear-'+name);await dirty();await cancel();await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("location.pathname==='/purchasing/pricelists'");
      results.push({role:name,allowed,search:true,pagination:true,edit:true,create:true,guard:true,productSearch:true,noSearch:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (reportsRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/reports'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaReportsRole=role.name;window.__downloads=[];
      const click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.href.startsWith('blob:'))window.__downloads.push(this.download);else click.call(this);};
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.view_reports);
      reportQueries=[];
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/reports'});
      if (!allowed) {await waitFor(`window.__qaReportsRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed});continue;}
      await waitFor(`window.__qaReportsRole===${JSON.stringify(name)} && !!document.querySelector('app-reports .nav-link') && !document.querySelector('app-reports .spinner-border')`);
      await evaluate("document.querySelector('app-reports details summary').click()");
      await evaluate("(() => {const e=document.querySelector('[aria-label=Periodo]');e.value='7';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await waitFor("!document.querySelector('app-reports .spinner-border') && document.querySelector('[aria-label=Periodo]')?.value==='7'");
      assert.ok(reportQueries.some(q=>q.params.days==='7'));
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('reportes-'+name,width,send,evaluate);
      }
      for (const tab of ['Finanzas','Inventario y Rotación','Cierre Diario','Operación POS','Resumen General']) {
        await evaluate(`[...document.querySelectorAll('app-reports .nav-link')].find(b=>b.innerText.includes(${JSON.stringify(tab)})).click()`);
      }
      await evaluate("[...document.querySelectorAll('app-reports button')].find(b=>b.innerText.includes('Exportar'))?.click()");
      assert.ok(await evaluate('window.__downloads.length')>0);
      results.push({role:name,allowed,filters:true,tabs:true,export:true,noSearch:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (auditRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/audit'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaAuditRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.view_reports);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/audit'});
      if (!allowed) {await waitFor(`window.__qaAuditRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed});continue;}
      await waitFor(`window.__qaAuditRole===${JSON.stringify(name)} && document.querySelector('app-audit-list')?.innerText.includes('REF-QA-00')`);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.querySelector('app-audit-list')?.innerText.includes('REF-QA-50')");
      await evaluate("(() => {const e=document.querySelector('#audit-search');e.value='REF-QA-51';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await evaluate("[...document.querySelectorAll('app-audit-list button')].find(b=>b.innerText.includes('Filtrar')).click()");
      await waitFor("document.querySelector('app-audit-list')?.innerText.includes('REF-QA-51') && !document.querySelector('app-audit-list')?.innerText.includes('REF-QA-50')");
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('auditoria-'+name,width,send,evaluate);
      }
      await evaluate("[...document.querySelectorAll('app-audit-list button')].find(b=>b.innerText.includes('Limpiar')).click()");
      await waitFor("document.querySelector('app-audit-list')?.innerText.includes('REF-QA-00')");
      results.push({role:name,allowed,search:true,pagination:true,clear:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (purchaseRequestsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const select=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const button=text=>evaluate(`[...document.querySelectorAll('app-purchase-requests button')].find(b=>b.innerText.trim()===${JSON.stringify(text)} && b.offsetWidth).click()`);
    await send('Page.navigate',{url:origin+'/purchasing/requests'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaRequestRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','INVENTARIO_COMPRAS','LOGISTICA','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.manage_inventory);
      purchaseRequests=Array.from({length:52},(_,i)=>({id:'request-'+String(i).padStart(2,'0'),branch_id:'branch-qa',
        status:'DRAFT',priority:'NORMAL',notes:'Solicitud QA '+i,created_at:'2026-01-01T12:00:00Z',
        items:[{id:'line-'+i,product_id:'product-qa',quantity:1,product:{id:'product-qa',name:'Café QA'}}],quotes:[]}));
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/requests'});
      if (!allowed) {await waitFor(`window.__qaRequestRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed});continue;}
      await waitFor(`window.__qaRequestRole===${JSON.stringify(name)} && !!document.querySelector('app-panel-pagination')`);
      await button('Siguiente');await waitFor("document.querySelector('app-purchase-requests')?.innerText.includes('Solicitud QA 25')");
      await fill('#request-search','Solicitud QA 51');await waitFor("document.querySelector('app-purchase-requests')?.innerText.includes('Solicitud QA 51') && !document.querySelector('app-panel-pagination')");
      await button('Nueva solicitud');await waitFor("!!document.querySelector('#request-product-search')");
      await select('[aria-label=\"Sucursal\"]','branch-qa');await select('[aria-label=\"Producto de línea 1\"]','product-qa');
      await fill('[aria-label=\"Notas\"]','Solicitud nueva QA');
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('solicitud-compra-'+name,width,send,evaluate);
      }
      await button('Guardar solicitud');await waitFor("document.querySelector('.swal2-title')?.textContent==='Solicitud creada'");
      await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("!document.querySelector('.swal2-popup')");
      await fill('#request-search','Solicitud nueva QA');await waitFor("document.querySelector('app-purchase-requests')?.innerText.includes('Solicitud nueva QA')");
      for (const action of ['Enviar','Aprobar']) {
        await button(action);await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("!document.querySelector('.swal2-popup')");
      }
      await button('Cotizar');await waitFor("!!document.querySelector('[aria-label=\"Proveedor de cotización\"]')");
      await select('[aria-label=\"Proveedor de cotización\"]','supplier-qa');
      await button('Guardar cotización');await waitFor("document.querySelector('.swal2-title')?.textContent==='Cotización registrada'");
      await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("!document.querySelector('.swal2-popup')");
      await button('Elegir');await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");await waitFor("document.querySelector('.swal2-title')?.textContent==='Orden creada'");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      results.push({role:name,allowed,search:true,pagination:true,create:true,status:true,quote:true,accept:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (historyRolesFlow || movementRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const path=historyRolesFlow?'/inventory/history/product-qa?branchId=branch-qa':'/inventory/movement';
    await send('Page.navigate',{url:origin+path});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaInventoryRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), allowed=!!(role.permissions.all ||
        (historyRolesFlow?role.permissions.view_inventory:role.permissions.manage_inventory));
      movementWrites.length=0;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+path});
      if (!allowed) {await waitFor(`window.__qaInventoryRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed});continue;}
      if (historyRolesFlow) {
        await waitFor(`window.__qaInventoryRole===${JSON.stringify(name)} && document.body.innerText.includes('REF-QA-01')`);
        await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
        await waitFor("document.body.innerText.includes('REF-QA-26')");
        await evaluate("(() => {const e=document.querySelector('#movementType');e.value='OUT';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
        await waitFor("document.body.innerText.includes('REF-QA-02') && document.body.innerText.includes('Salida')");
      } else {
        await waitFor(`window.__qaInventoryRole===${JSON.stringify(name)} && !!document.querySelector('#movement-product')`);
        await evaluate("document.querySelector('ng-select:has(#movement-product) .ng-select-container').click()");
        await evaluate("(() => {const e=document.querySelector('#movement-product');e.focus();e.value='Café';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("document.body.innerText.includes('Café QA')");
        await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Café QA')).click()");
        await evaluate("(() => {const e=document.querySelector('#panel-inventory-movement-type');e.value='ADJ';e.dispatchEvent(new Event('change',{bubbles:true}));const q=document.querySelector('#movement-quantity');q.value='-2';q.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("!document.querySelector('button[type=submit]').disabled");
        await evaluate("[...document.querySelectorAll('form button')].find(b=>b.innerText.trim()==='Cancelar').click()");
        await waitFor("!!document.querySelector('.swal2-cancel')");await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#movement-quantity')?.value==='-2'");
      }
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel((historyRolesFlow?'historial':'movimiento')+'-'+name,width,send,evaluate);
      }
      if (movementRolesFlow) {
        await evaluate("document.querySelector('form').requestSubmit()");
        await waitFor("document.querySelector('.swal2-title')?.textContent==='Error'");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#movement-quantity')?.value==='-2'");
        await evaluate("document.querySelector('form').requestSubmit()");await waitFor("location.pathname==='/inventory'");
        assert.equal(movementWrites.length,2);
      }
      results.push({role:name,allowed,filter:historyRolesFlow,pagination:historyRolesFlow,retry:movementRolesFlow,discard:movementRolesFlow});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (shippingLogisticsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fill=(selector,v)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const button=text=>evaluate(`[...document.querySelectorAll('app-ecommerce-logistics button, ngb-modal-window button')].find(b=>b.innerText.includes(${JSON.stringify(text)}) && b.offsetWidth).click()`);
    await send('Page.navigate',{url:origin+'/commerce/logistics'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaShippingRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const path of ['/commerce/logistics','/apps/ecommerce/logistics']) {
      for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','REPORTES','SIN_PERMISOS']) {
        const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.manage_storefront ||
          role.permissions.manage_company);
        shippingConfig={destinations:Array.from({length:52},(_,i)=>({id:'dest-'+i,country_code:'CO',state_name:'Departamento QA '+String(i).padStart(2,'0'),
          destination_type:'department',is_active:true})),methods:[{id:'method-qa',name:'Método QA',code:'qa',method_type:'delivery',is_enabled:true}],
          rules:[{id:'rule-qa',name:'Regla QA',method_id:'method-qa',priority:1,destination_type:'global',charge_type:'flat',amount:1,is_active:true}]};
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
        await send('Page.navigate',{url:origin+path});
        if (!allowed) {await waitFor(`window.__qaShippingRole===${JSON.stringify(name)} && ['/access-denied','/apps/store'].includes(location.pathname)`);
          results.push({path,role:name,allowed});continue;}
        await waitFor(`window.__qaShippingRole===${JSON.stringify(name)} && !!document.querySelector('#shipping-config-search')`);
        await evaluate("document.querySelector('app-ecommerce-logistics app-panel-pagination button:last-child').click()");
        await waitFor("document.querySelector('app-ecommerce-logistics')?.innerText.includes('Departamento QA 51')");
        await fill('#shipping-config-search','Departamento QA 51');
        await waitFor("document.querySelector('app-ecommerce-logistics')?.innerText.includes('Departamento QA 51') && !document.querySelector('app-panel-pagination')");
        const prefix=path.startsWith('/commerce')?'comercio':'aplicaciones';
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel(prefix+'-envios-'+name,width,send,evaluate);
        }
        await button('Nuevo destino');await waitFor("!!document.querySelector('#shippingDestinationStateName')");
        await fill('#shippingDestinationStateName','Destino nuevo QA');
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel(prefix+'-envios-dialogo-'+name,width,send,evaluate);
        }
        await button('Crear destino');await waitFor("!document.querySelector('ngb-modal-window') && !document.querySelector('.swal2-popup')");
        await fill('#shipping-config-search','Destino nuevo QA');
        await waitFor("document.querySelector('app-ecommerce-logistics')?.innerText.includes('Destino nuevo QA')");
        await button('Métodos de envío');await button('Nuevo método');
        await waitFor("!!document.querySelector('#shippingMethodName')");
        await fill('#shippingMethodName','Método nuevo QA');await fill('#shippingMethodCode','nuevo');
        await button('Crear método');await waitFor("!document.querySelector('ngb-modal-window') && !document.querySelector('.swal2-popup')");
        await button('Reglas de tarifa');await button('Nueva regla');
        await waitFor("!!document.querySelector('#shippingRuleName')");await fill('#shippingRuleName','Regla nueva QA');
        await button('Crear regla');await waitFor("!document.querySelector('ngb-modal-window') && !document.querySelector('.swal2-popup')");
        await waitFor("document.querySelector('app-ecommerce-logistics')?.innerText.includes('Regla nueva QA')");
        assert.equal(shippingConfig.destinations.length,53);assert.equal(shippingConfig.methods.length,2);assert.equal(shippingConfig.rules.length,2);
        results.push({path,role:name,allowed,search:true,pagination:true,tabs:true,create:true});
      }
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (logisticsBoardFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fill=v=>evaluate(`(() => {const e=document.querySelector('#logistics-board-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/logistics/board'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaBoardRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const path of ['/logistics/board','/inventory/logistics-board']) {
      for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
        const role=matrix.roles.find(r=>r.name===name),manage=!!(role.permissions.all || role.permissions.manage_sales);
        const allowed=!!((role.permissions.all || role.permissions.view_sales) &&
          (path.startsWith('/logistics') || role.permissions.all || role.permissions.view_inventory));
        boardRows=Array.from({length:28},(_,i)=>({id:'sale-'+i,short_id:'QA-'+i,client_name:'Cliente QA '+String(i).padStart(2,'0'),
          branch_name:'Sucursal QA',warehouse_name:'Bodega QA',total:100,item_count:2,age_hours:0,status:'CONFIRMED'}));
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
        await send('Page.navigate',{url:origin+path});
        if (!allowed) {await waitFor(`window.__qaBoardRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
          if (path==='/inventory/logistics-board' && name==='INVENTARIO_COMPRAS') {
            for (const width of [360,768,1440]) {
              await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
              await capturePanel('inventario-tablero-denegado-'+name,width,send,evaluate);
            }
          }
          results.push({path,role:name,allowed});continue;}
        await waitFor(`window.__qaBoardRole===${JSON.stringify(name)} && !!document.querySelector('#logistics-board-search') &&
          document.querySelector('app-logistics-board')?.innerText.includes('Cargar más')`);
        await evaluate("[...document.querySelectorAll('app-logistics-board button')].find(b=>b.innerText.includes('Cargar más')).click()");
        await waitFor("document.querySelector('app-logistics-board')?.innerText.includes('Cliente QA 27')");
        await fill('Cliente QA 27');
        await waitFor("document.querySelector('app-logistics-board')?.innerText.includes('Cliente QA 27') && !document.querySelector('app-logistics-board')?.innerText.includes('Cliente QA 26')");
        assert.equal(await evaluate("!![...document.querySelectorAll('app-logistics-board button')].find(b=>b.innerText.includes('Iniciar Picking'))"),manage);
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel((path.startsWith('/logistics')?'logistica':'inventario')+'-tablero-'+name,width,send,evaluate);
        }
        if (manage) {
          const move=" [...document.querySelectorAll('app-logistics-board button')].find(b=>b.innerText.includes('Iniciar Picking')).click()";
          await evaluate(move);await waitFor("!!document.querySelector('.swal2-cancel')");
          await evaluate("document.querySelector('.swal2-cancel').click()");await waitFor("!document.querySelector('.swal2-popup')");
          await evaluate(move);await waitFor("!!document.querySelector('.swal2-confirm')");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("document.querySelector('app-logistics-board')?.innerText.includes('En Picking')");
          assert.equal(boardRows.filter(r=>r.status==='PICKING').length,1);
        }
        results.push({path,role:name,allowed,manage,search:true,pagination:true,move:manage,cancel:manage});
      }
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (packageTypesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fill=(selector,v)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const button=(selector,text)=>evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.innerText.includes(${JSON.stringify(text)}) && b.offsetWidth).click()`);
    await send('Page.navigate',{url:origin+'/logistics/package-types'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPackageRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name),allowed=!!(role.permissions.all || role.permissions.manage_sales);
      packageTypes=Array.from({length:52},(_,i)=>({id:'type-'+i,name:'Caja QA '+String(i).padStart(2,'0'),width:20,height:20,length:30,max_weight:10}));
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/logistics/package-types'});
      if (!allowed) { await waitFor(`window.__qaPackageRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed});continue; }
      await waitFor(`window.__qaPackageRole===${JSON.stringify(name)} && !!document.querySelector('app-panel-pagination')`);
      await button('app-panel-pagination button','Siguiente');
      await waitFor("document.querySelector('app-package-types')?.innerText.includes('Caja QA 51')");
      await fill('#package-type-search','Caja QA 51');
      await waitFor("document.querySelector('app-package-types')?.innerText.includes('Caja QA 51') && !document.querySelector('app-panel-pagination')");
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('empaques-'+name,width,send,evaluate);
      }
      await button('app-package-types button','Nuevo Tipo');
      await waitFor("!!document.querySelector('#package-type-name')");
      await button('ngb-modal-window button','Crear');
      await waitFor("document.querySelector('ngb-modal-window')?.innerText.includes('El nombre es requerido')");
      await fill('#package-type-name','Caja nueva QA');
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('empaques-dialogo-'+name,width,send,evaluate);
      }
      await button('ngb-modal-window button','Crear'); await waitFor("!document.querySelector('ngb-modal-window')");
      await fill('#package-type-search','Caja nueva QA');
      await waitFor("document.querySelector('app-package-types')?.innerText.includes('Caja nueva QA')");
      await evaluate("document.querySelector('app-package-types button[title=Editar]').click()");
      await waitFor("!!document.querySelector('#package-type-name')");
      await fill('#package-type-name','Caja editada QA');
      await button('ngb-modal-window button','Guardar');await waitFor("!document.querySelector('ngb-modal-window')");
      await fill('#package-type-search','Caja editada QA');
      await waitFor("document.querySelector('app-package-types')?.innerText.includes('Caja editada QA')");
      await evaluate("document.querySelector('app-package-types button[title=Eliminar]').click()");
      await waitFor("!!document.querySelector('.swal2-cancel')");await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-popup')");
      results.push({role:name,allowed,search:true,pagination:true,create:true,edit:true,validation:true,deleteCancel:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (pickingPrintFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/logistics/picking/print/sale-qa'});await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPrintRole=role.name;window.__printed=0;
      window.print=()=>window.__printed++;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const path of ['/logistics/picking/print/sale-qa','/inventory/picking/print/sale-qa']) {
      for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
        const role=matrix.roles.find(r=>r.name===name),allowed=!!((role.permissions.all || role.permissions.manage_sales) &&
          (path.startsWith('/logistics') || role.permissions.all || role.permissions.view_inventory));
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
        await send('Page.navigate',{url:origin+path});
        if (!allowed) {await waitFor(`window.__qaPrintRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
          results.push({path,role:name,allowed});continue;}
        await waitFor(`window.__qaPrintRole===${JSON.stringify(name)} && document.querySelector('app-picking-print')?.innerText.includes('Pasillo QA')`);
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel((path.startsWith('/logistics')?'logistica':'inventario')+'-impresion-'+name,width,send,evaluate);
        }
        await evaluate("[...document.querySelectorAll('app-picking-print button')].find(b=>b.innerText.includes('Imprimir')).click()");
        assert.equal(await evaluate('window.__printed'),1);
        results.push({path,role:name,allowed,print:true,noSearch:true});
      }
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (pickingListFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const fill=v=>evaluate(`(() => {const e=document.querySelector('#picking-task-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/logistics/picking'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaPickingListRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const path of ['/logistics/picking','/inventory/picking']) {
      for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
        const role=matrix.roles.find(r=>r.name===name), allowed=!!((role.permissions.all || role.permissions.manage_sales) &&
          (path.startsWith('/logistics') || role.permissions.all || role.permissions.view_inventory));
        fulfillmentTasks=Array.from({length:52},(_,i)=>({id:'task-'+i,sale_id:'sale-'+i,status:i===0?'OPEN':'IN_PROGRESS',
          warehouse_name:'Bodega QA',created_at:'2026-01-01T12:00:00Z',
          sale:{id:'sale-'+i,client_name:'Cliente QA '+String(i).padStart(2,'0'),item_count:2}}));
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
        await send('Page.navigate',{url:origin+path});
        if (!allowed) { await waitFor(`window.__qaPickingListRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
          results.push({path,role:name,allowed}); continue; }
        await waitFor(`window.__qaPickingListRole===${JSON.stringify(name)} && !!document.querySelector('app-panel-pagination')`);
        await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
        await waitFor("document.querySelector('app-picking-list')?.innerText.includes('Cliente QA 51')");
        await fill('Cliente QA 51');
        await waitFor("document.querySelector('app-picking-list')?.innerText.includes('Cliente QA 51') && !document.querySelector('app-panel-pagination')");
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel((path.startsWith('/logistics')?'logistica':'inventario')+'-preparacion-'+name,width,send,evaluate);
        }
        await fill('Cliente QA 00');
        await waitFor("document.querySelector('app-picking-list')?.innerText.includes('Cliente QA 00') && !document.querySelector('app-picking-list')?.innerText.includes('Cliente QA 51')");
        const action=text=>evaluate(`[...document.querySelectorAll('app-picking-list button')].find(b=>b.innerText.trim()===${JSON.stringify(text)} && b.offsetWidth).click()`);
        await action('Iniciar'); await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
        await action('Iniciar'); await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('app-picking-list')?.innerText.includes('Finalizar')");
        await evaluate("document.querySelector('.swal2-confirm')?.click()");
        await action('Finalizar'); await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('app-picking-list')?.innerText.includes('Sin coincidencias.')");
        await evaluate("document.querySelector('.swal2-confirm')?.click()");
        results.push({path,role:name,allowed,search:true,pagination:true,start:true,complete:true,cancel:true});
      }
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results},null,2));
  } else if (pickingFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const input=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/logistics/picking/sale-qa'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaPickingRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), allowed=!!(role.permissions.all || role.permissions.manage_sales);
      pickingWrites=0;
      pickingSale.items.forEach(item=>item.quantity_picked=0);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/logistics/picking/sale-qa'});
      if (!allowed) { await waitFor(`window.__qaPickingRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`); results.push({role:name,allowed}); continue; }
      await waitFor(`window.__qaPickingRole===${JSON.stringify(name)} && !!document.querySelector('#picking-search')`);
      await input('#picking-search','SKU-51');
      await waitFor("document.querySelector('app-picking')?.innerText.includes('Producto Ágil 52') && document.querySelectorAll('app-picking tbody tr').length===1");
      {
        await input('#picked-line-51','2');
        await waitFor("document.querySelector('app-picking')?.innerText.includes('Sin guardar')");
        await evaluate("document.querySelector('a[href=\"/dashboard/default\"]').click()");
        await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup') && location.pathname.includes('/logistics/picking/')");
        const save="[...document.querySelectorAll('app-picking button')].find(b=>b.innerText.includes('Guardar cantidad')).click()";
        await evaluate(save); await waitFor("document.querySelector('app-picking')?.innerText.includes('Cantidad rechazada QA')");
        await evaluate(save); await waitFor("document.querySelector('app-picking')?.innerText.includes('2 de 104 unidades preparadas')");
        assert.equal(pickingWrites,2);
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('preparacion-'+name,width,send,evaluate);
        }
      }
      results.push({role:name,allowed,search:true,saveRecovery:true,discardGuard:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,search:true,saveRecovery:true,discardGuard:true},null,2));
  } else if (packingFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/logistics/packing/sale-qa'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaPackingRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), allowed=!!(role.permissions.all || role.permissions.manage_sales);
      packingSale.status='PACKING'; packingPackages.length=0; packingWrites=0;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/logistics/packing/sale-qa'});
      if (!allowed) { await waitFor(`window.__qaPackingRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`); results.push({role:name,allowed}); continue; }
      await waitFor(`window.__qaPackingRole===${JSON.stringify(name)} && document.querySelector('app-packing')?.innerText.includes('0 de 2 unidades empacadas')`);
      assert.equal(await evaluate("[...document.querySelectorAll('app-packing button')].find(b=>b.innerText.includes('Finalizar y Despachar')).disabled"),true);
      {
        const type=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
          e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await type('#packing-pending-search','sin coincidencia');
        await waitFor("document.querySelector('app-packing')?.innerText.includes('Sin coincidencias.')");
        await type('#packing-pending-search','SKU-QA');
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('empaque-'+name,width,send,evaluate);
        }
        await evaluate("[...document.querySelectorAll('app-packing button')].find(b=>b.innerText.includes('Crear paquete')).click()");
        await waitFor("!!document.querySelector('#packing-package-type')");
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('empaque-dialogo-'+name,width,send,evaluate);
        }
        await type('#packing-item-search','sin coincidencia');
        await waitFor("document.querySelector('ngb-modal-window')?.innerText.includes('Sin coincidencias.')");
        await type('#packing-item-search','SKU-QA');
        await waitFor("!!document.querySelector('ngb-modal-window input[formcontrolname=quantity]')");
        await evaluate("(() => {const e=document.querySelector('#packing-package-type');e.value='type-qa';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
        const save="[...document.querySelectorAll('ngb-modal-window button')].find(b=>b.innerText.includes('Guardar paquete')).click()";
        await evaluate(save); await waitFor("document.querySelector('ngb-modal-window')?.innerText.includes('Respuesta de empaque simulada QA')");
        await evaluate(save); await waitFor("document.querySelector('ngb-modal-window')?.innerText.includes('Consulta los paquetes')");
        await evaluate("[...document.querySelectorAll('ngb-modal-window button')].find(b=>b.innerText.includes('Consultar paquetes')).click()");
        await waitFor("!document.querySelector('ngb-modal-window') && document.querySelector('app-packing')?.innerText.includes('2 de 2 unidades empacadas')");
        await evaluate("[...document.querySelectorAll('app-packing button')].find(b=>b.innerText.includes('Finalizar y Despachar')).click()");
        await waitFor("!!document.querySelector('.swal2-cancel')"); await evaluate("document.querySelector('.swal2-cancel').click()");
        assert.equal(packingWrites,2);
      }
      results.push({role:name,allowed,search:true,saveRecovery:true,reconciliation:true,dispatchCancel:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,progress:true,search:true,saveRecovery:true,reconciliation:true,dispatchCancel:true},null,2));
  } else if (categoryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/categories'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaCategoryRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      const allowed=!!(p.all || p.view_products), manage=!!(p.all || p.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/categories'});
      if (!allowed) { await waitFor(`window.__qaCategoryRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`); results.push({role:name,allowed,manage}); continue; }
      await waitFor(`window.__qaCategoryRole===${JSON.stringify(name)} && !!document.querySelector('#category-search')`);
      assert.equal(await evaluate("!!document.querySelector('app-panel-header a')"),manage);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')");
      await evaluate("(() => {const e=document.querySelector('#category-search');e.value='agil qa 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Ágil QA 52') && document.querySelectorAll('tbody tr').length===1");
      assert.equal(await evaluate("!![...document.querySelectorAll('[aria-label]')].find(b=>b.getAttribute('aria-label')==='Editar categoría Ágil QA 52')"),manage);
      if (name==='ADMINISTRADOR') {
        await evaluate("document.querySelector('app-panel-header a').click()");
        await waitFor("!!document.querySelector('#panel-category-form-name')");
        await evaluate("document.querySelector('#category-parent-search').click()");
        await waitFor("!!document.querySelector('.list-group button')");
        await evaluate("document.querySelector('.list-group button').click()");
        await waitFor("document.body.innerText.includes('Ágil QA 01')");
        await fill('#panel-category-form-name','Categoría nueva QA');
        await evaluate("document.querySelector('form button[type=submit]').click()");
        await waitFor("document.body.innerText.includes('Nombre rechazado QA')");
        if (await evaluate("!!document.querySelector('.swal2-confirm')")) {
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("!document.querySelector('.swal2-popup')");
        }
        await evaluate("document.querySelector('form button[type=submit]').click()");
        await waitFor("location.pathname==='/categories' && !!document.querySelector('#category-search')");
        await evaluate("(() => {const e=document.querySelector('#category-search');e.value='Categoría nueva QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("[...document.querySelectorAll('a[aria-label]')].some(a=>a.getAttribute('aria-label')==='Editar categoría Categoría nueva QA')");
        await evaluate("[...document.querySelectorAll('a[aria-label]')].find(a=>a.getAttribute('aria-label')==='Editar categoría Categoría nueva QA').click()");
        await waitFor("document.querySelector('#panel-category-form-name')?.value==='Categoría nueva QA' && document.body.innerText.includes('Ágil QA 01')");
        await fill('#panel-category-form-name','Categoría editada QA');
        await evaluate("[...document.querySelectorAll('form button')].find(b=>b.innerText.includes('Cancelar')).click()");
        await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await evaluate("document.querySelector('form button[type=submit]').click()");
        await waitFor("location.pathname==='/categories' && !!document.querySelector('#category-search')");
        await evaluate("(() => {const e=document.querySelector('#category-search');e.value='Categoría editada QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("[...document.querySelectorAll('button[aria-label]')].some(b=>b.getAttribute('aria-label')==='Eliminar categoría Categoría editada QA')");
        const remove="[...document.querySelectorAll('button[aria-label]')].find(b=>b.getAttribute('aria-label')==='Eliminar categoría Categoría editada QA').click()";
        await evaluate(remove); await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
        await evaluate(remove); await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("!document.body.innerText.includes('Categoría editada QA')");
        await evaluate("(() => {const e=document.querySelector('#category-search');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("document.body.innerText.includes('Ágil QA 01')");
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('categorias',width,send,evaluate);
        }
      }
      results.push({role:name,allowed,manage});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,search:true,pagination:true,parent:true,saveRecovery:true,edit:true,cancel:true,delete:true},null,2));
  } else if (referenceFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/brands'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaReferenceRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      for (const [path,prefix] of [['/brands','brand'],['/units-of-measure','uom']]) {
        await send('Page.navigate',{url:origin+path});
        const allowed=!!(p.all || p.view_products), manage=!!(p.all || p.manage_inventory);
        if (!allowed) { await waitFor(`window.__qaReferenceRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`); continue; }
        await waitFor(`window.__qaReferenceRole===${JSON.stringify(name)} && !!document.querySelector('#${prefix}-search')`);
        assert.equal(await evaluate("[...document.querySelectorAll('app-panel-header button')].some(b=>b.innerText.includes('Nueva'))"),manage);
        await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
        await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')");
        await evaluate(`(() => {const e=document.querySelector('#${prefix}-search');e.value='agil qa 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await waitFor("document.body.innerText.includes('Ágil QA 52') && !document.body.innerText.includes('Ágil QA 01') && document.querySelectorAll('tbody tr').length===1");
        if (manage && name==='ADMINISTRADOR') {
          await evaluate("[...document.querySelectorAll('app-panel-header button')].find(b=>b.innerText.includes('Nueva')).click()");
          await waitFor(`!!document.querySelector('#${prefix}-name')`);
          const fillName=value=>evaluate(`(() => {const e=document.querySelector('#${prefix}-name');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
          await fillName('Nueva QA');
          await evaluate("document.querySelector('form button[type=submit]').click()");
          await waitFor("document.querySelector('.swal2-title')?.textContent==='Error'");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("!document.querySelector('.swal2-popup')");
          await evaluate("document.querySelector('form button[type=submit]').click()");
          await waitFor("document.querySelector('.swal2-title')?.textContent==='Éxito'");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("document.body.innerText.includes('Nueva QA') && !document.querySelector('form')");
          await evaluate("[...document.querySelectorAll('button[aria-label^=\"Editar\"]')].find(b=>b.getBoundingClientRect().width).click()");
          await waitFor(`!!document.querySelector('#${prefix}-name')`);
          await fillName('Editada QA');
          await evaluate("document.querySelector('form button[type=submit]').click()");
          await waitFor("document.querySelector('.swal2-title')?.textContent==='Éxito'");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("document.body.innerText.includes('Editada QA') && !document.querySelector('form')");
          await evaluate("[...document.querySelectorAll('button[aria-label^=\"Eliminar\"]')].find(b=>b.getBoundingClientRect().width).click()");
          await waitFor("!!document.querySelector('.swal2-cancel')");
          await evaluate("document.querySelector('.swal2-cancel').click()");
          await waitFor("!document.querySelector('.swal2-popup')");
          for (const width of [360,768,1440]) {
            await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
            await capturePanel(prefix,width,send,evaluate);
          }
          await evaluate("[...document.querySelectorAll('button[aria-label^=\"Eliminar\"]')].find(b=>b.getBoundingClientRect().width).click()");
          await waitFor("!!document.querySelector('.swal2-confirm')");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("document.querySelector('.swal2-title')?.textContent==='Eliminada'");
          await evaluate("document.querySelector('.swal2-confirm').click()");
          await waitFor("!document.body.innerText.includes('Editada QA')");
        }
      }
      results.push({role:name,allowed:!!(p.all || p.view_products),manage:!!(p.all || p.manage_inventory)});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,search:true,pagination:true,saveRecovery:true,edit:true,cancelDelete:true},null,2));
  } else if (returnOperationsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/returns'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaReturnRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','SUPERVISOR','LOGISTICA','CAJA','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_sales);
      returnWrites=0; returnCreateWrites=0; returnRows.forEach(r=>r.status='PENDING');
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/returns/new'});
      if(manage) {
        await waitFor("!!document.querySelector('#return-sale-search') && window.__qaReturnRole==="+JSON.stringify(name));
        await evaluate("(() => {const e=document.querySelector('#return-sale-search');e.value='Venta QA';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()");
        await waitFor("!!document.querySelector('[data-sale-id]') && !document.body.innerText.includes('Buscando ventas')");
        await evaluate("document.querySelector('[data-sale-id=\"sale-qa-123\"]').click()");
        await waitFor("!!document.querySelector('#return-reason') && document.body.innerText.includes('Producto QA')");
        await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
        await evaluate("document.querySelector('.return-item-cards input[type=checkbox]').click(); const reason=document.querySelector('#return-reason');reason.value='Producto defectuoso';reason.dispatchEvent(new Event('change',{bubbles:true}));");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('devolucion-nueva-'+name,width,send,evaluate);
        }
        const create=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Crear Devolución')).click()");
        await create(); await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Error'"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Recuperar devolución'))");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Recuperar devolución')).click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Creada'");
        await evaluate("document.querySelector('.swal2-confirm').click()");
      } else {
        await waitFor("location.pathname==='/access-denied' && window.__qaReturnRole==="+JSON.stringify(name));
      }
      await send('Page.navigate',{url:origin+'/returns/view/return-052'});
      await waitFor("!!document.querySelector('app-return-view') && window.__qaReturnRole==="+JSON.stringify(name)+" && document.body.innerText.includes('Motivo Ágil 52')");
      assert.equal(await evaluate("!!document.querySelector('app-return-view input[type=search]')"),false);
      if(manage) {
        const approve=()=>evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.includes('Aprobar Devolución')).click()");
        await approve(); await waitFor("!!document.querySelector('.swal2-cancel')"); await evaluate("document.querySelector('.swal2-cancel').click()");
        await approve(); await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Error'"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await approve(); await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Aprobada'"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await send('Page.navigate',{url:origin+'/returns/view/return-051'});
        await waitFor("document.body.innerText.includes('Motivo Ágil 51') && !!document.querySelector('app-return-view button')");
        await evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.includes('Rechazar')).click()");
        await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("document.querySelector('.swal2-title')?.innerText==='Rechazada'"); await evaluate("document.querySelector('.swal2-confirm').click()");
        await send('Page.navigate',{url:origin+'/returns/view/return-052'});
        await waitFor("document.body.innerText.includes('Motivo Ágil 52') && !!document.querySelector('app-return-view')");
      } else assert.equal(await evaluate("[...document.querySelectorAll('app-return-view button')].some(b=>b.innerText.includes('Aprobar'))"),false);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('devolucion-detalle-'+name,width,send,evaluate);
      }
      returnRows[51].status='PENDING'; returnWrites=1;
      await send('Page.navigate',{url:origin+'/returns'});
      await waitFor("!!document.querySelector('#return-search') && document.body.innerText.includes('Motivo Ágil 01')");
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Motivo Ágil 51')");
      await evaluate("(() => {const e=document.querySelector('#return-search');e.value='motivo agil 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Motivo Ágil 52') && !document.body.innerText.includes('Motivo Ágil 01')");
      assert.equal(await evaluate("[...document.querySelectorAll('app-return-list button')].some(b=>b.innerText.trim()==='Aprobar')"),manage);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('devoluciones-lista-'+name,width,send,evaluate);
      }
      if(manage) {
        await evaluate("[...document.querySelectorAll('app-return-list button')].find(b=>b.innerText.trim()==='Aprobar' && b.getBoundingClientRect().width).click()");
        await waitFor("!!document.querySelector('.swal2-cancel')"); await evaluate("document.querySelector('.swal2-cancel').click()");
      }
      results.push({role:name,manage,create:manage,recovery:manage,approve:manage,reject:manage,detail:true,noSearch:true,sourceSearch:manage,listSearch:true,listPagination:true,listDialog:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (returnRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/returns'});
    await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaReturnRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      const allowed=!!(p.all || p.view_sales), manage=!!(p.all || p.manage_sales);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/returns/view/return-052'});
      if (!allowed) {
        await waitFor(`window.__qaReturnRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed}); continue;
      }
      await waitFor(`window.__qaReturnRole===${JSON.stringify(name)} && document.querySelector('app-return-view')?.innerText.includes('Motivo Ágil 52')`);
      assert.equal(await evaluate("[...document.querySelectorAll('app-return-view button')].some(b=>b.innerText.includes('Aprobar Devolución'))"),manage);
      if (name==='ADMINISTRADOR') {
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('devolucion-detalle',width,send,evaluate);
        }
      }
      await evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.trim()==='Volver').click()");
      await waitFor("location.pathname==='/returns' && !!document.querySelector('#return-search')");
      await evaluate("(() => {const e=document.querySelector('#return-search');e.value='motivo agil 52';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Motivo Ágil 52') && !document.body.innerText.includes('Motivo Ágil 01')");
      await evaluate("document.querySelector('a[href^=\"/returns/view\"]').click()");
      await waitFor("!!document.querySelector('app-return-view') && document.body.innerText.includes('Motivo Ágil 52')");
      await evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.trim()==='Volver').click()");
      await waitFor("location.pathname==='/returns' && document.querySelector('#return-search')?.value==='motivo agil 52' && document.body.innerText.includes('Motivo Ágil 52')");
      results.push({role:name,allowed,manage,search:true,returnFilter:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (returnFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:origin+'/returns'});
    await waitFor("!!document.querySelector('#return-search') && document.body.innerText.includes('Motivo Ágil 01')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('Motivo Ágil 52')");
    await evaluate("(() => {const e=document.querySelector('#return-search'); e.value='motivo agil 52'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Motivo Ágil 52') && !document.body.innerText.includes('Motivo Ágil 01')");
    await evaluate(`document.querySelector('a[href^="/returns/view"]').click()`);
    await waitFor("!!document.querySelector('app-return-view') && document.body.innerText.includes('Motivo Ágil 52')");
    await evaluate("[...document.querySelectorAll('app-return-view button')].find(b=>b.innerText.trim()==='Volver').click()");
    await waitFor("location.pathname==='/returns' && document.querySelector('#return-search')?.value==='motivo agil 52' && document.body.innerText.includes('Motivo Ágil 52')");
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('devoluciones',width,send,evaluate); }
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await evaluate("(() => {const e=document.querySelector('select[aria-label=\"Estado de devolución\"]'); e.value='PENDING'; e.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Motivo Ágil 52')");
    const approve=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Aprobar' && b.getBoundingClientRect().width).click()");
    await approve(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(returnWrites,0);
    await approve(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Error'");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await approve(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Aprobada'");
    assert.equal(returnWrites,2); assert.equal(returnRows[51].status,'APPROVED');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.body.innerText.includes('No hay coincidencias para esta búsqueda.')");
    await evaluate("(() => {const e=document.querySelector('#return-search'); e.value='motivo agil 51'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Motivo Ágil 51')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Rechazar' && b.getBoundingClientRect().width).click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Rechazada'");
    assert.equal(returnRows[50].status,'REJECTED');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:52,pagination:true,search:true,cancelled:true,
      failureAndRetry:true,approved:true,rejected:true},null,2));
  } else if (invoiceRoleFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/invoices'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen facturas');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaInvoiceRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS']) {
      const role=matrix.roles.find(r=>r.name===name); invoiceRoleName=name;
      const types=role.permissions.all || role.permissions.manage_company ? ['SALE','PURCHASE'] : [
        ...(role.permissions.manage_sales?['SALE']:[]),...(role.permissions.manage_inventory?['PURCHASE']:[])];
      invoiceRoleRows=types.flatMap(type=>['DRAFT','DRAFT','POSTED'].map((status,i)=>({
        id:type+'-'+i,number:'FAC-'+type+'-'+i,type,status,issue_date:'2026-12-22',total:10,amount_paid:0,items:[],payments:[]})));
      invoiceRoleRows.push(...Array.from({length:99},(_,i)=>({id:types[0]+'-extra-'+i,number:'FAC-'+types[0]+'-extra-'+i,
        type:types[0],status:'POSTED',issue_date:'2026-12-22',total:10,amount_paid:0,items:[],payments:[]})));
      invoicePaymentWrites=0;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/invoices'});
      await wait(()=>evaluate(`window.__qaInvoiceRole===${JSON.stringify(name)} && document.body.innerText.includes('FAC-') && !!document.querySelector('#invoice-search')`),name+' documentos');
      const type=types[0];
      const clickCard=(number,label)=>evaluate(`(() => {const card=[...document.querySelectorAll('.invoice-cards article')].find(e=>e.innerText.includes(${JSON.stringify(number)})); [...card.querySelectorAll('button')].find(b=>b.innerText.includes(${JSON.stringify(label)})).click();})()`);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Cargar más facturas')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('FAC-'+"+JSON.stringify(type)+"+'-extra-98')"),name+' página siguiente');
      await evaluate("(() => {const e=document.querySelector('#invoice-search');e.value='FAC-"+type+"-extra-98';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await wait(()=>evaluate("document.body.innerText.includes('FAC-"+type+"-extra-98') && !document.body.innerText.includes('FAC-"+type+"-0')"),name+' búsqueda');
      await evaluate("(() => {const e=document.querySelector('#invoice-search');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await wait(()=>evaluate("document.body.innerText.includes('FAC-"+type+"-0')"),name+' limpiar');
      await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
      await clickCard('FAC-'+type+'-0','Contabilizar');
      await wait(()=>evaluate("!!document.querySelector('.swal2-popup')"),name+' confirmar');
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cancelar confirmación');
      await clickCard('FAC-'+type+'-0','Contabilizar');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-title')?.innerText.includes('Contabilizada')"),name+' contabilizar');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup') && !document.querySelector('.invoice-cards article')?.innerText.includes('Borrador')"),name+' actualizar');
      await clickCard('FAC-'+type+'-1','Cancelar');
      await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),name+' cancelar borrador');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("document.querySelector('.swal2-title')?.innerText.includes('Factura cancelada')"),name+' cancelada');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cerrar');
      await clickCard('FAC-'+type+'-2','Registrar pago');
      await wait(()=>evaluate("!!document.querySelector('#paymentAmount')"),name+' pago');
      await evaluate("document.querySelector('#paymentAmount').value='11';document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!!document.querySelector('.swal2-validation-message')?.offsetWidth"),name+' validación');
      await evaluate("document.querySelector('#paymentAmount').value='5';document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("document.querySelector('.swal2-popup')?.innerText.includes('Pago rechazado QA')"),name+' rechazo');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cierre rechazo');
      await clickCard('FAC-'+type+'-2','Registrar pago');
      await wait(()=>evaluate("!!document.querySelector('#paymentAmount')"),name+' nuevo pago');
      await evaluate("document.querySelector('#paymentAmount').value='5';document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("document.querySelector('.swal2-title')?.innerText.includes('Pago registrado')"),name+' pago guardado');
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cierre pago');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('facturas-'+name,width,send,evaluate);
      }
      results.push({role:name,types,post:true,cancel:true,payment:true,validation:true,search:true,pagination:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (invoiceFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/invoices'});
    await waitFor("!!document.querySelector('#invoice-search') && document.body.innerText.includes('FAC-001')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Cargar más facturas')).click()");
    await waitFor("document.body.innerText.includes('FAC-102')");
    await evaluate("(() => {const e=document.querySelector('#invoice-search'); e.value='FAC-102'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('No se pudieron cargar las facturas.')");
    await evaluate("document.querySelector('app-request-feedback button').click()");
    await waitFor("document.body.innerText.includes('FAC-102') && !document.body.innerText.includes('FAC-001')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('factura-buscada',width,send,evaluate);
      await evaluate("document.querySelector('#invoice-search').scrollIntoView({block:'center'})");
      await sleep(250);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'busqueda-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("(() => {const e=document.querySelector('#invoice-search'); e.value='inexistente'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Aún no hay facturas para estos filtros.')");
    await evaluate("(() => {const e=document.querySelector('#invoice-search'); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('FAC-001')");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:invoiceRows.length,reads:invoiceReads,
      searchFailureAndRetry:invoiceSearchFailures===2,pagination:true,emptyAndClear:true},null,2));
  } else if (stockRoleFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/inventory'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaStockRole=role.name;
      const originalClick=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){if(!this.href.startsWith('blob:')) originalClick.call(this);};
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory'});
      await waitFor("window.__qaStockRole==="+JSON.stringify(name)+" && document.body.innerText.includes('Producto Ágil 01')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Nuevo Movimiento'))"),manage);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Producto Ágil 52')");
      await evaluate("(() => {const e=document.querySelector('#inventory-search');e.value='AZUL51';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Producto Ágil 52') && !document.body.innerText.includes('Producto Ágil 01')");
      const before=stockExports.length;
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='CSV').click()");
      await wait(()=>stockExports.length>before,name+' exportación');
      assert.equal(stockExports.at(-1).search,'AZUL51');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('existencias-'+name,width,send,evaluate);
      }
      if(manage) {
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Nuevo Movimiento')).click()");
        await waitFor("location.pathname==='/inventory/movement'");
      }
      results.push({role:name,manage,search:true,pagination:true,exportFiltered:true,movementNavigation:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (stockFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/inventory'});
    await waitFor("!!document.querySelector('#inventory-search') && document.body.innerText.includes('Producto Ágil 01')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('Producto Ágil 52')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
    await evaluate("(() => {const e=document.querySelector('#inventory-search'); e.value='AZUL51'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Producto Ágil 52') && !document.body.innerText.includes('Producto Ágil 01')");
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('existencias',width,send,evaluate); }
    await evaluate("(() => {const e=document.querySelector('#inventory-search'); e.value='sin coincidencias'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('No hay coincidencias')");
    await evaluate("(() => {const e=document.querySelector('#inventory-search'); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Producto Ágil 01')");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:stockRows.length,skuSearch:true,pagination:true,emptyAndClear:true},null,2));
  } else if (inventoryRoleFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/inventory/warehouses'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen inventario');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaInventoryRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/warehouses'});
      if(warehouseRows.at(-1)?.id==='warehouse-new') warehouseRows.pop();
      for(let i=locationRows.length-1;i>=0;i--) if(locationRows[i].id==='location-new') locationRows.splice(i,1);
      await wait(()=>evaluate(`window.__qaInventoryRole===${JSON.stringify(name)} && location.pathname==='/inventory/warehouses' && !!document.querySelector('#warehouse-search') && document.body.innerText.includes('Bodega Ágil 01')`),name+' bodegas');
      const canManage=!!(role.permissions.all || role.permissions.manage_inventory);
      assert.equal(await evaluate("!!document.querySelector('#warehouse-trigger')"),canManage);
      assert.equal(await evaluate("!!document.querySelector('#location-trigger')"),canManage);
      await evaluate("[...document.querySelectorAll('app-inventory-warehouses app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('Bodega Ágil 52')"),name+' página bodegas');
      await evaluate("[...document.querySelectorAll('app-inventory-warehouses app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('Bodega Ágil 01')"),name+' volver página');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('bodegas-lista-'+name,width,send,evaluate);
      }
      await evaluate("(() => {const e=document.querySelector('#warehouse-search'); e.value='agil 52'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await wait(()=>evaluate("document.querySelector('app-inventory-warehouses .list-group')?.innerText.includes('Bodega Ágil 52') && !document.querySelector('app-inventory-warehouses .list-group')?.innerText.includes('Bodega Ágil 01')"),name+' búsqueda');
      await evaluate("[...document.querySelectorAll('.list-group-item')].find(b=>b.innerText.includes('Bodega Ágil 52')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('No hay ubicaciones en esta bodega.')"),name+' selección');
      if(canManage) {
        const fill=(id,value)=>evaluate(`(() => {const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await evaluate("document.querySelector('#warehouse-trigger').click()");
        await wait(()=>evaluate("!!document.querySelector('#warehouse-name')"),name+' formulario bodega');
        await fill('warehouse-name','Bodega nueva QA');await fill('warehouse-code','NQA');
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('bodegas-form-'+name,width,send,evaluate);
        }
        warehouseWrites=1;
        await evaluate("document.querySelector('[role=dialog] .modal-footer button:last-child').click()");
        await wait(()=>evaluate("!document.querySelector('#warehouse-name') && !document.querySelector('.swal2-popup')"),name+' bodega creada');
        await wait(()=>evaluate("!document.querySelector('#location-trigger')?.disabled"),name+' ubicación disponible');
        await evaluate("document.querySelector('#location-trigger').click()");
        await wait(()=>evaluate("!!document.querySelector('#location-name')"),name+' formulario ubicación');
        await fill('location-name','Ubicación nueva QA');await fill('location-code','UQA');
        locationWrites=1;
        await evaluate("document.querySelector('[role=dialog] .modal-footer button:last-child').click()");
        await wait(()=>evaluate("!document.querySelector('#location-name') && !document.querySelector('.swal2-popup')"),name+' ubicación creada');
      }
      await send('Page.navigate',{url:origin+'/inventory/lots'});
      await wait(()=>evaluate("!!document.querySelector('#lot-search') && document.querySelector('table')?.innerText.includes('Lote 01')"),name+' lotes');
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.querySelector('table')?.innerText.includes('Lote 52')"),name+' paginación');
      await evaluate("(() => {const e=document.querySelector('#lot-search'); e.value='lote 52'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await wait(()=>evaluate("document.querySelector('table')?.innerText.includes('Lote 52') && !document.querySelector('table')?.innerText.includes('Lote 01')"),name+' búsqueda lotes');
      const readsBefore=lotReads;
      await evaluate("[...document.querySelectorAll('app-inventory-lots button')].find(b=>b.innerText.includes('Actualizar')).click()");
      await wait(()=>lotReads>readsBefore,name+' actualización');
      results.push({role:name,canManage,warehouseSearch:true,warehousePagination:true,warehouseSelection:true,warehouseCreate:canManage,locationCreate:canManage,lotPagination:true,lotSearch:true,lotRefresh:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (lotFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/inventory/lots'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar los lotes y seriales.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.querySelector('table')?.innerText.includes('Lote 01')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.querySelector('table')?.innerText.includes('Lote 52')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
    await fill('#lot-search','producto agil');
    await waitFor("document.querySelector('table')?.innerText.includes('Lote 01')");
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('lotes',width,send,evaluate); }
    await evaluate("(() => {const e=document.querySelector('#lot-branch'); e.value='branch-2'; e.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('No hay lotes ni seriales para estos filtros.')");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:lotRows.length,reads:lotReads,retry:true,pagination:true,accentSearch:true,branchFilter:true},null,2));
  } else if (supplierListRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/purchasing/suppliers'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaSupplierListRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','INVENTARIO_COMPRAS']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_inventory);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/purchasing/suppliers'});
      await waitFor("window.__qaSupplierListRole==="+JSON.stringify(name)+" && document.body.innerText.includes('Proveedor QA 001')");
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Proveedor QA 052')");
      await evaluate("(() => {const e=document.querySelector('#supplier-search');e.value='Proveedor QA 102';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Proveedor QA 102') && !document.body.innerText.includes('Proveedor QA 001')");
      assert.equal(await evaluate("!!document.querySelector('[aria-label^=Eliminar]')"),manage);
      if(manage) {
        await evaluate("document.querySelector('[aria-label^=Eliminar]').click()");
        await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
      }
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('proveedores-lista-'+name,width,send,evaluate);
      }
      results.push({role:name,manage,search:true,pagination:true,cancel:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (supplierRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'});
    await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaSupplierRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      supplierPaymentWrites.length=0; supplierPaymentBalance=120;
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      const allowed=!!(p.all || p.view_products);
      await send('Page.navigate',{url:origin+'/purchasing/suppliers/view/supplier-qa'});
      if (!allowed) {
        await waitFor(`window.__qaSupplierRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        results.push({role:name,allowed}); continue;
      }
      await waitFor(`window.__qaSupplierRole===${JSON.stringify(name)} && document.body.innerText.includes('Proveedor QA')`);
      const inventory=!!(p.all || p.manage_inventory), purchases=!!(p.all || p.view_inventory || p.manage_inventory);
      const company=!!(p.all || p.manage_company);
      const tabs=await evaluate("[...document.querySelectorAll('[id^=supplier-tab-]')].map(e=>e.id.replace('supplier-tab-',''))");
      if (inventory || purchases || company) assert.deepEqual(tabs,['general',...(inventory?['statement','products']:[]),...(purchases?['purchases']:[]),...(company?['connections']:[])]);
      else assert.deepEqual(tabs,[]);
      const visited=[];
      for (const tab of [...(inventory?['statement','products']:[]),...(purchases?['purchases']:[]),...(company?['connections']:[])]) {
        await evaluate(`document.getElementById('supplier-tab-${tab}').click()`);
        await waitFor(`document.getElementById('supplier-tab-${tab}')?.getAttribute('aria-selected')==='true'`);
        if (['statement','products','purchases'].includes(tab)) {
          await waitFor("!!document.querySelector('app-panel-pagination button:not([disabled])')");
          await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
          await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')");
          await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Anterior')).click()");
          await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 1')");
        }
        if (name==='ADMINISTRADOR' && tab==='products') {
          for (const width of [360,768,1440]) {
            await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
            await capturePanel('referencias',width,send,evaluate);
          }
        }
        if (inventory && ['statement','products'].includes(tab)) {
          const field=tab==='statement'?'#supplier-statement-search':'#supplier-products-search';
          const term=tab==='statement'?'Cargo QA 50':'Producto QA 50';
          await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(field)});e.value=${JSON.stringify(term)};e.form.requestSubmit();})()`);
          await waitFor(`document.body.innerText.includes(${JSON.stringify(term)}) && !document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')`);
          await evaluate(`document.querySelector(${JSON.stringify(field)}).form.querySelector('button[type=button]').click()`);
          await waitFor("!!document.querySelector('app-panel-pagination button:not([disabled])')");
        }
        visited.push(tab);
      }
      if (!inventory && !company) {
        assert.equal(await evaluate("[...document.querySelectorAll('app-supplier-view button')].some(b=>b.innerText.includes('Registrar abono'))"),false);
      }
      if (inventory) {
        await evaluate("document.getElementById('supplier-tab-general').click()");
      }
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('proveedor-'+name,width,send,evaluate);
      }
      if (inventory) {
        await evaluate("document.getElementById('supplier-tab-general').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
        await waitFor("document.activeElement?.id==='supplier-tab-statement'");
        await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Registrar abono') && !b.disabled)");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Registrar abono')).click()");
        await waitFor("!!document.querySelector('[role=dialog] #supplier-payment-amount')");
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('proveedor-pago-'+name,width,send,evaluate);
        }
        await evaluate("document.querySelector('[role=dialog]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
        await waitFor("!document.querySelector('[role=dialog]')");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Registrar abono')).click()");
        await waitFor("!!document.querySelector('#supplier-payment-amount')");
        const setAmount=amount=>evaluate(`(() => {const e=document.querySelector('#supplier-payment-amount');e.value=${amount};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await setAmount(121);
        await waitFor("document.querySelector('[role=dialog] button.btn-primary')?.disabled");
        await setAmount(50);
        await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.innerText.includes('Guardar Pago')).click()");
        await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('Saldo actualizado QA')");
        await setAmount(40);
        await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.innerText.includes('Guardar Pago')).click()");
        await wait(()=>supplierPaymentWrites.length===2,'segundo abono sintético');
        await waitFor("!document.querySelector('#supplier-payment-amount')");
        await waitFor("!document.querySelector('.swal2-container')");
        assert.deepEqual(supplierPaymentWrites.map(p=>p.amount),[50,40]);
      }
      results.push({path:'/purchasing/suppliers/view/:id',role:name,allowed,visited,verified:true,
        readOnly:!inventory && !company,manage:inventory,search:inventory,paymentRecovery:inventory && supplierPaymentWrites.length===2});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,search:true,paymentRecovery:results.some(r=>r.paymentRecovery)},null,2));
  } else if (salesFormRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'});
    await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaSalesRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES','SIN_PERMISOS']) {
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      const create=!!(role.permissions.all || role.permissions.create_sales);
      const manage=!!(role.permissions.all || role.permissions.manage_sales);
      const paths=[['/sales/quote',create],['/sales/order',create],['/sales/edit/venta-qa-00',manage]];
      const checked=[];
      for (const [path,allowed] of paths) {
        await send('Page.navigate',{url:origin+path});
        if (allowed) {
          await waitFor(`window.__qaSalesRole===${JSON.stringify(name)} && location.pathname===${JSON.stringify(path)} && !!document.querySelector('app-sales-form form') && !document.body.innerText.includes('Cargando productos y sucursales')`);
          if (name==='ADMINISTRADOR' && path==='/sales/quote') {
            for (const width of [360,768,1440]) {
              await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
              await capturePanel('cotizacion',width,send,evaluate);
            }
          }
          await evaluate("(() => {const e=document.querySelector('#saleProduct0');e.focus();e.value='CAF-QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
          await waitFor("document.body.innerText.includes('Café QA') && !!document.querySelector('.ng-option')");
          await evaluate("document.querySelector('.ng-option').click()");
          await waitFor("document.querySelector('input[formcontrolname=price]')?.value==='100'");
          if (path.includes('/edit/')) await waitFor("document.querySelector('app-sales-form')?.innerText.includes('Editar cotización') && !!document.querySelector('app-sales-form tbody tr')");
          await evaluate("(() => {const e=document.querySelector('#saleNotes');e.value='Nota QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
          await waitFor("document.querySelector('#saleNotes')?.value==='Nota QA'");
        } else {
          await waitFor(`window.__qaSalesRole===${JSON.stringify(name)} && location.pathname==='/access-denied'`);
        }
        checked.push({path,allowed,productSearch:allowed,notes:allowed});
      }
      results.push({role:name,checked});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (salesSaveFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaSalesRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      const create=!!(p.all || p.create_sales), manage=!!(p.all || p.manage_sales);
      for(const path of [...(create?['/sales/quote','/sales/order']:[]),...(manage?['/sales/edit/venta-qa-00']:[])]) {
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
        await send('Page.navigate',{url:origin+path});
        await waitFor('window.__qaSalesRole==='+JSON.stringify(name)+' && location.pathname==='+JSON.stringify(path)+
          " && !!document.querySelector('#saleNotes') && !document.body.innerText.includes('Cargando productos y sucursales')");
        if(!path.includes('/edit/')) {
          assert.equal(await evaluate("document.querySelector('app-sales-form button[type=submit]').disabled"),true);
          await evaluate("(() => {const e=document.querySelector('#saleProduct0');e.focus();e.value='CAF-QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
          await waitFor("document.body.innerText.includes('Café QA') && !!document.querySelector('.ng-option')");
          await evaluate("document.querySelector('.ng-option').click()");
          await waitFor("document.querySelector('input[formcontrolname=price]')?.value==='100'");
        }
        await evaluate("(() => {const e=document.querySelector('#saleNotes');e.value='Venta sintética QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("!document.querySelector('app-sales-form button[type=submit]').disabled");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('venta-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+name,width,send,evaluate);
        }
        const start=salesSaveWrites.length;
        await evaluate("document.querySelector('app-sales-form button[type=submit]').click()");
        if(name==='ADMINISTRADOR' && path==='/sales/quote') {
          await waitFor("document.body.innerText.includes('No se confirmó la respuesta del servidor.')");
          assert.equal(await evaluate("document.querySelector('#saleNotes').disabled"),true);
          await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Reintentar guardado')).click()");
        }
        await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("location.pathname==='/sales'");
        const writes=salesSaveWrites.slice(start);
        assert.ok(writes.length>=1 && writes[0].payload.notes==='Venta sintética QA');
        if(name==='ADMINISTRADOR' && path==='/sales/quote') {
          assert.equal(writes.length,2); assert.ok(writes[0].key); assert.equal(writes[0].key,writes[1].key);
          assert.deepEqual(writes[0].payload,writes[1].payload);
        } else assert.equal(writes.length,1);
        results.push({path,role:name,verified:true,saved:true,invalidBlocked:!path.includes('/edit/'),
          retry:path==='/sales/quote' && name==='ADMINISTRADOR'});
        await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
      }
    }
  } else if (salesActionsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaSalesRole=role.name;
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){if(!this.href.startsWith('blob:')) click.call(this);};
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','REPORTES']) {
      salesActionRequests.length=0;
      const role=matrix.roles.find(r=>r.name===name), p=role.permissions;
      const manage=!!(p.all || p.manage_sales), company=!!(p.all || p.manage_company);
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/sales'});
      await waitFor('window.__qaSalesRole==='+JSON.stringify(name)+" && document.body.innerText.includes('Cliente QA 01')");
      const menu=index=>evaluate(`(() => {const b=[...document.querySelectorAll('button[aria-label^="Acciones de venta"]')].filter(b=>b.getBoundingClientRect().width)[${index}];
        if(b.getAttribute('aria-expanded')!=='true') b.click();})()`);
      const button=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.getBoundingClientRect().width && b.innerText.trim()===${JSON.stringify(text)}).click()`);
      await menu(0); await waitFor("document.body.innerText.includes('Ver cotización')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.getBoundingClientRect().width && b.innerText.trim()==='Eliminar')"),manage);
      await button('Ver cotización');
      await wait(()=>salesActionRequests.includes('/sales/venta-qa-00/pdf/quote'),name+' PDF');
      await sleep(250);
      if(manage) {
        await menu(0); await button('Eliminar'); await waitFor("!!document.querySelector('.swal2-cancel')");
        await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
        await menu(0); await button('Editar cotización'); await waitFor("location.pathname==='/sales/edit/venta-qa-00' && !!document.querySelector('#saleNotes')");
        await button('Cancelar'); await waitFor("location.pathname==='/sales'");
      }
      if(company) {
        await menu(0); await button('Crear orden en ElegantHome');
        await waitFor("document.querySelector('.swal2-title')?.textContent==='Crear orden en ElegantHome'");
        await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
      }
      await menu(1); await waitFor("document.body.innerText.includes('Ver Picking')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.getBoundingClientRect().width && b.innerText.trim()==='Preparar abastecimiento')"),company);
      if(company) {
        await button('Preparar abastecimiento');
        await waitFor("document.querySelector('.swal2-title')?.textContent==='Revisar abastecimiento'");
        await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-popup')");
        await menu(1);
      }
      await button('Ver Picking'); await wait(()=>salesActionRequests.includes('/sales/venta-qa-01/pdf/picking'),name+' picking');
      await evaluate("document.querySelector('[aria-label=\"Exportar pedidos\"]').click()");
      await button('Exportar a CSV'); await wait(()=>salesActionRequests.includes('/sales/export'),name+' exportación');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('ventas-acciones-'+name,width,send,evaluate);
      }
      results.push({role:name,verified:true,pdf:true,picking:true,export:true,deleteCancel:manage,company});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (salesRolesFlow && !salesDetailFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'});
    await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaSalesRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/sales'});
      await waitFor(`window.__qaSalesRole===${JSON.stringify(name)} && document.body.innerText.includes('Cliente QA 01')`);
      const canManage=!!(role.permissions.all || role.permissions.manage_sales);
      const canCreate=!!(role.permissions.all || role.permissions.create_sales);
      assert.equal(await evaluate("!!document.querySelector('a[href^=\"/sales/order\"]')"),canCreate);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('Cliente QA 52')");
      await evaluate("(() => {const e=document.querySelector('#salesSearch');e.value='Cliente QA 52';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()");
      await waitFor("document.body.innerText.includes('Cliente QA 52') && !document.body.innerText.includes('Cliente QA 01') && document.querySelector('app-panel-pagination')?.innerText.includes('Página 1')");
      if (name==='ADMINISTRADOR') {
        for (const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('ventas-rol',width,send,evaluate);
        }
      }
      await evaluate("[...document.querySelectorAll('button[aria-label^=\"Acciones de venta\"]')].find(b=>b.getBoundingClientRect().width).click()");
      await waitFor("document.body.innerText.includes('Ver Detalle')");
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Editar cotización' && b.getBoundingClientRect().width>0)"),canManage);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ver Detalle') && b.getBoundingClientRect().width).click()");
      await waitFor("!!document.querySelector('app-sales-view .sales-view-actions')");
      assert.equal(await evaluate("[...document.querySelectorAll('app-sales-view button')].some(b=>b.innerText.trim()==='Confirmar Orden')"),canManage);
      await evaluate("[...document.querySelectorAll('app-sales-view button')].find(b=>b.innerText.includes('Volver a ventas')).click()");
      await waitFor("location.pathname==='/sales' && document.querySelector('#salesSearch')?.value==='Cliente QA 52'");
      results.push({role:name,canManage,canCreate,search:true,pagination:true,detail:true,returnFilter:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (stockTakeRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/inventory/stock-take'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen conteos');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaTakeRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name);
      takeDetail.status='IN_PROGRESS';
      for (const item of takeDetail.items) {item.counted_qty=null;item.difference=0;}
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/stock-take'});
      await wait(()=>evaluate(`window.__qaTakeRole===${JSON.stringify(name)} && !!document.querySelector('#stock-take-search')`),name+' lista');
      const canManage=!!(role.permissions.all || role.permissions.manage_inventory);
      assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Nueva Toma'))"),canManage);
      if (canManage) {
        await wait(()=>evaluate("!!document.querySelector('select[aria-label=Bodega] option[value=warehouse-qa]')"),name+' bodega');
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Nueva Toma')).click()");
        await wait(()=>evaluate("!!document.querySelector('.stock-take-table')"),name+' crear toma');
        await send('Page.navigate',{url:origin+'/inventory/stock-take'});
        await wait(()=>evaluate("!!document.querySelector('#stock-take-search')"),name+' volver lista');
      }
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')"),name+' página');
      await evaluate("(() => {const e=document.querySelector('#stock-take-search');e.value='take-51';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await wait(()=>evaluate("document.querySelector('app-panel-pagination')?.innerText.includes('1 conteo') || document.querySelector('app-panel-pagination')?.innerText.includes('1 registro') || document.querySelectorAll('app-stock-take-list tbody tr').length===1"),name+' búsqueda');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('conteos-lista-'+name,width,send,evaluate);
      }
      await send('Page.navigate',{url:origin+'/inventory/stock-take/take-0'});
      await wait(()=>evaluate(`window.__qaTakeRole===${JSON.stringify(name)} && !!document.querySelector('.stock-take-table')`),name+' detalle');
      assert.equal(await evaluate("!!document.querySelector('.stock-take-table input')"),canManage);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')"),name+' página productos');
      await evaluate("(() => {const e=document.querySelector('app-stock-take-form input[type=search]');e.value='SKU51';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await wait(()=>evaluate("document.querySelector('.stock-take-table')?.innerText.includes('SKU51')"),name+' producto');
      await evaluate("(() => {const e=document.querySelector('app-stock-take-form input[type=search]');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      if (canManage) {
        await evaluate("(() => {const e=document.querySelector('.stock-take-table input');e.value='9';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar Conteos').click()");
        await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Guardado'"),name+' guardar');
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),name+' cerrar');
        assert.equal(takeDetail.items[0].counted_qty,9);
      }
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('conteo-detalle-'+name,width,send,evaluate);
      }
      results.push({role:name,canManage,listPagination:true,detailRead:true,saved:canManage,create:canManage,search:true,detailPagination:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (stockTakeFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const click=text=>evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(text)} && b.getBoundingClientRect().width).click()`);
    await send('Page.navigate',{url:origin+'/inventory/stock-take'});
    await waitFor("!!document.querySelector('#stock-take-search') && !!document.querySelector('app-panel-pagination')");
    await click('Siguiente');
    await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 2')");
    await click('Anterior');
    await waitFor("document.querySelector('app-panel-pagination')?.innerText.includes('Página 1')");
    await click('Ver');
    await waitFor("!!document.querySelector('.stock-take-table input')");
    await click('Siguiente');
    await waitFor("document.body.innerText.includes('Producto Ágil 26')");
    await evaluate("(() => {const e=document.querySelector('.stock-take-table input'); e.value='8'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await click('Anterior');
    await waitFor("document.body.innerText.includes('Producto Ágil 01')");
    await evaluate("document.querySelector('[aria-label=\"Volver a conteos\"]').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='¿Salir sin guardar?'");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await click('Guardar Conteos');
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Error'");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await click('Guardar Conteos');
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Guardado'");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('conteo-inventario',width,send,evaluate);
    }
    await click('Aplicar Ajustes');
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup')");
    await click('Aplicar Ajustes');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Aplicado'");
    assert.equal(takeWrites.length,3); assert.equal(takeDetail.items[25].counted_qty,8);
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,pagination:true,guard:true,
      saveRetry:true,applyConfirmed:true,widths:[360,768,1440]},null,2));
  } else if (movementFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/inventory/movement'});
    await waitFor("!!document.querySelector('#movement-product') && !!document.querySelector('#movement-branch')");
    await evaluate("document.querySelector('ng-select:has(#movement-product) .ng-select-container').click()");
    await evaluate("(() => {const e=document.querySelector('#movement-product'); e.focus(); e.value='Café'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("document.body.innerText.includes('Café QA')");
    await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Café QA')).click()");
    await waitFor("document.querySelector('ng-select:has(#movement-product) .ng-value')?.innerText.includes('Café QA')");
    await evaluate("(() => {const e=document.querySelector('#panel-inventory-movement-type'); e.value='ADJ'; e.dispatchEvent(new Event('change',{bubbles:true})); const q=document.querySelector('#movement-quantity'); q.value='-2'; q.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("!document.querySelector('button[type=submit]').disabled");
    await evaluate("[...document.querySelectorAll('form button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='¿Salir sin guardar?'");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#movement-quantity')?.value==='-2'");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('ajuste-inventario',width,send,evaluate);
    }
    await evaluate("document.querySelector('form').requestSubmit()");
    await waitFor("document.querySelector('.swal2-title')?.textContent==='Error'");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#movement-quantity')?.value==='-2'");
    await evaluate("document.querySelector('form').requestSubmit()");
    await waitFor("location.pathname==='/inventory'");
    assert.equal(movementWrites.length,2);
    assert.equal(movementWrites[1].type,'ADJ'); assert.equal(movementWrites[1].quantity,-2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,signedAdjustment:true,
      retryPreservesValues:true,writes:movementWrites.length,widths:[360,768,1440]},null,2));
  } else if (transferOperationsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    const select=(id,value)=>evaluate(`(() => {const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/inventory/transfers'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaTransferRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_inventory);
      if(transferRows[0]?.id==='transfer-new') transferRows.shift();
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/transfers'});
      await waitFor("window.__qaTransferRole==="+JSON.stringify(name)+" && document.body.innerText.includes('TR-QA-01')");
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await waitFor("document.body.innerText.includes('TR-QA-26')");
      await evaluate("(() => {const e=document.querySelector('#transferSearch');e.value='TR-QA-52';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
      await waitFor("document.body.innerText.includes('TR-QA-52') && !document.body.innerText.includes('TR-QA-01')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('traslados-lista-'+name,width,send,evaluate);
      }
      assert.equal(await evaluate("!!document.querySelector('app-inventory-transfers details')"),manage);
      if(manage) {
        await evaluate("(() => {const e=document.querySelector('#transferSearch');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));e.form.requestSubmit();})()");
        await waitFor("document.body.innerText.includes('TR-QA-01')");
        await evaluate("document.querySelector('app-inventory-transfers details summary').click()");
        await waitFor("!!document.querySelector('#transferSourceBranch option[value=branch-qa]')");
        await select('transferSourceBranch','branch-qa'); await waitFor("!!document.querySelector('#transferSourceWarehouse option[value=warehouse-a]')");
        await select('transferSourceWarehouse','warehouse-a'); await waitFor("!!document.querySelector('#transferProduct option[value=stock-qa]')");
        await select('transferDestinationBranch','branch-qa'); await select('transferDestinationWarehouse','warehouse-b'); await select('transferProduct','stock-qa');
        await evaluate("(() => {const e=document.querySelector('#transferQuantity');e.value='2';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Crear borrador' && !b.disabled)");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('traslados-form-'+name,width,send,evaluate);
        }
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Crear borrador').click()");
        await waitFor("document.body.innerText.includes('TR-NUEVO-QA') || !!document.querySelector('.alert-danger')");
        await evaluate("document.querySelector('#transferSearch').value='';document.querySelector('#transferSearch').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#transferSearch').form.requestSubmit()");
        await waitFor("document.body.innerText.includes('TR-NUEVO-QA')");
        const dispatch=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Despachar' && b.getBoundingClientRect().width).click()");
        await dispatch(); await waitFor("!!document.querySelector('.swal2-cancel')"); await evaluate("document.querySelector('.swal2-cancel').click()");
        await waitFor("!document.querySelector('.swal2-popup')");
        await dispatch(); await waitFor("!!document.querySelector('.swal2-confirm')");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('traslados-dialogo-'+name,width,send,evaluate);
        }
        await evaluate("document.querySelector('.swal2-confirm').click()");
        await waitFor("!document.querySelector('.swal2-popup') && document.body.innerText.includes('TR-NUEVO-QA')");
        assert.equal(transferRows[0].status,'in_transit');
      }
      results.push({role:name,manage,search:true,pagination:true,create:manage,dispatch:manage});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (transferRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/inventory/transfers'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen traslados');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      window.__qaTransferRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));`});
    const results=[];
    for (const name of ['ADMINISTRADOR','GERENCIA','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name);
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/inventory/transfers'});
      await wait(()=>evaluate(`window.__qaTransferRole===${JSON.stringify(name)} && document.body.innerText.includes('TR-QA-01')`),name+' traslados');
      const canManage=!!(role.permissions.all || role.permissions.manage_inventory);
      assert.equal(await evaluate("!!document.querySelector('app-inventory-transfers details')"),canManage);
      await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
      await wait(()=>evaluate("document.body.innerText.includes('TR-QA-26')"),name+' página');
      await send('Page.navigate',{url:origin+'/inventory/history/product-qa?branchId=branch-qa'});
      await wait(()=>evaluate(`window.__qaTransferRole===${JSON.stringify(name)} && document.body.innerText.includes('REF-QA-01')`),name+' historial');
      await evaluate("(() => {const e=document.querySelector('#movementType'); e.value='OUT'; e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await wait(()=>evaluate("document.body.innerText.includes('REF-QA-02') && !document.body.innerText.includes('REF-QA-01')"),name+' filtro');
      results.push({role:name,canManage,transferPagination:true,historyFilter:true});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results},null,2));
  } else if (historyFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin + '/inventory/history/product-qa?branchId=branch-qa'});
    await waitFor("document.body.innerText.includes('REF-QA-01')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('REF-QA-26')");
    await evaluate("(() => { const e=document.querySelector('#movementType'); e.value='OUT'; e.dispatchEvent(new Event('change',{bubbles:true})); })()");
    await waitFor("document.body.innerText.includes('No se pudo cargar el historial de movimientos.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.body.innerText.includes('REF-QA-02') && document.body.innerText.includes('Salida')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('historial-inventario',width,send,evaluate);
    }
    assert.equal(historyFailures,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,pagination:true,filter:true,
      retry:true,widths:[360,768,1440]},null,2));
  } else if (salesLeaveFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales/quote'});
    await waitFor("!!document.querySelector('#saleNotes')");
    await evaluate(`(() => {const e=document.querySelector('#saleNotes');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Cotización QA sin guardar');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const leave=()=>evaluate("[...document.querySelectorAll('a[href=\"/sales\"]')].find(a=>!a.closest('[aria-hidden=true]')).click()");
    await leave(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#saleNotes')?.value==='Cotización QA sin guardar'");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('#saleNotes').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(400);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'cotizacion-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await leave(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/sales'");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,navigationGuard:true,stay:true,discard:true,widths:[360,768,1440]},null,2));
  } else if (salesDetailFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaDetailRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name), manage=!!(role.permissions.all || role.permissions.manage_sales);
      roleSales[0].status='QUOTE'; salesDetailWrites.length=0;
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/sales/view/venta-qa-00'});
      await waitFor('window.__qaDetailRole==='+JSON.stringify(name)+" && !!document.querySelector('app-sales-view .sales-view-actions')");
      const button=label=>"[...document.querySelectorAll('app-sales-view button')].find(b=>b.innerText.trim()==="+JSON.stringify(label)+")";
      assert.equal(await evaluate("!!("+button('Confirmar Orden')+")"),manage);
      assert.equal(await evaluate("!!document.querySelector('app-sales-view input[type=search]')"),false);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('venta-detalle-'+name,width,send,evaluate);
      }
      if(manage) {
        await evaluate("("+button('Confirmar Orden')+").click()"); await waitFor("!!document.querySelector('.swal2-cancel')");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('venta-confirmacion-'+name,width,send,evaluate);
        }
        await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
        assert.equal(salesDetailWrites.length,0);
        await evaluate("("+button('Confirmar Orden')+").click()"); await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()"); await wait(()=>salesDetailWrites.length===1,'confirmación de venta');
        await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      }
      roleSales[0].status='DISPATCHED';
      await send('Page.navigate',{url:origin+'/sales/view/venta-qa-00'});
      await waitFor('window.__qaDetailRole==='+JSON.stringify(name)+" && !!document.querySelector('app-sales-view .sales-view-actions')");
      assert.equal(await evaluate("!!("+button('Confirmar Entrega')+")"),manage);
      if(manage) {
        await evaluate("("+button('Confirmar Entrega')+").click()"); await waitFor("!!document.querySelector('#deliveryModal.show #delivery-notes')");
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('venta-entrega-'+name,width,send,evaluate);
        }
        await evaluate("[...document.querySelectorAll('#deliveryModal button')].find(b=>b.innerText.trim()==='Cancelar').click()");
        await waitFor("!document.querySelector('#deliveryModal.show')");
        await evaluate("("+button('Confirmar Entrega')+").click()"); await waitFor("!!document.querySelector('#deliveryModal.show #delivery-notes')");
        await evaluate("(() => {const e=document.querySelector('#delivery-notes');e.value='Entrega QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await evaluate("("+button('Confirmar Entrega Final')+").click()");
        await wait(()=>salesDetailWrites.filter(w=>w.action==='deliver').length===1,'entrega rechazada');
        await waitFor("!!document.querySelector('.swal2-confirm')");
        await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
        await waitFor("document.querySelector('#delivery-notes')?.value==='Entrega QA'");
        await evaluate("("+button('Confirmar Entrega Final')+").click()");
        await wait(()=>salesDetailWrites.filter(w=>w.action==='deliver').length===2,'reintento de entrega');
        await waitFor("!document.querySelector('#deliveryModal.show')");
      }
      results.push({role:name,manage,verified:true,noSearch:true,confirmation:manage,delivery:manage});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (designFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/design'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    const pages=process.env.LUMEFY_PANEL_QUICK ? [''] : ['', '/product','/collection','/search','/cart','/pages'];
    const bases=process.env.LUMEFY_PANEL_QUICK ? ['/commerce'] : ['/commerce','/apps/ecommerce'];
    const roles=process.env.LUMEFY_PANEL_QUICK ? ['ADMINISTRADOR'] : ['ADMINISTRADOR','GERENCIA'];
    for(const base of bases) for(const page of pages) for(const role of roles) {
      const path=base+'/design'+page; designWrites=[]; designThemes={};
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      const root="document.querySelector('.page-wrapper')";
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('app-ecommerce-editor-page-picker')");
      if(page==='/collection') {
        await waitFor("!!document.querySelector('app-ecommerce-collection-template-editor input[type=search]')");
        await evaluate("(() => {const e=document.querySelector('app-ecommerce-collection-template-editor input[type=search]');e.value='QA 11';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
        await waitFor("!!document.querySelector('select option[value=\"collection-qa-11\"]')");
        await evaluate("(() => {const e=document.querySelector('app-ecommerce-collection-template-editor select.form-select');e.value='collection-qa-11';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      }
      if(!page || page==='/search') assert.equal(await evaluate("!!document.querySelector('.page-wrapper input[type=search]')"),false);
      const button=label=>"[..."+root+".querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+")";
      const toggle="document.querySelector('input[type=checkbox][aria-label^=\"Mostrar \"]')";
      await waitFor("!!("+toggle+")"); await evaluate("("+toggle+").click()");
      const save="document.querySelector('[aria-label=\"Guardar cambios\"]')";
      await waitFor("!!("+save+") && !("+save+").disabled");
      await evaluate("document.querySelector('[aria-label=\"Seleccionar página de vista previa\"]').click()");
      await waitFor("document.querySelectorAll('#ecommerce-editor-pages [role=menuitem]').length===6");
      await evaluate("document.querySelector('#ecommerce-editor-pages a[role=menuitem]').click()");
      await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(await evaluate('location.pathname'),path);
      await evaluate("document.querySelector('a[routerlink=\"/apps/ecommerce\"],a[href=\"/apps/ecommerce\"][aria-label^=\"Volver\"]').click()");
      await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate("("+save+").click()"); await waitFor("!!document.querySelector('[role=alert]')");
      await evaluate("("+save+").click()"); await waitFor("("+save+").disabled");
      assert.equal(designWrites.filter(w=>w.action==='draft').length,2);
      await waitFor("!document.querySelector('.swal2-container')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('diseno-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      await evaluate("("+button('Publicar')+").click()"); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(designWrites.filter(w=>w.action==='publish').length,0);
      await evaluate("("+button('Publicar')+").click()"); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await wait(()=>designWrites.some(w=>w.action==='publish'),'publicación sintética');
      results.push({path,role,verified:true,edit:true,discard:true,retry:true,publish:true,pagePicker:true,
        fixedPages:true,previewSearch:page==='/collection'});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (publishFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/products'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/products'; publishWrites=[];
      publishRows=Array.from({length:52},(_,i)=>({id:'product-'+i,name:'Producto QA'+String(i).padStart(2,'0'),
        sku:'SKU'+String(i).padStart(2,'0'),price:1000,is_published:i===3}));
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('app-ecommerce-products .publish-table') && document.body.innerText.includes('Producto QA00')");
      const root="document.querySelector('app-ecommerce-products')";
      await evaluate(root+".querySelector('input[aria-label=\"Seleccionar Producto QA00\"]').click()");
      await evaluate(root+".querySelector('app-panel-pagination nav > button:last-child').click()");
      await waitFor(root+".innerText.includes('Producto QA25')");
      await evaluate(root+".querySelector('input[aria-label=\"Seleccionar Producto QA25\"]').click()");
      await evaluate("(() => {const e="+root+".querySelector('input[type=search]');e.value='SKU25';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()");
      await waitFor(root+".innerText.includes('Producto QA25') && !"+root+".innerText.includes('Producto QA26')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('publicar-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      const publish="[..."+root+".querySelectorAll('button')].find(b=>b.textContent.includes('seleccionados')).click()";
      await evaluate(publish); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(publish); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!!document.querySelector('.swal2-icon.swal2-error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(publish); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor(root+".innerText.includes('Publicado')");
      assert.equal(publishWrites.length,2); assert.deepEqual(publishWrites[0].product_ids,['product-0','product-25']);
      assert.deepEqual(publishWrites[0],publishWrites[1]);
      results.push({path,role,verified:true,search:true,pagination:true,crossPageSelection:true,retry:true,cancel:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (paymentFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/payments'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/payments'; paymentWrites=[];
      paymentRows=[{id:'gateway-qa',storefront_id:'store-qa',provider:'manual_transfer',display_name:'Transferencia QA',
        is_enabled:true,is_sandbox:true,sort_order:0,extra_config:{}}];
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('.gateway-card.is-configured')");
      await evaluate("document.querySelector('.gateway-card.is-configured').click()");
      await waitFor("!!document.querySelector('[role=dialog] [aria-label=Proveedor]')");
      assert.equal(await evaluate("document.querySelector('[role=dialog] [aria-label=Proveedor]').disabled"),true);
      await evaluate("(() => {const e=document.querySelector('[role=dialog] [aria-label=\"Nombre visible\"]');e.value='Transferencia editada QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      const button=label=>"[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+").click()";
      await evaluate(button('Cancelar')); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('pagos-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      await evaluate(button('Guardar cambios')); await waitFor("!!document.querySelector('[role=dialog] [role=alert]')");
      assert.equal(await evaluate("!!document.querySelector('.swal2-container')"),false);
      await evaluate(button('Guardar cambios')); await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(paymentWrites.length,2); assert.deepEqual(paymentWrites[0].payload,paymentWrites[1].payload);
      assert.equal(paymentWrites[1].payload.secret_key_encrypted,null);
      await waitFor("!document.querySelector('.swal2-container')");
      await evaluate("[...document.querySelectorAll('.gateway-card')].find(b=>b.innerText.includes('Wompi')).click()");
      await waitFor("!!document.querySelector('[role=dialog]')");
      await evaluate(button('Cancelar')); await waitFor("!document.querySelector('[role=dialog]')");
      results.push({path,role,verified:true,edit:true,discard:true,retry:true,secretPreserved:true,createCancel:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (collectionFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/collections'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/collections'; collectionWrites=[];
      collectionRows=Array.from({length:52},(_,i)=>({id:'collection-'+i,storefront_id:'store-qa',
        name:'Colección QA'+String(i).padStart(2,'0'),slug:'coleccion-qa'+i,collection_mode:'manual',rule_match:'all',is_visible:true}));
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('#collection-search') && document.body.innerText.includes('Colección QA00')");
      const root="document.querySelector('app-ecommerce-collections')";
      await evaluate(root+".querySelector('app-panel-pagination nav > button:last-child').click()");
      await waitFor(root+".innerText.includes('QA25')");
      await evaluate(root+".querySelector('app-panel-pagination nav > button:first-child').click()");
      await waitFor(root+".innerText.includes('QA00')");
      await evaluate("(() => {const e=document.querySelector('#collection-search');e.value='QA02';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));})()");
      await waitFor(root+".innerText.includes('QA02') && !"+root+".innerText.includes('QA00')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('colecciones-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      const button=label=>"[..."+root+".querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+").click()";
      await evaluate(button('Editar')); await waitFor(root+".innerText.includes('Abrir configuracion')");
      await evaluate(button('Abrir configuracion'));
      const setName="(() => {const e="+root+".querySelector('[aria-label=Nombre]');e.value='Colección editada QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()";
      await evaluate(setName); await evaluate(button('Volver al listado'));
      await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(button('Guardar cambios')); await waitFor("!!document.querySelector('.swal2-icon.swal2-error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await waitFor(root+".innerText.includes('Guardar cambios')");
      await evaluate(button('Guardar cambios')); await waitFor("!!document.querySelector('.swal2-icon.swal2-success')");
      assert.equal(collectionWrites.filter(w=>w.path.endsWith('/rules')).length,2);
      await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(button('Volver al listado')); await waitFor("!!document.querySelector('#collection-search')");
      results.push({path,role,verified:true,search:true,pagination:true,discard:true,ruleRetry:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (promotionFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/promotions'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/promotions'; promotionWrites=[];
      promotionRows=Array.from({length:52},(_,i)=>({id:'promotion-'+i,storefront_id:'store-qa',
        name:'Campaña QA'+String(i).padStart(2,'0'),method:'AUTOMATIC',promotion_type:'AMOUNT_OFF',
        target_type:'ORDER',discount_type:'PERCENT',discount_value:15,priority:0,is_enabled:i%2===0}));
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('#promotion-search') && document.body.innerText.includes('Campaña QA00')");
      const list="document.querySelector('app-ecommerce-promotions .promotion-list')";
      await evaluate("document.querySelector('app-ecommerce-promotions app-panel-pagination nav > button:last-child').click()");
      await waitFor(list+"?.innerText.includes('QA25')");
      await evaluate("document.querySelector('app-ecommerce-promotions app-panel-pagination nav > button:first-child').click()");
      await waitFor(list+"?.innerText.includes('QA00')");
      const input=(selector,value)=>evaluate("(() => {const e=document.querySelector("+JSON.stringify(selector)+");e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await input('#promotion-search','QA02'); await evaluate("document.querySelector('#promotion-search').dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))");
      await waitFor(list+"?.innerText.includes('QA02') && !"+list+"?.innerText.includes('QA00')");
      await input('#promotion-name','Campaña nueva QA');
      await evaluate("document.querySelector('input[name=discount_target_group][value=ORDER]').click()");
      const submit="document.querySelector('app-ecommerce-promotions form button[type=submit]').click()";
      await evaluate(submit); await waitFor("!!document.querySelector('app-ecommerce-promotions [role=alert]')");
      assert.equal(await evaluate("!!document.querySelector('.swal2-container')"),false);
      await evaluate(submit); await waitFor("document.querySelector('#promotion-name')?.value==='' && !document.querySelector('app-ecommerce-promotions [role=alert]')");
      assert.equal(promotionWrites.length,2); assert.deepEqual(promotionWrites[0].payload,promotionWrites[1].payload);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        const name=path.replace(/[^a-z0-9]+/gi,'-')+'-'+role;
        await capturePanel('promociones-'+name,width,send,evaluate);
        await evaluate("document.querySelector('app-ecommerce-promotions .promotion-list').scrollIntoView({block:'center',behavior:'instant'})");
        await sleep(400);
        const shot=await send('Page.captureScreenshot',{format:'png'});
        await writeFile(join(dir,'promociones-lista-'+name+'-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
      await evaluate("[...document.querySelectorAll('app-ecommerce-promotions .promotion-row button')].find(b=>b.textContent.trim()==='Editar').click()");
      await waitFor("document.querySelector('#promotion-name')?.value==='Campaña QA02'");
      await evaluate("[...document.querySelectorAll('app-ecommerce-promotions button')].find(b=>b.textContent.trim()==='Cancelar').click()");
      const action=label=>"[...document.querySelectorAll('app-ecommerce-promotions .promotion-row button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+").click()";
      await evaluate(action('Duplicar')); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(action('Duplicar')); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("document.querySelector('app-ecommerce-promotions').innerText.includes('Editar promoción')");
      await evaluate("[...document.querySelectorAll('app-ecommerce-promotions button')].find(b=>b.textContent.trim()==='Cancelar').click()");
      await evaluate(action('Desactivar')); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container') && "+list+"?.innerText.includes('Desactivada')");
      assert.equal(promotionWrites.at(-1).method,'DELETE');
      results.push({path,role,verified:true,search:true,pagination:true,retry:true,editCancel:true,duplicate:true,disable:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (couponFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/coupons'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/coupons'; couponWrites=[];
      couponRows=Array.from({length:52},(_,i)=>({id:'coupon-'+i,storefront_id:'store-qa',
        code:'QA'+String(i).padStart(2,'0'),discount_type:'PERCENT',value:10,minimum_amount:0,
        starts_at:null,ends_at:null,is_enabled:i%2===0,is_active:true}));
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('#coupon-search') && document.body.innerText.includes('QA00')");
      await evaluate("document.querySelector('app-ecommerce-coupons app-panel-pagination nav > button:last-child').click()");
      await waitFor("document.querySelector('app-ecommerce-coupons table')?.innerText.includes('QA25')");
      await evaluate("document.querySelector('app-ecommerce-coupons app-panel-pagination nav > button:first-child').click()");
      await waitFor("document.querySelector('app-ecommerce-coupons table')?.innerText.includes('QA00')");
      const input=(selector,value)=>evaluate("(() => {const e=document.querySelector("+JSON.stringify(selector)+");e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await input('#coupon-search','QA02'); await evaluate("document.querySelector('#coupon-search').dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}))");
      await waitFor("document.querySelector('app-ecommerce-coupons table')?.innerText.includes('QA02') && !document.querySelector('app-ecommerce-coupons table')?.innerText.includes('QA00')");
      await input('#coupon-code','NUEVOQA'); await input('#coupon-value','101');
      await evaluate("document.querySelector('app-ecommerce-coupons form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
      await waitFor("document.body.innerText.includes('no puede superar 100')");
      await input('#coupon-value','15');
      const submit="document.querySelector('app-ecommerce-coupons form button[type=submit]').click()";
      await evaluate(submit); await waitFor("document.body.innerText.includes('Servicio temporalmente no disponible') || !!document.querySelector('app-ecommerce-coupons [role=alert]')");
      assert.equal(await evaluate("!!document.querySelector('.swal2-container')"),false);
      await evaluate(submit); await waitFor("document.querySelector('#coupon-code')?.value==='' && !document.querySelector('app-ecommerce-coupons [role=alert]')");
      assert.equal(couponWrites.length,2); assert.deepEqual(couponWrites[0].payload,couponWrites[1].payload);
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('cupones-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
        await evaluate("document.querySelector('app-ecommerce-coupons table').scrollIntoView({block:'center',behavior:'instant'})");
        await sleep(400);
        const shot=await send('Page.captureScreenshot',{format:'png'});
        await writeFile(join(dir,'cupones-lista-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role+'-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
      await evaluate("[...document.querySelectorAll('app-ecommerce-coupons table button')].find(b=>b.textContent.trim()==='Editar').click()");
      await waitFor("document.querySelector('#coupon-code')?.value==='QA02'");
      await evaluate("[...document.querySelectorAll('app-ecommerce-coupons button')].find(b=>b.textContent.trim()==='Cancelar').click()");
      const disable="[...document.querySelectorAll('app-ecommerce-coupons table button')].find(b=>b.textContent.trim()==='Desactivar').click()";
      await evaluate(disable); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate(disable); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container') && document.querySelector('app-ecommerce-coupons table')?.innerText.includes('Desactivado')");
      assert.equal(couponWrites.at(-1).method,'DELETE');
      results.push({path,role,verified:true,search:true,pagination:true,validation:true,retry:true,editCancel:true,disable:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (settingsRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/settings'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const page of ['settings','store']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/'+page; brandingWrites.length=0; domainWrites.length=0; settingsDomain=null;
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      const button=(label,scope='app-ecommerce-settings')=>"[...document.querySelectorAll("+JSON.stringify(scope+' button')+")].find(b=>b.textContent.trim()==="+JSON.stringify(label)+")";
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        ' && !!('+button('Guardar configuracion')+') && !('+button('Guardar configuracion')+').disabled');
      const input=(selector,value)=>evaluate("(() => {const e=document.querySelector("+JSON.stringify(selector)+");e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await input('[aria-label="Nombre de tienda"]','Tienda modificada QA');
      const save='('+button('Guardar configuracion')+').click()';
      await evaluate(save); await waitFor("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup').innerText.includes('Error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Nombre de tienda\"]').value"),'Tienda modificada QA');
      await evaluate(save); await waitFor("!!document.querySelector('.swal2-success')");
      assert.equal(brandingWrites.length,2); assert.deepEqual(brandingWrites[0],brandingWrites[1]);
      await waitFor("!document.querySelector('.swal2-container')");
      await evaluate('('+button('Administrar dominios')+').click()'); await waitFor("!!document.querySelector('[role=dialog][aria-label=\"Administrar dominios\"]')");
      await input('[aria-label="Dominio"]','tienda.example.test');
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Agregar dominio').click()");
      await waitFor("document.querySelector('[role=dialog]')?.innerText.includes('qa-token')");
      await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(domainWrites.length,1); assert.equal(domainWrites[0].domain,'tienda.example.test');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('dominios-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      await evaluate("(() => {const e=document.querySelector('[aria-label=Dominio]');e.value='pendiente.example.test';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await evaluate("document.querySelector('[role=dialog] button')?.click()"); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate("document.querySelector('[role=dialog] button')?.click()"); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('[role=dialog]')");
      results.push({path,role,verified:true,saveRetry:true,domainInstructions:true,discard:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (checkoutRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/checkout'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/checkout'; brandingWrites.length=0;
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && !!document.querySelector('[aria-label=\"Impuesto (%)\"]')");
      const tax=value=>evaluate("(() => {const e=document.querySelector('[aria-label=\"Impuesto (%)\"]');e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      const button=label=>"[...document.querySelectorAll('app-ecommerce-checkout button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+")";
      await tax('101'); await waitFor("!!document.querySelector('app-ecommerce-checkout [role=alert]')");
      assert.equal(await evaluate('('+button('Guardar checkout')+').disabled'),true);
      await evaluate('('+button('Restaurar valores guardados')+').click()');
      await waitFor("!document.querySelector('app-ecommerce-checkout [role=alert]')");
      await tax('19'); await waitFor("!document.querySelector('[aria-label=\"Impuesto (%)\"]').disabled");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('checkout-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      const save='('+button('Guardar checkout')+').click()';
      await evaluate(save); await waitFor("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup').innerText.includes('Error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Impuesto (%)\"]').value"),'19');
      await evaluate(save); await waitFor("!!document.querySelector('.swal2-success')");
      assert.equal(brandingWrites.length,2); assert.deepEqual(brandingWrites[0],brandingWrites[1]);
      results.push({path,role,verified:true,invalidBlocked:true,reset:true,retry:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
  } else if (contentRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/seo'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=process.env.LUMEFY_CONTENT_RESUME
      ? JSON.parse(await readFile(join(dir,'roles.json'),'utf8')) : [];
    for(const kind of ['seo','home','home-legacy']) for(const base of ['/commerce','/apps/ecommerce']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      const path=base+'/'+kind, root='app-ecommerce-'+(kind==='home-legacy'?'home':kind);
      if(results.some(r=>r.path===path && r.role===role && r.verified)) continue;
      brandingWrites.length=0;
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      const button=(label,scope=root)=>"[...document.querySelectorAll("+JSON.stringify(scope+' button')+")].find(b=>b.textContent.trim()==="+JSON.stringify(label)+")";
      const open=button(kind==='seo'?'Editar SEO':'Editar inicio');
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+' && !!('+open+')');
      const edit=async()=>{
        await evaluate('('+open+').click()'); await waitFor("!!document.querySelector('[role=dialog]')");
        if(kind!=='seo') {
          const add=button('Agregar slide','[role=dialog]');
          await waitFor("(() => {if(document.querySelector('[role=dialog] .home-editor-item')) return true; ("+add+")?.click(); return false;})()");
        }
        const selector=kind==='seo'?'[aria-label="Título SEO"]':'[role=dialog] [aria-label="Título"]';
        await waitFor('!!document.querySelector('+JSON.stringify(selector)+')');
        await evaluate("(() => {const e=document.querySelector("+JSON.stringify(selector)+");e.value='Contenido QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      };
      await edit();
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('contenido-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      const cancel=button('Cancelar','[role=dialog]');
      await evaluate('('+cancel+').click()'); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate('('+cancel+').click()'); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.swal2-container')");
      await edit();
      const save=button(kind==='seo'?'Guardar SEO':'Guardar cambios','[role=dialog]');
      await evaluate('('+save+').click()'); await waitFor("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup').innerText.includes('Error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      await evaluate('('+save+').click()'); await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(brandingWrites.length,2); assert.deepEqual(brandingWrites[0],brandingWrites[1]);
      results.push({path,role,verified:true,discard:true,retry:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (brandingRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/commerce/branding'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const path of ['/commerce/branding','/apps/ecommerce/branding']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
      brandingWrites.length=0;
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+
        " && [...document.querySelectorAll('app-ecommerce-branding button')].some(b=>b.textContent.includes('Editar identidad'))");
      const open="[...document.querySelectorAll('app-ecommerce-branding button')].find(b=>b.textContent.includes('Editar identidad')).click()";
      await evaluate(open); await waitFor("!!document.querySelector('[aria-label=\"Telefono de soporte\"]')");
      assert.equal(await evaluate("!!document.querySelector('app-ecommerce-branding input[type=search], app-ecommerce-branding [role=search]')"),false);
      const phone=()=>evaluate("(() => {const e=document.querySelector('[aria-label=\"Telefono de soporte\"]');e.value='555 QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      await phone();
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('identidad-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Cancelar').click()");
      await waitFor("!!document.querySelector('.swal2-cancel')"); await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-container') && !!document.querySelector('[role=dialog]')");
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Cancelar').click()");
      await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.swal2-container')");
      await evaluate(open); await waitFor("!!document.querySelector('[aria-label=\"Telefono de soporte\"]')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Telefono de soporte\"]').value"),'');
      await phone();
      const save="[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Guardar cambios').click()";
      await evaluate(save); await waitFor("!!document.querySelector('.swal2-confirm') && document.querySelector('.swal2-popup').innerText.includes('Error')");
      await evaluate("document.querySelector('.swal2-confirm').click()"); await waitFor("!document.querySelector('.swal2-container')");
      assert.equal(await evaluate("document.querySelector('[aria-label=\"Telefono de soporte\"]').value"),'555 QA');
      await evaluate(save); await waitFor("!document.querySelector('[role=dialog]')");
      assert.equal(brandingWrites.length,2); assert.deepEqual(brandingWrites[0],brandingWrites[1]);
      results.push({path,role,verified:true,discard:true,retry:true,noSearch:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
  } else if (formCollectionsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const paths=['/products/create','/products/edit/:id','/categories/create','/purchasing/orders/add',
      '/purchasing/pricelists/add','/purchasing/pricelists/edit/:id','/returns/new','/inventory/movement'];
    const cases=matrix.rows.filter(r=>r.tarea==='paginación' && paths.includes(r.ruta) && r.evidenciaRol?.coincide);
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const test of cases) {
      const path=panelTestPath(test.ruta), result={path:test.ruta,role:test.rol,verified:false};
      try {
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===test.rol)))+")");
        await send('Page.navigate',{url:origin+path});
        await waitFor('window.__qaRole==='+JSON.stringify(test.rol)+' && location.pathname==='+JSON.stringify(path)+
          " && !!document.querySelector('app-panel-header h1')");
        await sleep(800);
        const state=await evaluate(`(() => {
          const root=document.querySelector('.page-wrapper') || document.body;
          const visible=e=>!!e.getBoundingClientRect().width && !!e.getBoundingClientRect().height;
          return {fields:[...root.querySelectorAll('input,select,textarea')].filter(visible).length,
            pagination:[...root.querySelectorAll('app-panel-pagination,ngb-pagination,.pagination,.panel-pagination')].filter(visible).length};
        })()`);
        if(!state.fields || state.pagination) throw new Error('Estado '+JSON.stringify(state));
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('sin-pagina-'+test.ruta.replace(/[^a-z0-9]+/gi,'-')+'-'+test.rol,width,send,evaluate);
        }
        Object.assign(result,{verified:true,noPagination:true,fields:state.fields});
      } catch(error) {result.error=String(error.message||error).slice(0,240);}
      results.push(result);
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (salesGuardFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const cases=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/UI16/ventas-guardado-201/roles.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/sales'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}'); window.__qaSalesRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const {path,role} of cases) {
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
      await send('Page.navigate',{url:origin+path});
      await waitFor('window.__qaSalesRole==='+JSON.stringify(role)+' && location.pathname==='+JSON.stringify(path)+" && !!document.querySelector('#saleNotes') && !document.querySelector('#saleNotes').disabled");
      await evaluate("(() => {const e=document.querySelector('#saleNotes');e.value='Nota sin guardar QA';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
      assert.equal(await evaluate("!!document.querySelector('app-sales-form app-panel-pagination, app-sales-form ngb-pagination, app-sales-form .pagination, app-sales-form .panel-pagination')"),false);
      const cancel="document.querySelector('app-sales-form button')";
      await evaluate(cancel+'.click()');
      await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-container') && document.querySelector('#saleNotes')?.value==='Nota sin guardar QA'");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('venta-guard-'+path.replace(/[^a-z0-9]+/gi,'-')+'-'+role,width,send,evaluate);
      }
      await evaluate(cancel+'.click()'); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor("location.pathname==='/sales'");
      results.push({path,role,verified:true,stay:true,discard:true,noPagination:true});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
  } else if (navigationRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    await send('Page.navigate',{url:origin+'/commerce/navigation'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const path of ['/commerce/navigation','/apps/ecommerce/navigation']) for(const role of ['ADMINISTRADOR','GERENCIA']) {
    navigationWrites.length=0; navigationId=0; navigationItems.clear();
    await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===role)))+")");
    await send('Page.navigate',{url:origin+path});
    await waitFor("!!document.querySelector('app-ecommerce-navigation button[appPanelAction], app-ecommerce-navigation .section-header button') && document.body.innerText.includes('Nuevo item')");
    await waitFor("(() => {if(document.querySelector('[role=dialog] input[aria-label=Titulo]')) return true; document.querySelector('app-ecommerce-navigation .section-header button')?.click(); return false;})()");
    assert.equal(await evaluate("document.querySelector('[role=dialog] .navigation-modal__footer button:last-child').disabled"),true);
    const setInput=async (selector,value)=>evaluate("(() => {const e=document.querySelector("+JSON.stringify(selector)+");e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await setInput('[role=dialog] input[aria-label=Titulo]','Grupo QA');
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('menu-' + path.replace(/[^a-z0-9]+/gi,'-') + '-' + role,width,send,evaluate);
    }
    await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.includes('Cancelar')).click()");
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!!document.querySelector('[role=dialog]') && !document.querySelector('.swal2-container')");
    for(const label of ['Hijo uno','Hijo dos']) {
      await evaluate("[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.includes('Agregar hijo')).click()");
      await waitFor("document.querySelectorAll('.navigation-child-card').length==="+(label==='Hijo uno'?1:2));
      await setInput('.navigation-child-card:last-child input[aria-label=Titulo]',label);
      await evaluate("(() => {const e=document.querySelector('.navigation-child-card:last-child select[aria-label=Tipo]');e.value='url';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await waitFor("!!document.querySelector('.navigation-child-card:last-child input[aria-label=Enlace]')");
      await setInput('.navigation-child-card:last-child input[aria-label=Enlace]','/qa');
    }
    await waitFor("!document.querySelector('[role=dialog] .navigation-modal__footer button:last-child').disabled");
    await evaluate("document.querySelector('[role=dialog] .navigation-modal__footer button:last-child').click()");
    await waitFor("!!document.querySelector('.swal2-popup .swal2-confirm') && document.querySelector('.swal2-popup').innerText.includes('Error')");
    assert.equal(navigationWrites.length,3, JSON.stringify(navigationWrites) + ' ' + await evaluate("document.querySelector('.swal2-popup')?.innerText"));
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!!document.querySelector('[role=dialog] .navigation-modal__footer button:last-child') && !document.querySelector('.swal2-container')");
    await evaluate("document.querySelector('[role=dialog] .navigation-modal__footer button:last-child').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.deepEqual(navigationWrites.map(w=>[w.method,w.label]),[
      ['POST','Grupo QA'],['POST','Hijo uno'],['POST','Hijo dos'],
      ['PUT','Grupo QA'],['PUT','Hijo uno'],['POST','Hijo dos']
    ]);
    await waitFor("document.querySelector('app-ecommerce-navigation')?.innerText.includes('Grupo QA')");
    await setInput('[aria-label="Buscar elementos de navegación"]','Hijo uno');
    await waitFor("document.querySelector('app-ecommerce-navigation table tbody')?.innerText.includes('Hijo uno') && !document.querySelector('app-ecommerce-navigation table tbody')?.innerText.includes('Hijo dos')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('menu-lista-' + path.replace(/[^a-z0-9]+/gi,'-') + '-' + role,width,send,evaluate);
    }
    await evaluate("[...document.querySelectorAll('app-ecommerce-navigation table tbody button')].find(b=>b.textContent.trim()==='Eliminar')?.click()");
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-container')");
    assert.equal(navigationWrites.filter(w=>w.method==='DELETE').length,0);
    await evaluate("[...document.querySelectorAll('app-ecommerce-navigation table tbody button')].find(b=>b.textContent.trim()==='Eliminar')?.click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("!document.querySelector('app-ecommerce-navigation table tbody') || !document.querySelector('app-ecommerce-navigation table tbody').innerText.includes('Hijo uno')");
    assert.equal(navigationWrites.filter(w=>w.method==='DELETE').length,1);
    results.push({path,role,verified:true,cancelDiscard:true,retry:true,writes:[...navigationWrites]});
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE==='UI16_DENIED_ACTIONS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/access-denied'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const test of matrix.rows.filter(r=>r.ruta==='/access-denied' && r.tarea==='acciones')) {
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(matrix.roles.find(r=>r.name===test.rol)))+")");
      await send('Page.navigate',{url:origin+'/access-denied?forbidden=manage_company'});
      await waitFor("document.body.innerText.includes('gestionar la empresa') && !!document.querySelector('app-access-denied a')");
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('acceso-'+test.rol,width,send,evaluate);
      }
      await evaluate("document.querySelector('app-access-denied a').click()");
      await waitFor("location.pathname==='/profile/view' && !!document.querySelector('.page-wrapper')");
      results.push({role:test.rol,verified:true,message:true,authorizedReturn:true});
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
  } else if (referenceRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/brands'}); await waitFor('location.origin==='+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',currency:'COP'}}));
    `});
    const results=[];
    for(const roleName of ['GERENCIA','CAJA','SUPERVISOR','INVENTARIO_COMPRAS']) {
      const role=matrix.roles.find(r=>r.name===roleName), manage=!!(role.permissions.all || role.permissions.manage_inventory);
      for(const [path,prefix] of [['/brands','brand'],['/units-of-measure','uom']]) {
        const result={path,role:roleName,manage,verified:false};
        try {
          await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
          await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
          await send('Page.navigate',{url:origin+path});
          await waitFor('location.pathname==='+JSON.stringify(path)+" && !!document.querySelector('table tbody tr')");
          if(manage) {
            await evaluate("[...document.querySelectorAll('app-panel-header button')].find(b=>b.innerText.includes('Nueva')).click()");
            await waitFor('!!document.querySelector('+JSON.stringify('#'+prefix+'-name')+')');
            const fill=value=>evaluate(`(() => {const e=document.querySelector('#${prefix}-name');
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
              e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
            const submit=()=>evaluate("document.querySelector('form button[type=submit]').click()");
            const confirm=async()=>{await waitFor("!!document.querySelector('.swal2-confirm')"); await evaluate("document.querySelector('.swal2-confirm').click()");};
            await fill('Nueva referencia QA'); await submit(); await confirm();
            await waitFor("document.querySelector('table')?.innerText.includes('Nueva referencia QA') && !document.querySelector('form')");
            await evaluate("[...document.querySelectorAll('button[aria-label^=\"Editar\"]')].find(b=>b.getBoundingClientRect().width).click()");
            await waitFor('!!document.querySelector('+JSON.stringify('#'+prefix+'-name')+')');
            await fill('Referencia editada QA'); await submit(); await confirm();
            await waitFor("document.querySelector('table')?.innerText.includes('Referencia editada QA') && !document.querySelector('form')");
            const remove=()=>evaluate("[...document.querySelectorAll('button[aria-label^=\"Eliminar\"]')].find(b=>b.getBoundingClientRect().width).click()");
            await remove(); await waitFor("!!document.querySelector('.swal2-cancel')");
            await evaluate("document.querySelector('.swal2-cancel').click()");
            await waitFor("!document.querySelector('.swal2-popup')");
            for(const width of [360,768,1440]) {
              await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
              await capturePanel(prefix+'-'+roleName,width,send,evaluate);
            }
            await remove(); await confirm();
            await waitFor("document.querySelector('.swal2-title')?.textContent==='Eliminada'");
            await evaluate("document.querySelector('.swal2-confirm').click()");
            await waitFor("!document.querySelector('table')?.innerText.includes('Referencia editada QA')");
            Object.assign(result,{created:true,edited:true,cancelDelete:true,deleted:true});
          } else {
            assert.equal(await evaluate("!!document.querySelector('#brand-name,#uom-name')"),false);
            assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.getBoundingClientRect().width && /^(Nueva marca|Nueva unidad|Editar|Eliminar)$/.test(b.innerText.trim()))"),false);
            for(const width of [360,768,1440]) {
              await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
              await capturePanel(prefix+'-'+roleName,width,send,evaluate);
            }
            Object.assign(result,{readOnly:true});
          }
          result.verified=true; result.widths=[360,768,1440];
        } catch(error) {result.error=String(error.message||error).slice(0,240);}
        results.push(result); await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
      }
    }
    console.log('Referencias por rol: '+results.filter(r=>r.verified).length+'/'+results.length);
  } else if (branchListRolesFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const roles=new Map(matrix.roles.map(r=>[r.name,r]));
    await send('Page.navigate',{url:origin+'/sales'});
    await wait(()=>evaluate('location.origin==='+JSON.stringify(origin)),'origen');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    `});
    const results=[];
    for(const test of matrix.rows.filter(r=>r.tarea==='lista y búsqueda' && ['/branches','/management/branches'].includes(r.ruta))) {
      const result={path:test.ruta,role:test.rol,verified:false};
      try {
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(roles.get(test.rol)))+")");
        await send('Page.navigate',{url:origin+test.ruta});
        await wait(()=>evaluate('location.pathname==='+JSON.stringify(test.ruta)+" && document.body.innerText.includes('Sucursal QA 00')"),'lista '+test.ruta);
        const page=label=>evaluate(`[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes(${JSON.stringify(label)})).click()`);
        await page('Siguiente'); await wait(()=>evaluate("document.body.innerText.includes('Fallo QA')"),'segunda página');
        await page('Anterior'); await wait(()=>evaluate("document.body.innerText.includes('Sucursal QA 00')"),'primera página');
        await evaluate(`(() => {const e=document.querySelector('#branch-search');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Sucursal QA 50');
          e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
        await wait(()=>evaluate("document.body.innerText.includes('Sucursal QA 50')"),'búsqueda');
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('sucursales-'+test.ruta.replace(/[^a-z0-9]+/gi,'-')+'-'+test.rol,width,send,evaluate);
        }
        await evaluate("document.querySelector('a[aria-label=\"Editar sucursal Sucursal QA 50\"]').click()");
        await wait(()=>evaluate("document.querySelector('#branch-name')?.value==='Sucursal QA 50'"),'edición');
        Object.assign(result,{verified:true,search:true,pagination:true,edit:true,widths:[360,768,1440]});
      } catch(error) {result.error=String(error.message||error).slice(0,240);}
      results.push(result);
      await writeFile(join(dir,'roles.json'),JSON.stringify(results,null,2));
    }
    console.log('Sucursales por rol: '+results.filter(r=>r.verified).length+'/'+results.length);
  } else if (branchListFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/branches'});
    await waitFor("document.body.innerText.includes('Sucursal QA 00')");
    const page=label=>evaluate(`[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes(${JSON.stringify(label)})).click()`);
    await page('Siguiente'); await waitFor("document.body.innerText.includes('Fallo QA')");
    await page('Anterior'); await waitFor("document.body.innerText.includes('Sucursal QA 00')");
    await evaluate(`(() => {const e=document.querySelector('#branch-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Fallo');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await waitFor("document.body.innerText.includes('No se pudieron cargar las sucursales.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.body.innerText.includes('Fallo QA') && !document.body.innerText.includes('No se pudieron cargar')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('sucursales-busqueda',width,send,evaluate);
    }
    await evaluate("document.querySelector('a[aria-label=\"Editar sucursal Fallo QA\"]').click()");
    await waitFor("document.querySelector('#branch-name')?.value==='Fallo QA'");
    assert.ok(branchSearchReads>=2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,search:true,pagination:true,retry:true,editBeyondFirstPage:true,widths:[360,768,1440]},null,2));
  } else if (supplierRecoveryFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/suppliers/add'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar las listas de costos.')");
    assert.equal(await evaluate("document.querySelector('app-supplier-form button[type=submit]').disabled"),true);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar listas').click()");
    await waitFor("!!document.querySelector('#panel-supplier-form-price_list_id option[value=cost-qa]')");
    await evaluate(`(() => {const e=document.querySelector('#panel-supplier-form-name');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Proveedor recuperación QA');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const submit=()=>evaluate("document.querySelector('app-supplier-form button[type=submit]').click()");
    await submit(); await waitFor("document.body.innerText.includes('Servicio temporalmente no disponible.')");
    assert.equal(await evaluate("document.querySelector('#panel-supplier-form-name').value"),'Proveedor recuperación QA');
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('proveedor-recuperacion',width,send,evaluate);
    }
    await submit(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/purchasing/suppliers'");
    assert.equal(supplierRecoveryWrites.length,2); assert.equal(supplierRecoveryWrites[1].name,'Proveedor recuperación QA');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,priceRetry:true,saveRetry:true,retained:true,widths:[360,768,1440]},null,2));
  } else if (branchLoadFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/management/branches/edit/branch-qa'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar los datos guardados de la sucursal.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.querySelector('#branch-name')?.value==='Sucursal fuera de primera página QA'");
    assert.equal(branchLoadReads,2);
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('sucursal-edicion',width,send,evaluate);
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,detailById:true,loadRetry:true,widths:[360,768,1440]},null,2));
  } else if (branchSaveFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/management/branches/create'});
    await waitFor("!!document.querySelector('#branch-name')");
    await evaluate(`(() => {const e=document.querySelector('#branch-name');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Sucursal guardada QA');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const submit=()=>evaluate("document.querySelector('app-branch-form button[type=submit]').click()");
    await submit(); await waitFor("document.querySelector('[role=alert]')?.innerText.includes('Servicio temporalmente')");
    assert.equal(await evaluate("document.querySelector('#branch-name').value"),'Sucursal guardada QA');
    await submit(); await waitFor("location.pathname==='/management/branches'");
    assert.equal(branchWrites.length,2); assert.equal(branchWrites[1].name,'Sucursal guardada QA');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,failedSave:true,retry:true,oneSuccessfulWrite:true,aliasReturn:true},null,2));
  } else if (branchDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    for(const base of ['/management/branches','/branches']) {
      await send('Page.navigate',{url:origin+base+'/create'});
      await waitFor("!!document.querySelector('#branch-name')");
      await evaluate(`(() => {const e=document.querySelector('#branch-name');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Sucursal QA');
        e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      if(base==='/management/branches') for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('sucursal',width,send,evaluate);
      }
      const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await cancel(); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#branch-name')?.value==='Sucursal QA'");
      await cancel(); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor('location.pathname==='+JSON.stringify(base));
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,aliases:true,stay:true,discard:true,widths:[360,768,1440]},null,2));
  } else if (userFormFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/users/new'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar los roles disponibles.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar roles').click()");
    await waitFor("!!document.querySelector('#panel-user-form-full_name') && [...document.querySelectorAll('#panel-user-form-role_id option')].some(o=>o.textContent.includes('Ventas QA'))");
    await evaluate(`(() => {const e=document.querySelector('#panel-user-form-full_name');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Usuario borrador');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('usuario',width,send,evaluate);
    }
    const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await cancel(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#panel-user-form-full_name')?.value==='Usuario borrador'");
    await cancel(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/users'");
    await send('Page.navigate',{url:origin+'/users/edit/user-qa'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar los datos del usuario.')");
    assert.equal(await evaluate("document.querySelector('app-user-form button[type=submit]').disabled"),true);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.querySelector('#panel-user-form-full_name')?.value==='Usuario QA'");
    assert.equal(userFormReads,2); assert.ok(userRoleReads>=2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,stay:true,discard:true,loadRetry:true,rolesRetry:true,widths:[360,768,1440]},null,2));
  } else if (priceSearchFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const type=term=>evaluate(`(() => {const select=[...document.querySelectorAll('ng-select')].at(-1);
      if(!select.classList.contains('ng-select-opened')) select.querySelector('.ng-select-container').click();
      const e=select.querySelector('.ng-input input'); e.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(term)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/purchasing/pricelists/edit/price-qa'});
    await waitFor("document.body.innerText.includes('Producto inicial QA') && !!document.querySelector('ng-select')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar excepción')).click()");
    await waitFor("document.querySelectorAll('ng-select').length===2");
    await evaluate("[...document.querySelectorAll('ng-select .ng-select-container')].at(-1).click()");
    await waitFor("!!document.querySelector('ng-select .ng-input input')");
    await type('fallo');
    await waitFor("document.body.innerText.includes('Error de búsqueda')");
    await type('SKU-102');
    await waitFor("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Producto remoto QA'))");
    await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Producto remoto QA')).click()");
    await waitFor("[...document.querySelectorAll('ng-select .ng-value-label')].some(e=>e.innerText.includes('Producto remoto QA'))");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("[...document.querySelectorAll('ng-select')].at(-1).scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(400);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'lista-precios-busqueda-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    assert.equal(priceSearchFailures,1);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,restored:true,remoteSearch:true,retry:true,selection:true,widths:[360,768,1440]},null,2));
  } else if (priceDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/pricelists/add'});
    await waitFor("!!document.querySelector('#panel-pricelist-form-name')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar proveedor')).click()");
    await waitFor("!!document.querySelector('.source-rule-card')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('lista-precios',width,send,evaluate);
    }
    const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await cancel(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && !!document.querySelector('.source-rule-card')");
    await cancel(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/purchasing/pricelists'");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,sourceRuleDirty:true,stay:true,discard:true,widths:[360,768,1440]},null,2));
  } else if (clientEditRecovery) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/clients/edit/client-qa'});
    await waitFor("document.body.innerText.includes('No se pudieron cargar los datos del cliente.')");
    assert.equal(await evaluate("document.querySelector('app-client-form button[type=submit]').disabled"),true);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.querySelector('#panel-client-form-name')?.value==='Cliente de prueba'");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('cliente-recuperado',width,send,evaluate);
    }
    assert.equal(clientEditReads,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,failedLoad:true,retry:true,saveBlockedUntilLoaded:true,widths:[360,768,1440]},null,2));
  } else if (catalogClientDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    for (const [path, selector, name, destination] of [
      ['/categories/create','#panel-category-form-name','categoria','/categories'],
      ['/clients/new','app-client-form input[formControlName="name"]','cliente','/clients']
    ]) {
      await send('Page.navigate',{url:origin+path});
      await waitFor('!!document.querySelector('+JSON.stringify(selector)+')');
      await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Registro QA');
        e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel(name,width,send,evaluate);
      }
      const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
      await cancel(); await waitFor("!!document.querySelector('.swal2-cancel')");
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await waitFor("!document.querySelector('.swal2-popup') && document.querySelector("+JSON.stringify(selector)+")?.value==='Registro QA'");
      await cancel(); await waitFor("!!document.querySelector('.swal2-confirm')");
      await evaluate("document.querySelector('.swal2-confirm').click()");
      await waitFor('location.pathname==='+JSON.stringify(destination));
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,category:true,client:true,stay:true,discard:true,widths:[360,768,1440]},null,2));
  } else if (supplierDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/suppliers/add'});
    await waitFor("!!document.querySelector('#panel-supplier-form-name')");
    await evaluate(`(() => {const e=document.querySelector('#panel-supplier-form-name');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Proveedor QA');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('proveedor',width,send,evaluate);
    }
    const cancel=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await cancel(); await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && document.querySelector('#panel-supplier-form-name')?.value==='Proveedor QA'");
    await cancel(); await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/purchasing/suppliers'");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,stay:true,discard:true},null,2));
  } else if (purchaseDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/purchasing/orders/add'});
    await waitFor("document.body.innerText.includes('Agregar Producto')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar Producto')).click()");
    await waitFor("!!document.querySelector('form ng-select')");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('form ng-select').scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(500);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'compra-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await send('Emulation.setDeviceMetricsOverride',{width:720,height:450,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
    await sleep(500);
    const reflow=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(join(dir,'reflujo-720.png'),Buffer.from(reflow.data,'base64'));
    await evaluate("[...document.querySelectorAll('a,button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && location.pathname==='/purchasing/orders/add'");
    await evaluate("[...document.querySelectorAll('a,button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await waitFor("location.pathname==='/purchasing/orders'");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,addedLineProtected:true,stay:true,discard:true},null,2));
  } else if (transferDraftFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    const select=(id,value)=>evaluate(`(() => {const e=document.getElementById(${JSON.stringify(id)});
      e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate',{url:origin+'/inventory/transfers'});
    await waitFor("!!document.querySelector('#transferSourceBranch option[value=branch-qa]')");
    await evaluate("document.querySelector('app-inventory-transfers details summary').click()");
    await select('transferSourceBranch','branch-qa');
    await waitFor("!!document.querySelector('#transferSourceWarehouse option[value=warehouse-a]')");
    await select('transferSourceWarehouse','warehouse-a');
    await waitFor("!!document.querySelector('#transferProduct option[value=stock-qa]')");
    await select('transferDestinationBranch','branch-qa');
    await waitFor("!!document.querySelector('#transferDestinationWarehouse option[value=warehouse-b]')");
    await select('transferDestinationWarehouse','warehouse-b');
    await select('transferProduct','stock-qa');
    await evaluate(`(() => {const e=document.querySelector('#transferQuantity');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Crear borrador' && !b.disabled)");
    await evaluate("[...document.querySelectorAll('a')].find(a=>a.innerText.includes('Volver al inventario')).click()");
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await waitFor("!document.querySelector('.swal2-popup') && location.pathname==='/inventory/transfers'");
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("document.querySelector('#transferQuantity').scrollIntoView({block:'center',behavior:'instant'})");
      await sleep(500);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'borrador-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    const save=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Crear borrador').click()");
    await save(); await waitFor("!!document.querySelector('.alert-danger[role=alert]')");
    assert.equal(await evaluate("document.querySelector('#transferQuantity').value"),'2');
    await save(); await waitFor("document.body.innerText.includes('TR-NUEVO-QA')");
    assert.equal(transferDraftWrites,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,validation:true,recovery:true,created:true},null,2));
  } else if (transferReceiptRecovery) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/inventory/transfers'});
    await waitFor("document.body.innerText.includes('TR-QA-01')");
    await evaluate(`(() => {const e=[...document.querySelectorAll('input[aria-label^="Cantidad a recibir"]')].find(e=>e.offsetParent!==null);
      e.value='2';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Recibir' && !b.disabled && b.offsetParent!==null)");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Recibir' && !b.disabled && b.offsetParent!==null).click()");
    await waitFor("document.body.innerText.includes('No se pudo confirmar una recepción.') && document.body.innerText.includes('Ya revisé las cantidades')");
    assert.equal(transferReceipts,1);
    for(const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await evaluate("window.scrollTo({top:0,behavior:'instant'})");
      await sleep(500);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'recepcion-revision-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ya revisé las cantidades')).click()");
    await waitFor("!document.body.innerText.includes('No se pudo confirmar una recepción.')");
    assert.equal(transferReceipts,1);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,reconciled:true,noDuplicate:true},null,2));
  } else if (transferFlow) {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const waitFor = expression => wait(() => evaluate(expression), expression);
    await send('Page.navigate',{url:origin + '/inventory/transfers'});
    await waitFor("document.body.innerText.includes('TR-QA-01')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('TR-QA-26')");
    await evaluate("(() => { const e=document.querySelector('#transferSearch'); e.value='TR-QA-52'; e.dispatchEvent(new Event('input',{bubbles:true})); e.form.requestSubmit(); })()");
    await waitFor("document.body.innerText.includes('No se pudieron cargar los traslados.')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await waitFor("document.body.innerText.includes('TR-QA-52')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('traslados-busqueda',width,send,evaluate);
    }
    await evaluate("(() => {const e=[...document.querySelectorAll('input[aria-label^=\"Cantidad a recibir\"]')].find(e=>e.offsetParent!==null); e.value='-1'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='Recibir').every(b=>b.disabled)");
    await evaluate("(() => {const e=[...document.querySelectorAll('input[aria-label^=\"Cantidad a recibir\"]')].find(e=>e.offsetParent!==null); e.value='2'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await waitFor("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Recibir' && !b.disabled)");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Recibir' && !b.disabled).click()");
    await waitFor("document.body.innerText.includes('Recepción parcial')");
    assert.equal(transferReceipts,1); assert.equal(transferFailures,2);
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,pagination:true,searchRetry:true,
      receiptValidation:true,partialReceipt:true,reads:transferReads,widths:[360,768,1440]},null,2));
  } else if (warehouseFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
    const fill=(selector,value)=>evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const waitFor=expression=>wait(()=>evaluate(expression),expression);
    await send('Page.navigate',{url:origin+'/inventory/warehouses'});
    await waitFor("document.body.innerText.includes('Bodega Ágil 01') && document.body.innerText.includes('Ubicación Ágil 01')");
    await evaluate("[...document.querySelector('app-panel-pagination').querySelectorAll('button')].find(b=>b.innerText.includes('Siguiente')).click()");
    await waitFor("document.body.innerText.includes('Bodega Ágil 52')");
    await fill('#warehouse-search','bodega agil 01');
    await waitFor("document.body.innerText.includes('Bodega Ágil 01') && !document.body.innerText.includes('Bodega Ágil 52')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination')].at(-1).querySelectorAll('button')[1].click()");
    await waitFor("document.querySelector('table')?.innerText.includes('Ubicación Ágil 52')");
    await evaluate("[...document.querySelectorAll('app-panel-pagination')].at(-1).querySelectorAll('button')[0].click()");
    await fill('#location-search','ubicacion agil 52');
    await waitFor("document.querySelector('table')?.innerText.includes('Ubicación Ágil 52')");
    await fill('#location-search','');
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('bodegas',width,send,evaluate); }
    await click('#location-trigger');
    await waitFor("document.activeElement?.id==='location-name'");
    const save=()=>evaluate("document.querySelector('[role=dialog] .modal-footer button:last-child').click()");
    await save();
    await waitFor("document.body.innerText.includes('Completa el nombre y el código.')");
    assert.equal(locationWrites,0);
    await fill('#location-name','Preparación QA'); await fill('#location-code','PQA'); await save();
    await waitFor("document.body.innerText.includes('Servicio temporalmente no disponible.')");
    assert.equal(await evaluate("document.querySelector('#location-name').value"),'Preparación QA');
    await save(); await wait(()=>locationWrites===2,'ubicación guardada');
    await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.swal2-popup')");
    await click('#warehouse-trigger'); await waitFor("!!document.querySelector('#warehouse-name')");
    await fill('#warehouse-name','Bodega nueva QA'); await fill('#warehouse-code','NEW'); await save();
    await waitFor("document.body.innerText.includes('Servicio temporalmente no disponible.')");
    await save(); await wait(()=>warehouseWrites===2,'bodega guardada');
    await waitFor("!document.querySelector('[role=dialog]') && !document.querySelector('.swal2-popup')");
    await waitFor("document.body.innerText.includes('Bodega nueva QA')");
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,warehouses:warehouseRows.length,locations:locationRows.length,
      locationReads,warehouseWrites,locationWrites,search:true,pagination:true},null,2));
  } else if (templateListFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    templates.push(...Array.from({length:52},(_,i)=>({id:'template-'+i,code:'QA_'+i,name:'Plantilla Ágil '+String(i+1).padStart(2,'0'),
      type:'info',is_active:true,title_template:'Título QA',body_template:'Mensaje QA'})));
    await send('Page.navigate',{url:origin+'/admin/notifications/templates'});
    await wait(()=>evaluate("document.body.innerText.includes('Plantilla Ágil 01') && !!document.querySelector('app-panel-pagination')"),'lista de plantillas');
    const clickPage=label=>evaluate(`[...document.querySelectorAll('app-panel-pagination button')].find(b=>b.innerText.trim().includes(${JSON.stringify(label)})).click()`);
    await clickPage('Siguiente');
    await wait(()=>evaluate("document.body.innerText.includes('Plantilla Ágil 52') && document.body.innerText.includes('Página 2')"),'segunda página');
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('plantillas-pagina-2',width,send,evaluate); }
    await clickPage('Anterior');
    await wait(()=>evaluate("document.body.innerText.includes('Plantilla Ágil 01') && document.body.innerText.includes('Página 1')"),'página anterior');
    await evaluate("(() => {const e=document.querySelector('#template-search'); e.value='agil 52'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await wait(()=>evaluate("document.body.innerText.includes('Plantilla Ágil 52') && !document.body.innerText.includes('Plantilla Ágil 01')"),'búsqueda sin acentos');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,count:templates.length,next:true,previous:true,accentSearch:true},null,2));
  } else if (templateFlow) {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive:true });
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
    const waitFor = expression => wait(() => evaluate(expression), expression);
    const fill = (selector, value) => evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      if(!e)throw Error('Control ausente'); e.value=${JSON.stringify(value)};
      e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate', { url:origin + '/admin/notifications/templates' });
    await waitFor("document.body.innerText.includes('Crear primera plantilla')");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Crear primera plantilla')).click()");
    await waitFor("!!document.querySelector('#template-name')");
    await click('button[form=notification-template-form]');
    await waitFor("document.activeElement?.id === 'template-name' && document.body.innerText.includes('Escribe el nombre.')");
    assert.equal(templateWrites.length,0);
    await click('ngb-modal-window .modal-footer button[type=button]');
    await waitFor("!document.querySelector('ngb-modal-window')");
    assert.equal(templateWrites.length,0);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Crear primera plantilla')).click()");
    await waitFor("!!document.querySelector('#template-name')");
    await fill('#template-name','Plantilla QA'); await fill('#template-code','QA_NOTICE');
    await fill('#template-title','Título QA'); await fill('#template-body','Mensaje QA');
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    await sleep(250);
    await click('button[form=notification-template-form]');
    await waitFor("document.body.innerText.includes('Servicio temporalmente no disponible.')");
    try {
      await waitFor("document.activeElement === document.querySelector('#notification-template-form [role=alert]') && !document.querySelector('.swal2-popup')");
    } catch (error) {
      console.error('Estado del foco', await evaluate(`({active:document.activeElement?.outerHTML.slice(0,300),
        alert:document.querySelector('#notification-template-form [role=alert]')?.outerHTML.slice(0,300),
        swal:!!document.querySelector('.swal2-popup')})`));
      throw error;
    }
    assert.ok(await evaluate(`(() => {const a=document.querySelector('#notification-template-form [role=alert]').getBoundingClientRect();
      const b=document.querySelector('ngb-modal-window .modal-body').getBoundingClientRect();
      return a.top >= b.top && a.bottom <= b.bottom + 2;})()`), 'El aviso debe quedar visible en el diálogo móvil');
    assert.equal(await evaluate("document.querySelector('#template-body').value"),'Mensaje QA');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('plantilla-error',width,send,evaluate);
    }
    await click('button[form=notification-template-form]');
    await wait(() => templates.length === 1,'plantilla creada');
    await waitFor("!!document.querySelector('.swal2-confirm')"); await click('.swal2-confirm');
    await waitFor("!!document.querySelector('button[aria-label=\"Editar Plantilla QA\"]')");
    await fill('#template-search','sin coincidencias');
    await waitFor("document.body.innerText.includes('No hay plantillas que coincidan.')");
    await fill('#template-search','QA_NOTICE');
    await waitFor("!!document.querySelector('button[aria-label=\"Editar Plantilla QA\"]')");
    await click('button[aria-label="Editar Plantilla QA"]');
    await waitFor("document.querySelector('#template-name')?.value === 'Plantilla QA'");
    assert.equal(await evaluate("document.querySelector('#template-code').disabled"),true);
    await fill('#template-title','Título editado QA'); await click('button[form=notification-template-form]');
    await wait(() => templates[0].title_template === 'Título editado QA','plantilla editada');
    await waitFor("!!document.querySelector('.swal2-confirm')"); await click('.swal2-confirm');
    await waitFor("!document.querySelector('.swal2-popup') && !!document.querySelector('input[aria-label=\"Desactivar Plantilla QA\"]')");
    await click('input[aria-label="Desactivar Plantilla QA"]');
    await wait(() => templates[0].is_active === false,'plantilla desactivada');
    assert.deepEqual(templateWrites.map(w=>w.method),['POST','POST','PUT','PUT']);
    await writeFile(join(dir,'plantillas.json'),JSON.stringify({writes:templateWrites,templates},null,2));
    console.log('UI15: validación, error, reintento y edición de plantilla verificados.');
  } else if (notificationFlow) {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive:true });
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
    const waitFor = expression => wait(() => evaluate(expression), expression);
    const fill = (selector, value) => evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});
      if(!e)throw Error('Control ausente'); e.value=${JSON.stringify(value)};
      e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await send('Page.navigate', { url:origin + '/admin/notifications/send' });
    await waitFor("!!document.querySelector('#targetPlatform')");
    await click('#targetPlatform');
    await waitFor("document.body.innerText.includes('2 destinatarios activos')");
    await click('app-send-notification button[type=submit]');
    await waitFor("document.activeElement?.id === 'notification-title'");
    await fill('#notification-title','Aviso QA');
    await fill('#notification-message','Mensaje sintético para revisión.');
    await click('app-send-notification button[type=submit]');
    await waitFor("!!document.querySelector('.swal2-cancel')");
    await click('.swal2-cancel');
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(notificationAttempts.length,0);
    await click('app-send-notification button[type=submit]');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await waitFor("document.body.innerText.includes('El borrador sigue disponible')");
    assert.equal(notificationAttempts.length,1);
    assert.equal(await evaluate("document.querySelector('#notification-message').value"),'Mensaje sintético para revisión.');
    await click('app-send-notification [role=alert] button');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await wait(() => notificationHistory.length === 1,'aviso guardado en el doble local');
    await waitFor("document.querySelector('.swal2-title')?.textContent.includes('Aviso enviado')");
    await click('.swal2-confirm');
    await waitFor("document.querySelector('app-send-notification').innerText.includes('Aviso QA')");
    assert.equal(notificationAttempts.length,2);
    assert.deepEqual(notificationAttempts[0],notificationAttempts[1]);
    await click('#targetIndividual');
    await fill('#notification-user-search','sin coincidencias');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Buscar').click()");
    await waitFor("document.body.innerText.includes('No hay cuentas que coincidan.')");
    await fill('#notification-user-search','Usuario QA');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Buscar').click()");
    await waitFor("!!document.querySelector('#notificationUser option[value=user-qa]') || [...document.querySelectorAll('#notificationUser option')].some(e=>e.textContent.includes('Usuario QA'))");
    await evaluate(`(() => {const e=document.querySelector('#notificationUser');
      const option=[...e.options].find(o=>o.textContent.includes('Usuario QA')); e.value=option.value;
      e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await fill('#notification-title','Aviso individual QA');
    await fill('#notification-message','Mensaje individual sintético.');
    await click('app-send-notification button[type=submit]');
    await wait(() => notificationHistory.length === 2,'aviso individual guardado');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await waitFor("document.querySelector('app-send-notification').innerText.includes('Aviso individual QA')");
    assert.equal(notificationAttempts.length,3);
    assert.equal(notificationAttempts[2].user_id,'user-qa');
    assert.equal(notificationAttempts[2].target_all,false);
    const readsBeforeRefresh = notificationHistoryReads;
    await evaluate("[...document.querySelectorAll('app-send-notification button')].find(b=>b.textContent.includes('Actualizar')).click()");
    await wait(() => notificationHistoryReads > readsBeforeRefresh,'historial actualizado');
    await fill('#notification-history-search','Aviso individual QA');
    await waitFor("document.querySelector('app-send-notification section:last-of-type table')?.innerText.includes('Aviso individual QA') && !document.querySelector('app-send-notification section:last-of-type table')?.innerText.includes('Aviso QA')");
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('historial-aviso',width,send,evaluate);
    }
    await writeFile(join(dir,'notificaciones.json'),JSON.stringify({cancelledWrites:0,
      attempts:notificationAttempts.length, persisted:notificationHistory.length, draftRetained:true, history:notificationHistory},null,2));
    console.log('UI15: aviso sintético, cancelación, error, reintento e historial verificados.');
  } else if (commerceDashboardFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const waitFor=x=>wait(()=>evaluate(x),x);
    await send('Page.navigate',{url:origin+'/dashboard/default'}); await waitFor('location.origin === '+JSON.stringify(origin));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');window.__qaDashboardRole=role.name;
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',branch_id:'branch-qa',
        role:{name:role.name,permissions:role.permissions || {}},company:{id:'qa',name:'Comercio QA',currency:'COP',timezone:'America/Bogota'}}));`});
    const results=[];
    for(const name of ['ADMINISTRADOR','GERENCIA','CAJA','SUPERVISOR','LOGISTICA','INVENTARIO_COMPRAS','REPORTES']) {
      const role=matrix.roles.find(r=>r.name===name); commerceDashboardReads=0;
      await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(role))+")");
      await send('Page.navigate',{url:origin+'/dashboard/default'});
      await waitFor("window.__qaDashboardRole==="+JSON.stringify(name)+" && document.body.innerText.includes('Resumen no disponible')");
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Volver a intentar')).click()");
      await waitFor("!!document.querySelector('#dashboard-filters')");
      const canSales=!!(role.permissions.all || role.permissions.view_sales || role.permissions.manage_sales);
      assert.equal(await evaluate("!!document.querySelector('#dashboard-pending-orders')"),canSales);
      await evaluate("[...document.querySelectorAll('#dashboard-filters button')].find(b=>b.innerText.includes('Semana')).click()");
      await wait(()=>commerceDashboardReads>=3,name+' semana');
      await evaluate("[...document.querySelectorAll('#dashboard-filters button')].find(b=>b.innerText.includes('Personalizar')).click()");
      await waitFor("!!document.querySelector('#dashboard-date-from')");
      const dates=(from,to)=>evaluate(`(() => {for(const [id,value] of [['dashboard-date-from',${JSON.stringify(from)}],['dashboard-date-to',${JSON.stringify(to)}]]) {const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));} [...document.querySelectorAll('#dashboard-filters button')].find(b=>b.innerText.includes('Aplicar')).click();})()`);
      await dates('2026-12-22','2026-12-01');
      await waitFor("!!document.querySelector('#dashboard-filters [role=alert]')");
      await dates('2026-12-01','2026-12-22');
      await wait(()=>commerceDashboardReads>=4,name+' intervalo');
      for(const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await capturePanel('resumen-comercio-'+name,width,send,evaluate);
      }
      assert.equal(await evaluate("!!document.querySelector('#dashboard-filters input[type=search]')"),false);
      results.push({role:name,filters:true,retry:true,validation:true,noSearch:true,canSales});
    }
    await writeFile(join(dir,'roles.json'),JSON.stringify({verified:true,results,widths:[360,768,1440]},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_DASHBOARD') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/admin/dashboard'});
    await wait(()=>evaluate("document.body.innerText.includes('No fue posible cargar las métricas de la plataforma')"),'error métricas');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo cargar la cartera')"),'error cartera');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='Reintentar').forEach(b=>b.click())");
    await wait(()=>evaluate("!!document.querySelector('.billing-attention-item') && !document.body.innerText.includes('Reintentar')"),'recuperación del panel');
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('panel-saas',width,send,evaluate); }
    await evaluate("document.querySelector('.billing-attention-item').click()");
    await wait(()=>evaluate("location.pathname==='/admin/billing' && new URLSearchParams(location.search).get('state')==='PENDING' && document.querySelector('#billing-state-filter')?.value==='PENDING'"),'cartera filtrada');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,...dashboardReads,filteredNavigation:true},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_CATALOG_RECOVERY') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/apps/admin'});
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo cargar el catálogo global')"),'error catálogo');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('App QA')"),'recuperación catálogo');
    const search=value=>evaluate(`(() => {const e=document.querySelector('#admin-app-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await search('sin resultados');
    await wait(()=>evaluate("document.body.innerText.includes('No hay apps que coincidan')"),'sin coincidencias');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Limpiar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('App QA')"),'limpiar');
    await evaluate("document.querySelector('.admin-apps-page summary').click(); document.querySelector('.admin-apps-page form button[type=submit]').click()");
    await wait(()=>evaluate("!!document.querySelector('#app-name-error')"),'validación de alta');
    await evaluate(`(() => {for(const [id,value] of [['app-name','App nueva QA'],['app-slug','app-nueva-qa']]) {
      const e=document.getElementById(id); e.value=value; e.dispatchEvent(new Event('input',{bubbles:true})); }
      document.querySelector('.admin-apps-page form button[type=submit]').click();})()`);
    await wait(()=>evaluate("document.querySelector('.admin-apps-page [role=alert]')?.innerText.includes('Servicio temporalmente')"),'fallo de alta');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("document.querySelector('.admin-apps-page form button[type=submit]').click()");
    await wait(()=>adminApps.length===2,'alta recuperada');
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmación de alta');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar alta');
    await search('native-qa');
    await wait(()=>evaluate("document.body.innerText.includes('App QA') && !document.body.innerText.includes('App nueva QA')"),'filtrar catálogo');
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('catalogo',width,send,evaluate); }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ocultar del catálogo')).click()");
    await wait(()=>!adminApps[0].is_listed,'ocultar');
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Suspender' && !b.disabled)"),'acciones disponibles');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Suspender').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'motivo de suspensión');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelar suspensión');
    assert.equal(adminApps[0].is_active,true);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Suspender').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'confirmar suspensión');
    await evaluate("document.querySelector('.swal2-textarea').value='Revisión QA'; document.querySelector('.swal2-confirm').click()");
    await wait(()=>!adminApps[0].is_active,'suspensión');
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Reactivar' && !b.disabled)"),'reactivación disponible');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reactivar').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'motivo de reactivación');
    await evaluate("document.querySelector('.swal2-textarea').value='Revisión completada QA'; document.querySelector('.swal2-confirm').click()");
    await wait(()=>adminApps[0].is_active,'reactivación');
    await wait(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Mostrar en catálogo') && !b.disabled)"),'visibilidad disponible');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Mostrar en catálogo')).click()");
    await wait(()=>adminApps[0].is_listed,'mostrar');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,catalogReads,createAttempts,visibilityIndependent:true,cancelled:true,suspended:true,reactivated:true},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_SYSTEM_RECOVERY') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    await send('Page.navigate',{url:origin+'/settings/health'});
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo obtener el estado del sistema')"),'error de salud');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Núcleos: 4') && !document.body.innerText.includes('No se pudo obtener el estado del sistema')"),'salud recuperada');
    await evaluate("document.querySelector('#maintenanceSwitch').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-cancel')"),'confirmación mantenimiento');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelación mantenimiento');
    assert.equal(healthReads.maintenanceWrites,0);
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo cargar el anuncio global.')"),'error anuncio');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar' && b.closest('[role=alert]')?.innerText.includes('anuncio')).click()");
    await wait(()=>evaluate("!document.querySelector('#broadcastSwitch').disabled"),'anuncio recuperado');
    await evaluate("document.querySelector('#broadcastSwitch').click(); [...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar').click()");
    await wait(()=>evaluate("document.activeElement?.id==='broadcast-message' && document.body.innerText.includes('Escribe un mensaje para activar el anuncio.')"),'validación anuncio');
    assert.equal(healthReads.broadcastWrites,0);
    await evaluate("(() => {const e=document.querySelector('#broadcast-message'); e.value='Anuncio sintético QA'; e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo guardar el anuncio.')"),'error guardado anuncio');
    assert.equal(await evaluate("document.querySelector('#broadcast-message').value"),'Anuncio sintético QA');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Guardado'"),'anuncio guardado');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar aviso');
    assert.equal(healthReads.broadcastWrites,2);
    assert.equal(broadcastFixture.message,'Anuncio sintético QA');
    assert.equal(broadcastFixture.is_active,true);
    await evaluate("document.querySelector('#maintenanceSwitch').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmación mantenimiento');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Error'"),'error mantenimiento');
    assert.equal(await evaluate("document.querySelector('#maintenanceSwitch').checked"),false);
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar error');
    await evaluate("document.querySelector('#maintenanceSwitch').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmar mantenimiento');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Actualizado' && document.querySelector('#maintenanceSwitch').checked"),'mantenimiento activado');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar confirmación');
    await evaluate("document.querySelector('#maintenanceSwitch').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-confirm')"),'confirmar desactivación');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Actualizado' && !document.querySelector('#maintenanceSwitch').checked"),'mantenimiento desactivado');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    assert.equal(healthReads.maintenanceWrites,3);
    assert.equal(maintenanceFixture,false);
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('salud',width,send,evaluate);
      await evaluate("document.querySelector('#broadcastSwitch').closest('.card').scrollIntoView({block:'center'})");
      await sleep(250);
      const bounds=await evaluate(`(() => {const input=document.querySelector('#broadcastSwitch').getBoundingClientRect();
        const title=document.querySelector('#broadcastSwitch').closest('.card-header').querySelector('h5').getBoundingClientRect();
        return {inputLeft:input.left,titleRight:title.right};})()`);
      assert.ok(bounds.inputLeft >= bounds.titleRight, 'El interruptor no debe cubrir el título');
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'anuncio-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await send('Page.navigate',{url:origin+'/settings/database'});
    await wait(()=>evaluate("document.body.innerText.includes('No se pudieron cargar las estadísticas de la base de datos')"),'error de base de datos');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.body.innerText.includes('ventas_qa')"),'estadísticas recuperadas');
    assert.equal(await evaluate("Number(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'))"),100);
    for (const width of [360,768,1440]) { await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await capturePanel('base-datos',width,send,evaluate); }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,...healthReads},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_PLAN_EDIT') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    saasPlans[0].limits={users:0,custom_quota:17};
    await send('Page.navigate',{url:origin+'/admin/plans/edit/plan-qa'});
    await wait(()=>evaluate("document.body.innerText.includes('No se pudo cargar el plan')"),'error de carga');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reintentar').click()");
    await wait(()=>evaluate("document.querySelector('#plan-name')?.value==='Plan QA'"),'recuperación de carga');
    await evaluate(`(() => {const e=document.querySelector('#plan-name');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Plan QA editado');
      e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='¿Salir sin guardar?'"),'aviso de cambios');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup') && document.querySelector('#plan-name')?.value==='Plan QA editado'"),'seguir editando');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
      await capturePanel('plan-editado',width,send,evaluate);
    }
    await evaluate("document.querySelector('app-plan-form button[type=submit]').click()");
    await wait(()=>evaluate("document.body.innerText.includes('Servicio temporalmente no disponible.')"),'error de guardado');
    assert.equal(await evaluate("!!document.querySelector('.swal2-popup')"),false);
    assert.equal(await evaluate("document.querySelector('#plan-name').value"),'Plan QA editado');
    await evaluate("document.querySelector('app-plan-form button[type=submit]').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Guardado'"),'guardado recuperado');
    assert.equal(planSaveAttempts,2); assert.equal(saasPlans[0].limits.users,0);
    assert.equal(saasPlans[0].limits.custom_quota,17); assert.equal(saasPlans[0].name,'Plan QA editado');
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,loadAttempts:planLoadAttempts,saveAttempts:planSaveAttempts,
      preservedLimits:true,leaveCancelled:true},null,2));
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI15_COMPANY_ACTIONS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const visibleButton=label=>evaluate(`(() => {const b=[...document.querySelectorAll('button')].find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)} && e.getBoundingClientRect().width); if(!b)return false; b.click(); return true;})()`);
    await send('Page.navigate',{url:origin+'/admin/companies'});
    await wait(()=>evaluate("document.body.innerText.includes('Comercio QA') && !!document.querySelector('[aria-label=\"Registrar renovación de Comercio QA\"]')"),'empresa');
    assert.ok(await visibleButton('Registrar renovación de Comercio QA'));
    await wait(()=>evaluate("location.pathname==='/admin/billing' && document.querySelector('#billing-company')?.value==='company-qa-0'"),'renovación preseleccionada');
    await send('Page.navigate',{url:origin+'/admin/companies'});
    await wait(()=>evaluate("!!document.querySelector('[aria-label=\"Iniciar sesión delegada en Comercio QA\"]')"),'acción delegada');
    assert.ok(await visibleButton('Iniciar sesión delegada en Comercio QA'));
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'motivo');
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("!!document.querySelector('.swal2-validation-message:not([style*=none])')"),'validación');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cancelación');
    assert.equal(companySupport.length,0);
    assert.ok(await visibleButton('Iniciar sesión delegada en Comercio QA'));
    await wait(()=>evaluate("!!document.querySelector('.swal2-textarea')"),'nuevo acceso');
    await evaluate("document.querySelector('.swal2-textarea').value='Soporte empresa QA'; document.querySelector('.swal2-confirm').click()");
    await wait(()=>evaluate("document.querySelector('.swal2-title')?.textContent==='Sesión delegada iniciada'"),'acceso delegado');
    assert.deepEqual(companySupport,[{reason:'Soporte empresa QA'}]);
    await wait(()=>evaluate("Number(getComputedStyle(document.querySelector('.swal2-popup')).opacity)>0.99"),'diálogo visible');
    for (const width of [360,768,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false}); await sleep(300);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(dir,'empresa-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    await writeFile(join(dir,'resultado.json'),JSON.stringify({verified:true,renewalPreselected:true,delegationWrites:companySupport.length,
      cases:['renovación contextual','motivo obligatorio','cancelación','sesión delegada simulada']},null,2));
  } else if (saasFlow) {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const fill = async (selector, value) => evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)}); if(!e)throw Error('Control ausente');
      e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    const click = async selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
    const waitFor = async expression => wait(() => evaluate(expression), expression);
    const captureFlow = async name => {
      for (const width of [360, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(250);
        await capturePanel(name, width, send, evaluate);
      }
    };
    await send('Page.navigate', { url: origin + '/admin/plans/new' });
    await waitFor("!!document.querySelector('#plan-price')");
    assert.equal(await evaluate("document.querySelector('label[for=plan-price]').control?.id"), 'plan-price');
    await fill('#plan-name','Plan Límites QA');
    await fill('#plan-code','LIMITQA');
    await fill('#plan-limit-users','0');
    await fill('#plan-limit-products','25');
    await click('form[appPanelForm] button[type=submit]');
    await wait(() => saasPlans.length === 3, 'alta de plan');
    assert.equal(saasPlans[2].limits.users, 0);
    assert.equal(saasPlans[2].limits.products, 25);
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await send('Page.navigate', { url: origin + '/admin/companies/new' });
    await waitFor("!!document.querySelector('#panel-company-form-name')");
    await click('form[appPanelForm] button[type=submit]');
    await waitFor("document.activeElement?.id === 'panel-company-form-name'");
    await captureFlow('empresa-validacion');
    await fill('#panel-company-form-name', 'Comercio Flujo QA');
    await fill('#panel-company-form-email', 'contacto@example.test');
    await waitFor("document.querySelector('#panel-company-form-plan')?.options.length > 1");
    await fill('#panel-company-form-plan', 'QA');
    await fill('#panel-company-form-admin_email', 'admin@example.test');
    await fill('#panel-company-form-admin_password', 'fixture-password');
    await captureFlow('empresa-alta');
    await click('form[appPanelForm] button[type=submit]');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-cancel');
    await waitFor("!document.querySelector('.swal2-popup')");
    assert.equal(await evaluate("document.querySelector('#panel-company-form-name').value"), 'Comercio Flujo QA');
    await click('form[appPanelForm] button[type=submit]');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await wait(() => saasCompanies.length === 2, 'alta de empresa');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await send('Page.navigate', { url: origin + '/admin/companies/edit/company-qa-1' });
    await waitFor("document.querySelector('#panel-company-form-name')?.value === 'Comercio Flujo QA'");
    await fill('#panel-company-form-plan', 'PRO');
    await evaluate("document.querySelector('#isActive').click()");
    await click('form[appPanelForm] button[type=submit]');
    await wait(() => saasCompanies[1].plan === 'PRO' && !saasCompanies[1].is_active, 'plan y suspensión');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await send('Page.navigate', { url: origin + '/admin/companies/edit/company-qa-1' });
    await waitFor("!!document.querySelector('#isActive') && !document.querySelector('#isActive').checked");
    await evaluate("document.querySelector('#isActive').click()");
    await click('form[appPanelForm] button[type=submit]');
    await wait(() => saasCompanies[1].is_active, 'reactivación');
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await send('Page.navigate', { url: origin + '/admin/billing' });
    await waitFor("[...document.querySelectorAll('button')].filter(e=>e.textContent.trim()==='Registrar').length >= 2");
    await evaluate("[...document.querySelectorAll('button')].filter(e=>e.textContent.trim()==='Registrar').at(-1).click()");
    await waitFor("document.querySelector('#billing-amount')?.value === '100'");
    await fill('#billing-reference','REF-QA-123');
    await click('#manual-billing-form button[type=submit]');
    await wait(() => saasBilling.length === 1, 'registro de cobro');
    assert.ok(saasBilling[0].idempotency_key);
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await waitFor("[...document.querySelectorAll('button')].some(e=>e.textContent.trim()==='Aprobar')");
    await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Aprobar').click()");
    await waitFor("!!document.querySelector('.swal2-input')");
    await fill('.swal2-input','REF-QA-123');
    await click('.swal2-confirm');
    await wait(() => saasBilling[0].status === 'PAID', 'aprobación de cobro');
    await send('Page.navigate', { url: origin + '/apps/developers?section=review' });
    await waitFor("document.querySelectorAll('button').length && document.body.innerText.includes('App B')");
    const reasons = await evaluate("[...document.querySelectorAll('label')].filter(e=>e.textContent.includes('Motivo para esta versión')).map(e=>e.querySelector('input')?.outerHTML)");
    assert.equal(reasons.length, 2);
    await evaluate(`(() => {const inputs=[...document.querySelectorAll('label')].filter(e=>e.textContent.includes('Motivo para esta versión')).map(e=>e.querySelector('input'));
      for(const [i,e] of inputs.entries()){e.value=['Revisión QA A','Cambios QA B'][i];e.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
    await captureFlow('revision-motivos');
    await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Aprobar').click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await wait(() => saasReviews[0].status === 'APPROVED', 'aprobación');
    await waitFor("!document.querySelector('.swal2-popup')");
    await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.trim()==='Solicitar cambios').click()");
    await waitFor("!!document.querySelector('.swal2-confirm')");
    await click('.swal2-confirm');
    await wait(() => saasReviews[1].status === 'CHANGES_REQUESTED', 'solicitud de cambios');
    assert.ok(saasWrites.some(w => w.reason === 'Revisión QA A') && saasWrites.some(w => w.reason === 'Cambios QA B'));
    await writeFile(join(dir, 'flujo-saas.json'), JSON.stringify({ writes:saasWrites,
      plans:saasPlans.map(({id,code,limits})=>({id,code,limits})),
      billing:saasBilling.map(({id,company_id,status,amount})=>({id,company_id,status,amount})),
      companies:saasCompanies.map(({id,plan,is_active})=>({id,plan,is_active})),
      reviews:saasReviews.map(({id,status})=>({id,status})) }, null, 2));
    console.log('UI15: empresa, plan, suspensión, recuperación y dos revisiones verificadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_TOUCH') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const paths = [...new Set(matrix.rows.filter(r=>r.tarea==='navegación').map(r=>r.ruta))];
    const results = [];
    for (const route of paths) {
      const path=panelTestPath(route);
      await send('Emulation.setDeviceMetricsOverride', {width:360,height:800,deviceScaleFactor:1,mobile:false});
      await send('Page.navigate',{url:origin+path});
      await wait(()=>evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`),path);
      const small=await evaluate(`(() => {
        const root=document.querySelector('.page-wrapper') || document.body;
        return [...root.querySelectorAll('button,a.btn,input:not([type=hidden]),select,textarea,ng-select')].flatMap(e=>{
          if(e.closest('[aria-hidden=true]') || (e.closest('details:not([open])') && !e.closest('summary')))return [];
          if(e.closest('.ng-input') || e.matches('ng-select') && !e.getBoundingClientRect().width)return [];
          let target=e;
          if(e.matches('input[type=checkbox],input[type=radio]')) {
            target=e.closest('label') || e.labels?.[0] || e;
            const before=getComputedStyle(target,'::before');
            if(parseFloat(before.width)>=44 && parseFloat(before.height)>=44 && before.content!=='none')return [];
          }
          const r=target.getBoundingClientRect(), style=getComputedStyle(target);
          if(!r.width||!r.height||style.visibility==='hidden'||(r.width>=43.5&&r.height>=43.5))return [];
          return [{tag:e.tagName,cls:String(e.className).slice(0,60),name:(e.getAttribute('aria-label')||e.labels?.[0]?.textContent||e.innerText||e.title||'').trim().slice(0,60),
            width:Math.round(r.width),height:Math.round(r.height)}];
        });
      })()`);
      results.push({path:route,small});
      await writeFile(join(dir,'objetivos.json'),JSON.stringify(results,null,2));
    }
    console.log('UI16 objetivos: '+results.length+' rutas examinadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_HITTEST') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const visual = JSON.parse(await readFile(resolve(process.env.LUMEFY_PANEL_VISUAL_FILE || '../docs/odd-evidence/panel-ui/UI16/cierre-16/rutas.json'), 'utf8'));
    const cases = visual.filter(r => r.sizes.some(s => s.covered.length));
    const results = [];
    for (const route of cases) {
      const path = panelTestPath(route.path);
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: origin + path });
      await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
      const sizes = [];
      for (const width of [360, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(200);
      const result = await evaluate(`(() => {
        const root=document.querySelector('.page-wrapper') || document.body;
        if(location.pathname.startsWith('/sales/')) for(const details of root.querySelectorAll('details')) details.open=true;
        const controls=[...root.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')]
          .filter(e=>{const r=e.getBoundingClientRect();return r.width && r.height && getComputedStyle(e).visibility!=='hidden' && !e.closest('[aria-hidden=true],details:not([open])')});
        return controls.map(e=>{
          let target=e.closest('.ng-input')?.closest('ng-select') || e;
          if(e.matches('input[type=checkbox],input[type=radio]')) target=e.closest('label') || e.labels?.[0] || e;
          target.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
          const r=target.getBoundingClientRect();
          const points=[[.5,.5],[.25,.5],[.75,.5],[.5,.25],[.5,.75]];
          const hit=points.some(([a,b])=>{const top=document.elementFromPoint(r.left+r.width*a,r.top+r.height*b);return top && (target.contains(top)||top.contains(target));});
          return {tag:e.tagName, name:e.getAttribute('aria-label') || e.labels?.[0]?.textContent?.trim() || e.innerText?.trim().slice(0,60) || e.title || '',
            hit, target:hit ? '' : e.outerHTML.slice(0,500), width:Math.round(r.width), height:Math.round(r.height),
            blocker:hit ? '' : document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.outerHTML.slice(0,250) || 'fuera de ventana'};
        }).filter(x=>!x.hit);
      })()`);
        sizes.push({ width, unreachable: result });
      }
      results.push({ path: route.path, sizes });
    }
    await writeFile(join(dir, 'alcance.json'), JSON.stringify(results, null, 2));
    console.log('UI16 alcance: ' + results.length + ' rutas examinadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_DIALOGS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const paths = [...new Set(matrix.rows.filter(r => r.tarea === 'diálogo').map(r => r.ruta))];
    const results = [];
    for (const route of paths) {
      const path = panelTestPath(route);
      const result = { path: route, trigger: null, opened: false, closed: false, focusReturned: false };
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: origin + path });
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
        result.trigger = await evaluate(`(() => {
          const root=document.querySelector('.page-wrapper') || document.body;
          const e=[...root.querySelectorAll('button[type=button],button[aria-haspopup=dialog],button[data-bs-toggle=modal]')].find(e=>{
            const r=e.getBoundingClientRect(), name=(e.getAttribute('aria-label')||e.innerText||'').trim();
            return r.width && r.height && !e.disabled && !e.closest('details:not([open]),[aria-hidden=true],.modal') &&
              (e.matches('[aria-haspopup=dialog],[data-bs-toggle=modal]') || /^(crear|nuev[oa]|agregar|editar|configurar|filtrar|filtros|ver detalles?)\\b/i.test(name));
          });
          if(!e)return null; window.__panelTrigger=e; e.focus(); e.click(); return (e.getAttribute('aria-label')||e.innerText||'').trim().slice(0,80);
        })()`);
        if (result.trigger) {
          await sleep(350);
          result.opened = await evaluate(`!!document.querySelector('ngb-modal-window,.modal.show,[role=dialog][aria-modal=true]')`);
          if (result.opened) {
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await sleep(450);
            result.closed = await evaluate(`!document.querySelector('ngb-modal-window,.modal.show,[role=dialog][aria-modal=true]')`);
            result.focusReturned = await evaluate(`document.activeElement===window.__panelTrigger`);
          }
        }
      } catch (error) { result.error = String(error.message || error).slice(0, 300); }
      results.push(result);
      await writeFile(join(dir, 'dialogos.json'), JSON.stringify(results, null, 2));
    }
    console.log('UI16 diálogos: ' + results.length + ' rutas examinadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_INTERACTIONS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const paths = [...new Set(matrix.rows.filter(r => r.tarea === 'navegación').map(r => r.ruta))];
    const results = [];
    await send('Runtime.enable');
    for (const route of paths) {
      const path = panelTestPath(route);
      runtimeExceptions.length = 0;
      const result = { path: route, search: null, tabs: [], focusedFields: 0, exceptions: [] };
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: origin + path });
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
        const search = await evaluate(`(() => {
          const e=[...document.querySelectorAll('input[type=search],input[placeholder*="Buscar" i]')].find(e=>e.getBoundingClientRect().width && !e.disabled && !e.readOnly);
          if(!e) return null;
          const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
          e.focus(); set.call(e,'Prueba sintética'); e.dispatchEvent(new Event('input',{bubbles:true}));
          return {value:e.value,focused:document.activeElement===e};
        })()`);
        if (search) {
          await sleep(500);
          const retained = await evaluate(`[...document.querySelectorAll('input[type=search],input[placeholder*="Buscar" i]')].some(e=>e.value==='Prueba sintética')`);
          await evaluate(`(() => {const e=[...document.querySelectorAll('input[type=search],input[placeholder*="Buscar" i]')].find(e=>e.value==='Prueba sintética'); if(e){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'');e.dispatchEvent(new Event('input',{bubbles:true}));}})()`);
          result.search = { focused: search.focused, retained, cleared: true };
        }
        const tabs = await evaluate(`[...document.querySelectorAll('[role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true').slice(0,4).length`);
        for (let i=0; i<tabs; i++) {
          const tab = await evaluate(`(() => {const e=[...document.querySelectorAll('[role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true')[${i}]; if(!e)return null; e.click(); return {name:(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,80)};})()`);
          await sleep(150);
          if (tab) {
            tab.selected = await evaluate(`[...document.querySelectorAll('[role=tab]')].some(e=>e.getAttribute('aria-selected')==='true' && (e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,80)===${JSON.stringify(tab.name)})`);
            result.tabs.push(tab);
          }
        }
        result.focusedFields = await evaluate(`(() => {const fields=[...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea')].filter(e=>e.getBoundingClientRect().width && !e.disabled && !e.readOnly).slice(0,3);let n=0;for(const e of fields){e.focus();if(document.activeElement===e)n++;}return n;})()`);
      } catch (error) { result.error = String(error.message || error).slice(0,500); }
      result.exceptions = [...runtimeExceptions];
      results.push(result);
      await writeFile(join(dir, 'interacciones.json'), JSON.stringify(results, null, 2));
    }
    console.log('UI16 interacciones: ' + results.length + ' rutas examinadas.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ERRORS') {
    await mkdir(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), {recursive:true});
    const cases=[['/categories/create','#panel-category-form-name','categoria'],
      ['/users/roles','#panel-role-management-name','rol'],
      ['/admin/notifications/send','#notification-title','aviso']];
    for (const [path, field, name] of cases) {
      await send('Page.navigate',{url:origin + path});
      await wait(() => evaluate(`!!document.querySelector(${JSON.stringify(field)})`),name);
      await evaluate(`document.querySelector(${JSON.stringify(field)}).closest('form').querySelector('button[type=submit]').click()`);
      await wait(() => evaluate(`document.activeElement === document.querySelector(${JSON.stringify(field)}) && document.querySelector(${JSON.stringify(field)}).getAttribute('aria-invalid') === 'true'`), 'foco ' + name);
      for (const width of [360,768,1440]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
        await evaluate(`document.querySelector(${JSON.stringify(field)}).scrollIntoView({block:'center'})`);
        await sleep(250);
        const shot=await send('Page.captureScreenshot',{format:'png'});
        await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR),name+'-error-'+width+'.png'),Buffer.from(shot.data,'base64'));
      }
    }
    await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR),'resultado.json'),JSON.stringify({verified:true,cases:cases.map(c=>c[0]),widths:[360,768,1440]},null,2));
    console.log('UI16 errores y foco: ' + cases.length + ' formularios.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_TAB_KEYS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive:true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const roles = new Map(matrix.roles.map(r => [r.name, r]));
    const cases = [...new Map(matrix.rows.filter(r => r.tarea === 'pestañas')
      .map(r => [r.ruta + '|' + r.rol, {path:r.ruta, role:r.rol}])).values()];
    await send('Page.navigate', {url:origin + '/sales'});
    await wait(() => evaluate('location.origin === ' + JSON.stringify(origin)), 'origen de pestañas');
    await send('Page.addScriptToEvaluateOnNewDocument', {source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    `});
    const key = async (key, code, virtual) => {
      await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode:virtual});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtual});
      await sleep(150);
    };
    const results=[];
    for(const test of cases) {
      const path=panelTestPath(test.path), result={...test};
      try {
        await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.role))) + ")");
        await send('Page.navigate',{url:origin + path});
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`),path);
        result.count=await evaluate(`(() => {const tabs=[...document.querySelectorAll('.page-wrapper [role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true'); tabs[0]?.focus(); return tabs.length;})()`);
        if(result.count>1) {
          const selected=()=>evaluate(`(() => {const tabs=[...document.querySelectorAll('.page-wrapper [role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true');return {selected:tabs.findIndex(e=>e.getAttribute('aria-selected')==='true'), focused:tabs.indexOf(document.activeElement)};})()`);
          await key('ArrowRight','ArrowRight',39); result.right=await selected();
          await key('End','End',35); result.end=await selected();
          await key('Home','Home',36); result.home=await selected();
        }
      } catch(error) {result.error=String(error.message || error).slice(0,300);}
      results.push(result);
    }
    await writeFile(join(dir,'teclado-pestanas.json'),JSON.stringify(results,null,2));
    console.log('UI16 teclado de pestañas: ' + results.length + ' casos.');
  } else if (formOperationsFlow) {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const roles=new Map(matrix.roles.map(r=>[r.name,r]));
    const pattern=process.env.LUMEFY_PANEL_FORM_BATCH==='extended'
      ? /^\/products\/(create|edit\/:id)$|^\/purchasing\/pricelists\/(add|edit\/:id)$/
      : /^\/(management\/)?branches\/(create|edit\/:id)$|^\/categories\/(create|edit\/:id)$|^\/clients\/(new|edit\/:id)$|^\/purchasing\/suppliers\/(add|edit\/:id)$/;
    const cases=matrix.rows.filter(r=>r.tarea==='formulario' && r.estado!=='verificada local' && pattern.test(r.ruta));
    await send('Page.navigate',{url:origin+'/sales'});
    await wait(()=>evaluate('location.origin==='+JSON.stringify(origin)),'origen');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    `});
    const results=[];
    for(const test of cases) {
      const path=panelTestPath(test.ruta), result={path:test.ruta,role:test.rol,verified:false};
      const start=formOperationWrites.length;
      try {
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(roles.get(test.rol)))+")");
        await send('Page.navigate',{url:origin+path});
        await wait(()=>evaluate('location.pathname==='+JSON.stringify(path)+" && !!document.querySelector('form[appPanelForm] input[type=text]')"),'formulario '+path);
        const setName=value=>evaluate(`(() => {
          const e=[...document.querySelectorAll('form[appPanelForm] input[type=text]')].find(x=>x.getBoundingClientRect().width && !x.disabled && !x.readOnly && (x.getAttribute('formcontrolname')==='name' || x.id.includes('name')));
          if(!e)return false;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
          e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('blur',{bubbles:true})); return true;
        })()`);
        const submit=()=>evaluate(`(() => {const b=document.querySelector('form[appPanelForm] button[type=submit]');
          if(!b)return false; b.click();return true;})()`);
        assert.ok(await setName('')); await submit(); await sleep(250);
        assert.equal(formOperationWrites.length,start,'La validación permitió guardar vacío');
        assert.ok(await setName('Registro de prueba QA'));
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('form-'+test.ruta.replace(/[^a-z0-9]+/gi,'-')+'-'+test.rol,width,send,evaluate);
        }
        assert.ok(await submit());
        for(let i=0;i<120;i++) {
          if(await evaluate("!!document.querySelector('.swal2-confirm')")) await evaluate("document.querySelector('.swal2-confirm').click()");
          if(await evaluate('location.pathname!=='+JSON.stringify(path))) break;
          await sleep(250);
        }
        assert.ok(await evaluate('location.pathname!=='+JSON.stringify(path)),'No volvió a la lista');
        assert.equal(formOperationWrites.length,start+1,'Cantidad de escrituras inesperada');
        assert.equal(formOperationWrites[start].payload.name,'Registro de prueba QA');
        Object.assign(result,{verified:true,invalidBlocked:true,saved:true,widths:[360,768,1440]});
      } catch(error) {result.error=String(error.message||error).slice(0,240);}
      results.push(result);
      await writeFile(join(dir,'formularios.json'),JSON.stringify(results,null,2));
    }
    console.log('Formularios por rol: '+results.filter(r=>r.verified).length+'/'+results.length);
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_FORM_GUARDS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const roles=new Map(matrix.roles.map(r=>[r.name,r]));
    const extended=process.env.LUMEFY_PANEL_GUARD_BATCH==='extended';
    const actions=process.env.LUMEFY_PANEL_GUARD_BATCH==='actions';
    const pattern=actions ? /^\/clients\/(new|edit\/:id)$/ : extended
      ? /^\/(products|clients)\/(create|new|edit\/:id)$|^\/purchasing\/(suppliers|pricelists)\/(add|edit\/:id)$/
      : /^\/(management\/)?branches\/(create|edit\/:id)$|^\/categories\/(create|edit\/:id)$/;
    const cases=matrix.rows.filter(r=>r.tarea===(actions?'acciones':'diálogo') &&
      (extended || actions ? r.estado!=='verificada local' : true) && pattern.test(r.ruta));
    await send('Page.navigate',{url:origin+'/sales'});
    await wait(()=>evaluate('location.origin==='+JSON.stringify(origin)),'origen');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    `});
    const results=[];
    for(const test of cases) {
      const path=panelTestPath(test.ruta), result={path:test.ruta,role:test.rol,verified:false};
      try {
        await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
        await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(roles.get(test.rol)))+")");
        await send('Page.navigate',{url:origin+path});
        for(let i=0;i<32;i++) {if(await evaluate('location.pathname==='+JSON.stringify(path)+" && !!document.querySelector('form[appPanelForm] input[type=text]')")) break; await sleep(250);}
        const field=await evaluate(`(() => {
          if(location.pathname!==${JSON.stringify(path)})return false;
          const form=document.querySelector('form[appPanelForm]');
          const e=form && [...form.querySelectorAll('input[type=text]')].find(x=>x.getBoundingClientRect().width && !x.disabled && !x.readOnly);
          if(!e)return false;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Nombre de prueba QA');
          e.dispatchEvent(new Event('input',{bubbles:true})); return true;
        })()`);
        if(!field) throw new Error('Formulario editable no disponible en '+path);
        const cancel=()=>evaluate(`(() => {const b=[...document.querySelectorAll('form button')].find(x=>x.textContent.trim()==='Cancelar' && x.getBoundingClientRect().width);
          if(!b)return false; b.click();return true;})()`);
        const popup=async selector=>wait(()=>evaluate('!!document.querySelector('+JSON.stringify(selector)+')'),'confirmación '+path);
        if(!await cancel()) throw new Error('Cancelar no disponible');
        await popup('.swal2-cancel'); await evaluate("document.querySelector('.swal2-cancel').click()");
        await wait(()=>evaluate("!document.querySelector('.swal2-popup')"),'cerrar confirmación');
        for(const width of [360,768,1440]) {
          await send('Emulation.setDeviceMetricsOverride',{width,height:width===360?800:900,deviceScaleFactor:1,mobile:false});
          await capturePanel('guard-'+test.ruta.replace(/[^a-z0-9]+/gi,'-')+'-'+test.rol,width,send,evaluate);
        }
        if(!await cancel()) throw new Error('Cancelar no disponible al reintentar');
        await popup('.swal2-confirm'); await evaluate("document.querySelector('.swal2-confirm').click()");
        await wait(()=>evaluate('location.pathname!=='+JSON.stringify(path)),'salida '+path);
        Object.assign(result,{verified:true,stay:true,discard:true,widths:[360,768,1440]});
      } catch(error) {result.error=String(error.message||error).slice(0,240);}
      results.push(result);
      await writeFile(join(dir,'guardias.json'),JSON.stringify(results,null,2));
    }
    console.log('Guardias por rol: '+results.filter(r=>r.verified).length+'/'+results.length);
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ROLE_FORMS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const roles = new Map(matrix.roles.map(r => [r.name, r]));
    const cases = [...new Map(matrix.rows.filter(r => r.tarea === 'formulario')
      .map(r => [r.ruta + '|' + r.rol, {path:r.ruta, role:r.rol}])).values()];
    await send('Page.navigate', {url:origin + '/sales'});
    await wait(() => evaluate('location.origin === ' + JSON.stringify(origin)), 'origen de formularios');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    ` });
    const results = [];
    for (const test of cases) {
      const path = panelTestPath(test.path), result = {...test, form:false};
      try {
        await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.role))) + ")");
        await send('Page.navigate', {url:origin + path});
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
        const state = await evaluate(`(() => {
          const root=document.querySelector('.page-wrapper') || document.body;
          const form=[...root.querySelectorAll('form')].find(e=>e.getBoundingClientRect().width && !e.closest('details:not([open])'));
          if(!form)return {form:false};
          const fields=[...form.querySelectorAll('input,select,textarea')].filter(e=>e.getBoundingClientRect().width && !e.disabled && !e.readOnly);
          let focused=0; for(const e of fields){e.focus({preventScroll:true});if(document.activeElement===e)focused++;}
          const invalid=form.matches('.ng-invalid,:invalid') || fields.some(e=>e.matches('.ng-invalid,:invalid'));
          const submit=form.querySelector('button[type=submit],input[type=submit]');
          if(invalid && submit && !submit.disabled) submit.click();
          return {form:true, fields:fields.length, focused, invalid, submittedInvalid:!!(invalid && submit && !submit.disabled),
            submitDisabled:!!submit?.disabled};
        })()`);
        Object.assign(result,state);
        if (state.submittedInvalid) {
          await sleep(300);
          result.after = await evaluate(`({path:location.pathname + location.search,
            focusInvalid:!!document.activeElement?.matches('.ng-invalid,:invalid,[aria-invalid=true]'),
            errors:document.querySelectorAll('.page-wrapper [role=alert],.page-wrapper .invalid-feedback:not(:empty)').length})`);
        }
      } catch (error) { result.error = String(error.message || error).slice(0,300); }
      results.push(result);
      if (results.length % 25 === 0) await writeFile(join(dir,'formularios-rol.json'),JSON.stringify(results,null,2));
    }
    await writeFile(join(dir,'formularios-rol.json'),JSON.stringify(results,null,2));
    console.log('UI16 formularios por rol: ' + results.length + ' casos.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ACTION_LINKS') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR); await mkdir(dir,{recursive:true});
    const matrix=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'),'utf8'));
    const roles=new Map(matrix.roles.map(r=>[r.name,r]));
    let cases=matrix.rows.filter(r=>r.tarea==='acciones' && r.estado!=='verificada local');
    if(process.env.LUMEFY_ACTION_RETRY_FILE) {
      const previous=JSON.parse(await readFile(resolve(process.env.LUMEFY_ACTION_RETRY_FILE),'utf8'));
      const retry=new Set(previous.filter(r=>r.errors.length).map(r=>r.path+'|'+r.role));
      cases=cases.filter(r=>retry.has(r.ruta+'|'+r.rol));
    }
    await send('Page.navigate',{url:origin+'/sales'});
    await wait(()=>evaluate('location.origin === '+JSON.stringify(origin)),'origen acciones');
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));`});
    const results=[];
    for (const test of cases) {
      const path=panelTestPath(test.ruta), result={path:test.ruta,role:test.rol,links:[],other:[],errors:[]};
      try {
        const open=async()=>{
          await evaluate("sessionStorage.setItem('qa-role',"+JSON.stringify(JSON.stringify(roles.get(test.rol)))+")");
          await send('Page.navigate',{url:origin+path});
          let ready=false;
          for(let n=0;n<60;n++) {
            try { ready=await evaluate(`location.pathname+location.search===${JSON.stringify(path)} && !!document.querySelector('.page-wrapper,.market-shell,.app-config-shell') && document.body.innerText.trim().length>15`); } catch {}
            if(ready) break;
            await sleep(150);
          }
          if(!ready) throw new Error('Ruta no cargada: '+path+' actual='+(await evaluate('location.pathname+location.search')));
          await sleep(250);
        };
        await open();
        const controls=await evaluate(`(() => {
          const root=document.querySelector('.market-shell,.app-config-shell') || document.querySelector('.page-wrapper');
          return [...root.querySelectorAll('a,button')].filter(e=>{
            const r=e.getBoundingClientRect();
            return r.width && r.height && !e.disabled && e.getAttribute('aria-disabled')!=='true' && !e.closest('details:not([open]),[aria-hidden=true]');
          }).map(e=>({tag:e.tagName,href:e.tagName==='A'?e.getAttribute('href'):null,
            label:(e.getAttribute('aria-label')||e.innerText||e.title||'').trim().slice(0,100)}));
        })()`);
        const seen=new Set();
        for(const control of controls) {
          const href=control.href;
          if(control.tag!=='A' || !href || !href.startsWith('/') || href.startsWith('//') ||
             /cerrar sesi|salir|eliminar|borrar|descargar|exportar/i.test(control.label)) {
            result.other.push(control.label || control.tag); continue;
          }
          if(seen.has(href) || href===path) continue;
          if(seen.size>=3) { result.other.push('Enlace sin probar: '+href); continue; }
          seen.add(href);
          const clicked=await evaluate(`(() => {const a=[...document.querySelectorAll('.page-wrapper a,.market-shell a,.app-config-shell a')]
            .find(e=>e.getAttribute('href')===${JSON.stringify(href)}); if(!a)return false; a.click(); return true;})()`);
          let reached=false;
          if(clicked) for(let n=0;n<12;n++) {
            if(await evaluate('location.pathname+location.search==='+JSON.stringify(href==='/profile'?'/profile/view':href))) {reached=true;break;}
            await sleep(150);
          }
          result.links.push({...control,reached});
          if(!reached) result.errors.push('Destino no alcanzado: '+href);
          await open();
        }
      } catch(error) { result.errors.push(String(error.message||error).slice(0,200)); }
      results.push(result);
      if(results.length%5===0) await writeFile(join(dir,'acciones.json'),JSON.stringify(results,null,2));
    }
    await writeFile(join(dir,'acciones.json'),JSON.stringify(results,null,2));
    console.log('Acciones por rol:',results.length);
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ROLE_INTERACTIONS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const roles = new Map(matrix.roles.map(r => [r.name, r]));
    const cases = [...new Map(matrix.rows.filter(r => ['lista y búsqueda','pestañas','paginación'].includes(r.tarea))
      .map(r => [r.ruta + '|' + r.rol, {path:r.ruta, role:r.rol}])).values()];
    await send('Page.navigate', {url:origin + '/sales'});
    await wait(() => evaluate('location.origin === ' + JSON.stringify(origin)), 'origen de interacciones');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    ` });
    const results = [];
    for (const test of cases) {
      const path = panelTestPath(test.path), result = {...test, search:null, tabs:[], pagination:null};
      try {
        await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.role))) + ")");
        await send('Page.navigate', {url:origin + path});
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
        const search = await evaluate(`(() => {
          const root=document.querySelector('.page-wrapper') || document.body;
          const e=[...root.querySelectorAll('input[type=search],input[placeholder*="Buscar" i]')].find(e=>e.getBoundingClientRect().width && !e.disabled && !e.readOnly);
          if(!e)return false; window.__qaSearch=e; e.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'Prueba sintética');
          e.dispatchEvent(new Event('input',{bubbles:true})); return true;
        })()`);
        if (search) {
          await sleep(350);
          const retained = await evaluate("window.__qaSearch?.value === 'Prueba sintética'");
          await evaluate(`(() => {const e=window.__qaSearch; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'');
            e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
          await sleep(200);
          result.search = {retained, cleared:await evaluate("window.__qaSearch?.value === ''")};
        }
        const count = await evaluate(`[...document.querySelectorAll('.page-wrapper [role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true').length`);
        for (let i=0; i<count; i++) {
          const name = await evaluate(`(() => {const e=[...document.querySelectorAll('.page-wrapper [role=tab]')].filter(e=>e.getBoundingClientRect().width && !e.disabled && e.getAttribute('aria-disabled')!=='true')[${i}];
            if(!e)return null; e.focus(); e.click(); return (e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,80);})()`);
          if (name === null) break;
          await sleep(100);
          const selected = await evaluate(`[...document.querySelectorAll('.page-wrapper [role=tab][aria-selected=true]')].some(e=>(e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,80)===${JSON.stringify(name)})`);
          result.tabs.push({name, selected});
        }
        const next = await evaluate(`(() => {const b=document.querySelector('app-panel-pagination button:last-child');
          if(!b || b.disabled || !b.getBoundingClientRect().width)return false; b.click(); return true;})()`);
        if (next) {
          await sleep(350);
          const page = await evaluate(`document.querySelector('app-panel-pagination span')?.textContent.trim() || ''`);
          const previous = await evaluate(`(() => {const b=document.querySelector('app-panel-pagination button:first-child'); if(!b || b.disabled)return false; b.click();return true;})()`);
          await sleep(350);
          result.pagination = {next:true, page, previous, restored:await evaluate(`document.querySelector('app-panel-pagination span')?.textContent.trim() || ''`)};
        }
      } catch (error) { result.error = String(error.message || error).slice(0,300); }
      results.push(result);
      if (results.length % 25 === 0) await writeFile(join(dir,'interacciones-rol.json'),JSON.stringify(results,null,2));
    }
    await writeFile(join(dir,'interacciones-rol.json'),JSON.stringify(results,null,2));
    console.log('UI16 interacciones por rol: ' + results.length + ' casos.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ROLE_TASKS') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const roles = new Map(matrix.roles.map(r => [r.name, r]));
    const cases = [...new Map(matrix.rows.filter(r => r.tarea === 'navegación').map(r => [r.ruta + '|' + r.rol, {path:r.ruta, role:r.rol}])).values()];
    await send('Page.navigate', {url:origin + '/sales'});
    await wait(() => evaluate('location.origin === ' + JSON.stringify(origin)), 'origen de tareas');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    ` });
    const results = [];
    for (const test of cases) {
      const path = panelTestPath(test.path);
      const result = {...test, loaded:false};
      try {
        await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.role))) + ")");
        await send('Page.navigate', {url:origin + path});
        await wait(() => evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && document.body.innerText.trim().length > 15`), path);
        result.loaded = true;
        result.dom = await evaluate(`(() => {
          const root=document.querySelector('.page-wrapper') || document.body;
          const visible=e=>{const r=e.getBoundingClientRect();return r.width && r.height && !e.closest('[aria-hidden=true],details:not([open])')};
          const name=e=>(e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')?.split(' ').map(id=>document.getElementById(id)?.textContent||'').join(' ')||e.labels?.[0]?.textContent||e.innerText||e.title||'').trim();
          const controls=[...root.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea')].filter(visible);
          let focused=0; const focusFailures=[];
          for(const e of controls.filter(e=>!e.disabled && !e.readOnly && e.tabIndex>=0)) {
            e.focus({preventScroll:true}); if(document.activeElement===e) focused++; else focusFailures.push(name(e).slice(0,60));
          }
          return {controls:controls.length, focused, focusFailures:focusFailures.slice(0,10),
            unnamed:controls.filter(e=>!name(e)).map(e=>e.tagName).slice(0,10),
            primary:[...root.querySelectorAll('app-panel-header .btn-primary')].filter(visible).map(name),
            forms:root.querySelectorAll('form').length, tables:root.querySelectorAll('table').length,
            tabs:[...root.querySelectorAll('[role=tab]')].filter(visible).length};
        })()`);
      } catch (error) { result.error = String(error.message || error).slice(0,300); }
      results.push(result);
      if (results.length % 25 === 0) await writeFile(join(dir,'tareas.json'),JSON.stringify(results,null,2));
    }
    await writeFile(join(dir,'tareas.json'),JSON.stringify(results,null,2));
    console.log('UI16 tareas por rol: ' + results.length + ' casos.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_ROLES') {
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const roles = new Map(matrix.roles.map(r => [r.name, r]));
    const cases = [...new Map(matrix.rows.map(r => [r.ruta + '|' + r.rol, {
      path: r.ruta, role: r.rol, allowed: r.tarea !== 'acceso denegado'
    }])).values()].filter(r => !process.env.LUMEFY_PANEL_ROLE_PATH || r.path === process.env.LUMEFY_PANEL_ROLE_PATH)
      .slice(0, Number(process.env.LUMEFY_PANEL_AUDIT_LIMIT || 10000));
    await send('Page.navigate', { url: origin + '/sales' });
    await wait(() => evaluate("location.origin === " + JSON.stringify(origin)), 'origen de roles');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      const role=JSON.parse(sessionStorage.getItem('qa-role') || '{}');
      localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Rol QA',
        company_id:'qa',branch_id:'branch-qa',is_superuser:!!role.platform,role:{name:role.name,permissions:role.permissions || {}},
        company:{id:'qa',name:'Comercio QA',currency:'COP'}}));
    ` });
    const results = [];
    for (const test of cases) {
      const path = panelTestPath(test.path);
      runtimeExceptions.length = 0;
      await evaluate("sessionStorage.setItem('qa-role'," + JSON.stringify(JSON.stringify(roles.get(test.role))) + ")");
      await send('Page.navigate', { url: origin + path });
      await sleep(900);
      let state;
      try { state = await evaluate("({path:location.pathname + location.search, text:document.body?.innerText.trim().length || 0})"); }
      catch { state = { path:'', text:0 }; }
      for (let n=0; n<40 && !state.text; n++) {
        await sleep(250);
        try { state=await evaluate("({path:location.pathname + location.search, text:document.body?.innerText.trim().length || 0})"); } catch {}
      }
      results.push({ ...test, actual:state.path, loaded:!!state.text,
        matches:!!state.text && (state.path === path) === test.allowed, exceptions:[...runtimeExceptions] });
      if (results.length % 25 === 0) await writeFile(join(dir, 'roles.json'), JSON.stringify(results, null, 2));
    }
    await writeFile(join(dir, 'roles.json'), JSON.stringify(results, null, 2));
    console.log('UI16 roles: ' + results.length + ' casos, ' + results.filter(r=>!r.matches || r.exceptions.length).length + ' discrepancias.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI16_TOUCH_FINAL') {
    const dir=resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);await mkdir(dir,{recursive:true});
    const audit=JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/UI16/cierre-final/dom.json'),'utf8'));
    const selected=process.env.LUMEFY_PANEL_AUDIT_PATHS
      ? new Set(JSON.parse(process.env.LUMEFY_PANEL_AUDIT_PATHS)) : null;
    const paths=[...new Set(audit.touchReview.map(r=>r.path))].filter(path=>!selected || selected.has(path)), results=[];
    await send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:false});
    for(const path of paths){
      await send('Page.navigate',{url:origin+panelTestPath(path)});
      await wait(()=>evaluate(`location.pathname+location.search===${JSON.stringify(panelTestPath(path))} && document.body.innerText.trim().length>15`),path);
      await sleep(350);
      const targets=await evaluate(`(() => {
        const root=document.querySelector('.page-wrapper') || document.body;
        const size=e=>{const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]};
        const adequate=e=>{const [w,h]=size(e);return w>=44 && h>=44};
        return [...root.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')].filter(e=>{
          const r=e.getBoundingClientRect(),s=getComputedStyle(e);
          if(!r.width || !r.height || s.visibility==='hidden' || s.display==='none' || Number(s.opacity)===0 ||
            e.closest('[aria-hidden=true],details:not([open])') || e.closest('.ng-input'))return false;
          if(adequate(e) || [...(e.labels || [])].some(adequate) || (e.closest('label') && adequate(e.closest('label'))))return false;
          return true;
        }).map(e=>({tag:e.tagName, type:e.getAttribute('type'),className:String(e.className).slice(0,70),
          label:(e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.innerText || '').trim().slice(0,65),size:size(e)})).slice(0,30);
      })()`);
      results.push({path,targets});
      await writeFile(join(dir,'targets.json'),JSON.stringify(results,null,2));
    }
  } else if (['UI14', 'UI15', 'UI16', 'UI16_CHANGED', 'UI16_TABLET'].includes(process.env.LUMEFY_PANEL_PHASE)) {
    const phase = process.env.LUMEFY_PANEL_PHASE;
    const panel = phase === 'UI14' ? 'Comercio' : phase === 'UI15' ? 'SaaS' : null;
    const dir = resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR);
    await mkdir(dir, { recursive: true });
    const matrix = JSON.parse(await readFile(resolve('../docs/odd-evidence/panel-ui/fase-2/matriz.json'), 'utf8'));
    const candidates = matrix.rutas.filter(r => r.panel && (!panel || r.panel === panel));
    if (panel !== 'Comercio' && phase !== 'UI16_CHANGED' && !candidates.some(r => r.path === '/apps/developers?section=review'))
      candidates.push({ path: '/apps/developers?section=review', component: 'DeveloperPortalComponent' });
    if (phase === 'UI16_CHANGED') {
      const paths = new Set(['/sales/quote','/sales/order','/admin/companies/new','/admin/companies/edit/:id','/admin/plans/new','/admin/plans/edit/:id']);
      for (let i=candidates.length-1; i>=0; i--) if (!paths.has(candidates[i].path)) candidates.splice(i,1);
    }
    if (process.env.LUMEFY_PANEL_AUDIT_PATHS) {
      const selected = new Set(JSON.parse(process.env.LUMEFY_PANEL_AUDIT_PATHS));
      for (let i=candidates.length-1;i>=0;i--) if (!selected.has(candidates[i].path)) candidates.splice(i,1);
    }
    const offset = Number(process.env.LUMEFY_PANEL_AUDIT_OFFSET || 0);
    const routes = candidates.slice(offset, offset + Number(process.env.LUMEFY_PANEL_AUDIT_LIMIT || 1000));
    const inspectPanel = () => {
            const root=document.querySelector('.page-wrapper') || document.querySelector('app-root') || document.body;
            const visible=e=>{const r=e.getBoundingClientRect(), s=getComputedStyle(e); return r.width>0 && r.height>0 && s.visibility!=='hidden' && s.display!=='none' && !e.closest('[aria-hidden=true]') && (!e.closest('details:not([open])') || !!e.closest('summary'))};
            const label=e=>e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby')||'').split(' ').map(id=>document.getElementById(id)?.textContent||'').join(' ').trim()
              || e.labels?.[0]?.textContent?.trim() || e.innerText?.trim() || e.getAttribute('title') || '';
            const controls=[...root.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')].filter(visible);
            const describe=e=>[e.tagName, String(e.className).slice(0,65), label(e).slice(0,65)];
            const unnamed=controls.filter(e=>!label(e)).map(describe).slice(0,15);
            const small=controls.filter(e=>{const r=e.getBoundingClientRect();return r.width<44 || r.height<44}).map(describe).slice(0,15);
            const covered=controls.filter(e=>{const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
              if(x<0||x>=innerWidth||y<0||y>=innerHeight)return false;
              const top=document.elementFromPoint(x,y);
              return top && !e.contains(top) && !top.contains(e) && !top.closest('label')?.contains(e);
            }).map(describe).slice(0,15);
            return {primaryHeaders: [...root.querySelectorAll('app-panel-header .btn-primary')].filter(visible).length, heading:root.querySelector('h1,h2,h3')?.textContent.trim().slice(0,100)||'',
              overflow:document.documentElement.scrollWidth>innerWidth+1, unnamed, small, covered, controls:controls.length};
    };
    const report = [];
    const resume = phase === 'UI16' && process.env.LUMEFY_PANEL_RESUME
      ? JSON.parse(await readFile(join(dir, 'rutas.json'), 'utf8')) : [];
    for (const route of routes) {
      const previous = resume.find(r => r.path === route.path && !r.error && r.sizes.length === 4);
      if (previous) { report.push(previous); continue; }
      const path = panelTestPath(route.path);
      const id = createHash('sha256').update(route.path).digest('hex').slice(0, 12);
      runtimeExceptions.length = 0;
      const entry = { path: route.path, url: path, component: route.component, sizes: [], exceptions: [] };
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await send('Page.navigate', { url: origin + path });
        let ready = false;
        for (let attempt = 0; attempt < 40; attempt++) {
          try { ready = await evaluate(`location.pathname + location.search === ${JSON.stringify(path)} && (document.body?.innerText.trim().length > 15)`); } catch {}
          if (ready) break;
          await sleep(200);
        }
        if (!ready) throw new Error('Ruta no activada: ' + JSON.stringify(await debug()));
        for (const width of phase === 'UI16_TABLET' ? [768] : [360, 768, 1440, 720]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : width === 720 ? 450 : 900, deviceScaleFactor: 1, mobile: false });
          await sleep(350);
          const state = await evaluate('(' + inspectPanel.toString() + ')()');
          const shot = width === 360 || width === 768 || width === 1440 ? id + '-' + width + '.png' : null;
          if (shot) {
            await evaluate("window.scrollTo({top:0,behavior:'instant'})");
            await sleep(150);
            const png = await send('Page.captureScreenshot', { format: 'png' });
            await writeFile(join(dir, shot), Buffer.from(png.data, 'base64'));
          }
          entry.sizes.push({ width, ...state, screenshot: shot });
        }
      } catch (error) { entry.error = String(error.message || error).slice(0, 1500); }
      entry.exceptions = [...runtimeExceptions];
      report.push(entry);
      // Checkpoint each route so an interrupted audit can be resumed from its evidence.
      await writeFile(join(dir, 'rutas.json'), JSON.stringify(report, null, 2));
    }
    if (phase === 'UI16') {
      await evaluate(`(() => {const b=document.createElement('button'); b.className='panel-negative-control';
        b.style.cssText='width:20px;height:20px;min-width:20px!important;min-height:20px!important;padding:0;border:0;display:block'; (document.querySelector('.page-wrapper') || document.querySelector('app-root')).prepend(b);})()`);
      const inspected = await evaluate('(' + inspectPanel.toString() + ')()');
      const negative = { unnamed: inspected.unnamed.some(x => x[1] === 'panel-negative-control'),
        small: inspected.small.some(x => x[1] === 'panel-negative-control') };
      assert.deepEqual(negative, { unnamed:true, small:true });
      await evaluate("document.querySelector('.panel-negative-control').remove()");
      await writeFile(join(dir, 'control-negativo.json'), JSON.stringify(negative, null, 2));
    }
    console.log(phase + ': ' + report.length + ' rutas examinadas. Revisar incidencias en rutas.json.');
  } else if (process.env.LUMEFY_PANEL_ROUTES || /^UI0[3-8]$/.test(process.env.LUMEFY_PANEL_PHASE || '')) {
    await mkdir(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), { recursive: true });
    const routes = process.env.LUMEFY_PANEL_ROUTES
      ? JSON.parse(await readFile(process.env.LUMEFY_PANEL_ROUTES, 'utf8'))
      : JSON.parse(await readFile(resolve('../docs/panel-ui-routes.json'), 'utf8'))[process.env.LUMEFY_PANEL_PHASE];
    const report = [];
    for (const [path, heading] of routes) {
      runtimeExceptions.length = 0;
      await send('Page.navigate', { url: origin + path });
      await wait(() => evaluate(`location.pathname === ${JSON.stringify(path.split('?')[0])} && !!document.querySelector('app-panel-header h1')`), path);
      for (const width of [360, 768, 1440, 720]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : width === 720 ? 450 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(400);
        const state = await evaluate(`(() => { const h = document.querySelector('app-panel-header h1'); return {
          title:h?.textContent.trim(), headingWidth:document.querySelector('app-panel-header')?.getBoundingClientRect().width,
          headingLines:h ? Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)) : 0,
          overflow:document.documentElement.scrollWidth > innerWidth + 1,
          outside:document.documentElement.scrollWidth > innerWidth + 1 ? [...document.querySelectorAll('body *')]
            .filter(e => e.getBoundingClientRect().right > innerWidth + 2).slice(0, 8)
            .map(e => [e.tagName, String(e.className).slice(0, 90), Math.round(e.getBoundingClientRect().right)]) : []}; })()`);
        assert.ok(state?.title?.includes(heading), path + ': título ' + JSON.stringify(state));
        assert.ok(state.headingWidth >= 100 && state.headingLines <= 4, path + ': cabecera estrecha ' + JSON.stringify(state));
        assert.equal(state.overflow, false, path + ' a ' + width + ' ' + JSON.stringify(state));
        if (width !== 720) await capturePanel(path.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_/, ''), width, send, evaluate);
        report.push({ path, width, ...state });
      }
      assert.equal(runtimeExceptions.length, 0, path + ': ' + runtimeExceptions.join(', '));
    }
    if (process.env.LUMEFY_PANEL_INTERACTIONS) {
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: origin + '/apps/ecommerce/design' });
      await wait(() => evaluate("!!document.querySelector('.visual-editor-panel-close')"), 'editor visual');
      await evaluate("document.querySelector('.visual-editor-panel-close').click()");
      await wait(() => evaluate("!!document.querySelector('.visual-editor-shell--sidebar-collapsed')"), 'editor expandido');
      await sleep(400);
      const visual = await evaluate(`(() => {
        const canvas = document.querySelector('.visual-editor-canvas-panel').getBoundingClientRect();
        const workspace = document.querySelector('.visual-editor-workspace').getBoundingClientRect();
        return { width: canvas.width, available: workspace.width };
      })()`);
      assert.ok(visual.available > 0 && visual.width >= visual.available - 2, JSON.stringify(visual));
      await capturePanel('editor-visual-expandido', 1440, send, evaluate);
      await send('Page.navigate', { url: origin + '/apps/ecommerce/design/collection' });
      await wait(() => evaluate("!!document.querySelector('[aria-label=\"Alternar vista previa\"]')"), 'editor de colección');
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
      await sleep(300);
      await evaluate("document.querySelector('[aria-label=\"Alternar vista previa\"]').click()");
      await wait(() => evaluate("!!document.querySelector('.collection-editor-shell--sidebar-collapsed')"), 'vista previa');
      const preview = await evaluate(`(() => { const area = document.querySelector('.collection-editor-preview-area');
        const workspace = document.querySelector('.collection-editor-workspace');
        return {width:area.getBoundingClientRect().width, available:workspace.getBoundingClientRect().width}; })()`);
      assert.ok(preview.available > 0 && preview.width >= preview.available - 2, JSON.stringify(preview));
      await evaluate("document.querySelector('[aria-label=\"Estructura de la página\"]').click()");
      await wait(() => evaluate("!!document.querySelector('.collection-editor-sidebar')"), 'estructura');
      const structure = await evaluate("document.querySelector('.collection-editor-sidebar').getBoundingClientRect().width");
      assert.ok(structure >= preview.available - 2, 'Estructura: ' + structure);
      await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), 'interacciones.json'),
        JSON.stringify({ visual, preview, structure }, null, 2));
    }
    await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), 'resultado.json'), JSON.stringify(report, null, 2));
    console.log('Panel: ' + routes.length + ' rutas verificadas en cuatro tamaños.');
  } else if (['UI11', 'UI12', 'UI13'].includes(process.env.LUMEFY_PANEL_PHASE)) {
    const phase = process.env.LUMEFY_PANEL_PHASE;
    await mkdir(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), { recursive: true });
    const shots = async name => {
      for (const width of [360, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(250);
        await capturePanel(name, width, send, evaluate);
      }
    };
    if (phase === 'UI11') {
      salesLarge = true;
      await send('Page.navigate', { url: origin + '/sales' });
      await wait(() => evaluate("!!document.querySelector('app-panel-pagination button:not([disabled]):last-child')"), 'paginación ventas');
      await evaluate("document.querySelector('app-panel-pagination button:last-child').click()");
      await wait(() => evaluate("document.querySelector('app-panel-pagination').textContent.includes('Página 2')"), 'segunda página');
      await shots('ventas-pagina-2');
      await evaluate("document.querySelector('app-panel-pagination button:first-child').click()");
      await wait(() => evaluate("document.querySelector('app-panel-pagination').textContent.includes('Página 1')"), 'primera página');
      await send('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('currentUser',JSON.stringify({id:'qa',company_id:'qa',is_superuser:true,role:{permissions:{all:true}},company:{currency:'COP'}}))" });
      companyMode = 'large';
      await send('Page.navigate', { url: origin + '/admin/companies' });
      await wait(() => evaluate("document.body.innerText.includes('50 empresas')"), 'empresas paginadas');
      await evaluate("document.querySelector('app-panel-pagination button:last-child').click()");
      await wait(() => evaluate("document.querySelector('app-panel-pagination').textContent.includes('Página 2')"), 'segunda página empresas');
      await evaluate(`(() => {const e=document.querySelector('#company-search'); e.value='extendido 119'; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await wait(() => evaluate("document.body.innerText.includes('extendido 119') && document.body.innerText.includes('1 empresa')"), 'búsqueda global');
      await shots('empresas-busqueda');
      await evaluate(`(() => {const e=document.querySelector('#company-search'); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await wait(() => evaluate("document.body.innerText.includes('50 empresas')"), 'limpiar búsqueda');
    } else if (phase === 'UI12') {
      await send('Page.navigate', { url: origin + '/logistics/package-types' });
      await wait(() => evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Nuevo Tipo'))"), 'tipos de empaque');
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Nuevo Tipo')).click()");
      await wait(() => evaluate("!!document.querySelector('ngb-modal-window #package-type-name')"), 'diálogo de empaque');
      assert.equal(await evaluate("document.activeElement.id"), 'package-type-name');
      await evaluate("[...document.querySelectorAll('ngb-modal-window button')].find(b=>b.textContent.trim()==='Crear').click()");
      await wait(() => evaluate("document.querySelector('ngb-modal-window [role=alert]')?.textContent.includes('requerido')"), 'error local del diálogo');
      assert.equal(await evaluate("document.querySelectorAll('ngb-modal-window').length"), 1);
      await shots('empaque-error');
      await evaluate("document.querySelector('ngb-modal-window').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await wait(() => evaluate("!document.querySelector('ngb-modal-window')"), 'cerrar diálogo');
      await wait(() => evaluate("document.activeElement.textContent.includes('Nuevo Tipo')"), 'retorno de foco');
      await send('Page.navigate', { url: origin + '/apps/admin' });
      await wait(() => evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Suspender')"), 'catálogo');
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Suspender').click()");
      await wait(() => evaluate("!!document.querySelector('.swal2-popup')"), 'impacto');
      assert.equal(await evaluate("document.querySelector('.swal2-popup').textContent.includes('2 empresas activas')"), true);
      await shots('suspension-impacto');
      await evaluate("document.querySelector('.swal2-cancel').click()");
      await wait(() => evaluate("!document.querySelector('.swal2-popup')"), 'cancelar');
      assert.equal(adminApps[0].is_active, true);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ocultar del catálogo').click()");
      await wait(() => evaluate("document.body.innerText.includes('Mostrar en catálogo')"), 'ocultar');
      assert.equal(adminApps[0].is_active, true);
      await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Suspender').click()");
      await wait(() => evaluate("!!document.querySelector('.swal2-textarea')"), 'motivo');
      await evaluate("document.querySelector('.swal2-textarea').value='Revisión QA'; document.querySelector('.swal2-confirm').click()");
      await wait(() => evaluate("document.body.innerText.includes('Reactivar')"), 'suspensión');
      assert.equal(adminApps[0].is_active, false);
    } else {
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: origin + '/sales?search=Cliente' });
      await wait(() => evaluate("!!document.querySelector('#mobile-collapse1')"), 'menú móvil');
      await evaluate("document.querySelector('#mobile-collapse1').click()");
      await wait(() => evaluate("document.querySelector('app-navigation').classList.contains('mob-open')"), 'abrir menú');
      assert.equal(await evaluate("document.querySelector('#mobile-collapse1').getAttribute('aria-expanded')"), 'true');
      await capturePanel('menu-abierto', 360, send, evaluate);
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await wait(() => evaluate("document.activeElement.id === 'mobile-collapse1'"), 'foco restaurado');
      await evaluate("document.querySelector('#mobile-collapse1').click()");
      await wait(() => evaluate("document.querySelector('app-navigation').classList.contains('mob-open')"), 'reabrir');
      await evaluate("document.querySelector('app-navigation a[href=\"/products\"]')?.click()");
      await wait(() => evaluate("location.pathname === '/products' && !document.querySelector('app-navigation').classList.contains('mob-open')"), 'navegación y cierre');
      await shots('navegacion-productos');
    }
    await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), 'resultado.json'), JSON.stringify({ phase, verified:true, fixture:'API sintética', widths:[360,768,1440] }, null, 2));
    console.log(phase + ': recorridos verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI10') {
    await mkdir(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), { recursive: true });
    const shots = async name => {
      for (const width of [360, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(250);
        assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth + 1'), false);
        await capturePanel(name, width, send, evaluate);
      }
    };
    await send('Page.navigate', { url: origin + '/products/create' });
    await wait(() => evaluate("!!document.querySelector('#product-name')"), 'producto nuevo');
    await evaluate("document.querySelector('form[appPanelForm] button[type=submit]').click()");
    await wait(() => evaluate("document.activeElement?.id === 'product-name'"), 'foco del primer error');
    assert.equal(await evaluate("document.querySelector('#product-name').getAttribute('aria-invalid')"), 'true');
    await shots('producto-error');
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
    const tabs = await evaluate(`[...document.querySelectorAll('.product-form-tabs [role=tab]')].map(el => ({
      left:el.getBoundingClientRect().left, right:el.getBoundingClientRect().right }))`);
    assert.ok(tabs.every(t => t.left >= 0 && t.right <= 360), JSON.stringify(tabs));
    await evaluate("document.querySelector('#product-tab-variants').click()");
    await wait(() => evaluate("!!document.querySelector('#product-panel-variants')"), 'variantes visibles');
    await capturePanel('producto-variantes', 360, send, evaluate);
    await send('Page.navigate', { url: origin + '/admin/plans/new' });
    await wait(() => evaluate("!!document.querySelector('#plan-name')"), 'plan nuevo');
    await evaluate("document.querySelector('form[appPanelForm] button[type=submit]').click()");
    await wait(() => evaluate("document.activeElement?.id === 'plan-name'"), 'foco del plan');
    assert.equal(await evaluate("document.querySelector('label[for=plan-name]').control.id"), 'plan-name');
    await evaluate(`(() => { const el=document.querySelector('#plan-limit-users'); el.value='0';
      el.dispatchEvent(new Event('input',{bubbles:true})); const name=document.querySelector('#plan-name');
      name.value='Plan QA'; name.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await wait(() => evaluate("document.body.innerText.includes('Usuarios: 0')"), 'límite cero');
    await shots('plan-formulario');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Cancelar').click()");
    await wait(() => evaluate("!!document.querySelector('.swal2-cancel')"), 'confirmación de salida');
    await evaluate("document.querySelector('.swal2-cancel').click()");
    assert.equal(await evaluate("document.querySelector('#plan-name').value"), 'Plan QA');
    await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), 'resultado.json'),
      JSON.stringify({ firstErrorFocus: true, tabsVisible: true, labelAssociation: true, zeroLimit: true, cancelPreserves: true }, null, 2));
    console.log('UI10: formularios verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI09') {
    await mkdir(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), { recursive: true });
    const sizes = [360, 768, 1440];
    const shots = async name => {
      for (const width of sizes) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
        await sleep(250);
        assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth + 1'), false);
        await capturePanel(name, width, send, evaluate);
      }
    };
    await send('Page.navigate', { url: origin + '/sales' });
    await wait(() => evaluate("!!document.querySelector('app-panel-header a.panel-action.btn-primary')"), 'acciones de ventas');
    assert.equal(await evaluate("document.querySelectorAll('app-panel-header .btn-primary').length"), 1);
    assert.equal(await evaluate("new URL(document.querySelector('app-panel-header .btn-primary').href).pathname"), '/sales/order');
    await evaluate("document.querySelector('[aria-label=\"Exportar pedidos\"]').click()");
    await wait(() => evaluate("!!document.querySelector('.sales-export-menu .dropdown-menu.show')"), 'menú de exportación');
    await evaluate("document.querySelector('[aria-label=\"Exportar pedidos\"]').click()");
    await shots('ventas-acciones');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('currentUser', JSON.stringify({
      id:'qa', company_id:'qa', role:{permissions:{view_sales:true}}, company:{currency:'COP'} }));` });
    await send('Page.navigate', { url: origin + '/sales?restricted=1' });
    await wait(() => evaluate("!!document.querySelector('app-panel-header h1')"), 'ventas restringidas');
    assert.equal(await evaluate("!!document.querySelector('app-panel-header a[href=\"/sales/order\"]')"), false);
    // Install a platform session for the company scenarios after the shared fixture.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('currentUser', JSON.stringify({
      id:'qa', company_id:'qa', is_superuser:true, role:{permissions:{all:true}}, company:{currency:'COP'} }));` });
    companyMode = 'empty';
    await send('Page.navigate', { url: origin + '/admin/companies?case=empty' });
    await wait(() => evaluate("document.body.innerText.includes('Aún no hay empresas')"), 'empresas vacías');
    assert.equal(await evaluate("document.querySelectorAll('a[href=\"/admin/companies/new\"]').length"), 1);
    companyMode = 'many';
    await send('Page.navigate', { url: origin + '/admin/companies?case=many' });
    await wait(() => evaluate("document.body.innerText.includes('30 empresas')"), 'empresas múltiples');
    await shots('empresas-acciones');
    await evaluate("const search = document.querySelector('#company-search'); search.value='inexistente'; search.dispatchEvent(new Event('input',{bubbles:true}));");
    await wait(() => evaluate("document.body.innerText.includes('No encontramos coincidencias')"), 'sin coincidencias');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Limpiar búsqueda')).click()");
    companyMode = 'error';
    await send('Page.navigate', { url: origin + '/admin/companies?case=error' });
    await wait(() => evaluate("document.body.innerText.includes('No se pudieron cargar las empresas')"), 'error de empresas');
    await evaluate("document.querySelector('[role=alert] button').click()");
    await wait(() => evaluate("document.body.innerText.includes('1 empresa')"), 'recuperación de empresas');
    await writeFile(join(resolve(process.env.LUMEFY_PANEL_EVIDENCE_DIR), 'resultado.json'),
      JSON.stringify({ sales: 'acción principal, exportación y rol restringido', companies: 'vacío, 30 registros, búsqueda, error y reintento', sizes }, null, 2));
    console.log('UI09: acciones y estados verificados.');
  } else if (process.env.LUMEFY_PANEL_PHASE === 'UI02') {
    await send('Page.navigate', { url: origin + '/sales?status=QUOTE&search=Cliente&page=1' });
    await wait(() => evaluate("document.querySelector('app-panel-header h1')?.textContent.includes('Ventas y pedidos') && !!document.querySelector('a[href*=venta-qa]')"), 'lista filtrada');
    assert.equal(await evaluate("document.querySelector('#salesSearch').value"), 'Cliente');
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
      await capturePanel('ventas', width, send, evaluate);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('.sales-card-actions a[href*=venta-qa]').click()");
    await wait(() => evaluate("document.querySelector('app-panel-header h1')?.textContent.includes('Cotización')"), 'detalle de cotización');
    await evaluate("[...document.querySelectorAll('button')].find(a=>a.textContent.includes('Volver a ventas')).click()");
    await wait(() => evaluate("location.pathname === '/sales' && document.querySelector('#salesSearch')?.value === 'Cliente'"), 'regreso a lista filtrada');
    assert.equal(await evaluate("new URLSearchParams(location.search).get('page')"), '1');
    console.log('UI02: lista, detalle y restauración de filtros verificados.');
  } else {
  await send('Page.navigate', { url: origin + '/products/edit/product-qa?supplier_id=supplier-qa' });
  await wait(() => evaluate("!!document.querySelector('#offer-currency')"), 'oferta');
  assert.equal(await evaluate("document.querySelector('#offer-currency').value"), 'COP');
  await evaluate(`(() => {const el=document.querySelector('#offer-cost');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'45000');
    el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await mkdir(join(evidence, 'A01'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('#offer-currency').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(400);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A01', `oferta-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Asociar proveedor')).click()");
  await wait(() => calls.length === 1, 'guardar oferta');
  assert.equal(calls[0].currency, 'COP'); assert.equal(calls[0].unit_cost, 45000);
  console.log('A01: moneda COP y capturas responsive verificadas');
  await send('Page.navigate', { url: origin + '/apps/admin' });
  await wait(() => evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ocultar del catálogo'))"), 'catálogo admin');
  await evaluate("document.querySelector('.admin-apps-page summary').click(); document.querySelector('.admin-apps-page form button[type=submit]').click()");
  await wait(() => evaluate("document.querySelectorAll('#app-name-error,#app-slug-error').length === 2"), 'errores del alta');
  await evaluate(`(() => { const set=(id,value)=>{const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};set('app-name','Aplicación de prueba');set('app-slug','app-prueba');document.querySelector('.admin-apps-page form button[type=submit]').click(); })()`);
  await wait(() => evaluate("document.querySelector('.admin-apps-page [role=alert]')?.innerText.includes('Servicio temporalmente')"), 'error recuperable del alta');
  assert.equal(await evaluate("document.getElementById('app-name').value"), 'Aplicación de prueba');
  await evaluate("document.querySelector('.admin-apps-page form button[type=submit]').click()");
  await wait(() => createAttempts === 2, 'reintento del alta');
  await wait(() => evaluate("!!document.querySelector('.swal2-confirm')"), 'confirmación del alta');
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 450, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Reflujo equivalente a 200 %');
  const headingContrast = await evaluate(`(() => {
    const heading=document.querySelector('app-panel-header h1');
    const rgb=s=>(s.match(/[\\d.]+/g)||[]).map(Number);
    let parent=heading, bg;
    while(parent){const c=rgb(getComputedStyle(parent).backgroundColor);if(c.length>=3 && (c.length<4 || c[3]===1)){bg=c;break;}parent=parent.parentElement;}
    const lum=c=>{const v=c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return .2126*v[0]+.7152*v[1]+.0722*v[2];};
    const a=lum(rgb(getComputedStyle(heading).color)),b=lum(bg||[255,255,255]);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  })()`);
  assert.ok(headingContrast >= 4.5, 'Contraste del título: ' + headingContrast);
  await evaluate("document.querySelector('.admin-apps-page summary').click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ocultar del catálogo')).click()");
  await wait(() => !adminApps[0].is_listed, 'ocultar');
  assert.equal(adminApps[0].is_active, true);
  await mkdir(join(evidence, 'A02'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await capturePanel('catalogo', width, send, evaluate);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Suspender').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A02', `catalogo-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Suspender').click()");
  await wait(() => evaluate("!!document.querySelector('.swal2-textarea')"), 'confirmación de impacto');
  await evaluate(`(() => {const el=document.querySelector('.swal2-textarea'); el.value='Prueba local';
    document.querySelector('.swal2-confirm').click();})()`);
  await wait(() => !adminApps[0].is_active, 'suspensión');
  console.log('A02: visibilidad y suspensión independientes verificadas');
  await send('Page.navigate', { url: origin + '/apps/installed/eleganthome/connections?default_supplier_id=supplier-qa' });
  await wait(() => evaluate("document.querySelector('#integration-provider')?.value === 'eleganthome'"), 'conector ElegantHome');
  await evaluate("document.querySelector('#integration-tab-connection').focus()");
  for (const [key, expected] of [['ArrowRight', 'catalog'], ['End', 'inventory'], ['Home', 'connection']]) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key });
    await wait(() => evaluate(`document.activeElement.id === 'integration-tab-${expected}' && document.activeElement.getAttribute('aria-selected') === 'true'`), key);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key });
  }
  assert.equal(await evaluate("document.querySelector('#integration-provider').disabled"), true);
  await mkdir(join(evidence, 'A03'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await capturePanel('conector', width, send, evaluate);
    await evaluate("document.querySelector('#integration-provider').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A03', `conector-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log('A03: entrada de app selecciona conector autorizado');
  await send('Page.navigate', { url: origin + '/products/edit/product-qa?offer_id=offer-1' });
  await wait(() => evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar oferta')"), 'editar oferta');
  await mkdir(join(evidence, 'A04'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('#offer-cost').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A04', 'editar-oferta-' + width + '.png'), Buffer.from(shot.data, 'base64'));
  }
  await evaluate(`(() => {const el=document.querySelector('#offer-cost');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'47000');
    el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Guardar oferta').click()");
  await wait(() => offers[0]?.unit_cost === 47000, 'guardar edición');
  console.log('A04: edición de oferta verificada');
  await send('Page.navigate', { url: origin + '/purchasing/orders/view/purchase-qa' });
  await wait(() => evaluate("document.body.innerText.includes('Orden de Compra:')"), 'compra recibida');
  await mkdir(join(evidence, 'A05'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("([...document.querySelectorAll('.purchase-line, .table-responsive')].find(e=>e.getBoundingClientRect().width>0)||document.body).scrollIntoView({block:'center',behavior:'instant'})");
    await sleep(350);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A05', `compra-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Devolver al proveedor')).click()");
  await wait(() => evaluate("!!document.querySelector('[data-return-quantity], input[max=\"1\"]')"), 'devolución parcial');
  console.log('A05: saldo retornable y formulario verificados');
  await send('Page.navigate', { url: origin + '/apps/installed/eleganthome/connections?default_supplier_id=supplier-qa' });
  await wait(() => evaluate("document.querySelector('#integration-provider')?.value === 'eleganthome'"), 'asistente');
  await mkdir(join(evidence, 'A06'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('#integration-provider').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A06', `asistente-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate(`(() => {const el=document.querySelector('#integration-base-url');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'https://provider.example.test');
    el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Probar y continuar')).click()");
  await wait(() => evaluate("!!document.querySelector('#integration-products-path')"), 'continuar catálogo');
  console.log('A06: prueba y continuación del asistente verificadas');
  await send('Page.navigate', { url: origin + '/integrations' });
  await wait(() => evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.includes('Mapeo'))"), 'mapeo');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Mapeo')).click()");
  await wait(() => evaluate("!!document.querySelector('.mapping-field')"), 'campos de mapeo');
  await mkdir(join(evidence, 'A07'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.querySelector('.mapping-field').scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A07', `mapeo-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Simular catálogo')).click()");
  await wait(() => evaluate("document.body.innerText.includes('SKU duplicado')"), 'conflicto en simulación');
  console.log('A07: mapeo y conflicto en simulación verificados');
  await send('Page.navigate', { url: origin + '/apps/store' });
  await wait(() => evaluate("!!document.querySelector('.tile-open')"), 'catálogo marketplace');
  await evaluate("document.querySelector('.tile-open').click()");
  await sleep(500);
  console.log('A08 foco', await evaluate("({active:document.activeElement?.outerHTML.slice(0,180), drawer:!!document.querySelector('.detail-drawer'), close:!!document.querySelector('.detail-close')})"));
  await wait(() => evaluate("document.querySelector('.detail-drawer')?.contains(document.activeElement)"), 'foco del diálogo');
  await mkdir(join(evidence, 'A08'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A08', `detalle-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await wait(() => evaluate("!document.querySelector('.detail-drawer') && document.activeElement?.classList.contains('tile-open')"), 'retorno de foco');
  console.log('A08: diálogo y retorno de foco verificados');
  await send('Page.navigate', { url: origin + '/apps/developers' });
  await wait(() => evaluate("!!document.querySelector('#org option[value=org-qa]')"), 'editor');
  await evaluate(`(() => {const el=document.querySelector('#org'); el.value='org-qa'; el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(() => evaluate("!!document.querySelector('select option[value=dev-app-qa]')"), 'app del editor');
  await evaluate(`(() => {const el=[...document.querySelectorAll('select')].find(e=>e.querySelector('option[value=dev-app-qa]')); el.value='dev-app-qa'; el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(() => evaluate("!![...document.querySelectorAll('button')].find(b=>b.innerText.includes('Corregir y preparar'))"), 'versión rechazada');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Corregir y preparar')).click()");
  await wait(() => evaluate("document.body.innerText.includes('Vista previa de la ficha')"), 'borrador recuperado');
  await mkdir(join(evidence, 'A09'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await evaluate("[...document.querySelectorAll('strong')].find(e=>e.innerText.includes('Vista previa de la ficha')).scrollIntoView({block:'center',behavior:'instant'})"); await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A09', `portal-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log('A09: recuperación y vista previa verificadas');
  await send('Page.navigate', { url: origin + '/apps/developers?section=review' });
  await wait(() => evaluate("document.body.innerText.includes('App B') && document.querySelectorAll('input').length >= 2"), 'cola de revisión');
  await mkdir(join(evidence, 'A10'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A10', `revision-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  console.log('A10: cola y motivos independientes verificados');
  await send('Page.navigate', { url: origin + '/apps/store?default_supplier_id=supplier-qa' });
  await wait(() => evaluate("!!document.querySelector('.tile-open')"), 'app con conector');
  await evaluate("document.querySelector('.tile-open').click()");
  await wait(() => evaluate("!!document.querySelector('.detail-drawer')"), 'detalle de conexión');
  await mkdir(join(evidence, 'A11'), { recursive: true });
  const connectorShot = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(evidence, 'A11', 'app-conector.png'), Buffer.from(connectorShot.data, 'base64'));
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
    await sleep(350);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'A11', `app-conector-${width}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('.detail-actions button')].find(b=>b.innerText.includes('Abrir configuración')).click()");
  await wait(() => evaluate("document.querySelector('#integration-provider')?.value === 'eleganthome'"), 'ruta genérica autorizada');
  assert.equal(await evaluate("location.search.includes('supplier-qa')"), true);
  console.log('A11: contrato y destino del conector verificados');
  }
} catch (error) { console.error(await debug?.().catch(() => null)); throw error; }
finally { socket?.close(); browser.kill(); server.close(); await sleep(400); await rm(profile, { recursive: true, force: true }).catch(() => {}); }
