import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../public/lib/model.js';
import { apartFrom, childrenByPartner, childrenOfOne, relate } from '../public/lib/vinculos.js';

const P = (id, given, sex, ...parents) => ({ id, given, surname: 'Pérez', sex, parents: parents.map(([to, role]) => ({ id: to, role, status: 'confirmed', docs: ['d-1'] })) });
const F = ['papa', 'father'];
const tree = () => buildIndex({
  people: [P('papa', 'Pablo', 'M'), P('mama', 'Marta', 'F'), P('delia', 'Delia', 'F'), P('yo', 'Yo', 'M', F, ['mama', 'mother']), P('elias', 'Elías', 'M', F), P('nora', 'Nora', 'F', F), P('berta', 'Berta', 'F', F, ['delia', 'mother']), P('nadie', 'Alex', 'U')],
  unions: [{ id: 'u-1', partners: ['papa', 'mama'] }, { id: 'u-2', partners: ['papa', 'delia'] }],
});
const go = (kind, base, who, more = {}) => { const ix = tree(), known = typeof who === 'string'; return relate(ix, { base: ix.people.get(base), kind, person: known ? ix.people.get(who) : who, found: known, unionId: 'u-n', ...more }); };
const parents = (ops, id) => ops.find((o) => o.item.id === id)?.item.parents.map((l) => `${l.role}:${l.id}:${l.status}`);

test('vínculos: un hijo que ya estaba gana a su madre sin repetir al padre', () => {
  const ops = go('child', 'papa', 'elias', { share: 'delia' });
  assert.deepEqual(parents(ops, 'elias'), ['father:papa:confirmed', 'mother:delia:probable']);
  assert.deepEqual(ops[0].item.parents[0].docs, ['d-1'], 'el vínculo que ya había conserva su prueba');
  assert.equal(ops.length, 1);
  assert.deepEqual(parents(go('child', 'delia', 'elias', { status: 'confirmed' }), 'elias'), ['father:papa:confirmed', 'mother:delia:confirmed'], 'también desde la ficha de ella');
});
test('vínculos: lo que ya está o no cabe se explica, no se pisa', () => {
  assert.throws(() => go('child', 'papa', 'elias', { share: 'other' }), /ya figura como hijo/);
  assert.throws(() => go('child', 'mama', 'berta'), /ya tiene madre en el árbol: Delia Pérez/);
  assert.throws(() => go('child', 'papa', 'berta', { share: 'mama' }), /ya tiene madre/);
  assert.throws(() => go('sibling', 'yo', 'berta', { share: 'both' }), /ya tiene madre/);
  assert.throws(() => go('sibling', 'yo', 'berta', { share: 'papa' }), /ya comparte esos padres/);
  assert.throws(() => go('partner', 'papa', 'delia'), /ya figuran como pareja/);
  assert.throws(() => go('father', 'elias', 'nadie'), /ya tiene padre/);
  assert.throws(() => go('partner', 'papa', 'papa'), /la misma persona/);
});
test('vínculos: la nueva pareja se une a los hijos que se marcan', () => {
  assert.deepEqual(childrenOfOne(tree(), 'papa').map((c) => c.id), ['elias', 'nora']);
  const ops = go('partner', 'papa', { ...P('eva', 'Eva', 'F') }, { kids: ['elias'] });
  assert.deepEqual(ops.map((o) => `${o.collection}/${o.item.id}`), ['unions/u-n', 'people/eva', 'people/elias']);
  assert.deepEqual(parents(ops, 'elias'), ['father:papa:confirmed', 'mother:eva:probable']);
  assert.deepEqual(parents(go('partner', 'papa', 'nadie', { kids: ['nora'] }), 'nora'), ['father:papa:confirmed', 'mother:nadie:probable'], 'sin sexo escrito, ocupa el sitio libre');
  assert.equal(go('partner', 'papa', 'delia', { kids: ['nora'] }).length, 1, 'si ya eran pareja, solo se enlaza al hijo');
});
test('vínculos: personas nuevas', () => {
  assert.deepEqual(parents(go('child', 'papa', P('n', 'Nuevo', 'M'), { share: 'mama' }), 'n'), ['father:papa:probable', 'mother:mama:probable']);
  assert.deepEqual(parents(go('sibling', 'yo', P('n', 'Nuevo', 'M'), { share: 'papa' }), 'n'), ['father:papa:confirmed']);
  const ops = go('mother', 'elias', P('n', 'Nueva', 'F'));
  assert.deepEqual(parents(ops, 'elias'), ['father:papa:confirmed', 'mother:n:probable']);
  assert.deepEqual(ops.find((o) => o.collection === 'unions').item.partners, ['papa', 'n']);
  assert.ok(ops.some((o) => o.item.id === 'n'));
});
test('vínculos: cada hijo sale con su otro padre o madre', () => {
  const ix = tree();
  assert.deepEqual(childrenByPartner(ix, 'papa').map((g) => [g.other?.id ?? null, g.children.map((c) => c.id)]), [['mama', ['yo']], ['delia', ['berta']], [null, ['elias', 'nora']]]);
  assert.equal(apartFrom(ix, 'yo', ix.people.get('berta')).person.id, 'delia');
  assert.equal(apartFrom(ix, 'yo', ix.people.get('elias')), null, 'si no se sabe quién es, no se dice nada');
});
