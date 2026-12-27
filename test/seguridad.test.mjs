// Lo que protege el sitio: cabeceras, archivos que mienten, prisas, quien llega sin pase y los avisos del vigía.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fakeCloud, OWNER, COUSIN, AUNT } from './support/nube-falsa.mjs';
import worker from '../worker/index.js';
import { APP_CSP, kindOf } from '../worker/seguridad.js';
import { judge, watch } from '../worker/vigia.js';

const root = new URL('../', import.meta.url);
const withCloud = (run) => async () => { const cloud = await fakeCloud(); try { await run(cloud); } finally { cloud.stop(); } };
const raw = (...parts) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.alloc(p)))), JPG = '\xff\xd8\xff\xe0';

test('seguridad: ninguna respuesta sale sin sus cabeceras, tampoco los errores', withCloud(async ({ call }) => {
  const photo = async (name, body) => (await (await call('POST', '/api/media', { as: COUSIN, body: new Uint8Array(body), headers: { 'x-filename': name } })).json()).file;
  const jpg = await photo('a.jpg', raw(JPG, 9)), pdf = await photo('a.pdf', raw('%PDF-1.7', 9));
  const seen = {};
  for (const [url, as] of [['/', COUSIN], ['/app.js', COUSIN], ['/no-existe', COUSIN], ['/api/data', COUSIN], ['/api/nada', COUSIN], ['/api/registro', COUSIN], ['/api/data', undefined], ['/', undefined], [`/media/${jpg}`, COUSIN], [`/media/${pdf}`, COUSIN], ['/media/nada.jpg', COUSIN]]) {
    const { headers, status } = await call('GET', url, { as }), get = (k) => headers.get(k) ?? '', why = `${url} ${status}`;
    assert.match(get('strict-transport-security'), /max-age=31536000/, why); assert.equal(get('x-content-type-options'), 'nosniff', why); assert.equal(get('referrer-policy'), 'no-referrer', why);
    assert.equal(get('cross-origin-opener-policy'), 'same-origin', why); assert.equal(get('cross-origin-resource-policy'), 'same-origin', why); assert.match(get('permissions-policy'), /camera=\(\).*geolocation=\(\)/, why);
    assert.match(get('content-security-policy'), /frame-ancestors '(none|self)'/, why); assert.match(get('cache-control'), /private|no-store/, why); assert.equal(get('access-control-allow-origin'), '', why);
    seen[url] = get('content-security-policy');
  }
  assert.equal(seen['/app.js'], APP_CSP); assert.doesNotMatch(APP_CSP, /unsafe|https?:|\*|data:/); assert.match(APP_CSP, /require-trusted-types-for 'script'/);
  assert.match(seen[`/media/${jpg}`], /sandbox/); assert.doesNotMatch(seen[`/media/${pdf}`], /sandbox|default-src/, 'el visor de PDF no funciona dentro');
  // Lo que en esa política no cabe: estilos y programas escritos dentro del HTML, y convertir texto en código.
  for (const page of ['index.html', 'aportar.html']) assert.doesNotMatch(await readFile(new URL(`public/${page}`, root), 'utf8'), /<style|\sstyle=|\son\w+=|<script(?![^>]*\ssrc=)/, page);
  for (const name of (await readdir(new URL('public/', root), { recursive: true })).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(await readFile(new URL(`public/${name.replaceAll('\\', '/')}`, root), 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|srcdoc|cssText/, name);
}));

test('seguridad: la portada también lleva cabeceras', async () => {
  const headers = (await readFile(new URL('portada/public/_headers', root), 'utf8')).split('\n/\n')[0];
  for (const want of [/Strict-Transport-Security: max-age=31536000; includeSubDomains/, /Content-Security-Policy: default-src 'none'/, /nosniff/, /Permissions-Policy:/, /Cross-Origin-Opener-Policy: same-origin/]) assert.match(headers, want);
});

test('seguridad: un archivo se reconoce por lo que es, no por su nombre', withCloud(async ({ call, files }) => {
  assert.equal(kindOf(raw(JPG)), 'jpg'); assert.equal(kindOf(raw('\x89PNG\r\n\x1a\n')), 'png'); assert.equal(kindOf(raw('GIF89a')), 'gif'); assert.equal(kindOf(raw('RIFF', 4, 'WEBPVP8 ')), 'webp');
  assert.equal(kindOf(raw(4, 'ftypavif', 8)), 'avif'); assert.equal(kindOf(raw(4, 'ftypmif1', 4, 'mif1avif')), 'avif'); assert.equal(kindOf(raw('\xef\xbb\xbf%PDF-1.4')), 'pdf');
  for (const no of ['', 'MZ\x90', '<svg xmlns="http://www.w3.org/2000/svg">', '<!doctype html><script>', 'PK\x03\x04', 'RIFF\0\0\0\0WAVE', '\0\0\0\0ftypheic\0\0\0\0mif1heic']) assert.equal(kindOf(raw(no)), null, no.slice(0, 12));
  const send = (name, body) => call('POST', '/api/media', { as: COUSIN, body: new Uint8Array(body), headers: { 'x-filename': name } });
  for (const [name, body] of [['foto.jpg', raw('<script>alert(1)</script>')], ['partida.pdf', raw('MZ', 3000)]]) { const r = await send(name, body); assert.equal(r.status, 415, name); assert.match((await r.json()).error, /no es una foto/); }
  assert.equal(files.size, 0);
  // WhatsApp llama .jpg a muchas fotos WebP: entran, con su nombre de verdad y sin perder un byte aunque sean grandes.
  const big = raw('RIFF', 4, 'WEBP', 300_000, 'final'), { file } = await (await send('abuela.jpg', big)).json();
  assert.match(file, /^abuela-[0-9a-f]{8}\.webp$/); assert.ok(files.get(file).bytes.equals(big)); assert.equal(files.get(file).options.httpMetadata.contentType, 'image/webp');
}));

test('seguridad: quien va demasiado deprisa se para, y queda anotado', withCloud(async ({ call, brake, db }) => {
  assert.equal((await call('GET', '/api/me', { as: COUSIN })).status, 200); await call('POST', '/api/soy', { as: COUSIN, body: { person: '' } });
  assert.deepEqual(brake.spent, [[COUSIN, 1], [COUSIN, 10]], 'guardar cuenta por diez y cada cual tiene su cuenta');
  brake.left = 0;
  const r = await call('GET', '/api/data', { as: COUSIN }); assert.equal(r.status, 429); assert.match((await r.json()).error, /demasiado rápido/);
  assert.match(db.prepare("SELECT detail FROM log WHERE kind = 'rechazado' AND email = ?").get(COUSIN).detail, /^GET \/api\/data · 429/);
}));

/* ---------- el vigía ---------- */
const TREE = 'arbol.example', HOME = 'portada.example', MIN = 6e4, T0 = Date.UTC(2027, 0, 5, 12);
const QUIET = [[30, 200, HOME], [4, 404, HOME], [2, 302, TREE], [60, 200, TREE]], DAY = [[4000, 200, HOME], [500, 404, HOME], [300, 302, TREE], [9000, 200, TREE]];
const subjects = (mail) => mail.sent.map((m) => m.subject);

test('vigía: solo es un pico si es mucho y además se sale de lo normal', () => {
  const usual = { total: 90, refused: 6 };
  assert.equal(judge({ total: 321, refused: 276 }, usual), 0, 'el barrido de un solo robot es lo normal en internet'); assert.equal(judge({ total: 1300, refused: 1200 }, usual), 1); assert.equal(judge({ total: 6000, refused: 0 }, usual), 1);
  assert.equal(judge({ total: 9000, refused: 8000 }, usual), 2); assert.equal(judge({ total: 6000, refused: 600 }, { total: 5000, refused: 550 }), 0, 'lo de todos los días no es un pico');
});

test('vigía: avisa al empezar, si va a más y al acabar, y no repite', withCloud(async ({ env, traffic, mail, db }) => {
  traffic.last = QUIET; traffic.day = DAY;
  const at = (min) => watch(env, T0 + min * MIN);
  const first = await at(0); assert.deepEqual([first.level, first.total, first.refused], [0, 96, 6]);
  assert.deepEqual(subjects(mail), ['El vigía de tu sitio ya está en marcha']); await at(5); assert.equal(mail.sent.length, 1, 'se presenta una sola vez');
  assert.equal(new Date(traffic.asked[0].to) - new Date(traffic.asked[0].from), 10 * MIN); assert.equal(new Date(traffic.asked[0].from) - new Date(traffic.asked[0].since), 1440 * MIN);

  traffic.last = [[900, 403, HOME], [300, 302, TREE], [20, 200, TREE]]; traffic.top = [[1100, '203.0.113.9', 'RU'], [80, '2001:db8::1', 'T1'], [9, 'http://malo.example', 'XX']];
  await at(10); await at(15);
  assert.equal(mail.sent.length, 2); const [, alarm] = mail.sent;
  assert.equal(alarm.subject, 'Actividad sospechosa en portada.example'); assert.equal(alarm.to, OWNER); assert.match(alarm.text, /1\.220 peticiones; lo normal son unas 96\. Se han rechazado 1\.200/);
  assert.match(alarm.text, /Under Attack Mode/); assert.match(alarm.text, /dash\.cloudflare\.com\/cuenta-1\/portada\.example/); assert.match(alarm.text, /203\.0\.113\.9 \(Rusia\): 1\.100/); assert.match(alarm.text, /red Tor/); assert.doesNotMatch(alarm.text, /malo\.example/);

  traffic.last = [[9000, 403, HOME]]; traffic.day = [[900_000, 403, HOME]];
  await at(20); await at(25); assert.equal(subjects(mail).at(-1), 'Ataque a portada.example: activa «Under Attack Mode»'); assert.equal(mail.sent.length, 3, 'aunque el ataque ya cuente en lo normal, sigue siendo un ataque');
  traffic.last = QUIET; await at(30); await at(45); assert.equal(mail.sent.length, 3, 'un respiro no es el final');
  const end = await at(60); assert.match(subjects(mail).at(-1), /^Ya ha pasado/); assert.match(mail.sent.at(-1).text, /9\.000/); assert.equal(end.level, 0); assert.equal(end.usual, undefined);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM meta WHERE key = '#vigia'").get().n, 1);
}));

test('vigía: no llena el buzón, y lo que no pudo mandar lo vuelve a intentar', withCloud(async ({ env, traffic, mail, db }) => {
  traffic.last = QUIET; traffic.day = DAY; let min = 0; const at = (more) => watch(env, T0 + (min += more) * MIN);
  await at(0);
  for (let i = 0; i < 12; i++) { traffic.last = [[1400, 403, HOME]]; await at(5); traffic.last = QUIET; await at(31); }
  const begun = subjects(mail).filter((s) => /^Actividad/.test(s)).length, ended = subjects(mail).filter((s) => /^Ya ha/.test(s)).length;
  assert.ok(mail.sent.length <= 9, `${mail.sent.length} correos en un día`); assert.equal(begun, ended, 'cada aviso se cierra');
  min += 1500; mail.verified = []; traffic.last = [[1400, 403, HOME]]; const before = mail.sent.length; await at(5); assert.equal(mail.sent.length, before);
  assert.match(db.prepare("SELECT detail FROM log WHERE kind = 'error' ORDER BY n DESC").get().detail, /No se pudo mandar un aviso del vigía/);
  mail.verified = [OWNER]; await at(5); assert.equal(mail.sent.length, before + 1);
}));

test('vigía: avisa si se queda ciego, si la puerta falla y si una cuenta invitada hace cosas raras', withCloud(async ({ env, traffic, mail, call, db }) => {
  const now = Date.now(); traffic.last = QUIET; traffic.day = DAY; await watch(env, now); mail.sent.length = 0;
  // Sin pase: el programa lo rechaza, lo anota sin dejarse inundar, y con varios seguidos avisa.
  for (let i = 0; i < 40; i++) assert.equal((await call('GET', '/api/data')).status, 403);
  const strays = db.prepare("SELECT COUNT(*) AS n FROM log WHERE email = '(sin pase)'").get().n; assert.ok(strays <= 1, `${strays} anotaciones`);
  const note = db.prepare("INSERT INTO log (at, email, role, tx, kind, detail) VALUES (?, ?, 'x', 'x', 'rechazado', 'x')"), at = new Date(now).toISOString();
  for (let i = 0; i < 3; i++) note.run(at, '(sin pase)'); for (let i = 0; i < 19; i++) note.run(at, AUNT);
  await watch(env, now); await watch(env, now + MIN); assert.deepEqual(subjects(mail), ['Revisa la puerta del árbol'], 'diecinueve fallos aún no son un abuso');
  note.run(at, AUNT); await watch(env, now + MIN); await watch(env, now + 2 * MIN); assert.equal(subjects(mail).at(-1), 'Una cuenta invitada hace cosas raras'); assert.equal(mail.sent.length, 2); assert.doesNotMatch(mail.sent[1].text, /tia@/);
  // Una llave que deja de valer no puede pasar por «todo tranquilo».
  traffic.broken = true; const blind = await watch(env, now + 20 * MIN); assert.match(blind.why, /not authorized/); assert.equal(mail.sent.length, 2, 'un corte breve no molesta');
  await watch(env, now + 85 * MIN); await watch(env, now + 90 * MIN); assert.equal(subjects(mail).at(-1), 'El vigía no puede ver el tráfico'); assert.equal(mail.sent.length, 3);
  traffic.broken = false; const back = await watch(env, now + 95 * MIN); assert.equal(back.blind, undefined); assert.equal(back.why, undefined);
}));

test('vigía: sin llave vigila lo de dentro, y solo quien administra ve lo que vio', withCloud(async ({ env, traffic, mail, call }) => {
  delete env.WATCH_TOKEN; await worker.scheduled({}, env);
  assert.equal(traffic.asked.length, 0); assert.equal(mail.sent.length, 0);
  const mine = await (await call('GET', '/api/familia', { as: OWNER })).json(); assert.equal(mine.watch.on, false); assert.ok(mine.watch.at);
  assert.equal((await call('GET', '/api/familia', { as: COUSIN })).status, 403); assert.doesNotMatch(await (await call('GET', '/api/data', { as: COUSIN })).text(), /vigia/);
}));
