// La copia de instancia/: se guarda solo si algo cambia, se comprueba y al recuperarla no pisa nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { copiar, indexOf, nice, recuperar } from '../scripts/copia.mjs';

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
