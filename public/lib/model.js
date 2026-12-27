// Lógica genealógica pura: la usan el navegador, los scripts y las pruebas.
import { parseDate, dateOrder, yearRange } from './dates.js';
import { applyPatch } from './permisos.js';

export const COLLECTIONS = ['people', 'unions', 'documents', 'places', 'stories', 'chapters'];
export const STATUS = { confirmed: 'Confirmado', probable: 'Probable', hypothesis: 'Hipótesis' };

/**
 * Aplica cambios a una copia de los datos. ops: [{ collection, item }] guarda o reemplaza; [{ collection, id, set, was }] cambia solo esos campos; [{ collection, remove: id }] quita; [{ meta }] ajustes.
 * Devuelve { data, touched } con las colecciones que cambian.
 */
export function applyOps(before, ops) {
  const bad = (message) => Object.assign(new Error(message), { status: 400 }), data = { ...before }, touched = new Set();
  if (!Array.isArray(ops) || !ops.length) throw bad('No hay cambios que guardar');
  for (const op of ops) {
    if (op?.meta && typeof op.meta === 'object') { data.meta = { ...data.meta, ...op.meta }; touched.add('meta'); continue; }
    if (!COLLECTIONS.includes(op?.collection)) throw bad('Colección desconocida');
    const id = op.remove ?? op.id ?? op.item?.id;
    if (typeof id !== 'string' || !/^[\w-]{1,120}$/.test(id)) throw bad('Identificador no válido');
    if (!touched.has(op.collection)) { data[op.collection] = [...data[op.collection]]; touched.add(op.collection); }
    const list = data[op.collection], at = list.findIndex((x) => x.id === id);
    if (op.remove) { if (at >= 0) list.splice(at, 1); } else if (op.set) list[at] = applyPatch(list[at], op); else if (at >= 0) list[at] = op.item; else list.push(op.item);
  }
  return { data, touched: [...touched] };
}

/** Para mostrar: quien escribió en MAYÚSCULAS se lee igual que los demás. Los datos no se tocan. */
export const easyName = (text) => String(text ?? '').split(/(\s+)/).map((w) => (w.length > 1 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)).join('').replace(/ (De|Del|La|Las|Los|Y)(?= )/g, (m) => m.toLowerCase());
/** Un oficio en MAYÚSCULAS, como frase. */
export const easyPhrase = (text) => { const t = String(text ?? ''); return t.length > 3 && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t; };
export const fullName = (p) => easyName([p?.given, p?.surname].filter(Boolean).join(' ')) || 'Sin nombre';
export const initials = (p) => ((p?.given?.[0] ?? '') + (p?.surname?.[0] ?? '')).toUpperCase() || '·';
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function buildIndex(data) {
  const byId = (list) => new Map((list ?? []).map((x) => [x.id, x]));
  const push = (map, key, value) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); };
  const ix = {
    people: byId(data.people), unions: byId(data.unions), documents: byId(data.documents),
    places: byId(data.places), stories: byId(data.stories), chapters: byId(data.chapters),
    children: new Map(), unionsOf: new Map(), docsOf: new Map(), storiesOf: new Map(),
  };
  for (const p of data.people ?? []) for (const link of p.parents ?? []) push(ix.children, link.id, p.id);
  for (const u of data.unions ?? []) for (const id of u.partners ?? []) push(ix.unionsOf, id, u);
  for (const d of data.documents ?? []) for (const id of d.people ?? []) push(ix.docsOf, id, d);
  for (const s of data.stories ?? []) for (const id of s.people ?? []) push(ix.storiesOf, id, s);
  for (const list of ix.children.values()) list.sort((a, b) => dateOrder(ix.people.get(a)?.birth?.date) - dateOrder(ix.people.get(b)?.birth?.date));
  return ix;
}

/** [padre, madre] como enlaces; cada hueco puede ser null. */
export function parentLinks(ix, person) {
  const slots = [null, null];
  const loose = [];
  for (const link of person?.parents ?? []) {
    const parent = ix.people.get(link.id);
    if (!parent) continue;
    const role = link.role ?? (parent.sex === 'M' ? 'father' : parent.sex === 'F' ? 'mother' : null);
    const i = role === 'father' ? 0 : role === 'mother' ? 1 : -1;
    if (i >= 0 && !slots[i]) slots[i] = link; else loose.push(link);
  }
  for (const link of loose) { const free = slots.indexOf(null); if (free >= 0) slots[free] = link; }
  return slots;
}

/**
 * Reparte los antepasados en celdas. Cada celda ocupa [t0, t1] dentro de su generación (0 = izquierda, 1 = derecha).
 * Hasta los tatarabuelos el reparto es simétrico; más allá, las ramas mejor documentadas reciben más espacio.
 */
export function buildSlots(ix, rootId, { maxGen = 40, placeholderGen = 3, limit = 60000 } = {}) {
  const sizes = new Map();
  const size = (id, trail) => {
    if (sizes.has(id)) return sizes.get(id);
    if (trail.has(id)) return 0;
    trail.add(id);
    let n = 1;
    for (const link of parentLinks(ix, ix.people.get(id))) if (link) n += size(link.id, trail);
    trail.delete(id);
    sizes.set(id, n);
    return n;
  };
  const slots = [];
  const queue = [{ id: rootId, gen: 0, t0: 0, t1: 1, branch: -1, child: null, side: null, status: 'confirmed', trail: null }];
  for (let head = 0; head < queue.length && slots.length < limit; head++) {
    const slot = queue[head];
    slots.push(slot);
    if (!slot.id || slot.gen >= maxGen) continue;
    const links = parentLinks(ix, ix.people.get(slot.id));
    const inTrail = (id) => { for (let s = slot; s; s = s.child) if (s.id === id) return true; return false; };
    const sides = links.map((link) => (link && !inTrail(link.id) ? link : null));
    let share = 0.5;
    if (slot.gen >= 4) {
      const [f, m] = sides.map((l) => (l ? Math.sqrt(size(l.id, new Set())) : 0));
      if (f || m) share = Math.min(0.82, Math.max(0.18, f / (f + m)));
    }
    const mid = slot.t0 + (slot.t1 - slot.t0) * share;
    sides.forEach((link, i) => {
      if (!link && slot.gen + 1 > placeholderGen) return;
      const gen = slot.gen + 1;
      queue.push({
        id: link?.id ?? null, gen, side: i ? 'mother' : 'father', child: slot, status: link?.status ?? 'probable',
        t0: i ? mid : slot.t0, t1: i ? slot.t1 : mid,
        branch: gen === 1 ? i * 2 : gen === 2 ? slot.branch + i : slot.branch,
      });
    });
  }
  return slots;
}

/** Pareja(s), hermanos e hijos. Cuenta como pareja quien comparte un hijo aunque no haya unión registrada (union = null). */
export function closeFamily(ix, id) {
  const person = ix.people.get(id), get = (x) => ix.people.get(x);
  const children = (ix.children.get(id) ?? []).map(get);
  const siblings = [...new Set((person?.parents ?? []).flatMap((l) => ix.children.get(l.id) ?? []))].filter((x) => x !== id).map(get);
  const unions = new Map((ix.unionsOf.get(id) ?? []).map((u) => [u.partners.find((x) => x !== id), u]));
  for (const c of children) for (const l of c.parents) if (l.id !== id && !unions.has(l.id)) unions.set(l.id, null);
  const partners = [...unions].filter(([x]) => ix.people.has(x)).map(([x, union]) => ({ person: get(x), union }));
  return { partners, siblings, children };
}

/** Descendientes por generaciones: [[hijos], [nietos], …]. Cada persona sale una vez, en la generación más cercana. */
export function descendantsOf(ix, id) {
  const seen = new Set([id]), rows = [];
  for (let row = [id]; row.length;) {
    row = row.flatMap((x) => ix.children.get(x) ?? []).filter((x) => !seen.has(x) && seen.add(x));
    if (row.length) rows.push(row);
  }
  return rows;
}

/** Nacimientos, bodas y muertes con día y mes conocidos que se cumplen hoy, y los cumpleaños de los próximos `days` días. */
export function anniversaries(ix, today = new Date(), days = 0) {
  const year = today.getFullYear(), start = Date.UTC(year, today.getMonth(), today.getDate()), out = [];
  for (const e of eventsOf(ix)) {
    const d = parseDate(e.date);
    if (d?.kind !== 'exact' || !d.m || !d.d || !['birth', 'death', 'marriage'].includes(e.type)) continue;
    const living = e.people.every((id) => ix.people.get(id)?.living);
    const [on, at] = [year, year + 1].map((y) => [y, Date.UTC(y, d.m - 1, d.d)]).find(([, t]) => t >= start), wait = Math.round((at - start) / 864e5);
    // A quien ya murió se le recuerda en su día; con antelación solo se avisa de lo que se puede celebrar con alguien.
    if (on > d.y && wait <= (living && e.type !== 'death' ? days : 0)) out.push({ ...e, wait, years: on - d.y, living });
  }
  return out.sort((a, b) => a.wait - b.wait || a.order - b.order);
}

/** Distancia en generaciones a cada antepasado (incluida la propia persona, a 0). */
export function ancestorDepths(ix, id) {
  const depth = new Map([[id, 0]]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    for (const link of ix.people.get(queue[i])?.parents ?? []) {
      if (ix.people.has(link.id) && !depth.has(link.id)) { depth.set(link.id, depth.get(queue[i]) + 1); queue.push(link.id); }
    }
  }
  return depth;
}

const g = (p, m, f) => (p?.sex === 'F' ? f : p?.sex === 'M' ? m : `${m}/${f.slice(-1)}`);

function directName(n, p) {
  if (n === 1) return p.sex === 'F' ? 'madre' : p.sex === 'M' ? 'padre' : 'progenitor';
  const word = { 2: ['abuelo', 'abuela'], 3: ['bisabuelo', 'bisabuela'], 4: ['tatarabuelo', 'tatarabuela'] }[n];
  if (word) return g(p, ...word);
  return p.sex === 'F' ? `${n - 1}.ª abuela` : p.sex === 'M' ? `${n - 1}.º abuelo` : `${n - 1}.º abuelo/a`;
}

/** Parentesco de `id` respecto a `rootId`, en español. */
export function kinship(ix, rootId, id, { viaSpouse = true } = {}) {
  const person = ix.people.get(id);
  if (!person || !ix.people.has(rootId)) return '';
  if (id === rootId) return 'Tú';
  if (ix.rootDepths?.id !== rootId) ix.rootDepths = { id: rootId, map: ancestorDepths(ix, rootId) };
  const mine = ix.rootDepths.map, theirs = ancestorDepths(ix, id);
  let up = Infinity, down = Infinity;
  for (const [a, d] of mine) if (theirs.has(a) && d + theirs.get(a) < up + down) { up = d; down = theirs.get(a); }
  if (up === Infinity) {
    if (viaSpouse) for (const u of ix.unionsOf.get(id) ?? []) {
      const partner = u.partners.find((x) => x !== id);
      if (partner === rootId) return 'pareja';
      const k = partner && kinship(ix, rootId, partner, { viaSpouse: false });
      if (k) return `pareja de tu ${k}`;
    }
    return '';
  }
  if (down === 0) return directName(up, person);
  if (up === 0) {
    const word = { 1: ['hijo', 'hija'], 2: ['nieto', 'nieta'], 3: ['bisnieto', 'bisnieta'], 4: ['tataranieto', 'tataranieta'] }[down];
    return word ? g(person, ...word) : `descendiente, ${down} generaciones`;
  }
  if (up === 1 && down === 1) return g(person, 'hermano', 'hermana');
  if (down === 1) return `${g(person, 'tío', 'tía')}${up === 2 ? '' : ` ${directName(up - 1, person)}`}`;
  if (up === 1) return `${g(person, 'sobrino', 'sobrina')}${{ 2: '', 3: ` ${g(person, 'nieto', 'nieta')}`, 4: ` ${g(person, 'bisnieto', 'bisnieta')}` }[down] ?? ` (${down - 1} generaciones)`}`;
  if (up === down) return g(person, 'primo', 'prima') + ({ 2: g(person, ' hermano', ' hermana'), 3: g(person, ' segundo', ' segunda'), 4: g(person, ' tercero', ' tercera') }[up] ?? ` en ${up - 1}.º grado`);
  if (up === 3 && down === 2) return g(person, 'tío segundo', 'tía segunda');
  if (up === 2 && down === 3) return g(person, 'sobrino segundo', 'sobrina segunda');
  return `pariente en ${up + down}.º grado`;
}

/** Todas las líneas de ascendencia que unen a la raíz con una persona (varias si hay parientes que se casaron entre sí). */
export function linesTo(ix, rootId, id, max = 40) {
  // Solo se recorren descendientes de `id`, para no explorar el árbol entero.
  const below = new Set([id]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) for (const c of ix.children.get(queue[i]) ?? []) if (!below.has(c)) { below.add(c); queue.push(c); }
  const lines = [];
  const walk = (at, trail) => {
    if (lines.length >= max) return;
    if (at === id) { lines.push(trail); return; }
    for (const link of ix.people.get(at)?.parents ?? []) if (below.has(link.id) && !trail.includes(link.id)) walk(link.id, [...trail, link.id]);
  };
  if (below.has(rootId) && id !== rootId) walk(rootId, [rootId]);
  return lines;
}

const EVENT_NAMES = {
  birth: 'Nacimiento', baptism: 'Bautismo', death: 'Defunción', burial: 'Entierro', marriage: 'Matrimonio', residence: 'Residencia',
  migration: 'Migración', occupation: 'Oficio', census: 'Censo', military: 'Servicio militar', education: 'Estudios', property: 'Propiedad', other: 'Suceso',
};
export const EVENT_TYPES = EVENT_NAMES;

/** Hechos de una persona (o de todas si no se indica), ordenados en el tiempo. */
export function eventsOf(ix, id) {
  const out = [];
  const people = id ? [ix.people.get(id)].filter(Boolean) : [...ix.people.values()];
  const has = (e) => e && (e.date || e.place);
  for (const p of people) {
    if (has(p.birth)) out.push({ ...p.birth, type: 'birth', people: [p.id] });
    for (const [i, e] of (p.events ?? []).entries()) out.push({ ...e, people: [p.id], own: i });
    if (has(p.death)) out.push({ ...p.death, type: 'death', people: [p.id] });
  }
  const unions = id ? ix.unionsOf.get(id) ?? [] : ix.unions.values();
  for (const u of unions) if (id || has(u)) out.push({ date: u.date, place: u.place, docs: u.docs, type: 'marriage', people: u.partners, union: u.id });
  return out.map((e) => ({ ...e, title: e.title || EVENT_NAMES[e.type] || EVENT_NAMES.other, order: dateOrder(e.date) })).sort((a, b) => a.order - b.order);
}

export function search(ix, query, limit = 12) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (text) => {
    const hay = fold(text);
    let total = 0;
    for (const w of words) {
      const at = hay.indexOf(w);
      if (at < 0) return 0;
      total += at === 0 ? 4 : /[\s,.-]/.test(hay[at - 1]) ? 3 : 1;
    }
    return total + 1 / (1 + hay.length);
  };
  const out = [];
  const add = (kind, item, title, extra = '') => {
    const s = Math.max(score(title) * 2, score(`${title} ${extra}`));
    if (s) out.push({ kind, item, title, score: s });
  };
  for (const p of ix.people.values()) add('person', p, fullName(p), [p.nickname, p.occupation, p.birth?.date, p.death?.date].filter(Boolean).join(' '));
  for (const d of ix.documents.values()) add('document', d, d.title, [d.date, d.archive, d.ref, d.summary].filter(Boolean).join(' '));
  for (const p of ix.places.values()) add('place', p, p.name, p.region);
  return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

/** Comprueba coherencia: referencias rotas, fechas imposibles, ciclos y vínculos sin respaldo. */
export function validate(data) {
  const ix = buildIndex(data);
  const found = [];
  const say = (level, code, message, ...ids) => found.push({ level, code, message, ids });
  for (const c of COLLECTIONS) {
    const seen = new Set();
    for (const item of data[c] ?? []) {
      if (!item.id) say('error', 'sin-id', `Hay un elemento sin id en ${c}`);
      else if (seen.has(item.id)) say('error', 'id-repetido', `El id ${item.id} está repetido en ${c}`, item.id);
      seen.add(item.id);
    }
  }
  const root = data.meta?.root;
  if (root && !ix.people.has(root)) say('error', 'raiz', `La persona central (${root}) no existe`);
  const ref = (map, id, where, what) => { if (id && !map.has(id)) say('error', 'referencia', `${where}: no existe ${what} ${id}`, id); };
  const date = (text, where) => { if (text && !parseDate(text)) say('error', 'fecha', `${where}: no se entiende la fecha «${text}»`); };
  const docs = (list, where) => { for (const id of list ?? []) ref(ix.documents, id, where, 'el documento'); };

  for (const p of data.people ?? []) {
    const name = fullName(p);
    for (const e of [p.birth, p.death, ...(p.events ?? [])]) if (e) { date(e.date, name); ref(ix.places, e.place, name, 'el lugar'); docs(e.docs, name); }
    const born = yearRange(p.birth?.date), died = yearRange(p.death?.date);
    if (born && died && died[1] < born[0]) say('error', 'cronologia', `${name}: muere antes de nacer`, p.id);
    if (born && died && died[0] - born[1] > 110) say('warning', 'cronologia', `${name}: habría vivido más de 110 años`, p.id);
    if (p.living && p.death) say('warning', 'vivo', `${name}: figura como persona viva y tiene defunción`, p.id);
    if ((p.parents ?? []).length > 2) say('warning', 'padres', `${name}: tiene más de dos progenitores`, p.id);
    for (const link of p.parents ?? []) {
      ref(ix.people, link.id, name, 'la persona');
      docs(link.docs, name);
      const parent = ix.people.get(link.id);
      if (!parent) continue;
      if (link.status && !STATUS[link.status]) say('error', 'estado', `${name}: estado desconocido «${link.status}»`, p.id);
      const pb = yearRange(parent.birth?.date), pd = yearRange(parent.death?.date);
      if (pb && born && born[1] - pb[0] < 12) say('error', 'cronologia', `${fullName(parent)} tendría menos de 12 años al nacer ${name}`, parent.id, p.id);
      const oldest = parent.sex === 'F' ? 52 : 80;
      if (pb && born && born[0] - pb[1] > oldest) say('warning', 'cronologia', `${fullName(parent)} tendría más de ${oldest} años al nacer ${name}`, parent.id, p.id);
      if (pd && born && born[0] - pd[1] > (parent.sex === 'F' ? 0 : 1)) say('error', 'cronologia', `${name} nace después de morir ${fullName(parent)}`, parent.id, p.id);
      if (!(link.docs ?? []).length && !p.living && link.status === 'confirmed') say('warning', 'sin-fuente', `${name} → ${fullName(parent)}: «confirmado» sin ningún documento`, p.id, parent.id);
    }
  }
  const state = new Map();
  for (const start of ix.people.keys()) {
    if (state.has(start)) continue;
    const stack = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const link = (ix.people.get(top[0])?.parents ?? [])[top[1]++];
      if (!link) { state.set(top[0], 2); stack.pop(); continue; }
      if (!ix.people.has(link.id)) continue;
      if (state.get(link.id) === 1) say('error', 'ciclo', `${fullName(ix.people.get(link.id))} aparece como antepasado de sí mismo`, link.id);
      else if (!state.has(link.id)) { state.set(link.id, 1); stack.push([link.id, 0]); }
    }
  }
  for (const u of data.unions ?? []) {
    date(u.date, `Unión ${u.id}`); ref(ix.places, u.place, `Unión ${u.id}`, 'el lugar'); docs(u.docs, `Unión ${u.id}`);
    for (const id of u.partners ?? []) {
      ref(ix.people, id, `Unión ${u.id}`, 'la persona');
      const p = ix.people.get(id), when = yearRange(u.date), b = yearRange(p?.birth?.date), d = yearRange(p?.death?.date);
      if (when && b && when[1] - b[0] < 12) say('warning', 'cronologia', `${fullName(p)} se casaría con menos de 12 años`, id);
      if (when && d && when[0] > d[1]) say('error', 'cronologia', `${fullName(p)} se casa después de morir`, id);
    }
  }
  for (const d of data.documents ?? []) {
    date(d.date, `Documento «${d.title}»`); ref(ix.places, d.place, `Documento «${d.title}»`, 'el lugar');
    for (const id of d.people ?? []) ref(ix.people, id, `Documento «${d.title}»`, 'la persona');
    for (const id of d.compare ?? []) ref(ix.documents, id, `Documento «${d.title}»`, 'el documento');
    if (!d.archive && !d.url && !d.ref) say('warning', 'procedencia', `Documento «${d.title}»: sin archivo, referencia ni enlace`, d.id);
  }
  for (const s of [...(data.stories ?? []), ...(data.chapters ?? [])]) {
    for (const id of s.people ?? []) ref(ix.people, id, `«${s.title}»`, 'la persona');
    docs(s.docs, `«${s.title}»`);
    for (const m of String(s.body ?? '').matchAll(/\[\^([^\]\s]+)\]/g)) ref(ix.documents, m[1], `«${s.title}»`, 'el documento citado');
  }
  for (const p of data.places ?? []) if (p.lat != null && !(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) say('error', 'coordenadas', `${p.name}: coordenadas imposibles`, p.id);
  return found.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
}

export function summaryStats(ix, rootId) {
  const depths = ancestorDepths(ix, rootId);
  let generations = 0;
  for (const d of depths.values()) generations = Math.max(generations, d);
  return { people: ix.people.size, documents: ix.documents.size, ancestors: depths.size - 1, generations: generations + 1 };
}
