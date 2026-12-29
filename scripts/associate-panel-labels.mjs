import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';

const matrix = JSON.parse(readFileSync('docs/odd-evidence/panel-ui/fase-2/matriz.json', 'utf8'));
const sources = [...new Set(matrix.rutas.filter(r => r.panel && r.source).map(r => r.source))];
let files = 0, fields = 0;
for (const source of sources) {
  const component = resolve('frontend_mantis/src/app', source);
  const text = readFileSync(component, 'utf8');
  const template = text.match(/templateUrl\s*:\s*['"]([^'"]+)['"]/)?.[1];
  if (!template) continue;
  const file = resolve(dirname(component), template);
  let html = readFileSync(file, 'utf8'), count = 0;
  // Associate adjacent static labels and reactive form controls. Repeated controls require explicit IDs.
  const next = html.replace(/(<label\b[^>]*>[^]*?<\/label>)(\s*(?:<div\b[^>]*>\s*)?)(<(?:input|select|textarea)\b[^>]*>)/gi,
    (whole, label, space, input, offset) => {
      if (/\bfor\s*=/.test(label) || /\[.*for\]/.test(label)) return whole;
      const field = input.match(/\bformControlName=['"]([\w-]+)['"]/i)?.[1];
      if (!field || /@for\s*\(/.test(html.slice(Math.max(0, offset - 350), offset))) return whole;
      const existing = input.match(/\bid=['"]([^'"]+)['"]/i)?.[1];
      const id = existing || 'panel-' + basename(file, '.html').replace('.component', '') + '-' + field;
      if (!existing && html.includes('id="' + id + '"')) return whole;
      count++;
      return label.replace('<label', '<label for="' + id + '"') + space
        + (existing ? input : input.replace(/^<(\w+)/, '<$1 id="' + id + '"'));
    });
  if (count) {
    files++; fields += count;
    if (process.argv.includes('--write')) writeFileSync(file, next);
  }
}
console.log(JSON.stringify({ files, fields, written: process.argv.includes('--write') }));
