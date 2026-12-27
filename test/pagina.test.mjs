import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dir = new URL('../public/', import.meta.url), read = (name) => readFile(new URL(name, dir), 'utf8');
/** Todos los módulos que necesita una página, siguiendo sus import. */
async function modules(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const [, next] of (await read(entry)).matchAll(/^import [^'"]*['"](\.[^'"]+)['"]/gm)) await modules(new URL(next, `file:///${entry}`).pathname.slice(1), seen);
  return seen;
}

test('página: cada módulo se pide desde el principio, ni falta ni sobra ninguno', async () => {
  for (const [page, entry] of [['index.html', 'app.js'], ['aportar.html', 'aportar.js']]) {
    const listed = [...(await read(page)).matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(listed.sort(), [...(await modules(entry))].filter((f) => f !== entry).sort(), page);
  }
});

test('página: idioma, descripción, título y ampliación permitida', async () => {
  for (const page of ['index.html', 'aportar.html']) {
    const html = await read(page);
    assert.match(html, /<html lang="es">/); assert.match(html, /<title>[^<]+<\/title>/); assert.match(html, /name="description" content="[^"]{40,160}"/);
    assert.doesNotMatch(html, /user-scalable=no|maximum-scale/, 'quien ve poco tiene que poder ampliar');
  }
});

const light = (hex) => { const [r, g, b] = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('colores: todo texto se lee sobre los fondos de la página (4,5 a 1 o más)', async () => {
  for (const file of ['styles.css', 'aportar.css']) {
    const css = await read(file), color = Object.fromEntries([...css.matchAll(/--([\w-]+): #([0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
    for (const text of ['ink', 'soft', 'faint', 'note', 'bad']) for (const ground of ['paper', 'card', 'fill']) {
      if (color[text] && color[ground]) assert.ok(contrast(color[text], color[ground]) >= 4.5, `${file}: ${text} sobre ${ground}, ${contrast(color[text], color[ground]).toFixed(2)}`);
    }
  }
});

test('móvil: botones de 44 px y campos con letra de 16 px', async () => {
  const css = await read('styles.css'), touch = css.slice(css.indexOf('@media (pointer: coarse), (max-width: 900px)'));
  assert.match(touch, /\.pill > button, \.segmented button[^{]*\{ min-height: 44px/); assert.match(touch, /\.field select, \.field textarea[^{]*\{ font-size: 16px/);
});
