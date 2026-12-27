// La copia de instancia/: se guarda solo si algo cambia, se comprueba y al recuperarla no pisa nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { copiar, copiarBase, indexOf, nice, recuperar, recuperarBase } from '../scripts/copia.mjs';

/** Un almacén de mentira. `spoil` estropea lo que llega; `down` simula que Cloudflare no contesta. */
function store() {
  const kept = new Map(), s = { kept, spoil: false, down: false, asked: 0 };
  s.put = async (key, file) => { s.asked++; const b = await readFile(file); kept.set(key, s.spoil && key.endsWith('.tgz') ? b.subarray(1) : b); };
  s.get = async (key, file) => { s.asked++; if (s.down) throw new Error('caído'); if (!kept.has(key)) return false; await writeFile(file, kept.get(key)); return true; };
  return s;
}
const quiet = () => {}, day = (n) => `2027-01-0${n}T10:00:00.000Z`;
const inFolder = (run) => async () => { const dir = await mkdtemp(path.join(os.tmpdir(), 'copia ñ-')); try { await mkdir(path.join(dir, 'instancia', 'portada'), { recursive: true }); await writeFile(path.join(dir, 'instancia', 'config.json'), '{"uno":1}'); await writeFile(path.join(dir, 'instancia', 'portada', 'compartir.jpg'), Buffer.from([255, 216, 0, 1])); await writeFile(path.join(dir, 'CLAUDE.local.md'), 'lo mío'); await writeFile(path.join(dir, 'otro.txt'), 'no va'); await run(dir, store()); } finally { await rm(dir, { recursive: true, force: true }); } };

test('copia: solo si algo ha cambiado, y las anteriores se quedan', inFolder(async (dir, cli) => {
  assert.equal((await copiar(dir, cli, { say: quiet, at: day(1) })).nombre, 'instancia/2027-01-01T10-00-00-000Z.tgz');
  const asked = cli.asked; assert.equal(await copiar(dir, cli, { auto: true, say: assert.fail, at: day(2) }), null); assert.equal(cli.asked, asked, 'sin cambios ni pregunta a Cloudflare');
  await rm(path.join(dir, '.salida'), { recursive: true }); assert.equal(await copiar(dir, cli, { say: quiet, at: day(2) }), null, 'aunque se borre .salida');
  await writeFile(path.join(dir, 'instancia', 'config.json'), '{"uno":2}'); assert.ok(await copiar(dir, cli, { auto: true, say: quiet, at: day(3) }));
  assert.deepEqual((await indexOf(dir, cli)).map((c) => c.fecha), [day(3), day(1)]); assert.equal(cli.kept.size, 3); assert.deepEqual(await readdir(path.join(dir, '.salida')), ['copia.txt']);
}));
test('copia: en un equipo nuevo vuelve a su sitio, entera', inFolder(async (dir, cli) => {
  await copiar(dir, cli, { say: quiet, at: day(1) }); const next = await mkdtemp(path.join(os.tmpdir(), 'nuevo-'));
  try {
    assert.equal(await recuperar(next, cli, '', { say: quiet }), '.');
    assert.equal(await readFile(path.join(next, 'instancia/config.json'), 'utf8'), '{"uno":1}'); assert.deepEqual([...(await readFile(path.join(next, 'instancia/portada/compartir.jpg')))], [255, 216, 0, 1]); assert.equal(await readFile(path.join(next, 'CLAUDE.local.md'), 'utf8'), 'lo mío');
    assert.deepEqual((await readdir(next)).sort(), ['.salida', 'CLAUDE.local.md', 'instancia']);
  } finally { await rm(next, { recursive: true, force: true }); }
}));
test('copia: si ya hay algo, lo recuperado va aparte; y se puede pedir una fecha', inFolder(async (dir, cli) => {
  await copiar(dir, cli, { say: quiet, at: day(1) }); await writeFile(path.join(dir, 'instancia', 'config.json'), '{"uno":2}'); await copiar(dir, cli, { say: quiet, at: day(2) });
  const to = await recuperar(dir, cli, nice(day(1)), { say: quiet });
  assert.match(to, /^\.salida\/recuperada-202\d-\d\d-\d\d-\d\d-\d\d$/); assert.equal(await readFile(path.join(dir, to, 'instancia/config.json'), 'utf8'), '{"uno":1}'); assert.equal(await readFile(path.join(dir, 'instancia/config.json'), 'utf8'), '{"uno":2}', 'lo de ahora sigue igual');
  await assert.rejects(recuperar(dir, cli, '2020', { say: quiet }), /No hay ninguna copia de/);
}));
test('copia: lo que llega mal no cuenta como copia, y un corte no borra la lista', inFolder(async (dir, cli) => {
  cli.spoil = true; await assert.rejects(copiar(dir, cli, { say: quiet, at: day(1) }), /no ha llegado entera/); assert.deepEqual(await indexOf(dir, cli), []);
  cli.spoil = false; await copiar(dir, cli, { auto: true, say: quiet, at: day(2) }); await writeFile(path.join(dir, 'instancia', 'config.json'), '{"uno":3}');
  cli.down = true; await assert.rejects(copiar(dir, cli, { say: quiet, at: day(3) }), /caído/); cli.down = false; assert.equal((await indexOf(dir, cli)).length, 1);
  await rm(path.join(dir, 'instancia'), { recursive: true }); await assert.rejects(copiar(dir, cli, { say: quiet }), /falta la carpeta/);
}));

/* ---------- la base de datos ---------- */
/** La base de datos de verdad (worker/schema.sql) y una exportación como la de Cloudflare: tablas, filas y, al final, índices y disparadores. */
async function database() {
  const db = new DatabaseSync(':memory:'), d = { db, dumps: 0, cut: false };
  db.exec(await readFile(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  db.exec("INSERT INTO items (collection, id, json, at, who) VALUES ('people', 'p-1', '{\"given\":\"Ana\"}', '', ''); INSERT INTO members (email, first_at, last_at) VALUES ('primo@example.com', '', ''); INSERT INTO meta VALUES ('#version', '3'), ('#vigia', '{}')");
  const note = (kind) => db.exec(`INSERT INTO log (at, email, role, tx, kind) VALUES ('2027', 'duena@example.com', 'owner', 't', '${kind}')`); note('crear');
  const literal = (v) => (v === null ? 'NULL' : typeof v === 'number' ? v : `'${v.replaceAll("'", "''")}'`);
  d.query = async (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  d.dump = async (file) => {
    d.dumps++; const made = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite%'").all(), out = [];
    for (const t of made.filter((x) => x.type === 'table')) { out.push(`${t.sql};`); if (!(d.cut && t.name === 'log')) for (const row of db.prepare(`SELECT * FROM ${t.name}`).all()) out.push(`INSERT INTO ${t.name} (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(literal).join(', ')});`); }
    await writeFile(file, [...out, ...made.filter((x) => x.type !== 'table').map((x) => `${x.sql};`)].join('\n'));
  };
  return { ...d, note, set cut(v) { d.cut = v; }, get dumps() { return d.dumps; } };
}
test('copia: la base de datos entera, solo cuando pasa algo, y se puede restaurar', inFolder(async (dir, cli) => {
  const live = await database();
  assert.equal((await copiarBase(dir, cli, live, { say: quiet, at: day(1) })).nombre, 'base/2027-01-01T10-00-00-000Z.sql.gz');
  live.db.exec("UPDATE meta SET value = '{\"at\":1}' WHERE key = '#vigia'"); assert.equal(await copiarBase(dir, cli, live, { auto: true, say: assert.fail, at: day(2) }), null, 'las rondas del vigía no cuentan'); assert.equal(live.dumps, 1);
  live.note('permiso'); assert.ok(await copiarBase(dir, cli, live, { auto: true, say: quiet, at: day(3) })); assert.equal((await indexOf(dir, cli, 'base')).length, 2); assert.deepEqual(await indexOf(dir, cli), [], 'cada copia tiene su lista');
  assert.deepEqual(await readdir(path.join(dir, '.salida')), [], 'no queda en el disco nada con correos');
  const back = new DatabaseSync(':memory:'); back.exec(await readFile(path.join(dir, await recuperarBase(dir, cli, '', { say: quiet })), 'utf8'));
  assert.equal(back.prepare('SELECT COUNT(*) AS n FROM log').get().n, 2); assert.equal(back.prepare('SELECT email FROM members').get().email, 'primo@example.com');
  assert.throws(() => back.exec('DELETE FROM log'), /no se puede borrar/, 'el registro restaurado sigue protegido');
  assert.match(await recuperarBase(dir, cli, nice(day(1)), { say: quiet }), /^\.salida\/base-20[\d-]+\.sql$/);
}));
test('copia: una exportación a medias no se guarda', inFolder(async (dir, cli) => {
  const live = await database(); live.cut = true;
  await assert.rejects(copiarBase(dir, cli, live, { say: quiet, at: day(1) }), /no se puede restaurar .*«log»/); assert.equal(cli.kept.size, 0); assert.deepEqual(await readdir(path.join(dir, '.salida')), []);
}));
