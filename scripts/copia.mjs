// Copias de seguridad en un almacén privado de R2, distinto del de las fotos: el sitio no llega a él. Son dos:
//   - lo que solo existe en este equipo: `instancia/` y `CLAUDE.local.md`;
//   - la base de datos entera: el árbol, los invitados, sus permisos, las solicitudes y el registro.
//
//   npm run copia                            guarda lo que haya cambiado desde la última copia
//   npm run copia -- lista                   las copias que hay
//   npm run copia -- recuperar [fecha]       trae instancia/, la última o la de esa fecha, sin pisar nada
//   npm run copia -- recuperar base [fecha]  trae la base de datos como archivo SQL; la nube no se toca
//   npm run copia -- crear                   crea el almacén, una sola vez, y lo apunta en la configuración
// Se ejecuta sola antes de publicar y antes de cada `git push` (.githooks/pre-push). Nunca borra una copia anterior.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { wrangler } from './cloudflare.mjs';
import { CONFIG, prepare, readConfig, ROOT, stop, TREE } from './instancia.mjs';

/** Lo que se copia. El árbol y las fotos no: su sitio es la nube (`npm run nube`). */
const WHAT = ['instancia', 'CLAUDE.local.md'];
const COPIES = `${TREE}-copias`, index = (kind) => `${kind}/indice.json`, WORK = '.salida';
const exists = (file) => access(file).then(() => true, () => false), sha = (v) => createHash('sha256').update(v).digest('hex');
// Con rutas relativas, vale igual el tar de Windows que el de Git, que toma «C:» por el nombre de otro equipo.
const tar = (args, cwd) => promisify(execFile)('tar', args, { cwd }).catch((e) => { throw stop(`No se ha podido usar «tar»: ${(e.stderr || e.message).trim()}`); });
/** Fecha y hora de aquí: 2027-01-31 18:05. Es como se enseñan las copias y como se pide una. */
export const nice = (at) => new Date(at).toLocaleString('sv-SE').slice(0, 16);

async function present(dir) { const out = []; for (const name of WHAT) if (await exists(path.join(dir, name))) out.push(name); return out; }
/** Huella de lo que hay: cambia si cambia un nombre o un solo byte, y no depende de fechas. */
async function mark(dir, names) {
  const files = [];
  for (const name of names) {
    const inside = await readdir(path.join(dir, name), { recursive: true, withFileTypes: true }).catch((e) => { if (e.code === 'ENOTDIR') return null; throw e; });
    if (inside) files.push(...inside.filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll('\\', '/'))); else files.push(name);
  }
  return sha(JSON.stringify(await Promise.all(files.sort().map(async (f) => [f, sha(await readFile(path.join(dir, f)))]))));
}

/** Manda un archivo al almacén, lo vuelve a traer para comprobarlo y lo apunta en su lista. Solo entonces hay copia. */
async function send(dir, cli, kind, { file, ext, at, huella, list }) {
  const entry = { nombre: `${kind}/${at.replace(/[:.]/g, '-')}.${ext}`, fecha: at, huella }, work = (name) => path.join(dir, WORK, name);
  try {
    await cli.put(entry.nombre, file);
    if (!(await cli.get(entry.nombre, work('vuelta'))) || sha(await readFile(work('vuelta'))) !== sha(await readFile(file))) throw stop('La copia no ha llegado entera. Repite: npm run copia');
    await writeFile(work('indice.json'), JSON.stringify([entry, ...list], null, 2));
    await cli.put(index(kind), work('indice.json'));
  } finally { for (const name of ['vuelta', 'indice.json']) await rm(work(name), { force: true }); }
  return entry;
}
/** Guarda una copia de instancia/ si hace falta. Con `auto`, calla cuando no hay nada nuevo. `cli`: { put(nombre, archivo), get(nombre, archivo) → false si no existe }. */
export async function copiar(dir, cli, { auto = false, say = console.log, at = new Date().toISOString() } = {}) {
  const names = await present(dir), work = (name) => path.join(dir, WORK, name);
  if (!names.includes('instancia')) throw stop('No hay nada que copiar: falta la carpeta instancia/.');
  await mkdir(path.join(dir, WORK), { recursive: true });
  const now = await mark(dir, names), last = await readFile(work('copia.txt'), 'utf8').catch(() => '');
  if (auto && last === now) return null;
  const list = await indexOf(dir, cli);
  if (list[0]?.huella === now) { await writeFile(work('copia.txt'), now); if (!auto) say(`Tu configuración ya estaba copiada (${nice(list[0].fecha)}): no ha cambiado nada.`); return null; }
  let entry;
  await tar(['-czf', `${WORK}/copia.tgz`, ...names], dir);
  try { entry = await send(dir, cli, 'instancia', { file: work('copia.tgz'), ext: 'tgz', at, huella: now, list }); } finally { await rm(work('copia.tgz'), { force: true }); }
  await writeFile(work('copia.txt'), now);
  say(`Copia guardada y comprobada: ${names.join(' y ')}. Hay ${list.length + 1}.`);
  return entry;
}

const TABLES = ['items', 'meta', 'aportes', 'members', 'requests', 'log'];
// Todo lo importante deja rastro en el registro o en la versión. Las rondas del vigía no cuentan: si no, habría una copia nueva cada cinco minutos.
const STATE = `SELECT ${TABLES.map((t) => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', ')}, (SELECT COALESCE(MAX(n), 0) FROM log) AS ultimo, (SELECT value FROM meta WHERE key = '#version') AS version, (SELECT COUNT(*) FROM aportes WHERE status = 'nuevo') AS esperan, (SELECT COUNT(*) FROM requests WHERE status = 'nueva') AS piden`;
/** Una copia que no se puede restaurar no es una copia: se carga entera en una base de datos de paso y se cuenta lo que hay. */
export function tryOut(sql, want) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sql);
    for (const t of TABLES) { const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get(); if (n < want[t]) throw new Error(`en «${t}» hay ${n} filas y tenían que ser ${want[t]}`); }
    const { integrity_check: ok } = db.prepare('PRAGMA integrity_check').get(); if (ok !== 'ok') throw new Error(ok);
  } catch (e) { throw stop(`La exportación de la base de datos no se puede restaurar (${e.message}). No se ha guardado. Repite: npm run copia`); } finally { db.close(); }
}
/** Guarda la base de datos entera si algo ha cambiado. `db`: { query(sql) → filas, dump(archivo) }. */
export async function copiarBase(dir, cli, db, { auto = false, say = console.log, at = new Date().toISOString() } = {}) {
  const work = (name) => path.join(dir, WORK, name), [now] = await db.query(STATE), huella = sha(JSON.stringify(now));
  await mkdir(path.join(dir, WORK), { recursive: true });
  const list = await indexOf(dir, cli, 'base');
  if (list[0]?.huella === huella) { if (!auto) say(`La base de datos ya estaba copiada (${nice(list[0].fecha)}): no ha cambiado nada.`); return null; }
  let entry;
  try {
    await db.dump(work('base.sql'));
    const sql = await readFile(work('base.sql'), 'utf8'); tryOut(sql, now);
    await writeFile(work('base.sql.gz'), gzipSync(sql, { level: 9 }));
    entry = await send(dir, cli, 'base', { file: work('base.sql.gz'), ext: 'sql.gz', at, huella, list });
  } finally { for (const name of ['base.sql', 'base.sql.gz']) await rm(work(name), { force: true }); }
  say(`Copia guardada y comprobada: la base de datos, con ${now.items} fichas, ${now.members} invitados y ${now.log} anotaciones. Hay ${list.length + 1}.`);
  return entry;
}
/** Las copias que hay, de la más nueva a la más vieja. */
export async function indexOf(dir, cli, kind = 'instancia') {
  const file = path.join(dir, WORK, 'indice.json');
  await mkdir(path.dirname(file), { recursive: true });
  try { return (await cli.get(index(kind), file)) ? JSON.parse(await readFile(file, 'utf8')) : []; } finally { await rm(file, { force: true }); }
}
async function choose(dir, cli, kind, when) {
  const list = await indexOf(dir, cli, kind), one = when ? list.find((c) => nice(c.fecha).startsWith(when)) : list[0];
  if (!one) throw stop(when ? `No hay ninguna copia de «${when}». Mira las que hay: npm run copia -- lista` : 'Todavía no hay ninguna copia.');
  return one;
}
const gone = (one) => stop(`La copia ${one.nombre} está en la lista, pero no en el almacén.`);
/** Trae instancia/. En un equipo nuevo la deja en su sitio; si ya hay algo, en una carpeta aparte. */
export async function recuperar(dir, cli, when, { say = console.log } = {}) {
  const one = await choose(dir, cli, 'instancia', when), there = await present(dir), to = there.length ? `${WORK}/recuperada-${nice(one.fecha).replace(/\D/g, '-')}` : '.', file = `${WORK}/recuperar.tgz`;
  try {
    if (!(await cli.get(one.nombre, path.join(dir, file)))) throw gone(one);
    await mkdir(path.join(dir, to), { recursive: true }); await tar(['-xzf', file, '-C', to], dir);
  } finally { await rm(path.join(dir, file), { force: true }); }
  say(there.length ? `Copia del ${nice(one.fecha)} en ${to}/. No he tocado ${there.join(' ni ')}: compara y pasa tú lo que quieras.` : `Recuperada la copia del ${nice(one.fecha)}.`);
  return to;
}
/** Trae la base de datos como archivo SQL. Nunca escribe en la nube: eso lo decide quien administra (docs/administrar.md, «Copias»). */
export async function recuperarBase(dir, cli, when, { say = console.log } = {}) {
  const one = await choose(dir, cli, 'base', when), file = path.join(dir, WORK, 'recuperar.gz'), to = `${WORK}/base-${nice(one.fecha).replace(/\D/g, '-')}.sql`;
  try { if (!(await cli.get(one.nombre, file))) throw gone(one); await writeFile(path.join(dir, to), gunzipSync(await readFile(file))); } finally { await rm(file, { force: true }); }
  say(`Base de datos del ${nice(one.fecha)} en ${to}. La nube sigue igual. Lleva los correos de la familia: bórralo cuando no lo necesites.\nPara restaurarla: docs/administrar.md, «Copias».`);
  return to;
}

/** El almacén de copias en Cloudflare, con la sesión abierta. */
function bucket(name, config) {
  const run = (...args) => wrangler(args, config);
  return {
    put: (key, file) => run('r2', 'object', 'put', `${name}/${key}`, '--remote', '--file', file, '--content-type', key.endsWith('.json') ? 'application/json' : 'application/gzip'),
    // Solo «no existe» cuenta como que no hay: con cualquier otro fallo se para, para no empezar una lista nueva encima de la buena.
    get: (key, file) => run('r2', 'object', 'get', `${name}/${key}`, '--remote', '--file', file).then(() => true, (e) => { if (/specified key does not exist/i.test(e.message)) return false; throw e; }),
  };
}
/** La base de datos de esta familia, solo para leerla. */
const base = (config) => ({
  query: async (sql) => { const out = await wrangler(['d1', 'execute', TREE, '--remote', '--json', '--command', sql], config); return JSON.parse(out.slice(out.indexOf('[')))[0].results; },
  dump: (file) => wrangler(['d1', 'export', TREE, '--remote', '-y', '--output', file], config),
});
/** Para publicar.mjs y para git: copia si hay dónde y si algo ha cambiado. Un fallo se cuenta, pero no frena lo que se estaba haciendo. */
export async function backup() {
  const tell = (what) => (e) => console.error(`No se ha podido guardar la copia de ${what}. Repite más tarde: npm run copia\n${e.expected ? e.message : e.stack}`);
  try {
    if (!(await exists(CONFIG))) return;
    const c = await readConfig(); if (!c.cloudflare.copias) return;
    const { tree } = await prepare(c), cli = bucket(c.cloudflare.copias, tree);
    await copiar(ROOT, cli, { auto: true }).catch(tell('instancia/')); await copiarBase(ROOT, cli, base(tree), { auto: true }).catch(tell('la base de datos'));
  } catch (e) { tell('seguridad')(e); }
}

async function main([what, ...rest]) {
  if (what === '--auto') return backup();
  const have = await exists(CONFIG), c = have ? await readConfig() : null, config = c ? (await prepare(c)).tree : undefined;
  if (what === 'crear') {
    if (!c) throw stop('Todavía no hay configuración. Créala con: npm run preparar');
    if (c.cloudflare.copias) throw stop(`Ya tienes almacén de copias: ${c.cloudflare.copias}.`);
    await wrangler(['r2', 'bucket', 'create', COPIES], config);
    const raw = JSON.parse(await readFile(CONFIG, 'utf8')); raw.cloudflare = { ...raw.cloudflare, copias: COPIES };
    await writeFile(CONFIG, `${JSON.stringify(raw, null, 2)}\n`);
    return console.log(`Creado ${COPIES}, privado, y apuntado en instancia/config.json. Guarda la primera copia: npm run copia`);
  }
  if (what && !['lista', 'recuperar'].includes(what)) throw stop(`No conozco «${what}». Puede ser: crear, lista o recuperar.`);
  // En un equipo nuevo aún no hay configuración: se busca en el almacén de siempre.
  if (c && !c.cloudflare.copias) throw stop('Aún no hay almacén de copias. Créalo con: npm run copia -- crear');
  const cli = bucket(c?.cloudflare.copias || COPIES, config);
  if (what === 'recuperar') return rest[0] === 'base' ? recuperarBase(ROOT, cli, rest.slice(1).join(' ')) : recuperar(ROOT, cli, rest.join(' '));
  if (what === 'lista') { for (const [kind, title] of [['instancia', 'Tu configuración'], ['base', 'La base de datos']]) { const list = await indexOf(ROOT, cli, kind); console.log(`${title}:\n${list.length ? list.map((x) => `- ${nice(x.fecha)}`).join('\n') : '- ninguna todavía'}`); } return; }
  if (!c) throw stop('Todavía no hay configuración. Créala con: npm run preparar');
  await copiar(ROOT, cli);
  return copiarBase(ROOT, cli, base(config));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); } catch (e) { console.error(e.expected ? e.message : e); process.exitCode = 1; }
}
