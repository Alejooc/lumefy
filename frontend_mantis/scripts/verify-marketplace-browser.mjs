import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('dist');
const evidence = resolve('../docs/odd-evidence/proveedores-marketplace/PM14');
const profile = await mkdtemp(join(tmpdir(), 'lumefy-marketplace-'));
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = resolve(root, '.' + pathname);
  try {
    if (!file.startsWith(root + '\\') && !file.startsWith(root + '/')) throw new Error();
    const data = await readFile(extname(file) ? file : join(root, 'index.html'));
    res.setHeader('Content-Type', mime[extname(file)] || 'text/html'); res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-background-networking', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function wait(fn) {
  for (let i = 0; i < 160; i++) { try { const result = await fn(); if (result) return result; } catch {} await sleep(250); }
  throw new Error('Tiempo agotado esperando la interfaz');
}
let socket;
try {
  const port = await wait(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]));
  const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; const timer = setTimeout(() => { pending.delete(key); reject(new Error(method)); }, 10000);
    pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params }));
  });
  const org = { id: 'org-qa', name: 'Editor de prueba', role: 'OWNER' };
  const app = { id: 'app-qa', slug: 'catalogo-prueba' };
  const catalog = [{ id: 'def-qa', slug: 'catalogo-prueba', name: 'Catálogo de prueba', description: 'Consulta de catálogo sintético',
    category: 'Integraciones', version: '1.0.0', requested_scopes: ['products:read'], capabilities: ['external_api'],
    pricing_model: 'free', monthly_price: 0, is_listed: true, is_active: true, installed: false, is_enabled: false, config_schema: {} }];
  let purchase;
  let returns = 0;
  let draftAttempts = 0;
  let savedSource = null;
  let confirmedPlan = false;
  let reviewStatus = 'SUBMITTED';
  const reviewFixture = { id: 'version-qa', application_id: 'app-qa', version: '1.0.0', publisher: 'Editor de prueba',
    app_slug: 'catalogo-prueba', manifest: { name: 'Catálogo de prueba', description: 'Consulta sintética', requested_scopes: ['products:read'] },
    changes: { requested_scopes: { before: [], after: ['products:read'] } }, history: [] };
  const sourceFixture = { id: 'source-qa', name: 'REST QA', provider_key: 'custom_rest', source_type: 'REST',
    base_url: 'https://example.test', auth_type: 'bearer', credentials_configured: true, configuration: {},
    status: 'CONNECTED', is_active: true, inventory_sync_mode: 'MANUAL' };
  const resetPurchase = () => ({ id: 'purchase-qa', supplier_id: 'north', branch_id: 'branch-qa',
    status: 'RECEIVED', payment_method: 'CREDIT', total_amount: 30, created_at: '2026-12-01T12:00:00Z',
    supplier: { name: 'Distribuidora Norte' }, branch: { name: 'Bodega QA' },
    items: [{ id: 'item-qa', product_id: 'product-qa', quantity: 3, received_qty: 3, returned_qty: 0,
      unit_cost: 10, subtotal: 30, product: { name: 'Sábana', sku: 'S-160', tracking_type: 'LOT' } }] });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Fetch.requestPaused') {
      const { requestId, request } = message.params;
      const url = new URL(request.url);
      let action;
      if (url.origin === origin && !url.pathname.startsWith('/api/v1/')) action = send('Fetch.continueRequest', { requestId });
      else if (url.origin === origin || url.origin === 'http://localhost:8000') {
        const path = url.pathname;
        if (path.endsWith('/purchases/purchase-qa/return')) { returns++; purchase.items[0].returned_qty = 1; }
        const draftTest = path.endsWith('/integrations/test-draft') && request.method === 'POST';
        if (draftTest) draftAttempts++;
        if (path.endsWith('/integrations/sources') && request.method === 'POST') savedSource = sourceFixture;
        if (path.endsWith('/catalog-plan/confirm')) confirmedPlan = true;
        if (path.endsWith('/developer-marketplace/review/version-qa') && request.method === 'POST') {
          const action = JSON.parse(request.postData || '{}').action;
          reviewStatus = ({ review: 'IN_REVIEW', approve: 'APPROVED', publish: 'PUBLISHED' })[action] || reviewStatus;
        }
        const value = path.endsWith('/integrations/sources') ? (request.method === 'POST' ? sourceFixture : savedSource ? [savedSource] : []) :
          path.endsWith('/developer-marketplace/review') ? [{ ...reviewFixture, status: reviewStatus }] :
          path.endsWith('/developer-marketplace/review/version-qa') ? { ...reviewFixture, status: reviewStatus } :
          path.endsWith('/mapping-suggestion') ? { source_id: 'source-qa', success: true, message: 'Campos detectados',
            sample_count: 1, catalog_mode: 'auto', detected_shape: 'simple', mapping: { 'product.sku': 'reference' },
            attribute_selection: {}, collections: {}, detected_paths: [], warnings: [], suggestions: [{ canonical: 'product.sku',
              source_path: 'reference', confidence: 100, required: true, kind: 'scalar', candidates: ['reference'],
              attribute_keys: [], source_example: 'EXT-1', result_example: 'product.sku: EXT-1' }] } :
          path.endsWith('/catalog-plan/confirm') ? { id: 'run-qa', source_id: 'source-qa', sync_type: 'CATALOG', status: 'SUCCESS',
            products_created: 1, products_updated: 0, items_failed: 0, details: {} } :
          path.endsWith('/catalog-plan') ? { counts: { create: 1, update: 0, keep: 0, conflict: 0, invalid: 0, explicit_removal: 0 },
            field_states: {}, received_count: 1, not_returned_count: null, not_returned_external_ids: [], snapshot_complete: false,
            detached_count: 0, conflicts: [], warnings: [], configuration_fingerprint: 'a'.repeat(64) } :
          path.endsWith('/mapping-confirm') ? sourceFixture :
          draftTest ? (draftAttempts % 2 ? { detail: 'Proveedor de prueba no disponible' } :
          { success: true, message: 'Conexión probada', sample_count: 2 }) :
          path.endsWith('/products/product-qa/pricing-sources') ? {
          currency: 'COP', base_price: 100, average_cost: 70, margin_on_sale: 30, markup_on_cost: 42.86,
          sources: [{ name: 'Distribuidora Norte', variant_id: null, cost: 55, price: 90, currency: 'USD', synced_at: null, fresh: true }],
          publications: [{ store: 'Tienda QA', published: true, base_or_override: 125, currency: 'COP', has_price_list: true }]
        } : path.endsWith('/products/product-qa') ? { id: 'product-qa', name: 'Sábana QA', sku: 'S-160',
          price: 100, cost: 70, product_type: 'STORABLE', variants: [], images: [] } :
          path.includes('/apps/install/catalogo-prueba') ? { slug: 'catalogo-prueba', name: 'Catálogo de prueba',
          oauth_client_id: 'client-qa', new_client_secret: 'synthetic-secret' } :
          path.includes('/purchases/purchase-qa') ? purchase : path.endsWith('/workspace') ? [org] : path.endsWith('/apps') ? [app] :
          path.endsWith('/sandbox') ? { access_token: 'synthetic-sandbox', expires_in: 600,
            catalog_path: '/api/v1/external-apps/sandbox/v1/products' } :
          path.endsWith('/versions') ? [{ ...reviewFixture, status: 'DRAFT',
            manifest: { ...reviewFixture.manifest, capabilities: ['external_api'] } }] :
          path.endsWith('/apps/catalog') ? catalog : [];
        action = send('Fetch.fulfillRequest', { requestId, responseCode: draftTest && draftAttempts % 2 ? 502 : 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }],
          body: Buffer.from(JSON.stringify(value)).toString('base64') });
      } else action = send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      void action.catch(() => {});
    }
    const task = pending.get(message.id);
    if (task) { pending.delete(message.id); clearTimeout(task.timer); message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result); }
  };
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.origin === ${JSON.stringify(origin)}) {
    localStorage.setItem('currentUser', JSON.stringify({ id:'user-qa', email:'qa@example.test', full_name:'Comerciante QA', company_id:'company-qa', is_superuser: new URLSearchParams(location.search).has('qa_admin'), role:{name:'Administrador',permissions:{all:true}} }));
    localStorage.setItem('access_token','synthetic');
  }` });
  await mkdir(evidence, { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 360 });
    await send('Page.navigate', { url: origin + '/apps/developers' });
    await wait(() => evaluate("!!document.querySelector('#org option[value=org-qa]')"));
    await evaluate("document.querySelector('#org').value='org-qa'; document.querySelector('#org').dispatchEvent(new Event('change', {bubbles:true}))");
    await wait(() => evaluate("!!document.querySelector('select option[value=app-qa]')"));
    await evaluate("Array.from(document.querySelectorAll('select')).find(s => s.querySelector('option[value=app-qa]')).value='app-qa'; Array.from(document.querySelectorAll('select')).find(s => s.querySelector('option[value=app-qa]')).dispatchEvent(new Event('change',{bubbles:true}))");
    await wait(() => evaluate("!!document.querySelector('input[name=version]')"));
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, 'Desbordamiento del portal ' + width);
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Probar catálogo aislado')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Acceso temporal de prueba')"));
    await evaluate("Array.from(document.querySelectorAll('h3')).find(h => h.textContent.includes('Acceso temporal de prueba')).scrollIntoView({block:'center'})");
    await sleep(200);
    const sandboxShot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'sandbox-' + width + '.png'), Buffer.from(sandboxShot.data, 'base64'));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cerrar acceso')).click()");
    await writeFile(join(evidence, 'portal-' + width + '.png'), Buffer.from(screenshot.data, 'base64'));
    await evaluate("document.querySelector('input[name=version]').scrollIntoView({block:'center'})");
    await sleep(300);
    const draft = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'borrador-' + width + '.png'), Buffer.from(draft.data, 'base64'));
    purchase = resetPurchase();
    await send('Page.navigate', { url: origin + '/purchasing/orders/view/purchase-qa' });
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Devolver al proveedor'))"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Devolver al proveedor')).click()");
    await wait(() => evaluate("!!document.querySelector('#supplier-return-reason')"));
    await evaluate("document.querySelector('#supplier-return-reason').scrollIntoView({block:'center'})");
    await sleep(300);
    const returned = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'devolucion-' + width + '.png'), Buffer.from(returned.data, 'base64'));
    await evaluate(`(() => { const reason = document.querySelector('#supplier-return-reason');
      reason.value = 'Lote defectuoso de prueba'; reason.dispatchEvent(new Event('input',{bubbles:true}));
      const qty = Array.from(document.querySelectorAll('input[max]')).find(e => e.offsetParent !== null);
      qty.value = '1'; qty.dispatchEvent(new Event('input',{bubbles:true}));
      const lot = Array.from(document.querySelectorAll('input[placeholder="Lote de origen"]')).find(e => e.offsetParent !== null); lot.value = 'LOTE-QA';
      lot.dispatchEvent(new Event('input',{bubbles:true}));
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Registrar devolución')).click(); })()`);
    await wait(() => evaluate("!!document.querySelector('.swal2-confirm')"));
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(() => returns === [360, 768, 1440].indexOf(width) + 1);
    await send('Page.navigate', { url: origin + '/products/edit/product-qa' });
    await wait(() => evaluate("!!document.querySelector('#product-tab-inventory')"));
    await evaluate("document.querySelector('#product-tab-inventory').click()");
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Consultar precios'))"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Consultar precios')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Distribuidora Norte')"));
    await evaluate("Array.from(document.querySelectorAll('h6')).find(e => e.textContent.includes('Precios y origen')).scrollIntoView({block:'center'})");
    await sleep(300);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, 'Desbordamiento de precios ' + width);
    const prices = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'precios-' + width + '.png'), Buffer.from(prices.data, 'base64'));
    savedSource = null; confirmedPlan = false;
    await send('Page.navigate', { url: origin + '/integrations' });
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Nueva conexión'))"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Nueva conexión')).click()");
    await wait(() => evaluate("!!document.querySelector('#integration-tab-connection')"));
    await sleep(300);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, 'Desbordamiento de conexión ' + width);
    const connection = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'conexion-' + width + '.png'), Buffer.from(connection.data, 'base64'));
    await evaluate(`(() => { for (const [label, value] of [['Nombre de la conexión','REST QA'],
      ['URL base','https://example.test'], ['Token / API key','synthetic-token']]) {
      const input = document.querySelector('[aria-label="' + label + '"]'); input.value = value;
      input.dispatchEvent(new Event('input',{bubbles:true})); } })()`);
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Probar sin guardar')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Prueba sin cambios guardados')"));
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Nombre de la conexión\"]').value === 'REST QA'"), true);
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Probar sin guardar')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Conexión probada')"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Guardar conexión')).click()");
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Simular catálogo'))"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Mapeo pendiente') || b.textContent.includes('Homologación')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Origen:')"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Confirmar y guardar mapeo')).click()");
    await wait(() => evaluate("!document.querySelector('.mapping-card')"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Simular catálogo')).click()");
    await wait(() => evaluate("document.body.textContent.includes('Simulación de catálogo:')"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Confirmar sincronización de catálogo')).click()");
    await wait(() => confirmedPlan);
    await send('Page.navigate', { url: origin + '/apps/store' });
    await wait(() => evaluate("!!document.querySelector('.app-tile')"));
    if (width === 1440) {
      await evaluate("document.querySelector('.tile-open').focus()");
      assert.equal(await evaluate("document.activeElement.classList.contains('tile-open')"), true);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    } else await evaluate("document.querySelector('.app-tile').click()");
    await wait(() => evaluate("!!document.querySelector('.detail-drawer')"));
    await sleep(700);
    const detail = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'app-detalle-' + width + '.png'), Buffer.from(detail.data, 'base64'));
    if (width === 1440) {
      // Equivalent CSS viewport for a 1440px desktop at 200% zoom.
      await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 450, deviceScaleFactor: 2, mobile: false });
      await sleep(300);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, 'Desbordamiento al 200%');
      const zoom = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(evidence, 'app-detalle-zoom-200.png'), Buffer.from(zoom.data, 'base64'));
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Instalar app')).click()");
    await wait(() => evaluate("!!document.querySelector('.swal2-confirm')"));
    await evaluate("document.querySelector('.swal2-confirm').click()");
    await wait(() => evaluate("!!document.querySelector('#credential-title')"));
    await evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Ya guardé las credenciales')).click()");
    reviewStatus = 'SUBMITTED';
    await send('Page.navigate', { url: origin + '/apps/developers?qa_admin=1' });
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Iniciar revisión'))"));
    await evaluate("Array.from(document.querySelectorAll('h2')).find(e => e.textContent.includes('Revisión de plataforma')).scrollIntoView({block:'center'})");
    await sleep(300);
    const review = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, 'revision-' + width + '.png'), Buffer.from(review.data, 'base64'));
    await evaluate(`(() => { const label = Array.from(document.querySelectorAll('label')).find(e => e.textContent.includes('Motivo de la acción'));
      const input = label.querySelector('input'); input.value='Validación QA'; input.dispatchEvent(new Event('input',{bubbles:true}));
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Iniciar revisión')).click(); })()`);
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Aprobar'))"));
    await evaluate(`(() => { const label = Array.from(document.querySelectorAll('label')).find(e => e.textContent.includes('Motivo de la acción'));
      const input = label.querySelector('input'); input.value='Aprobación QA'; input.dispatchEvent(new Event('input',{bubbles:true}));
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Aprobar')).click(); })()`);
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Publicar'))"));
    await evaluate(`(() => { const label = Array.from(document.querySelectorAll('label')).find(e => e.textContent.includes('Motivo de la acción'));
      const input = label.querySelector('input'); input.value='Publicación QA'; input.dispatchEvent(new Event('input',{bubbles:true}));
      Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Publicar')).click(); })()`);
    await wait(() => evaluate("Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Suspender'))"));
  }
  console.log('Portal verificado en 360, 768 y 1440 px');
} finally {
  socket?.close(); browser.kill(); server.close(); await sleep(500); await rm(profile, { recursive: true, force: true }).catch(() => {});
}
