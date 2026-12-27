import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, formatDate, readHumanDate, lifespan, yearOf, dateOrder } from '../public/lib/dates.js';
import { buildIndex, buildSlots, closeFamily, kinship, linesTo, validate, eventsOf, search } from '../public/lib/model.js';
import { importGedcom, exportGedcom, presumedLiving, dateFromGedcom, dateToGedcom } from '../public/lib/gedcom.js';

const P = (id, sex, father, mother, extra = {}) => ({ id, given: id, surname: 'X', sex, parents: [father && { id: father, role: 'father', status: 'confirmed', docs: ['d'] }, mother && { id: mother, role: 'mother', status: 'confirmed', docs: ['d'] }].filter(Boolean), ...extra });
const wrap = (people, more = {}) => ({ meta: { root: 'yo' }, people, unions: [], documents: [{ id: 'd', title: 'Acta', archive: 'Archivo' }], places: [], stories: [], chapters: [], ...more });

test('fechas: lectura, escritura y orden', () => {
  assert.equal(formatDate('1875-03-12', { long: true }), '12 de marzo de 1875');
  assert.equal(formatDate('~1875'), 'c. 1875');
  assert.equal(formatDate('1870/1880'), 'entre 1870 y 1880');
  for (const bad of ['1875-13', '1875-02-31', '1880/1870', '12 marzo', '1/2/3']) assert.equal(parseDate(bad), null, bad);
  for (const [human, stored] of [['12/03/1875', '1875-03-12'], ['12 de marzo de 1875', '1875-03-12'], ['marzo 1875', '1875-03'], ['Setiembre de 1901', '1901-09'], ['hacia 1875', '~1875'], ['c. 1875', '~1875'], ['Después de 1810', '>1810'], ['antes de marzo de 1810', '<1810-03'], ['entre 1870 y 1880', '1870/1880'], ['', '']]) assert.equal(readHumanDate(human).value, stored, human);
  assert.ok(readHumanDate('32/03/1875').error);
  assert.ok(readHumanDate('el año pasado').error);
  assert.ok(dateOrder('<1875') < dateOrder('1875') && dateOrder('1875') < dateOrder('1875-02'));
  assert.equal(yearOf('1870/1880'), 1875);
  assert.equal(lifespan({ birth: { date: '~1635' }, death: { date: '~1693' } }), 'c. 1635 – c. 1693');
});

const clan = wrap([
  P('yo', 'M', 'pa', 'ma'), P('hermana', 'F', 'pa', 'ma'), P('sobrino', 'M', null, 'hermana'),
  P('pa', 'M', 'abuelo', 'abuela'), P('ma', 'F'), P('tia', 'F', 'abuelo', 'abuela'), P('primo', 'M', null, 'tia'), P('hijoPrimo', 'M', 'primo'),
  P('abuelo', 'M', 'bis'), P('abuela', 'F'), P('bis', 'M', 'tatara'), P('tatara', 'M', 'cuarto'), P('cuarto', 'M'), P('tiaAbuela', 'F', 'bis'), P('tioSeg', 'M', null, 'tiaAbuela'), P('primoSeg', 'F', 'tioSeg'),
  P('esposaPrimo', 'F'), P('extra', 'F'), P('hija', 'F', 'yo'),
], { unions: [{ id: 'u', partners: ['primo', 'esposaPrimo'] }] });

test('parentescos en español', () => {
  const ix = buildIndex(clan);
  const expected = { yo: 'Tú', pa: 'padre', abuela: 'abuela', bis: 'bisabuelo', tatara: 'tatarabuelo', cuarto: '4.º abuelo', hermana: 'hermana', sobrino: 'sobrino', tia: 'tía', tiaAbuela: 'tía abuela', primo: 'primo hermano', tioSeg: 'tío segundo', primoSeg: 'prima segunda', hijoPrimo: 'sobrino segundo', hija: 'hija', extra: '', esposaPrimo: 'pareja de tu primo hermano' };
  for (const [id, label] of Object.entries(expected)) assert.equal(kinship(ix, 'yo', id), label, id);
});

test('celdas del abanico: sin solapes y con huecos para completar', () => {
  const ix = buildIndex(clan), slots = buildSlots(ix, 'yo');
  const gens = Map.groupBy(slots, (s) => s.gen);
  for (const [gen, list] of gens) {
    list.sort((a, b) => a.t0 - b.t0);
    for (let i = 1; i < list.length; i++) assert.ok(list[i].t0 >= list[i - 1].t1 - 1e-12, `gen ${gen}`);
  }
  assert.equal(gens.get(2).length, 4);
  assert.equal(slots.find((s) => s.id === 'pa').t1, 0.5);
  assert.ok(slots.some((s) => !s.id && s.gen === 2 && s.child.id === 'ma'));
});

test('parientes casados entre sí: varias líneas; ciclos: no se cuelga', () => {
  const twice = buildIndex(wrap([P('yo', 'M', 'a', 'b'), P('a', 'M', 'z'), P('b', 'F', 'z'), P('z', 'M')]));
  assert.equal(linesTo(twice, 'yo', 'z').length, 2);
  assert.equal(buildSlots(twice, 'yo').filter((s) => s.id === 'z').length, 2);
  const loop = wrap([P('yo', 'M', 'a'), P('a', 'M', 'b'), P('b', 'M', 'a')]);
  assert.ok(buildSlots(buildIndex(loop), 'yo').length < 30);
  assert.ok(validate(loop).some((f) => f.code === 'ciclo'));
});

test('validación: detecta lo imposible y respeta lo aproximado', () => {
  const codes = (people, more) => validate(wrap(people, more)).map((f) => f.code);
  assert.deepEqual(codes([P('yo', 'M', 'a', null, { birth: { date: '1900' } }), P('a', 'M', null, null, { birth: { date: '1870' }, death: { date: '1950' } })]), []);
  assert.ok(codes([P('yo', 'M', 'a', null, { birth: { date: '1900' } }), P('a', 'M', null, null, { birth: { date: '1895' } })]).includes('cronologia'));
  assert.ok(codes([P('yo', 'M', null, 'a', { birth: { date: '1900-05' } }), P('a', 'F', null, null, { death: { date: '1890' } })]).includes('cronologia'));
  assert.deepEqual(codes([P('yo', 'M', 'a', null, { birth: { date: '~1900' } }), P('a', 'M', null, null, { birth: { date: '~1886' } })]), []);
  assert.ok(codes([P('yo', 'M', 'fantasma')]).includes('referencia'));
  assert.ok(codes([{ id: 'yo', parents: [{ id: 'a', status: 'confirmed' }] }, { id: 'a' }]).includes('sin-fuente'));
  assert.ok(codes([P('yo', 'M')], { chapters: [{ id: 'c', title: 'C', body: 'Texto.[^nada]' }] }).includes('referencia'));
});

test('hechos y búsqueda sin tildes', () => {
  const ix = buildIndex(wrap([P('yo', 'M', null, null, { given: 'José María', surname: 'Núñez', birth: { date: '1900' }, death: { date: '1970' }, events: [{ type: 'migration', date: '1925' }] })]));
  assert.deepEqual(eventsOf(ix, 'yo').map((e) => e.type), ['birth', 'migration', 'death']);
  assert.equal(search(ix, 'nunez jose')[0].item.id, 'yo');
  assert.deepEqual(search(ix, 'zzz'), []);
});

const GED = `0 HEAD
1 CHAR UTF-8
0 @S1@ SOUR
1 TITL Libro de bautismos
0 @I1@ INDI
1 NAME María /Pérez/
1 SEX F
1 BIRT
2 DATE ABT 1901
2 PLAC Villa Ficticia, Provincia, País
2 SOUR @S1@
1 NOTE Primera línea
2 CONT segunda línea
0 @I2@ INDI
1 NAME Juan /Pérez/
1 SEX M
1 BIRT
2 DATE BET 1870 AND 1872
1 DEAT Y
0 @F1@ FAM
1 HUSB @I2@
1 CHIL @I1@
0 TRLR`;

test('GEDCOM: importar, exportar y volver a importar', () => {
  assert.equal(dateFromGedcom('12 MAR 1875'), '1875-03-12');
  for (const d of ['~1901', '<1875-03', '1870/1872', '1875-03-12']) assert.equal(dateFromGedcom(dateToGedcom(d)), d);
  const a = importGedcom(GED), maria = a.people[0];
  assert.equal(maria.given, 'María');
  assert.equal(maria.surname, 'Pérez');
  assert.equal(maria.birth.date, '~1901');
  assert.equal(maria.notes, 'Primera línea\nsegunda línea');
  assert.deepEqual(maria.parents, [{ id: a.people[1].id, role: 'father', status: 'probable' }]);
  assert.equal(a.places[0].region, 'Provincia, País');
  assert.deepEqual(a.documents[0].people, [maria.id]);
  const b = importGedcom(exportGedcom(a));
  assert.equal(b.people[0].birth.date, '~1901');
  assert.equal(b.people[0].parents.length, 1);
  assert.equal(b.people[0].notes, maria.notes);
});

test('GEDCOM: por defecto no revela datos de personas vivas', () => {
  const data = wrap([P('yo', 'M', null, null, { given: 'Secreto', living: true, notes: 'privado', birth: { date: '1990-01-02' } })], { documents: [{ id: 'd', title: 'Partida de Secreto', people: ['yo'] }] });
  assert.ok(!/Secreto|privado|1990/.test(exportGedcom(data)));
  assert.match(exportGedcom(data, { includeLiving: true }), /Secreto/);
});

test('GEDCOM: también protege a quien podría seguir vivo aunque no esté marcado', () => {
  const now = new Date().getFullYear();
  const data = wrap([P('yo', 'M', 'padre', null, { living: true }), P('padre', 'M', 'abuelo'), P('abuelo', 'M', 'bis', null, { birth: { date: `~${now - 90}` } }), P('bis', 'M', null, null, { birth: { date: String(now - 125) } })]);
  assert.deepEqual([...presumedLiving(data.people)].sort(), ['abuelo', 'padre', 'yo']);
  const out = exportGedcom(data);
  assert.ok(!/abuelo|padre/.test(out));
  assert.match(out, /NAME bis/);
});

test('familia cercana: pareja, hermanos (también medios) e hijos', () => {
  const ix = buildIndex(wrap([P('yo', 'M', 'pa', 'ma'), P('hermana', 'F', 'pa', 'ma'), P('medio', 'M', 'pa', 'otra'), P('pa', 'M'), P('ma', 'F'), P('otra', 'F'), P('esposa', 'F'), P('ex', 'F'), P('hijo', 'M', 'yo', 'ex')], { unions: [{ id: 'u', partners: ['yo', 'esposa'] }, { id: 'rota', partners: ['yo', 'nadie'] }] }));
  const near = closeFamily(ix, 'yo');
  assert.deepEqual(near.partners.map((x) => [x.person.id, x.union?.id]), [['esposa', 'u'], ['ex', undefined]]);
  assert.deepEqual(near.siblings.map((p) => p.id), ['hermana', 'medio']);
  assert.deepEqual(near.children.map((p) => p.id), ['hijo']);
  assert.deepEqual(closeFamily(ix, 'ma'), { partners: [{ person: ix.people.get('pa'), union: null }], siblings: [], children: [ix.people.get('yo'), ix.people.get('hermana')] });
});
