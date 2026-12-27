// Dónde va cada persona en los dibujos de «Todos»: círculo, árbol, vidas y mapa. Lógica pura, sin pantalla.
import { closeFamily, parentLinks } from './model.js';
import { dateOrder, yearOf } from './dates.js';

/** Los hijos de cada pareja, juntos y en el mismo orden en que se dibujan esas parejas: así las líneas no se cruzan. */
function byPartner(near, id) {
  const turn = (c) => near.partners.findIndex((x) => c.parents.some((l) => l.id !== id && l.id === x.person.id));
  return [...near.children].sort((a, b) => turn(a) - turn(b));
}
/**
 * Hermanos, del que va más cerca al que va más lejos: primero los de los dos padres y después los medios, cada grupo
 * hacia el lado de su otro padre o madre. `of`: 0 si solo comparten al padre, 1 si solo a la madre, null si a los dos.
 */
function siblingsOf(ix, id, near, right) {
  const mine = parentLinks(ix, ix.people.get(id)).map((l) => l?.id);
  return near.siblings.map((person) => {
    const theirs = person.parents.map((l) => l.id), other = theirs.find((x) => !mine.includes(x) && ix.people.has(x)), of = other ? mine.findIndex((x) => x && theirs.includes(x)) : -1;
    if (of < 0) return { person, of: null, far: 0 };
    return { person, of, far: (of === (right ? 1 : 0) ? 1000 : 1) + closeFamily(ix, mine[of]).partners.findIndex((x) => x.person.id === other) };
  }).sort((a, b) => a.far - b.far);
}

/**
 * Recorre la familia desde la persona central y coloca a cada quien una sola vez.
 * nodo: { id, gen, ring, branch, up: [padre, madre], side: hermanos, mates: parejas, down: hijos }
 *   gen: generaciones por encima (+) o por debajo (−) · ring: grado de parentesco (pasos por la sangre)
 *   of: en los medios hermanos, el progenitor que comparten (0 padre, 1 madre)
 *   branch: 0..3 = la rama de cada abuelo; null = la propia casa o quien entra por matrimonio
 * Devuelve varios árboles si hay gente que no cuelga de la persona central.
 */
export function familyTrees(ix, rootId) {
  const taken = new Set(), at = new Map(), trees = [];
  const free = (list) => list.filter((p) => p && !taken.has(p.id));

  function down(id, gen, ring, branch) {
    const node = { id, gen, ring, branch, up: [], side: [], mates: [], down: [] };
    taken.add(id); at.set(id, node);
    const near = closeFamily(ix, id);
    node.mates = mates(near, node);
    for (const c of free(byPartner(near, id))) if (!taken.has(c.id)) node.down.push(down(c.id, gen - 1, ring + 1, branch));
    return node;
  }
  function mates(near, node) {
    return free(near.partners.map((x) => x.person)).map((p) => {
      const mate = { id: p.id, gen: node.gen, ring: node.ring || 1, branch: null, up: [], side: [], mates: [], down: [] };
      taken.add(p.id); at.set(p.id, mate);
      return mate;
    });
  }
  function grow(id, gen, ring, branch, isMain) {
    const root = { id, gen, ring, branch, direct: true, up: [], side: [], mates: [], down: [] }, line = [root];
    taken.add(id); at.set(id, root);
    // Primero todos los antepasados directos, de cerca a lejos: así nadie queda colgado de una línea lateral.
    for (const n of line) {
      parentLinks(ix, ix.people.get(n.id)).forEach((link, i) => {
        if (!link || !ix.people.has(link.id) || taken.has(link.id)) return;
        const depth = n.gen - gen, side = !isMain ? null : depth === 0 ? i * 2 : depth === 1 ? n.branch + i : n.branch;
        const parent = { id: link.id, gen: n.gen + 1, ring: n.ring + 1, branch: side, direct: true, right: i === 1, up: [], side: [], mates: [], down: [] };
        taken.add(link.id); at.set(link.id, parent);
        n.up[i] = parent; line.push(parent);
      });
    }
    for (const n of line) {
      const near = closeFamily(ix, n.id);
      for (const { person, of } of siblingsOf(ix, n.id, near, n.right)) if (!taken.has(person.id)) n.side.push(Object.assign(down(person.id, n.gen, n.ring + 2, n.branch), { of }));
      n.mates = mates(near, n);
      for (const c of free(byPartner(near, n.id))) if (!taken.has(c.id)) n.down.push(down(c.id, n.gen - 1, n.ring + 1, n.branch));
    }
    return root;
  }

  if (ix.people.has(rootId)) trees.push(grow(rootId, 0, 0, null, true));
  // Familia política y personas sueltas: cada grupo se cuelga de quien ya está colocado, si hay alguien.
  for (;;) {
    const rest = [...ix.people.values()].filter((p) => !taken.has(p.id));
    if (!rest.length) break;
    let pick = null;
    for (const p of rest) {
      const child = (ix.children.get(p.id) ?? []).find((x) => at.has(x)), parent = (p.parents ?? []).find((l) => at.has(l.id))?.id;
      const mate = (ix.unionsOf.get(p.id) ?? []).flatMap((u) => u.partners).find((x) => at.has(x));
      const near = at.get(child ?? parent ?? mate);
      if (near) { pick = [p.id, near.gen + (child ? 1 : parent ? -1 : 0), near.ring + 1]; break; }
    }
    pick ??= [rest[0].id, 0, 1];
    trees.push(grow(pick[0], pick[1], pick[2], null, false));
  }
  return { trees, nodes: at };
}

/**
 * Líneas que se dibujan. En la línea directa, una por cada progenitor. En los demás, si los padres están uno al lado del
 * otro y no hay más parejas, una sola que sale de entre los dos (a y a2), para que una familia numerosa no se convierta
 * en un ovillo; si no, también una por cada uno: con otra pareja en medio, el punto entre los dos cae debajo de quien
 * no es, y con los padres lejos no se ve de quién sale.
 * `over`: parejas que hay entre los dos, para pasar por encima de ellas.
 */
export function linksOf(ix, family) {
  const links = [], couples = new Set();
  const { nodes } = family, spots = treeLayout(family), known = new Map();
  const place = (a, b) => nodes.get(a).mates.findIndex((x) => x.id === b), only = (a, b) => closeFamily(ix, a).partners.every((x) => x.person.id === b);
  function together(a, b) {
    const key = `${a}|${b}`, A = spots.get(a), B = spots.get(b);
    if (!known.has(key)) known.set(key, A.y === B.y && Math.abs(A.x - B.x) < 1.01 && only(a, b) && only(b, a));
    return known.get(key);
  }
  for (const p of ix.people.values()) {
    const parents = (p.parents ?? []).filter((l) => ix.people.has(l.id));
    if (parents.length === 2 && !nodes.get(p.id).direct && together(parents[0].id, parents[1].id)) links.push({ a: parents[0].id, a2: parents[1].id, b: p.id, kind: 'parent' });
    else for (const l of parents) links.push({ a: l.id, b: p.id, kind: 'parent' });
  }
  for (const u of ix.unions.values()) {
    const [a, b] = u.partners ?? [], key = [a, b].sort().join('|');
    if (ix.people.has(a) && ix.people.has(b) && !couples.has(key)) { couples.add(key); links.push({ a, b, kind: 'partner', over: Math.max(0, place(a, b), place(b, a)) }); }
  }
  return links;
}

/* ---------- árbol: contornos por generación que se acercan hasta tocarse ---------- */
const shape = () => ({ spots: [], lo: new Map(), hi: new Map() });
function put(s, id, x, gen) {
  s.spots.push([id, x, gen]);
  s.lo.set(gen, Math.min(s.lo.get(gen) ?? Infinity, x)); s.hi.set(gen, Math.max(s.hi.get(gen) ?? -Infinity, x));
}
const join = (s, other, dx) => { for (const [id, x, gen] of other.spots) put(s, id, x + dx, gen); };
/** Lo que hay que mover `b` a la derecha para que quede después de `a` en todas las generaciones que comparten. */
function clear(a, b, gap = 1) {
  let dx = -Infinity;
  for (const [gen, hi] of a.hi) if (b.lo.has(gen)) dx = Math.max(dx, hi - b.lo.get(gen) + gap);
  return dx;
}

function below(n) {
  const s = shape();
  put(s, n.id, 0, n.gen);
  n.mates.forEach((m, i) => put(s, m.id, i + 1, n.gen));
  hang(s, n, n.mates.length ? 0.5 : 0);
  return s;
}
function hang(s, n, middle) {
  if (!n.down.length) return;
  const row = shape(), heads = [];
  for (const c of n.down) { const kid = below(c), dx = heads.length ? clear(row, kid) : 0; join(row, kid, dx); heads.push(dx); }
  join(s, row, middle - (heads[0] + heads.at(-1)) / 2);
}
function above(n, outer) {
  const s = shape(), heads = [0];
  put(s, n.id, 0, n.gen);
  n.mates.forEach((m, i) => put(s, m.id, (i + 1) * (outer || 1), n.gen));
  hang(s, n, n.mates.length ? 0.5 * (outer || 1) : 0);
  for (const sib of n.side) {
    const kid = below(sib), dx = outer > 0 ? clear(s, kid) : -clear(kid, s);
    join(s, kid, dx); heads.push(dx);
  }
  const [f, m] = n.up, middle = (Math.min(...heads) + Math.max(...heads)) / 2;
  const F = f && above(f, -1), M = m && above(m, 1);
  if (F && M) {
    let left = Math.min(middle - 0.5, -clear(F, s)), right = Math.max(middle + 0.5, clear(s, M));
    const short = clear(F, M) - (right - left);
    if (short > 0) { left -= short / 2; right += short / 2; }
    join(s, F, left); join(s, M, right);
  } else if (F) join(s, F, Math.min(middle, -clear(F, s)));
  else if (M) join(s, M, Math.max(middle, clear(s, M)));
  return s;
}
/** Generaciones en filas. x en huecos de una persona; y crece hacia abajo (los mayores, arriba). */
export function treeLayout({ trees }) {
  const all = shape();
  trees.forEach((t, i) => { const s = above(t, i ? 1 : 0); join(all, s, i ? Math.max(clear(all, s, 2), -Infinity) === -Infinity ? 0 : clear(all, s, 2) : 0); });
  return new Map(all.spots.map(([id, x, gen]) => [id, { x, y: -gen }]));
}

/* ---------- círculo: cada anillo es un grado de parentesco ---------- */
function wheel(n) {
  const w = { id: n.id, ring: n.ring, mates: n.mates, kids: [] };
  const [f, m] = n.up.map((x) => x && wheel(x)), down = n.down.map(wheel), of = (k) => n.side.filter((x) => x.of === k).map(wheel);
  // Los medios hermanos van con el progenitor que comparten; los demás, a partes iguales.
  if (f && m) { const both = of(null), half = Math.ceil(both.length / 2); f.kids.push(...of(0).reverse(), ...both.slice(0, half)); m.kids.unshift(...both.slice(half), ...of(1)); } else (f ?? m ?? w).kids.push(...n.side.map(wheel));
  w.parents = [f, m];
  w.kids.unshift(...[f, m].filter(Boolean));
  w.kids.push(...down);
  return w;
}
const weigh = (w) => (w.weight = Math.max(1, w.kids.reduce((sum, k) => sum + weigh(k), 0)) + (w.ring ? w.mates.length * 0.8 : 0));
/** Devuelve posiciones con el radio en anillos y la persona central en 0,0. */
export function circleLayout({ trees }) {
  const out = new Map(), spot = (id, ring, a) => out.set(id, { x: Math.cos(a) * ring, y: Math.sin(a) * ring, ring, angle: a });
  if (!trees.length) return out;
  function open(w, a0, a1) {
    const mates = w.mates.length, middle = (a0 + a1) / 2, step = Math.min((a1 - a0) / (mates + 1), 0.55 / w.ring);
    spot(w.id, w.ring, middle - (step * mates) / 2);
    w.mates.forEach((m, i) => spot(m.id, w.ring, middle - (step * mates) / 2 + step * (i + 1)));
    let a = a0;
    const total = w.kids.reduce((sum, k) => sum + k.weight, 0);
    for (const k of w.kids) { const wide = ((a1 - a0) * k.weight) / total; open(k, a, a + wide); a += wide; }
  }
  const root = wheel(trees[0]), [f, m] = root.parents, rest = [...root.kids.filter((k) => k !== f && k !== m), ...root.mates.map((x) => ({ id: x.id, ring: 1, mates: [], kids: [] })), ...trees.slice(1).map(wheel)];
  spot(root.id, 0, 0);
  for (const k of [f, m, ...rest]) if (k) weigh(k);
  const gap = 0.5, groups = [f && [f], m && [m], rest.length && rest].filter(Boolean), total = groups.reduce((sum, g) => sum + gap + g.reduce((x, k) => x + k.weight, 0), 0), unit = (2 * Math.PI) / total;
  // El padre queda a la izquierda, la madre a la derecha y la propia casa abajo.
  let a = -Math.PI / 2 - (f ? (f.weight + gap / 2) * unit : 0);
  for (const g of groups) { a += (gap / 2) * unit; for (const k of g) { open(k, a, a + k.weight * unit); a += k.weight * unit; } a += (gap / 2) * unit; }
  return out;
}

/* ---------- vidas ---------- */
const GENERATION = 28, USUAL_LIFE = 70;
/**
 * Años de cada vida. Lo que nadie ha escrito se calcula por los parientes más cercanos y se marca (guessFrom, guessTo).
 * Quien no tiene ningún pariente con fecha queda fuera: no hay de dónde calcularlo.
 */
export function livesOf(ix, year = new Date().getFullYear()) {
  const birth = new Map(), sure = new Set();
  for (const p of ix.people.values()) {
    const y = yearOf(p.birth?.date);
    if (y != null) { birth.set(p.id, y); sure.add(p.id); }
  }
  let edge = [...birth.keys()];
  while (edge.length) {
    const found = new Map();
    const hint = (id, y) => { if (ix.people.has(id) && !birth.has(id)) (found.get(id) ?? found.set(id, []).get(id)).push(y); };
    for (const id of edge) {
      const y = birth.get(id), near = closeFamily(ix, id);
      for (const l of ix.people.get(id).parents ?? []) hint(l.id, y - GENERATION);
      for (const c of near.children) hint(c.id, y + GENERATION);
      for (const s of near.siblings) hint(s.id, y);
      for (const x of near.partners) hint(x.person.id, y);
    }
    for (const [id, list] of found) {
      const died = yearOf(ix.people.get(id).death?.date), y = Math.round(list.reduce((a, b) => a + b, 0) / list.length);
      birth.set(id, Math.min(y, died ?? Infinity, year));
    }
    edge = [...found.keys()];
  }
  const out = new Map();
  for (const [id, from] of birth) {
    const p = ix.people.get(id), died = yearOf(p.death?.date);
    out.set(id, { from, guessFrom: !sure.has(id), to: p.living ? year : died ?? Math.min(year, from + USUAL_LIFE), guessTo: !p.living && died == null, open: !!p.living });
  }
  return out;
}

/** Filas del dibujo de vidas: por ramas y, dentro de cada una, de mayor a menor. */
export function lifeRows(nodes, lives) {
  const place = (id) => ({ 0: 0, 1: 1, 2: 3, 3: 4 })[nodes.get(id)?.branch] ?? 2;
  return [...lives.keys()].sort((a, b) => place(a) - place(b) || lives.get(a).from - lives.get(b).from || (a < b ? -1 : 1));
}

/** Último lugar conocido de una persona: donde murió, donde vivió o donde nació. */
export function lastPlace(person) {
  if (person.death?.place) return person.death.place;
  const lived = (person.events ?? []).filter((e) => e.place).sort((a, b) => dateOrder(a.date) - dateOrder(b.date)).at(-1);
  return lived?.place ?? person.birth?.place ?? null;
}
