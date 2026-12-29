import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const root = resolve('docs/odd-evidence/panel-ui/UI16');
const read = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const before = read('visual/rutas.json');
const afterDirectory = process.argv[2] || 'cierre-final';
const after = read(afterDirectory + '/rutas.json');
const previous = new Map(before.map(r => [r.path, r]));
const hash = path => createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex');
const rows = after.map(route => {
  const old = previous.get(route.path);
  return { path:route.path, sameFixtureUrl:old?.url === route.url, sizes:route.sizes.map(size => {
    const initial = old?.sizes.find(s => s.width === size.width);
    const beforeFile = initial?.screenshot ? 'visual/' + initial.screenshot : null;
    const afterFile = size.screenshot ? afterDirectory + '/' + size.screenshot : null;
    return {width:size.width, before:beforeFile, after:afterFile,
      identical:beforeFile && afterFile ? hash(beforeFile) === hash(afterFile) : null,
      beforeOverflow:initial?.overflow ?? null, afterOverflow:size.overflow,
      beforeUnnamed:initial?.unnamed.length ?? null, afterUnnamed:size.unnamed.length};
  })};
});
writeFileSync(resolve(root, afterDirectory === 'cierre-33' ? 'comparacion.json' : 'comparacion-final.json'), JSON.stringify(rows, null, 2) + '\n');
console.log(JSON.stringify({routes:rows.length, missingBefore:rows.filter(r=>r.sizes.some(s=>!s.before && [360,1440].includes(s.width))).length,
  baselineTabletMissing:rows.filter(r=>r.sizes.some(s=>!s.before && s.width === 768)).length,
  changedFixture:rows.filter(r=>!r.sameFixtureUrl).length}));
