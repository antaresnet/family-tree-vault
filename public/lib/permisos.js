// Quién puede cambiar qué. La familia completa y corrige; borrar, solo quien administra. Lógica pura: la aplican la página y,
// sobre todo, el servidor, que es quien manda.
import { formatDate, parseDate } from './dates.js';

/** Dos roles: quien administra (los correos de OWNERS) y la familia. LEVELS es lo que puede hacer cada familiar. */
export const ROLES = { owner: 'Administrador', family: 'Familiar' };
export const LEVELS = { editar: 'Edita', revisar: 'Propone', mirar: 'Solo mira', fuera: 'Sin acceso' };
const RANK = ['fuera', 'mirar', 'revisar', 'editar'];
/** El permiso más estricto de los dos. */
export const stricter = (a, b) => RANK[Math.min(...[a, b].map((x) => { const i = RANK.indexOf(x); return i < 0 ? 1 : i; }))];

const problem = (status, message) => Object.assign(new Error(message), { status });
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length) || (plain(v) && Object.values(v).every(blank));
/** El mismo contenido escrito siempre igual, sin depender del orden de los campos. */
export const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : plain(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => (blank(a) && blank(b)) || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/**
 * De una ficha entera, solo lo que ha cambiado: { collection, id, set, was }. `was` es lo que veía quien escribe;
 * con eso el servidor nota si otra persona cambió lo mismo mientras tanto. null si no hay cambios.
 */
export function toPatch(collection, before, item) {
  const set = {}, was = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(item)])) if (k !== 'id' && !same(before[k], item[k])) { set[k] = item[k] ?? null; was[k] = before[k] ?? null; }
  return Object.keys(set).length ? { collection, id: before.id, set, was } : null;
}
/** Prepara un guardado: de cada ficha que ya existía viaja solo lo que cambia. `data` es el árbol tal como lo veía quien escribe. */
export function asPatches(data, ops) {
  return ops.flatMap((op) => {
    const before = op.item && data[op.collection]?.find((x) => x.id === op.item.id);
    if (!before) return [op];
    const patch = toPatch(op.collection, before, op.item);
    return patch ? [patch] : [];
  });
}
/** Los mismos reparos que pondrá el servidor, dichos antes de enviar nada. */
export function checkAsFamily(data, ops) {
  for (const op of ops) {
    if (op.remove || op.meta) throw problem(403, ONLY_ADMIN);
    const before = data[op.collection]?.find((x) => x.id === (op.id ?? op.item.id)) ?? null;
    checkFamily(op.collection, before, op.set ? applyPatch(before, op) : op.item);
  }
}
export function applyPatch(current, { set, was }) {
  if (!current) throw problem(409, 'Esa ficha ya no existe. Vuelve a cargar la página.');
  if (!plain(set)) throw problem(400, 'No se entiende el cambio');
  const next = { ...current };
  for (const [k, v] of Object.entries(set)) {
    if (!/^[a-z]\w{0,30}$/i.test(k) || k === 'id') throw problem(400, 'No se entiende el cambio');
    if (!same(current[k], was?.[k])) throw problem(409, 'Otra persona ha cambiado este mismo dato mientras escribías. Copia lo tuyo, cierra y vuelve a abrir la ficha para ver lo último.');
    if (v === null) delete next[k]; else next[k] = v;
  }
  return next;
}

/** Lo que se perdería al pasar de una versión a otra. Cambiar un dato no es perderlo; vaciarlo o quitarlo de una lista, sí. */
export function lost(before, after, key = '') {
  if (blank(before) || key === 'living') return [];
  if (blank(after)) return [key];
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [key];
    if (!plain(before[0])) { const have = new Set(after); return before.every((x) => have.has(x)) ? [] : [key]; }
    // Los padres se reconocen por la persona; los hechos y las zonas, por su sitio en la lista.
    return before.flatMap((x, i) => { const now = key === 'parents' ? after.find((y) => y?.id === x.id) : after[i]; return now ? lost(x, now, key) : [key]; });
  }
  if (plain(before)) return plain(after) ? Object.keys(before).flatMap((k) => lost(before[k], after[k], k)) : [key];
  return [];
}

/* ---------- qué forma puede tener lo que escribe la familia ---------- */
const ID = /^[\w-]{1,120}$/, FILE = /^[\w.-]{1,160}\.(png|jpe?g|webp|gif|avif|pdf)$/i;
const text = (max) => (v) => typeof v === 'string' && v.length <= max;
const one = (...all) => (v) => all.includes(v);
const list = (of, max) => (v) => Array.isArray(v) && v.length <= max && v.every(of);
const number = (min, max) => (v) => typeof v === 'number' && v >= min && v <= max;
const id = (v) => typeof v === 'string' && ID.test(v), file = (v) => typeof v === 'string' && FILE.test(v), date = (v) => typeof v === 'string' && !!parseDate(v), web = (v) => text(2000)(v) && /^https?:\/\//i.test(v);
// Dentro de un dato se toleran campos que no conocemos (los trae un GEDCOM), siempre que sean simples.
const group = (shape) => (v) => plain(v) && Object.entries(v).every(([k, x]) => (Object.hasOwn(shape, k) ? shape[k](x) : ['string', 'number', 'boolean'].includes(typeof x) && String(x).length <= 2000));
const docs = list(id, 200), fact = group({ date, place: id, docs, note: text(4000) });
const SHAPES = {
  people: { given: text(200), surname: text(200), sex: one('M', 'F', 'U'), living: one(true, false), occupation: text(300), photo: file, birth: fact, death: fact, story: text(60000), parents: list(group({ id, role: one('father', 'mother'), status: one('confirmed', 'probable', 'hypothesis'), docs, note: text(4000) }), 6), events: list(group({ type: text(40), title: text(300), date, place: id, text: text(20000), docs }), 200) },
  unions: { partners: (v) => list(id, 2)(v) && v.length === 2 && v[0] !== v[1], date, place: id, docs },
  documents: { type: text(40), title: text(300), date, place: id, people: list(id, 300), archive: text(500), ref: text(500), url: web, accessed: text(40), language: text(60), file, pages: list(file, 300), summary: text(60000), regions: list(group({ label: text(300), x: number(0, 1), y: number(0, 1), w: number(0, 1), h: number(0, 1), page: number(0, 1000) }), 300), compare: docs, transcription: group({ original: text(100000), es: text(100000), note: text(4000) }) },
  places: { name: text(200), region: text(300), lat: number(-90, 90), lon: number(-180, 180) },
  stories: { title: text(300), date, place: id, body: text(100000), people: list(id, 300), docs },
  chapters: { title: text(300), branch: text(200), date, body: text(200000), people: list(id, 300), docs },
};
const NEEDS = { people: 'given', unions: 'partners', documents: 'title', places: 'name', stories: 'body', chapters: 'title' };

const refs = (collection, item) => {
  const out = [], add = (c, ids) => { for (const x of [ids].flat()) if (typeof x === 'string') out.push(`${c}/${x}`); }, facts = (e) => { if (e) { add('places', e.place); add('documents', e.docs); } };
  if (collection === 'people') { [item.birth, item.death, ...(item.events ?? [])].forEach(facts); for (const l of item.parents ?? []) { add('people', l.id); add('documents', l.docs); } }
  else { facts(item); add('people', item.people); add('people', item.partners); add('documents', item.compare); }
  return out;
};

export const ONLY_ADMIN = 'Borrar solo puede hacerlo quien administra el árbol.';
/**
 * Comprueba un cambio de la familia. before es null si la ficha es nueva. Lanza un error comprensible si no se puede;
 * si se puede, devuelve las fichas que menciona por primera vez, para que el servidor mire si existen.
 */
export function checkFamily(collection, before, after) {
  const shape = SHAPES[collection];
  if (!shape) throw problem(400, 'Colección desconocida');
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after)])) {
    if (k === 'id' || same(before?.[k], after[k])) continue;
    if (!Object.hasOwn(shape, k)) throw problem(403, 'Ese dato solo puede tocarlo quien administra el árbol.');
    const gone = lost(before?.[k], after[k], k);
    if (gone.length) throw problem(403, `${ONLY_ADMIN} Se perdería: ${[...new Set(gone)].map((x) => (FIELDS[x] ?? x).toLowerCase()).join(', ')}.`);
    if (!blank(after[k]) && !shape[k](after[k])) throw problem(400, `Hay algo que no se entiende en «${FIELDS[k] ?? k}»`);
  }
  if (blank(after[NEEDS[collection]])) throw problem(400, `Falta «${FIELDS[NEEDS[collection]].toLowerCase()}»`);
  if (collection === 'people' && after.parents?.some((l) => l.id === after.id)) throw problem(400, 'Una persona no puede ser su propio progenitor');
  const known = new Set(before ? refs(collection, before) : []);
  return refs(collection, after).filter((r) => !known.has(r));
}
/** ¿Alguien acabaría siendo antepasado de sí mismo? links: Map(id → [id de sus padres]) */
export function hasLoop(links, from) {
  for (const start of from) {
    const seen = new Set(), next = [...(links.get(start) ?? [])];
    while (next.length) { const x = next.pop(); if (x === start) return true; if (!seen.has(x)) { seen.add(x); next.push(...(links.get(x) ?? [])); } }
  }
  return false;
}

/* ---------- contar un cambio con palabras ---------- */
export const FIELDS = { given: 'Nombre', surname: 'Apellidos', sex: 'Sexo', living: 'Vive', occupation: 'Oficio', photo: 'Foto', story: 'Historia', notes: 'Notas privadas', birth: 'Nacimiento', death: 'Muerte', parents: 'Padres', events: 'Hechos de su vida', partners: 'Pareja', date: 'Fecha', place: 'Lugar', docs: 'Documentos', type: 'Tipo', title: 'Título', people: 'Personas', archive: 'Procedencia', ref: 'Referencia', url: 'Enlace', accessed: 'Consultado', language: 'Idioma', file: 'Imagen', pages: 'Páginas', summary: 'Qué cuenta', regions: 'Zonas marcadas', compare: 'Para comparar', transcription: 'Transcripción', original: 'Texto original', es: 'En español', note: 'Aclaración', name: 'Nombre', region: 'Región', lat: 'Latitud', lon: 'Longitud', body: 'Texto', branch: 'Rama', status: 'Certeza', role: 'Parentesco', root: 'Persona central' };
const WORDS = { M: 'Hombre', F: 'Mujer', U: 'Sin indicar', confirmed: 'confirmado', probable: 'probable', hypothesis: 'hipótesis', father: 'padre', mother: 'madre' };
const FROM = { people: 'people', partners: 'people', root: 'people', parents: 'people', docs: 'documents', compare: 'documents', place: 'places' };

/**
 * Qué cambió entre dos versiones: [{ label, from, to, less }]. `name(collection, id)` pone nombre a lo que se menciona.
 * `less` avisa de que un texto se quedó en menos de la mitad.
 */
export function describe(before, after, name) {
  const show = (key, v) => {
    if (blank(v)) return v === false ? 'No' : '';
    if (key === 'parents') return v.map((l) => `${name('people', l.id)} (${[WORDS[l.role], WORDS[l.status]].filter(Boolean).join(', ')})`).join('; ');
    if (key === 'events') return v.map((e) => [e.title || e.type, formatDate(e.date), e.place && name('places', e.place), e.text].filter(Boolean).join(', ')).join('; ');
    if (key === 'regions') return v.map((r) => r.label).join('; ');
    if (Array.isArray(v)) return v.map((x) => (FROM[key] ? name(FROM[key], x) : String(x))).join(', ');
    if (FROM[key]) return name(FROM[key], v);
    if (key === 'date') return formatDate(v, { long: true });
    if (v === true) return 'Sí';
    return WORDS[v] && ['sex', 'status', 'role'].includes(key) ? WORDS[v] : String(v);
  };
  const out = [];
  const walk = (a, b, key, trail) => {
    if (same(a, b)) return;
    if (plain(a) || plain(b)) { for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) walk(a?.[k], b?.[k], k, [...trail, FIELDS[k] ?? k]); return; }
    const from = show(key, a), to = show(key, b);
    if (from !== to || !from) out.push({ label: trail.join(': '), from, to, less: typeof a === 'string' && a.length > 80 && String(b ?? '').length < a.length / 2 });
    else out.push({ label: trail.join(': '), from: 'detalles', to: 'corregidos', less: false });
  };
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) if (k !== 'id') walk(before?.[k], after?.[k], k, [FIELDS[k] ?? k]);
  return out;
}
