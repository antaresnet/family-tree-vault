// Lo que separa el programa de cada familia: su configuración, lo que se publica y el guardián que evita subir algo privado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clean, EXAMPLE, homeConfig, treeConfig, writeHome } from '../scripts/instancia.mjs';
import { scan, secretsOf } from '../scripts/privado.mjs';
import { missing } from '../scripts/publicar.mjs';

const raw = JSON.parse(await readFile(EXAMPLE, 'utf8')), HEX = '0123456789abcdef'.repeat(2);
const full = { ...raw, remitente: 'avisos@ejemplo.org', cloudflare: { cuenta: HEX, zona: HEX, equipo: 'https://equipo-ejemplo.cloudflareaccess.com', audiencia: HEX + HEX, reglaFamilia: '00000000-0000-4000-8000-000000000000', workerPortada: 'mi-portada', copias: 'mis-copias' } };

test('instancia: el ejemplo vale tal cual y dice lo que falta', () => {
  const c = clean(raw), app = treeConfig(c);
  assert.equal(missing(c).length, 6); assert.deepEqual(missing(clean(full)), []);
  for (const key of ['account_id', 'send_email']) assert.equal(key in app, false, key);
  for (const key of ['TEAM_DOMAIN', 'POLICY_AUD', 'DOOR_POLICY', 'ZONE_ID', 'MAIL_FROM']) assert.equal(key in app.vars, false, `${key} vacío no se manda`);
});
test('instancia: con todo escrito, el árbol tiene una sola dirección y ningún secreto', () => {
  const c = clean(full), app = treeConfig(c), site = homeConfig(c);
  assert.equal(app.workers_dev, false); assert.equal(app.preview_urls, false); assert.deepEqual(app.routes, [{ pattern: 'arbol.ejemplo.org', custom_domain: true }]); assert.deepEqual(app.triggers.crons, ['*/5 * * * *']); assert.equal(app.ratelimits[0].name, 'FRENO');
  assert.equal(app.assets.run_worker_first, true, 'nada se entrega sin pasar por el programa'); assert.equal(site.account_id, HEX); assert.equal(site.name, 'mi-portada');
  assert.deepEqual(Object.keys(app.vars).sort(), ['ACCOUNT_ID', 'CONTACT', 'DOOR_POLICY', 'HOME', 'MAIL_FROM', 'NAME', 'POLICY_AUD', 'SITE', 'TEAM_DOMAIN', 'ZONE_ID']);
  assert.doesNotMatch(JSON.stringify([app, site]), /WATCH_TOKEN|DOOR_TOKEN|OWNERS/, 'los secretos no van en el archivo');
  assert.doesNotMatch(JSON.stringify([app, site]), /mis-copias/, 'el sitio no llega a las copias');
});
test('instancia: sin dominio propio también funciona, con lo que eso permite', () => {
  const c = clean({ ...raw, arbol: 'arbol-familiar.mi-cuenta.workers.dev', portada: '' }), app = treeConfig(c);
  assert.equal(app.workers_dev, true); assert.equal('routes' in app, false); assert.equal('HOME' in app.vars, false);
  assert.throws(() => clean({ ...raw, arbol: 'arbol-familiar.mi-cuenta.workers.dev' }), /Sin dominio propio/);
  assert.throws(() => clean({ ...full, portada: '' }), /hace falta la portada/);
});
test('instancia: un dato mal escrito se explica antes de publicar', () => {
  for (const [change, says] of [[{ arbol: 'https://arbol.ejemplo.org/' }, /arbol: .*sin https/], [{ nombre: '' }, /nombre:/], [{ contacto: 'yo' }, /contacto:/], [{ pais: 'español' }, /pais:/], [{ cloudflare: { cuenta: 'abc' } }, /cloudflare\.cuenta:/], [{ cloudflare: { copias: 'arbol-familiar' } }, /nunca el de las fotos/], [{ cloudflare: { equipo: 'equipo-ejemplo.cloudflareaccess.com' } }, /cloudflare\.equipo:/]]) assert.throws(() => clean({ ...raw, ...change }), says);
});
test('instancia: en la portada solo entran dibujos que sustituyen a otro', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'instancia-')), own = path.join(dir, 'propio'), to = path.join(dir, 'sale'), c = clean(raw);
  try {
    await mkdir(own); await writeFile(path.join(own, 'compartir.jpg'), 'mío'); await writeHome(c, to, own);
    assert.equal(await readFile(path.join(to, 'compartir.jpg'), 'utf8'), 'mío'); assert.notEqual(await readFile(path.join(to, 'icon.svg'), 'utf8'), 'mío');
    for (const name of ['notas.txt', 'index.html']) { await writeFile(path.join(own, name), 'x'); await assert.rejects(writeHome(c, to, own), new RegExp(name)); await rm(path.join(own, name)); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

/* ---------- el guardián ---------- */
const NONE = secretsOf(), found = (text, own = NONE, name = 'public/app.js') => scan(name, text, own).map(([line, what]) => `${line} ${what}`);
test('privado: carpetas, correos, llaves e identificadores no pasan nunca', () => {
  for (const name of ['data/people.json', 'instancia/config.json', '.salida/wrangler.json', 'CLAUDE.local.md', 'portada/.wrangler/x', '.dev.vars', 'copia/arbol.ged']) assert.equal(found('', NONE, name).length, 1, name);
  for (const name of ['public/lib/gedcom.js', 'scripts/instancia.mjs', 'instancia.ejemplo.json', 'test/instancia.test.mjs', 'worker/schema.sql']) assert.deepEqual(found('', NONE, name), [], name);
  // Se arman por trozos para que este mismo archivo no salte.
  assert.deepEqual(found(`hola\nescribe a ${'alguien'}@${'correo'}.com`), ['2 un correo']); assert.deepEqual(found('duena@example.com avisos@ejemplo.org'), []);
  assert.deepEqual(found('a1'.repeat(16)), ['1 un identificador de Cloudflare']); assert.deepEqual(found(`${'ab12cd34'}-ab12-ab12-ab12-ab12cd34ab12`), ['1 un identificador']);
  assert.deepEqual(found(`https://${'mi-familia'}.cloudflareaccess.com`), ['1 una dirección de Access']); assert.deepEqual(found(`ghp${'_'}${'xYz9'.repeat(8)}`), ['1 una llave']);
});
test('privado: lo que sigue como en el ejemplo no es de nadie', () => assert.deepEqual([...secretsOf({ ...raw, portada: 'prado.example' }, [], {}, raw).bits], ['prado.example']));
test('privado: los nombres y los datos de esta familia tampoco', () => {
  const own = secretsOf({ portada: 'los-prado.example', contacto: 'prado@example.com' }, [{ given: 'Águeda María', surname: 'de la Vega' }], { permitir: ['María'], buscar: ['Villa Rosario'] });
  assert.deepEqual([...own.words].sort(), ['agueda', 'vega']);
  assert.deepEqual(found("given: 'AGUEDA'", own), ['1 un nombre de tu familia']); assert.deepEqual(found("given: 'María'", own), []); assert.deepEqual(found('una vega junto al río', own), [], 'en minúscula es otra palabra');
  assert.deepEqual(found('https://arbol.los-prado.example/', own), ['1 un dato tuyo']); assert.deepEqual(found('nació en villa rosario', own), ['1 un dato tuyo']);
});
