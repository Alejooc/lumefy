import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(resolve('frontend_mantis/package.json'));
const ts = require('typescript');
const root = resolve('frontend_mantis/src/app');
const routes = JSON.parse(readFileSync('docs/odd-evidence/panel-ui/fase-2/matriz.json','utf8')).rutas;
const sources = [...new Set(routes.filter(r=>r.panel && r.source).map(r=>r.source))];
const changes = new Map();
for (const source of sources) {
  const file=resolve(root,source), text=readFileSync(file,'utf8');
  if (/visual-editor|template-editor|[\\/]pos[\\/]/.test(file)) continue;
  const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  for(const cls of ast.statements.filter(ts.isClassDeclaration)) for(const dec of ts.getDecorators(cls)||[]) {
    if(!ts.isCallExpression(dec.expression) || dec.expression.expression.getText(ast)!=='Component') continue;
    const meta=dec.expression.arguments[0]; if(!ts.isObjectLiteralExpression(meta)) continue;
    const prop=name=>meta.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText(ast)===name)?.initializer;
    const url=prop('templateUrl'); if(!url || !ts.isStringLiteralLike(url)) continue;
    const htmlFile=resolve(dirname(file),url.text); if(!existsSync(htmlFile)) continue;
    const html=readFileSync(htmlFile,'utf8');
    const forms=[...html.matchAll(/<form\b[^>]*>/gi)];
    if(forms.length!==1 || !/\[formGroup\]/.test(forms[0][0]) || !/\(ngSubmit\)/.test(forms[0][0]) ||
       /appPanelForm|role="tab|ngbNav/.test(html)) continue;
    const imports=prop('imports');
    if(!imports || !ts.isArrayLiteralExpression(imports)) continue;
    let next=html.replace(forms[0][0],forms[0][0].replace('<form','<form appPanelForm'));
    if(!imports.elements.some(e=>['SharedModule','PanelFormDirective'].includes(e.getText(ast)))) {
      let spec=relative(dirname(file),resolve(root,'theme/shared/components/panel-form.directive')).replaceAll('\\','/');
      if(!spec.startsWith('.')) spec='./'+spec;
      changes.set(file,"import { PanelFormDirective } from '"+spec+"';\n"+text.slice(0,imports.getStart(ast)+1)+'PanelFormDirective, '+text.slice(imports.getStart(ast)+1));
    }
    changes.set(htmlFile,next);
  }
}
if(process.argv.includes('--list')) console.log([...changes.keys()].join('\n'));
if(process.argv.includes('--apply')) for(const [file,text] of changes) writeFileSync(file,text);
console.log(JSON.stringify({files:changes.size,applied:process.argv.includes('--apply')}));
