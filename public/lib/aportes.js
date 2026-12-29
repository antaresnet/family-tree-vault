// Lo que cuenta la familia desde el formulario. Entra en el árbol si completa lo que faltaba (easyOps) o cuando alguien lo revisa,
// y siempre respaldado por un documento «Testimonio de…». Lógica pura: la usan el navegador, el servidor local y el de la nube.
import { applyOps, closeFamily, easyName, fold, fullName, kinship, parentLinks, validate } from './model.js';
import { formatDate, parseDate, yearOf } from './dates.js';
import { familyTrees, livesOf } from './layouts.js';
import { childrenOfOne } from './vinculos.js';

export const KINDS = { datos: 'Datos de una persona', familiar: 'Un familiar que falta', foto: 'Foto o documento', historia: 'Una historia', error: 'Algo que corregir' };
export const RELATIONS = { father: 'padre', mother: 'madre', partner: 'pareja', child: 'hijo o hija', sibling: 'hermano o hermana' };
export const SOURCES = { vivido: 'Lo sabe de primera mano', contado: 'Se lo contaron', papel: 'Lo ha visto en un papel o una foto', duda: 'No está seguro' };
export const PAPERS = { foto: 'Una foto', otro: 'Una partida o un documento', carta: 'Una carta', prensa: 'Un recorte de periódico' };
export const FACTS = { given: 'Nombre', surname: 'Apellidos', sex: 'Sexo', living: '¿Vive?', birthDate: 'Fecha de nacimiento', birthPlace: 'Lugar de nacimiento', deathDate: 'Fecha de muerte', deathPlace: 'Lugar de muerte', occupation: 'Oficio' };
const CERTAINTY = { vivido: 'confirmed', contado: 'probable', papel: 'probable', duda: 'hypothesis' };
const ID = /^[\w-]{1,120}$/, FILE = /^[a-z0-9][\w.-]{0,140}\.(png|jpe?g|webp|gif|avif|pdf)$/i;

export { easyName };

const PARENTS = ['father', 'mother'];
/** «Ana, Bruno y Eva». */
export const listed = (names) => new Intl.ListFormat('es').format(names);

const problem = (message) => Object.assign(new Error(message), { status: 400 });

/** Deja solo lo que se espera, con tamaños razonables. Lanza un error comprensible si no hay nada que guardar. */
export function cleanAporte(raw) {
  if (!raw || typeof raw !== 'object' || !Object.hasOwn(KINDS, raw.kind)) throw problem('No se entiende qué quieres contar');
  const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max) : '');
  const oneOf = (v, options) => (typeof v === 'string' && Object.hasOwn(options, v) ? v : '');
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ID.test(x)))].slice(0, 60) : []);
  const date = (v) => { const s = text(v, 40); if (s && !parseDate(s)) throw problem('Hay una fecha que no se entiende'); return s; };
  const f = raw.facts && typeof raw.facts === 'object' ? raw.facts : {};
  const facts = prune({
    given: text(f.given, 120), surname: text(f.surname, 120), sex: oneOf(f.sex, { M: 1, F: 1 }), living: oneOf(f.living, { si: 1, no: 1 }),
    birthDate: date(f.birthDate), birthPlace: text(f.birthPlace, 160), deathDate: date(f.deathDate), deathPlace: text(f.deathPlace, 160), occupation: text(f.occupation, 160),
  });
  const files = Array.isArray(raw.files) ? raw.files.filter((x) => typeof x === 'string' && FILE.test(x)).slice(0, 30) : [];
  // Quien ya está en el árbol solo se enlaza: sus datos no se tocan desde aquí.
  const found = raw.kind === 'familiar' && PARENTS.includes(raw.relation) && typeof raw.found === 'string' && ID.test(raw.found) ? raw.found : '';
  const out = prune({
    kind: raw.kind, person: typeof raw.person === 'string' && ID.test(raw.person) ? raw.person : '', relation: oneOf(raw.relation, RELATIONS), share: raw.kind === 'familiar' && typeof raw.share === 'string' && ID.test(raw.share) ? raw.share : '', found, facts: found ? {} : facts, people: ids(raw.people), others: text(raw.others, 500),
    paper: oneOf(raw.paper, PAPERS), title: text(raw.title, 160), text: text(raw.text, 12000), date: date(raw.date), place: text(raw.place, 160), files, source: oneOf(raw.source, SOURCES), teller: text(raw.teller, 160), name: text(raw.name, 120),
  });
  if (!out.name) throw problem('Falta tu nombre');
  if (['datos', 'familiar', 'error'].includes(out.kind) && !out.person) throw problem('Falta decir de quién se trata');
  if (out.kind === 'datos' && !out.facts && !out.text) throw problem('Aún no has contado nada');
  if (out.kind === 'familiar' && (!out.relation || !(out.facts?.given || out.found))) throw problem('Falta el nombre o el parentesco');
  if (out.kind === 'foto' && !out.files) throw problem('Falta la foto o el documento');
  if (['historia', 'error'].includes(out.kind) && !out.text) throw problem('Falta el texto');
  return out;
}
const empty = (v) => v === undefined || v === '' || (Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
const prune = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v)));

export const showFact = (key, value) => (/Date$/.test(key) ? formatDate(value, { long: true }) : key === 'living' ? (value === 'si' ? 'Sí' : 'No') : key === 'sex' ? (value === 'F' ? 'Mujer' : 'Hombre') : value);
const placeName = (p) => [p?.name, p?.region].filter(Boolean).join(', ');
/** El lugar guardado que coincide con lo escrito. «Ronda, Málaga» vale por «Ronda, Málaga, España» si no hay dos posibles. */
function samePlace(places, text) {
  const parts = (t) => fold(t).split(',').map((x) => x.trim()).filter(Boolean), said = parts(text), all = [...places];
  if (!said.length) return undefined;
  const exact = all.find((x) => parts(placeName(x)).join() === said.join()), close = all.filter((x) => said.every((w, i) => parts(placeName(x))[i] === w));
  return exact ?? (close.length === 1 ? close[0] : undefined);
}

/** Lo que ya hay en el árbol frente a lo que dice el aporte: [{ key, label, now, said, state: 'nuevo'|'igual'|'distinto' }] */
export function compareFacts(ix, aporte) {
  const p = aporte.kind === 'familiar' ? null : ix.people.get(aporte.person);
  const place = (id) => placeName(ix.places.get(id));
  const have = { given: p?.given, surname: p?.surname, sex: p?.sex === 'U' ? '' : p?.sex, living: p?.living ? 'si' : p?.death ? 'no' : '', birthDate: p?.birth?.date, birthPlace: place(p?.birth?.place), deathDate: p?.death?.date, deathPlace: place(p?.death?.place), occupation: p?.occupation };
  return Object.keys(FACTS).filter((k) => aporte.facts?.[k]).map((key) => {
    const now = have[key] ?? '', said = aporte.facts[key];
    return { key, label: FACTS[key], now: now && showFact(key, now), said: showFact(key, said), state: !now ? 'nuevo' : fold(now) === fold(said) || (key.endsWith('Place') && placeName(samePlace(ix.places.values(), said)) === now) ? 'igual' : 'distinto' };
  });
}

/**
 * Cambios que hay que guardar para aceptar un aporte. `keys` son los datos que el dueño da por buenos;
 * los que no, si contradicen lo que hay, quedan contados en las notas de la persona.
 */
export function opsFor(ix, aporte, keys = Object.keys(aporte.facts ?? {})) {
  if (aporte.kind === 'error') return [];
  const mark = aporte.id.replace(/^a-/, ''), docId = `d-${mark}`, who = aporte.name, day = String(aporte.at ?? '').slice(0, 10), ops = [], made = [];
  const status = CERTAINTY[aporte.source] ?? 'probable', take = new Set(keys), facts = Object.fromEntries(Object.entries(aporte.facts ?? {}).filter(([k]) => take.has(k)));
  const place = (text) => {
    if (!text) return undefined;
    const known = samePlace([...ix.places.values(), ...made], text);
    if (known) return known.id;
    const [name, ...rest] = text.split(',').map((x) => x.trim()).filter(Boolean);
    if (!name) return undefined;
    const item = prune({ id: `l-${mark}${made.length ? `-${made.length}` : ''}`, name, region: rest.join(', ') });
    made.push(item); ops.push({ collection: 'places', item });
    return item.id;
  };
  const fact = (old, date, where) => (date || where ? { ...old, ...prune({ date, place: place(where) }), docs: [...new Set([...(old?.docs ?? []), docId])] } : old);
  const merge = (p) => {
    const death = fact(p.death, facts.deathDate, facts.deathPlace) ?? (facts.living === 'no' ? { docs: [docId] } : undefined), living = facts.living === 'si' ? true : facts.living === 'no' || death ? undefined : p.living;
    return prune({ ...p, ...prune({ given: facts.given, surname: facts.surname, sex: facts.sex, occupation: facts.occupation }), living, birth: fact(p.birth, facts.birthDate, facts.birthPlace), death: living ? undefined : death });
  };
  const whole = (p) => ({ ...p, parents: p.parents ?? [] });
  let people = [...(aporte.people ?? [])].filter((id) => ix.people.has(id));
  const base = ix.people.get(aporte.person);

  if (aporte.kind === 'datos') {
    if (!base) throw new Error('Esa persona ya no está en el árbol');
    const against = compareFacts(ix, aporte).filter((r) => r.state === 'distinto' && !take.has(r.key)).map((r) => `Según ${who} (${formatDate(day)}), ${r.label.toLowerCase()}: ${r.said}.`);
    ops.push({ collection: 'people', item: whole({ ...merge(base), ...(against.length && { notes: [base.notes, ...against].filter(Boolean).join('\n') }) }) });
    people = [base.id];
  } else if (aporte.kind === 'familiar') {
    if (!base || (aporte.found && !ix.people.has(aporte.found))) throw new Error('Esa persona ya no está en el árbol');
    const sexOf = { father: 'M', mother: 'F' }[aporte.relation] ?? facts.sex ?? 'U', person = ix.people.get(aporte.found) ?? { ...merge({ id: `p-${mark}` }), sex: sexOf, parents: [] };
    let about = [base];
    const roleOf = (x) => ({ M: 'father', F: 'mother' })[x.sex], link = (to, role) => prune({ id: to, role, status, docs: [docId] });
    if (PARENTS.includes(aporte.relation)) {
      // Puede serlo también de sus hermanos. A quien ya tiene el suyo no se le cambia.
      const slot = PARENTS.indexOf(aporte.relation);
      about = [...new Set([base, ...people.map((id) => ix.people.get(id))])].filter((c) => c.id !== person.id && !parentLinks(ix, c)[slot]);
      if (!about.length) throw new Error(`${base.given} ya tiene ${RELATIONS[aporte.relation]} en el árbol. Corrígelo desde su ficha.`);
      for (const c of about) ops.push({ collection: 'people', item: { ...c, parents: [...(c.parents ?? []), link(person.id, aporte.relation)] } });
      const others = [...new Set(about.map((c) => parentLinks(ix, c)[1 - slot]?.id))].filter((id) => id && id !== person.id && !(ix.unionsOf.get(id) ?? []).some((u) => u.partners.includes(person.id)));
      others.forEach((id, i) => ops.push({ collection: 'unions', item: { id: `u-${mark}${i ? `-${i}` : ''}`, partners: slot ? [id, person.id] : [person.id, id] } }));
    } else if (aporte.relation === 'partner') ops.push({ collection: 'unions', item: { id: `u-${mark}`, partners: [base.id, person.id], docs: [docId] } });
    else if (aporte.relation === 'child') {
      const partners = closeFamily(ix, base.id).partners.map((x) => x.person), other = aporte.share ? partners.find((x) => x.id === aporte.share) : partners.length === 1 && partners[0];
      person.parents = [link(base.id, roleOf(base)), ...(other ? [link(other.id, roleOf(other))] : [])];
    } else {
      if (!base.parents?.length) throw new Error(`Añade primero al padre o a la madre de ${base.given}: así sus hermanos quedan enlazados.`);
      const common = base.parents.filter((l) => l.id === aporte.share);
      person.parents = (common.length ? common : base.parents).map((l) => link(l.id, l.role));
    }
    if (!aporte.found) ops.push({ collection: 'people', item: person });
    people = [person.id, ...about.map((c) => c.id)];
  }

  const told = [SOURCES[aporte.source], aporte.teller && `(${aporte.teller})`].filter(Boolean).join(' '), said = aporte.kind === 'historia' ? '' : aporte.text;
  const claim = aporte.kind === 'familiar' && PARENTS.includes(aporte.relation) && `Es ${aporte.relation === 'father' ? 'el padre' : 'la madre'} de ${listed(people.slice(1).map((id) => fullName(ix.people.get(id))))}.`;
  const lines = [claim, ...Object.entries(aporte.facts ?? {}).map(([k, v]) => `${FACTS[k]}: ${showFact(k, v)}.`), said, aporte.others && `También aparecen: ${aporte.others}.`, `Aportado por ${who}${told ? `. ${told}` : ''}.`];
  const [file, ...pages] = aporte.files ?? [], first = ix.people.get(people[0]) ?? (aporte.kind === 'familiar' ? ops.at(-1).item : null);
  const title = aporte.kind === 'foto' ? aporte.title || [{ foto: 'Foto', carta: 'Carta', prensa: 'Recorte', otro: 'Documento' }[aporte.paper] ?? 'Documento', first && `de ${fullName(first)}`].filter(Boolean).join(' ') : `Testimonio de ${who}${first ? ` sobre ${fullName(first)}` : ''}`;
  ops.push({ collection: 'documents', item: { ...prune({ id: docId, type: aporte.kind === 'foto' ? aporte.paper ?? 'otro' : 'testimonio', title, date: aporte.kind === 'foto' ? aporte.date : day, place: aporte.kind === 'foto' ? place(aporte.place) : undefined, archive: `Familia: ${who}`, summary: lines.filter(Boolean).join('\n\n'), file, pages }), people } });
  if (aporte.kind === 'historia') ops.push({ collection: 'stories', item: prune({ id: `s-${mark}`, title: aporte.title || `Un recuerdo de ${who}`, date: aporte.date, place: place(aporte.place), body: aporte.text, people, docs: [docId] }) });
  return ops;
}

/** Lo que dejaría de encajar si se guardaran esos cambios. */
export function newProblems(data, ops) {
  if (!ops.length) return [];
  const now = new Set(validate(data).map((f) => f.message));
  return validate(applyOps(data, ops).data).filter((f) => !now.has(f.message) && f.code !== 'sin-fuente').map((f) => f.message);
}
/**
 * Los cambios de un aporte que puede entrar sin esperar revisión, porque solo completa lo que faltaba.
 * null si conviene que alguien lo mire: contradice lo que hay, parece repetir a un pariente o deja algo imposible.
 */
export function easyOps(data, ix, aporte) {
  if (aporte.kind === 'error' || (aporte.kind === 'datos' && compareFacts(ix, aporte).some((r) => r.state === 'distinto'))) return null;
  const base = ix.people.get(aporte.person), parent = PARENTS.indexOf(aporte.relation);
  if (aporte.kind === 'familiar' && parent >= 0 && [base, ...(aporte.people ?? []).map((id) => ix.people.get(id))].some((c) => c && parentLinks(ix, c)[parent])) return null;
  if (aporte.kind === 'familiar' && !aporte.found) {
    const first = (p) => fold(p.given ?? '').trim().split(/\s+/)[0], whole = fold(fullName(aporte.facts));
    const { partners, siblings, children } = base ? closeFamily(ix, base.id) : { partners: [], siblings: [], children: [] };
    // De una madre nueva se mira también si el padre ya tenía una pareja que se llama igual.
    const couples = parent >= 0 && base ? parentLinks(ix, base).filter(Boolean).flatMap((l) => closeFamily(ix, l.id).partners) : [];
    if ([...[...partners, ...couples].map((x) => x.person), ...siblings, ...children].some((p) => first(p) === first(aporte.facts)) || [...ix.people.values()].some((p) => fold(fullName(p)) === whole)) return null;
  }
  try { const ops = opsFor(ix, aporte); return ops.length && !newProblems(data, ops).length ? ops : null; } catch { return null; }
}

/**
 * Hijos de `id` a los que les falta el otro padre o madre: { ask: 'father'|'mother', kids }. null si no falta ninguno o no se sabe cuál de los dos es.
 * `told` son las respuestas que esperan revisión, como «p-id:mother».
 */
export function halfKnown(ix, id, told = new Set()) {
  const own = ix.people.get(id), role = (c) => c.parents.find((l) => l.id === id)?.role ?? { M: 'father', F: 'mother' }[own.sex];
  const kids = childrenOfOne(ix, id).filter((c) => role(c)), ask = kids.length && role(kids[0]) === 'father' ? 'mother' : 'father';
  const rest = kids.filter((c) => role(c) !== ask && !told.has(`${c.id}:${ask}`));
  return rest.length ? { ask, kids: rest } : null;
}
/** Nombres de pila de un grupo, sin alargarse: «Ana, Bruno y 4 más». */
function shortList(people) {
  const first = people.map((p) => easyName(p.given?.split(/\s+/)[0])), names = new Set(first).size < first.length ? people.map((p) => easyName(p.given)) : first;
  return listed(names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} más`] : names);
}

/**
 * Preguntas que le faltan al árbol, de los parientes más cercanos a los más lejanos: [{ key, person, ask, text }].
 * Por la madre o el padre de varios hermanos se pregunta una sola vez: `of` es el que ya se conoce y `kids`, todos ellos.
 */
export function openQuestions(ix, rootId, isMe = false, told = new Set()) {
  const { nodes } = familyTrees(ix, rootId), out = [];
  const near = [...nodes.values()].filter((n) => isMe || n.id !== rootId);
  const ask = (person, what, text, more) => out.push({ key: `${person.id}:${what}`, person: person.id, ask: what, text, ...more });
  const WHO = { father: 'padre', mother: 'madre' }, the = (what) => (what === 'father' ? 'el padre' : 'la madre');
  for (const n of near) {
    const own = n.id === rootId;
    const p = ix.people.get(n.id), name = easyName(fullName(p)), dead = !!p.death, year = yearOf(p.birth?.date);
    // A nadie se le pregunta si vive un bisabuelo.
    const maybe = year ? year > new Date().getFullYear() - 105 : n.gen < 3;
    if (!own && !p.living && !dead && maybe) ask(p, 'living', `¿Sabes si ${name} vive o ya falleció?`);
    if (!p.birth?.date) ask(p, 'birthDate', own ? '¿Cuándo naciste?' : `¿Cuándo nació ${name}?`);
    if (!p.birth?.place) ask(p, 'birthPlace', own ? '¿Dónde naciste?' : `¿Dónde nació ${name}?`);
    if (dead && !p.death.date) ask(p, 'deathDate', `¿Cuándo murió ${name}?`);
    if (n.direct && !parentLinks(ix, p).some(Boolean)) for (const what of PARENTS) ask(p, what, own ? `¿Cómo se llama tu ${WHO[what]}?` : `¿Cómo se llama${p.living ? '' : 'ba'} ${the(what)} de ${name}?`);
    const half = halfKnown(ix, n.id, told);
    if (half) {
      // Si quien lee es uno de los hermanos, se le pregunta por lo suyo; si no, primero quien está en la línea directa.
      const mine = isMe && half.kids.find((c) => c.id === rootId), first = mine || (half.kids.find((c) => nodes.get(c.id)?.direct) ?? half.kids[0]), kids = [first, ...half.kids.filter((c) => c !== first)];
      ask(first, half.ask, mine ? `¿Cómo se llama tu ${WHO[half.ask]}?` : `¿Cómo se llama${kids.some((c) => c.living) ? '' : 'ba'} ${the(half.ask)} de ${kids.length > 1 ? shortList(kids) : easyName(fullName(first))}?`, { of: n.id, kids: kids.map((c) => c.id) });
    }
  }
  // De lo más cercano, que es lo que se sabe seguro, a lo más lejano, y alternando personas. Lo que completa a varios hermanos no espera turno.
  const turns = new Map(), far = (id) => { const n = nodes.get(id); return n.ring + (n.direct ? 0 : 0.5); };
  return out.filter((q) => !told.has(q.key)).map((q) => { if (q.of) return [far(q.of), q]; const t = turns.get(q.person) ?? 0; turns.set(q.person, t + 1); return [t + far(q.person), q]; }).sort((a, b) => a[0] - b[0]).map(([, q]) => q);
}

/** Con quién comparte padres quien se añade, para preguntarlo y para revisarlo. Un hermano puede serlo solo de padre o de madre. */
export function shareOptions(ix, base, relation) {
  const name = (id) => easyName(fullName(ix.people.get(id)));
  if (relation === 'sibling') { const [f, m] = parentLinks(ix, base); return f && m ? [['both', 'De los dos'], [f.id, `Solo de padre: ${name(f.id)}`], [m.id, `Solo de madre: ${name(m.id)}`]] : []; }
  if (relation === 'child') { const partners = closeFamily(ix, base.id).partners.map((x) => x.person.id); return partners.length ? [...partners.map((id) => [id, name(id)]), ['other', 'Otra persona, o no lo sé']] : []; }
  return [];
}

/** Quién puede estar leyendo esto: nadie que haya muerto ni que, por los años de su familia, tuviera más de 105. */
export function readers(ix) {
  const lives = livesOf(ix), oldest = new Date().getFullYear() - 105;
  return [...ix.people.values()].filter((p) => !p.death && (p.living || (lives.get(p.id)?.from ?? Infinity) >= oldest));
}

/** Parentesco dicho para quien lee: «tu abuelo» si se sabe quién es, «abuelo de Ana» si no. */
export function kinFor(ix, rootId, id, isMe) {
  const kin = kinship(ix, rootId, id);
  if (!kin || kin === 'Tú') return isMe ? kin : '';
  if (isMe) return / de tu /.test(kin) ? kin : `tu ${kin}`;
  const root = easyName(ix.people.get(rootId)?.given?.split(' ')[0]);
  return `${kin.replace(/ de tu (\S+)/, (_, w) => ` ${/a$|^madre$/.test(w) ? 'de la' : 'del'} ${w}`)} de ${root}`;
}
