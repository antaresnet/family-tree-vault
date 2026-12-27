import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('mapa: quien cruza la línea de cambio de fecha se dibuja seguido', async () => {
  const { unwrap } = await import('../public/views/places.js');
  assert.deepEqual(unwrap([[170, 60], [179, 61], [-179, 62], [-170, 63], [-179, 60], [179, 59], [170, 60]]).map((p) => p[0]), [170, 179, 181, 190, 181, 179, 170]);
  assert.deepEqual(unwrap([[-170, 60], [-179, 61], [179, 62], [30, 60], [179, 58], [-179, 59], [-170, 60]]).map((p) => p[0]), [190, 181, 179, 30, 179, 181, 190], 'aunque empiece al otro lado');
  const plain = [[-60, 0], [-50, 5], [-55, 9], [-60, 0]]; assert.deepEqual(unwrap(plain), plain);
  const pole = [[-180, -80], [0, -70], [180, -80], [180, -90], [-180, -90]]; assert.equal(unwrap(pole), pole, 'la Antártida se deja como viene');
});

test('mapa: el archivo del mundo tiene la forma que se dibuja y los nombres en español', async () => {
  const w = JSON.parse(await readFile(new URL('../public/vendor/world.json', import.meta.url), 'utf8')), names = w.objects.countries.geometries.map((g) => g.properties.name);
  assert.ok(w.transform.scale.length === 2 && w.arcs.length > 1000 && names.length > 200);
  for (const n of ['Venezuela', 'España', 'Estados Unidos', 'Panamá', 'Trinidad y Tobago']) assert.ok(names.includes(n), n);
});
