import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = await mkdtemp(join(tmpdir(), 'lumefy-purchase-'));
const store = { id: 'demo', name: 'Tienda', slug: 'demo', theme_key: 'default', currency: 'COP',
  language: 'es', theme_settings: {}, checkout_settings: {}, seo_settings: {}, branding: {} };
let receipts = 0;
const checkoutCalls = [];
const api = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const path = new URL(req.url, 'http://localhost').pathname;
  const rawBody = await new Promise(resolve => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
  });
  let body = [];
  if (path.includes('/by-') || path.endsWith('/demo')) body = store;
  else if (path.endsWith('/tracking')) body = [{ provider: 'meta', app_slug: 'meta-pixel',
    tracking_id: '123', enabled: true, track_ecommerce: true, server_side_enabled: false, consent_category: 'marketing' }];
  else if (path.endsWith('/payment-gateways')) body = [{ id: 'gateway-test', provider: 'manual_transfer',
    display_name: 'Transferencia manual', is_sandbox: true, sort_order: 1, checkout_flow: 'manual', public_config: {} }];
  else if (path.endsWith('/shipping/config')) body = { destinations: [], methods: [] };
  else if (path.endsWith('/products')) body = { items: [], categories: [], collections: [], brands: [], product_types: [], sizes: [], colors: [],
    total_products: 0, min_price: 0, max_price: 0, current_page: 1, page_size: 12, total_pages: 0 };
  else if (path.endsWith('/checkout/preview')) {
    checkoutCalls.push({ kind: 'preview', body: JSON.parse(rawBody || '{}') });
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
      external_reference: 'QA-001', instructions: 'Pago de prueba', metadata: {}, provider_payload: {} };
  }
  else if (path.endsWith('/purchase-receipt')) {
    const request = JSON.parse(rawBody || '{}');
    receipts++;
    body = { order_id: request.token === 'checkout-token' ? 'checkout-sale' : 'sale',
      status: request.token === 'checkout-token' || receipts >= 2 ? 'approved' : 'pending', total: 125, currency: 'COP' };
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
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(origin)}) {
      if (!sessionStorage.getItem('qa-cart-seeded')) {
        sessionStorage.setItem('qa-cart-seeded', '1');
        localStorage.setItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase()), JSON.stringify([
          { id: 101, publishedProductId: 'pub-test', title: 'Producto de prueba', price: 125,
            discountedPrice: 125, quantity: 1, inStock: true, stockQuantity: 3, slug: 'producto-test' }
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
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=sale&payment_status=approved' });
  await wait(async () => (await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length")) === 1);
  const events = await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases'))");
  assert.equal(receipts, 2);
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
  await evaluate(`(() => {
    const fill = (id, value) => { const el = document.querySelector('#' + id); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, value); el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
    fill('firstName', 'Cliente'); fill('lastName', 'Prueba'); fill('email', 'qa@example.test'); fill('address', 'Calle de prueba 123'); fill('town', 'Bogotá'); fill('state', 'Cundinamarca');
  })()`);
  const checkoutImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await mkdir(resolve('../docs/odd-evidence'), { recursive: true });
  await writeFile(resolve('../docs/odd-evidence/odd12-checkout-360.png'), Buffer.from(checkoutImage.data, 'base64'));
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    const overflow = await evaluate(`document.documentElement.scrollWidth > ${width} || document.body.scrollWidth > ${width}`);
    assert.equal(overflow, false, `Checkout desborda a ${width}px`);
    if (width === 1440) {
      const desktopImage = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(resolve('../docs/odd-evidence/odd12-checkout-1440.png'), Buffer.from(desktopImage.data, 'base64'));
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await wait(async () => await evaluate("!document.querySelector('#firstName')?.closest('form')?.querySelector('button[type=submit]')?.disabled"));
  await evaluate("document.querySelector('#firstName').closest('form').querySelector('button[type=submit]').click()");
  await wait(async () => await evaluate("location.pathname === '/checkout/success' && location.search.includes('checkout-sale')"));
  assert.deepEqual(checkoutCalls.map(call => call.kind).filter(kind => ['order', 'intent'].includes(kind)), ['order', 'intent']);
  assert.equal(checkoutCalls.find(call => call.kind === 'order').body.customer.email, 'qa@example.test');
  assert.equal(checkoutCalls.find(call => call.kind === 'order').body.items[0].published_product_id, 'pub-test');
  assert.equal(checkoutCalls.find(call => call.kind === 'intent').body.order_id, 'checkout-sale');
  const cartAfterCheckout = await evaluate("localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || 'missing'");
  assert.equal(cartAfterCheckout, '[]', 'El checkout debe limpiar el carrito persistido');
  await wait(async () => await evaluate("JSON.parse(sessionStorage.getItem('qa-purchases') || '[]').length === 2"));
  await send('Page.navigate', { url: origin + '/checkout/success?order_id=quoted-sale&storefront_id=demo&quote_resume_token=quote-token&payment_provider=manual_transfer&order_code=QA-002&total=150&currency=COP&status=QUOTE&payment_status=pending' });
  await wait(async () => await evaluate("document.body.innerText.includes('Pago de prueba')"));
  const quoteIntent = checkoutCalls.filter(call => call.kind === 'intent')[1];
  assert.equal(quoteIntent.body.quote_resume_token, 'quote-token');
  assert.equal(quoteIntent.body.order_id, 'quoted-sale');
  assert.equal(quoteIntent.body.amount, 150);
  console.log('PASS: el comprador retoma el pago tras la cotización de envío.');
  console.log('PASS: checkout carrito→orden→pago manual→confirmación a 360/768/1440, sin overflow ni sección de envío vacía.');
  console.log('PASS: comprobante pendiente, confirmación única, URL falsificada y recarga.');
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
