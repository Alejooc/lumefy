import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(resolve('frontend_mantis/package.json'));
const ts = require('typescript');
const root = resolve('frontend_mantis/src/app');
const walk = dir => readdirSync(dir, { withFileTypes:true }).flatMap(e => e.isDirectory() ? walk(join(dir,e.name)) : [join(dir,e.name)]);
const components = [], modules = [], changes = new Map();
const decoder = new TextDecoder('utf-8', { fatal:true });
for (const file of walk(root).filter(p=>p.endsWith('.ts') && !p.endsWith('.spec.ts'))) {
  const text = readFileSync(file,'utf8');
  if (!text.includes('@Component') && !text.includes('@NgModule')) continue;
  const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  for (const statement of ast.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    for (const dec of ts.getDecorators(statement)||[]) {
      if (!ts.isCallExpression(dec.expression) || !ts.isObjectLiteralExpression(dec.expression.arguments[0])) continue;
      const kind=dec.expression.expression.getText(ast), meta=dec.expression.arguments[0];
      const property=name=>meta.properties.find(p=>ts.isPropertyAssignment(p) && p.name.getText(ast)===name)?.initializer;
      const owner={file,text,ast,property,name:statement.name?.text};
      if(kind==='Component' && property('templateUrl') && ts.isStringLiteralLike(property('templateUrl'))) components.push({...owner,html:resolve(dirname(file),property('templateUrl').text)});
      if(kind==='NgModule') modules.push(owner);
    }
  }
}
let tables=0, files=0, skipped=0;
for (const c of components) {
  if (!existsSync(c.html) || /(?:\/pos\/|editor|\/demo\/|\/theme\/layouts\/)/.test(c.file.replaceAll('\\','/'))) continue;
  let html; try { html=decoder.decode(readFileSync(c.html)); } catch { skipped++; continue; }
  let count=0;
  const next=html.replace(/<table\b([^>]*?)>/g,(tag,attrs)=>{
    if (/\bappPanelTable\b/.test(attrs) || !/class="[^"]*\btable\b/.test(attrs)) return tag;
    count++; return '<table appPanelTable'+attrs+'>';
  });
  if (!count) continue;
  const owner=c.property('standalone')?.kind===ts.SyntaxKind.FalseKeyword ? modules.find(m=>m.property('declarations')?.getText(m.ast).includes(c.name)) : c;
  if (!owner) { skipped++; continue; }
  const imports=owner.property('imports');
  if (!imports || !ts.isArrayLiteralExpression(imports)) { skipped++; continue; }
  if (!changes.has(owner.file) && !imports.elements.some(e=>e.getText(owner.ast)==='PanelTableDirective')) {
    let spec=relative(dirname(owner.file),resolve(root,'theme/shared/components/panel-table.directive')).replaceAll('\\','/');
    if (!spec.startsWith('.')) spec='./'+spec;
    const updated="import { PanelTableDirective } from '"+spec+"';\n"+owner.text.slice(0,imports.getStart(owner.ast)+1)+'PanelTableDirective,'+( /^[\r\n]/.test(owner.text.slice(imports.getStart(owner.ast)+1)) ? '' : ' ' )+owner.text.slice(imports.getStart(owner.ast)+1);
    changes.set(owner.file,updated);
  }
  changes.set(c.html,next); tables+=count; files++;
}
if(process.argv.includes('--apply')) for(const [file,text] of changes) writeFileSync(file,text);
console.log(JSON.stringify({files,tables,skipped,applied:process.argv.includes('--apply')}));
