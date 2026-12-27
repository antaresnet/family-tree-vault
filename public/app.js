import { buildIndex, fullName, search, validate, COLLECTIONS } from './lib/model.js';
import { easyName, kinFor, readers } from './lib/aportes.js';
import { formatDate, lifespan } from './lib/dates.js';
import { importGedcom, exportGedcom } from './lib/gedcom.js';
import { asPatches, checkAsFamily } from './lib/permisos.js';
import { closeMenus, h, icon, menu, dialog, pill, toast, plural, saveFile } from './ui.js';
import { forms } from './forms.js';
import { api, iAm, lighten, reportErrors, session, whoAmI } from './api.js';
import { createPanel, avatar } from './views/person.js';
import { createViewer } from './views/viewer.js';
import * as tree from './views/tree.js';
import * as documents from './views/documents.js';
import * as timeline from './views/timeline.js';
import * as places from './views/places.js';
import * as story from './views/story.js';
import * as inbox from './views/inbox.js';
import * as registro from './views/registro.js';
import * as invitar from './views/invitar.js';

const VIEWS = { arbol: ['Árbol', tree], documentos: ['Documentos', documents], cronologia: ['Cronología', timeline], lugares: ['Lugares', places], relato: ['Relato', story], aportes: [null, inbox], registro: [null, registro], invitar: [null, invitar] };
const PRIVATE = ['aportes', 'registro', 'invitar'];
const $ = (id) => document.getElementById(id);
const store = (() => { try { return JSON.parse(localStorage.getItem('arbol') ?? '{}'); } catch { return {}; } })();

const app = {
  data: null, ix: null, root: null, route: { view: 'arbol', params: {} },
  settings: { chart: 'fan', gens: matchMedia('(max-width: 640px)').matches ? 3 : 0, docView: 'gallery', timeline: 'stories', cell: 210, ...store },
  kin: (id) => { if (!kinCache.has(id)) kinCache.set(id, kinFor(app.ix, app.root, id, app.isMe)); return kinCache.get(id); },
  panelOpen: () => !!app.route.params.p,
  // Cada cual dice quién es y ve el árbol y los parentescos desde su sitio. `lens`: mirar un rato desde otra persona.
  isMe: true, owner: true, lens: null, aportes: [], remember: () => remember(),
  // Lo que se enseña según el permiso. Quien manda es el servidor: esto solo evita ofrecer lo que rechazaría.
  get canEdit() { return app.owner || session.level === 'editar'; }, get canTell() { return app.owner || session.level !== 'mirar'; },
  get you() { return app.isMe ? 'ti' : easyName(app.ix.people.get(app.root)?.given?.split(' ')[0]); },
  /** Abre el formulario de la familia, con la persona y el tema ya elegidos. */
  tell: (kind, ...more) => { location.href = `aportar${kind ? `#${[kind, ...more].join('/')}` : ''}`; },
  async settle(aporte, status, ops, message) {
    try { saved(await api(`/api/aportes/${aporte.id}`, { body: { status, ops: asPatches(app.data, ops) } })); await loadAportes(); view.refresh(); if (message) toast(message); return true; } catch (e) { toast(`No se ha guardado. ${e.message}`, { error: true }); return false; }
  },
  set(change) { Object.assign(app.settings, change); remember(); mountView(); },
  setTools: (...nodes) => $('tools').replaceChildren(...nodes.filter(Boolean)),
  setCentre: (node) => centre.replaceChildren(...(node ? [node] : [])),
  announce: (text) => { $('live').textContent = text; },
  announceError: (text) => toast(text, { error: true }),
  go(view, params) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString(), next = `#/${view}${q ? `?${q}` : ''}`;
    if (next !== location.hash) history.pushState(null, '', next);
    applyRoute();
  },
  openPerson: (id) => app.go(app.route.view, { ...app.route.params, p: id }),
  openDoc(id, list, more) { docList = list ?? docList; app.go(app.route.view, { ...app.route.params, ...more, d: id }); },
  showInTree(id) {
    if (app.settings.chart === 'list') { app.settings.chart = 'fan'; remember(); if (app.route.view === 'arbol') mountView(); }
    if (app.settings.gens) { app.settings.gens = 0; remember(); if (app.route.view === 'arbol') mountView(); }
    app.go('arbol', { p: id });
    if (!view.show(id)) toast(`${fullName(app.ix.people.get(id))} no es antepasado directo. En su ficha, abre el menú y elige «Ver el árbol desde aquí».`);
  },
  showLines(person, lines) {
    dialog(lines.length > 1 ? `Líneas hasta ${app.you}` : `La línea hasta ${app.you}`, h('div', lines.length > 1 && h('p.muted', `Parientes que se casaron entre sí hacen que ${person.given} aparezca por más de un camino.`), lines.map((line, i) => h('section.group', lines.length > 1 && h('h3', `Línea ${i + 1}`), line.toReversed().map((id) => { const p = app.ix.people.get(id); return h('button.row', { type: 'button', onclick: (e) => { e.currentTarget.closest('dialog').close(); app.openPerson(id); } }, avatar(p), h('span', h('strong', fullName(p)), h('small', [app.kin(id), lifespan(p)].filter(Boolean).join(' · ')))); })))));
  },
  /**
   * Guarda. `before`: el árbol que tenía delante quien escribía, para no pisar lo que otra persona cambie mientras tanto.
   * `strict`: el error se lanza, para que lo enseñe el formulario junto al botón.
   */
  async save(ops, message, before = app.data, { strict = false } = {}) {
    try {
      const changes = asPatches(before, ops);
      if (!app.owner) checkAsFamily(before, changes);
      if (changes.length) saved(await api('/api/mutate', { body: { ops: changes } }));
      if (message) toast(changes.length ? message : 'No había nada que cambiar');
      return true;
    } catch (e) {
      if (session.cloud) reload().catch(() => {});
      if (strict) throw new Error(`No se ha guardado. ${e.message}`);
      toast(`No se ha guardado. ${e.message}`, { error: true }); return false;
    }
  },
  async undo(tx) {
    try { saved(await api(`/api/registro/${tx}/deshacer`, { body: {} })); await loadAportes(); toast('Deshecho: vuelve a estar como antes'); return true; } catch (e) { toast(e.message, { error: true }); return false; }
  },
  /** Mira el árbol desde otra persona sin cambiar quién eres. null: vuelve a tu sitio. */
  lookFrom(id) {
    app.lens = id; raw = ''; use(app.data);
    // Se monta de nuevo para encuadrar el árbol nuevo.
    mounted = null; app.go('arbol', {});
    toast(id ? `Ves el árbol como lo vería ${easyName(fullName(app.ix.people.get(id)))}` : 'Vuelves a verlo desde tu sitio');
  },
  /** `only`: el correo cuyo rastro se quiere ver al abrir el registro. */
  pickPerson, checkNews: () => checkNews(), only: '',
  async upload(file) {
    try {
      // En este equipo se guarda el original; por internet viaja una copia más ligera.
      const sent = session.cloud ? await lighten(file) : file;
      return (await api('/api/media', { file: sent, name: sent.name })).file;
    } catch (e) { toast(`No se ha podido copiar ${file.name}. ${e.message}`, { error: true }); return null; }
  },
  // Quien puede editar lo hace aquí mismo; quien solo propone va al formulario, que espera revisión; quien solo mira, ni una cosa ni la otra.
  editPerson: (p) => change(() => forms.person(app, p), p ? ['datos', p.id] : ['familiar']), addRelative: (id, kind) => change(() => forms.relative(app, id, kind), ['familiar', id, kind]),
  editEvent: (p, i) => change(() => forms.event(app, p, i), ['historia', p.id]), editDoc: (d) => change(() => forms.document(app, d), ['foto', ...(d?.people?.slice(0, 1) ?? [])]),
  editStory: (s) => change(() => forms.writing(app, 'stories', s), ['historia']), editChapter: (c) => change(() => forms.writing(app, 'chapters', c), ['historia']), editPlace: (p) => app.owner && forms.place(app, p),
};
const change = (edit, tell) => (app.canEdit ? edit() : app.canTell ? app.tell(...tell) : toast('Ahora mismo solo puedes mirar el árbol.', { error: true }));

// saves: cuántas veces se ha guardado desde aquí. Una consulta que empezó antes de guardar trae un árbol ya viejo.
let view = null, mounted = null, docList = null, raw = '', kinCache = new Map(), saves = 0;
const others = 'BroadcastChannel' in globalThis ? new BroadcastChannel('arbol') : null;
/** Lo que devuelve el servidor al guardar. Avisa a las demás pestañas de este navegador para que también se pongan al día. */
function saved(data) { saves++; use(data); others?.postMessage('guardado'); }
const remember = () => { try { localStorage.setItem('arbol', JSON.stringify(app.settings)); } catch { /* sin almacenamiento: solo se pierden preferencias */ } };
const centre = h('div.center'), brand = h('span');
const panel = createPanel($('panel'), app), viewer = createViewer($('viewer'), app);

/** Quién soy en el árbol. Quien lo administra, mientras no diga otra cosa, es la persona central. */
const myself = () => [session.person, app.owner && app.data.meta.root].find((id) => id && app.ix.people.has(id)) ?? null;

function use(data) {
  const next = JSON.stringify(data);
  if (next === raw) return;
  raw = next;
  app.data = data; app.ix = buildIndex(data); kinCache = new Map();
  if (!app.ix.people.has(app.lens)) app.lens = null;
  const mine = myself();
  app.root = [app.lens, mine, data.meta.root].find((id) => app.ix.people.has(id)) ?? data.people[0]?.id ?? null;
  app.isMe = !!mine && app.root === mine;
  drawMe();
  brand.textContent = data.meta.title || 'Árbol familiar'; entitle();
  view?.refresh(); panel.refresh(); viewer.refresh();
}

/** El título de la pestaña dice en qué pantalla estás. */
function entitle() { const label = VIEWS[app.route.view][0] ?? 'Administrar'; document.title = app.route.view === 'arbol' ? brand.textContent : `${label} · ${brand.textContent}`; }

/** Lo que queda tapado por un documento, o por una ficha en el móvil, no recibe el foco ni lo lee un lector de pantalla. */
const narrow = matchMedia('(max-width: 900px)');
function cover(doc, person) {
  for (const id of ['view', 'top', 'nav', 'tools', 'lens']) if ($(id)) $(id).inert = doc || (person && narrow.matches);
  $('dock').inert = doc;
}
narrow.addEventListener('change', () => cover(viewer.isOpen(), app.panelOpen()));

function mountView() {
  const host = $('view');
  view?.destroy();
  host.className = '';
  host.replaceChildren();
  app.setTools(); app.setCentre();
  mounted = app.route.view;
  // Las vistas dibujadas no enseñan un título: quien usa un lector de pantalla sí lo necesita.
  if (['arbol', 'documentos', 'lugares'].includes(mounted)) host.append(h('h1.sr', { arbol: 'Árbol de la familia', documentos: 'Documentos', lugares: 'Lugares de la familia' }[mounted]));
  view = VIEWS[mounted][1].mount(host, app);
}

function applyRoute() {
  closeMenus();
  let [, name, query] = /^#\/(\w+)(?:\?(.*))?$/.exec(location.hash) ?? [];
  if (name === 'registro' && /(^|&)ver=personas\b/.test(query)) name = 'invitar';
  app.route = { view: VIEWS[name] && (!PRIVATE.includes(name) || app.owner) && (!['registro', 'invitar'].includes(name) || session.cloud) ? name : 'arbol', params: Object.fromEntries(new URLSearchParams(query ?? '')) };
  const { p, d } = app.route.params;
  if (p && !app.ix.people.has(p)) delete app.route.params.p;
  for (const b of $('nav').querySelectorAll('button')) b.dataset.view === app.route.view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  if (mounted !== app.route.view) mountView(); else view.route();
  const side = (on) => { $('tools').hidden = $('top').querySelector('.right').hidden = on; };
  // Al cerrar, primero se destapa todo: así el foco puede volver a donde estaba.
  if (app.panelOpen()) { panel.open(p); side(true); } else { cover(!!d && viewer.isOpen(), false); side(false); panel.close(); }
  if (d) viewer.open(d, docList); else viewer.close();
  cover(viewer.isOpen(), app.panelOpen()); entitle();
  // En el móvil la ficha ocupa la pantalla: el foco entra con ella.
  if (app.panelOpen() && narrow.matches && !viewer.isOpen() && !document.querySelector('dialog[open]') && !$('panel').contains(document.activeElement)) $('panel').focus({ preventScroll: true });
}

function finder() {
  const results = h('div.results', { id: 'finder-results' }), input = h('input', { type: 'search', placeholder: 'Buscar personas, documentos y lugares', 'aria-label': 'Buscar', role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': 'finder-results', autocomplete: 'off' });
  let found = [], at = 0;
  const choose = (r) => { box.close(); if (r.kind === 'person') app.openPerson(r.item.id); else if (r.kind === 'document') app.openDoc(r.item.id); else app.go('lugares', { l: r.item.id }); };
  const draw = () => {
    results.replaceChildren(...(found.length ? found.map((r, i) => h('button.row', { type: 'button', role: 'option', id: `r-${i}`, 'aria-selected': String(i === at), onclick: () => choose(r) }, r.kind === 'person' ? avatar(r.item) : h('span.avatar', icon(r.kind === 'document' ? 'doc' : 'pin')), h('span', h('strong', r.title), h('small', r.kind === 'person' ? [app.kin(r.item.id), lifespan(r.item)].filter(Boolean).join(' · ') : r.kind === 'document' ? [formatDate(r.item.date), r.item.archive].filter(Boolean).join(' · ') : r.item.region ?? 'Lugar')))) : [h('div.empty', { role: 'status' }, input.value.trim() ? 'No hay resultados.' : `${plural(app.ix.people.size, 'persona', 'personas')}, ${plural(app.ix.documents.size, 'documento', 'documentos')}. No hace falta escribir tildes.`)]));
    input.setAttribute('aria-expanded', String(found.length > 0));
    if (found.length) { results.setAttribute('role', 'listbox'); results.setAttribute('aria-label', 'Resultados'); input.setAttribute('aria-activedescendant', `r-${at}`); } else for (const [el, name] of [[results, 'role'], [results, 'aria-label'], [input, 'aria-activedescendant']]) el.removeAttribute(name);
    results.children[at]?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { found = search(app.ix, input.value); at = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); draw(); } else if (e.key === 'Enter' && found[at]) { e.preventDefault(); choose(found[at]); }
  });
  const box = dialog('Buscar', h('div', input, results));
  box.classList.add('finder');
  draw(); input.focus();
}

async function importFile() {
  const input = h('input', { type: 'file', accept: '.ged,.gedcom' });
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer()), wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    let text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes);
    if (!wide && text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(bytes);
    const got = importGedcom(text);
    if (!got.people.length) return toast('Ese archivo no contiene personas en formato GEDCOM.', { error: true });
    const go = h('button.solid', { type: 'button', onclick: async () => { go.disabled = true; if (await app.save(COLLECTIONS.flatMap((c) => got[c].map((item) => ({ collection: c, item }))), 'Importado')) { box.close(); if (app.ix.people.size > got.people.length) toast('Busca tu ficha importada y elige «Centrar el árbol aquí».'); } go.disabled = false; } }, 'Importar');
    const box = dialog('Importar GEDCOM', h('div', h('p', `${file.name} contiene ${plural(got.people.length, 'persona', 'personas')} y ${plural(got.documents.length, 'fuente', 'fuentes')}.`), h('p.muted', 'Se añaden a lo que ya tienes. Los parentescos entran como «probables» hasta que haya un documento que los confirme.'), h('div.actions', go)));
  };
  input.click();
}

function review() {
  const found = validate(app.data);
  dialog('Revisión de datos', found.length ? h('div.findings', found.slice(0, 300).map((f) => h('button.row', { type: 'button', onclick: (e) => { const id = f.ids.find((x) => app.ix.people.has(x)), doc = f.ids.find((x) => app.ix.documents.has(x)); if (!id && !doc) return; e.currentTarget.closest('dialog').close(); id ? app.openPerson(id) : app.openDoc(doc); } }, h(f.level === 'error' ? 'span.danger' : 'span.muted', icon('warn')), h('span', f.message)))) : h('p', 'Todo encaja: no hay fechas imposibles, referencias rotas ni vínculos confirmados sin documento.'), { wide: true });
}

function rename() {
  const input = h('input', { type: 'text', value: app.data.meta.title, required: true });
  const box = dialog('Nombre del árbol', h('form.form', { onsubmit: async (e) => { e.preventDefault(); if (await app.save([{ meta: { title: input.value.trim() } }], 'Guardado')) box.close(); } }, h('label.field', h('span', 'Título'), input), h('div.actions', h('button.solid', { type: 'submit' }, 'Guardar'))));
  input.select();
}

const pending = h('button', { type: 'button', hidden: true, onclick: () => app.go('aportes', {}) }, icon('inbox'), h('span.label', 'Aportes'), h('span.count'));
async function loadAportes() {
  if (!app.owner) return;
  app.aportes = await api('/api/aportes');
  const n = app.aportes.filter((a) => a.status === 'nuevo').length;
  pending.hidden = !n; pending.lastChild.textContent = n; pending.setAttribute('aria-label', `Aportes ${n}: de la familia, por revisar`);
}
const news = h('button', { type: 'button', hidden: true, title: 'Administrar', onclick: () => app.go('registro', {}) }, icon('shield'), h('span.label', 'Administrar'), h('span.count', { hidden: true }));
/** Cuántos cambios y errores de la familia no se han mirado todavía. */
function showNews(n = 0) { news.hidden = !session.cloud; news.lastChild.hidden = !n; news.lastChild.textContent = n; news.setAttribute('aria-label', n ? `Administrar ${n}: ${n === 1 ? 'novedad' : 'novedades'} sin ver` : 'Administrar'); }
async function checkNews() { if (app.owner && session.cloud) showNews((await api('/api/version')).news); }

/* Quién soy: mi retrato arriba a la derecha y, si estoy mirando desde otra persona, el camino de vuelta. */
const me = h('button.round.me', { type: 'button', 'aria-haspopup': 'menu', onclick: () => {
  const mine = app.ix.people.get(myself());
  menu(me, [
    mine && { label: easyName(fullName(mine)), note: 'Ver mi ficha', icon: 'person', action: () => app.openPerson(mine.id) },
    app.lens && { label: 'Volver a mi sitio', icon: 'undo', action: () => app.lookFrom(null) },
    { label: mine ? 'No soy esta persona' : 'Decir quién soy', note: 'Para ver el árbol desde tu sitio', icon: 'people', action: chooseMe },
    !app.owner && session.contact && { label: 'Escribir a quien lo administra', note: session.contact, icon: 'speak', action: () => { location.href = `mailto:${session.contact}?subject=${encodeURIComponent('Sobre el árbol de la familia')}`; } },
    app.owner && session.cloud && { label: 'Administrar', note: 'Visitas, cambios, errores y permisos', icon: 'shield', action: () => app.go('registro', {}) },
    'line', leave]);
} }), lens = h('button', { type: 'button', onclick: () => app.lookFrom(null) }, icon('target'), h('span'), icon('close')), lensPill = pill(lens);
lensPill.id = 'lens';
function drawMe() {
  const mine = app.ix.people.get(myself()), from = app.ix.people.get(app.lens), name = mine ? `Eres ${easyName(fullName(mine))}` : 'Decir quién eres';
  me.replaceChildren(mine ? avatar(mine) : icon('person'), h('span.sr', name)); me.title = name;
  lensPill.hidden = !from; if (from) { lens.children[1].textContent = `Desde ${easyName(from.given?.split(' ')[0])}`; lens.setAttribute('aria-label', `Ves el árbol desde ${easyName(fullName(from))}. Volver a mi sitio`); }
}
const buildTop = () => { $('top').after(lensPill); $('top').append(
  pill(!app.owner ? h('button.brand', { type: 'button', onclick: () => app.go('arbol', {}) }, brand) : h('button.brand', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [
    { label: 'Aportes de la familia', note: 'Lo que espera tu visto bueno', icon: 'inbox', action: () => app.go('aportes', {}) }, session.cloud && { label: 'Invitar a la familia', note: 'Quién puede entrar en el árbol', icon: 'people', action: () => app.go('invitar', { nuevo: 1 }) }, session.cloud && { label: 'Administrar', note: 'Quién ha entrado, qué ha cambiado y qué ha fallado', icon: 'shield', action: () => app.go('registro', {}) }, 'line',
    { label: 'Cambiar el nombre', icon: 'edit', action: rename }, { label: 'Revisar datos', note: 'Fechas imposibles y vínculos sin prueba', icon: 'check', action: review }, 'line',
    { label: 'Importar GEDCOM', note: 'De Ancestry, MyHeritage, Geneanet, Gramps…', icon: 'plus', action: importFile },
    { label: 'Exportar GEDCOM', note: 'Oculta a quien vive o podría vivir', icon: 'download', action: () => saveFile('arbol.ged', exportGedcom(app.data), 'text/plain') },
    { label: 'Exportar GEDCOM completo', note: 'Incluye a personas vivas: no lo publiques', icon: 'download', action: () => saveFile('arbol-completo.ged', exportGedcom(app.data, { includeLiving: true }), 'text/plain') },
  ]) }, brand, icon('down'))),
  centre,
  h('div.right', app.owner ? h('div.pill.pending', pending, news) : app.canTell && h('a.solid.tell', { href: 'aportar' }, icon('speak'), h('span', 'Contar', h('span.label', ' lo que sé'))), pill(h('button', { type: 'button', onclick: finder, title: 'Buscar', 'aria-keyshortcuts': 'Control+K Meta+K' }, icon('search'), h('span.label.kept', 'Buscar'), h('kbd', { 'aria-hidden': 'true' }, navigator.platform.startsWith('Mac') ? '⌘K' : 'Ctrl K'))),
    app.owner && h('button.round', { type: 'button', 'aria-label': 'Añadir', title: 'Añadir', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [{ label: 'Persona', icon: 'person', action: () => app.editPerson() }, { label: 'Documento', icon: 'doc', action: () => app.editDoc() }, { label: 'Historia de la cronología', icon: 'calendar', action: () => app.editStory() }, { label: 'Parte del relato', icon: 'edit', action: () => app.editChapter() }]) }, icon('plus')), session.cloud && me),
); };
const leave = { label: 'Cerrar sesión', icon: 'out', action: () => { location.href = '/cdn-cgi/access/logout'; } };

/** Lista con buscador de quienes pueden estar vivos. done(id) o done(null) si no está en la lista. */
function pickPerson(title, text, done) {
  const list = h('div', { style: { maxHeight: '56vh', overflow: 'auto' } }), input = h('input', { type: 'search', placeholder: 'Escribe un nombre', 'aria-label': 'Buscar por nombre' });
  const pick = (id) => { box.close(); done(id); }, alive = new Set(readers(app.ix));
  const draw = () => {
    const found = input.value.trim() ? search(app.ix, input.value, 60).filter((r) => r.kind === 'person').map((r) => r.item) : [...alive].sort((a, b) => fullName(a).localeCompare(fullName(b), 'es'));
    list.replaceChildren(...found.filter((p) => alive.has(p)).slice(0, 100).map((p) => h('button.row', { type: 'button', onclick: () => pick(p.id) }, avatar(p), h('span', h('strong', easyName(fullName(p))), h('small', lifespan(p))))), h('button.row', { type: 'button', onclick: () => pick(null) }, h('span.avatar', icon('person')), h('span', h('strong', 'No está en la lista'))));
  };
  input.addEventListener('input', draw);
  const box = dialog(title, h('div.form', h('p.muted', { style: { margin: 0 } }, text), h('div.field', input), list));
  draw();
  // Con teclado, a escribir directamente: si el foco se queda en «Cerrar», el primer espacio cierra la ventana.
  if (matchMedia('(pointer: fine)').matches) input.focus();
}
/** Cada familiar dice quién es una vez; se recuerda con su correo, en cualquier aparato. */
function chooseMe() {
  pickPerson('¿Quién eres?', 'Búscate en el árbol: lo verás desde tu sitio, con «tu abuela» o «tu primo» donde toca.', async (id) => {
    try { await iAm(id); } catch (e) { return toast(e.message, { error: true }); }
    app.lens = null; raw = ''; use(app.data); mountView();
    toast(id ? `Hola, ${easyName(app.ix.people.get(id).given.split(' ')[0])}. Este es el árbol desde tu sitio.` : app.canTell ? 'Puedes añadirte tú: «Contar lo que sé» › «Añadir a un familiar que falta».' : 'De acuerdo. Verás el árbol desde la persona central.');
  });
}
$('nav').append(pill(Object.entries(VIEWS).filter(([, [label]]) => label).map(([id, [label]]) => h('button', { type: 'button', 'data-view': id, onclick: () => app.go(id, {}) }, label))));

addEventListener('popstate', applyRoute);
addEventListener('hashchange', applyRoute);
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) finder(); } else if (e.key === 'Escape' && !document.querySelector('dialog[open], .menu') && app.panelOpen()) app.openPerson(null);
});

const load = () => api('/api/data');
/** Trae lo último. Si entretanto se guarda algo desde aquí, lo que llega ya es viejo: se vuelve a pedir en vez de pintarlo encima. */
async function reload() {
  for (let turn = 0; turn < 5; turn++) {
    const at = saves, [data] = await Promise.all([load(), loadAportes()]);
    if (at !== saves) continue;
    use(data); if (mounted === 'aportes') view.refresh();
    return;
  }
}
others?.addEventListener('message', () => { if (app.data) reload().catch(() => {}); });
/** En la nube se pregunta cada poco si hay algo nuevo, y solo mientras se mira la página. */
function poll() {
  let seen = null, waiting = null, asking = null;
  const look = async () => {
    if (document.hidden) return;
    try { const now = await api('/api/version'); if (seen !== null && (now.version !== seen || now.waiting !== waiting)) await reload(); if (asking !== null && now.requests !== asking) view.news?.(); seen = now.version; waiting = now.waiting; asking = now.requests; if (app.owner) showNews(now.news); if (now.level !== session.level) { session.level = now.level; view.refresh(); panel.refresh(); viewer.refresh(); } } catch { /* sin conexión: se vuelve a mirar en un rato */ }
  };
  look(); setInterval(look, 20000); document.addEventListener('visibilitychange', look);
}
reportErrors();
try {
  // Las dos preguntas salen a la vez: así el árbol aparece antes.
  const [first] = await Promise.all([load(), whoAmI()]);
  app.owner = session.role === 'owner';
  buildTop();
  await loadAportes();
  const data = first;
  use(data);
  if (app.owner) showNews();
  if (app.data.meta.demo) document.body.append(h('div.demo-flag', 'Familia inventada, solo para probar'));
  applyRoute();
  // La primera vez, cada familiar dice quién es. '' es que no está en la lista: no se le vuelve a preguntar.
  if (!app.owner && !myself() && session.person !== '') chooseMe();
  // Si los archivos cambian en disco (por ejemplo, durante una investigación), la pantalla se actualiza sola.
  if (session.cloud) poll(); else new EventSource('/api/live').onmessage = () => reload().catch((e) => toast(e.message, { error: true }));
} catch (e) {
  $('view').append(h('div.void', h('h1', e.ask ? 'Este correo no tiene invitación' : 'No se pudo abrir el árbol'), h('p', e.message), e.ask && h('p', h('a.solid', { href: e.ask }, 'Pedir acceso'))));
}
