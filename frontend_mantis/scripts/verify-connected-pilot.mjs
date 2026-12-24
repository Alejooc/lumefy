import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import assert from 'node:assert/strict';

// Requires the opt-in PostgreSQL pilot and both production builds.
const api = process.env.PM_API;
assert.ok(api && process.env.PM_TOKEN && process.env.PM_RESULT);
const root = resolve('dist');
const nextRoot = resolve('../storefront_nextmerce');
const evidence = resolve('../docs/odd-evidence/proveedores-marketplace/PM14/conectado');
const profile = await mkdtemp(join(tmpdir(), 'lumefy-connected-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function wait(fn, description) {
  for (let i = 0; i < 120; i++) {
    try { const value = await fn(); if (value) return value; } catch {}
    await sleep(250);
  }
  throw new Error('Tiempo agotado: ' + description);
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
const angular = createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = resolve(root, '.' + pathname);
  try {
    if (file !== root && !file.startsWith(root + sep)) throw new Error();
    const data = await readFile(extname(file) ? file : join(root, 'index.html'));
    res.setHeader('Content-Type', mime[extname(file)] || 'text/html'); res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => angular.listen(0, '127.0.0.1', r));
const angularOrigin = 'http://127.0.0.1:' + angular.address().port;
const probe = netServer();
await new Promise(r => probe.listen(0, '127.0.0.1', r));
const nextPort = probe.address().port;
await new Promise(r => probe.close(r));
const nextOrigin = 'http://qa.example.test:' + nextPort;
await mkdir(join(nextRoot, '.next/standalone/.next'), { recursive: true });
await cp(join(nextRoot, '.next/static'), join(nextRoot, '.next/standalone/.next/static'), { recursive: true, force: true });
await cp(join(nextRoot, 'public'), join(nextRoot, '.next/standalone/public'), { recursive: true, force: true });
const next = spawn(process.execPath, [join(nextRoot, '.next/standalone/server.js')], {
  windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(nextPort),
    HOSTNAME: '127.0.0.1', INTERNAL_API_URL: api, NEXT_PUBLIC_API_URL: api }
});
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-background-networking', '--no-first-run', '--no-proxy-server',
    '--host-resolver-rules=MAP qa.example.test 127.0.0.1', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let socket, debug;
try {
  const port = await wait(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]), 'Chrome');
  await wait(async () => (await fetch('http://127.0.0.1:' + nextPort + '/healthz')).ok, 'Next');
  const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error(method)); }, 10000);
    pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params }));
  });
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Network.responseReceived' && msg.params.response.status === 401) {
      console.error('Respuesta 401 del piloto', msg.params.response.url);
    }
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params;
      const url = new URL(request.url);
      let params = { requestId }, method = 'Fetch.continueRequest';
      if ([angularOrigin, 'http://localhost:8000'].includes(url.origin) && url.pathname.startsWith('/api/v1/')) {
        let path = url.pathname.slice('/api/v1'.length);
        // Avoid cross-origin slash redirects stripping Authorization in Chrome.
        if (/^\/(branches|pricelists|suppliers|products)$/.test(path)) path += '/';
        params.url = api + path + url.search;
      } else if (![angularOrigin, nextOrigin, new URL(api).origin].includes(url.origin)) {
        if (url.pathname.includes('/storefront/public/')) {
          params.url = api + url.pathname.slice(url.pathname.indexOf('/storefront/public/')) + url.search;
        } else { method = 'Fetch.failRequest'; params.errorReason = 'BlockedByClient'; }
      }
      void send(method, params).catch(() => {});
    }
    const task = pending.get(msg.id);
    if (task) {
      pending.delete(msg.id); clearTimeout(task.timer);
      msg.error ? task.reject(new Error(msg.error.message)) : task.resolve(msg.result);
    }
  };
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  debug = () => evaluate("({url:location.href,text:document.body?.innerText.slice(0,1800)})");
  const until = (expression, label) => wait(() => evaluate(expression), label);
  const navigate = url => send('Page.navigate', { url });
  const size = width => send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  const shot = async name => {
    const image = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(evidence, name + '.png'), Buffer.from(image.data, 'base64'));
  };
  await mkdir(evidence, { recursive: true });
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(angularOrigin)}) {
      localStorage.setItem('access_token', ${JSON.stringify(process.env.PM_TOKEN)});
      localStorage.setItem('currentUser', JSON.stringify({id:'pilot',email:'ana@example.com',
        full_name:'Ana Prueba',company_id:'pilot',role:{name:'Administrador',permissions:{all:true}}}));
    }` });
  await size(1440);
  await navigate(angularOrigin + '/products');
  await until("!!document.querySelector('#product-search')", 'buscador de productos Angular');
  await evaluate(`(() => { const input = document.querySelector('#product-search');
    input.value='PILOTO-PM'; input.dispatchEvent(new Event('input',{bubbles:true}));
    document.querySelector('[aria-label="Buscar productos"]').click(); })()`);
  await until("document.body.innerText.includes('Producto piloto PM')", 'producto en Angular');
  for (const width of [360, 768, 1440]) {
    await size(width);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await shot('comercio-' + width);
  }
  const purchases = JSON.parse(process.env.PM_PURCHASES);
  for (const [index, purchase] of purchases.entries()) {
    await navigate(angularOrigin + '/purchasing/orders/view/' + purchase);
    await until("document.body.innerText.includes('Orden de Compra') && document.body.innerText.includes('Recibida')", 'compra recibida');
    for (const width of [360, 768, 1440]) {
      await size(width);
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
      await shot('compra-' + (index + 1) + '-' + width);
    }
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Devolver al proveedor')).click()");
    await until("!!document.querySelector('#supplier-return-reason')", 'devolución de compra');
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Cancelar').click()");
  }
  for (const width of [360, 768, 1440]) {
    await size(width);
    await navigate(nextOrigin + '/products/producto-piloto-pm');
    await until("document.body.innerText.includes('Producto piloto PM') && !!document.querySelector('button[aria-label=\"160\"]')", 'producto público');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await shot('producto-' + width);
  }
  await evaluate("document.querySelector('button[aria-label=\"160\"]').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 450, deviceScaleFactor: 2, mobile: false });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
  await shot('producto-zoom-200');
  await size(1440);
  const add = async size => {
    await evaluate(`document.querySelector('button[aria-label="${size === 160 ? 'Rojo' : 'Azul'}"]').click()`);
    await evaluate(`document.querySelector('button[aria-label="${size}"]').click()`);
    await sleep(300);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Agregar al carrito' && !b.disabled)?.click()");
    await until(`JSON.parse(localStorage.getItem('nextmerce-cart:' + encodeURIComponent(location.host.toLowerCase())) || '[]').length >= ${size === 160 ? 1 : 2}`, 'carrito ' + size);
  };
  await add(160); await add(190);
  await navigate(nextOrigin + '/checkout');
  await until("!!document.querySelector('#firstName')", 'checkout');
  for (const width of [360, 768, 1440]) {
    await size(width);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await shot('checkout-' + width);
  }
  const values = { firstName: 'Comprador', lastName: 'Piloto', address: 'Calle sintética 123',
    town: 'Ciudad QA', state: 'Región QA', phone: '5551234567', email: 'buyer@example.com' };
  for (const [field, value] of Object.entries(values)) {
    await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(field)}); if (!el) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  }
  await until("!!document.querySelector('form:has(#firstName) button[type=submit]:not([disabled])')", 'pago habilitado');
  await shot('checkout-1440');
  await evaluate("document.querySelector('form:has(#firstName) button[type=submit]').click()");
  await until("location.pathname === '/checkout/success' && new URLSearchParams(location.search).has('order_id')", 'pedido confirmado');
  const orderId = await evaluate("new URLSearchParams(location.search).get('order_id')");
  assert.match(orderId, /^[0-9a-f-]{36}$/i);
  await shot('pedido-1440');
  await navigate(angularOrigin + '/purchasing/orders/add');
  await until("!!document.querySelector('#purchaseSupplier')", 'formulario de compra');
  await evaluate("document.querySelector('.ng-select:has(#purchaseSupplier) .ng-select-container').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))");
  await until("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Norte piloto'))", 'proveedor Norte');
  await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Norte piloto')).click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Agregar Producto')).click()");
  await until("!!document.querySelector('#purchaseProduct0')", 'línea de compra');
  await evaluate("document.querySelector('.ng-select:has(#purchaseProduct0) .ng-select-container').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))");
  await until("[...document.querySelectorAll('.ng-option')].some(e=>e.innerText.includes('Producto piloto PM') && e.innerText.includes('190'))", 'variante fuera de catálogo');
  await evaluate("[...document.querySelectorAll('.ng-option')].find(e=>e.innerText.includes('Producto piloto PM') && e.innerText.includes('190')).click()");
  await until("document.body.innerText.includes('Fuera del catálogo del proveedor')", 'aviso de catálogo');
  for (const width of [360, 768, 1440]) {
    await size(width);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Asociar al proveedor')).scrollIntoView({block:'center',behavior:'instant'})");
    await sleep(350);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await shot('compra-fuera-catalogo-' + width);
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Asociar al proveedor')).click()");
  await until("!!document.querySelector('.swal2-input')", 'asociación opcional');
  await evaluate("document.querySelector('.swal2-cancel').click()");
  await navigate(angularOrigin + '/apps/store');
  await until("!!document.querySelector('#app-store-search')", 'tienda de apps');
  await evaluate(`(() => { const el=document.querySelector('#app-store-search');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Ecommerce');
    el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await until("[...document.querySelectorAll('.app-tile')].some(e=>e.innerText.includes('Ecommerce'))", 'app Ecommerce');
  await evaluate("[...document.querySelectorAll('.app-tile')].find(e=>e.innerText.includes('Ecommerce')).click()");
  await until("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Desactivar app')", 'app instalada');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Desactivar app').click()");
  await until("!!document.querySelector('.swal2-confirm')", 'confirmación de desactivación');
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await until("!document.querySelector('.detail-drawer')", 'desactivación');
  await until("!!document.querySelector('.app-tile')", 'app desactivada');
  await evaluate("document.querySelector('.app-tile').click()");
  await until("[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Reactivar app')", 'reactivación');
  await until("!document.querySelector('.swal2-container')", 'fin de aviso');
  for (const width of [360, 768, 1440]) {
    await size(width);
    await sleep(350);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true);
    await shot('app-reactivar-' + width);
  }
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Reactivar app').click()");
  await until("!!document.querySelector('.swal2-confirm')", 'consentimiento de reactivación');
  await evaluate("document.querySelector('.swal2-confirm').click()");
  await until("document.body.innerText.includes('Instalación completa') || !document.querySelector('.detail-drawer')", 'app reactivada');
  await writeFile(process.env.PM_RESULT, JSON.stringify({ order_id: orderId }));
  console.log('Piloto conectado de catálogo y compra completado');
} catch (error) {
  console.error('Estado del navegador', await debug?.().catch(() => null));
  throw error;
} finally {
  socket?.close(); browser.kill(); next.kill(); angular.close();
  await sleep(500); await rm(profile, { recursive: true, force: true }).catch(() => {});
}
