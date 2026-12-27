import test from 'node:test';
import assert from 'node:assert/strict';
import { AUNT, fakeCloud, OWNER, COUSIN } from './support/nube-falsa.mjs';
import { applyPatch, asPatches, checkAsFamily, checkFamily, describe, hasLoop, lost, stricter, toPatch } from '../public/lib/permisos.js';
import { applyOps, buildIndex } from '../public/lib/model.js';
import { easyOps } from '../public/lib/aportes.js';

const people = () => [
  { id: 'yo', given: 'Ana', surname: 'Ruiz', sex: 'F', living: true, parents: [{ id: 'pa', role: 'father', status: 'probable', docs: ['d1'], note: 'Lo dice la partida' }], notes: 'pista privada' },
  { id: 'pa', given: 'Blas', surname: 'Ruiz', sex: 'M', birth: { date: '1950', place: 'l1', docs: ['d1'] }, story: 'Una vida larga.', events: [{ type: 'work', title: 'Taller', date: '1970' }], parents: [] },
];
async function withTree(run) {
  const cloud = await fakeCloud();
  try {
    const ops = [{ meta: { title: 'Prueba', root: 'yo' } }, ...people().map((item) => ({ collection: 'people', item })), { collection: 'places', item: { id: 'l1', name: 'Ronda' } }, { collection: 'documents', item: { id: 'd1', title: 'Partida', people: ['yo', 'pa'] } }];
    assert.equal((await cloud.call('POST', '/api/mutate', { as: OWNER, body: { ops } })).status, 200);
    const save = async (as, list) => { const r = await cloud.call('POST', '/api/mutate', { as, body: { ops: list } }); return { status: r.status, body: await r.json() }; };
    const get = async (as, url) => (await cloud.call('GET', url, { as })).json(), post = async (as, url, body) => { const r = await cloud.call('POST', url, { as, body }); return { status: r.status, body: await r.json() }; };
    const person = async (id) => (await get(OWNER, '/api/data')).people.find((p) => p.id === id);
    /** Como lo hace la página: parte de lo que ve quien escribe. */
    const change = async (as, id, edit, collection = 'people') => { const before = (await get(as, '/api/data'))[collection].find((x) => x.id === id); return save(as, [toPatch(collection, before, edit(structuredClone(before)))]); };
    await run({ ...cloud, save, get, post, person, change });
  } finally { cloud.stop(); }
}

test('permisos: la familia completa y corrige, y las notas privadas ni las ve ni las pisa', () => withTree(async ({ change, person, get }) => {
  const out = await change(COUSIN, 'yo', (p) => ({ ...p, occupation: 'Maestra', given: 'Ana María', birth: { date: '1980-02-01', place: 'l1' } }));
  assert.equal(out.status, 200); assert.ok(!JSON.stringify(out.body).includes('pista privada'));
  const p = await person('yo');
  assert.equal(p.occupation, 'Maestra'); assert.equal(p.given, 'Ana María'); assert.equal(p.birth.place, 'l1'); assert.equal(p.notes, 'pista privada');
  const { rows } = await get(OWNER, '/api/registro');
  assert.equal(rows[0].email, COUSIN); assert.equal(rows[0].role, 'family'); assert.equal(rows[0].kind, 'cambiar'); assert.equal(JSON.parse(rows[0].before).given, 'Ana'); assert.equal(JSON.parse(rows[0].after).given, 'Ana María');
}));

test('permisos: nadie de la familia borra nada, ni entero ni a trozos ni a escondidas', () => withTree(async ({ save, change, get, person }) => {
  const before = JSON.stringify(await get(OWNER, '/api/data'));
  const tries = {
    'quitar la ficha': () => save(COUSIN, [{ collection: 'people', remove: 'pa' }]),
    'vaciar un dato': () => change(COUSIN, 'yo', (p) => ({ ...p, surname: '' })),
    'dejar un espacio en blanco como nulo': () => save(COUSIN, [{ collection: 'people', id: 'yo', set: { surname: null }, was: { surname: 'Ruiz' } }]),
    'quitar un padre': () => change(COUSIN, 'yo', (p) => ({ ...p, parents: [] })),
    'cambiar un padre por otro': () => change(COUSIN, 'yo', (p) => ({ ...p, parents: [{ id: 'yo2', role: 'father' }] })),
    'quitar la nota de un vínculo': () => change(COUSIN, 'yo', (p) => ({ ...p, parents: [{ id: 'pa', role: 'father', status: 'confirmed', docs: ['d1'] }] })),
    'quitar la fecha y dejar el lugar': () => change(COUSIN, 'pa', (p) => ({ ...p, birth: { place: 'l1', docs: ['d1'] } })),
    'quitar un hecho': () => change(COUSIN, 'pa', (p) => ({ ...p, events: [] })),
    'quitar a alguien de un documento': () => change(COUSIN, 'd1', (d) => ({ ...d, people: ['yo'] }), 'documents'),
    'pisar una ficha entera': () => save(COUSIN, [{ collection: 'people', item: { id: 'pa', given: 'X' } }]),
    'escribir en las notas privadas': () => save(COUSIN, [{ collection: 'people', id: 'yo', set: { notes: 'x' }, was: { notes: null } }]),
    'cambiar el nombre del árbol': () => save(COUSIN, [{ meta: { title: 'Mío' } }]),
    'crear campos raros': () => save(COUSIN, [{ collection: 'people', item: { id: 'p9', given: 'Eva', constructor: 'x' } }]),
    'meter un objeto donde va un texto': () => save(COUSIN, [{ collection: 'people', item: { id: 'p9', given: { a: 1 } } }]),
    'un enlace que ejecuta código': () => save(COUSIN, [{ collection: 'documents', item: { id: 'd9', title: 'x', url: 'javascript:alert(1)' } }]),
    'mencionar a quien no existe': () => save(COUSIN, [{ collection: 'unions', item: { id: 'u9', partners: ['yo', 'nadie'] } }]),
    'ser antepasado de sí mismo': () => change(COUSIN, 'pa', (p) => ({ ...p, parents: [{ id: 'yo', role: 'mother', status: 'probable' }] })),
    'una buena y una mala a la vez': () => save(COUSIN, [{ collection: 'people', item: { id: 'p9', given: 'Eva' } }, { collection: 'people', remove: 'pa' }]),
  };
  for (const [what, run] of Object.entries(tries)) { const { status, body } = await run(); assert.ok(status >= 400 && status < 500, `${what}: ${status}`); assert.ok(body.error, what); }
  assert.equal(JSON.stringify(await get(OWNER, '/api/data')), before, 'el árbol sigue igual');
  const { rows } = await get(OWNER, '/api/registro?ver=errores');
  assert.equal(rows.length, Object.keys(tries).length); assert.ok(rows.every((r) => r.kind === 'rechazado' && r.email === COUSIN));
  assert.equal((await save(OWNER, [{ collection: 'people', remove: 'pa' }])).status, 200); assert.equal(await person('pa'), undefined);
}));

test('permisos: dos personas a la vez no se pisan', () => withTree(async ({ save, get, person }) => {
  const seen = (await get(COUSIN, '/api/data')).people.find((p) => p.id === 'pa');
  const patch = (more) => [toPatch('people', seen, { ...seen, ...more })];
  // Campos distintos de la misma ficha, incluso en el mismo instante: entran los dos.
  const all = await Promise.all([save(COUSIN, patch({ occupation: 'Herrero' })), save(AUNT, patch({ surname: 'Ruiz Peña' }))]);
  assert.deepEqual(all.map((r) => r.status), [200, 200]);
  const p = await person('pa'); assert.equal(p.occupation, 'Herrero'); assert.equal(p.surname, 'Ruiz Peña');
  // El mismo campo: quien llega tarde se entera en vez de pisar.
  const late = await save(AUNT, patch({ occupation: 'Pintor' })); assert.equal(late.status, 409); assert.match(late.body.error, /mientras escribías/);
  assert.equal((await person('pa')).occupation, 'Herrero');
  const many = await Promise.all(Array.from({ length: 4 }, (_, i) => save(COUSIN, [{ collection: 'people', item: { id: `n${i}`, given: `Nuevo ${i}` } }])));
  assert.deepEqual(many.map((r) => r.status), [200, 200, 200, 200]); assert.equal((await get(OWNER, '/api/data')).people.length, 6);
}));

test('permisos: quien administra limita a una persona o a todas, y se aplica al momento', () => withTree(async ({ change, get, post, call }) => {
  await get(COUSIN, '/api/me'); await get(AUNT, '/api/me');
  const edit = (as) => change(as, 'yo', (p) => ({ ...p, occupation: `${p.occupation ?? ''}x` })).then((r) => r.status);
  const tell = (as) => post(as, '/api/aportes', { kind: 'error', person: 'yo', text: 'Falta algo', name: 'Prima' }).then((r) => r.status);
  assert.equal(await edit(COUSIN), 200);
  assert.equal((await post(OWNER, '/api/familia', { email: COUSIN, level: 'revisar' })).status, 200);
  assert.equal(await edit(COUSIN), 403); assert.equal(await tell(COUSIN), 201); assert.equal(await edit(AUNT), 200);
  await post(OWNER, '/api/familia', { email: COUSIN, level: 'mirar' }); assert.equal(await tell(COUSIN), 403); assert.equal((await call('GET', '/api/data', { as: COUSIN })).status, 200);
  await post(OWNER, '/api/familia', { email: COUSIN, level: 'fuera' });
  for (const url of ['/api/me', '/api/data', '/media/x.jpg']) assert.equal((await call('GET', url, { as: COUSIN })).status, 403, url);
  await post(OWNER, '/api/familia', { cap: 'mirar' }); assert.equal(await edit(AUNT), 403); assert.equal(await edit(OWNER), 200); assert.equal((await get(AUNT, '/api/me')).level, 'mirar');
  await post(OWNER, '/api/familia', { cap: 'editar' }); assert.equal(await edit(AUNT), 200);
  // Lo que es solo de quien administra.
  assert.equal((await post(AUNT, '/api/familia', { email: AUNT, level: 'editar' })).status, 403); assert.equal((await post(AUNT, '/api/registro/t-x/deshacer', {})).status, 403);
  for (const url of ['/api/registro', '/api/familia']) assert.equal((await call('GET', url, { as: AUNT })).status, 403);
  assert.equal((await post(OWNER, '/api/familia', { email: AUNT, level: 'jefa' })).status, 400); assert.equal((await post(OWNER, '/api/familia', { email: 'nadie@example.com', level: 'mirar' })).status, 404);
  assert.deepEqual((await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'permiso').map((r) => [r.id, r.before, r.after])[0], [null, 'mirar', 'editar']);
}));

test('permisos: la última visita es la última vez que alguien miró, y volver al rato es otra visita', () => withTree(async ({ db, get, call }) => {
  const ago = (minutes) => new Date(Date.now() - minutes * 6e4).toISOString(), put = (minutes) => db.prepare('UPDATE members SET last_at = ? WHERE email = ?').run(ago(minutes), COUSIN);
  const visits = async () => (await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'entrar' && r.email === COUSIN).map((r) => r.detail), member = async () => (await get(OWNER, '/api/familia')).members.find((m) => m.email === COUSIN);
  const fresh = async () => Date.now() - Date.parse((await member()).last) < 6e4;
  assert.equal((await member()).last, ''); assert.deepEqual(await visits(), []);
  await get(COUSIN, '/api/me'); const { first } = await member(); assert.ok(first); assert.ok(await fresh()); assert.deepEqual(await visits(), ['Primera vez']);
  // Con la página abierta: se mueve la hora, pero no es otra visita.
  put(12); await get(COUSIN, '/api/version'); assert.ok(await fresh()); assert.equal((await visits()).length, 1);
  put(3); await get(COUSIN, '/api/version'); assert.equal(await fresh(), false, 'como mucho una escritura cada cinco minutos');
  put(90); await get(COUSIN, '/api/version'); assert.ok(await fresh()); assert.deepEqual(await visits(), [null, 'Primera vez']); assert.equal((await member()).first, first);
  // El resumen lo junta todo, y sigue siendo solo de quien administra.
  const all = (await get(OWNER, '/api/registro?ver=todo')).rows.map((r) => r.kind); assert.ok(all.includes('entrar') && all.includes('crear')); assert.equal((await call('GET', '/api/registro?ver=todo', { as: COUSIN })).status, 403);
}));

test('permisos: dos roles, y quien administra puede entrar con cualquiera de sus correos', () => withTree(async ({ get, post, save }) => {
  const OTHER = 'otra@example.com', admins = async () => (await get(OWNER, '/api/familia')).members.filter((m) => m.role === 'owner').map((m) => [m.email, !!m.last]).sort();
  assert.deepEqual(await admins(), [[OWNER, false], [OTHER, false]], 'constan aunque no hayan entrado');
  const me = await get(OTHER, '/api/me'); assert.equal(me.role, 'owner'); assert.equal(me.level, 'editar'); assert.deepEqual(await admins(), [[OWNER, false], [OTHER, true]]);
  assert.equal((await save(OTHER, [{ collection: 'places', remove: 'l1' }])).status, 200, 'puede borrar'); assert.equal((await get(OTHER, '/api/registro')).rows[0].email, OTHER);
  // Un correo que administra no es un invitado: ni sale en esa lista ni se le puede quitar o rebajar nada.
  assert.deepEqual((await get(OWNER, '/api/invitados')).guests.map((g) => g.email).sort(), [COUSIN, AUNT].sort());
  for (const body of [{ email: OTHER, level: 'fuera' }, { email: OTHER, level: 'mirar' }, { email: OTHER.toUpperCase(), level: 'fuera' }]) assert.equal((await post(OWNER, '/api/familia', body)).status, 400); assert.equal((await post(OWNER, '/api/invitados', { remove: OTHER })).status, 400); assert.equal((await get(OTHER, '/api/me')).level, 'editar');
  // El resto son familiares: ni administran ni pueden hacerse administradores.
  assert.equal((await get(COUSIN, '/api/me')).role, 'family'); assert.equal((await post(OWNER, '/api/invitados', { email: 'x@example.com', level: 'owner' })).status, 400);
}));

test('permisos: cada cual dice quién es y se recuerda en cualquier aparato', () => withTree(async ({ get, post }) => {
  assert.equal((await get(COUSIN, '/api/me')).person, null);
  assert.equal((await post(COUSIN, '/api/soy', { person: 'nadie' })).status, 404); assert.equal((await post(COUSIN, '/api/soy', { person: 5 })).status, 400);
  assert.equal((await post(COUSIN, '/api/soy', { person: 'pa' })).status, 200); assert.equal((await get(COUSIN, '/api/me')).person, 'pa'); assert.equal((await get(AUNT, '/api/me')).person, null);
  await post(AUNT, '/api/soy', { person: '' }); assert.equal((await get(AUNT, '/api/me')).person, '');
  await post(OWNER, '/api/familia', { email: AUNT, person: 'yo' }); assert.equal((await get(AUNT, '/api/me')).person, 'yo');
  const { members } = await get(OWNER, '/api/familia'); assert.deepEqual(members.filter((m) => m.role === 'family').map((m) => m.email).sort(), [COUSIN, AUNT].sort());
  const seen = (await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'identidad').map((r) => [r.email, r.id, r.after]);
  assert.deepEqual(seen, [[OWNER, AUNT, 'yo'], [AUNT, AUNT, ''], [COUSIN, COUSIN, 'pa']]);
}));

test('permisos: deshacer devuelve lo que había sin pisar lo que vino después', () => withTree(async ({ save, change, get, post, person }) => {
  const last = async () => (await get(OWNER, '/api/registro')).rows[0].tx, undo = (tx) => post(OWNER, `/api/registro/${tx}/deshacer`, {});
  await change(COUSIN, 'pa', (p) => ({ ...p, story: 'Cambiada', occupation: 'Rey' })); const first = await last();
  await change(AUNT, 'pa', (p) => ({ ...p, surname: 'Peña' }));
  assert.equal((await undo(first)).status, 200);
  let p = await person('pa'); assert.equal(p.story, 'Una vida larga.'); assert.equal(p.occupation, undefined); assert.equal(p.surname, 'Peña', 'lo de otra persona se queda');
  assert.equal((await undo(first)).status, 409, 'no se deshace dos veces');
  // Si el mismo dato cambió después, se avisa.
  await change(COUSIN, 'pa', (x) => ({ ...x, occupation: 'A' })); const a = await last(); await change(AUNT, 'pa', (x) => ({ ...x, occupation: 'B' })); assert.equal((await undo(a)).status, 409); assert.equal((await person('pa')).occupation, 'B');
  // Una persona nueva con sus vínculos se retira entera; si alguien ya cuelga de ella, no.
  await save(COUSIN, [{ collection: 'people', item: { id: 'nina', given: 'Nina', parents: [{ id: 'yo', role: 'mother', status: 'confirmed' }] } }]); const n = await last();
  await save(COUSIN, [{ collection: 'unions', item: { id: 'u1', partners: ['nina', 'pa'] } }]); const u = await last();
  assert.equal((await undo(n)).status, 409); assert.equal((await undo(u)).status, 200); assert.equal((await undo(n)).status, 200); assert.equal(await person('nina'), undefined);
  // También lo que borró quien administra.
  await save(OWNER, [{ collection: 'documents', remove: 'd1' }]); assert.equal((await undo(await last())).status, 200); assert.equal((await get(OWNER, '/api/data')).documents[0].title, 'Partida');
}));

test('permisos: el registro no se puede tocar y guarda también los errores', () => withTree(async ({ db, env, get, post, save, call }) => {
  assert.throws(() => db.exec("UPDATE log SET email = 'x'"), /no se puede cambiar/); assert.throws(() => db.exec('DELETE FROM log'), /no se puede borrar/);
  await post(COUSIN, '/api/error', { message: 'x is not a function', stack: 'app.js:1', page: '#/arbol' });
  assert.match((await get(OWNER, '/api/registro?ver=errores')).rows[0].detail, /x is not a function/);
  // Un fallo interno se anota con detalle para quien administra, y a la familia no se le enseña.
  const real = env.MEDIA.put; env.MEDIA.put = async () => { throw new Error('detalle interno'); };
  const r = await call('POST', '/api/media', { as: COUSIN, body: new Uint8Array([0xff, 0xd8, 0xff]), headers: { 'x-filename': 'a.jpg' } }); env.MEDIA.put = real;
  assert.equal(r.status, 500); assert.doesNotMatch(await r.text(), /interno/); assert.match((await get(OWNER, '/api/registro?ver=errores')).rows[0].detail, /detalle interno/);
  // Con tope, para que nadie lo llene a base de fallos.
  for (let i = 0; i < 130; i++) await save(COUSIN, [{ collection: 'people', remove: 'pa' }]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM log WHERE kind IN ('rechazado', 'error', 'pantalla')").get().n, 100);
}));

test('permisos: quien edita pasa al árbol lo que cuenta en el formulario, con las mismas reglas', () => withTree(async ({ post, get, person }) => {
  const mine = (await post(COUSIN, '/api/aportes', { kind: 'datos', person: 'pa', facts: { occupation: 'Herrero' }, name: 'Prima' })).body, url = `/api/aportes/${mine.id}`;
  assert.equal((await post(COUSIN, url, { status: 'aceptado', ops: [{ collection: 'people', remove: 'pa' }] })).status, 403); assert.equal((await get(COUSIN, '/api/aportes'))[0].status, 'nuevo', 'si no se puede, sigue pendiente');
  assert.equal((await post(COUSIN, url, { status: 'aceptado', ops: [{ collection: 'people', id: 'pa', set: { occupation: 'Herrero' }, was: { occupation: null } }] })).status, 200);
  assert.equal((await person('pa')).occupation, 'Herrero');
  const { rows } = await get(OWNER, '/api/registro'); assert.equal(rows[0].detail, `aporte:${mine.id}`);
  await post(OWNER, `/api/registro/${rows[0].tx}/deshacer`, {}); assert.equal((await person('pa')).occupation, undefined); assert.equal((await get(OWNER, '/api/aportes'))[0].status, 'descartado');
}));

test('permisos: piezas sueltas', () => {
  assert.equal(stricter('editar', 'mirar'), 'mirar'); assert.equal(stricter('fuera', 'editar'), 'fuera'); assert.equal(stricter('raro', 'editar'), 'mirar');
  assert.equal(toPatch('people', { id: 'a', given: 'A', parents: [] }, { given: 'A', id: 'a' }), null, 'una lista vacía y nada son lo mismo');
  assert.deepEqual(toPatch('people', { id: 'a', birth: { date: '1900', place: 'l' } }, { id: 'a', birth: { place: 'l', date: '1900' } }), null, 'el orden de los campos no cuenta');
  assert.deepEqual(lost({ living: true, given: 'A' }, { given: 'B', death: { date: '2020' } }), [], 'pasar de vivo a fallecido no es borrar');
  assert.throws(() => applyPatch({ id: 'a' }, { set: { __proto__x: 1 } }), /entiende/); assert.throws(() => applyPatch({ id: 'a' }, { set: { id: 'b' }, was: {} }), /entiende/);
  assert.throws(() => checkFamily('people', null, { id: 'a', given: 'A', birth: { date: 'ayer' } }), /no se entiende/); assert.deepEqual(checkFamily('people', null, { id: 'a', given: 'A', birth: { date: '~1900' }, parents: [{ id: 'b', role: 'father' }] }), ['people/b']);
  assert.ok(hasLoop(new Map([['a', ['b']], ['b', ['c']], ['c', ['a']]]), ['a'])); assert.ok(!hasLoop(new Map([['a', ['b', 'c']], ['b', ['c']]]), ['a']));
  const { data } = applyOps({ meta: {}, people: [{ id: 'a', given: 'A', surname: 'Z' }], unions: [], documents: [], places: [], stories: [], chapters: [] }, [{ collection: 'people', id: 'a', set: { given: 'B' }, was: { given: 'A' } }]); assert.deepEqual(data.people, [{ id: 'a', given: 'B', surname: 'Z' }]);
  const name = (c, id) => `<${id}>`, said = describe({ id: 'a', given: 'A', birth: { date: '1900' }, story: 'x'.repeat(100) }, { id: 'a', given: 'B', birth: { date: '1901', place: 'l1' }, parents: [{ id: 'p', role: 'father', status: 'probable' }], story: 'corta' }, name);
  assert.deepEqual(said.map((d) => [d.label, d.to, d.less]), [['Nombre', 'B', false], ['Nacimiento: Fecha', '1901', false], ['Nacimiento: Lugar', '<l1>', false], ['Historia', 'corta', true], ['Padres', '<p> (padre, probable)', false]]);
});

test('permisos: del formulario solo entra sin revisión lo que completa sin contradecir', () => {
  const data = { meta: { root: 'yo' }, people: people().map(({ notes, ...p }) => p), unions: [], documents: [{ id: 'd1', title: 'Partida', people: [] }], places: [{ id: 'l1', name: 'Ronda' }], stories: [], chapters: [] }, ix = buildIndex(data);
  const say = (more) => easyOps(data, ix, { id: 'a-1', at: '2026-12-26T10:00:00Z', name: 'Prima', source: 'vivido', ...more });
  const fine = say({ kind: 'datos', person: 'yo', facts: { birthDate: '1980-02-01', birthPlace: 'Ronda' } });
  assert.ok(fine); const sent = asPatches(data, fine); checkAsFamily(data, sent); assert.deepEqual(sent.map((o) => [o.collection, Object.keys(o.set ?? {}).join()]), [['people', 'birth'], ['documents', '']]);
  assert.equal(say({ kind: 'datos', person: 'pa', facts: { birthDate: '1951' } }), null, 'contradice la fecha que hay');
  assert.equal(say({ kind: 'datos', person: 'yo', facts: { birthDate: '1930' } }), null, 'nacería antes que su padre');
  assert.equal(say({ kind: 'familiar', person: 'pa', relation: 'child', facts: { given: 'Ana Luisa' } }), null, 'ya hay una hija que se llama Ana');
  assert.equal(say({ kind: 'familiar', person: 'yo', relation: 'partner', facts: { given: 'Blas', surname: 'Ruiz' } }), null, 'ya hay alguien con ese nombre');
  assert.equal(say({ kind: 'familiar', person: 'yo', relation: 'father', facts: { given: 'Otro' } }), null, 'ya tiene padre');
  assert.equal(say({ kind: 'error', person: 'pa', text: 'No era así' }), null);
  for (const more of [{ kind: 'familiar', person: 'yo', relation: 'mother', facts: { given: 'Luz' } }, { kind: 'familiar', person: 'yo', relation: 'child', facts: { given: 'Leo' } }, { kind: 'foto', files: ['a.jpg'], people: ['pa'] }, { kind: 'historia', text: 'Una vez…', people: ['pa'], place: 'Soria, Castilla y León' }]) { const ops = say(more); assert.ok(ops, more.kind + (more.relation ?? '')); checkAsFamily(data, asPatches(data, ops)); }
});

test('permisos: guardar sobre una ficha vieja no deshace lo que otra persona cambió', () => {
  const old = { people: [{ id: 'a', given: 'A', surname: 'Viejo', occupation: 'X' }] }, form = { ...old.people[0], occupation: 'Y' }, [patch] = asPatches(old, [{ collection: 'people', item: form }]);
  assert.deepEqual(applyPatch({ id: 'a', given: 'A', surname: 'Nuevo', occupation: 'X' }, patch), { id: 'a', given: 'A', surname: 'Nuevo', occupation: 'Y' });
  assert.deepEqual(asPatches(old, [{ collection: 'people', item: { ...old.people[0], events: [] } }]), [], 'sin cambios no viaja nada');
});
