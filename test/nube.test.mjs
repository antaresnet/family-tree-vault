import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fakeCloud, OWNER, COUSIN } from './support/nube-falsa.mjs';
import { bajar, sqlFor, subir } from '../scripts/nube.mjs';
import { loadAportes, loadData, saveData } from '../scripts/store.mjs';

const quiet = () => {};
const start = () => ({ meta: { title: "L'Arbre d'Ana", root: 'p-yo' }, people: [{ id: 'p-yo', given: "Ana O'Neill", surname: 'Ruiz', sex: 'F', photo: 'yo.jpg', parents: [{ id: 'p-ma', role: 'mother', status: 'confirmed', docs: ['d-1'] }], notes: 'Secreto; DROP TABLE items; --' }, { id: 'p-ma', given: 'Eva', surname: 'Ruiz', sex: 'F', parents: [] }], unions: [], places: [], documents: [{ id: 'd-1', type: 'carta', title: 'Carta', people: ['p-ma'], file: 'carta.png', transcription: { original: 'Añoranza 👵🏽 '.repeat(9000) } }], stories: [], chapters: [] });

async function setup(t) {
  const cloud = await fakeCloud(), dir = await mkdtemp(path.join(os.tmpdir(), 'nube-'));
  t.after(async () => { cloud.stop(); await rm(dir, { recursive: true, force: true }); });
  await saveData(dir, start()); await mkdir(path.join(dir, 'media')); await writeFile(path.join(dir, 'media/yo.jpg'), 'foto'); await writeFile(path.join(dir, 'media/carta.png'), 'carta');
  const longest = { sql: 0 };
  const cli = { query: async (sql) => cloud.db.prepare(sql).all(), file: async (f) => { const sql = await readFile(f, 'utf8'); for (const l of sql.split(';\n')) longest.sql = Math.max(longest.sql, Buffer.byteLength(l)); cloud.db.exec(`BEGIN;${sql}COMMIT;`); }, put: async (name, f) => { cloud.files.set(name, { bytes: await readFile(f) }); }, get: async (name, f) => { await writeFile(f, cloud.files.get(name).bytes); } };
  return { cloud, dir, cli, longest };
}

test('sube el árbol tal cual, con comillas, emojis y textos larguísimos', async (t) => {
  const { cloud, dir, cli, longest } = await setup(t);
  await subir(dir, cli, quiet);
  const seen = await (await cloud.call('GET', '/api/data', { as: OWNER })).json();
  assert.deepEqual(seen, await loadData(dir)); assert.ok(longest.sql < 100_000, `una consulta mide ${longest.sql}`);
  assert.deepEqual([...cloud.files.keys()].sort(), ['carta.png', 'yo.jpg']);
  assert.ok(!(await readdir(path.join(dir, '.nube'))).includes('subir.sql'), 'no deja el árbol escrito en un archivo suelto');
  const again = sqlFor(await loadData(dir), await loadData(dir), [], 'x');
  assert.ok(!again.some((s) => /items/.test(s)), 'si nada cambió, no reescribe fichas');
});

test('ningún lado pisa los cambios del otro', async (t) => {
  const { cloud, dir, cli } = await setup(t);
  await subir(dir, cli, quiet);
  await cloud.call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ collection: 'people', item: { id: 'p-tia', given: 'Luz', surname: 'Ruiz', sex: 'F', parents: [] } }] } });
  await cloud.call('POST', '/api/aportes', { as: COUSIN, body: { kind: 'error', name: 'Primo', person: 'p-yo', text: 'Falta una tilde' } });
  await assert.rejects(subir(dir, cli, quiet), /ha cambiado/);
  const mine = await loadData(dir); mine.people[1].occupation = 'Maestra'; await saveData(dir, mine);
  await assert.rejects(bajar(dir, cli, { say: quiet }), /no se han subido/);
  assert.equal((await loadData(dir)).people.length, 2);
  await bajar(dir, cli, { force: true, say: quiet });
  assert.equal((await loadData(dir)).people.length, 3); assert.equal((await loadAportes(dir)).length, 1);
  assert.ok((await readdir(path.join(dir, '.history'))).some((f) => f.endsWith('people.json')), 'lo pisado queda copiado');
  const next = await loadData(dir); next.people = next.people.filter((p) => p.id !== 'p-tia'); await saveData(dir, next);
  await subir(dir, cli, quiet);
  assert.equal((await (await cloud.call('GET', '/api/data', { as: OWNER })).json()).people.length, 2);
  assert.equal(cloud.db.prepare("SELECT COUNT(*) AS n FROM log WHERE id = 'p-tia' AND kind = 'quitar' AND before LIKE '%Luz%'").get().n, 1, 'lo quitado queda en el registro de la nube');
  assert.equal(cloud.db.prepare('SELECT COUNT(*) AS n FROM aportes').get().n, 1);
});

test('una nube vacía o un árbol vacío no borran nada', async (t) => {
  const { dir, cli } = await setup(t);
  await assert.rejects(bajar(dir, cli, { force: true, say: quiet }), /vacío/); assert.equal((await loadData(dir)).people.length, 2);
  await subir(dir, cli, quiet); await saveData(dir, { ...start(), people: [] });
  await assert.rejects(subir(dir, cli, quiet), /vacío/);
});
