import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(resolve('frontend_mantis/package.json'));
const ts = require('typescript');
const root = resolve('frontend_mantis/src/app');
const read = file => readFileSync(file, 'utf8');
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? walk(path) : [path];
});
const source = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
const property = (node, name) => node.properties.find(p =>
  ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === name)?.initializer;
const resolveImport = (file, spec) => {
  const base = spec.startsWith('src/app/') ? resolve(root, spec.slice(8)) : resolve(dirname(file), spec);
  return [base + '.ts', join(base, 'index.ts')].find(existsSync);
};
const files = [join(root, 'app-routing.module.ts'), ...walk(join(root, 'modules')).filter(file =>
  /(?:routing.*|\.routes|admin\.module)\.ts$/.test(file) && !file.endsWith('.spec.ts'))];
const results = [];
for (const file of files) {
  const ast = source(file);
  const imports = new Map();
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
        !ts.isNamedImports(statement.importClause.namedBindings)) continue;
    for (const item of statement.importClause.namedBindings.elements)
      imports.set(item.name.text, statement.moduleSpecifier.text);
  }
  const visit = node => {
    if (ts.isObjectLiteralExpression(node)) {
      const path = property(node, 'path');
      const component = property(node, 'component');
      const lazy = property(node, 'loadComponent');
      if (path && (component || lazy)) {
        let spec, name;
        if (component && ts.isIdentifier(component)) {
          name = component.text; spec = imports.get(name);
        } else if (lazy) {
          const text = lazy.getText(ast);
          spec = text.match(/import\(['"]([^'"]+)['"]\)/)?.[1];
          name = text.match(/=>\s*\w+\.(\w+)/)?.[1];
        }
        const target = spec && resolveImport(file, spec);
        let template = '';
        if (target) {
          const content = read(target);
          const external = content.match(/templateUrl\s*:\s*['"]([^'"]+)['"]/);
          template = external && existsSync(resolve(dirname(target), external[1]))
            ? read(resolve(dirname(target), external[1])) : content;
        }
        results.push({ route: path.text ?? path.getText(ast), declaration: relative(root, file).replaceAll('\\', '/'),
          component: name || component?.getText(ast) || null,
          source: target ? relative(root, target).replaceAll('\\', '/') : null,
          sharedHeader: /<app-panel-header\b/.test(template),
          headings: (template.match(/<h1\b/g) || []).length });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
}
const exceptionsPath = resolve('docs/panel-design-exceptions.json');
const exceptions = existsSync(exceptionsPath) ? JSON.parse(read(exceptionsPath)) : {};
const unclassified = results.filter(row => !row.sharedHeader && !exceptions[row.source]);
const report = { scope: 'Declaraciones de rutas Angular del panel, incluidas rutas secundarias. Las rutas públicas y los contenedores se clasifican por archivo.',
  declarations: results.length, sharedHeader: results.filter(row => row.sharedHeader).length,
  exceptions, unclassified, routes: results };
const output = process.argv.slice(2).find(arg => !arg.startsWith('--'));
if (output) { mkdirSync(dirname(resolve(output)), { recursive: true }); writeFileSync(output, JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ declarations: results.length, sharedHeader: report.sharedHeader,
  unclassified: [...new Set(unclassified.map(row => row.source))] }));
if ((process.argv.includes('--strict') || process.env.PANEL_DESIGN_STRICT) && unclassified.length) process.exitCode = 1;
