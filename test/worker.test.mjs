import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeCloud, OWNER, COUSIN, TEAM, AUD } from './support/nube-falsa.mjs';

const withCloud = (run) => async () => { const cloud = await fakeCloud(); try { await run(cloud); } finally { cloud.stop(); } };
const seed = (cloud) => cloud.call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ meta: { title: 'Prueba', root: 'p-1' } }, { collection: 'people', item: { id: 'p-1', given: 'Ana', sex: 'F', living: true, parents: [], notes: 'pista privada' } }, { collection: 'people', item: { id: 'p-2', given: 'Luisa', sex: 'F', parents: [] } }] } });

test('nube: sin un pase válido no se entrega nada, ni siquiera la página', withCloud(async ({ call, pass, env }) => {
  const now = Math.floor(Date.now() / 1000), good = await pass(COUSIN), [head, body, sign] = good.split('.');
  const forged = Buffer.from(JSON.stringify({ iss: TEAM, aud: [AUD], email: OWNER, exp: now + 3600 })).toString('base64url');
  const bad = { 'sin pase': undefined, basura: 'x.y.z', 'otro contenido con la misma firma': `${head}.${forged}.${sign}`, 'sin firma (alg none)': `${Buffer.from('{"alg":"none","kid":"clave-1"}').toString('base64url')}.${body}.`, caducado: await pass(COUSIN, { exp: now - 5 }), 'de otra aplicación': await pass(COUSIN, { aud: ['otra'] }), 'de otro equipo': await pass(COUSIN, { iss: 'https://otro.cloudflareaccess.com' }), 'clave desconocida': await pass(COUSIN, {}, { kid: 'clave-9' }), 'sin correo': await pass(undefined) };
  for (const [why, token] of Object.entries(bad)) for (const url of ['/', '/app.js', '/api/data', '/api/me', '/media/x.jpg']) assert.equal((await call('GET', url, { token })).status, 403, `${why} en ${url}`);
  for (const key of ['TEAM_DOMAIN', 'POLICY_AUD', 'OWNERS']) { const old = env[key]; env[key] = ''; assert.equal((await call('GET', '/', { token: good })).status, 503, `sin ${key}`); env[key] = old; }
  assert.equal((await call('GET', '/', { token: good })).status, 200);
}));

test('nube: la familia no ve lo privado, no borra y nadie escribe desde otra web', withCloud(async (cloud) => {
  const { call } = cloud;
  assert.equal((await seed(cloud)).status, 200);
  assert.equal((await (await call('GET', '/api/me', { as: COUSIN })).json()).role, 'family');
  assert.equal((await (await call('GET', '/api/me', { as: OWNER.toUpperCase() })).json()).role, 'owner');
  const seen = await (await call('GET', '/api/data', { as: COUSIN })).json(), mine = await (await call('GET', '/api/data', { as: OWNER })).json();
  assert.equal(seen.people.length, 2); assert.equal(seen.people[0].notes, undefined); assert.equal(mine.people[0].notes, 'pista privada'); assert.equal(seen.meta.root, 'p-1'); assert.equal(seen.meta['#version'], undefined);
  const change = { ops: [{ collection: 'people', remove: 'p-1' }] };
  assert.equal((await call('POST', '/api/mutate', { as: COUSIN, body: change })).status, 403);
  assert.equal((await call('POST', '/api/mutate', { as: OWNER, body: change, headers: { origin: 'https://malo.example' } })).status, 403);
  assert.equal((await call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ collection: 'sqlite_master', item: { id: 'x' } }] } })).status, 400);
  assert.equal((await call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ collection: 'people', item: { id: "x'; DROP TABLE items" } }] } })).status, 400);
  assert.equal((await (await call('GET', '/api/data', { as: OWNER })).json()).people.length, 2);
}));

test('nube: guarda, reemplaza sin cambiar el orden, borra y deja la versión anterior', withCloud(async (cloud) => {
  const { call, db } = cloud;
  await seed(cloud);
  const before = (await (await call('GET', '/api/version', { as: OWNER })).json()).version;
  const out = await (await call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ collection: 'people', item: { id: 'p-1', given: 'Ana «María» \'O\' \\ 🌳' } }, { collection: 'people', item: { id: 'p-3', given: 'Eva' } }, { collection: 'people', remove: 'p-2' }] } })).json();
  assert.deepEqual(out.people.map((p) => p.given), ['Ana «María» \'O\' \\ 🌳', 'Eva']);
  assert.deepEqual(db.prepare("SELECT id, kind, email FROM log WHERE kind IN ('crear', 'cambiar', 'quitar') ORDER BY n DESC LIMIT 3").all().map((r) => [r.id, r.kind, r.email]).reverse(), [['p-1', 'cambiar', OWNER], ['p-3', 'crear', OWNER], ['p-2', 'quitar', OWNER]]);
  assert.equal((await (await call('GET', '/api/version', { as: OWNER })).json()).version, before + 1);
  // Un guardado muy grande va en trozos y llega entero.
  const many = Array.from({ length: 900 }, (_, i) => ({ collection: 'stories', item: { id: `s-${i}`, title: `Historia ${i}`, body: 'ñ'.repeat(4000) } }));
  assert.equal((await (await call('POST', '/api/mutate', { as: OWNER, body: { ops: many } })).json()).stories.length, 900);
}));

test('nube: un aporte espera revisión y al aceptarlo entra todo junto', withCloud(async (cloud) => {
  const { call } = cloud;
  await seed(cloud);
  assert.equal((await call('POST', '/api/aportes', { as: COUSIN, body: { kind: 'datos', person: 'p-2', name: 'Primo' } })).status, 400);
  const got = await (await call('POST', '/api/aportes', { as: COUSIN, body: { kind: 'datos', person: 'p-2', facts: { birthDate: '~1930' }, name: 'Primo', status: 'aceptado', email: 'falso@example.com' } })).json();
  assert.equal(got.status, 'nuevo');
  await call('POST', '/api/aportes', { as: OWNER, body: { kind: 'historia', text: 'Algo', name: 'Dueña' } });
  const theirs = await (await call('GET', '/api/aportes', { as: COUSIN })).json(), all = await (await call('GET', '/api/aportes', { as: OWNER })).json();
  assert.equal(theirs.length, 1); assert.equal(theirs[0].email, COUSIN); assert.equal(all.length, 2);
  assert.equal((await (await call('GET', '/api/version', { as: OWNER })).json()).waiting, 2); assert.equal((await (await call('GET', '/api/version', { as: COUSIN })).json()).waiting, 0);
  const ops = [{ collection: 'people', item: { id: 'p-2', given: 'Luisa', birth: { date: '~1930' } } }];
  assert.equal((await call('POST', `/api/aportes/${got.id}`, { as: 'otro@example.com', body: { status: 'aceptado', ops } })).status, 403, 'nadie acepta lo que contó otra persona');
  assert.equal((await call('POST', `/api/aportes/${got.id}`, { as: COUSIN, body: { status: 'descartado' } })).status, 403);
  // Si algo falla, ni cambia el árbol ni se da por aceptado.
  assert.equal((await call('POST', `/api/aportes/${got.id}`, { as: OWNER, body: { status: 'aceptado', ops: [...ops, { collection: 'nada', item: { id: 'x' } }] } })).status, 400);
  assert.equal((await (await call('GET', '/api/data', { as: OWNER })).json()).people[1].birth, undefined);
  assert.equal((await (await call('POST', `/api/aportes/${got.id}`, { as: OWNER, body: { status: 'aceptado', ops } })).json()).people[1].birth.date, '~1930');
  assert.equal((await call('POST', `/api/aportes/${got.id}`, { as: OWNER, body: { status: 'aceptado', ops } })).status, 409);
}));

test('nube: fotos privadas, sin pisarse y solo de tipos seguros', withCloud(async ({ call, files }) => {
  const send = (name, as = COUSIN) => call('POST', '/api/media', { as, body: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), headers: { 'x-filename': encodeURIComponent(name) } });
  const a = (await (await send('Abuela Ñusta.JPG')).json()).file, b = (await (await send('Abuela Ñusta.JPG')).json()).file;
  assert.match(a, /^abuela-nusta-[0-9a-f]{8}\.jpg$/); assert.notEqual(a, b); assert.equal(files.size, 2);
  for (const name of ['x.html', 'x.svg', 'x', 'x.constructor']) assert.equal((await send(name)).status, 415, name);
  const back = await call('GET', `/media/${a}`, { as: COUSIN });
  assert.equal(back.status, 200); assert.equal(back.headers.get('content-type'), 'image/jpeg'); assert.match(back.headers.get('content-security-policy'), /sandbox/); assert.match(back.headers.get('cache-control'), /private/);
  assert.equal((await call('GET', `/media/${a}`)).status, 403);
  assert.equal((await call('GET', '/media/..%2findex.html', { as: COUSIN })).status, 404);
}));
