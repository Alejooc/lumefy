// Conservative migration of static, labelled actions. Run with --apply to write.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(resolve('frontend_mantis/package.json'));
const ts = require('typescript');
const root = resolve('frontend_mantis/src/app');
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
const sources = walk(root).filter(p => p.endsWith('.ts') && !p.endsWith('.spec.ts'));
const components = [];
const modules = [];
for (const file of sources) {
  const text = readFileSync(file, 'utf8');
  if (!text.includes('@Component') && !text.includes('@NgModule')) continue;
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  for (const statement of ast.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    for (const dec of ts.getDecorators(statement) || []) {
      if (!ts.isCallExpression(dec.expression) || !ts.isObjectLiteralExpression(dec.expression.arguments[0])) continue;
      const kind = dec.expression.expression.getText(ast);
      const meta = dec.expression.arguments[0];
      const property = name => meta.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(ast) === name)?.initializer;
      if (kind === 'Component' && property('templateUrl') && ts.isStringLiteralLike(property('templateUrl'))) {
        components.push({ file, text, ast, name: statement.name?.text, meta, property,
          html: resolve(dirname(file), property('templateUrl').text) });
      }
      if (kind === 'NgModule') modules.push({ file, text, ast, meta, property });
    }
  }
}
const changes = new Map();
const variants = new Map([['btn-primary','primary'], ['btn-secondary','secondary'],
  ['btn-outline-primary','secondary'], ['btn-outline-secondary','secondary'],
  ['btn-danger','danger'], ['btn-link','quiet']]);
let count = 0, files = 0, skipped = 0;
function addImport(owner) {
  if (changes.has(owner.file)) return;
  const imports = owner.property('imports');
  if (!imports || !ts.isArrayLiteralExpression(imports)) return false;
  if (imports.elements.some(e => ['SharedModule','PanelActionDirective'].includes(e.getText(owner.ast)))) return true;
  let spec = relative(dirname(owner.file), resolve(root, 'theme/shared/components/panel-action.directive')).replaceAll('\\', '/');
  if (!spec.startsWith('.')) spec = './' + spec;
  const text = "import { PanelActionDirective } from '" + spec + "';\n" +
    owner.text.slice(0, imports.getStart(owner.ast) + 1) + 'PanelActionDirective, ' +
    owner.text.slice(imports.getStart(owner.ast) + 1);
  changes.set(owner.file, text);
  return true;
}
for (const c of components) {
  if (!existsSync(c.html) || /(?:visual-editor|template-editor|\/pos\/|\/theme\/layouts\/|\/demo\/pages\/)/.test(c.file.replaceAll('\\','/'))) continue;
  const html = readFileSync(c.html, 'utf8');
  let n = 0;
  const next = html.replace(/<(button|a)\b([^>]*?)>/g, (tag, element, attrs) => {
    if (/\b(?:appPanelAction|panelAction)|\[attr\.disabled\]|\[class(?:\.|\])/.test(attrs)) return tag;
    const match = attrs.match(/\bclass="([^"]*)"/);
    if (!match) return tag;
    const tokens = match[1].split(/\s+/);
    if (tokens.includes('btn-icon') || tokens.includes('btn-close') || !tokens.includes('btn')) return tag;
    const found = tokens.filter(t => variants.has(t));
    if (found.length !== 1) return tag;
    // Avoid icon-only actions and markup with dynamic class or unknown color variants.
    const variant = variants.get(found[0]);
    const rest = tokens.filter(t => t !== found[0] && !['btn-sm','btn-lg'].includes(t)).join(' ');
    n++;
    return '<' + element + attrs.replace(match[0], 'class="' + rest + '" appPanelAction="' + variant + '"') + '>';
  });
  if (!n) continue;
  const isModule = c.property('standalone')?.kind === ts.SyntaxKind.FalseKeyword;
  const owner = isModule ? modules.find(m => m.property('declarations')?.getText(m.ast).includes(c.name)) : c;
  if (!owner || addImport(owner) === false) { skipped++; continue; }
  changes.set(c.html, next);
  files++; count += n;
}
if (process.argv.includes('--apply')) for (const [file, text] of changes) writeFileSync(file, text);
console.log(JSON.stringify({ files, actions: count, skipped, applied: process.argv.includes('--apply') }));
