// Administrar: quién ha entrado, quién ha cambiado qué y qué ha fallado. Solo lo ve quien administra. Las personas y sus permisos, en invitar.js.
import { easyName, fullName } from '../lib/model.js';
import { describe, FIELDS, LEVELS, ROLES } from '../lib/permisos.js';
import { formatDate } from '../lib/dates.js';
import { h, icon, plural, segmented, toast } from '../ui.js';
import { api, session } from '../api.js';
import { avatar } from './person.js';

const TABS = { resumen: 'Resumen', personas: 'Personas', cambios: 'Cambios', errores: 'Errores', accesos: 'Accesos' };
/** La barra del panel de administrar, la misma en sus dos pantallas. */
export const adminBar = (app, current) => segmented(Object.entries(TABS), current, (v) => (v === 'personas' ? app.go('invitar', {}) : app.go('registro', { ver: v })), 'Administrar');
const VERBS = { crear: 'Añadió', cambiar: 'Cambió', quitar: 'Borró' }, FAULTS = { error: 'Fallo del servidor', pantalla: 'Fallo en su pantalla', rechazado: 'Intento no permitido' };
const read = (text) => { try { return JSON.parse(text ?? 'null'); } catch { return null; } };
const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' }), hour = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
export function when(at) {
  const d = new Date(at), far = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
  return `${far === 0 ? 'hoy' : far === 1 ? 'ayer' : day.format(d)}, ${hour.format(d)}`;
}
/** La última vez que alguien estuvo mirando. Se apunta cada cinco minutos. */
export function lastSeen(at) {
  const minutes = Math.round((Date.now() - Date.parse(at)) / 6e4);
  return minutes < 7 ? 'ahora mismo' : minutes < 60 ? `hace ${minutes} minutos` : when(at);
}
/** Los textos largos se enseñan cortados; al tocarlos se ven enteros. */
const said = (text, cls) => (text.length <= 220 ? h(`span${cls}`, text) : h(`details${cls}`, h('summary', `${text.slice(0, 180).trimEnd()}…`), text));

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page');
  host.append(page);
  const item = () => app.route.params.ficha ?? '', asked = () => (Object.hasOwn(TABS, app.route.params.ver ?? '') ? app.route.params.ver : item() ? 'cambios' : 'resumen'), only = () => { const email = app.only; app.only = ''; return email; };
  let tab = asked(), who = only(), log = { rows: [], undone: [], more: false }, family = { cap: 'editar', members: [] }, now = {}, ready = false, turn = 0;

  /** Nombre de una ficha, aunque ya no esté en el árbol: se busca entonces en el propio registro. */
  function name(collection, id) {
    const live = app.ix[collection]?.get(id), row = !live && log.rows.find((r) => r.collection === collection && r.id === id), x = live ?? read(row?.after ?? row?.before);
    if (!x) return 'algo que ya no está';
    if (collection === 'people') return fullName(x) || 'sin nombre';
    if (collection === 'unions') return x.partners.map((p) => name('people', p)).join(' y ');
    return x.title || easyName([x.name, x.region].filter(Boolean).join(', ')) || 'sin título';
  }
  const noun = (r) => { const n = name(r.collection, r.id); return { people: r.kind === 'cambiar' ? `la ficha de ${n}` : `a ${n}`, unions: `la pareja de ${n}`, documents: `el documento «${n}»`, places: `el lugar ${n}`, stories: `la historia «${n}»`, chapters: `la parte del relato «${n}»`, meta: r.id === 'root' ? 'la persona central del árbol' : 'el nombre del árbol' }[r.collection]; };
  /** Quien administra es la persona central mientras no diga otra cosa, entre con el correo que entre. */
  const personOf = (email) => { const m = family.members.find((x) => x.email === email); return app.ix.people.get(m?.person) ?? (m?.role === 'owner' ? app.ix.people.get(app.data.meta.root) : null); };
  const callOf = (email) => { const p = personOf(email); return p ? easyName(fullName(p)) : email; };

  async function load({ older } = {}) {
    const mine = ++turn, query = new URLSearchParams({ ver: tab === 'resumen' ? 'todo' : tab, ...(who && { quien: who }), ...(item() && tab === 'cambios' && { ficha: item() }), ...(older && { antes: log.rows.at(-1).n }) });
    try {
      const [got, people, fresh] = await Promise.all([api(`/api/registro?${query}`), older ? family : api('/api/familia'), tab === 'resumen' ? api('/api/version') : now]);
      if (mine !== turn) return;
      log = older ? { ...got, rows: [...log.rows, ...got.rows] } : got; family = people; now = fresh; ready = true;
      render();
      // Lo que se ha visto deja de contar como nuevo.
      if (!older && !who && !item() && got.rows.length && (tab === 'cambios' || tab === 'errores')) { await api('/api/familia', { body: { seen: got.rows[0].n, of: tab } }); app.checkNews(); }
    } catch (e) { if (mine === turn) toast(e.message, { error: true }); }
  }

  /* ---------- cambios ---------- */
  const diff = (rows) => h('dl.diff', rows.map((d) => h('div', h('dt', d.label, d.less && h('span.tag.hypothesis', 'Se acortó mucho')), h('dd', d.from && said(d.from, '.was'), d.from && h('span.sr', ' pasó a '), d.to ? said(d.to, '.now') : h('span.muted', 'vacío')))));
  function entry(r) {
    if (r.collection === 'meta') { const show = (v) => (r.id === 'root' ? v && name('people', v) : v) ?? ''; return h('section', h('h3', `Cambió ${noun(r)}`), diff([{ label: FIELDS[r.id] ?? 'Nombre', from: show(read(r.before)), to: show(read(r.after)) }])); }
    const before = read(r.before), after = read(r.after), rows = describe(before, after, name), id = r.id;
    const open = { people: () => app.openPerson(id), documents: () => app.openDoc(id) }[r.collection], live = app.ix[r.collection]?.has(id);
    const title = [`${VERBS[r.kind]} `, live && open ? h('button.link', { type: 'button', onclick: open }, noun(r)) : noun(r)];
    if (r.kind === 'cambiar') return h('section', h('h3', title), diff(rows));
    return h('section', h('h3', title), rows.length > 0 && h('details.more', h('summary', r.kind === 'crear' ? 'Ver lo que escribió' : 'Ver lo que había'), diff(rows.map((d) => ({ ...d, from: '', to: d.to || d.from, less: false })))));
  }
  function changeCard(rows) {
    const [r] = rows, email = r.email, detail = r.detail ?? '', undone = log.undone.includes(r.tx), p = personOf(email);
    const how = detail.startsWith('aporte:') ? 'Desde el formulario' : detail.startsWith('deshace:') ? 'Deshizo un cambio anterior' : r.tx.startsWith('t-pc-') ? 'Desde el ordenador' : '';
    let armed = false;
    const made = rows.filter((x) => x.kind === 'crear').length;
    const undo = !undone && h('button.ghost', { type: 'button', onclick: async () => {
      if (!armed) { armed = true; undo.lastChild.textContent = made ? `¿Quitar ${plural(made, 'ficha', 'fichas')} del árbol? Pulsa otra vez` : '¿Deshacer? Pulsa otra vez'; return; }
      undo.disabled = true;
      if (await app.undo(r.tx)) load(); else undo.disabled = false;
    } }, icon('undo'), h('span', 'Deshacer'));
    const shown = rows.length > 12 ? rows.slice(0, 8) : rows;
    return h('article.aporte.entry', h('header', h('div.by', p ? avatar(p) : h('span.avatar', icon('person')), h('div', h('h2', callOf(email)), h('p.muted', [p && email, when(r.at), how].filter(Boolean).join(' · ')))), undone && h('span.tag', 'Deshecho')),
      shown.map(entry), shown.length < rows.length && h('p.muted', `Y ${rows.length - shown.length} cambios más en el mismo guardado.`), undo && h('div.actions', undo));
  }
  /** Lo que se guardó de una vez, junto. */
  function saves() {
    const groups = [];
    for (const r of log.rows) (groups.at(-1)?.[0].tx === r.tx ? groups.at(-1) : groups[groups.push([]) - 1]).push(r);
    return groups;
  }
  function changes() {
    const groups = saves();
    return groups.length ? groups.map(changeCard) : [h('p.empty', who || item() ? 'No hay cambios con ese filtro.' : 'Todavía nadie ha cambiado nada.')];
  }

  /* ---------- errores y accesos ---------- */
  const errors = () => (log.rows.length ? log.rows.map((r) => {
    const [first, ...rest] = String(r.detail ?? '').split('\n'), [route, plain] = r.kind === 'rechazado' ? [first, rest.join('\n')] : [rest.join('\n'), first];
    return h('article.aporte.entry', h('header', h('div', h('h2', FAULTS[r.kind]), h('p.muted', [callOf(r.email), when(r.at)].join(' · ')))), h('p', plain), route && h('details.more', h('summary', 'Detalles técnicos'), h('pre', route)));
  }) : [h('p.empty', 'Ningún error por ahora.')]);
  function did(r) {
    const level = (x) => LEVELS[x] ?? x, person = (id) => (id ? name('people', id) : 'nadie de la lista');
    return ({
      entrar: () => (r.detail ? 'entró por primera vez' : 'entró'),
      identidad: () => (r.id === r.email ? `dijo que es ${person(r.after)}` : `puso que ${r.id} es ${person(r.after)}`),
      permiso: () => (r.id ? `cambió lo que puede hacer ${r.id}: ${level(r.before)} → ${level(r.after)}` : `cambió lo que puede hacer toda la familia: ${level(r.before)} → ${level(r.after)}`),
      archivo: () => `subió ${r.id} (${r.detail})`,
      solicitud: () => `rechazó la solicitud de ${r.id}`,
      invitar: () => `invitó a ${r.id}${r.before ? ' otra vez' : ''}: ${level(r.after)}`,
    })[r.kind]?.() ?? r.kind;
  }
  const line = (r, text) => h('li', h('span', h('strong', callOf(r.email)), ' ', text), h('small.muted', when(r.at)));
  function access() {
    return log.rows.length ? [h('ul.access', log.rows.map((r) => line(r, did(r))))] : [h('p.empty', 'Todavía no ha entrado nadie.')];
  }

  /* ---------- resumen ---------- */
  /** Un guardado en una frase: lo principal es a quién se añadió, no la pareja o el lugar que venían con él. */
  function told(rows) {
    const main = rows.find((r) => r.collection === 'people' && r.kind === 'crear') ?? rows.find((r) => r.collection === 'people') ?? rows[0], n = rows.length - 1;
    return VERBS[main.kind] ? `${VERBS[main.kind].toLowerCase()} ${noun(main)}${n ? ` y ${plural(n, 'cosa', 'cosas')} más` : ''}` : FAULTS[main.kind] ? `— ${FAULTS[main.kind].toLowerCase()}: ${String(main.detail ?? '').split('\n')[main.kind === 'rechazado' ? 1 : 0] ?? ''}` : did(main);
  }
  /** Qué ha visto el vigía en su última ronda (worker/vigia.js). */
  function watching() {
    const w = family.watch, n = (x) => (x ?? 0).toLocaleString('es');
    if (!w) return h('p.muted', 'Aún no ha hecho su primera ronda. Mira cada cinco minutos si alguien ataca el sitio y te avisa por correo.');
    const late = Date.now() - Date.parse(w.at) > 20 * 6e4, seen = `Última ronda: ${lastSeen(w.at)}.`;
    if (late) return h('p.banner.warn', icon('warn'), h('span', h('strong', 'El vigía se ha parado'), `. ${seen}`));
    if (w.level) return h('p.banner.warn', icon('warn'), h('span', h('strong', w.level > 1 ? 'Están atacando el sitio' : 'Hay actividad sospechosa'), ` desde ${when(w.since)}: ${n(w.refused)} peticiones rechazadas en diez minutos. Te he mandado un correo con lo que puedes hacer.`));
    if (!w.on) return h('p.banner.warn', icon('warn'), h('span', h('strong', 'Solo vigila dentro del árbol'), '. Para que vea también los ataques que para Cloudflare falta su llave. Los pasos están en docs/seguridad.md.'));
    if (w.blind) return h('p.banner.warn', icon('warn'), h('span', h('strong', 'El vigía no puede ver el tráfico'), ` desde ${when(w.blind)}. ${w.why ?? ''}`));
    return h('p.muted', `Todo tranquilo. En diez minutos, ${plural(w.total ?? 0, 'petición', 'peticiones')} y ${plural(w.refused ?? 0, 'rechazada', 'rechazadas')}. ${seen} Si hay un ataque te llega un correo.`);
  }
  function summary() {
    const people = family.members.filter((m) => m.level !== 'fuera').sort((a, b) => b.last.localeCompare(a.last)), guests = people.filter((m) => m.role !== 'owner'), inside = guests.filter((m) => m.last).length;
    const tile = (n, label, note, go) => h('button.tile', { type: 'button', onclick: go }, h('span', label), h('strong', n.toLocaleString('es')), h('small', note));
    const see = (ver) => () => app.go('registro', { ver });
    return [
      now.requests > 0 && h('button.banner', { type: 'button', onclick: () => app.go('invitar', {}) }, icon('people'), h('span', h('strong', plural(now.requests, 'persona pide entrar', 'personas piden entrar')), '. Revisa quién es y decide.'), icon('right')),
      h('div.tiles',
        tile(guests.length, guests.length === 1 ? 'Invitado' : 'Invitados', !guests.length ? 'Invita a alguien' : inside === guests.length ? 'Todos han entrado' : inside ? `${inside} ${inside === 1 ? 'ha' : 'han'} entrado` : 'Nadie ha entrado aún', () => app.go('invitar', {})),
        tile(now.changes ?? 0, 'Cambios', now.changes ? 'de la familia, sin ver' : 'Nada nuevo', see('cambios')), tile(now.errors ?? 0, 'Errores', now.errors ? 'sin ver' : 'Nada nuevo', see('errores')),
        tile(now.waiting ?? 0, 'Aportes', now.waiting ? 'esperan tu visto bueno' : 'Nada pendiente', () => app.go('aportes', {}))),
      h('h2.part', 'Última vez que entraron'),
      h('div.visits', people.map((m) => { const p = personOf(m.email), mine = m.email === session.email; return h('button.row', { type: 'button', title: 'Ver sus visitas', onclick: () => { app.only = m.email; app.go('registro', { ver: 'accesos' }); } }, p ? avatar(p) : h('span.avatar', icon('person')),
        h('span', h('strong', p ? easyName(fullName(p)) : m.email, mine && ' (tú)'), h('small', [p && m.email, ROLES[m.role], m.role !== 'owner' && LEVELS[m.level], m.changes > 0 && plural(m.changes, 'cambio', 'cambios')].filter(Boolean).join(' · '))),
        h('small.when', m.last ? [lastSeen(m.last), m.first && h('span', `primera vez: ${when(m.first)}`)] : 'Sin entrar aún')); })),
      h('h2.part', 'Vigilancia'), watching(),
      h('h2.part', 'Lo último'),
      h('ul.access', saves().slice(0, 12).map((rows) => line(rows[0], told(rows)))),
    ];
  }

  function pick(next, email = who) { tab = next; who = email; log = { rows: [], undone: [], more: false }; ready = false; page.scrollTop = 0; render(); load(); }
  function render() {
    const filter = tab !== 'resumen' && family.members.length > 1 && h('select', { 'aria-label': 'De quién', onchange: (e) => pick(tab, e.target.value) }, h('option', { value: '' }, 'Toda la familia'), family.members.map((m) => h('option', { value: m.email }, family.members.filter((x) => callOf(x.email) === callOf(m.email)).length > 1 ? `${callOf(m.email)} (${m.email})` : callOf(m.email))));
    if (filter) filter.value = who;
    app.setTools();
    app.setCentre(adminBar(app, tab));
    page.replaceChildren(h('div.aportes', h('h1', { resumen: 'Administrar', cambios: 'Quién ha cambiado qué', errores: 'Errores e intentos fallidos', accesos: 'Entradas y permisos' }[tab]),
      tab === 'cambios' && item() && h('button.banner', { type: 'button', onclick: () => app.go('registro', { ver: 'cambios' }) }, icon('person'), h('span', `Solo lo que afecta a ${name(...item().split('/'))}`), icon('close')),
      filter && h('div.field.filter', filter),
      !ready ? h('p.muted', 'Cargando…') : { resumen: summary, cambios: changes, errores: errors, accesos: access }[tab](),
      ready && tab !== 'resumen' && log.more && h('div.actions', h('button.ghost', { type: 'button', onclick: () => load({ older: true }) }, 'Ver más antiguos')),
      ready && tab === 'cambios' && log.rows.length > 0 && !log.more && h('p.muted', { style: { marginTop: '20px' } }, `Eso es todo lo anotado desde el ${formatDate(log.rows.at(-1).at.slice(0, 10), { long: true })}. Este registro no se puede modificar ni borrar.`)));
  }
  let shownItem = item();
  render(); load();
  return { refresh() { if (ready && !page.contains(document.activeElement?.closest('select, details'))) load(); }, route() { const email = only(); if (item() !== shownItem || asked() !== tab || email) { shownItem = item(); pick(asked(), email); } }, destroy: () => { turn++; host.classList.remove('veil'); } };
}
