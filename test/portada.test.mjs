// La portada tal como se publica: con la familia de ejemplo y, si en este equipo hay `instancia/`, también con la de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clean, CONFIG, EXAMPLE, prepare, readConfig, TREE } from '../scripts/instancia.mjs';

const cases = [['ejemplo', EXAMPLE, path.join(os.tmpdir(), 'no-existe')]];
if (await access(CONFIG).then(() => true, () => false)) cases.push(['instancia', CONFIG, undefined]);

for (const [who, file, own] of cases) {
  const c = await readConfig(file);
  if (!c.portada) continue;
  const check = (name, run) => test(`portada (${who}): ${name}`, async () => {
    const out = await mkdtemp(path.join(os.tmpdir(), 'portada-'));
    try { const { tree, home } = await prepare(c, { out, own }), dir = path.join(out, 'portada', 'public'); await run({ dir, read: (name) => readFile(path.join(dir, name), 'utf8'), app: JSON.parse(await readFile(tree, 'utf8')), site: JSON.parse(await readFile(home, 'utf8')) }); } finally { await rm(out, { recursive: true, force: true }); }
  });

  check('sin acceso a los datos; solo puede dejar una solicitud', async ({ dir, read, site }) => {
    for (const key of ['d1_databases', 'r2_buckets', 'kv_namespaces', 'vars', 'send_email']) assert.equal(key in site, false, key);
    assert.deepEqual(site.services, [{ binding: 'SOLICITUDES', service: TREE, entrypoint: 'Solicitudes' }]); assert.deepEqual(site.assets.run_worker_first, ['/pedir']);
    assert.deepEqual((await readdir(dir)).sort(), ['404.html', '_headers', '_redirects', 'arbol-480.webp', 'arbol-720.webp', 'arbol-960.webp', 'compartir.jpg', 'icon.svg', 'icono-180.png', 'index.html', 'pedido.html', 'pedir.html', 'portada.css', 'robots.txt']);
    for (const name of ['index.html', '404.html', 'pedir.html', 'pedido.html']) { const html = (await read(name)).replaceAll(`https://${c.portada}/`, '/'); assert.equal(/<form/.test(html), name === 'pedir.html', name); assert.doesNotMatch(html, /<script|<iframe|\son\w+=|https?:|@|\{\{|\b1[89]\d\d\b/i, name); assert.match(html, /noindex/); }
    const headers = await read('_headers');
    assert.match(headers, /\n\/\n  Cache-Control: [^\n]*no-transform/, 'sin estadísticas añadidas por Cloudflare'); assert.match(headers, /\n\/pedir\n  Cache-Control: [^\n]*no-transform/);
    assert.match(headers, /default-src 'none'.*frame-ancestors 'none'[\s\S]*noindex/);
  });

  check('al compartir el enlace salen el nombre, el texto y una imagen del tamaño que se anuncia', async ({ dir, read }) => {
    const html = await read('index.html'), meta = (key) => html.match(new RegExp(`(?:property|name)="${key}" content="([^"]+)"`))?.[1];
    assert.ok(html.includes(`<title>${c.nombre}</title>`)); for (const key of ['og:title', 'og:site_name', 'application-name']) assert.equal(meta(key), c.nombre);
    assert.equal(meta('og:description'), meta('description')); assert.ok(meta('description').length <= 160); assert.equal(meta('og:locale'), c.pais);
    assert.equal(meta('og:url'), html.match(/rel="canonical" href="([^"]+)"/)[1]); assert.equal(meta('og:url'), `https://${c.portada}/`);
    const jpg = await readFile(path.join(dir, new URL(meta('og:image')).pathname));
    let at = 2; while (![0xc0, 0xc2].includes(jpg[at + 1])) at += 2 + jpg.readUInt16BE(at + 2); // hasta el bloque que dice el tamaño
    assert.deepEqual([jpg.readUInt16BE(at + 7), jpg.readUInt16BE(at + 5)], [+meta('og:image:width'), +meta('og:image:height')]); assert.ok(jpg.length < 300_000, 'WhatsApp no enseña imágenes pesadas');
  });

  check('el dibujo es ligero, tiene descripción y su sitio reservado', async ({ dir, read }) => {
    const img = (await read('index.html')).match(/<img class="arbol"[^>]+>/)[0];
    assert.match(img, /alt="[^"]{20,}"/); assert.match(img, /width="960" height="630"/);
    for (const [, name] of img.matchAll(/\/(arbol-\d+\.webp)/g)) assert.ok((await readFile(path.join(dir, name))).length < 180_000, name);
  });

  check('«Entrar» lleva a la dirección del árbol, y las invitaciones a la portada', async ({ read, app, site }) => {
    assert.match(await read('index.html'), /<a class="entrar" href="\/acceder">Entrar<\/a>/);
    const rules = (await read('_redirects')).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(' '));
    assert.deepEqual(rules, ['/acceder', '/acceder/'].map((from) => [from, `https://${app.routes[0].pattern}/`, '302']));
    assert.equal(app.vars.HOME, `https://${site.routes[0].pattern}/`); assert.equal(app.account_id, site.account_id);
  });
}

test('portada: lo que escribe la familia no se convierte en código', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'portada-')), raw = JSON.parse(await readFile(EXAMPLE, 'utf8'));
  try { await prepare(clean({ ...raw, nombre: 'Los "Prado" <b> & Cía' }), { out, own: path.join(out, 'nada') }); assert.match(await readFile(path.join(out, 'portada/public/index.html'), 'utf8'), /<title>Los &quot;Prado&quot; &lt;b&gt; &amp; Cía<\/title>/); } finally { await rm(out, { recursive: true, force: true }); }
});
