// npm run check  → revisa coherencia de los datos (fechas imposibles, vínculos sin fuente, archivos que faltan…)
import { access } from 'node:fs/promises';
import path from 'node:path';
import { validate, buildIndex, summaryStats } from '../public/lib/model.js';
import { loadData } from './store.mjs';

const dir = path.resolve(process.argv[2] ?? 'data');
const data = await loadData(dir);
const found = validate(data);
for (const d of data.documents) for (const f of [d.file, ...(d.pages ?? [])].filter(Boolean)) {
  await access(path.join(dir, 'media', f)).catch(() => found.unshift({ level: 'error', code: 'archivo', message: `Documento «${d.title}»: falta media/${f}` }));
}
for (const f of found) console.log(`${f.level === 'error' ? 'ERROR ' : 'aviso '} [${f.code}] ${f.message}`);
const s = summaryStats(buildIndex(data), data.meta.root), errors = found.filter((f) => f.level === 'error').length;
console.log(`\n${s.people} personas · ${s.ancestors} antepasados directos · ${s.generations} generaciones · ${s.documents} documentos`);
console.log(`${errors} errores, ${found.length - errors} avisos`);
process.exitCode = errors ? 1 : 0;
