import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeCloud, OWNER, COUSIN, AUNT } from './support/nube-falsa.mjs';

const NEW = 'nueva@example.com';
async function withHouse(run, options) {
  const cloud = await fakeCloud(options), { call } = cloud;
  try {
    await call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ meta: { title: 'Prueba', root: 'p-1' } }, { collection: 'people', item: { id: 'p-1', given: 'Ana', sex: 'F', living: true, parents: [] } }] } });
    await run({ ...cloud, get: async (as, url) => { const r = await call('GET', url, { as }); return { status: r.status, ...(await r.json()) }; }, invite: async (as, body) => { const r = await call('POST', '/api/invitados', { as, body }); return { status: r.status, ...(await r.json()) }; } });
  } finally { cloud.stop(); }
}

test('invitar: sin invitación no se ve ni se cambia nada, aunque Cloudflare abra la puerta', () => withHouse(async ({ call, get, files }) => {
  files.set('foto.jpg', { bytes: Buffer.from('x') });
  for (const url of ['/api/me', '/api/data', '/api/version', '/api/aportes', '/api/invitados', '/media/foto.jpg']) assert.equal((await call('GET', url, { as: NEW })).status, 403, url);
  for (const url of ['/api/mutate', '/api/soy', '/api/aportes', '/api/media', '/api/invitados', '/api/error']) assert.equal((await call('POST', url, { as: NEW, body: { person: 'p-1', email: NEW } })).status, 403, url);
  assert.match((await get(NEW, '/api/me')).error, /por invitación.*contacto@example\.com/);
  assert.equal((await get(OWNER, '/api/invitados')).guests.some((g) => g.email === NEW), false, 'intentarlo no invita');
}));

test('invitar: solo quien administra, y abre la puerta solo a ese correo', () => withHouse(async ({ get, invite, door }) => {
  for (const who of [COUSIN, AUNT]) { assert.equal((await invite(who, { email: NEW })).status, 403); assert.equal((await invite(who, { remove: AUNT })).status, 403); assert.equal((await get(who, '/api/invitados')).status, 403); }
  door.rule.require = [{ geo: { country_code: 'VE' } }]; door.rule.include.push({ group: { id: 'g-1' } });
  const out = await invite(OWNER, { email: `  ${NEW.toUpperCase()} `, person: 'p-1', level: 'revisar' });
  assert.equal(out.status, 200); assert.equal(out.state, 'lista');
  assert.deepEqual(out.guests.find((g) => g.email === NEW), { email: NEW, person: 'p-1', level: 'revisar', first: '', last: '', changes: 0, role: 'family', open: true });
  // Lo demás de la regla queda como estaba y no se manda lo que Cloudflare pone por su cuenta.
  assert.deepEqual(door.rule.include, [{ email: { email: COUSIN } }, { email: { email: AUNT } }, { group: { id: 'g-1' } }, { email: { email: NEW } }]); assert.deepEqual(door.sent.require, [{ geo: { country_code: 'VE' } }]);
  assert.equal(door.sent.name, 'Familia'); for (const k of ['id', 'app_count', 'created_at', 'reusable']) assert.equal(k in door.sent, false, k);
  const me = await get(NEW, '/api/me'); assert.equal(me.person, 'p-1'); assert.equal(me.level, 'revisar'); assert.equal(me.role, 'family');
  const row = (await get(OWNER, '/api/invitados')).guests.find((g) => g.email === NEW); assert.ok(row.first && row.last, 'ya consta que ha entrado');
  // Repetir no cambia nada ni vuelve a escribir en la puerta.
  const puts = door.asked.filter((m) => m === 'PUT').length; assert.equal((await invite(OWNER, { email: NEW, level: 'editar' })).guests.find((g) => g.email === NEW).level, 'revisar'); assert.equal(door.asked.filter((m) => m === 'PUT').length, puts);
  assert.deepEqual((await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'invitar').map((r) => [r.email, r.id, r.after]), [[OWNER, NEW, 'revisar']]);
}));

test('invitar: correos y datos que no valen', () => withHouse(async ({ invite, door, db }) => {
  const before = JSON.stringify(door.rule), rows = db.prepare('SELECT COUNT(*) AS n FROM members').get().n;
  for (const email of ['', 'sin-arroba', 'a@b', 'a b@c.example', '@example.com', '*@example.com, x@y.example', '<x>@example.com', `${'a'.repeat(300)}@example.com`, OWNER, 'otra@example.com', null, 5, { a: 1 }]) assert.equal((await invite(OWNER, { email })).status, 400, JSON.stringify(email));
  assert.equal((await invite(OWNER, { email: NEW, level: 'jefa' })).status, 400); assert.equal((await invite(OWNER, { email: NEW, level: 'fuera' })).status, 400); assert.equal((await invite(OWNER, { email: NEW, person: 'nadie' })).status, 404); assert.equal((await invite(OWNER, { remove: NEW })).status, 404);
  assert.equal(JSON.stringify(door.rule), before); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, rows);
}));

test('invitar: quitar el acceso cierra las dos barreras y se puede devolver', () => withHouse(async ({ get, invite, call, door }) => {
  assert.equal((await get(AUNT, '/api/me')).status, 200);
  const out = await invite(OWNER, { remove: AUNT });
  assert.equal(out.guests.find((g) => g.email === AUNT).level, 'fuera'); assert.deepEqual(door.rule.include, [{ email: { email: COUSIN } }]); assert.equal((await get(AUNT, '/api/data')).status, 403);
  await invite(OWNER, { remove: COUSIN }); assert.deepEqual(door.rule.include, [{ email: { email: OWNER } }], 'la regla nunca queda vacía');
  await invite(OWNER, { email: AUNT }); assert.equal((await get(AUNT, '/api/me')).status, 200); assert.ok(door.rule.include.some((r) => r.email.email === AUNT));
  // Al cambiar el permiso pasa lo mismo.
  await call('POST', '/api/familia', { as: OWNER, body: { email: AUNT, level: 'fuera' } }); assert.equal(door.rule.include.some((r) => r.email.email === AUNT), false);
  await call('POST', '/api/familia', { as: OWNER, body: { email: AUNT, level: 'mirar' } }); assert.equal(door.rule.include.some((r) => r.email.email === AUNT), true);
}));

test('invitar: si la puerta falla, no se pierde nada, se avisa y se puede repetir', () => withHouse(async ({ env, get, invite, door }) => {
  door.broken = true;
  const failed = await invite(OWNER, { email: NEW }); assert.equal(failed.status, 200); assert.equal(failed.state, 'fallo'); assert.equal(failed.guests.find((g) => g.email === NEW).open, null);
  assert.equal(JSON.stringify(failed).includes('llave'), false, 'la llave no sale nunca');
  const gone = await invite(OWNER, { remove: AUNT }); assert.equal(gone.state, 'fallo'); assert.equal((await get(AUNT, '/api/data')).status, 403, 'aunque Cloudflare falle, ya no pasa');
  assert.match((await get(OWNER, '/api/registro?ver=errores')).rows[0].detail, /La puerta no responde/);
  door.broken = false;
  const seen = await get(OWNER, '/api/invitados'); assert.equal(seen.guests.find((g) => g.email === NEW).open, false); assert.equal((await invite(OWNER, { email: NEW })).guests.find((g) => g.email === NEW).open, true);
  door.rule.include.push({ email: { email: 'colada@example.com' } }); assert.deepEqual((await get(OWNER, '/api/invitados')).strays, ['colada@example.com']);
  door.rule.decision = 'bypass'; assert.equal((await invite(OWNER, { email: 'x@example.com' })).state, 'fallo', 'no toca una regla que no sea de dejar pasar');
  env.DOOR_TOKEN = ''; const none = await invite(OWNER, { email: 'y@example.com' }); assert.equal(none.state, 'sin-llave'); assert.equal(none.guests.length, 5);
}));
