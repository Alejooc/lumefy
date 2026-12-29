import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const require = createRequire(resolve('frontend_mantis/package.json'));
const ts = require('typescript');
const root = resolve('frontend_mantis/src/app');
const output = resolve('docs/odd-evidence/panel-ui/fase-2/matriz.json');
const cache = new Map();
function parse(file) {
  if (!cache.has(file)) {
    const text = readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const imports = new Map();
    for (const node of ast.statements) {
      if (!ts.isImportDeclaration(node) || !node.importClause?.namedBindings ||
          !ts.isNamedImports(node.importClause.namedBindings)) continue;
      for (const item of node.importClause.namedBindings.elements)
        imports.set(item.name.text, node.moduleSpecifier.text);
    }
    cache.set(file, { ast, text, imports });
  }
  return cache.get(file);
}
const prop = (node, name) => node && ts.isObjectLiteralExpression(node)
  ? node.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === name)?.initializer : undefined;
const literal = node => node && ts.isStringLiteralLike(node) ? node.text : undefined;
const items = node => node && ts.isArrayLiteralExpression(node) ? [...node.elements] : [];
const strings = node => items(node).map(literal).filter(Boolean);
function resolveFile(file, spec) {
  if (!spec) return;
  const base = spec.startsWith('src/app/') ? resolve(root, spec.slice(8)) :
    spec.startsWith('.') ? resolve(dirname(file), spec) : null;
  return base && [base + '.ts', join(base, 'index.ts')].find(existsSync);
}
function routeArray(file) {
  const { ast } = parse(file);
  let found;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText() === 'routes' &&
        node.initializer && ts.isArrayLiteralExpression(node.initializer)) found = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return found;
}
function childFile(file, spec) {
  const target = resolveFile(file, spec);
  if (!target) return;
  if (routeArray(target)) return target;
  const { imports } = parse(target);
  for (const [name, imported] of imports) {
    if (!/Routing|Routes/i.test(name)) continue;
    const candidate = resolveFile(target, imported);
    if (candidate && routeArray(candidate)) return candidate;
  }
}
const navFile = resolve(root, 'theme/layouts/admin-layout/navigation/navigation.ts');
const navText = parse(navFile).text;
const menu = new Set([...navText.matchAll(/(?:url|link|path):\s*['"]([^'"]+)['"]/g)].map(m => m[1].split('?')[0]));
const roles = JSON.parse(execFileSync(process.env.PYTHON_PATH || 'python', ['-c',
  "import ast,json; t=ast.parse(open('backend/app/api/v1/endpoints/roles.py',encoding='utf8').read()); v=next(n.value for n in t.body if isinstance(n,ast.Assign) and any(isinstance(x,ast.Name) and x.id=='DEFAULT_ROLE_TEMPLATES' for x in n.targets)); print(json.dumps([{k:r[k] for k in ('name','permissions')} for r in ast.literal_eval(v)]))"
], { encoding: 'utf8' }));
roles.push({ name: 'PLATAFORMA', permissions: {}, platform: true }, { name: 'SIN_PERMISOS', permissions: {} });
const routes = [];
const unresolved = [];
function walk(file, array, prefix = '', policies = [], guards = [], ancestors = []) {
  if (!array) return;
  const { imports, ast } = parse(file);
  for (const node of items(array)) {
    const part = literal(prop(node, 'path'));
    if (part === undefined) continue;
    const path = '/' + [prefix.replace(/^\/+|\/+$/g, ''), part.replace(/^\/+|\/+$/g, '')].filter(Boolean).join('/');
    if (path.includes('**')) continue;
    const localGuards = items(prop(node, 'canActivate')).map(n => n.getText(ast));
    const data = prop(node, 'data');
    const policy = { all: strings(prop(data, 'requiredPermissions')), any: strings(prop(data, 'requiredAnyPermission')),
      one: literal(prop(data, 'requiredPermission')) };
    const nextPolicies = [...policies, ...(localGuards.includes('PermissionGuard') ? [policy] : [])];
    const nextGuards = [...new Set([...guards, ...localGuards])];
    const component = prop(node, 'component');
    const lazy = prop(node, 'loadComponent');
    const children = prop(node, 'children');
    const loadChildren = prop(node, 'loadChildren');
    const redirect = literal(prop(node, 'redirectTo'));
    if (redirect !== undefined) {
      routes.push({ path, redirect, file: relative(root, file).replaceAll('\\', '/'), guards: nextGuards, policies: nextPolicies });
      continue;
    }
    if ((component || lazy) && !children && !['LandingLayout', 'GuestLayoutComponent', 'AdminLayout'].includes(component?.getText())) {
      const expression = lazy?.getText(ast) || '';
      const name = component?.getText() || expression.match(/=>\s*\w+\.(\w+)/)?.[1];
      const spec = component ? imports.get(name) : expression.match(/import\(['"]([^'"]+)['"]\)/)?.[1];
      const target = resolveFile(file, spec);
      let template = '', source = '';
      if (target) {
        source = parse(target).text;
        const url = source.match(/templateUrl\s*:\s*['"]([^'"]+)['"]/)?.[1];
        template = url && existsSync(resolve(dirname(target), url)) ? readFileSync(resolve(dirname(target), url), 'utf8') : source;
      }
      const internal = nextGuards.some(g => ['AuthGuard', 'TenantGuard', 'SuperuserGuard', 'PosAccessGuard'].includes(g));
      const panel = !internal ? null : nextGuards.includes('SuperuserGuard') || path.startsWith('/admin/') ||
        path.startsWith('/settings/') || path.startsWith('/apps/admin') ? 'SaaS' : 'Comercio';
      routes.push({ path, panel, component: name, source: target && relative(root, target).replaceAll('\\', '/'),
        file: relative(root, file).replaceAll('\\', '/'), guards: nextGuards, policies: nextPolicies,
        menu: menu.has(path), template: {
          forms: /<form\b|\[formGroup\]/i.test(template), table: /<table\b/i.test(template),
          search: /type=["']search|search/i.test(template), dialog: /modal|Swal\.fire|dialog/i.test(template + source),
          actions: /<button\b|<a\b/i.test(template), tabs: /role=["']tablist|ngbNav|class=["']logistics-tabs/i.test(template),
          pagination: /paginat|pageSize|page_size|loadMore/i.test(template + source),
          sharedActions: (template.match(/appPanelAction/g) || []).length,
          sharedTable: /\bappPanelTable\b/.test(template),
          sharedFields: (template.match(/<app-panel-field\b/g) || []).length,
          sharedForm: /appPanelForm\b/.test(template),
          sharedToolbar: /appPanelToolbar\b/.test(template),
          sharedPagination: /<app-panel-pagination\b/.test(template),
          sharedDialog: /PanelDialogService|services\/panel-alert|SweetAlertService/.test(source),
          sharedHeader: /<app-panel-header\b/.test(template)
        } });
    }
    if (children) walk(file, children, path, nextPolicies, nextGuards, ancestors);
    if (loadChildren) {
      const spec = loadChildren.getText(ast).match(/import\(['"]([^'"]+)['"]\)/)?.[1];
      const child = childFile(file, spec);
      if (!child || ancestors.includes(child)) unresolved.push({ path, spec });
      else walk(child, routeArray(child), path, nextPolicies, nextGuards, [...ancestors, child]);
    }
  }
}
const entry = resolve(root, 'app-routing.module.ts');
walk(entry, routeArray(entry));
const developerPortal = routes.find(r => r.path === '/apps/developers');
if (developerPortal) routes.push({ ...developerPortal, path: '/apps/developers?section=review',
  panel: 'SaaS', menu: false, guards: [...developerPortal.guards, 'SuperuserGuard'],
  template: { ...developerPortal.template, forms: false, table: false, search: false, dialog: true, tabs: false, pagination: false } });
// The authenticated profile is shared by commerce users and platform operators.
for (const route of routes.filter(r => ['/profile/view', '/profile/edit'].includes(r.path))) {
  routes.push({ ...route, panel: 'SaaS', sharedPlatformProfile: true });
}
const previous = existsSync(output) ? new Map(JSON.parse(readFileSync(output, 'utf8')).rows.map(r => [r.id, r])) : new Map();
const rows = [];
for (const route of routes.filter(r => r.panel)) {
  const permits = role => {
    if (route.sharedPlatformProfile) return !!role.platform;
    if (route.guards.includes('SuperuserGuard')) return !!role.platform;
    if (role.platform) return false;
    const managers = ['manage_storefront', 'manage_storefront_content', 'manage_storefront_promotions', 'manage_storefront_payments'];
    const has = p => !!(role.permissions.all || role.permissions[p] ||
      (p === 'view_storefront' && (role.permissions.manage_company || managers.some(k => role.permissions[k]))) ||
      (managers.includes(p) && (role.permissions.manage_company || role.permissions.manage_storefront)));
    if (route.guards.includes('PosAccessGuard') && !has('manage_sales') && !(has('create_sales') && has('pos_access'))) return false;
    return route.policies.every(p => p.one ? has(p.one) : p.all.length ? p.all.every(has) : p.any.length ? p.any.some(has) : false);
  };
  const tasks = ['navegación', ...(route.template.actions ? ['acciones'] : []),
    ...(route.template.forms ? ['formulario'] : []), ...(route.template.table || route.template.search ? ['lista y búsqueda'] : []),
    ...(route.template.dialog ? ['diálogo'] : []), ...(route.template.tabs ? ['pestañas'] : []),
    ...(route.template.pagination ? ['paginación'] : [])];
  const applicable = roles.filter(permits);
  const denied = roles.find(r => r.name === 'SIN_PERMISOS');
  for (const role of [...applicable, ...(!route.sharedPlatformProfile && !applicable.includes(denied) ? [denied] : [])]) {
    const allowed = permits(role);
    for (const task of allowed ? tasks : ['acceso denegado']) {
      const id = createHash('sha256').update([route.panel, route.path, role.name, task].join('|')).digest('hex').slice(0, 16);
      const prior = previous.get(id);
      rows.push({ id, panel: route.panel, modulo: route.path.startsWith('/admin/') || route.path.startsWith('/settings/') ? route.path.split('/').slice(1,3).join('/') : route.path.startsWith('/apps/ecommerce') ? 'apps/ecommerce' : route.path.split('/')[1] || 'inicio',
        ruta: route.path, urlPrueba: route.path.replace(/:[\w]+/g, 'qa-id'), rol: role.name, tarea: task,
        precondicion: allowed ? 'Sesión sintética autorizada' : 'Sesión sintética sin permisos',
        componente: route.component, fuente: route.source, menu: route.menu, permisos: route.policies,
        patrones: route.template, estado: 'pendiente', problemas: [], cambios: [], esperado: allowed ? 'Tarea accesible y operable' : 'Acceso denegado',
        observado: '', estadosProbados: [], dimensiones: [], capturas: [], prueba: '', pendiente: 'Verificar recorrido',
        ...(prior ? Object.fromEntries(['estado','problemas','cambios','observado','estadosProbados','dimensiones','capturas','prueba','pendiente','excepcion','evidenciaRuta','evidenciaRol'].map(k => [k, prior[k]])) : {}) });
    }
  }
}
const report = { roles, alcance: 'Rutas internas efectivas. Roles derivados de plantillas y guardas estáticas; confirmar en navegador. POS, aplicaciones y suplantación requieren condiciones adicionales.', rutas: routes, noResueltas: unresolved, rows };
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ rutas: routes.length, filas: rows.length, noResueltas: unresolved }));
if (unresolved.length) process.exitCode = 1;
