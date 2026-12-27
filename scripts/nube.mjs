// Lleva el árbol a Cloudflare y lo trae de vuelta.  npm run nube -- subir | bajar
// Nunca pisa trabajo ajeno: si el otro lado cambió desde la última vez, se para y lo dice.
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTIONS, validate } from '../public/lib/model.js';
import { sorted } from '../public/lib/permisos.js';
import { wrangler } from './cloudflare.mjs';
import { prepare, readConfig, stop, TREE } from './instancia.mjs';
import { loadAportes, loadData, saveAportes, saveData } from './store.mjs';

const PIECE = 60_000, WHO = 'copia del ordenador';
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf' };
const text = (v) => `'${String(v).replaceAll("'", "''")}'`;
const exists = (file) => access(file).then(() => true, () => false);
/** Una fila por ficha: con esto se compara un lado con otro sin depender del orden de los campos. */
const rowsOf = (data) => new Map(COLLECTIONS.flatMap((c) => data[c].map((item) => [`${c}/${item.id}`, JSON.stringify(sorted(item))])));
/** De tres en tres: cada archivo es una llamada aparte y en fila se haría eterno. */
async function byThrees(list, work) { for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(work)); }
const print = (data) => createHash('sha256').update(JSON.stringify([sorted(data.meta), [...rowsOf(data)].sort((a, b) => (a[0] < b[0] ? -1 : 1))])).digest('hex');
const mediaOf = (data, aportes) => [...new Set([...data.people.map((p) => p.photo), ...data.documents.flatMap((d) => [d.file, ...(d.pages ?? [])]), ...aportes.flatMap((a) => a.files ?? [])].filter((f) => typeof f === 'string' && /^[\w.-]{1,160}$/.test(f)))];

async function readCloud(cli) {
  const [items, meta, sent] = await Promise.all(['SELECT collection, id, json FROM items ORDER BY n', 'SELECT key, value FROM meta', 'SELECT id, at, email, json, status, closed_at FROM aportes ORDER BY n DESC'].map((sql) => cli.query(sql)));
  const data = { meta: { title: 'Árbol familiar', root: null }, ...Object.fromEntries(COLLECTIONS.map((c) => [c, []])) };
  for (const r of items) data[r.collection]?.push(JSON.parse(r.json));
  for (const { key, value } of meta) if (!key.startsWith('#')) data.meta[key] = JSON.parse(value);
  return { data, version: +(meta.find((m) => m.key === '#version')?.value ?? 0), aportes: sent.map((r) => ({ ...JSON.parse(r.json), id: r.id, at: r.at, email: r.email, status: r.status, ...(r.closed_at && { closed: r.closed_at }) })) };
}
const stateFile = (dir) => path.join(dir, '.nube', 'estado.json');
const readState = async (dir) => JSON.parse(await readFile(stateFile(dir), 'utf8').catch(() => '{}'));
async function writeState(dir, state) { await mkdir(path.dirname(stateFile(dir)), { recursive: true }); await writeFile(stateFile(dir), JSON.stringify(state, null, 2)); }

/** Consultas para que la nube quede como `data`. Un texto SQL no puede pasar de 100 KB: las fichas largas van por trozos. */
export function sqlFor(before, data, aportes, at) {
  const now = rowsOf(before), next = rowsOf(data), out = [], split = (key) => { const i = key.indexOf('/'); return [text(key.slice(0, i)), text(key.slice(i + 1))]; };
  // Lo que se sube desde el ordenador también queda en el registro, en un solo movimiento. Lo muy largo se anota sin copia de lo nuevo.
  const tx = text(`t-pc-${at.replace(/\D/g, '')}`), note = (kind, c, id, json) => out.push(`INSERT INTO log (at, email, role, tx, kind, collection, id, before, after) VALUES (${text(at)}, ${text(WHO)}, 'owner', ${tx}, ${text(kind)}, ${c}, ${id}, (SELECT json FROM items WHERE collection = ${c} AND id = ${id}), ${json && Buffer.byteLength(json) <= PIECE ? text(json) : 'NULL'});`);
  for (const key of now.keys()) if (!next.has(key)) { const [c, id] = split(key); note('quitar', c, id); out.push(`DELETE FROM items WHERE collection = ${c} AND id = ${id};`); }
  const long = (json) => { const parts = []; let rest = [...json]; while (rest.length) { parts.push(rest.slice(0, PIECE / 4).join('')); rest = rest.slice(PIECE / 4); } return parts; };
  const write = (json, first, more) => { const parts = Buffer.byteLength(json) > PIECE ? long(json) : [json]; out.push(first(text(parts[0]))); for (const p of parts.slice(1)) out.push(more(text(p))); };
  for (const c of COLLECTIONS) for (const item of data[c]) {
    const key = `${c}/${item.id}`, id = text(item.id);
    if (now.get(key) === next.get(key)) continue;
    note(now.has(key) ? 'cambiar' : 'crear', text(c), id, JSON.stringify(item));
    write(JSON.stringify(item), (v) => `INSERT INTO items (collection, id, json, at, who) VALUES (${text(c)}, ${id}, ${v}, ${text(at)}, ${text(WHO)}) ON CONFLICT (collection, id) DO UPDATE SET json = excluded.json, at = excluded.at, who = excluded.who;`, (v) => `UPDATE items SET json = json || ${v} WHERE collection = ${text(c)} AND id = ${id};`);
  }
  for (const [k, v] of Object.entries(data.meta)) if (/^\w{1,40}$/.test(k)) out.push(`INSERT INTO meta (key, value) VALUES (${text(k)}, ${text(JSON.stringify(v ?? null))}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`);
  for (const { id, at: when, email = '', status = 'nuevo', closed, ...rest } of [...aportes].reverse()) out.push(`INSERT OR IGNORE INTO aportes (id, at, email, json, status, closed_at) VALUES (${text(id)}, ${text(when)}, ${text(email)}, ${text(JSON.stringify(rest))}, ${text(status)}, ${closed ? text(closed) : 'NULL'});`);
  out.push("INSERT INTO meta (key, value) VALUES ('#version', '1') ON CONFLICT (key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT);");
  return out;
}

export async function subir(dir, cli, say = console.log) {
  const data = await loadData(dir), aportes = await loadAportes(dir), state = await readState(dir), errors = validate(data).filter((f) => f.level === 'error');
  if (!data.people.length) throw stop('El árbol de este ordenador está vacío: no hay nada que subir.');
  if (errors.length) throw stop(`Primero hay que arreglar ${errors.length} errores (npm run check).`);
  const cloud = await readCloud(cli), used = rowsOf(cloud.data).size > 0;
  if (used && cloud.version !== state.version) throw stop('El árbol de la nube ha cambiado desde la última vez. Trae antes esos cambios: npm run nube -- bajar');
  const have = new Set(used ? state.files : []), wanted = mediaOf(data, aportes), missing = [];
  let sent = 0;
  await byThrees(wanted.filter((name) => !have.has(name)), async (name) => {
    const file = path.join(dir, 'media', name);
    if (!(await exists(file))) return missing.push(name);
    say(`Subiendo ${name}…`);
    await cli.put(name, file, TYPES[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream'); have.add(name); sent++;
  });
  // Se vuelve a mirar justo antes de escribir: subir fotos puede llevar minutos.
  if ((await readCloud(cli)).version !== cloud.version) throw stop('Alguien ha cambiado el árbol de la nube mientras se subían las fotos. Trae esos cambios y repite: npm run nube -- bajar');
  const list = sqlFor(cloud.data, data, aportes, new Date().toISOString()), file = path.join(dir, '.nube', 'subir.sql');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${list.join('\n')}\n`);
  try { await cli.file(file); } finally { await rm(file, { force: true }); }
  const after = await readCloud(cli);
  if (print(after.data) !== print(data)) throw stop('La subida no ha quedado igual que el árbol de este ordenador. No sigas: vuelve a ejecutarla o avisa.');
  await writeState(dir, { version: after.version, print: print(data), files: [...have] });
  say(`Subido: ${data.people.length} personas, ${data.documents.length} documentos y ${sent} archivos nuevos.${missing.length ? ` Faltan en data/media: ${missing.join(', ')}.` : ''}`);
}

export async function bajar(dir, cli, { force = false, say = console.log } = {}) {
  const local = await loadData(dir), state = await readState(dir), cloud = await readCloud(cli);
  if (!cloud.data.people.length) throw stop('El árbol de la nube está vacío: no se baja nada, para no borrar el de este ordenador.');
  if (local.people.length && print(local) !== state.print && print(local) !== print(cloud.data) && !force) throw stop('El árbol de este ordenador tiene cambios que no se han subido, y bajar los pisaría. Si aun así quieres el de la nube: npm run nube -- bajar --pisar (lo de aquí queda copiado en data/.history).');
  const seen = new Set(cloud.aportes.map((a) => a.id)), mine = (await loadAportes(dir)).filter((a) => !seen.has(a.id)), aportes = [...cloud.aportes, ...mine], files = mediaOf(cloud.data, aportes);
  await mkdir(path.join(dir, 'media'), { recursive: true });
  let got = 0;
  await byThrees(files, async (name) => { const file = path.join(dir, 'media', name); if (await exists(file)) return; say(`Bajando ${name}…`); await cli.get(name, file); got++; });
  await saveData(dir, cloud.data); await saveAportes(dir, aportes);
  await writeState(dir, { version: cloud.version, print: print(cloud.data), files });
  say(`Bajado: ${cloud.data.people.length} personas, ${cloud.data.documents.length} documentos, ${cloud.aportes.length} aportes y ${got} archivos nuevos.`);
}

/** La base de datos y el almacén de esta familia. */
async function cloud() {
  const { tree } = await prepare(await readConfig()), run = (...args) => wrangler(args, tree);
  return {
    query: async (sql) => { const out = await run('d1', 'execute', TREE, '--remote', '--json', '--command', sql); return JSON.parse(out.slice(out.indexOf('[')))[0].results; },
    file: async (file) => { await run('d1', 'execute', TREE, '--remote', '--yes', '--file', file); },
    put: async (name, file, type) => { await run('r2', 'object', 'put', `${TREE}/${name}`, '--remote', '--file', file, '--content-type', type); },
    get: async (name, file) => { await run('r2', 'object', 'get', `${TREE}/${name}`, '--remote', '--file', file); },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, ...rest] = process.argv.slice(2), at = rest.indexOf('--data'), dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', at >= 0 ? rest[at + 1] : 'data');
  try {
    if (what === 'subir') await subir(dir, await cloud());
    else if (what === 'bajar') await bajar(dir, await cloud(), { force: rest.includes('--pisar') });
    else { console.log('Uso: npm run nube -- subir   (de este ordenador a Cloudflare)\n     npm run nube -- bajar   (de Cloudflare a este ordenador)'); process.exitCode = 1; }
  } catch (e) { console.error(e.expected ? e.message : e); process.exitCode = 1; }
}
