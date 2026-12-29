import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

async function auditOutput(name, fallback) {
  if (!process.env.PANEL_AUDIT_OUTPUT_DIR) return fallback;
  await mkdir(process.env.PANEL_AUDIT_OUTPUT_DIR, { recursive: true });
  return join(process.env.PANEL_AUDIT_OUTPUT_DIR, name);
}

async function prepareAuditSession({ send, evaluate, origin, sleep }) {
  await send('Page.navigate', { url: origin + '/login' });
  for (let i = 0; i < 40 && await evaluate('location.origin') !== origin; i++) await sleep(250);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.origin === ${JSON.stringify(origin)} && sessionStorage.getItem('auditUser')) {
      const user = JSON.parse(sessionStorage.getItem('auditUser'));
      localStorage.setItem('currentUser', JSON.stringify(user));
      localStorage.setItem('currentCompany', JSON.stringify(user.company));
      localStorage.setItem('access_token', 'fixture');
    }
  ` });
}

// This is a rendering smoke test with a fictional API. It does not validate
// business workflows or the contents of an authenticated production session.
export async function auditPanelRoutes({ send, evaluate, origin, sleep, runtimeErrors, apiPaths, assetRequests }) {
  const csv = await readFile('docs/navigation-policy-audit.csv', 'utf8');
  const rows = csv.trim().split(/\r?\n/).slice(1).map(line =>
    Array.from(line.matchAll(/"((?:[^"]|"")*)"/g), match => match[1].replace(/""/g, '"'))
  ).filter(row => row[0]?.startsWith('/'));
  const allRoutes = [...new Map(rows.map(row => [row[0], row])).values()];
  const routes = process.env.PANEL_ROUTE_FILTER
    ? allRoutes.filter(([menu]) => menu === process.env.PANEL_ROUTE_FILTER)
    : allRoutes;
  await prepareAuditSession({ send, evaluate, origin, sleep });
  const results = [];
  for (const [menu, menuPolicy, , routePolicy] of routes) {
    const permissions = Object.fromEntries(
      `${menuPolicy} & ${routePolicy}`.split(/\s*(?:\||&)\s*/).map(value => value.trim())
        .filter(value => /^[a-z_]+$/.test(value)).map(value => [value, true])
    );
    const admin = !!permissions.manage_saas;
    const sessionPermissions = { ...permissions };
    if (menu === '/purchasing/orders') sessionPermissions.manage_inventory = true;
    if (menu === '/inventory/warehouses' || menu === '/purchasing/suppliers') sessionPermissions.manage_inventory = true;
    if (menu === '/clients') sessionPermissions.manage_clients = true;
    if (menu === '/sales') sessionPermissions.manage_sales = true;
    if (menu === '/pos') {
      sessionPermissions.manage_sales = true;
      sessionPermissions.view_reports = true;
    }
    const user = {
      id: 'audit-user', email: 'audit@example.test', full_name: 'Auditoría',
      company_id: admin ? null : 'audit-company', is_superuser: admin,
      company: admin ? null : { id: 'audit-company', currency: 'COP' },
      role: { permissions: sessionPermissions }
    };
    await evaluate(`sessionStorage.setItem('auditUser', ${JSON.stringify(JSON.stringify(user))})`);
    const previousTimeOrigin = await evaluate('performance.timeOrigin');
    runtimeErrors.length = 0;
    apiPaths.clear();
    assetRequests.clear();
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: origin + menu });
    let view = null;
    for (let i = 0; i < 24; i++) {
      await sleep(250);
      if (await evaluate('performance.timeOrigin') === previousTimeOrigin) continue;
      view = await evaluate(`(() => {
        const outlets = [...document.querySelectorAll('router-outlet')];
        const element = outlets.map(o => o.nextElementSibling).filter(Boolean).at(-1);
        return { path: location.pathname, tag: element?.tagName.toLowerCase() || '',
          text: (element?.innerText || '').trim().length,
          overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      })()`);
      if (view?.path === menu && view.tag && view.text > 0) break;
      if (view && ['/access-denied', '/login', '/apps/store'].includes(view.path) && view.path !== menu) break;
    }
    await sleep(500);
    let interaction = null;
    try {
    if (menu === '/apps/ecommerce/logistics' && sessionPermissions.manage_storefront) {
      const cases = [
        { trigger: 'Importar Excel', title: 'shipping-import-modal-title', focus: 'shippingDestinationsFile', labels: ['shippingDestinationsFile'] },
        { trigger: 'Nuevo destino', title: 'shipping-destination-modal-title', focus: 'shippingDestinationType', labels: ['shippingDestinationType', 'shippingDestinationStateName'] },
        { tab: 'Métodos de envío', trigger: 'Nuevo método', title: 'shipping-method-modal-title', focus: 'shippingMethodName', labels: ['shippingMethodName', 'shippingMethodCode'] },
        { tab: 'Reglas de tarifa', trigger: 'Nueva regla', title: 'shipping-rule-modal-title', focus: 'shippingRuleMethod', labels: ['shippingRuleMethod', 'shippingRuleName'] }
      ];
      const logisticsDialogs = [];
      await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false });
      for (const test of cases) {
        if (test.tab) await evaluate(`[...document.querySelectorAll('button')].find(node => node.textContent.includes(${JSON.stringify(test.tab)}))?.click()`);
        await evaluate(`(() => { const node = [...document.querySelectorAll('button')].find(item => item.textContent.includes(${JSON.stringify(test.trigger)})); node?.focus(); node?.click(); })()`);
        for (let i = 0; i < 20 && !await evaluate(`!!document.querySelector('ngb-modal-window[role="dialog"] #${test.focus}')`); i++) await sleep(100);
        const opened = await evaluate(`(() => {
          const dialog = document.querySelector('ngb-modal-window[role="dialog"]');
          const title = document.getElementById(${JSON.stringify(test.title)});
          const first = dialog?.querySelector('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
          const focusable = [...(dialog?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])') || [])];
          const last = focusable.at(-1);
          const initialFocus = document.activeElement?.id === ${JSON.stringify(test.focus)};
          last?.focus(); last?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true, cancelable:true}));
          const wrapsForward = document.activeElement === first;
          first?.focus(); first?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true, cancelable:true}));
          const wrapsBackward = document.activeElement === last;
          return { labelled: dialog?.getAttribute('aria-labelledby') === title?.id,
            modal: dialog?.getAttribute('aria-modal') === 'true', initialFocus,
            labelsConnected: ${JSON.stringify(test.labels)}.every(id => document.getElementById(id)?.labels?.length > 0),
            wrapsForward, wrapsBackward,
            mobileOverflow: document.documentElement.scrollWidth > innerWidth + 1 };
        })()`);
        await evaluate(`document.querySelector('ngb-modal-window[role="dialog"]')?.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
        for (let i = 0; i < 20 && await evaluate(`!!document.querySelector('ngb-modal-window[role="dialog"] #${test.focus}')`); i++) await sleep(100);
        const closed = await evaluate(`(() => ({closed: !document.querySelector('ngb-modal-window[role="dialog"]'),
          restored: document.activeElement?.textContent?.includes(${JSON.stringify(test.trigger)}) || document.activeElement?.getAttribute('aria-label') === ${JSON.stringify(test.trigger)}}))()`);
        logisticsDialogs.push({ trigger: test.trigger, ...opened, ...closed });
      }
      interaction = { logisticsDialogs };
      if (logisticsDialogs.length !== cases.length || logisticsDialogs.some(item =>
        !item.labelled || !item.modal || !item.initialFocus || !item.labelsConnected ||
        !item.wrapsForward || !item.wrapsBackward || item.mobileOverflow || !item.closed || !item.restored)) {
        throw new Error('La interacción accesible de logística no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/inventory/warehouses' && sessionPermissions.manage_inventory) {
      await evaluate(`document.querySelector('#warehouse-trigger')?.focus(); document.querySelector('#warehouse-trigger')?.click()`);
      await sleep(100);
      const warehouseDialog = await evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-labelledby="warehouse-modal-title"]');
        if (!dialog) return null;
        const first = dialog.querySelector('.btn-close');
        const last = dialog.querySelector('.modal-footer button:last-child');
        const branch = dialog.querySelector('#warehouse-branch');
        const check = dialog.querySelector('#warehouse-ecommerce');
        const backgroundInert = document.querySelector('#warehouse-trigger')?.closest('.row')?.inert === true;
        const initialFocus = document.activeElement?.id;
        last?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', bubbles: true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: !!dialog.getAttribute('aria-labelledby'), modal: dialog.getAttribute('aria-modal') === 'true',
          initialFocus, backgroundInert,
          checkboxLabelled: check?.labels?.length > 0, wrapsForward, wrapsBackward};
      })()`);
      await evaluate(`document.querySelector('[aria-labelledby="warehouse-modal-title"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(100);
      const warehouseClosed = await evaluate(`(() => ({closed: !document.querySelector('[aria-labelledby="warehouse-modal-title"]'),
        active: document.activeElement?.id || document.activeElement?.tagName}))()`);
      await evaluate(`document.querySelector('#location-trigger')?.focus(); document.querySelector('#location-trigger')?.click()`);
      for (let i = 0; i < 10 && await evaluate('document.activeElement?.id !== "location-name"'); i++) await sleep(100);
      const locationDialog = await evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-labelledby="location-modal-title"]');
        const check = dialog?.querySelector('#location-dispatch');
        return {labelled: !!dialog?.getAttribute('aria-labelledby'), modal: dialog?.getAttribute('aria-modal') === 'true',
          initialFocus: document.activeElement?.id, checkboxLabelled: check?.labels?.length > 0};
      })()`);
      await evaluate(`document.querySelector('[aria-labelledby="location-modal-title"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(100);
      const locationClosed = await evaluate(`(() => ({closed: !document.querySelector('[aria-labelledby="location-modal-title"]'),
        active: document.activeElement?.id || document.activeElement?.tagName}))()`);
      interaction = {warehouseDialog, warehouseClosed, locationDialog, locationClosed};
      if (!warehouseDialog?.labelled || !warehouseDialog.modal || !warehouseDialog.initialFocus ||
          !warehouseDialog.backgroundInert || !warehouseDialog.checkboxLabelled ||
          !warehouseDialog.wrapsForward || !warehouseDialog.wrapsBackward || !warehouseClosed?.closed || warehouseClosed.active !== "warehouse-trigger" ||
          !locationDialog?.labelled || !locationDialog.modal || !locationDialog.initialFocus ||
          !locationDialog.checkboxLabelled || !locationClosed?.closed || locationClosed.active !== "location-trigger") {
        throw new Error('La interacción accesible de los diálogos de bodega no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/purchasing/suppliers' && sessionPermissions.manage_inventory) {
      await send('Page.navigate', { url: origin + '/purchasing/suppliers/view/audit-supplier' });
      let detailReady = false;
      for (let i = 0; i < 24; i++) {
        await sleep(250);
        detailReady = await evaluate(`location.pathname === '/purchasing/suppliers/view/audit-supplier' &&
          [...document.querySelectorAll('h3')].some(node => node.textContent.includes('Proveedor de prueba'))`);
        if (detailReady) break;
      }
      await evaluate(`[...document.querySelectorAll('[role="tab"]')].find(node => node.textContent.toLowerCase().includes('estado de cuenta'))?.click()`);
      await sleep(150);
      await evaluate(`[...document.querySelectorAll('button')].find(node => node.textContent.includes('Registrar abono'))?.click()`);
      await sleep(100);
      const supplierPayment = await evaluate(`(() => {
        const title = document.querySelector('#supplier-payment-title');
        const dialog = title?.closest('[role="dialog"]');
        if (!dialog) return null;
        const first = dialog.querySelector('.btn-close');
        const last = dialog.querySelector('.modal-footer button:last-child');
        const amount = dialog.querySelector('#supplier-payment-amount');
        const description = dialog.querySelector('#supplier-payment-description');
        const background = document.querySelector('[inert][aria-hidden="true"]');
        const initialFocus = document.activeElement === amount;
        last?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: title.textContent.includes('Registrar Abono'), modal: dialog.getAttribute('aria-modal') === 'true',
          initialFocus, backgroundInert: !!background, labelsConnected: amount?.labels?.length > 0 && description?.labels?.length > 0,
          wrapsForward, wrapsBackward, triggerText: [...document.querySelectorAll('button')]
            .find(node => node.textContent.includes('Registrar abono'))?.textContent.trim()};
      })()`);
      await evaluate(`document.querySelector('[role="dialog"][aria-labelledby="supplier-payment-title"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(100);
      if (!supplierPayment) throw new Error('No se abrió el diálogo de abono a proveedor');
      supplierPayment.closed = await evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-labelledby="supplier-payment-title"]');
        return !dialog?.classList.contains('show') && !dialog?.classList.contains('d-block') &&
          document.activeElement?.textContent.includes('Registrar abono');
      })()`);
      interaction = {supplierPayment};
      await send('Page.navigate', { url: origin + menu });
      await sleep(500);
      if (!detailReady || !supplierPayment?.labelled || !supplierPayment.modal || !supplierPayment.initialFocus ||
          !supplierPayment.backgroundInert || !supplierPayment.labelsConnected || !supplierPayment.wrapsForward ||
          !supplierPayment.wrapsBackward || !supplierPayment.closed) {
        throw new Error('La interacción accesible del abono a proveedor no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/clients' && sessionPermissions.manage_clients) {
      await send('Page.navigate', { url: origin + '/clients/view/audit-client' });
      let detailReady = false;
      for (let i = 0; i < 24; i++) {
        await sleep(250);
        detailReady = await evaluate(`location.pathname === '/clients/view/audit-client' &&
          [...document.querySelectorAll('h3,h4')].some(node => node.textContent.includes('Cliente de prueba'))`);
        if (detailReady) break;
      }
      await evaluate(`[...document.querySelectorAll('a.nav-link')].find(node => node.textContent.includes('Estado de Cuenta'))?.click()`);
      await sleep(150);
      await evaluate(`[...document.querySelectorAll('button')].find(node => node.textContent.includes('Registrar abono'))?.click()`);
      await sleep(100);
      const clientPayment = await evaluate(`(() => {
        const title = document.querySelector('#client-payment-title');
        const dialog = title?.closest('[role="dialog"]');
        if (!dialog) return null;
        const first = dialog.querySelector('.btn-close');
        const last = dialog.querySelector('.modal-footer button:last-child');
        const amount = dialog.querySelector('#client-payment-amount');
        const reference = dialog.querySelector('#client-payment-reference');
        const background = document.querySelector('[inert][aria-hidden="true"]');
        const initialFocus = document.activeElement === amount;
        last?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: title.textContent.includes('Registrar Abono'), modal: dialog.getAttribute('aria-modal') === 'true',
          initialFocus, backgroundInert: !!background, labelsConnected: amount?.labels?.length > 0 && reference?.labels?.length > 0,
          wrapsForward, wrapsBackward, triggerText: [...document.querySelectorAll('button')]
            .find(node => node.textContent.includes('Registrar abono'))?.textContent.trim()};
      })()`);
      await evaluate(`document.querySelector('[role="dialog"][aria-labelledby="client-payment-title"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(100);
      clientPayment.closed = await evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"][aria-labelledby="client-payment-title"]');
        return !dialog?.classList.contains('show') && !dialog?.classList.contains('d-block') &&
          document.activeElement?.textContent.includes('Registrar abono');
      })()`);
      interaction = {clientPayment};
      await send('Page.navigate', { url: origin + menu });
      await sleep(500);
      if (!detailReady || !clientPayment?.labelled || !clientPayment.modal || !clientPayment.initialFocus ||
          !clientPayment.backgroundInert || !clientPayment.labelsConnected || !clientPayment.wrapsForward ||
          !clientPayment.wrapsBackward || !clientPayment.closed) {
        throw new Error('La interacción accesible del abono de cliente no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/sales' && sessionPermissions.manage_sales) {
      await send('Page.navigate', { url: origin + '/sales/view/audit-sale' });
      let detailReady = false;
      for (let i = 0; i < 24; i++) {
        await sleep(250);
        detailReady = await evaluate(`location.pathname === '/sales/view/audit-sale' &&
          [...document.querySelectorAll('button')].some(node => node.textContent.includes('Confirmar Entrega'))`);
        if (detailReady) break;
      }
      await evaluate(`[...document.querySelectorAll('button')].find(node => node.textContent.includes('Confirmar Entrega'))?.click()`);
      for (let i = 0; i < 10 && await evaluate('document.activeElement?.id !== "delivery-notes"'); i++) await sleep(100);
      const saleDelivery = await evaluate(`(() => {
        const dialog = document.querySelector('#deliveryModal[role="dialog"]');
        if (!dialog) return null;
        const first = dialog.querySelector('.btn-close');
        const last = dialog.querySelector('.modal-footer button:last-child');
        const notes = dialog.querySelector('#delivery-notes');
        const evidence = dialog.querySelector('#delivery-evidence');
        const background = document.querySelector('[inert][aria-hidden="true"]');
        const initialFocus = document.activeElement === notes;
        last?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: !!document.getElementById('delivery-modal-title'), modal: dialog.getAttribute('aria-modal') === 'true',
          initialFocus, backgroundInert: !!background, labelsConnected: notes?.labels?.length > 0 && evidence?.labels?.length > 0,
          wrapsForward, wrapsBackward, triggerText: [...document.querySelectorAll('button')]
            .find(node => node.textContent.includes('Confirmar Entrega'))?.textContent.trim()};
      })()`);
      await evaluate(`document.querySelector('#deliveryModal[role="dialog"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      await sleep(100);
      saleDelivery.closed = await evaluate(`(() => {
        const dialog = document.querySelector('#deliveryModal[role="dialog"]');
        return dialog?.getAttribute('aria-hidden') === 'true' && document.activeElement?.textContent.includes('Confirmar Entrega');
      })()`);
      interaction = {saleDelivery};
      await send('Page.navigate', { url: origin + menu });
      await sleep(500);
      if (!detailReady || !saleDelivery?.labelled || !saleDelivery.modal || !saleDelivery.initialFocus ||
          !saleDelivery.backgroundInert || !saleDelivery.labelsConnected || !saleDelivery.wrapsForward ||
          !saleDelivery.wrapsBackward || !saleDelivery.closed) {
        throw new Error('La interacción accesible de entrega de venta no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/logistics/package-types' && sessionPermissions.manage_sales) {
      await evaluate(`[...document.querySelectorAll('button')].find(node => node.textContent.includes('Nuevo Tipo'))?.click()`);
      for (let i = 0; i < 10 && !await evaluate('!!document.querySelector("ngb-modal-window")'); i++) await sleep(100);
      for (let i = 0; i < 10 && !await evaluate('document.activeElement?.id === "package-type-name"'); i++) await sleep(100);
      const packageType = await evaluate(`(() => {
        const dialog = document.querySelector('ngb-modal-window[role="dialog"]');
        const title = document.getElementById('package-type-modal-title');
        const name = document.getElementById('package-type-name');
        const first = dialog?.querySelector('.btn-close');
        const last = [...(dialog?.querySelectorAll('button:not([disabled])') || [])].at(-1);
        const labelled = !!dialog?.getAttribute('aria-labelledby') && dialog.getAttribute('aria-labelledby') === title?.id;
        const initialFocus = document.activeElement === name;
        return {labelled, modal: dialog?.getAttribute('aria-modal') === 'true', initialFocus,
          nameLabelled: name?.labels?.length > 0, first: !!first, last: !!last};
      })()`);
      await evaluate(`document.querySelector('ngb-modal-window .modal-footer button:last-child')?.focus()`);
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      packageType.wrapsForward = await evaluate('document.activeElement?.classList.contains("btn-close")');
      await evaluate(`document.querySelector('ngb-modal-window .btn-close')?.focus()`);
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
      packageType.wrapsBackward = await evaluate('document.activeElement?.textContent.includes("Crear")');
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      for (let i = 0; i < 20; i++) {
        packageType.closed = await evaluate(`!document.querySelector('ngb-modal-window') && document.activeElement?.textContent.includes('Nuevo Tipo')`);
        if (packageType.closed) break;
        await sleep(100);
      }
      interaction = {packageType};
      if (!packageType?.labelled || !packageType.modal || !packageType.initialFocus || !packageType.nameLabelled ||
          !packageType.wrapsForward || !packageType.wrapsBackward || !packageType.closed) {
        throw new Error('La interacción accesible del tipo de empaque no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/purchasing/orders' && sessionPermissions.manage_inventory) {
      const deleteTrigger = await evaluate(`(() => {
        const draftCard = [...document.querySelectorAll('.purchase-card')]
          .find(node => node.textContent.includes('BORRADOR-DEMO'));
        const button = [...(draftCard?.querySelectorAll('button') || [])]
          .find(node => node.textContent.includes('Eliminar borrador'));
        button?.click();
        return !!button;
      })()`);
      for (let attempt = 0; attempt < 20 && !await evaluate('!!document.querySelector(".swal2-confirm")'); attempt++) await sleep(100);
      await sleep(400);
      const confirmation = await evaluate(`(() => ({
        open: !!document.querySelector('.swal2-popup'),
        title: document.querySelector('.swal2-title')?.textContent.trim() || '',
        cancelText: document.querySelector('.swal2-cancel')?.textContent.trim() || ''
      }))()`);
      if (process.env.PANEL_ROUTE_CAPTURE_DIR) {
        const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
        await writeFile(join(process.env.PANEL_ROUTE_CAPTURE_DIR, 'purchase-draft-confirmation-360.png'),
          Buffer.from(screenshot.data, 'base64'));
      }
      await evaluate(`document.querySelector('.swal2-confirm')?.click()`);
      for (let attempt = 0; attempt < 30 && !await evaluate(`!document.querySelector('.purchase-card')?.textContent.includes('BORRADOR-DEMO')`); attempt++) await sleep(100);
      const purchaseDraftDelete = { ...confirmation,
        triggerVisible: deleteTrigger,
        apiCalled: apiPaths.has('/api/v1/purchases/audit-draft'),
        removedFromList: await evaluate(`![...document.querySelectorAll('.purchase-card')].some(node => node.textContent.includes('BORRADOR-DEMO'))`)
      };
      interaction = {purchaseDraftDelete};
      if (!deleteTrigger || !confirmation.open || !confirmation.title.includes('borrador') || confirmation.cancelText !== 'Conservar orden' ||
          !purchaseDraftDelete.apiCalled || !purchaseDraftDelete.removedFromList) {
        throw new Error('La eliminación protegida del borrador no pasó: ' + JSON.stringify(interaction));
      }
    } else if (menu === '/pos' && sessionPermissions.view_reports) {
      await evaluate(`document.querySelector('[aria-label="Ver cierre del día"]')?.click()`);
      for (let i = 0; i < 12 && await evaluate('document.activeElement?.id !== "pos-daily-close-dismiss"'); i++) await sleep(100);
      const dailyClose = await evaluate(`(() => {
        const dialog = document.querySelector('#pos-daily-close-modal[role="dialog"]');
        const title = document.querySelector('#pos-daily-close-title');
        const first = dialog?.querySelector('#pos-daily-close-dismiss');
        const last = [...(dialog?.querySelectorAll('button:not([disabled])') || [])].at(-1);
        const background = document.querySelector('.pos-layout[inert][aria-hidden="true"]');
        const initialFocus = document.activeElement === first;
        last?.focus();
        dialog?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: !!title && dialog?.getAttribute('aria-labelledby') === title.id,
          modal: dialog?.getAttribute('aria-modal') === 'true', initialFocus, backgroundInert: !!background,
          wrapsForward, wrapsBackward};
      })()`);
      await evaluate(`document.querySelector('#pos-daily-close-modal')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      for (let attempt = 0; attempt < 20; attempt++) {
        await sleep(100);
        dailyClose.closed = await evaluate(`(() => !document.querySelector('#pos-daily-close-modal')?.classList.contains('show') &&
          document.activeElement?.getAttribute('aria-label') === 'Ver cierre del día')()`);
        if (dailyClose.closed) break;
      }
      dailyClose.closeState = await evaluate(`({shown:document.querySelector('#pos-daily-close-modal')?.classList.contains('show'),
        active:document.activeElement?.outerHTML.slice(0, 250)})`);
      interaction = {dailyClose};
      if (!dailyClose?.labelled || !dailyClose.modal || !dailyClose.initialFocus || !dailyClose.backgroundInert ||
          !dailyClose.wrapsForward || !dailyClose.wrapsBackward || !dailyClose.closed) {
        throw new Error('La interacción accesible del cierre POS no pasó: ' + JSON.stringify(interaction));
      }
      await evaluate(`document.querySelector('[aria-label="Gestionar cajas POS"]')?.click()`);
      for (let i = 0; i < 12 && await evaluate('document.activeElement?.id !== "pos-sessions-dismiss"'); i++) await sleep(100);
      const sessionsManager = await evaluate(`(() => {
        const dialog = document.querySelector('#pos-sessions-modal[role="dialog"]');
        const title = document.querySelector('#pos-sessions-title');
        const first = dialog?.querySelector('#pos-sessions-dismiss');
        const focusable = [...(dialog?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])') || [])];
        const last = focusable.at(-1);
        const background = document.querySelector('.pos-layout[inert][aria-hidden="true"]');
        const initialFocus = document.activeElement === first;
        last?.focus();
        dialog?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', bubbles:true}));
        const wrapsForward = document.activeElement === first;
        first?.focus();
        dialog?.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey:true, bubbles:true}));
        const wrapsBackward = document.activeElement === last;
        return {labelled: !!title && dialog?.getAttribute('aria-labelledby') === title.id,
          modal: dialog?.getAttribute('aria-modal') === 'true', initialFocus, backgroundInert: !!background,
          wrapsForward, wrapsBackward};
      })()`);
      await evaluate(`document.querySelector('#pos-sessions-modal')?.dispatchEvent(
        new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      for (let i = 0; i < 10 && await evaluate(`document.activeElement?.getAttribute('aria-label') !== 'Gestionar cajas POS'`); i++) {
        await sleep(100);
      }
      const sessionsCloseState = await evaluate(`(() => ({
        modalClosed: !document.querySelector('#pos-sessions-modal')?.classList.contains('show'),
        activeLabel: document.activeElement?.getAttribute('aria-label') || '',
        activeText: document.activeElement?.textContent?.trim().slice(0, 50) || ''
      }))()`);
      sessionsManager.closed = sessionsCloseState.modalClosed;
      sessionsManager.focusRestored = sessionsCloseState.activeLabel === 'Gestionar cajas POS';
      sessionsManager.closeState = sessionsCloseState;
      interaction = {dailyClose, sessionsManager};
      if (!sessionsManager?.labelled || !sessionsManager.modal || !sessionsManager.initialFocus ||
          !sessionsManager.backgroundInert || !sessionsManager.wrapsForward || !sessionsManager.wrapsBackward ||
          !sessionsManager.closed || !sessionsManager.focusRestored) {
        throw new Error('La interacción accesible del gestor de cajas no pasó: ' + JSON.stringify(interaction));
      }
    }
    } catch (error) {
      interaction = { ...(interaction || {}), error: String(error.message || error) };
    }
    const accessibility = await evaluate(`(() => {
      const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' &&
        !el.closest('[aria-hidden="true"], [hidden], [inert]');
      const unnamed = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea')]
        .filter(visible).filter(el => {
          const labelled = (el.getAttribute('aria-labelledby') || '').split(/\\s+/)
            .map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
          return !(labelled || el.getAttribute('aria-label')?.trim() || el.getAttribute('title')?.trim() ||
            [...(el.labels || [])].some(label => label.textContent.trim()) ||
            (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type) && el.value.trim()) ||
            el.textContent.trim() || el.querySelector('img[alt]:not([alt=""])'));
        });
      return { unnamedControls: unnamed.length, examples: unnamed.slice(0, 8)
        .map(el => ({ tag: el.tagName.toLowerCase(), id: el.id || null, name: el.getAttribute('name'),
          type: el.getAttribute('type'), ariaLabel: el.getAttribute('aria-label'),
          labels: [...(el.labels || [])].map(label => label.textContent.trim()),
          placeholder: el.getAttribute('placeholder'), classes: [...el.classList].slice(0, 3).join(' ') })) };
    })()`);
    const responsiveOverflow = {};
    const captureRoot = process.env.PANEL_ROUTE_CAPTURE_DIR;
    const captureName = menu.replace(/^\//, '').replace(/[^a-zA-Z0-9_-]+/g, '__') || 'inicio';
    if (captureRoot) await mkdir(captureRoot, { recursive: true });
    const responsiveLayout = {};
    const touchTargets = {};
    let layoutTimeOrigin = await evaluate('performance.timeOrigin');
    for (const width of [360, 720, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: width === 360 ? 800 : 900,
        deviceScaleFactor: 1, mobile: false });
      if (width !== 360) {
        await send('Page.navigate', { url: origin + menu });
        for (let attempt = 0; attempt < 24; attempt++) {
          await sleep(250);
          const ready = await evaluate(`(() => {
            const outlet = [...document.querySelectorAll('router-outlet')].map(node => node.nextElementSibling).filter(Boolean).at(-1);
            return performance.timeOrigin !== ${layoutTimeOrigin} && location.pathname === ${JSON.stringify(menu)} && !!outlet && (outlet.innerText || '').trim().length > 0;
          })()`);
          if (ready) { layoutTimeOrigin = await evaluate('performance.timeOrigin'); break; }
        }
      }
      await sleep(350);
      responsiveOverflow[width] = await evaluate('document.documentElement.scrollWidth > innerWidth + 1');
      if (width === 360 || width === 768) {
        touchTargets[width] = await evaluate(`(() => {
          const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' &&
            !el.closest('[aria-hidden="true"], [hidden], [inert]') && (() => {
              const rect = el.getBoundingClientRect();
              return rect.right > 0 && rect.left < innerWidth;
            })();
          const controls = [...document.querySelectorAll('button, a[href], [role="button"], select, input[type="button"], input[type="submit"]')]
            .filter(visible).map(el => {
              const rect = el.getBoundingClientRect();
              const buttonLike = el.matches('button, [role="button"], select, input[type="button"], input[type="submit"]');
              const category = buttonLike ? 'button' : el.matches('a.btn') ? 'buttonLink' :
                el.matches('a.pc-head-link, a.nav-link') ? 'navigation' : 'textLink';
              return {category, tag: el.tagName.toLowerCase(), text: (el.innerText || el.getAttribute('aria-label') || el.title || '').trim().slice(0, 48),
                width: Math.round(rect.width), height: Math.round(rect.height), path: el.getAttribute('href') || null,
                minHeight: getComputedStyle(el).minHeight, heightStyle: getComputedStyle(el).height,
                classes: [...el.classList].slice(0, 3).join(' ')};
            }).filter(item => {
              const minTarget = item.category === 'textLink' ? 24 : 44;
              return item.width > 0 && item.height > 0 && (item.width < minTarget || item.height < minTarget);
            });
          return {smallCount: controls.length,
            counts: Object.fromEntries(['button', 'buttonLink', 'navigation', 'textLink'].map(category =>
              [category, controls.filter(item => item.category === category).length])),
            examples: ['button', 'buttonLink', 'navigation', 'textLink'].flatMap(category =>
              controls.filter(item => item.category === category).slice(0, 4))};
        })()`);
      }
      responsiveLayout[width] = await evaluate(`(() => {
        const sidebar = document.querySelector('.pc-sidebar');
        const container = document.querySelector('.pc-container');
        const content = container?.querySelector('.coded-content');
        const outlet = [...document.querySelectorAll('router-outlet')].map(node => node.nextElementSibling).filter(Boolean).at(-1);
        const rect = node => node ? {left: node.getBoundingClientRect().left, width: node.getBoundingClientRect().width} : null;
        const table = outlet?.querySelector('.table-responsive');
        const title = outlet?.querySelector('h1,h2,h3,h4,h5');
        return {viewport: innerWidth, sidebarClass: sidebar?.className || '', sidebarLeft: sidebar?.getBoundingClientRect().left,
          sidebarWidth: sidebar?.getBoundingClientRect().width, contentLeft: container?.getBoundingClientRect().left,
          contentMarginLeft: container ? getComputedStyle(container).marginLeft : null,
          container: rect(container), codedContent: rect(content), page: rect(outlet),
          card: rect(outlet?.querySelector('.card')), table: rect(table), title: rect(title)};
      })()`);
      const captureLabel = width === 720 ? 'zoom200' : width;
      if (captureRoot) await writeFile(join(captureRoot, `${captureName}-${captureLabel}.layout.json`),
        JSON.stringify({ viewport: width, ...responsiveLayout[width] }, null, 2));
      if (captureRoot) {
        const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
        await writeFile(join(captureRoot, `${captureName}-${captureLabel}.png`), Buffer.from(screenshot.data, 'base64'));
      }
      if (menu === '/settings/health' && width === 768) {
        const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
        await writeFile(await auditOutput('system-health-768.png', 'docs/odd-evidence/odd04-system-health-768.png'), Buffer.from(screenshot.data, 'base64'));
      }
    }
    const mobileOverflow = responsiveOverflow[360];
    const tabletOverflow = responsiveOverflow[768];
    const desktopOverflow = responsiveOverflow[1440];
    const zoom200Overflow = responsiveOverflow[720];
    results.push({ menu, role: admin ? 'platform' : Object.keys(permissions), ...view,
      apiPaths: [...apiPaths].sort(), interaction, assets: [...assetRequests].map(url => url.replace(origin, '<local>')).sort(),
      responsiveOverflow, responsiveLayout, touchTargets, mobileOverflow, tabletOverflow, desktopOverflow, zoom200Overflow, accessibility, errors: [...new Set(runtimeErrors.map(error =>
        error.split('\n')[0].replaceAll(origin, '<local>').slice(0, 180)))].slice(0, 3) });
  }
  const packingUser = {
    id: 'audit-user', email: 'audit@example.test', full_name: 'Auditoría',
    company_id: 'audit-company', is_superuser: false,
    company: { id: 'audit-company', currency: 'COP' },
    role: { permissions: { manage_sales: true, view_sales: true } }
  };
  await evaluate(`sessionStorage.setItem('auditUser', ${JSON.stringify(JSON.stringify(packingUser))})`);
  await send('Page.navigate', { url: origin + '/logistics/packing/audit-sale' });
  await sleep(800);
  await evaluate(`(() => {
    const trigger = [...document.querySelectorAll('button')].find(node => node.textContent.includes('Crear paquete'));
    trigger?.focus();
    trigger?.click();
  })()`);
  for (let i = 0; i < 20 && !await evaluate('!!document.querySelector("ngb-modal-window")'); i++) await sleep(100);
  for (let i = 0; i < 20 && !await evaluate('document.activeElement?.id === "packing-package-type"'); i++) await sleep(100);
  const packingModal = await evaluate(`(() => {
    const dialog = document.querySelector('ngb-modal-window[role="dialog"]');
    const title = document.getElementById('packing-package-modal-title');
    const type = document.getElementById('packing-package-type');
    const fields = ['packing-carrier', 'packing-service-level', 'packing-tracking-number', 'packing-weight'];
    const qty = dialog?.querySelector('[formcontrolname="quantity"]');
    return {labelled: dialog?.getAttribute('aria-labelledby') === title?.id,
      modal: dialog?.getAttribute('aria-modal') === 'true', initialFocus: document.activeElement === type,
      fieldsLabelled: fields.every(id => document.getElementById(id)?.labels?.length > 0),
      quantityNamed: !!qty?.getAttribute('aria-label')?.includes('Producto de prueba')};
  })()`);
  await evaluate(`(() => {
    const type = document.getElementById('packing-package-type');
    type.value = 'audit-package-type';
    type.dispatchEvent(new Event('change', {bubbles: true}));
  })()`);
  await sleep(100);
  await evaluate(`document.querySelector('ngb-modal-window .modal-footer button:last-child')?.focus()`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  packingModal.wrapsForward = await evaluate('document.activeElement?.classList.contains("btn-close")');
  await evaluate(`document.querySelector('ngb-modal-window .btn-close')?.focus()`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
  packingModal.wrapsBackward = await evaluate('document.activeElement?.textContent.includes("Guardar paquete") || document.activeElement?.textContent.includes("Cancelar")');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(500);
  packingModal.closeState = await evaluate(`(() => ({
    modalClosed: !document.querySelector('ngb-modal-window'),
    activeText: document.activeElement?.textContent?.trim().slice(0, 80) || '',
    activeTag: document.activeElement?.tagName || '',
    triggerFocused: [...document.querySelectorAll('button')].some(node => node.textContent.includes('Crear paquete') && node === document.activeElement)
  }))()`);
  packingModal.closed = packingModal.closeState.modalClosed;
  if (!packingModal.labelled || !packingModal.modal || !packingModal.initialFocus || !packingModal.fieldsLabelled ||
      !packingModal.quantityNamed || !packingModal.wrapsForward || !packingModal.wrapsBackward || !packingModal.closed || !packingModal.closeState.triggerFocused) {
    throw new Error('La interacción accesible de empaquetado no pasó: ' + JSON.stringify(packingModal));
  }
  const report = {
    scope: 'Chrome local, permisos sintéticos por ruta, API ficticia; comprobar datos y recorridos por separado.',
    routes: results,
    interactions: { packingModal }
  };
  if (!process.env.PANEL_ROUTE_FILTER) await writeFile(await auditOutput('panel-route-smoke.json', 'docs/panel-route-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  const issues = results.filter(row => row.path !== row.menu || !row.tag || !row.text ||
    row.mobileOverflow || row.tabletOverflow || row.desktopOverflow || row.zoom200Overflow || row.errors.length || row.interaction?.error || row.interaction?.warehouseClosed === false ||
    row.interaction?.supplierPayment?.closed === false || row.interaction?.clientPayment?.closed === false ||
    row.interaction?.saleDelivery?.closed === false || row.interaction?.packageType?.closed === false ||
    row.interaction?.purchaseDraftDelete?.removedFromList === false ||
    row.interaction?.dailyClose?.closed === false || row.interaction?.sessionsManager?.closed === false);
  console.log(JSON.stringify({ routes: results.length, review: issues.length, paths: issues.map(row => row.menu),
    routesWithUnnamedControls: results.filter(row => row.accessibility?.unnamedControls > 0).length,
    routesWithSmallMobileTargets: results.filter(row => row.touchTargets?.[360]?.smallCount > 0).length,
    smallMobileTargetCount: results.reduce((total, row) => total + (row.touchTargets?.[360]?.smallCount || 0), 0),
    smallMobileExamples: results.flatMap(row => (row.touchTargets?.[360]?.examples || []).map(item => ({route: row.menu, ...item}))).slice(0, 12) }));
  if (process.env.PANEL_ROUTE_AUDIT_STRICT && issues.length) process.exitCode = 1;
}

// Check direct URL access using the actual backend role templates.
export async function auditRoleRoutes({ send, evaluate, origin, sleep }) {
  const templates = JSON.parse(execFileSync(process.env.PYTHON_PATH || 'python', ['-c', `
import ast, json
tree = ast.parse(open('backend/app/api/v1/endpoints/roles.py', encoding='utf-8').read())
value = next(n.value for n in tree.body if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'DEFAULT_ROLE_TEMPLATES' for t in n.targets))
print(json.dumps([{ 'name': r['name'], 'permissions': r['permissions'] } for r in ast.literal_eval(value)]))
`], { encoding: 'utf8' }));
  templates.push(
    { name: 'SIN_PERMISOS', permissions: {} },
    { name: 'USUARIOS', permissions: { manage_users: true } },
    { name: 'TIENDA_CONTENIDO', permissions: { manage_storefront_content: true } },
    { name: 'SAAS_NO_DELEGADO', permissions: { all: true, manage_saas: true } }
  );
  // Independent expectations for representative tenant routes and their parent guards.
  const policies = [
    ['/products', ['view_products']], ['/inventory', ['view_inventory']],
    ['/sales', ['view_sales']], ['/clients', ['manage_clients']],
    ['/reports', ['view_reports']], ['/manufacturing', ['manage_inventory']],
    ['/users', ['manage_users']], ['/users/roles', ['manage_users', 'manage_company']],
    ['/invoices', ['manage_sales', 'manage_inventory'], true],
    ['/products/edit/audit-id', ['view_products', 'manage_inventory']],
    ['/clients/view/audit-id', ['manage_clients']],
    ['/clients/edit/audit-id', ['manage_clients']],
    ['/users/edit/audit-id', ['manage_users']],
    ['/sales/view/audit-id', ['view_sales']],
    ['/sales/edit/audit-id', ['view_sales', 'manage_sales']],
    ['/purchasing/suppliers/view/audit-id', ['view_products']],
    ['/purchasing/suppliers/edit/audit-id', ['view_inventory', 'manage_inventory']],
    ['/purchasing/orders/view/audit-id', ['view_inventory']],
    ['/purchasing/pricelists/edit/audit-id', ['view_inventory', 'manage_inventory']],
    ['/branches/edit/audit-id', ['manage_settings']]
  ];
  await prepareAuditSession({ send, evaluate, origin, sleep });
  const results = [];
  for (const role of templates) {
    const user = { id: 'role-audit', email: 'role@example.test', full_name: 'Auditoría',
      company_id: 'audit-company', is_superuser: false,
      company: { id: 'audit-company', currency: 'COP' }, role };
    await evaluate(`sessionStorage.setItem('auditUser', ${JSON.stringify(JSON.stringify(user))})`);
    for (const [path, required, any] of policies) {
      const has = permission => !!(role.permissions.all || role.permissions[permission]);
      const allowed = any ? required.some(has) : required.every(has);
      const previous = await evaluate('performance.timeOrigin');
      await send('Page.navigate', { url: origin + path });
      let actual = null;
      for (let i = 0; i < 24; i++) {
        await sleep(250);
        if (await evaluate('performance.timeOrigin') === previous) continue;
        const state = await evaluate(`({path: location.pathname, ready: !!document.querySelector('router-outlet')?.nextElementSibling})`);
        if (state?.ready && (state.path === path || state.path === '/access-denied')) {
          actual = state.path;
          break;
        }
      }
      results.push({ role: role.name, path, allowed, actual,
        pass: actual === (allowed ? path : '/access-denied') });
    }
  }
  await writeFile(await auditOutput('panel-role-routes.json', 'docs/panel-role-routes.json'), JSON.stringify({
    scope: 'Plantillas del backend y roles personalizados; navegación directa en Chrome con API ficticia.',
    results
  }, null, 2) + '\n');
  const failures = results.filter(row => !row.pass);
  console.log(JSON.stringify({ cases: results.length, failures }));
  if (failures.length) process.exitCode = 1;
}
