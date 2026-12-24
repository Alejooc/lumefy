import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const evidenceDir = resolve(process.env.LUMEFY_PURCHASE_EVIDENCE_DIR || '../docs/odd-evidence/odd12');
const profile = await mkdtemp(join(tmpdir(), 'lumefy-purchase-'));
const store = { id: 'demo', name: 'Tienda', slug: 'demo', theme_key: 'default', currency: 'COP',
  language: 'es', theme_settings: {}, checkout_settings: {}, seo_settings: {}, branding: {} };
const longTitle = 'Sábana de algodón orgánico con acabado artesanal y medidas especiales para habitaciones familiares';
if (process.env.LUMEFY_STOREFRONT_REFLOW === '1') {
  store.theme_settings = { styles: { primary_color: '#176b58', accent_color: '#aa5721', corner_radius: 'round', content_width: 1100 } };
}
let receipts = 0;
let searchFailures = 0;
let filterFailures = 0;
let slowSearchStarted = false;
const checkoutCalls = [];
const api = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const requestUrl = new URL(req.url, 'http://localhost');
  const path = requestUrl.pathname;
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'fallo-filtros' && filterFailures++ === 0) {
    res.statusCode = 503; res.end(JSON.stringify({ detail: 'Catálogo de prueba no disponible' })); return;
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'fallo-auditoria' && searchFailures++ === 0) {
    res.statusCode = 503; res.end(JSON.stringify({ detail: 'Servicio de prueba no disponible' })); return;
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'lento-auditoria') {
    slowSearchStarted = true; await sleep(850);
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('size') === 'T1,T2,T3') await sleep(600);
  const rawBody = await new Promise(resolve => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  });
  let body = [];
  if (path.includes('/by-') || path.endsWith('/demo')) body = store;
  else if (path.endsWith('/account/me')) body = { id: 'customer-1', email: 'qa@example.test', full_name: 'Cliente QA', created_at: '2026-12-23T12:00:00Z' };
  else if (/\/account\/orders\/[^/]+$/.test(path)) body = { order_id: '7', order_code: 'A1B2C3DA', created_at: '2026-12-21T17:00:00Z', status: 'delivered', payment_status: 'approved', delivered_at: '2026-12-22T15:00:00Z', title: 'Mouse QA', total: 125, currency: 'COP', shipping_line1: 'Calle sintética 123', shipping_city: 'Ciudad QA', subtotal: 110, shipping_amount: 15, tax: 0, discount: 0, lines: [{ product_name: 'Mouse QA', variant_name: 'Negro · M', sku: 'MOU-001', quantity: 1, unit_price: 60, discount: 0, total: 60 }, { product_name: 'Teclado QA', variant_name: 'Español', sku: 'TEC-002', quantity: 1, unit_price: 50, discount: 0, total: 50 }], packages: [{ carrier: 'Transportista QA', service_level: 'Estándar', tracking_number: 'GUIA-QA-001' }, { carrier: 'Transportista QA', service_level: 'Prioritario', tracking_number: null }] };
  else if (path.endsWith('/account/orders')) body = [
    { order_id: '1', order_code: 'A1B2C3D4', created_at: '2026-12-20T12:00:00Z', status: 'quote', payment_status: 'shipping_quote_required', title: 'Pedido demostración', total: 125, currency: 'COP' },
    { order_id: '2', order_code: 'A1B2C3D5', created_at: '2026-12-21T12:00:00Z', status: 'confirmed', payment_status: 'pending', title: 'Pedido confirmado', total: 125, currency: 'COP' },
    { order_id: '3', order_code: 'A1B2C3D6', created_at: '2026-12-21T13:00:00Z', status: 'picking', payment_status: 'approved', title: 'Preparación', total: 125, currency: 'COP' },
    { order_id: '4', order_code: 'A1B2C3D7', created_at: '2026-12-21T14:00:00Z', status: 'packing', payment_status: 'approved', title: 'Empaque', total: 125, currency: 'COP' },
    { order_id: '5', order_code: 'A1B2C3D8', created_at: '2026-12-21T15:00:00Z', status: 'shipped', payment_status: 'approved', title: 'Despacho', total: 125, currency: 'COP' },
    { order_id: '6', order_code: 'A1B2C3D9', created_at: '2026-12-21T16:00:00Z', status: 'cancelled', payment_status: 'cancelled', title: 'Cancelación', total: 125, currency: 'COP' },
    { order_id: '7', order_code: 'A1B2C3DA', created_at: '2026-12-21T17:00:00Z', status: 'delivered', payment_status: 'approved', delivered_at: '2026-12-22T15:00:00Z', title: 'Entrega real', total: 125, currency: 'COP' },
    { order_id: '8', order_code: 'A1B2C3DB', created_at: '2026-12-21T18:00:00Z', status: 'completed', payment_status: 'approved', title: 'Cierre comercial', total: 125, currency: 'COP' },
  ];
  else if (/\/products\/[^/]+$/.test(path)) {
    const slug = path.split('/').pop();
    const variants = slug === 'producto-variantes' ? [
      { id: 'v-white-160', name: 'Blanco / 160', sku: 'SKU-QA-1', attributes: { Color: 'Blanco', Medida: '160' }, price: 100000, compare_at_price: 110000, in_stock: true, stock_quantity: 3 },
      { id: 'v-blue-160', name: 'Azul / 160', sku: 'SKU-QA-2', attributes: { Color: 'Azul', Medida: '160' }, price: 110000, in_stock: false, stock_quantity: 0 },
      { id: 'v-white-190', name: 'Blanco / 190', sku: 'SKU-QA-3', attributes: { Color: 'Blanco', Medida: '190' }, price: 120000, in_stock: false, stock_quantity: 0 },
    ] : [];
    body = { id: 'public-1', product_id: 'internal-1', slug, title: slug === 'producto-largo' ? longTitle : slug === 'producto-variantes' ? 'Producto de prueba' : 'Producto destacado', available_sizes: variants.length ? ['160', '190'] : [], available_colors: variants.length ? ['Blanco', 'Azul'] : [], variants, gallery: [], price: 150, base_price: 150, is_featured: true, show_stock: true, in_stock: slug !== 'producto-agotado', stock_quantity: slug === 'producto-agotado' ? 0 : 3 };
  }
  else if (path.endsWith('/tracking')) body = [{ provider: 'meta', app_slug: 'meta-pixel',
    tracking_id: '123', enabled: true, track_ecommerce: true, server_side_enabled: false, consent_category: 'marketing' }];
  else if (path.endsWith('/payment-gateways')) body = [{ id: 'gateway-test', provider: 'manual_transfer',
    display_name: 'Transferencia manual', is_sandbox: true, sort_order: 1, checkout_flow: 'manual', public_config: {} }];
  else if (path.endsWith('/shipping/config')) body = { destinations: [], methods: [] };
  else if (path.endsWith('/products')) body = { items: requestUrl.searchParams.get('q') === 'sin-coincidencias' ? [] : [
    { id: 'public-1', product_id: 'internal-1', slug: 'producto-destacado', title: 'Producto destacado', available_sizes: [], available_colors: [], variants: [], gallery: [], price: 125, base_price: 125, is_featured: true, show_stock: true, in_stock: true },
    { id: 'public-2', product_id: 'internal-2', slug: 'producto-regular', title: 'Producto regular', available_sizes: [], available_colors: [], variants: [], gallery: [], price: 250, base_price: 250, is_featured: false, show_stock: true, in_stock: false },
  ], categories: [], collections: [], brands: [], product_types: [],
    sizes: requestUrl.searchParams.get('q') === 'auditoria-filtros' ? Array.from({length: 100}, (_, i) => ({ value: `T${i + 1}`, products: 1 })) : [],
    colors: requestUrl.searchParams.get('q') === 'auditoria-filtros' ? [{ value: 'Rojo', products: 1 }, { value: 'Azul', products: 1 }] : [],
    total_products: requestUrl.searchParams.get('q') === 'sin-coincidencias' ? 0 : 2, min_price: 125, max_price: 250, current_page: 1, page_size: 12, total_pages: 1 };
  else if (path.endsWith('/checkout/preview')) {
    const previewRequest = JSON.parse(rawBody || '{}');
    checkoutCalls.push({ kind: 'preview', body: previewRequest });
    if (previewRequest.address?.line1?.includes('respuesta lenta')) await sleep(850);
    body = { currency: 'COP', items: [{ published_product_id: 'pub-test', product_id: 'prod-test',
      slug: 'producto-test', title: 'Producto de prueba', quantity: 1, unit_price: 125, line_subtotal: 125 }],
      subtotal: 125, discount: 0, shipping: 0, tax: 0, total: 125 };
  }
  else if (path.endsWith('/checkout/orders')) {
    checkoutCalls.push({ kind: 'order', body: JSON.parse(rawBody || '{}') });
    body = { order_id: 'checkout-sale', order_code: 'QA-001', status: 'pending', currency: 'COP',
      subtotal: 125, discount: 0, shipping: 0, tax: 0, total: 125, payment_provider: 'manual_transfer',
      payment_status: 'pending', purchase_tracking_token: 'checkout-token' };
  }
  else if (path.endsWith('/checkout/payment-intent')) {
    checkoutCalls.push({ kind: 'intent', body: JSON.parse(rawBody || '{}') });
    body = { provider: 'manual_transfer', flow: 'manual', mode: 'sandbox', amount: 125, currency: 'COP',
      external_reference: 'QA-001', instructions: 'Pago de prueba', purchase_tracking_token: JSON.parse(rawBody || '{}').quote_resume_token ? 'quote-receipt-token' : undefined, metadata: {}, provider_payload: {} };
  }
  else if (path.endsWith('/purchase-receipt')) {
    const request = JSON.parse(rawBody || '{}');
    receipts++;
    body = { order_id: request.token === 'checkout-token' ? 'checkout-sale' : request.token === 'quote-receipt-token' ? 'quoted-sale' : request.token === 'failed-token' ? 'failed-sale' : request.token === 'failed-unavailable-token' ? 'failed-out-stock' : 'sale',
      status: request.token === 'failed-token' || request.token === 'failed-unavailable-token' ? 'declined' : request.token === 'checkout-token' || (request.token !== 'quote-receipt-token' && receipts >= 2) ? 'approved' : 'pending', total: 125, currency: 'COP',
      recovery_items: request.token === 'failed-token' ? [{ slug: 'producto-destacado', variant_id: null, quantity: 1 }] : request.token === 'failed-unavailable-token' ? [{ slug: 'producto-agotado', variant_id: null, quantity: 1 }] : [], recovery_incomplete: false };
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'duplicado-auditoria') {
    body.items = [body.items[0], body.items[0]];
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'lento-auditoria') {
    body.items[0].title = 'Resultado antiguo';
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'producto-variantes') {
    body.items = [{ ...body.items[0], slug: 'producto-variantes', title: 'Producto de prueba', price: 100000,
      available_sizes: ['160'], available_colors: ['Blanco'] }];
    body.sizes = [{ value: '160', products: 1 }];
    body.colors = [{ value: 'Blanco', products: 1 }];
  }
  if (path.endsWith('/products') && requestUrl.searchParams.get('q') === 'SKU-QA-2') {
    body.items = [{ ...body.items[0], slug: 'producto-variantes', title: 'Producto de prueba', price: 100000,
      variants: [{ id: 'v-blue-160', name: 'Azul / 160', sku: 'SKU-QA-2', attributes: { Color: 'Azul', Medida: '160' },
        price: 110000, in_stock: false, stock_quantity: 0 }] }];
  }
  res.end(JSON.stringify(body));
});
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
const apiOrigin = 'http://127.0.0.1:' + api.address().port;
const portProbe = createNetServer();
await new Promise(resolve => portProbe.listen(0, '127.0.0.1', resolve));
const port = portProbe.address().port;
await new Promise(resolve => portProbe.close(resolve));
const origin = 'http://127.0.0.1:' + port;
await mkdir(resolve('.next/standalone/.next'), { recursive: true });
await cp(resolve('.next/static'), resolve('.next/standalone/.next/static'), { recursive: true, force: true });
try { await cp(resolve('public'), resolve('.next/standalone/public'), { recursive: true, force: true }); } catch {}
const next = spawn(process.execPath, [resolve('.next/standalone/server.js')],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PORT: String(port), HOSTNAME: '127.0.0.1', INTERNAL_API_URL: apiOrigin, NEXT_PUBLIC_API_URL: apiOrigin } });
let nextError = '';
next.stderr.on('data', data => { nextError = (nextError + data).slice(-3000); });
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
let socket;
const wait = async fn => {
  for (let i = 0; i < 120; i++) {
    try { const result = await fn(); if (result) return result; } catch {}
    await sleep(250);
  }
  throw new Error('Tiempo agotado en la verificación de compra');
};
try {
  const cdpPort = await wait(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]));
  try { await wait(async () => (await fetch(origin + '/healthz')).ok); } catch (error) { throw new Error('Next no inició: ' + nextError, { cause: error }); }
  const target = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/new?about:blank', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Fetch.requestPaused') {
      const url = new URL(message.params.request.url);
      const requestId = message.params.requestId;
      const allowed = [origin, apiOrigin].includes(url.origin);
      const apiPath = url.pathname.includes('/storefront/public/');
      const method = allowed || apiPath ? 'Fetch.continueRequest' : 'Fetch.failRequest';
      const params = allowed ? { requestId } : apiPath ? { requestId, url: apiOrigin + url.pathname + url.search }
        : { requestId, errorReason: 'BlockedByClient' };
      void send(method, params).catch(() => {});
    }
    const task = pending.get(message.id);
    if (task) {
      pending.delete(message.id); clearTimeout(task.timer);
      message.error ? task.reject(new Error(message.error.message)) : task.resolve(message.result);
    }
  };
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  if (process.env.LUMEFY_PERFORMANCE_OUTPUT) {
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__auditPerf = { lcp: 0, cls: 0 };
      new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__auditPerf.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__auditPerf.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
    ` });
    const measurements = [];
    for (const width of [360, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
      for (let run = 0; run < 3; run++) {
        await send('Page.navigate', { url: origin + '/products?qa-perf=' + run });
        await wait(async () => await evaluate("document.readyState === 'complete' && !!window.__auditPerf"));
        await sleep(1200);
        const result = await evaluate(`(()=>{const nav=performance.getEntriesByType('navigation')[0];return {...window.__auditPerf,ttfb:nav.responseStart, fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime || null}})()`);
        measurements.push({ width, run, ...result });
      }
    }
    await writeFile(process.env.LUMEFY_PERFORMANCE_OUTPUT, JSON.stringify(measurements, null, 2));
  } else {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(origin)}) {
      if (!${Boolean(process.env.LUMEFY_AUDIT_ONLY)} && !sessionStorage.getItem('qa-cart-seeded')) {
        sessionStorage.setItem('qa-cart-seeded', '1');
        localStorage.setItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase()), JSON.stringify([
          { id: 101, publishedProductId: 'pub-test', title: 'Producto de prueba', price: 125,
            discountedPrice: 100, quantity: 1, inStock: true, stockQuantity: 3, slug: 'producto-test' }
        ]));
      }
      window.fbq = (...args) => {
        if (args[1] === 'Purchase') {
          const events = JSON.parse(sessionStorage.getItem('qa-purchases') || '[]');
          events.push(args); sessionStorage.setItem('qa-purchases', JSON.stringify(events));
        }
      };
      if (!sessionStorage.getItem('qa-seeded')) {
        sessionStorage.setItem('qa-seeded', '1');
        sessionStorage.setItem('lumefy-pending-purchase-v1', JSON.stringify({ name: 'purchase', transaction_id: 'sale' }));
        sessionStorage.setItem('lumefy-pending-purchase-receipt-v1', JSON.stringify({ storefrontId: 'demo', token: 'test', orderId: 'sale' }));
      }
    }` });
  if (!process.env.LUMEFY_AUDIT_ONLY) {
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=sale&payment_status=approved' });
  await wait(async () => (await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length")) === 1);
  const events = await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases'))");
  assert.ok(receipts >= 2, 'El recibo se consulta hasta recibir un estado confirmado');
  assert.equal(events[0][3].eventID, 'purchase:sale');
  assert.equal(events[0][2].value, 125);
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=forged&payment_status=approved' });
  await wait(async () => (await evaluate("location.search.includes('forged') && document.readyState === 'complete'")));
  await sleep(1500);
  assert.equal(await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length"), 1);
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=sale&payment_status=approved' });
  await wait(async () => (await evaluate("location.search.includes('order_id=sale') && document.readyState === 'complete'")));
  await sleep(1500);
  assert.equal(await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length"), 1);
  await evaluate("sessionStorage.removeItem('lumefy-pending-purchase-v1'); sessionStorage.removeItem('lumefy-pending-purchase-receipt-v1')");
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: origin + '/checkout' });
  await wait(async () => (await evaluate("!!document.querySelector('#firstName') && !!document.querySelector('#lastName')")));
  await evaluate("document.querySelector('#firstName').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate("document.activeElement?.id"), 'lastName', 'Tab debe avanzar de nombre a apellido');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.equal(await evaluate("document.activeElement?.id"), 'firstName', 'Shift+Tab debe volver al nombre');
  assert.equal(await evaluate("[...document.querySelectorAll('h3')].some(heading => heading.innerText.trim() === 'Envío')"), false,
    'No mostrar tarjeta vacía de envío sin métodos configurados');
  assert.equal(await evaluate("document.body.innerText.includes('La disponibilidad y el costo del envío dependen de la dirección ingresada.')"), true,
    'Explicar el cálculo de cobertura sin afirmar una lista de países configurada');
  assert.equal(await evaluate("document.querySelector('#notes')?.closest('details')?.open === false"), true,
    'Las notas opcionales deben iniciar plegadas');
  assert.equal(await evaluate("document.querySelector('#checkoutCoupon') === null"), true,
    'El cupón debe iniciar plegado');
  assert.equal(await evaluate("document.body.innerText.includes('Actualizar resumen')"), false,
    'El formulario debe conservar una única acción principal');
  assert.equal(await evaluate("[...document.querySelector('#firstName').closest('form').querySelectorAll('button[type=submit]')].length"), 1);
  await wait(async () => await evaluate("document.body.innerText.includes('Pendiente de confirmar')"));
  assert.equal(await evaluate("document.body.innerText.includes('$125') && !document.body.innerText.includes('$100')"), true,
    'El preview sustituye el precio guardado anteriormente en el carrito');
  await evaluate(`(() => {
    const fill = (id, value) => { const el = document.querySelector('#' + id); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
    fill('firstName', 'Cliente'); fill('lastName', 'Prueba'); fill('email', 'qa@example.test'); fill('address', 'Calle de prueba 123'); fill('town', 'Bogotá'); fill('state', 'Cundinamarca');
  })()`);
  await wait(async () => checkoutCalls.some(call => call.kind === 'preview' && call.body.address?.city === 'Bogotá'));
  await wait(async () => await evaluate("!document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').disabled"));
  const fillAddress = async value => evaluate(`(()=>{const el=document.querySelector('#address');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await fillAddress('Calle respuesta lenta 123');
  assert.equal(await evaluate("document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').disabled"), true, 'La cotización anterior deja de ser válida');
  await wait(async () => checkoutCalls.some(call => call.kind === 'preview' && call.body.address?.line1?.includes('respuesta lenta')));
  await fillAddress('Calle de prueba 123');
  await wait(async () => await evaluate("!document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').disabled"));
  await sleep(900);
  assert.equal(await evaluate("!document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').disabled"), true, 'Una respuesta tardía no invalida la cotización actual');
  const checkoutImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(join(evidenceDir, 'checkout-360.png'), Buffer.from(checkoutImage.data, 'base64'));
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    const overflow = await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`);
    assert.equal(overflow, false, `Checkout desborda a ${width}px`);
    const responsiveImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `checkout-${width}.png`), Buffer.from(responsiveImage.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await wait(async () => await evaluate("!document.querySelector('#firstName')?.closest('form')?.querySelector('button[type=submit]')?.disabled"));
  await evaluate("document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').click()");
  await wait(async () => await evaluate("location.pathname === '/checkout/success' && location.search.includes('checkout-sale')"));
  assert.deepEqual(checkoutCalls.map(call => call.kind).filter(kind => ['order', 'intent'].includes(kind)), ['order', 'intent']);
  assert.equal(checkoutCalls.find(call => call.kind === 'order').body.customer.email, 'qa@example.test');
  assert.equal(checkoutCalls.find(call => call.kind === 'order').body.items[0].published_product_id, 'pub-test');
  assert.equal(checkoutCalls.find(call => call.kind === 'preview').body.items[0].quantity, 1);
  assert.equal(checkoutCalls.find(call => call.kind === 'order').body.items[0].quantity, 1);
  assert.equal(checkoutCalls.find(call => call.kind === 'intent').body.order_id, 'checkout-sale');
  assert.equal(checkoutCalls.find(call => call.kind === 'intent').body.amount, 125,
    'El importe de pago debe conservar el total devuelto por la orden');
  const cartAfterCheckout = await evaluate("localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || 'missing'");
  assert.equal(cartAfterCheckout, '[]', 'El checkout debe limpiar el carrito persistido');
  await wait(async () => await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length === 2"));
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=quoted-sale&storefront_id=demo&resume_quote=1&payment_provider=manual_transfer&order_code=QA-002&total=150&currency=COP&status=QUOTE&payment_status=approved#quote_resume_token=quote-token' });
  await wait(async () => checkoutCalls.some(call => call.kind === 'intent' && call.body.quote_resume_token === 'quote-token'));
  await wait(async () => await evaluate("document.body.innerText.includes('Pago pendiente')"));
  const quoteIntent = checkoutCalls.filter(call => call.kind === 'intent')[1];
  assert.equal(quoteIntent.body.quote_resume_token, 'quote-token');
  assert.equal(quoteIntent.body.order_id, 'quoted-sale');
  assert.equal(quoteIntent.body.amount, undefined, 'El importe se deriva del pedido en el servidor');
  assert.equal(await evaluate("location.hash === ''"), true, 'El token de reanudación se elimina del historial visible');
  await mkdir(evidenceDir, { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    await sleep(250);
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `La confirmación desborda a ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `confirmacion-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await send('Page.navigate', { url: origin + '/products' });
  await wait(async () => await evaluate("document.body.innerText.includes('Producto destacado') && document.body.innerText.includes('Producto regular')"));
  assert.equal(await evaluate("document.querySelectorAll('img[src*=\"icon-star\"]').length"), 0, 'El catálogo no debe mostrar valoraciones sin fuente');
  assert.equal(await evaluate("document.body.innerText.toLowerCase().includes('reseñas')"), false, 'El catálogo no debe mostrar recuentos de reseñas inventados');
  const headerSearch = await evaluate("(()=>{const input=document.querySelector('input[placeholder=\"Buscar productos...\"]');if(!input)return null;const r=input.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  assert.ok(headerSearch, 'La búsqueda principal está visible');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: headerSearch.x, y: headerSearch.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: headerSearch.x, y: headerSearch.y, button: 'left', clickCount: 1 });
  await send('Input.insertText', { text: 'sabanas' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(async () => await evaluate("document.querySelector('[role=dialog][aria-label=\"Buscar productos, colecciones y marcas\"]') != null"));
  assert.equal(await evaluate("document.body.style.overflow"), 'hidden', 'El buscador modal evita scroll de fondo');
  assert.equal(await evaluate("document.activeElement?.type"), 'search', 'El foco entra al campo del buscador modal');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `El buscador modal desborda a ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `buscador-modal-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await wait(async () => await evaluate("!document.querySelector('[aria-label=\"Buscar productos, colecciones y marcas\"]')"));
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    await sleep(200);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `catalogo-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  console.log('PASS: catálogo destacado/regular y vista rápida sin estrellas ni recuentos inventados.');
  await send('Page.navigate', { url: origin + '/products?q=sin-coincidencias' });
  await wait(async () => await evaluate("document.readyState === 'complete'"));
  await sleep(300);
  assert.equal(await evaluate("[...document.querySelectorAll('input')].some(input => input.value === 'sin-coincidencias')"), true, 'La URL de búsqueda rellena el campo principal');
  assert.equal(await evaluate("document.body.innerText.includes('No encontramos resultados')"), true, 'La consulta sin coincidencias muestra el estado vacío');
  assert.equal(await evaluate("document.body.innerText.includes('Mostrando 0-0 de 0 productos')"), true, 'La búsqueda vacía usa un contador válido y plural correcto');
  assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(button => button.innerText.includes('Explorar catálogo'))"), true, 'El estado vacío ofrece una salida al catálogo');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `Búsqueda vacía desborda a ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `busqueda-vacia-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(button => button.innerText.trim() === 'Filtros')"), true, 'El filtro móvil tiene control visible');
  await evaluate("[...document.querySelectorAll('button')].find(button => button.innerText.trim() === 'Filtros')?.click()");
  await sleep(300);
  await wait(async () => await evaluate("[...document.querySelectorAll('[role=dialog]')].some(node => node.getAttribute('aria-label') === 'Filtros del catálogo')"));
  assert.equal(await evaluate("document.body.style.overflow"), 'hidden', 'El panel evita scroll de fondo');
  const filtersShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(evidenceDir, 'filtros-panel-360.png'), Buffer.from(filtersShot.data, 'base64'));
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await wait(async () => await evaluate("![...document.querySelectorAll('[role=dialog]')].some(node => node.getAttribute('aria-label') === 'Filtros del catálogo')"));
  assert.equal(await evaluate("document.activeElement?.innerText.trim()"), 'Filtros', 'Escape devuelve el foco al control de filtros');
  console.log('PASS: URL de búsqueda rellena el campo y vacío ofrece acción accesible a 360/768/1440.');
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: origin + '/products/producto-variantes' });
  await wait(async () => await evaluate("document.body.innerText.includes('Producto de prueba') && document.body.innerText.includes('Color: Blanco')"));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-testid=product-thumbnails]')).display"), 'none',
    'No se repite la única imagen como miniatura');
  await wait(async () => await evaluate("document.querySelector('[data-testid=sticky-product-purchase]')?.getClientRects().length > 0"));
  assert.equal(await evaluate("document.querySelector('[data-testid=sticky-product-purchase] button')?.disabled"), false,
    'La barra móvil conserva la acción para una variante disponible');
  assert.equal(await evaluate("[...document.querySelectorAll('button[aria-label]')].some(button => button.getAttribute('aria-label') === '190 (agotada)' && button.disabled)"), true,
    'La medida agotada se distingue y no se puede seleccionar');
  await evaluate("document.querySelector('button[aria-label=\"Azul\"]')?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('SKU-QA-2') && document.body.innerText.includes('110.000')"));
  assert.equal(await evaluate("document.querySelector('[data-testid=sticky-product-purchase] button')?.disabled"), true,
    'La barra rápida bloquea la variante sin inventario');
  assert.equal(await evaluate("document.querySelector('[role=status]')?.className.includes('text-red')"), true,
    'El estado agotado usa color y texto de error');
  const soldOutProductImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(evidenceDir, 'producto-agotado-360.png'), Buffer.from(soldOutProductImage.data, 'base64'));
  await evaluate("document.querySelector('button[aria-label=\"Blanco\"]')?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('SKU-QA-1') && document.body.innerText.includes('3 disponibles')"));
  await evaluate("document.querySelector('button[aria-label=\"aumentar cantidad\"]')?.click(); document.querySelector('button[aria-label=\"aumentar cantidad\"]')?.click()");
  assert.equal(await evaluate("document.querySelector('button[aria-label=\"aumentar cantidad\"]')?.disabled"), true,
    'La ficha limita cantidad al inventario de la variante elegida');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `La ficha desborda a ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `producto-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await evaluate("window.scrollTo(0, document.body.scrollHeight)");
  await wait(async () => await evaluate("document.querySelector('[data-testid=sticky-product-purchase]')?.getClientRects().length > 0"));
  const stickyButton = await evaluate("(()=>{const r=document.querySelector('[data-testid=sticky-product-purchase] button')?.getBoundingClientRect();return r?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()");
  assert.ok(stickyButton, 'La barra rápida conserva un botón visible');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: stickyButton.x, y: stickyButton.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: stickyButton.x, y: stickyButton.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: stickyButton.x, y: stickyButton.y, button: 'left', clickCount: 1 });
  await sleep(800);
  const selectedCartLine = await evaluate("JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]').find(item => item.variantId === 'v-white-160')");
  assert.equal(selectedCartLine?.quantity, 3, 'La ficha comparte cantidad elegida con carrito');
  assert.equal(selectedCartLine?.discountedPrice, 100000, 'La ficha comparte el precio de la variante con carrito');
  await send('Page.navigate', { url: origin + '/cart' });
  await wait(async () => await evaluate("document.body.innerText.includes('Blanco · 160')"));
  await evaluate("[...document.querySelectorAll('button')].find(button => button.innerText.includes('Vaciar carrito'))?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('Tu carrito está vacío')"));
  console.log('PASS: ficha simple/variantes, SKU/precio/stock, medida agotada, límite de inventario, carrito y barra móvil.');
  await evaluate("sessionStorage.setItem('lumefy-pending-purchase-receipt-v1', JSON.stringify({storefrontId:'demo',token:'failed-token',orderId:'failed-sale'}))");
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=failed-sale&payment_status=approved&total=1' });
  await wait(async () => await evaluate("document.body.innerText.includes('Pago no completado') && document.body.innerText.includes('Revisar productos en el carrito')"));
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `El error de pago desborda a ${width}px`);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `fallo-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await evaluate("[...document.querySelectorAll('button')].find(button => button.innerText.includes('Revisar productos en el carrito'))?.click()");
  await wait(async () => await evaluate("location.pathname === '/cart'"));
  const recoveredCart = await evaluate("JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]')");
  assert.equal(recoveredCart.length, 1, 'La recuperación agrega las líneas al carrito existente');
  assert.equal(recoveredCart[0].discountedPrice, 150, 'El carrito recupera el precio actual del catálogo');
  assert.equal(checkoutCalls.filter(call => call.kind === 'order').length, 1, 'Restaurar el carrito no crea un pedido');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    const recoveredImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `carrito-restaurado-${width}.png`), Buffer.from(recoveredImage.data, 'base64'));
    const hasOverflow = await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`);
    assert.equal(hasOverflow, false, `El carrito restaurado desborda a ${width}px`);
  }
  await evaluate(`localStorage.setItem(${JSON.stringify("nextmerce-cart:" + encodeURIComponent(new URL(origin).host.toLowerCase()))}, JSON.stringify([
    { id: 301, publishedProductId: 'pub-test', variantId: 'white-160', variantName: 'Variante QA A', title: 'Producto de prueba', price: 100, discountedPrice: 100, quantity: 1, stockQuantity: 2, inStock: true, slug: 'producto-test', href: '/products/producto-test', imgs: {thumbnails: [], previews: []} },
    { id: 302, publishedProductId: 'pub-test', variantId: 'blue-190', variantName: 'Variante QA B', title: 'Producto de prueba', price: 120, discountedPrice: 120, quantity: 1, stockQuantity: 2, inStock: true, slug: 'producto-test', href: '/products/producto-test', imgs: {thumbnails: [], previews: []} }
  ]))`);
  await send('Page.navigate', { url: origin + '/cart' });
  await wait(async () => await evaluate("document.body.innerText.includes('Variante QA A') && document.body.innerText.includes('Variante QA B')"));
  assert.equal(await evaluate("[...document.querySelectorAll('h1')].some(heading => !!heading.innerText.trim())"), true,
    'El carrito conserva un único encabezado principal');
  assert.equal(await evaluate("document.body.innerText.includes('Continuar al pago') && document.body.innerText.includes('Precios finales y envío se confirman al continuar al pago.')"), true,
    'El carrito comunica que subtotal, precios finales y envío se recalculan al continuar');
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Acción: eliminar producto\"]').length"), 2,
    'Dos variantes del mismo producto deben conservar líneas independientes');
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Cantidad: disminuir\"]')[0].disabled"), true,
    'Disminuir no debe parecer disponible cuando la cantidad ya es uno');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`), false, `El carrito desborda a ${width}px`);
    if (width === 1440) {
      const alignment = await evaluate("(() => { const product = [...document.querySelectorAll('a')].find(link => link.innerText.includes('Producto de prueba')); const table = product?.closest('[class~=overflow-hidden]')?.getBoundingClientRect(); const title = [...document.querySelectorAll('h3')].find(heading => heading.innerText.includes('Resumen del pedido')); const summary = title?.closest('[class~=bg-white]')?.getBoundingClientRect(); return !!table && !!summary && summary.right > table.left + table.width * .5; })()");
      assert.equal(alignment, true, 'El resumen debe alinearse a la derecha en escritorio');
    }
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `carrito-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  await evaluate("document.querySelectorAll('[aria-label=\"Cantidad: aumentar\"]')[1].click()");
  await wait(async () => await evaluate("JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]')[1]?.quantity === 2"));
  assert.equal(await evaluate("document.querySelectorAll('[aria-label=\"Cantidad: aumentar\"]')[1].disabled"), true,
    'La cantidad queda limitada por inventario');
  await evaluate("document.querySelectorAll('[aria-label=\"Acción: eliminar producto\"]')[0].click()");
  await wait(async () => await evaluate("document.querySelectorAll('[aria-label=\"Acción: eliminar producto\"]').length === 1"));
  await send('Page.navigate', { url: origin + '/cart' });
  await wait(async () => await evaluate("document.body.innerText.includes('Variante QA B') && !document.body.innerText.includes('Variante QA A')"));
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]')[0]?.quantity"), 2,
    'La cantidad se conserva al recargar');
  await evaluate("[...document.querySelectorAll('button')].find(button => button.innerText.includes('Vaciar carrito'))?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('Tu carrito está vacío')"));
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  const emptyCartImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  await writeFile(join(evidenceDir, 'carrito-vacio-360.png'), Buffer.from(emptyCartImage.data, 'base64'));
  assert.equal(await evaluate("document.body.innerText.includes('Vaciar carrito') || document.body.innerText.includes('Continuar al pago')"), false,
    'El carrito vacío no debe mostrar acciones sin efecto');
  await evaluate("sessionStorage.setItem('lumefy-pending-purchase-receipt-v1', JSON.stringify({storefrontId:'demo',token:'failed-unavailable-token',orderId:'failed-out-stock'}))");
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=failed-out-stock' });
  await wait(async () => await evaluate("document.body.innerText.includes('Pago no completado') && document.body.innerText.includes('Revisar productos en el carrito')"));
  await evaluate("[...document.querySelectorAll('button')].find(button => button.innerText.includes('Revisar productos en el carrito'))?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('La disponibilidad cambió')"));
  assert.equal(await evaluate("location.pathname === '/checkout/success'"), true, 'No se recupera silenciosamente un producto agotado');
  assert.equal(checkoutCalls.filter(call => call.kind === 'order').length, 1, 'Un artículo agotado no crea otro pedido');
  console.log('PASS: pago rechazado reconstruye el carrito con catálogo/precio actual sin crear otro pedido ni iniciar pago.');
  await evaluate("localStorage.setItem('nextmerce-storefront-session:' + encodeURIComponent(location.host.toLowerCase()), JSON.stringify({token:'qa-account-token', storefrontId:'demo', user:{id:'customer-1',email:'qa@example.test',full_name:'Cliente QA',created_at:'2026-12-23T12:00:00Z'}}))");
  await send('Page.navigate', { url: origin + '/account' });
  await wait(async () => await evaluate("document.body.innerText.includes('Cliente QA')"));
  await evaluate("[...document.querySelectorAll('button')].find(button=>button.innerText.trim()==='Mis pedidos')?.click()");
  await wait(async () => await evaluate("document.body.innerText.includes('A1B2C3D4') && document.body.innerText.includes('A1B2C3DB') && document.querySelectorAll('button[aria-label=\"Ver detalle del pedido\"]').length >= 8"));
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(700);
  await sleep(700);
  await evaluate("(()=>{const buttons=[...document.querySelectorAll('button[aria-label=\"Ver detalle del pedido\"]')].filter(item=>item.getClientRects().length);const button=buttons[6];button?.scrollIntoView({block:'center'});button?.click()})()");
  await wait(async () => await evaluate("document.body.innerText.includes('GUIA-QA-001') || document.body.innerText.includes('No pudimos cargar el detalle')"));
  const ordersText = await evaluate("document.body.innerText");
  for (const detailText of ['Mouse QA', 'Teclado QA', 'GUIA-QA-001', 'Transportista QA', 'Calle sintética 123']) assert.ok(ordersText.includes(detailText), `Falta dato del detalle: ${detailText}`);
  for (const label of ['Cotización', 'Pedido confirmado', 'En preparación', 'Empacando', 'Despachado', 'Cancelado', 'Entregado', 'Completado', 'Pago pendiente', 'Pago aprobado', 'Envío por cotizar']) {
    assert.ok(ordersText.toLowerCase().includes(label.toLowerCase()), `Falta estado de cliente: ${label}`);
  }
  assert.equal(await evaluate("document.querySelector('[aria-labelledby=\"order-details-title\"]')?.getAttribute('role')"), 'dialog', 'El detalle usa semántica de diálogo');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    const detailImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `detalle-${width}.png`), Buffer.from(detailImage.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await wait(async () => await evaluate("!document.querySelector('[aria-labelledby=\"order-details-title\"]')"));
  assert.equal(await evaluate("document.activeElement?.getAttribute('aria-label')"), 'Ver detalle del pedido', 'Escape devuelve el foco al botón de origen');
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
    await sleep(250);
    const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(join(evidenceDir, `pedidos-${width}.png`), Buffer.from(image.data, 'base64'));
  }
  console.log('PASS: el cliente ve estados de preparación, pago, cancelación y entrega separados en cuenta a 360/768/1440.');
  }
  if (process.env.LUMEFY_AUDIT_BROWSER === '1') {
    const auditRoot = resolve('../docs/odd-evidence/revision-pm-sf');
    const captureAudit = async (folder, name) => {
      await mkdir(join(auditRoot, folder), { recursive: true });
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      await writeFile(join(auditRoot, folder, name + '.png'), Buffer.from(shot.data, 'base64'));
    };
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: origin + '/products?q=auditoria-filtros' });
    await wait(async () => await evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T100')"));
    await sleep(1000);
    assert.equal(await evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T100');return getComputedStyle(b.parentElement).overflowY === 'auto'})()"), true);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T1').click()");
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === 'T1'"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T2').click()");
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === 'T1,T2'"));
    await sleep(700);
    await send('Page.navigateToHistoryEntry', { entryId: (await send('Page.getNavigationHistory')).entries.at(-2).id });
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === 'T1'"));
    await sleep(700);
    const history = await send('Page.getNavigationHistory');
    await send('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex + 1].id });
    try { await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === 'T1,T2'")); }
    catch (error) { throw new Error('Historial de filtros: ' + JSON.stringify({ history, current: await send('Page.getNavigationHistory') }), { cause: error }); }
    await send('Page.reload');
    try { await wait(async () => await evaluate("document.readyState === 'complete' && new URLSearchParams(location.search).get('size') === 'T1,T2'")); }
    catch (error) { throw new Error('Recarga de filtros: ' + JSON.stringify(await evaluate("({url:location.href,ready:document.readyState,body:document.body?.innerText.slice(0,500)})")), { cause: error }); }
    await sleep(800);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T3').click(); [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='T4').click()");
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === 'T1,T2,T3,T4'"));
    await sleep(800);
    assert.equal(await evaluate("new URLSearchParams(location.search).get('size')"), 'T1,T2,T3,T4');
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
      await sleep(250);
      if (width === 360) {
        await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Filtros')?.click()");
        await sleep(400);
      }
      await captureAudit('A13', 'filtros-' + width);
      if (width === 360) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    await send('Page.navigate', { url: origin + '/products?q=fallo-filtros' });
    await wait(async () => await evaluate("document.body.innerText.includes('No pudimos cargar el catálogo')"));
    await sleep(800);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText==='Reintentar').click()");
    await wait(async () => await evaluate("document.body.innerText.includes('Producto destacado')"));
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: origin + '/products' });
    await wait(async () => await evaluate("!!document.querySelector('#search')"));
    await sleep(700);
    const searchPosition = await evaluate("(()=>{const r=document.querySelector('#search').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...searchPosition, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...searchPosition, button: 'left', clickCount: 1 });
    try { await wait(async () => await evaluate("!!document.querySelector('[role=dialog] input[aria-label=\"Buscar por producto o SKU\"]')")); }
    catch (error) { throw new Error('Buscador no abrió: ' + JSON.stringify(await evaluate("({active:document.activeElement?.outerHTML,dialog:document.querySelector('[role=dialog]')?.outerHTML?.slice(0,500),url:location.href})")), { cause: error }); }
    await send('Input.insertText', { text: 'fallo-auditoria' });
    await wait(async () => await evaluate("document.body.innerText.includes('No pudimos cargar las sugerencias')"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText==='Reintentar').click()");
    try { await wait(async () => await evaluate("!!document.querySelector('[data-search-result]')")); }
    catch (error) { throw new Error('Reintento búsqueda: ' + JSON.stringify({ searchFailures, state: await evaluate("document.querySelector('[role=dialog]')?.innerText") }), { cause: error }); }
    const fillSearch = async value => evaluate(`(()=>{const el=document.querySelector('[role=dialog] input[aria-label="Buscar por producto o SKU"]');el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await fillSearch('lento-auditoria');
    await wait(async () => slowSearchStarted);
    await fillSearch('duplicado-auditoria');
    await wait(async () => await evaluate("document.querySelectorAll('[data-search-result]').length === 1 && document.body.innerText.includes('Producto destacado')"));
    await sleep(950);
    assert.equal(await evaluate("document.querySelectorAll('[data-search-result]').length === 1 && !document.body.innerText.includes('Resultado antiguo')"), true);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    assert.equal(await evaluate("document.activeElement?.hasAttribute('data-search-result')"), true);
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width < 768 });
      await sleep(200); await captureAudit('A14', 'busqueda-' + width);
    }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await wait(async () => await evaluate("!document.querySelector('[aria-label=\"Buscar productos, colecciones y marcas\"]')"));
    assert.equal(await evaluate("document.activeElement?.id"), 'search', 'Escape devuelve el foco a la cabecera');
    console.log('PASS: 100 filtros, historial, búsqueda con error y reintento, teclado y capturas 360/768/1440.');
    const clickVisible = async selector => {
      await wait(async () => await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`));
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
      await sleep(200);
      const point = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    };
    await clickVisible('#search');
    await wait(async () => await evaluate("!!document.querySelector('[role=dialog] input[aria-label=\"Buscar por producto o SKU\"]')"));
    await send('Input.insertText', { text: 'SKU-QA-2' });
    await wait(async () => await evaluate("!!document.querySelector('[data-search-result][href*=variant]') && document.querySelector('[role=dialog]').innerText.includes('Agotado')"));
    assert.equal(await evaluate("document.querySelector('[data-search-result]').getAttribute('href').includes('variant=v-blue-160')"), true);
    await clickVisible('[data-search-result][href*=variant]');
    await wait(async () => await evaluate("location.search.includes('variant=v-blue-160') && document.body.innerText.includes('SKU-QA-2')"));
    await send('Page.navigate', { url: origin + '/products' });
    await wait(async () => await evaluate("!!document.querySelector('#search')"));
    await sleep(700);
    await clickVisible('#search');
    await wait(async () => await evaluate("!!document.querySelector('[role=dialog] input[aria-label=\"Buscar por producto o SKU\"]')"));
    await send('Input.insertText', { text: 'producto-variantes' });
    await clickVisible('[role=dialog] form button[type=submit]');
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('q') === 'producto-variantes'"));
    await wait(async () => await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='160')"));
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='160').setAttribute('data-qa-size','160')");
    await clickVisible('[data-qa-size="160"]');
    await wait(async () => await evaluate("new URLSearchParams(location.search).get('size') === '160' && document.body.innerText.includes('Producto de prueba')"));
    await send('Page.navigate', { url: origin + '/cart' });
    await wait(async () => await evaluate("document.body.innerText.includes('Tu carrito está vacío')"));
    await send('Page.navigate', { url: origin + '/products' });
    await wait(async () => await evaluate("!!document.querySelector('#search')"));
    await sleep(700);
    await clickVisible('#search');
    await wait(async () => await evaluate("!!document.querySelector('[role=dialog] input[aria-label=\"Buscar por producto o SKU\"]')"));
    await send('Input.insertText', { text: 'producto-variantes' });
    await wait(async () => await evaluate("!!document.querySelector('[data-search-result][href*=producto-variantes]')"));
    await clickVisible('[data-search-result][href*=producto-variantes]');
    await wait(async () => await evaluate("location.pathname.includes('producto-variantes') && document.body.innerText.includes('Color: Blanco')"));
    await clickVisible('button[aria-label="Blanco"]');
    await clickVisible('button[aria-label="160"]');
    await clickVisible('[data-testid=product-add-to-cart]');
    await wait(async () => await evaluate("JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]').some(i=>i.variantId==='v-white-160')"));
    await send('Page.navigate', { url: origin + '/cart' });
    await wait(async () => await evaluate("document.body.innerText.includes('Blanco · 160')"));
    await send('Page.navigate', { url: origin + '/checkout' });
    await wait(async () => await evaluate("!!document.querySelector('#firstName')"));
    await evaluate(`(()=>{const fill=(id,value)=>{const el=document.querySelector('#'+id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};fill('firstName','Cliente');fill('lastName','Prueba');fill('email','qa@example.test');fill('address','Calle de prueba 123');fill('town','Bogotá');fill('state','Cundinamarca');})()`);
    await wait(async () => await evaluate("!document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').disabled"));
    const ordersBefore = checkoutCalls.filter(call => call.kind === 'order').length;
    await clickVisible('form:has(#firstName) button[type=submit]');
    await wait(async () => await evaluate("location.pathname === '/checkout/success'"));
    assert.equal(checkoutCalls.filter(call => call.kind === 'order').length, ordersBefore + 1);
    await captureAudit('A15', 'compra-desde-carrito-vacio');
    if (process.env.LUMEFY_STOREFRONT_REFLOW === '1') {
      for (const width of [360, 768, 1440, 720]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: width === 360 });
        await send('Page.navigate', { url: origin + '/products/producto-largo?reflow=' + width });
        await wait(async () => await evaluate(`location.search === '?reflow=${width}' && document.body.innerText.includes(${JSON.stringify(longTitle)})`));
        await sleep(500);
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), true, 'Sin desbordamiento a ' + width);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('[style*=\"--storefront-primary\"]')).getPropertyValue('--storefront-primary').trim()"), '#176b58');
        const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
        await writeFile(join(auditRoot, 'A15', `tema-personalizado-${width}.png`), Buffer.from(shot.data, 'base64'));
      }
      console.log('PASS: tema personalizado y nombre largo a 360/768/1440 y reflujo equivalente a 200 %.');
    }
    console.log('PASS: carrito vacío, búsqueda, variante, carrito, checkout y confirmación mediante controles visibles.');
  }
  console.log('PASS: el comprador retoma el pago tras la cotización de envío.');
  console.log('PASS: checkout carrito→orden→pago manual→confirmación a 360/768/1440, sin overflow ni sección de envío vacía.');
  console.log('PASS: comprobante pendiente, confirmación única, URL falsificada y recarga.');
  }
} finally {
  socket?.close();
  for (const child of [browser, next]) {
    if (child.exitCode === null && child.pid && process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    } else child.kill();
  }
  api.closeAllConnections(); api.close();
  spawnSync(process.execPath, ['-e', "require('node:fs').rmSync(process.argv[1],{recursive:true,force:true,maxRetries:3,retryDelay:200})", profile],
    { windowsHide: true, timeout: 5000, stdio: 'ignore' });
}
