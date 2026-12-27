import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.mjs';

async function withApp(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arbol-'));
  await mkdir(path.join(dir, 'media'));
  const app = createApp({ dataDir: dir });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const port = app.address().port;
  const call = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { host: `localhost:${port}`, ...headers } }, async (res) => {
      const chunks = []; for await (const c of res) chunks.push(c);
      resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() });
    });
    req.on('error', reject); req.end(body);
  });
  const mutate = (ops) => call('POST', '/api/mutate', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) });
  try { await run({ dir, call, mutate }); } finally { app.closeLive(); app.closeAllConnections(); await new Promise((r) => app.close(r)); await rm(dir, { recursive: true, force: true }); }
}

test('guarda, actualiza, borra y deja copia de lo anterior', () => withApp(async ({ dir, call, mutate }) => {
  assert.equal((await mutate([{ collection: 'people', item: { id: 'p-1', given: 'Ana' } }, { meta: { root: 'p-1' } }])).status, 200);
  await mutate([{ collection: 'people', item: { id: 'p-1', given: 'Ana María' } }]);
  const data = JSON.parse((await call('GET', '/api/data')).text);
  assert.equal(data.people[0].given, 'Ana María');
  assert.equal(data.meta.root, 'p-1');
  const copies = (await readdir(path.join(dir, '.history'))).filter((f) => f.endsWith('people.json'));
  assert.equal(copies.length, 1);
  assert.match(await readFile(path.join(dir, '.history', copies[0]), 'utf8'), /"Ana"/);
  await mutate([{ collection: 'people', remove: 'p-1' }]);
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'people.json'), 'utf8')), []);
}));

test('guardados simultáneos no se pisan', () => withApp(async ({ call, mutate }) => {
  await Promise.all(Array.from({ length: 25 }, (_, i) => mutate([{ collection: 'people', item: { id: `p-${i}` } }])));
  assert.equal(JSON.parse((await call('GET', '/api/data')).text).people.length, 25);
}));

test('rechaza otras webs, rutas fuera de la carpeta y archivos no permitidos', () => withApp(async ({ dir, call, mutate }) => {
  await writeFile(path.join(dir, 'secreto.json'), '{"x":1}');
  assert.equal((await call('GET', '/api/data', { headers: { host: 'malo.example' } })).status, 403);
  assert.equal((await call('POST', '/api/mutate', { headers: { origin: 'https://malo.example', 'content-type': 'application/json' }, body: '{}' })).status, 403);
  for (const url of ['/media/..%2fsecreto.json', '/media/..%5csecreto.json', '/..%2fpackage.json', '/media/%00.png']) assert.ok((await call('GET', url)).status >= 400, url);
  assert.equal((await call('POST', '/api/media', { headers: { 'x-filename': 'x.html' }, body: '<script>' })).status, 415);
  assert.equal((await call('POST', '/api/media', { headers: { 'x-filename': 'x.svg' }, body: '<svg/>' })).status, 415);
  assert.equal((await call('POST', '/api/media', { headers: { 'x-filename': 'x.png' }, body: '<script>alert(1)</script>' })).status, 415, 'dice que es una foto y no lo es');
  assert.equal((await mutate([{ collection: '__proto__', item: { id: 'x' } }])).status, 400);
  assert.equal((await mutate([{ collection: 'people', item: { id: '../x' } }])).status, 400);
}));

test('sube imágenes sin sobrescribir las que ya existen', () => withApp(async ({ dir, call }) => {
  const send = () => call('POST', '/api/media', { headers: { 'x-filename': encodeURIComponent('Partida de Ñusta.PNG') }, body: Buffer.from('\x89PNG\r\n\x1a\ndatos', 'latin1') });
  assert.equal(JSON.parse((await send()).text).file, 'partida-de-nusta.png');
  assert.equal(JSON.parse((await send()).text).file, 'partida-de-nusta-2.png');
  assert.equal((await readdir(path.join(dir, 'media'))).length, 2);
  assert.match((await call('GET', '/media/partida-de-nusta.png')).headers['content-security-policy'], /sandbox/);
}));

test('los aportes de la familia esperan aparte y solo entran al aceptarlos', () => withApp(async ({ dir, call, mutate }) => {
  const send = (url, body) => call('POST', url, { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.deepEqual(JSON.parse((await call('GET', '/api/me')).text), { role: 'owner', level: 'editar', cloud: false });
  assert.equal((await call('GET', '/aportar')).status, 200);
  await mutate([{ collection: 'people', item: { id: 'p-1', given: 'Ana', sex: 'F', parents: [] } }, { meta: { root: 'p-1' } }]);
  const made = await send('/api/aportes', { kind: 'datos', name: 'Eva', person: 'p-1', facts: { birthDate: '1950' }, source: 'vivido', colado: '<script>' });
  assert.equal(made.status, 201);
  const item = JSON.parse(made.text);
  assert.equal(item.status, 'nuevo'); assert.ok(!('colado' in item));
  assert.equal(JSON.parse((await call('GET', '/api/data')).text).people[0].birth, undefined, 'enviar no cambia el árbol');
  assert.equal((await send('/api/aportes', { kind: 'nada' })).status, 400);
  assert.equal((await send('/api/aportes', { kind: 'datos', name: 'Eva', person: 'p-1', facts: { birthDate: 'ayer' } })).status, 400);
  const taken = await send(`/api/aportes/${item.id}`, { status: 'aceptado', ops: [{ collection: 'people', item: { id: 'p-1', given: 'Ana', sex: 'F', parents: [], birth: { date: '1950' } } }] });
  assert.equal(taken.status, 200);
  assert.equal(JSON.parse((await call('GET', '/api/data')).text).people[0].birth.date, '1950');
  assert.equal(JSON.parse(await readFile(path.join(dir, 'aportes.json'), 'utf8'))[0].status, 'aceptado');
}));
