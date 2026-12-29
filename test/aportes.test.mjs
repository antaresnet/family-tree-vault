import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, anniversaries, buildIndex, descendantsOf, validate } from '../public/lib/model.js';
import { cleanAporte, compareFacts, easyName, easyOps, halfKnown, kinFor, openQuestions, opsFor, readers } from '../public/lib/aportes.js';
import { circleLayout, familyTrees, lifeRows, linksOf, livesOf, treeLayout } from '../public/lib/layouts.js';
import { pointOf } from '../public/lib/gazetteer.js';

const link = (id, role) => ({ id, role, status: 'confirmed' });
const data = () => ({
  meta: { title: 'Prueba', root: 'yo' }, documents: [], stories: [], chapters: [], places: [{ id: 'l-1', name: 'Mérida', region: 'Yucatán' }],
  people: [{ id: 'yo', given: 'PABLO', surname: 'PÉREZ DE LA ROSA', sex: 'M', living: true, birth: { date: '1990-05-04' }, parents: [link('pa', 'father'), link('ma', 'mother')] }, { id: 'pa', given: 'Juan', sex: 'M', living: true, parents: [link('ab', 'father')] }, { id: 'ma', given: 'Eva', sex: 'F', living: true, parents: [] }, { id: 'ab', given: 'Elías', sex: 'M', parents: [] }, { id: 'tio', given: 'Raúl', sex: 'M', living: true, parents: [link('ab', 'father')] }, { id: 'yerno', given: 'Hugo', sex: 'M', living: true, parents: [] }, { id: 'suelta', given: 'Sin enlazar', parents: [] }],
  unions: [{ id: 'u-1', partners: ['pa', 'ma'] }],
});
const sent = (raw) => ({ ...cleanAporte({ name: 'Raúl', ...raw }), id: 'a-0001', at: '2026-12-26T10:00:00Z', status: 'nuevo' });
const accept = (raw, keys) => { const d = data(), a = sent(raw), ops = opsFor(buildIndex(d), a, keys), out = applyOps(d, ops).data; assert.deepEqual(validate(out).filter((f) => f.level === 'error'), []); return { out, ix: buildIndex(out), ops }; };

test('aportes: se limpia lo que llega y se explica lo que falta', () => {
  const a = cleanAporte({ kind: 'datos', person: 'ab', name: ' Raúl ', facts: { birthDate: '~1920', raro: 'x', sex: 'constructor', occupation: 'Panadero\u0000' }, status: 'aceptado', files: ['../x.jpg', 'a.html', 'foto-1.jpg'], source: '__proto__' });
  assert.deepEqual(a, { kind: 'datos', person: 'ab', facts: { birthDate: '~1920', occupation: 'Panadero' }, files: ['foto-1.jpg'], name: 'Raúl' });
  for (const [raw, says] of [[null, /entiende/], [{ kind: 'toString' }, /entiende/], [{ kind: 'datos', person: 'ab' }, /nombre/], [{ kind: 'datos', person: 'ab', name: 'R' }, /nada/], [{ kind: 'foto', name: 'R' }, /foto/], [{ kind: 'datos', person: 'ab', name: 'R', facts: { birthDate: 'ayer' } }, /fecha/]]) assert.throws(() => cleanAporte(raw), says);
});

test('aportes: los datos aceptados quedan respaldados por un testimonio', () => {
  const { ix } = accept({ kind: 'datos', person: 'ab', facts: { birthDate: '1921', birthPlace: 'merida, yucatan', living: 'no', occupation: 'Panadero' }, text: 'Horneaba de noche.', source: 'contado', teller: 'la tía Elvira' });
  const p = ix.people.get('ab'), doc = ix.documents.get('d-0001');
  assert.deepEqual(p.birth, { date: '1921', place: 'l-1', docs: ['d-0001'] }); assert.deepEqual(p.death, { docs: ['d-0001'] }); assert.equal(p.occupation, 'Panadero');
  assert.equal(doc.type, 'testimonio'); assert.match(doc.archive, /Raúl/); assert.match(doc.summary, /Horneaba de noche/); assert.match(doc.summary, /tía Elvira/); assert.deepEqual(doc.people, ['ab']);
});

test('aportes: lo que contradice al árbol no lo pisa, se anota', () => {
  const raw = { kind: 'datos', person: 'yo', facts: { birthDate: '1991', occupation: 'Ingeniero' } }, rows = compareFacts(buildIndex(data()), sent(raw));
  assert.deepEqual(rows.map((r) => [r.key, r.state]), [['birthDate', 'distinto'], ['occupation', 'nuevo']]);
  const p = accept(raw, ['occupation']).ix.people.get('yo');
  assert.equal(p.birth.date, '1990-05-04'); assert.equal(p.occupation, 'Ingeniero'); assert.match(p.notes, /Según Raúl .*1991/);
});

test('aportes: cada parentesco nuevo queda enlazado con su certeza', () => {
  const add = (person, relation, more = {}) => accept({ kind: 'familiar', person, relation, facts: { given: 'Nueva', ...more.facts }, source: more.source }).ix;
  let ix = add('ab', 'mother', { source: 'vivido' });
  assert.deepEqual(ix.people.get('ab').parents, [{ id: 'p-0001', role: 'mother', status: 'confirmed', docs: ['d-0001'] }]); assert.equal(ix.people.get('p-0001').sex, 'F');
  ix = add('pa', 'child', { source: 'duda' });
  assert.deepEqual(ix.people.get('p-0001').parents.map((l) => [l.id, l.role, l.status]), [['pa', 'father', 'hypothesis'], ['ma', 'mother', 'hypothesis']]);
  assert.deepEqual(add('yo', 'sibling').people.get('p-0001').parents.map((l) => l.id), ['pa', 'ma']);
  const half = accept({ kind: 'familiar', person: 'yo', relation: 'sibling', share: 'pa', facts: { given: 'Nueva' } }).ix;
  assert.deepEqual(half.people.get('p-0001').parents.map((l) => l.id), ['pa'], 'un hermano solo de padre no hereda la madre');
  assert.deepEqual(accept({ kind: 'familiar', person: 'pa', relation: 'child', share: 'other', facts: { given: 'Nueva' } }).ix.people.get('p-0001').parents.map((l) => l.id), ['pa'], 'un hijo de otra pareja tampoco');
  assert.deepEqual(add('tio', 'partner').unionsOf.get('tio')[0].partners, ['tio', 'p-0001']);
  assert.deepEqual(add('pa', 'mother').unionsOf.get('ab')[0].partners, ['ab', 'p-0001']);
  assert.throws(() => add('yo', 'father'), /ya tiene padre/); assert.throws(() => add('ab', 'sibling'), /Añade primero/);
});

test('aportes: fotos, historias y avisos de error', () => {
  const photo = accept({ kind: 'foto', files: ['a.jpg', 'b.jpg'], people: ['ab', 'no-existe'], others: 'La vecina', paper: 'foto', date: '~1950', place: 'Trujillo, Cáceres' }).ix;
  const doc = photo.documents.get('d-0001');
  assert.equal(doc.type, 'foto'); assert.equal(doc.file, 'a.jpg'); assert.deepEqual(doc.pages, ['b.jpg']); assert.deepEqual(doc.people, ['ab']); assert.equal(photo.places.get(doc.place).name, 'Trujillo');
  const story = accept({ kind: 'historia', text: 'Cruzó la sierra a pie.', people: ['ab'], date: '1944' }).ix;
  assert.equal(story.stories.get('s-0001').body, 'Cruzó la sierra a pie.'); assert.deepEqual(story.stories.get('s-0001').docs, ['d-0001']);
  assert.deepEqual(opsFor(buildIndex(data()), sent({ kind: 'error', person: 'ab', text: 'No se llamaba así' })), []);
});

test('preguntas: lo cercano primero, sin repetir persona ni preguntar lo sabido', () => {
  const ix = buildIndex(data()), all = openQuestions(ix, 'yo'), keys = all.map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length); assert.ok(!keys.some((k) => k.startsWith('yo:'))); assert.ok(keys.includes('ab:living')); assert.ok(keys.includes('pa:mother')); assert.ok(!keys.includes('pa:father'));
  assert.equal(new Set(all.slice(0, 3).map((q) => q.person)).size, 3);
  // Si quien lee está en el árbol, lo primero es lo que sabe seguro: lo suyo.
  assert.equal(openQuestions(ix, 'yo', true)[0].person, 'yo'); assert.match(openQuestions(ix, 'yo', true)[0].text, /naciste/);
});

/** Raúl tiene tres hijos y solo se le conoce a él; Eva, su pareja, ya está en el árbol. Olmo tiene una hija y no se sabe su sexo. */
const cousins = () => {
  const kid = (id, given, sex, parents, more) => ({ id, given, sex, living: true, parents, ...more }), d = data();
  return { ...d, unions: [...d.unions, { id: 'u-2', partners: ['tio', 'eva'] }], people: [...d.people, kid('eva', 'EVA', 'F', []), kid('p1', 'ANA MARÍA', 'F', [link('tio', 'father')], { surname: 'PÉREZ' }), kid('p2', 'Bruno', 'M', [link('tio', 'father')]), kid('p3', 'Sol', 'F', [link('tio', 'father')]), { id: 'olmo', given: 'Olmo', sex: 'U', parents: [] }, kid('p4', 'Iris', 'F', [{ id: 'olmo' }])] };
};

test('preguntas: por la madre de varios hermanos se pregunta una sola vez', () => {
  const ix = buildIndex(cousins()), of = (all) => all.filter((q) => q.of === 'tio');
  const [q, ...more] = of(openQuestions(ix, 'yo', true));
  assert.equal(more.length, 0); assert.equal(q.text, '¿Cómo se llama la madre de Ana, Bruno y Sol?'); assert.deepEqual([q.person, q.ask, q.kids], ['p1', 'mother', ['p1', 'p2', 'p3']]);
  // Quien ya se ha contestado no vuelve a salir, y con uno solo se dice su nombre entero.
  assert.equal(of(openQuestions(ix, 'yo', true, new Set(['p2:mother', 'p3:mother'])))[0].text, '¿Cómo se llama la madre de Ana María Pérez?');
  assert.deepEqual(of(openQuestions(ix, 'yo', true, new Set(['p1:mother', 'p2:mother', 'p3:mother']))), []);
  // A uno de los hermanos se le pregunta por la suya; a su padre, también.
  const mine = of(openQuestions(ix, 'p2', true))[0]; assert.equal(mine.text, '¿Cómo se llama tu madre?'); assert.deepEqual(mine.kids, ['p2', 'p1', 'p3']);
  assert.ok(of(openQuestions(ix, 'tio', true)).length); assert.equal(of(openQuestions(ix, 'tio', false)).length, 0);
  // Si no se sabe cuál de los dos falta, no se pregunta al azar.
  assert.equal(halfKnown(ix, 'olmo'), null); assert.equal(halfKnown(ix, 'pa'), null);
  const many = cousins(); many.people.push(...['Noa', 'Teo'].map((given) => ({ id: given, given, sex: 'M', parents: [link('tio', 'father')] })));
  assert.equal(of(openQuestions(buildIndex(many), 'yo', true))[0].text, '¿Cómo se llama la madre de Ana, Bruno y 3 más?');
});

test('aportes: una madre puede serlo de varios hermanos, nueva o ya en el árbol', () => {
  const d = cousins(), ix = buildIndex(d), say = (raw) => sent({ kind: 'familiar', person: 'p1', relation: 'mother', source: 'vivido', ...raw });
  const after = (a) => { const ops = easyOps(d, ix, a); assert.ok(ops, 'entra sin revisión'); return buildIndex(applyOps(d, ops).data); }, mum = (x, id) => x.people.get(id).parents.find((l) => l.role === 'mother')?.id;
  const fresh = after(say({ people: ['p2', 'p1', 'no-existe'], facts: { given: 'Rosa', surname: 'Gil' } }));
  assert.deepEqual(['p1', 'p2', 'p3'].map((id) => mum(fresh, id)), ['p-0001', 'p-0001', undefined], 'solo de quienes se ha dicho'); assert.equal(fresh.people.size, ix.people.size + 1);
  assert.deepEqual([...fresh.unions.values()].filter((u) => u.partners.includes('p-0001')).map((u) => u.partners), [['tio', 'p-0001']], 'una sola pareja');
  assert.match(fresh.documents.get('d-0001').summary, /Es la madre de Ana María Pérez y Bruno\./); assert.deepEqual(fresh.documents.get('d-0001').people, ['p-0001', 'p1', 'p2']);
  // Elegir a quien ya está solo la enlaza: ni la repite, ni repite la pareja, ni cambia sus datos.
  const a = say({ found: 'eva', people: ['p2', 'p3'], facts: { given: 'Otra' } }); assert.equal(a.facts, undefined);
  const known = after(a); assert.deepEqual(['p1', 'p2', 'p3'].map((id) => mum(known, id)), ['eva', 'eva', 'eva']); assert.equal(known.people.size, ix.people.size); assert.equal(known.unions.size, ix.unions.size); assert.deepEqual(known.people.get('eva'), ix.people.get('eva'));
  // Una «Eva» nueva cuando el padre ya tiene una pareja Eva parece la misma: que lo mire alguien.
  assert.equal(easyOps(d, ix, say({ facts: { given: 'Eva', surname: 'Ruiz' } })), null);
  // Si a alguno ya le han puesto madre, espera revisión, y al aceptarlo no se le cambia.
  const later = { ...d, people: d.people.map((p) => (p.id === 'p2' ? { ...p, parents: [...p.parents, link('ma', 'mother')] } : p)) }, lx = buildIndex(later), b = say({ people: ['p2', 'p3'], facts: { given: 'Rosa' } });
  assert.equal(easyOps(later, lx, b), null); const out = buildIndex(applyOps(later, opsFor(lx, b)).data); assert.deepEqual(['p1', 'p2', 'p3'].map((id) => mum(out, id)), ['p-0001', 'ma', 'p-0001']);
  assert.throws(() => opsFor(ix, say({ found: 'nadie' })), /ya no está/); assert.throws(() => sent({ kind: 'familiar', person: 'p1', relation: 'child', found: 'eva' }), /Falta el nombre/);
});

test('nombres y parentescos fáciles de leer', () => {
  assert.equal(easyName('PABLO PÉREZ DE LA ROSA'), 'Pablo Pérez de la Rosa'); assert.equal(easyName('Ana McCoy'), 'Ana McCoy'); assert.equal(easyName(undefined), '');
  const ix = buildIndex(data());
  assert.equal(kinFor(ix, 'yo', 'ab', true), 'tu abuelo'); assert.equal(kinFor(ix, 'yo', 'ab', false), 'abuelo de Pablo'); assert.equal(kinFor(ix, 'yo', 'yo', false), '');
});

test('dibujos: cada persona sale una vez y nadie se pierde', () => {
  const ix = buildIndex(data()), family = familyTrees(ix, 'yo');
  assert.equal(family.nodes.size, 7);
  for (const spots of [treeLayout(family), circleLayout(family)]) { assert.equal(spots.size, 7); const seen = [...spots.values()].map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`); assert.equal(new Set(seen).size, 7); }
  assert.ok(linksOf(ix, family).every((l) => family.nodes.has(l.a) && family.nodes.has(l.b)));
  const lives = livesOf(ix, 2026);
  assert.equal(lives.get('yo').from, 1990); assert.equal(lives.get('yo').to, 2026); assert.ok(lives.get('pa').guessFrom && lives.get('pa').from < 1990); assert.ok(!lives.has('suelta'));
  assert.equal(new Set(lifeRows(family.nodes, lives)).size, lives.size);
});

test('dibujos: con varias parejas, cada hijo queda unido a su padre y a su madre', () => {
  const kid = (id, father, mother) => ({ id, given: id, parents: [{ id: father, role: 'father' }, { id: mother, role: 'mother' }] }), who = (id) => ({ id, given: id, parents: [] });
  const people = [who('pa'), who('ma'), who('ex1'), who('ex2'), who('novio'), kid('de2', 'pa', 'ex2'), kid('de1', 'pa', 'ex1'), kid('hermana', 'pa', 'ma'), kid('yo', 'pa', 'ma'), kid('otro2', 'pa', 'ex2'), kid('sobrina', 'novio', 'hermana')];
  const unions = [['pa', 'ma'], ['pa', 'ex1'], ['pa', 'ex2'], ['novio', 'hermana']].map((partners, i) => ({ id: `u${i}`, partners }));
  const ix = buildIndex({ meta: { root: 'yo' }, people, unions, documents: [], places: [], stories: [], chapters: [] }), family = familyTrees(ix, 'yo'), links = linksOf(ix, family), x = treeLayout(family);
  const to = (id) => links.filter((l) => l.b === id && l.kind === 'parent').map((l) => [l.a, l.a2].filter(Boolean).join('+')).sort();
  assert.deepEqual(to('hermana'), ['ma', 'pa']); assert.deepEqual(to('de1'), ['ex1', 'pa']); assert.deepEqual(to('de2'), ['ex2', 'pa']); assert.deepEqual(to('yo'), ['ma', 'pa']);
  // Una pareja sola y junta sigue con una única línea que sale de entre los dos.
  assert.deepEqual(to('sobrina'), ['novio+hermana']);
  // Los hijos de cada madre van juntos y en el mismo orden que ellas; quien está más allá de otra pareja se une por encima.
  assert.ok(x.get('ex2').x < x.get('ex1').x && x.get('ex1').x < x.get('pa').x);
  assert.ok(Math.max(x.get('de2').x, x.get('otro2').x) < x.get('de1').x && x.get('de1').x < x.get('hermana').x && x.get('hermana').x < x.get('yo').x);
  assert.deepEqual(links.filter((l) => l.kind === 'partner').map((l) => l.over), [0, 0, 1, 0]);
  assert.equal(circleLayout(family).size, people.length);
});

test('descendientes y aniversarios', () => {
  const ix = buildIndex(data());
  assert.deepEqual(descendantsOf(ix, 'ab').map((r) => [...r].sort()), [['pa', 'tio'], ['yo']]);
  assert.deepEqual(anniversaries(ix, new Date(2026, 4, 1), 7).map((e) => [e.people[0], e.wait, e.years]), [['yo', 3, 36]]);
  assert.deepEqual(anniversaries(ix, new Date(2026, 3, 1), 7), []);
});

test('lugares conocidos: solo si no hay duda', () => {
  assert.equal(pointOf({ name: 'Maturín', region: 'Monagas' })?.guessed, true); assert.equal(pointOf({ name: 'Maturín', region: 'Málaga' }), null); assert.deepEqual(pointOf({ name: 'X', lat: 1, lon: 2 }), { lat: 1, lon: 2, guessed: false }); assert.equal(pointOf(null), null);
});

test('solo se ofrece «¿eres tú?» a quien puede estar leyendo', () => {
  const people = [{ id: 'yo', given: 'Ana', sex: 'F', living: true, birth: { date: '1990' }, parents: [link('ma', 'mother')] }, { id: 'ma', given: 'Eva', sex: 'F', parents: [link('ab', 'mother')] }, { id: 'ab', given: 'Luz', sex: 'F', parents: [link('bis', 'mother')] }, { id: 'bis', given: 'Paz', sex: 'F', parents: [] }, { id: 'tio', given: 'Leo', sex: 'M', death: {}, parents: [] }];
  assert.deepEqual(readers(buildIndex({ ...data(), people, unions: [] })).map((p) => p.id), ['yo', 'ma', 'ab']);
});

test('un lugar ya guardado no se duplica por escribirlo más corto', () => {
  const base = data(), said = { id: 'a-1', kind: 'datos', name: 'Eva', at: '2026-01-02', person: 'yo', source: 'vivido' }, places = [{ id: 'l-1', name: 'Ronda', region: 'Málaga, España' }, { id: 'l-2', name: 'Mérida', region: 'Yucatán, México' }, { id: 'l-3', name: 'Mérida', region: 'España' }];
  const ix = buildIndex({ ...base, places }), where = (birthPlace) => opsFor(ix, { ...said, facts: { birthPlace } }).filter((o) => o.collection === 'places').length;
  assert.equal(where('Ronda, Málaga'), 0); assert.equal(where('ronda'), 0); assert.equal(where('Mérida, España'), 0);
  assert.equal(where('Mérida'), 1, 'con dos Méridas no se adivina'); assert.equal(where('Ronda Viejo'), 1);
});
