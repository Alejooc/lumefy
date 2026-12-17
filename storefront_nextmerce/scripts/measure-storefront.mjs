// Local production-build measurements using a fictional API and Chrome DevTools.
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = await mkdtemp(join(tmpdir(), 'lumefy-perf-'));
const product = {
  id: 'p1', product_id: 'local1', slug: 'producto-demo', title: 'Producto de prueba',
  description: 'Producto de prueba', category_name: 'Hogar', brand_name: 'Demo',
  available_sizes: ['160', '190'], available_colors: ['Blanco', 'Azul'],
  variants: [{ id: 'v1', name: 'Blanco 160', sku: 'SKU-1', attributes: { Color: 'Blanco', Medida: '160' },
    price: 100, in_stock: true, stock_quantity: 3 },
    { id: 'v2', name: 'Azul 190', sku: 'SKU-2', attributes: { Color: 'Azul', Medida: '190' },
      price: 110, in_stock: false, stock_quantity: 0 }],
  image_url: '/images/home/home-hero-editorial.webp', gallery: [],
  price: 100, base_price: 100, is_featured: true, show_stock: true, in_stock: true, stock_quantity: 3
};
// Exercise financing placement without contacting a payment provider.
if (process.env.PERF_SMOKE_ONLY) {
  product.price = product.base_price = 100000;
  product.variants[0].price = 100000;
  product.variants[1].price = 110000;
}
const store = { id: 'demo', name: 'Tienda de prueba', slug: 'demo', theme_key: 'default', canonical_domain: 'demo.example.test',
  theme_settings: {}, checkout_settings: {}, seo_settings: {}, currency: 'COP', language: 'es',
  branding: { social_links: {}, promo_banners: [] } };
const collection = { id: 'c1', storefront_id: 'demo', name: 'Hogar', slug: 'hogar',
  is_featured: true, products: [product] };
const catalog = { items: [product], categories: [], collections: [], brands: [], product_types: [],
  sizes: [{ value: '160', products: 1, is_refined: false }],
  colors: [{ value: 'Blanco', products: 1, is_refined: false }], total_products: 1, min_price: 100, max_price: 110,
  current_page: 1, page_size: 24, total_pages: 1 };
const apiPaths = [];
const api = createServer((req, res) => {
  const requestUrl = new URL(req.url, 'http://localhost');
  const path = requestUrl.pathname;
  apiPaths.push(path);
  let body = [];
  if (/\/by-(domain|subdomain)\//.test(path) || path.endsWith('/demo')) body = store;
  else if (process.env.PERF_SMOKE_ONLY && path.endsWith('/payment-gateways')) {
    body = [{ provider: 'addi', is_sandbox: true, public_config: { ally_slug: 'fixture' } }];
  }
  else if (path.endsWith('/collections/hogar')) body = collection;
  else if (path.endsWith('/collections')) body = [collection];
  else if (path.endsWith('/products/producto-demo')) body = product;
  else if (path.endsWith('/products')) body = catalog;
  res.setHeader('Content-Type', 'application/json');
  if (process.env.PERF_SMOKE_ONLY && path.endsWith('/products') && requestUrl.searchParams.has('color')) {
    setTimeout(() => res.end(JSON.stringify(body)), 1800);
  } else {
    res.end(JSON.stringify(body));
  }
});
await new Promise(r => api.listen(0, '127.0.0.1', r));
const apiUrl = `http://127.0.0.1:${api.address().port}`;
const next = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-p', '3199'],
  { windowsHide: true, stdio: 'ignore', env: { ...process.env, INTERNAL_API_URL: apiUrl, NEXT_PUBLIC_API_URL: apiUrl } });
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let socket;
async function waitFor(fn) {
  for (let i = 0; i < 120; i++) {
    try { const value = await fn(); if (value) return value; } catch {}
    await sleep(500);
  }
  throw new Error('Timeout esperando servicios locales');
}
try {
  const port = await waitFor(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]));
  await waitFor(async () => (await fetch('http://127.0.0.1:3199')).status === 200);
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, reject) => { socket.onopen = r; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://s3.amazonaws.com/widgets.addi.com/*'] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__perf = { lcp: 0, shifts: [], tasks: [] };
    for (const [type, cb] of [
      ['largest-contentful-paint', e => window.__perf.lcp = e.startTime],
      ['layout-shift', e => { if (!e.hadRecentInput) window.__perf.shifts.push([e.startTime, e.value]); }],
      ['longtask', e => window.__perf.tasks.push(e.duration)]
    ]) { try { new PerformanceObserver(list => list.getEntries().forEach(cb)).observe({type, buffered:true}); } catch {} }
  ` });
  const rows = [];
  for (const device of process.env.PERF_SMOKE_ONLY ? [] : ['desktop', 'mobile']) {
    const mobile = device === 'mobile';
    await send('Emulation.setDeviceMetricsOverride', { width: mobile ? 390 : 1440, height: mobile ? 844 : 900,
      deviceScaleFactor: 1, mobile });
    await send('Emulation.setCPUThrottlingRate', { rate: mobile ? 4 : 1 });
    await send('Network.emulateNetworkConditions', { offline: false, latency: mobile ? 150 : 0,
      downloadThroughput: mobile ? 200000 : -1, uploadThroughput: mobile ? 93750 : -1 });
    for (const path of ['/', '/collections/hogar', '/products?q=producto', '/products/producto-demo']) {
      const samples = [];
      for (let run = 0; run < 3; run++) {
        await send('Network.clearBrowserCache');
        await send('Page.navigate', { url: `http://127.0.0.1:3199${path}` });
        await sleep(mobile ? 6500 : 3500);
        const result = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
          const p = window.__perf || { lcp: 0, shifts: [], tasks: [] };
          let cls = 0, sum = 0, start = 0, last = 0;
          for (const [t, v] of p.shifts) {
            if (t - last > 1000 || t - start > 5000) { sum = 0; start = t; }
            sum += v; last = t; cls = Math.max(cls, sum);
          }
          return { lcp: p.lcp, cls, blocking: p.tasks.reduce((s, d) => s + Math.max(0, d - 50), 0),
            title: document.title, text: document.body.innerText.slice(0, 80), canonical: document.querySelector('link[rel=canonical]')?.href };
        })()` });
        samples.push(result.result.value);
      }
      const median = key => samples.map(s => s[key]).sort((a,b) => a-b)[1];
      rows.push({ device, path, lcp: median('lcp'), cls: median('cls'), blocking: median('blocking'), samples });
    }
  }
  await send('Page.navigate', { url: 'http://127.0.0.1:3199/products/producto-demo' });
  await sleep(3000);
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const before = await evaluate(`({ sku: document.body.innerText.includes('SKU-1'),
    canonical: document.querySelector('link[rel=canonical]')?.href,
    financingBeforeSku: (() => {
      const widget = document.querySelector('addi-widget');
      const sku = Array.from(document.querySelectorAll('strong')).find(el => el.textContent.includes('SKU-1'));
      return !!(widget && sku && (widget.compareDocumentPosition(sku) & Node.DOCUMENT_POSITION_FOLLOWING));
    })(),
    color: !!document.querySelector('button[aria-label="Azul"]') })`);
  if (!process.env.PERF_SMOKE_ONLY) before.financingBeforeSku = null;
  await evaluate(`document.querySelector('button[aria-label="Azul"]')?.click()`);
  await sleep(1000);
  const after = await evaluate(`({ sku: document.body.innerText.includes('SKU-2'),
    soldOut: /agotado|sin stock|sin existencias/i.test(document.body.innerText),
    selected: document.querySelector('button[aria-label="Azul"]')?.getAttribute('aria-pressed') })`);
  if (!before.color || !before.sku || (process.env.PERF_SMOKE_ONLY && !before.financingBeforeSku) ||
      !before.canonical?.startsWith('https://demo.example.test/') ||
      !after.sku || after.selected !== 'true' || !after.soldOut) {
    if (process.env.PERF_SMOKE_ONLY) {
      const diagnostic = await evaluate(`({ widget: document.querySelector('addi-widget')?.outerHTML,
        sku: Array.from(document.querySelectorAll('strong')).find(el => el.textContent.includes('SKU-1'))?.outerHTML,
        text: document.body.innerText.slice(0, 500) })`);
      console.log(JSON.stringify({ diagnostic, apiPaths: [...new Set(apiPaths)] }));
    }
    throw new Error(`Falló selección de variante: ${JSON.stringify({ before, after })}`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://127.0.0.1:3199/products' });
  await sleep(2500);
  const filter = await evaluate(`(() => {
    const input = document.querySelector('#catalog-color-0');
    if (!input) return { found: false };
    input.scrollIntoView({ block: 'center', behavior: 'instant' });
    const y = window.scrollY;
    input.click();
    return { found: true, y };
  })()`);
  await sleep(350);
  const filterLoading = await evaluate(`({ gridBusy: !!document.querySelector('[aria-busy="true"]'),
    sidebarVisible: !!document.querySelector('#catalog-color-0') })`);
  await sleep(1500);
  const filterAfter = await evaluate(`({ y: window.scrollY, color: new URL(location.href).searchParams.get('color'),
    checked: document.querySelector('#catalog-color-0')?.checked, grid: !!document.querySelector('[aria-busy]') })`);
  if (!filter.found || !filterAfter.checked || filterAfter.color !== 'Blanco' || Math.abs(filterAfter.y - filter.y) > 100 ||
      (process.env.PERF_SMOKE_ONLY && (!filterLoading.gridBusy || !filterLoading.sidebarVisible))) {
    throw new Error(`Falló filtro: ${JSON.stringify({ filter, filterLoading, filterAfter })}`);
  }
  for (const host of ['demo.example.test', 'www.demo.example.test']) {
    const html = await (await fetch('http://127.0.0.1:3199/products', {
      headers: { 'x-forwarded-host': host, 'x-forwarded-proto': 'https' }
    })).text();
    if (!html.includes('rel="canonical" href="https://demo.example.test/products"')) {
      throw new Error(`Canonical inesperado para ${host}`);
    }
  }
  const responsiveLayouts = [];
  if (process.env.PERF_SMOKE_ONLY) {
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      for (const path of ['/', '/collections/hogar', '/products?q=producto', '/products/producto-demo']) {
        await send('Page.navigate', { url: `http://127.0.0.1:3199${path}` });
        await sleep(900);
        const layout = await evaluate(`({ width: innerWidth, document: document.documentElement.scrollWidth,
          body: document.body.scrollWidth, title: document.title })`);
        if (layout.width !== width || layout.document > width + 1 || layout.body > width + 1)
          throw new Error(`Overflow del comprador en ${path} a ${width}px: ${JSON.stringify(layout)}`);
        responsiveLayouts.push({ path, ...layout });
      }
    }
    console.log(`PASS: tienda sin overflow en ${responsiveLayouts.length} rutas × 360/768/1440 px`);
  }
  if (!process.env.PERF_SMOKE_ONLY) await writeFile(resolve('storefront-perf-results.json'), JSON.stringify({
    fixture: 'API local ficticia, un producto, caché de navegador fría; servidor caliente',
    chrome, mobile: '390x844, CPU 4x, 150ms, 1.6Mbps', desktop: '1440x900 sin limitación',
    window: '3.5s escritorio y 6.5s móvil tras navegación', rows, variantSmoke: { before, after }, filterSmoke: { filter, filterAfter }
  }, null, 2));
  if (process.env.PERF_SMOKE_ONLY) await writeFile(resolve('storefront-smoke-results.json'), JSON.stringify({
    fixture: 'API y pasarela Addi ficticias; script externo bloqueado',
    variantSmoke: { before, after }, filterSmoke: { filter, filterLoading, filterAfter },
    canonicalHosts: ['demo.example.test', 'www.demo.example.test'], responsiveLayouts
  }, null, 2));
} finally {
  socket?.close();
  for (const child of [browser, next]) {
    if (child.exitCode === null && child.pid && process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      child.kill();
    }
  }
  api.closeAllConnections();
  api.close();
  await sleep(1500);
  try { await rm(profile, { recursive: true, force: true, maxRetries: 1, retryDelay: 250 }); } catch {}
}
process.exit(0);
