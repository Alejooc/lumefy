// Compare declared menu and root route policies. Lazy child routes need separate review.
import ts from 'typescript';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
function declaration(file, name) {
  const source = ts.createSourceFile(file, readFileSync(resolve(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
  let value;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) value = node.initializer;
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (!value || !ts.isArrayLiteralExpression(value)) throw new Error(`No se encontró ${name}`);
  return value;
}
function lazyRoutes(expression, sourceFile) {
  const match = expression?.getText().match(/import\(['"]([^'"]+)['"]\)/);
  if (!match) return null;
  const base = resolve(dirname(sourceFile), match[1]);
  let file = [base + '.ts', base + '/index.ts'].find(existsSync);
  if (!file) return null;
  const contents = readFileSync(file, 'utf8');
  const routing = [...contents.matchAll(/from\s+['"]([^'"]*routing[^'"]*)['"]/g)]
    .map(m => resolve(dirname(file), m[1] + '.ts')).find(existsSync);
  if (routing) file = routing;
  try { return { file, node: declaration(file, 'routes') }; } catch { return null; }
}
function fields(node) {
  if (!ts.isObjectLiteralExpression(node)) return {};
  return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map(p => [p.name.getText().replace(/['"]/g, ''), p.initializer]));
}
function str(node) { return node && ts.isStringLiteralLike(node) ? node.text : ''; }
function strings(node) { return node && ts.isArrayLiteralExpression(node) ? node.elements.map(str).filter(Boolean) : []; }
function items(node) { return node && ts.isArrayLiteralExpression(node) ? node.elements.map(fields) : []; }
function policy(f) {
  const data = f.data ? fields(f.data) : {};
  const one = str(data.requiredPermission);
  return one ? [one] : strings(data.requiredAnyPermission);
}
const routeTree = declaration('frontend_mantis/src/app/app-routing.module.ts', 'routes');
const routes = [];
function walkRoutes(node, parent = '', policies = [], sourceFile = resolve(root, 'frontend_mantis/src/app/app-routing.module.ts'), chain = new Set(), guards = []) {
  for (const f of items(node)) {
    const path = [parent, str(f.path)].filter(Boolean).join('/');
    const permissions = policy(f);
    const inherited = permissions.length ? [...policies, permissions] : policies;
    const inheritedGuards = f.canActivate ? [...guards, f.canActivate.getText()] : guards;
    if (path) routes.push({ path: '/' + path, policies: inherited, guards: inheritedGuards.join(' → '),
      lazy: !!f.loadChildren });
    if (f.children) walkRoutes(f.children, path, inherited, sourceFile, chain, inheritedGuards);
    const child = lazyRoutes(f.loadChildren, sourceFile);
    if (child && !chain.has(child.file)) {
      walkRoutes(child.node, path, inherited, child.file, new Set([...chain, child.file]), inheritedGuards);
    }
  }
}
walkRoutes(routeTree);
const rows = [];
function walkMenu(node, policies = []) {
  for (const f of items(node)) {
    const permissions = strings(f.permissions);
    const inherited = permissions.length ? [...policies, permissions] : policies;
    const url = str(f.url);
    if (url) {
      const route = routes.filter(r => url === r.path || url.startsWith(r.path + '/'))
        .reverse().sort((a, b) => b.path.length - a.path.length)[0];
      const menuKeys = [...new Set(inherited.flat())].sort();
      const routeKeys = [...new Set(route?.policies.flat() || [])].sort();
      rows.push([url, inherited.map(p => p.join(' | ')).join(' & '), route?.path || '',
        route?.policies.map(p => p.join(' | ')).join(' & ') || '', route?.guards || '',
        !route ? 'revisar ruta externa o dinámica' : route.path !== url || route.lazy ? 'revisar ruta hija' :
          menuKeys.join(',') !== routeKeys.join(',') ? 'comparar guards y herencia' : 'coincidencia declarativa']);
    }
    if (f.children) walkMenu(f.children, inherited);
  }
}
walkMenu(declaration('frontend_mantis/src/app/theme/layouts/admin-layout/navigation/navigation.ts', 'NavigationItems'));
const csv = value => '"' + value.replaceAll('"', '""') + '"';
const output = [['menu', 'politica_menu', 'ruta', 'politica_ruta', 'guards', 'revision'], ...rows]
  .map(row => row.map(csv).join(',')).join('\n') + '\n';
writeFileSync(resolve(root, 'docs/navigation-policy-audit.csv'), output);
console.log(`${rows.length} enlaces inventariados`);
