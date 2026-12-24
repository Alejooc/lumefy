import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, extname, sep } from 'node:path';
import assert from 'node:assert/strict';

// Chromium and the production Angular build are required. All API responses are synthetic.
const root = resolve('dist');
const evidence = resolve('../docs/odd-evidence/revision-pm-sf');
const profile = await mkdtemp(join(tmpdir(), 'lumefy-audit-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function wait(fn, label) {
  for (let i = 0; i < 120; i++) { try { const v = await fn(); if (v) return v; } catch {} await sleep(250); }
  throw new Error('Tiempo agotado: ' + label);
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, '.' + path);
    if (file !== root && !file.startsWith(root + sep)) throw new Error();
    const data = await readFile(extname(file) ? file : join(root, 'index.html'));
    res.setHeader('Content-Type', mime[extname(file)] || 'text/html'); res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-background-networking', '--no-proxy-server', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
let socket, debug;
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
  const source = { id: 'source-qa', name: 'Catálogo QA', provider_key: 'custom_rest', source_type: 'REST',
    base_url: 'https://provider.example.test', status: 'CONNECTED', is_active: true, configuration: {}, credentials_configured: true };
  const purchase = { id: 'purchase-qa', supplier_id: 'supplier-qa', branch_id: 'branch-qa', status: 'RECEIVED',
    supplier: { name: 'Distribuidora Norte' }, payment_method: 'CREDIT', total_amount: 90000,
    created_at: '2026-12-01T15:00:00Z', order_date: '2026-12-01T15:00:00Z',
    items: [{ id: 'line-qa', product_id: 'product-qa', product: { name: 'Sábana QA', sku: 'QA-160', tracking_type: 'LOT' },
      variant: { name: '160 cm', sku: 'QA-160' }, quantity: 2, received_qty: 2, returned_qty: 1, unit_cost: 45000, subtotal: 90000 }] };
  const adminApps = [{ id: 'app-qa', slug: 'native-qa', name: 'App QA', version: '1.0.0', is_listed: true, is_active: true }];
  const fixture = (path, request) => {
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
    if (path === '/integrations/sources') return [source];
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
      configuration_fingerprint: 'a'.repeat(64)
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
    if (path === '/products/product-qa') return { id: 'product-qa', name: 'Sábana QA', sku: 'QA-160', price: 100, cost: 50, variants: [], images: [] };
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
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params; const url = new URL(request.url);
      let action;
      if (url.pathname.startsWith('/api/v1/')) {
        const path = url.pathname.slice('/api/v1'.length);
        const value = fixture(path, request);
        action = send('Fetch.fulfillRequest', { requestId, responseCode: request.method === 'POST' ? 201 : 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
            { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }],
          body: Buffer.from(JSON.stringify(value)).toString('base64') });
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
    localStorage.setItem('currentUser',JSON.stringify({id:'qa',email:'qa@example.test',full_name:'Ana QA',company_id:'qa',is_superuser:location.pathname.startsWith('/apps/admin') || location.search.includes('section=review'),role:{permissions:{all:true}},company:{currency:'COP'}}));
  }` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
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
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Ocultar del catálogo')).click()");
  await wait(() => !adminApps[0].is_listed, 'ocultar');
  assert.equal(adminApps[0].is_active, true);
  await mkdir(join(evidence, 'A02'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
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
  assert.equal(await evaluate("document.querySelector('#integration-provider').disabled"), true);
  await mkdir(join(evidence, 'A03'), { recursive: true });
  for (const width of [360, 768, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900, deviceScaleFactor: 1, mobile: false });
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
} catch (error) { console.error(await debug?.().catch(() => null)); throw error; }
finally { socket?.close(); browser.kill(); server.close(); await sleep(400); await rm(profile, { recursive: true, force: true }).catch(() => {}); }
