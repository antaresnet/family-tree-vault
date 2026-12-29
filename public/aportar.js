// Formulario para la familia: una pregunta por pantalla. Si quien escribe puede editar y lo que cuenta solo completa lo que faltaba,
// entra en el árbol al momento; lo demás espera revisión.
import { buildIndex, closeFamily, fold, fullName, initials, parentLinks } from './lib/model.js';
import { lifespan, parseDate, formatDate } from './lib/dates.js';
import { familyTrees } from './lib/layouts.js';
import { cleanAporte, easyName, easyOps, FACTS, halfKnown, KINDS, kinFor, listed, openQuestions, PAPERS, readers, RELATIONS, shareOptions, showFact, SOURCES } from './lib/aportes.js';
import { h, icon, isPdf, mediaUrl, plural } from './ui.js';
import { asPatches } from './lib/permisos.js';
import { api, iAm, identity, lighten, reportErrors, session, whoAmI } from './api.js';

const $ = (id) => document.getElementById(id);
const memory = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento no hay borrador */ } };

let data, ix, sent = [], me = identity.get(), drafts = memory('aportar-borradores', {}), draft = null, screen = 'home', skipped = new Set(), busy = false;
// En la nube cada correo es una persona y lo recuerda el servidor. Quien administra puede ir rellenando con quien tenga al lado.
const byEmail = () => session.cloud && session.role !== 'owner';
const rootId = () => (ix.people.has(me?.id) ? me.id : data.meta.root);
const kin = (id) => kinFor(ix, rootId(), id, rootId() === me?.id);
const person = (id) => ix.people.get(id);
const shortName = (p) => easyName(String(p?.given ?? '').split(/\s+/)[0]) || 'esta persona';
const nameOf = (p) => easyName(fullName(p));
const dead = (p) => !!p?.death;

/* ---------- navegación: el botón «atrás» del teléfono también funciona ---------- */
function go(name, arg, { replace } = {}) {
  history[replace ? 'replaceState' : 'pushState']({ screen: name, arg, kind: draft?.kind }, '', location.pathname);
  show(name, arg);
}
function show(name, arg) {
  screen = name;
  const node = SCREENS[name](arg);
  $('bar').replaceChildren(
    name === 'home' || (name === 'hello' && !arg) ? h('span') : h('button', { type: 'button', onclick: () => history.back() }, icon('left'), 'Atrás'),
    h('button', { type: 'button', 'aria-pressed': String(document.documentElement.classList.contains('big')), onclick: (e) => { const big = document.documentElement.classList.toggle('big'); keep('aportar-letra', big); e.currentTarget.lastChild.textContent = big ? 'Letra normal' : 'Letra más grande'; } }, h('strong', { 'aria-hidden': 'true' }, 'A'), h('span', document.documentElement.classList.contains('big') ? 'Letra normal' : 'Letra más grande')));
  $('page').replaceChildren(node);
  scrollTo(0, 0);
  const title = $('page').querySelector('h1'), input = matchMedia('(pointer: fine)').matches && $('page').querySelector('input:not([type=file]):not([type=checkbox]), textarea');
  if (input) input.focus(); else { title?.setAttribute('tabindex', '-1'); title?.focus({ preventScroll: true }); }
}
addEventListener('popstate', (e) => { const s = e.state; if (s?.screen === 'step') { if (!drafts[s.kind]) return go('home', null, { replace: true }); draft = drafts[s.kind]; } show(s?.screen ?? 'home', s?.arg); });
const saveDraft = () => { drafts[draft.kind] = draft; keep('aportar-borradores', drafts); };

/* ---------- piezas ---------- */
const face = (p) => h('span.face', { 'aria-hidden': 'true' }, p.photo ? h('img', { src: mediaUrl(p.photo), alt: '' }) : initials(p));
const option = ({ label, note, sign, node, onclick, pressed, disabled, cls = '' }) => h(`button.option${cls}`, { type: 'button', onclick, disabled, 'aria-pressed': pressed === undefined ? null : String(pressed) }, node, sign && icon(sign), h('span', h('strong', label), note && h('small', note)), pressed ? icon('check') : pressed === undefined && !disabled ? icon('right') : null);
const tip = (text) => h('p.tip', icon('speak'), h('span', text));
const plain = (value, attrs) => h('input.box', { type: 'text', value: value ?? '', autocomplete: 'off', ...attrs });

/** Lista de familiares con buscador; empieza por los más cercanos a quien escribe. */
function picker({ chosen = null, onpick, only = () => true }) {
  const near = [...familyTrees(ix, rootId()).nodes.values()].sort((a, b) => a.ring - b.ring || !!b.direct - !!a.direct).map((n) => person(n.id)).filter(only);
  const list = h('div.list'), input = plain('', { type: 'search', placeholder: 'Escribe un nombre', 'aria-label': 'Buscar por nombre', enterkeyhint: 'search' });
  let all = near.length <= 10;
  const draw = () => {
    const words = fold(input.value).split(/\s+/).filter(Boolean), found = words.length ? near.filter((p) => words.every((w) => fold(fullName(p)).includes(w))) : all ? near : near.slice(0, 8);
    // Quien ya está elegido no se esconde aunque quede lejos en la lista.
    const extra = chosen && !words.length ? near.filter((p) => chosen.has(p.id) && !found.includes(p)) : [];
    list.replaceChildren(...[...extra, ...found].map((p) => option({ node: face(p), label: nameOf(p), note: [kin(p.id), lifespan(p)].filter(Boolean).join(' · '), pressed: chosen ? chosen.has(p.id) : undefined, onclick: () => { onpick(p.id); if (chosen) draw(); } })),
      ...(!found.length ? [h('p', 'No encuentro a nadie con ese nombre. Prueba a escribir solo el nombre, sin apellidos.')] : !words.length && !all ? [h('button.text', { type: 'button', onclick: () => { all = true; draw(); } }, `Ver a toda la familia (${near.length})`)] : []));
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  draw();
  return h('div', near.length > 8 && input, list);
}

/* ---------- pantallas sueltas ---------- */
const SCREENS = {
  hello(other) {
    const name = plain(other ? '' : me?.name, { id: 'nombre', autocomplete: 'name', enterkeyhint: 'next' }), error = h('p.bad', { role: 'alert' });
    return h('form', { onsubmit: (e) => { e.preventDefault(); const value = name.value.trim(); if (!value) { error.textContent = 'Escribe tu nombre para seguir.'; name.focus(); return; } me = { id: null, name: value }; go('who'); } },
      h('h1', 'Ayúdanos a completar la historia de la familia'), h('p', 'Cuenta lo que recuerdes: una fecha, un nombre, una anécdota o una foto. No hace falta saberlo todo.'),
      h('label', { for: 'nombre' }, '¿Cómo te llamas?'), name, error, h('div.next', h('button.go', { type: 'submit' }, 'Continuar', icon('right'))));
  },
  who(everyone) {
    const done = async (id) => {
      if (byEmail()) try { await iAm(id); } catch (e) { wrong.textContent = e.message; return; }
      me = { ...me, id }; identity.set(me); if (arriving) { const [kind, preset] = arriving; arriving = null; start(kind, preset); } else go('home', null, { replace: true });
    }, wrong = h('p.bad', { role: 'alert' });
    // Con el nombre que acaba de escribir casi siempre basta: se le propone y no tiene que buscarse.
    const words = fold(me.name).split(/\s+/).filter(Boolean), alive = readers(ix), here = new Set(alive);
    const score = (p) => { const own = fold(fullName(p)).split(/\s+/), first = words[0] === own[0] || own.slice(1, fold(p.given).split(/\s+/).length).includes(words[0]); return first ? 1 + words.slice(1).filter((w) => own.includes(w)).length + (words[0] === own[0] ? 0.5 : 0) : 0; };
    const rated = alive.map((p) => [score(p), p]).filter(([n]) => n).sort((a, b) => b[0] - a[0]), best = words.length > 1 ? rated.filter(([n]) => n >= Math.max(2, rated[0]?.[0] - 0.5)) : rated;
    const likely = everyone ? [] : best.slice(0, 4).map(([, p]) => p);
    const hint = h('p.soft', 'Así te hablaremos de «tu abuela» o «tu tío».');
    if (likely.length) return h('div', h('h1', likely.length > 1 ? '¿Eres alguna de estas personas?' : '¿Eres tú?'), hint, h('div.list', likely.map((p) => option({ node: face(p), label: nameOf(p), note: [kin(p.id), lifespan(p)].filter(Boolean).join(' · '), onclick: () => done(p.id) })), option({ label: 'No, soy otra persona', sign: 'person', onclick: () => go('who', true) })), wrong);
    return h('div', h('h1', '¿Quién eres en el árbol?'), hint, h('div.list', option({ label: 'No estoy en la lista', sign: 'person', onclick: () => done(null) })), wrong, picker({ only: (p) => here.has(p), onpick: done }));
  },
  home() {
    const open = questions(), half = Object.values(drafts);
    return h('div', h('h1', `Hola, ${me.name.split(' ')[0]}. ¿Qué quieres contar?`),
      half.length > 0 && h('div.list', half.map((d) => option({ label: `Seguir con: ${KINDS[d.kind].toLowerCase()}`, note: d.person && person(d.person) ? `Sobre ${nameOf(person(d.person))}. Lo dejaste a medias.` : 'Lo dejaste a medias.', sign: 'edit', onclick: () => { draft = d; go('step', d.at ?? stepsFor(d)[0]); } }))),
      h('div.list',
        open.length > 0 && option({ label: 'Contestar preguntas cortas', note: open.length > 12 ? 'Hay muchas. Elige las que sepas y salta las demás.' : `Quedan ${open.length}. Elige la que sepas.`, sign: 'speak', cls: '.main', onclick: () => go('questions') }),
        option({ label: 'Contar lo que sé de alguien', note: 'Cuándo nació, dónde vivió, en qué trabajaba…', sign: 'person', onclick: () => start('datos') }),
        option({ label: 'Subir una foto o un documento', note: 'Fotos antiguas, partidas, cartas, recortes', sign: 'camera', onclick: () => start('foto') }),
        option({ label: 'Contar una historia', note: 'Una anécdota, un viaje, cómo se conocieron…', sign: 'heart', onclick: () => start('historia') }),
        option({ label: 'Añadir a un familiar que falta', note: 'Un hijo, una pareja, un bisabuelo…', sign: 'plus', onclick: () => start('familiar') }),
        option({ label: 'Avisar de un error', note: 'Algo del árbol que no es así', sign: 'warn', onclick: () => start('error') })),
      h('div.next', h('a.skip', { href: './' }, icon('tree'), 'Ver el árbol'), sent.length > 0 && h('button.text', { type: 'button', onclick: () => go('mine') }, session.role === 'owner' ? `Lo que se ha contado hasta ahora (${sent.length})` : `Lo que ya he contado (${sent.length})`)),
      h('p.small.soft', `¿No eres ${me.name}? `, h('button.text', { type: 'button', onclick: () => go('hello', true) }, 'Cambiar de persona')));
  },
  questions() {
    const all = questions(), list = h('div.list');
    let shown = 6;
    const draw = () => list.replaceChildren(...all.slice(0, shown).map((q) => option({ node: face(person(q.person)), label: q.text, note: noteOf(q), onclick: () => answer(q) })), ...(all.length > shown ? [h('button.text', { type: 'button', onclick: () => { shown += 8; draw(); } }, 'Ver más preguntas')] : []));
    draw();
    return h('div', h('h1', all.length ? 'Elige una que sepas' : 'No queda ninguna pregunta'), h('p.soft', all.length ? 'Si no estás seguro, también vale: lo puedes decir después.' : 'Ya nos has ayudado con todas. ¡Gracias!'), list, h('div.next', h('button.skip', { type: 'button', onclick: () => go('home') }, 'Volver al inicio')));
  },
  mine() {
    const says = { nuevo: 'Esperando revisión', aceptado: 'Ya está en el árbol', descartado: 'Revisado' };
    return h('div', h('h1', session.role === 'owner' ? 'Lo que se ha contado' : 'Lo que ya he contado'), sent.map((a) => h('dl.review', { style: { marginBottom: '16px' } }, h('div', h('dt', `${KINDS[a.kind]} · ${formatDate(a.at.slice(0, 10), { long: true })}`), h('dd', summary(a).map(([, v]) => v).join('\n')), h('span.state' + (a.status === 'aceptado' ? '.aceptado' : ''), says[a.status])))), h('div.next', h('button.skip', { type: 'button', onclick: () => go('home') }, 'Volver al inicio')));
  },
  thanks(added) {
    const next = questions()[0];
    return h('div', h('div.done', icon('heart'), h('h1', `¡Gracias, ${me.name.split(' ')[0]}!`), h('p', added ? 'Ya está en el árbol, con tu nombre como fuente.' : 'Ya nos ha llegado. Se revisa antes de añadirlo al árbol.')),
      next && h('div', h('h2', 'Ya que estás, ¿sabrías esto?'), h('div.list', option({ node: face(person(next.person)), label: next.text, note: noteOf(next), onclick: () => answer(next) }))),
      h('div.next', h('button.go', { type: 'button', onclick: () => go('home') }, 'Contar otra cosa'), h('a.skip', { href: './' }, icon('tree'), 'Ver el árbol')));
  },
  step: (key) => stepScreen(key),
};

/** Lo que ya se ha contestado y espera revisión, como «p-id:mother». */
const told = () => new Set(sent.filter((a) => a.status === 'nuevo').flatMap((a) => (a.kind === 'datos' ? Object.keys(a.facts ?? {}).map((k) => `${a.person}:${k}`) : a.kind === 'familiar' ? [a.person, ...(a.people ?? [])].map((id) => `${id}:${a.relation}`) : [])));
/** Preguntas abiertas, quitando las que ya se han contestado y las que se han saltado en esta visita. */
const questions = () => openQuestions(ix, rootId(), rootId() === me?.id, told()).filter((q) => !skipped.has(q.key));
/** De quién es hijo cada cual, para saber de qué familia se pregunta. */
function noteOf(q) {
  if (!q.of) return kin(q.person);
  const kids = q.kids.map(person), all = (sex) => kids.every((k) => k.sex === sex), many = kids.length > 1, of = person(q.of);
  if (of.id === me?.id) return many ? (all('F') ? 'Tus hijas' : 'Tus hijos') : all('F') ? 'Tu hija' : 'Tu hijo';
  const known = nameOf(of), rel = kin(of.id);
  if (q.person === me?.id) return `En el árbol ya está tu ${q.ask === 'mother' ? 'padre' : 'madre'}, ${known}`;
  return `${many ? (all('F') ? 'Hijas' : 'Hijos') : all('F') ? 'Hija' : all('M') ? 'Hijo' : 'Hijo o hija'} de ${known}${rel ? ` · ${rel}` : ''}`;
}
function answer(q) {
  if (q.ask === 'father' || q.ask === 'mother') start('familiar', { person: q.person, relation: q.ask, question: q.key, asked: q.text, note: noteOf(q) });
  else start('datos', { person: q.person, only: q.ask, question: q.key });
}
function start(kind, preset = {}) {
  draft = { kind, facts: {}, ...preset, given: Object.keys(preset).filter((k) => ['person', 'relation', 'people'].includes(k)) };
  // Entrar no basta para guardar un borrador: se guarda al contestar la primera pregunta.
  go('step', stepsFor(draft)[0]);
}

/* ---------- preguntas de cada tipo de aporte ---------- */
function stepsFor(d) {
  const p = person(d.person), gone = d.facts.living === 'no' || (d.kind === 'datos' && dead(p)), has = (k) => d.given?.includes(k);
  const ending = gone ? ['deathDate', 'deathPlace'] : [];
  if (d.kind === 'datos') {
    if (d.only) return [d.only, ...(d.only === 'living' && gone ? ['deathDate'] : []), 'source', 'review'];
    const blank = { living: !p?.living && !dead(p) && p?.id !== me?.id, birthDate: !p?.birth?.date, birthPlace: !p?.birth?.place, deathDate: !p?.death?.date, deathPlace: !p?.death?.place, occupation: !p?.occupation };
    return [!has('person') && 'person', ...['living', 'birthDate', 'birthPlace', ...ending, 'occupation'].filter((k) => blank[k]), 'text', 'source', 'review'].filter(Boolean);
  }
  if (d.kind === 'familiar') {
    const first = [!has('person') && 'person', !has('relation') && 'relation', couples(d).length > 0 && 'match'], many = brood(d).length > 1 ? ['whole', d.whole === 'algunos' && 'kids'] : [];
    if (d.found) return [...first, ...many, 'source', 'review'].filter(Boolean);
    return [...first, 'name', ...many, shares(d).length > 0 && 'share', !['father', 'mother'].includes(d.relation) && 'sex', 'living', 'birthDate', 'birthPlace', ...ending, 'occupation', 'text', 'source', 'review'].filter(Boolean);
  }
  if (d.kind === 'foto') return ['files', 'people', 'paper', 'date', 'place', 'text', 'review'];
  if (d.kind === 'historia') return ['people', 'text', 'date', 'place', 'files', 'source', 'review'];
  return [!has('person') && 'person', 'text', 'review'].filter(Boolean);
}
const shares = (d) => (d.person && d.relation ? shareOptions(ix, person(d.person), d.relation) : []);
/** Del padre o la madre que se añade: el otro, si ya se conoce. */
const otherOf = (d) => { const slot = ['father', 'mother'].indexOf(d.relation); return slot < 0 ? null : person(parentLinks(ix, person(d.person))[1 - slot]?.id) ?? null; };
/** Hermanos a los que les falta lo mismo, incluida la persona por la que se pregunta: una sola respuesta puede valer para todos. */
function brood(d) {
  const other = otherOf(d), half = other && halfKnown(ix, other.id, told()), kids = half?.ask === d.relation ? half.kids.map((c) => c.id) : [];
  return kids.includes(d.person) ? kids : [];
}
/** Parejas del otro padre o madre que ya están en el árbol: quizá no haga falta escribir a nadie. */
function couples(d) {
  const other = otherOf(d), wrong = d.relation === 'father' ? 'F' : 'M';
  return other ? closeFamily(ix, other.id).partners.map((x) => x.person).filter((p) => p.sex !== wrong) : [];
}
/** De quién se habla, para redactar las preguntas. */
function subject() {
  if (draft.found) return { name: shortName(person(draft.found)), alive: !!person(draft.found)?.living };
  if (draft.kind === 'familiar') return { name: easyName(draft.facts.given?.split(' ')[0]) || 'esta persona', alive: draft.facts.living === 'si' };
  const p = person(draft.person);
  return { name: draft.only ? nameOf(p) : shortName(p), alive: !!p?.living || draft.facts.living === 'si', me: !!p && p.id === me?.id };
}

/** Una pregunta corta se puede dejar sin contestar: no se guarda nada y se vuelve a la lista. */
const dodge = () => draft.question && { skip: 'No lo sé', dodge: true };
const groupWords = (ids) => { const f = ids.every((id) => person(id).sex === 'F'); return ids.length === 2 ? { all: f ? 'las dos' : 'los dos', some: f ? 'una' : 'uno' } : { all: f ? 'todas' : 'todos', some: f ? 'algunas' : 'algunos' }; };

const choice = (key, options, { inFacts, after } = {}) => {
  const box = inFacts ? draft.facts : draft;
  return { body: h('div.list', options.filter(Boolean).map((o) => option({ ...o, pressed: o.disabled ? undefined : box[key] === o.value, onclick: () => { if (key === 'relation' && box[key] !== o.value) for (const k of ['share', 'found', 'fresh', 'whole', 'people']) delete draft[k]; box[key] = o.value; if (after?.(o.value) !== false) advance(); } }))), noGo: true };
};

function dateStep(title, value, set, { hint } = {}) {
  const now = parseDate(value), clean = (n) => (n ? String(n) : '');
  const d = plain(clean(now?.d), { id: 'dia', inputmode: 'numeric', maxlength: 2, placeholder: '—' }), y = plain(clean(now?.y), { id: 'anio', inputmode: 'numeric', maxlength: 4, placeholder: '1952' });
  const m = h('select.box', { id: 'mes' }, ['—', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map((t, i) => h('option', { value: i || '' }, t))), about = h('input', { type: 'checkbox', checked: now?.kind === 'about' });
  m.value = clean(now?.m);
  return { title, hint: hint ?? 'Si solo sabes el año, escribe solo el año.', body: h('div', h('div.date', h('div', h('label', { for: 'dia' }, 'Día'), d), h('div', h('label', { for: 'mes' }, 'Mes'), m), h('div', h('label', { for: 'anio' }, 'Año'), y)), h('label.tick', about, 'No es exacto, es más o menos')), read() {
    const [dd, mm, yy] = [d.value.trim(), m.value, y.value.trim()], pad = (n) => String(n).padStart(2, '0'), thisYear = new Date().getFullYear();
    if (!yy && !dd && !mm) return 'Escribe al menos el año, o pulsa «No lo sé».';
    if (!/^\d{4}$/.test(yy)) return yy ? 'Escribe el año con cuatro cifras, por ejemplo 1952.' : 'Falta el año. Si no lo sabes, pon uno aproximado y marca «más o menos».';
    if (dd && !mm) return 'Falta el mes. Si no lo sabes, borra el día.';
    if (dd && !/^\d{1,2}$/.test(dd)) return 'El día tiene que ser un número del 1 al 31.';
    const text = `${about.checked ? '~' : ''}${[yy, mm && pad(mm), dd && pad(dd)].filter(Boolean).join('-')}`, real = !dd || new Date(Date.UTC(+yy, +mm, 0)).getUTCDate() >= +dd;
    if (!parseDate(text) || !real) return 'Esa fecha no existe. Mira el día y el mes.';
    if (+yy < 1500 || new Date(+yy, (mm || 1) - 1, dd || 1) > new Date()) return +yy > thisYear || +yy >= 1500 ? 'Esa fecha todavía no ha llegado. Mira el año.' : 'Ese año parece demasiado antiguo.';
    set(text);
  }, skip: 'No lo sé', clear: () => set(undefined) };
}
function placeStep(title, value, set) {
  const input = plain(value, { 'aria-label': 'Lugar', placeholder: 'Ciudad o pueblo, y estado o país' }), used = new Map();
  for (const p of ix.people.values()) for (const e of [p.birth, p.death]) if (e?.place) used.set(e.place, (used.get(e.place) ?? 0) + 1);
  const known = [...ix.places.values()].sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0)).slice(0, 5).map((p) => [p.name, p.region].filter(Boolean).map(easyName).join(', '));
  return { title, body: h('div', input, known.length > 0 && h('p.small.soft', { style: { marginBottom: '8px' } }, 'O toca uno de estos:'), h('div.hints', known.map((t) => h('button', { type: 'button', onclick: () => { input.value = t; advance(); } }, t)))), read() { const v = input.value.trim(); if (!v) return 'Escribe el lugar, o pulsa «No lo sé».'; set(v); }, skip: 'No lo sé', clear: () => set(undefined) };
}

const STORY_IDEAS = ['¿Cómo se conocieron?', '¿Por qué se mudaron?', '¿Se salvó alguna vez de algo grave?', '¿Qué cocinaba?', '¿Qué decía siempre?', '¿Cómo era su casa?', '¿Qué hacía para divertirse?'];
const STEPS = {
  person: () => ({ title: { datos: '¿De quién quieres hablar?', familiar: '¿De quién es familiar?', error: '¿En la ficha de quién está el error?' }[draft.kind], hint: draft.kind === 'familiar' && 'Elige a alguien que ya esté en el árbol. Por ejemplo, si falta tu hija, elígete a ti.', body: picker({ onpick: (id) => { if (draft.person !== id) { draft.person = id; if (draft.kind === 'datos') draft.facts = {}; for (const k of ['relation', 'share', 'found', 'fresh', 'whole']) delete draft[k]; if (draft.kind === 'familiar') delete draft.people; } advance(); } }), noGo: true }),
  /** ¿Es alguien que ya está en el árbol? */
  match() {
    const pick = (id) => { if (id) { draft.found = id; draft.facts = {}; delete draft.fresh; } else { delete draft.found; draft.fresh = true; } advance(); }, other = otherOf(draft);
    return { title: draft.asked ?? `¿Quién es ${draft.relation === 'father' ? 'el padre' : 'la madre'} de ${nameOf(person(draft.person))}?`, hint: draft.note, noGo: true, ...dodge(),
      body: h('div.list', couples(draft).map((p) => option({ node: face(p), label: nameOf(p), note: `Ya está en el árbol, como pareja de ${other.id === me?.id ? 'ti' : nameOf(other)}`, pressed: draft.found === p.id, onclick: () => pick(p.id) })), option({ label: 'Es otra persona', sign: 'plus', pressed: !!draft.fresh, onclick: () => pick() })) };
  },
  /** Hermanos no quiere decir de la misma madre: se pregunta, no se da por hecho. */
  whole() {
    const group = brood(draft), w = groupWords(group), is = draft.relation === 'father' ? 'el padre' : 'la madre';
    return { title: `¿${subject().name} es ${is} de ${w.all}?`, hint: `${listed(group.map((id) => (id === me?.id ? 'tú' : easyName(person(id).given))))}.`.replace(/^t/, 'T'), ...choice('whole', [{ value: 'todos', label: `Sí, de ${w.all}` }, { value: 'algunos', label: `Solo de ${w.some}` }], { after: (v) => { draft.people = v === 'todos' ? group.filter((id) => id !== draft.person) : []; } }) };
  },
  kids() {
    const group = brood(draft), chosen = new Set(draft.picked ?? []);
    return { title: `¿De quién es ${draft.relation === 'father' ? 'padre' : 'madre'} ${subject().name}?`, hint: 'Toca a cada uno.', body: picker({ chosen, only: (p) => group.includes(p.id), onpick: (id) => { chosen.has(id) ? chosen.delete(id) : chosen.add(id); draft.picked = [...chosen]; } }), read() { const ids = group.filter((id) => chosen.has(id)); if (!ids.length) return 'Elige al menos a una persona.'; [draft.person, ...draft.people] = ids; } };
  },
  relation() {
    const p = person(draft.person), [f, m] = parentLinks(ix, p), n = shortName(p), own = p.id === me?.id, su = own ? 'Mi' : 'Su', has = (l) => l && `Ya está en el árbol: ${nameOf(person(l.id))}`;
    return { title: own ? '¿A quién quieres añadir?' : `¿Qué es de ${nameOf(p)}?`, ...choice('relation', [{ value: 'child', label: `${su} hijo o ${su.toLowerCase()} hija` }, { value: 'partner', label: `${su} pareja` }, { value: 'father', label: `${su} padre`, note: has(f), disabled: !!f }, { value: 'mother', label: `${su} madre`, note: has(m), disabled: !!m }, { value: 'sibling', label: `${su} hermano o ${su.toLowerCase()} hermana`, disabled: !f && !m, note: !f && !m && own ? 'Antes hay que añadir a tu padre o a tu madre.' : `Antes hay que añadir al padre o a la madre de ${n}.` }]) };
  },
  name() {
    const given = plain(draft.facts.given, { id: 'nom', autocapitalize: 'words' }), surname = plain(draft.facts.surname, { id: 'ape', autocapitalize: 'words' });
    return { ...dodge(), hint: draft.note, title: draft.asked ?? `¿Cómo se llama${draft.relation === 'child' || draft.relation === 'sibling' || draft.relation === 'partner' ? '' : ' o se llamaba'} ${draft.person === me?.id ? 'tu' : 'su'} ${{ father: 'padre', mother: 'madre', partner: 'pareja', child: 'hijo o hija', sibling: 'hermano o hermana' }[draft.relation]}?`, body: h('div', h('label', { for: 'nom' }, 'Nombre'), given, h('label', { for: 'ape' }, 'Apellidos'), h('p.small.soft', 'Si no los sabes, déjalo vacío.'), surname), read() { if (!given.value.trim()) return 'Escribe al menos el nombre.'; draft.facts.given = given.value.trim(); draft.facts.surname = surname.value.trim(); } };
  },
  share: () => ({ title: draft.relation === 'sibling' ? `¿${subject().name} es del mismo padre y de la misma madre?` : `¿Quién es el otro padre o la madre de ${subject().name}?`, ...choice('share', shares(draft).map(([value, label]) => ({ value, label: value === 'both' ? 'Sí, de los dos' : label }))) }),
  sex: () => ({ title: `${subject().name} es…`, ...choice('sex', [{ value: 'F', label: 'Mujer' }, { value: 'M', label: 'Hombre' }], { inFacts: true }), skip: 'Prefiero no decirlo', clear: () => { delete draft.facts.sex; } }),
  living: () => ({ title: `¿Vive ${subject().name}?`, ...choice('living', [{ value: 'si', label: 'Sí, vive' }, { value: 'no', label: 'No, ya falleció' }], { inFacts: true, after: (v) => { if (v === 'si') { delete draft.facts.deathDate; delete draft.facts.deathPlace; } } }), skip: 'No lo sé', clear: () => { delete draft.facts.living; } }),
  birthDate: () => dateStep(subject().me ? '¿Cuándo naciste?' : `¿Cuándo nació ${subject().name}?`, draft.facts.birthDate, (v) => { draft.facts.birthDate = v; }),
  birthPlace: () => placeStep(subject().me ? '¿Dónde naciste?' : `¿Dónde nació ${subject().name}?`, draft.facts.birthPlace, (v) => { draft.facts.birthPlace = v; }),
  deathDate: () => dateStep(`¿Cuándo falleció ${subject().name}?`, draft.facts.deathDate, (v) => { draft.facts.deathDate = v; }),
  deathPlace: () => placeStep(`¿Dónde falleció ${subject().name}?`, draft.facts.deathPlace, (v) => { draft.facts.deathPlace = v; }),
  occupation() {
    const s = subject(), input = plain(draft.facts.occupation, { 'aria-label': 'Oficio', placeholder: 'Maestra, agricultor, comerciante…' });
    return { title: s.me ? '¿A qué te dedicas?' : `¿A qué se dedica${s.alive ? '' : 'ba'} ${s.name}?`, body: input, read() { const v = input.value.trim(); if (!v) return 'Escribe su oficio, o pulsa «No lo sé».'; draft.facts.occupation = v; }, skip: 'No lo sé', clear: () => { delete draft.facts.occupation; } };
  },
  text() {
    const s = draft.kind === 'historia' || draft.kind === 'foto' ? null : subject(), k = draft.kind, must = k === 'historia' || k === 'error';
    const area = h('textarea.box', { value: draft.text ?? '', 'aria-label': 'Escribe aquí', oninput: () => { draft.text = area.value; clearTimeout(area.wait); area.wait = setTimeout(saveDraft, 500); } });
    return { title: { historia: 'Cuéntalo con tus palabras', foto: '¿Qué se ve, o qué recuerdas?', error: '¿Qué está mal, y cómo sería lo correcto?' }[k] ?? `¿Quieres contar algo más de ${s.me ? 'ti' : s.name}?`, body: h('div', k !== 'error' && tip('Si no te gusta escribir, toca el micrófono del teclado y habla.'), k === 'historia' && h('div', h('p.small.soft', { style: { marginBottom: '8px' } }, 'Por si no sabes por dónde empezar:'), h('div.hints', STORY_IDEAS.map((t) => h('button', { type: 'button', onclick: () => { area.value = `${area.value.trim()}${area.value.trim() ? '\n\n' : ''}${t}\n`; draft.text = area.value; area.focus(); } }, t)))), area), read() { const v = area.value.trim(); if (!v && must) return 'Escribe algo para seguir.'; draft.text = v; }, skip: !must && 'No, seguir', clear: () => { delete draft.text; } };
  },
  people() {
    const chosen = new Set(draft.people ?? []), others = plain(draft.others, { id: 'otros', placeholder: 'Por ejemplo: su vecina Elvira' });
    return { title: draft.kind === 'foto' ? '¿Quién sale?' : '¿De quién es esta historia?', hint: 'Toca a todas las personas que haga falta.', body: h('div', picker({ chosen, onpick: (id) => { chosen.has(id) ? chosen.delete(id) : chosen.add(id); draft.people = [...chosen]; } }), h('label', { for: 'otros' }, '¿Alguien que no está en la lista?'), others), read() { draft.people = [...chosen]; draft.others = others.value.trim(); if (!chosen.size && !draft.others) return draft.kind === 'foto' ? 'Elige a alguien, o pulsa «No lo sé».' : 'Elige al menos a una persona.'; }, skip: draft.kind === 'foto' && 'No lo sé', clear: () => { delete draft.people; delete draft.others; } };
  },
  paper: () => ({ title: '¿Qué es?', ...choice('paper', Object.entries(PAPERS).map(([value, label]) => ({ value, label }))) }),
  date: () => dateStep(draft.kind === 'foto' ? '¿De cuándo es?' : '¿Cuándo pasó?', draft.date, (v) => { draft.date = v; }, { hint: 'Vale un año aproximado.' }),
  place: () => placeStep(draft.kind === 'foto' ? '¿De dónde es?' : '¿Dónde pasó?', draft.place, (v) => { draft.place = v; }),
  files() {
    const must = draft.kind === 'foto', photos = h('div.photos'), note = h('p.soft', { role: 'status' }), wrong = h('p.bad', { role: 'alert' });
    draft.files ??= [];
    const draw = () => photos.replaceChildren(...draft.files.map((f, i) => h('figure', isPdf(f) ? h('span.pdf', 'PDF') : h('img', { src: mediaUrl(f), alt: `Foto ${i + 1}` }), h('button', { type: 'button', 'aria-label': `Quitar la foto ${i + 1}`, onclick: () => { draft.files = draft.files.filter((x) => x !== f); saveDraft(); draw(); } }, 'Quitar'))));
    const take = async (input) => {
      const list = [...input.files]; input.value = '';
      if (!list.length || busy) return;
      busy = true; wrong.textContent = '';
      const mine = draft, failed = [];
      for (const [i, f] of list.entries()) {
        note.textContent = list.length > 1 ? `Subiendo ${i + 1} de ${list.length}…` : 'Subiendo…';
        try { const small = await lighten(f); mine.files.push((await api('/api/media', { file: small, name: small.name })).file); } catch (e) { failed.push(`${f.name}: ${e.message}`); }
        draw();
      }
      busy = false; drafts[mine.kind] = mine; keep('aportar-borradores', drafts);
      note.textContent = mine.files.length ? `${plural(mine.files.length, 'archivo listo', 'archivos listos')}.` : ''; wrong.textContent = failed.join('\n');
    };
    const pick = h('input', { type: 'file', hidden: true, multiple: true, accept: 'image/jpeg,image/png,image/webp,application/pdf', onchange: () => take(pick) }), shoot = h('input', { type: 'file', hidden: true, accept: 'image/*', capture: 'environment', onchange: () => take(shoot) });
    draw();
    return { title: must ? 'Elige la foto o el documento' : '¿Tienes alguna foto de esto?', hint: must && 'Si es de papel, hazle una foto con buena luz y sin sombras. Puedes subir varias páginas.', body: h('div', photos, note, wrong, h('div.list', matchMedia('(pointer: coarse)').matches && option({ label: 'Hacer una foto ahora', sign: 'camera', onclick: () => shoot.click() }), option({ label: draft.files.length ? 'Añadir otra' : 'Elegir de este aparato', note: 'Fotos o PDF', sign: 'plus', cls: '.drop', onclick: () => pick.click() })), pick, shoot), read() { if (busy) return 'Espera a que termine de subir.'; if (!draft.files.length) return must ? 'Todavía no has elegido ninguna.' : 'Elige una foto, o pulsa «No tengo».'; }, skip: !must && 'No tengo', clear: () => { draft.files = []; } };
  },
  source() {
    const teller = plain(draft.teller, { id: 'quien', placeholder: 'Por ejemplo: la tía Elvira' }), extra = h('div', { hidden: draft.source !== 'contado' }, h('label', { for: 'quien' }, '¿Quién te lo contó?'), h('p.small.soft', 'Si te acuerdas.'), teller, h('div.next', h('button.go', { type: 'button', onclick: () => { draft.teller = teller.value.trim(); advance(); } }, 'Continuar', icon('right'))));
    const labels = { vivido: ['Lo sé de primera mano', 'Lo viví, o es de mi casa'], contado: ['Me lo contaron'], papel: ['Lo he visto escrito', 'En un papel, una foto o una lápida'], duda: ['No estoy seguro', 'También nos sirve como pista'] };
    const part = choice('source', Object.keys(SOURCES).map((value) => ({ value, label: labels[value][0], note: labels[value][1] })), { after: (v) => { if (v !== 'contado') { delete draft.teller; return true; } go('step', 'source', { replace: true }); $('page').querySelector('#quien').focus(); return false; } });
    return { title: '¿Cómo lo sabes?', hint: 'Nos ayuda a saber qué hay que comprobar.', body: h('div', part.body, extra), noGo: true };
  },
  review() {
    const rows = summary(draft), error = h('p.bad', { role: 'alert' });
    let ready = true;
    try { cleanAporte({ ...draft, name: me.name }); } catch (e) { ready = false; error.textContent = `${e.message}. Vuelve atrás para completarlo.`; }
    const send = h('button.go', { type: 'button', disabled: !ready, onclick: async () => {
      if (busy) return;
      busy = send.disabled = true; send.replaceChildren('Enviando…'); error.textContent = '';
      try {
        const got = await api('/api/aportes', { body: cleanAporte({ ...draft, name: me.name }) });
        const added = await add(got);
        sent.unshift(added ? { ...got, status: 'aceptado' } : got); delete drafts[draft.kind]; keep('aportar-borradores', drafts); draft = null;
        go('thanks', added, { replace: true });
      } catch (e) { error.textContent = `No se ha enviado. ${e.message}`; send.disabled = false; send.replaceChildren('Enviar'); } finally { busy = false; }
    } }, 'Enviar');
    return { title: '¿Está bien así?', hint: 'Si hay algo mal, pulsa «Atrás» para cambiarlo.', body: h('div', h('dl.review', rows.map(([k, v]) => h('div', h('dt', k), h('dd', v)))), draft.files?.length > 0 && h('div.photos', draft.files.map((f) => (isPdf(f) ? h('span.pdf', 'PDF') : h('img', { src: mediaUrl(f), alt: '' })))), error, h('div.next', send)), noGo: true };
  },
};

/** Pasa al árbol lo recién contado si puede entrar sin revisión. Si no puede, o algo falla, se queda esperando: nada se pierde. */
async function add(aporte) {
  if (!byEmail() || session.level !== 'editar') return false;
  try {
    const now = await api('/api/data'), ops = easyOps(now, buildIndex(now), aporte);
    if (!ops) return false;
    data = await api(`/api/aportes/${aporte.id}`, { body: { status: 'aceptado', ops: asPatches(now, ops) } }); ix = buildIndex(data);
    return true;
  } catch { return false; }
}

/** Lo contado, en filas [pregunta, respuesta] fáciles de repasar. */
function summary(a) {
  const p = person(a.person), role = (RELATIONS[a.relation] ?? 'familiar').replace(/^./, (c) => c.toUpperCase()), of = listed([p, ...(a.people ?? []).map(person)].filter(Boolean).map(nameOf)) || '—';
  const about = a.kind === 'familiar' ? (a.found ? [role, person(a.found) ? nameOf(person(a.found)) : '—'] : ['Falta', `${role} de ${of}`]) : a.person && ['Sobre', p ? nameOf(p) : '—'];
  const share = a.share && p && shareOptions(ix, p, a.relation).find(([v]) => v === a.share)?.[1];
  return [about, a.found && ['De', of], share && [a.relation === 'sibling' ? 'Hermano o hermana' : 'Su otro padre o madre', share], ...Object.keys(FACTS).filter((k) => a.facts?.[k]).map((k) => [FACTS[k], showFact(k, a.facts[k])]), a.kind !== 'familiar' && (a.people?.length > 0 || a.others) && ['Personas', [...(a.people ?? []).map((id) => nameOf(person(id))), a.others].filter(Boolean).join(', ')], a.paper && ['Qué es', PAPERS[a.paper]], a.date && ['Fecha', formatDate(a.date, { long: true })], a.place && ['Lugar', a.place], a.text && ['Lo que cuentas', a.text], a.files?.length > 0 && ['Archivos', plural(a.files.length, 'archivo', 'archivos')], a.source && ['Cómo lo sabes', [SOURCES[a.source], a.teller].filter(Boolean).join(': ')]].filter(Boolean);
}

function advance() {
  const steps = stepsFor(draft), at = steps.indexOf(screenKey);
  draft.at = steps[at + 1] ?? 'review';
  saveDraft();
  go('step', draft.at);
}
let screenKey = null;
function stepScreen(key) {
  const steps = stepsFor(draft);
  screenKey = steps.includes(key) ? key : steps[0];
  const s = STEPS[screenKey](), at = steps.indexOf(screenKey), error = h('p.bad', { role: 'alert' }), p = person(draft.person);
  const next = () => { const wrong = s.read?.(); if (wrong) { error.textContent = wrong; error.scrollIntoView({ block: 'nearest' }); return; } advance(); };
  return h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!s.noGo) next(); } },
    h('div.steps', { role: 'progressbar', 'aria-label': 'Avance', 'aria-valuemin': 0, 'aria-valuemax': steps.length, 'aria-valuenow': at + 1 }, h('i', { style: { width: `${((at + 1) / steps.length) * 100}%` } })),
    p && screenKey !== 'person' && !draft.only && draft.kind !== 'familiar' && h('div.about', face(p), h('span', nameOf(p), kin(p.id) && h('span', { style: { display: 'block' } }, kin(p.id)))),
    h('h1', s.title), s.hint && h('p.soft', s.hint), s.body, error,
    (!s.noGo || s.skip) && h('div.next', !s.noGo && h('button.go', { type: 'submit' }, 'Continuar', icon('right')), s.skip && h('button.skip', { type: 'button', onclick: () => { s.clear?.(); if (draft.question && (draft.only || s.dodge)) { skipped.add(draft.question); if (drafts[draft.kind] === draft) delete drafts[draft.kind]; keep('aportar-borradores', drafts); go('questions', null, { replace: true }); } else advance(); } }, s.skip)));
}

/* ---------- arranque ---------- */
let arriving = null;
document.documentElement.classList.toggle('big', memory('aportar-letra', false) === true);
reportErrors();
try {
  await whoAmI();
  if (session.level === 'mirar') throw new Error('Ahora mismo solo puedes mirar el árbol. Habla con quien lo administra si quieres contar algo.');
  [data, sent] = await Promise.all([api('/api/data'), api('/api/aportes')]);
  ix = buildIndex(data);
  if (!data.people.length) throw new Error('El árbol todavía está vacío.');
  // Quien ya ha dicho quién es en el árbol no tiene que repetirlo aquí.
  if (byEmail()) me = ix.people.has(session.person) ? { id: session.person, name: nameOf(person(session.person)) } : session.person === '' && me?.name ? { id: null, name: me.name } : null;
  if (me && me.id && !ix.people.has(me.id)) me = { ...me, id: null };
  for (const [k, d] of Object.entries(drafts)) if (!Object.hasOwn(KINDS, k) || [d.person, d.found].some((id) => id && !ix.people.has(id))) delete drafts[k];
  // Enlaces desde el árbol: #datos/p-id, #familiar/p-id/mother, #foto/p-id, #historia/p-id, #error/p-id
  const [kind, id, relation] = location.hash.slice(1).split('/');
  if (Object.hasOwn(KINDS, kind)) arriving = [kind, ix.people.has(id) ? (kind === 'foto' || kind === 'historia' ? { people: [id] } : { person: id, ...(Object.hasOwn(RELATIONS, relation ?? '') && { relation }) }) : {}];
  const back = history.state;
  if (!me?.name) go('hello', null, { replace: true });
  else if (arriving) { const [k, preset] = arriving; arriving = null; go('home', null, { replace: true }); start(k, preset); }
  else if (back?.screen === 'step' && drafts[back.kind]) { draft = drafts[back.kind]; go('step', back.arg, { replace: true }); }
  else go('home', null, { replace: true });
} catch (e) {
  $('page').replaceChildren(h('h1', 'No se ha podido abrir'), h('p', e.message), h('div.next', e.ask ? h('a.go', { href: e.ask }, 'Pedir acceso') : h('button.go', { type: 'button', onclick: () => location.reload() }, 'Probar otra vez')));
}
