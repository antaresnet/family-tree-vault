import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fakeCloud, OWNER, COUSIN, AUNT } from './support/nube-falsa.mjs';
import portada from '../portada/worker.js';

const root = new URL('../', import.meta.url), NEW = 'nueva@example.com', GOOD = { name: ' Rosa  Inventada ', email: ` ${NEW.toUpperCase()}`, about: 'Soy hija de Ana.\r\n\r\n\r\n\r\nVivo lejos.' };
async function withHouse(run) {
  const cloud = await fakeCloud(), { call, db } = cloud;
  const send = async (method, as, url, body) => { const r = await call(method, url, { as, body }); return { status: r.status, ...(await r.json()) }; };
  try { await run({ ...cloud, get: (as, url) => send('GET', as, url), post: (as, body) => send('POST', as, '/api/invitados', body), row: (email = NEW) => ({ ...db.prepare('SELECT * FROM requests WHERE email = ?').get(email) }) }); } finally { cloud.stop(); }
}

test('solicitudes: se apunta limpia, no deja entrar y solo la ve quien administra', () => withHouse(async ({ ask, get, post, call }) => {
  assert.deepEqual(await ask(GOOD), { ok: true });
  const seen = await get(OWNER, '/api/invitados'), [r] = seen.requests;
  assert.deepEqual({ ...r, first: '', last: '' }, { email: NEW, name: 'Rosa Inventada', about: 'Soy hija de Ana.\n\nVivo lejos.', first: '', last: '', times: 1, status: 'nueva', owner: false });
  assert.equal(seen.guests.some((g) => g.email === NEW), false, 'pedir no invita');
  assert.equal((await call('GET', '/api/data', { as: NEW })).status, 403);
  const v = await get(OWNER, '/api/version'); assert.equal(v.requests, 1); assert.equal(v.news, 1);
  const cousin = await get(COUSIN, '/api/version'); assert.equal('requests' in cousin, false); assert.equal(cousin.news, 0);
  assert.equal((await get(COUSIN, '/api/invitados')).status, 403); assert.equal((await post(COUSIN, { reject: NEW })).status, 403);
}));

test('solicitudes: lo que falta o no vale no se apunta', () => withHouse(async ({ ask, db }) => {
  for (const [change, field] of [[{ name: ' ' }, 'nombre'], [{ name: undefined }, 'nombre'], [{ email: 'sin-arroba' }, 'correo'], [{ email: 'a@b.example, c@d.example' }, 'correo'], [{ email: '<x>@example.com' }, 'correo'], [{ email: `${'a'.repeat(300)}@example.com` }, 'correo'], [{ email: null }, 'correo'], [{ about: '\u200b\u202e' }, 'familia']]) { const out = await ask({ ...GOOD, ...change }); assert.equal(out.field, field, JSON.stringify(change)); assert.ok(out.error); }
  assert.ok((await ask(undefined)).error); assert.ok((await ask({ name: { a: 1 }, email: [], about: 5 })).error);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 0);
  await ask({ name: 'n'.repeat(500), email: NEW, about: 'x'.repeat(9000) }); const r = db.prepare('SELECT * FROM requests').get(); assert.equal(r.name.length, 80); assert.equal(r.about.length, 500);
}));

test('solicitudes: por fuera nadie puede saber quién está invitado', () => withHouse(async ({ ask }) => {
  for (const email of [NEW, COUSIN, OWNER, NEW]) assert.deepEqual(await ask({ ...GOOD, email }), { ok: true }, email);
}));

test('solicitudes: aprobar es invitar, abre la puerta y queda en el registro', () => withHouse(async ({ ask, get, post, row, door }) => {
  await ask(GOOD);
  const out = await post(OWNER, { email: NEW, level: 'mirar' });
  assert.deepEqual(out.requests, []); assert.equal(out.guests.find((g) => g.email === NEW).open, true); assert.ok(door.rule.include.some((x) => x.email.email === NEW));
  assert.equal(row().status, 'aprobada'); assert.ok(row().closed_at); assert.equal((await get(NEW, '/api/me')).level, 'mirar');
  assert.equal((await get(OWNER, '/api/version')).requests, 0);
  assert.equal((await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'invitar' && r.id === NEW).length, 1);
  // Si lo vuelve a pedir es que no consigue entrar: reaparece, y volver a mandarle el enlace lo cierra sin cambiar su permiso.
  await ask(GOOD); assert.equal(row().status, 'nueva'); assert.equal(row().times, 2); assert.equal(row().closed_at, null);
  assert.deepEqual((await post(OWNER, { email: NEW })).requests, []); assert.equal((await get(NEW, '/api/me')).level, 'mirar');
}));

test('solicitudes: rechazar no borra, no molesta otra vez y tiene vuelta atrás', () => withHouse(async ({ ask, get, post, row }) => {
  await ask(GOOD); assert.equal((await post(OWNER, { reject: NEW })).requests[0].status, 'rechazada'); await post(OWNER, { reject: NEW });
  assert.deepEqual((await get(OWNER, '/api/registro?ver=accesos')).rows.filter((r) => r.kind === 'solicitud').map((r) => [r.email, r.id, r.after]), [[OWNER, NEW, 'rechazada']]);
  assert.deepEqual(await ask(GOOD), { ok: true }); assert.equal(row().status, 'rechazada'); assert.equal(row().times, 2); assert.equal((await get(OWNER, '/api/version')).requests, 0);
  await post(OWNER, { email: NEW }); assert.equal(row().status, 'aprobada'); assert.equal((await get(NEW, '/api/me')).status, 200);
  assert.equal((await post(OWNER, { reject: 'nadie@example.com' })).status, 404);
}));

test('solicitudes: con cien esperando deja de apuntar, sin perder las que hay', () => withHouse(async ({ ask, db, post }) => {
  for (let i = 0; i < 100; i++) assert.ok((await ask({ ...GOOD, email: `n${i}@example.com` })).ok);
  assert.match((await ask(GOOD)).error, /muchas solicitudes/); assert.ok((await ask({ ...GOOD, email: 'n5@example.com' })).ok, 'quien ya esperaba puede corregir la suya');
  await post(OWNER, { reject: 'n0@example.com' }); assert.ok((await ask(GOOD)).ok); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 101);
}));

test('solicitudes: a quien entra sin invitación se le dice dónde pedirla', () => withHouse(async ({ env, get, post }) => {
  env.HOME = 'https://portada.example/'; assert.equal((await get(NEW, '/api/me')).ask, 'https://portada.example/pedir');
  await post(OWNER, { remove: AUNT }); assert.equal('ask' in (await get(AUNT, '/api/me')), false, 'a quien se le quitó el acceso, no');
}));

/* ---------- la portada ---------- */
const HOME = 'https://portada.example';
function house(answer = { ok: true }) {
  const got = [], limit = { left: 5 };
  const env = {
    ASSETS: { async fetch(req) { const { pathname } = new URL(req.url); return new Response(await readFile(new URL(`portada/public${pathname}.html`, root)), { headers: { 'content-type': 'text/html; charset=utf-8', etag: '"x"', 'content-security-policy': "default-src 'none'" } }); } },
    FRENO: { async limit() { return { success: limit.left-- > 0 }; } }, SOLICITUDES: { async pedir(sent) { got.push(sent); if (answer instanceof Error) throw answer; return answer; } },
  };
  const post = async (fields, headers = {}) => { const r = await portada.fetch(new Request(`${HOME}/pedir`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin', ...headers }, body: String(new URLSearchParams(fields)) }), env); return { status: r.status, headers: r.headers, html: await r.text() }; };
  return { env, got, post };
}
const FORM = { nombre: 'Rosa', correo: 'Rosa@example.com', familia: 'Hija de Ana', web: '' };

test('portada: el formulario llega entero y la respuesta no se guarda en ningún sitio', async () => {
  const { post, got, env } = house(), out = await post(FORM);
  assert.equal(out.status, 200); assert.deepEqual(got, [{ name: 'Rosa', email: 'Rosa@example.com', about: 'Hija de Ana' }]);
  assert.match(out.html, /te escribirá a <strong>rosa@example\.com<\/strong>\./); assert.match(out.headers.get('cache-control'), /no-store, no-transform/); assert.equal(out.headers.get('etag'), null); assert.ok(out.headers.get('content-security-policy'));
  assert.match(await (await portada.fetch(new Request(`${HOME}/pedir`), env)).text(), /<form method="post" action="\/pedir">/); assert.equal(got.length, 1, 'mirar la página no manda nada');
});

test('portada: si falta algo, lo dice y conserva lo escrito sin tomarlo por código', async () => {
  const bad = '"><script>alert(1)</script>$&', { post } = house({ field: 'correo', error: 'Ese correo no parece completo.' }), out = await post({ ...FORM, nombre: bad, familia: `</textarea>${bad}` });
  assert.equal(out.status, 400); assert.doesNotMatch(out.html, /<script|<\/textarea>&#34;/); assert.equal(out.html.match(/<\/textarea>/g).length, 1);
  assert.match(out.html, /<p class="aviso" id="aviso" role="alert">Ese correo no parece completo\.<\/p>/); assert.match(out.html, /<title>Falta algo/);
  assert.match(out.html, /<input id="correo"[^>]*value="Rosa@example\.com" aria-invalid="true" autofocus>/); assert.match(out.html, /<input id="nombre"[^>]*value="&#34;&#62;&#60;script&#62;alert\(1\)&#60;\/script&#62;\$&#38;">/);
  const down = await house(new Error('caído')).post(FORM); assert.equal(down.status, 503); assert.match(down.html, /No se ha podido enviar/); assert.match(down.html, /Hija de Ana<\/textarea>/); assert.doesNotMatch(down.html, /caído/);
});

test('portada: programas, otras webs y envíos en cadena no llegan al árbol', async () => {
  const { post, got } = house();
  assert.equal((await post({ ...FORM, web: 'https://spam' })).status, 200);
  assert.equal((await post(FORM, { 'sec-fetch-site': 'cross-site' })).status, 403); assert.equal((await post(FORM, { 'content-type': 'text/plain' })).status, 403); assert.equal((await post({ ...FORM, familia: 'x'.repeat(13000) })).status, 413);
  assert.equal(got.length, 0);
  for (let i = 0; i < 5; i++) assert.equal((await post(FORM)).status, 200); assert.equal((await post(FORM)).status, 429); assert.equal(got.length, 5);
});

test('portada: la ranura hacia el árbol solo sabe apuntar', async () => {
  const text = await readFile(new URL('worker/entrada.js', root), 'utf8'), body = text.slice(text.indexOf('class Solicitudes'));
  assert.deepEqual([...body.matchAll(/^  (?:async |static |get )*(\w+)\(/gm)].map((m) => m[1]), ['pedir']); assert.match(body, /return await ask\(this\.env, sent, \(job\) => this\.ctx\.waitUntil\(job\)\);/);
});

test('solicitudes: avisa por correo a quien administra, una vez por solicitud', () => withHouse(async ({ ask, post, mail }) => {
  await ask({ ...GOOD, name: 'Rosa <a href="https://malo.example">Pérez</a>\r\nBcc: x@malo.example' });
  assert.equal(mail.sent.length, 1); const [m] = mail.sent;
  assert.equal(m.to, OWNER); assert.deepEqual(m.from, { email: 'avisos@example.com', name: 'Familia Inventada' }); assert.match(m.text, /https:\/\/arbol\.example\/#\/invitar/);
  assert.equal('html' in m, false); assert.match(m.subject, /^[\p{L}' -]+$/u); assert.doesNotMatch(m.text.replace('https://arbol.example/#/invitar', ''), /[<>@/]/, 'ni enlaces ni correos de fuera');
  assert.doesNotMatch(m.text, /Soy hija/, 'lo que cuenta solo se lee en el panel');
  await ask(GOOD); assert.equal(mail.sent.length, 1, 'insistir no manda otro');
  await post(OWNER, { reject: NEW }); await ask(GOOD); assert.equal(mail.sent.length, 1, 'rechazada no vuelve a avisar');
  await post(OWNER, { email: NEW }); await ask(GOOD); assert.equal(mail.sent.length, 2, 'aprobada que lo pide otra vez, sí');
  await ask({ ...GOOD, email: 'mal' }); assert.equal(mail.sent.length, 2);
}));

test('solicitudes: tope de avisos al día, y si el correo falla la solicitud no se pierde', () => withHouse(async ({ ask, get, mail, env, db }) => {
  for (let i = 0; i < 14; i++) assert.deepEqual(await ask({ ...GOOD, email: `n${i}@example.com` }), { ok: true });
  assert.equal(mail.sent.length, 10); assert.match(mail.sent[9].text, /hasta mañana/); assert.doesNotMatch(mail.sent[8].text, /hasta mañana/);
  db.exec("UPDATE requests SET last_at = '2020-01-01T00:00:00Z'"); mail.verified = [];
  assert.deepEqual(await ask(GOOD), { ok: true }); assert.equal((await get(OWNER, '/api/version')).requests, 15);
  assert.match((await get(OWNER, '/api/registro?ver=errores')).rows[0].detail, /No se pudo mandar el aviso/);
  delete env.MAIL; assert.deepEqual(await ask({ ...GOOD, email: 'sin@example.com' }), { ok: true }, 'sin correo conectado también se apunta');
}));
