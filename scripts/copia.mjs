// Copia de seguridad de lo que solo existe en este equipo: `instancia/` y `CLAUDE.local.md`. Va a un almacén privado de R2, distinto del de las fotos: el sitio no llega a él.
//   npm run copia                       guarda una copia si algo ha cambiado desde la última
//   npm run copia -- lista              las copias que hay
//   npm run copia -- recuperar [fecha]  trae la última, o la de esa fecha, sin pisar nada
//   npm run copia -- crear              crea el almacén, una sola vez, y lo apunta en la configuración
// Se ejecuta sola al publicar y antes de cada `git push` (.githooks/pre-push). Nunca borra una copia anterior.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { wrangler } from './cloudflare.mjs';
import { CONFIG, prepare, readConfig, ROOT, stop, TREE } from './instancia.mjs';

/** Lo que se copia. El árbol y las fotos no: su sitio es la nube (`npm run nube`). */
const WHAT = ['instancia', 'CLAUDE.local.md'];
const COPIES = `${TREE}-copias`, INDEX = 'instancia/indice.json', WORK = '.salida';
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

/** Guarda una copia si hace falta. Con `auto`, calla cuando no hay nada nuevo. `cli`: { put(nombre, archivo), get(nombre, archivo) → false si no existe }. */
export async function copiar(dir, cli, { auto = false, say = console.log, at = new Date().toISOString() } = {}) {
  const names = await present(dir), work = (name) => path.join(dir, WORK, name);
  if (!names.includes('instancia')) throw stop('No hay nada que copiar: falta la carpeta instancia/.');
  await mkdir(path.join(dir, WORK), { recursive: true });
  const now = await mark(dir, names), last = await readFile(work('copia.txt'), 'utf8').catch(() => '');
  if (auto && last === now) return null;
  const list = await indexOf(dir, cli);
  if (list[0]?.huella === now) { await writeFile(work('copia.txt'), now); if (!auto) say(`La copia ya está al día (${nice(list[0].fecha)}). No ha cambiado nada desde entonces.`); return null; }
  const entry = { nombre: `instancia/${at.replace(/[:.]/g, '-')}.tgz`, fecha: at, huella: now };
  await tar(['-czf', `${WORK}/copia.tgz`, ...names], dir);
  try {
    await cli.put(entry.nombre, work('copia.tgz'));
    // Una copia que no se puede leer no es una copia: se vuelve a traer y se compara antes de darla por buena.
    if (!(await cli.get(entry.nombre, work('vuelta.tgz'))) || sha(await readFile(work('vuelta.tgz'))) !== sha(await readFile(work('copia.tgz')))) throw stop('La copia no ha llegado entera. Repite: npm run copia');
    await writeFile(work('indice.json'), JSON.stringify([entry, ...list], null, 2));
    await cli.put(INDEX, work('indice.json'));
  } finally { for (const name of ['copia.tgz', 'vuelta.tgz', 'indice.json']) await rm(work(name), { force: true }); }
  await writeFile(work('copia.txt'), now);
  say(`Copia guardada y comprobada: ${names.join(' y ')}. Hay ${list.length + 1}.`);
  return entry;
}
/** Las copias que hay, de la más nueva a la más vieja. */
export async function indexOf(dir, cli) {
  const file = path.join(dir, WORK, 'indice.json');
  await mkdir(path.dirname(file), { recursive: true });
  try { return (await cli.get(INDEX, file)) ? JSON.parse(await readFile(file, 'utf8')) : []; } finally { await rm(file, { force: true }); }
}
/** Trae una copia. En un equipo nuevo la deja en su sitio; si ya hay algo, en una carpeta aparte. */
export async function recuperar(dir, cli, when, { say = console.log } = {}) {
  const list = await indexOf(dir, cli), one = when ? list.find((c) => nice(c.fecha).startsWith(when)) : list[0];
  if (!one) throw stop(when ? `No hay ninguna copia de «${when}». Mira las que hay: npm run copia -- lista` : 'Todavía no hay ninguna copia.');
  const there = await present(dir), to = there.length ? `${WORK}/recuperada-${nice(one.fecha).replace(/\D/g, '-')}` : '.', file = `${WORK}/recuperar.tgz`;
  try {
    if (!(await cli.get(one.nombre, path.join(dir, file)))) throw stop(`La copia ${one.nombre} está en la lista, pero no en el almacén.`);
    await mkdir(path.join(dir, to), { recursive: true }); await tar(['-xzf', file, '-C', to], dir);
  } finally { await rm(path.join(dir, file), { force: true }); }
  say(there.length ? `Copia del ${nice(one.fecha)} en ${to}/. No he tocado ${there.join(' ni ')}: compara y pasa tú lo que quieras.` : `Recuperada la copia del ${nice(one.fecha)}.`);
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
/** Para publicar.mjs y para git: copia si hay dónde y si algo ha cambiado. Un fallo se cuenta, pero no frena lo que se estaba haciendo. */
export async function backup() {
  try {
    if (!(await exists(CONFIG))) return;
    const c = await readConfig();
    if (c.cloudflare.copias) await copiar(ROOT, bucket(c.cloudflare.copias, (await prepare(c)).tree), { auto: true });
  } catch (e) { console.error(`No se ha podido guardar la copia de instancia/. Repite más tarde: npm run copia\n${e.expected ? e.message : e.stack}`); }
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
  if (what === 'recuperar') return recuperar(ROOT, cli, rest.join(' '));
  if (what === 'lista') { const list = await indexOf(ROOT, cli); return console.log(list.length ? list.map((x) => `- ${nice(x.fecha)}`).join('\n') : 'Todavía no hay ninguna copia.'); }
  return copiar(ROOT, cli);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); } catch (e) { console.error(e.expected ? e.message : e); process.exitCode = 1; }
}
