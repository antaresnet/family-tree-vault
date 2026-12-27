// Cómo se enlaza a un pariente, nuevo o que ya estaba en el árbol. Lógica pura: dice qué hay que guardar y nunca quita un vínculo.
import { closeFamily, easyName, fullName } from './model.js';

const WORD = { father: 'padre', mother: 'madre' };
const byRole = (x) => ({ M: 'father', F: 'mother' })[x?.sex];
const name = (p) => easyName(fullName(p));
/** Sus padres conocidos, con el papel de cada uno: el que está escrito o, si no, el que dice su sexo. */
const known = (ix, p) => (p.parents ?? []).filter((l) => ix.people.has(l.id)).map((l) => ({ ...l, role: l.role ?? byRole(ix.people.get(l.id)) }));

/** El otro padre o madre de `child`, además de `id`. null si no se sabe. */
export const otherParent = (ix, child, id) => ix.people.get(known(ix, child).find((l) => l.id !== id)?.id) ?? null;
/** Hijos de los que solo se conoce a uno de sus padres, que es esta persona. */
export const childrenOfOne = (ix, id) => closeFamily(ix, id).children.filter((c) => !otherParent(ix, c, id));
/** Hijos agrupados por el otro padre o madre, en el orden de sus parejas: [{ other, children }]. Los que no lo tienen, al final. */
export function childrenByPartner(ix, id) {
  const { partners, children } = closeFamily(ix, id), groups = new Map([...partners.map((x) => [x.person.id, []]), [null, []]]);
  for (const c of children) groups.get(otherParent(ix, c, id)?.id ?? null).push(c);
  return [...groups].filter(([, list]) => list.length).map(([other, list]) => ({ other: ix.people.get(other) ?? null, children: list }));
}
/** De un medio hermano, el padre o la madre que no comparte: { role, person }. null si es hermano de los dos o no se sabe. */
export function apartFrom(ix, id, sibling) {
  const mine = new Set((ix.people.get(id)?.parents ?? []).map((l) => l.id)), theirs = known(ix, sibling);
  const apart = theirs.some((l) => mine.has(l.id)) && theirs.find((l) => !mine.has(l.id));
  return apart && known(ix, ix.people.get(id)).some((l) => l.role === apart.role) ? { role: apart.role, person: ix.people.get(apart.id) } : null;
}

/** Los padres de `child` con uno más. Si ya estaba, no cambia nada; si su sitio lo ocupa otra persona, se explica. */
export function withParent(ix, child, link) {
  const have = child.parents ?? [], now = known(ix, child);
  if (link.id === child.id) throw new Error('Una persona no puede ser su propio progenitor');
  if (have.some((l) => l.id === link.id)) return have;
  // De quien no tiene escrito el sexo, el papel que queda libre.
  const role = link.role ?? { father: 'mother', mother: 'father' }[now.length === 1 ? now[0].role : ''];
  const taken = now.find((l) => l.role && l.role === role) ?? (now.length >= 2 ? now[0] : null);
  if (taken) throw new Error(`${name(child)} ya tiene ${WORD[taken.role] ?? 'padre y madre'} en el árbol: ${name(ix.people.get(taken.id))}. Si no es correcto, cámbialo en su ficha: Editar › Padres y pruebas.`);
  return [...have, { ...link, ...(role && { role }) }];
}

/**
 * Qué guardar al añadir a `base` un pariente. `person` es su ficha; `found`, si ya estaba en el árbol (entonces no se toca nada más de ella).
 * share: con quién se comparte ('both' u 'other', o el id de uno). kids: hijos de base que lo son también de su nueva pareja.
 */
export function relate(ix, { base, kind, person, found = false, share, kids = [], status = 'probable', docs = [], unionId }) {
  if (person.id === base.id) throw new Error('Has elegido a la misma persona');
  const link = (to, role = byRole(to)) => ({ id: to.id, ...(role && { role }), status, ...(docs.length && { docs }) });
  const couple = (a, b) => ((ix.unionsOf.get(a.id) ?? []).some((u) => u.partners.includes(b.id)) ? [] : [{ collection: 'unions', item: { id: unionId, partners: [a.id, b.id] } }]);
  const parents = (child, links) => { const next = links.toSorted((a, b) => !a.role - !b.role).reduce((c, l) => ({ ...c, parents: withParent(ix, c, l) }), child); return next.parents === child.parents ? [] : [{ collection: 'people', item: next }]; };
  // Una ficha nueva se guarda siempre, aunque no cambien sus padres.
  const fresh = found ? [] : [{ collection: 'people', item: person }];
  let ops;
  if (kind === 'father' || kind === 'mother') {
    const other = ix.people.get(known(ix, base).find((l) => l.role !== kind)?.id);
    ops = [...parents(base, [link(person, kind)]), ...(other && other.id !== person.id ? (kind === 'father' ? couple(person, other) : couple(other, person)) : []), ...fresh];
  } else if (kind === 'partner') ops = [...couple(base, person), ...fresh, ...kids.flatMap((id) => parents(ix.people.get(id), [link(person)]))];
  else {
    const other = kind === 'child' && ix.people.get(share);
    const links = kind === 'child' ? [link(base), ...(other ? [link(other)] : [])] : (base.parents ?? []).filter((l) => !share || share === 'both' || l.id === share).map(({ docs: _, note, ...l }) => l);
    const changed = parents(person, links);
    ops = changed.length ? changed : fresh;
  }
  if (!ops.length) throw new Error({ partner: `${name(base)} y ${name(person)} ya figuran como pareja.`, child: `${name(person)} ya figura como hijo o hija de ${name(base)}.`, sibling: `${name(person)} ya comparte esos padres con ${name(base)}.` }[kind] ?? `${name(person)} ya figura como ${WORD[kind]} de ${name(base)}.`);
  return ops;
}
