// Aportes de la familia: lo que han contado en el formulario, a la espera de que alguien lo dé por bueno.
import { fullName, parentLinks } from '../lib/model.js';
import { formatDate } from '../lib/dates.js';
import { compareFacts, easyName, KINDS, newProblems, opsFor, PAPERS, RELATIONS, shareOptions, SOURCES } from '../lib/aportes.js';
import { h, icon, isPdf, mediaUrl, plural, segmented } from '../ui.js';
import { session, shownEmail } from '../api.js';

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page');
  host.append(page);
  let which = 'nuevo';

  const invite = () => h('section.ask', h('h2', 'Pide ayuda a la familia'),
    h('p', session.cloud ? 'Invita a quien quieras: verá el árbol desde su sitio y podrá completarlo. En «Administrar» ves lo que cambia cada persona y puedes ponerle límites.' : 'De momento el árbol solo existe en este equipo. Puedes rellenar el formulario aquí con quien tengas al lado; para mandarlo por mensaje, antes hay que publicarlo (README, «Compartirlo con la familia»).'),
    h('div.asks', session.cloud && h('button.solid', { type: 'button', onclick: () => app.go('invitar', { nuevo: 1 }) }, icon('people'), 'Invitar a alguien'), h('a.ghost', { href: 'aportar' }, icon('speak'), 'Abrir el formulario')));

  function card(a) {
    const p = app.ix.people.get(a.person), open = a.status === 'nuevo', rows = compareFacts(app.ix, a), take = new Set(rows.filter((r) => r.state !== 'distinto').map((r) => r.key));
    const warn = h('div.banner.warn', { hidden: true }), people = (a.people ?? []).map((id) => app.ix.people.get(id)).filter(Boolean);
    const link = (x) => h('button.link', { type: 'button', onclick: () => app.openPerson(x.id) }, fullName(x));
    const found = app.ix.people.get(a.found), slot = ['father', 'mother'].indexOf(a.relation);
    // Entre que se contó y se revisa, a alguno pueden haberle puesto ya su padre o su madre.
    const settled = open && a.kind === 'familiar' && slot >= 0 ? [p, ...people].filter((x) => x && parentLinks(app.ix, x)[slot]) : [];
    const share = a.share && p && shareOptions(app.ix, p, a.relation).find(([v]) => v === a.share)?.[1];
    let ops = [], blocked = '';
    // Antes de aceptar se prueba el cambio en una copia y se avisa de lo que dejaría de encajar.
    const rehearse = () => {
      try {
        ops = opsFor(app.ix, a, [...take]); blocked = '';
        const fresh = newProblems(app.data, ops);
        warn.replaceChildren(icon('warn'), h('span', fresh.join('. '))); warn.hidden = !fresh.length;
      } catch (e) { blocked = e.message; warn.replaceChildren(icon('warn'), h('span', e.message)); warn.hidden = false; }
      yes.disabled = !!blocked;
    };
    const done = { datos: 'Añadido al árbol', familiar: found ? 'Ya están enlazados' : `${easyName(a.facts?.given)} ya está en el árbol`, foto: 'Guardado en Documentos', historia: 'Añadida a la cronología', error: 'Marcado como corregido' }[a.kind];
    const yes = h('button.solid', { type: 'button', onclick: async () => { yes.disabled = no.disabled = true; if (!(await app.settle(a, 'aceptado', ops, done))) yes.disabled = no.disabled = false; } }, icon('check'), a.kind === 'error' ? 'Ya está corregido' : 'Añadir al árbol');
    const no = h('button.ghost', { type: 'button', onclick: () => app.settle(a, 'descartado', [], 'Descartado. Sigue en «Revisados».') }, 'Descartar');
    const about = { datos: 'Sobre ', familiar: `${(RELATIONS[a.relation] ?? 'familiar').replace(/^./, (c) => c.toUpperCase())} de `, error: 'Un error en la ficha de ' }[a.kind];
    const title = about ? (p ? [about, link(p)] : ['Persona que ya no está en el árbol']) : [a.title || (a.kind === 'foto' ? PAPERS[a.paper] ?? 'Foto o documento' : 'Una historia')];
    const el = h('article.aporte', h('header', h('div', h('h2', title), h('p.muted', [a.name, a.email && shownEmail(a.email), formatDate(a.at.slice(0, 10), { long: true }), KINDS[a.kind]].filter(Boolean).join(' · '))), !open && h(`span.tag${a.status === 'aceptado' ? '.confirmed' : ''}`, a.status === 'aceptado' ? 'En el árbol' : 'Descartado')),
      rows.length > 0 && h('ul.facts', rows.map((r) => {
        const box = h('input', { type: 'checkbox', checked: take.has(r.key), disabled: !open || r.state === 'igual', onchange: () => { box.checked ? take.add(r.key) : take.delete(r.key); rehearse(); } });
        return h('li', h('label', box, h('span', h('small', r.label), r.said, open && r.state === 'distinto' && h('em', `En el árbol pone: ${r.now}`), open && r.state === 'igual' && h('em', 'Coincide con lo que ya había'))));
      })),
      share && h('p', a.relation === 'sibling' ? `Hermano o hermana: ${share[0].toLowerCase()}${share.slice(1)}` : `Su otro padre o madre: ${share}`),
      found && h('p', 'Es alguien que ya está en el árbol: ', link(found)),
      people.length > 0 && h('p', a.kind === 'familiar' && 'También de ', people.flatMap((x, i) => [i ? ', ' : '', link(x)])), settled.length > 0 && settled.length <= people.length && h('p.muted', `Ya ${settled.length > 1 ? 'tienen' : 'tiene'} ${RELATIONS[a.relation]} en el árbol y no se ${settled.length > 1 ? 'les' : 'le'} cambia: `, settled.flatMap((x, i) => [i ? ', ' : '', link(x)])), a.others && h('p.muted', `También: ${a.others}`),
      a.text && h('blockquote', a.text), (a.date || a.place) && h('p.muted', [formatDate(a.date, { long: true }), a.place].filter(Boolean).join(' · ')),
      a.files?.length > 0 && h('div.shots', a.files.map((f, i) => h('a', { href: mediaUrl(f), target: '_blank', rel: 'noopener' }, isPdf(f) ? h('span', 'Abrir PDF') : h('img', { src: mediaUrl(f), alt: `Archivo ${i + 1}`, loading: 'lazy' })))),
      a.source && h('p.muted', [SOURCES[a.source], a.teller].filter(Boolean).join(': ')), open && warn,
      h('div.actions', open ? [a.kind === 'error' && p && h('button.ghost', { type: 'button', onclick: () => app.editPerson(p) }, icon('edit'), 'Corregir la ficha'), no, yes] : a.status === 'descartado' && h('button.ghost', { type: 'button', onclick: () => app.settle(a, 'nuevo', [], 'Vuelve a estar pendiente') }, 'Recuperar')));
    if (open) rehearse();
    return el;
  }

  function render() {
    const fresh = app.aportes.filter((a) => a.status === 'nuevo'), old = app.aportes.filter((a) => a.status !== 'nuevo'), list = which === 'nuevo' ? fresh : old;
    app.setTools();
    app.setCentre(old.length ? segmented([['nuevo', `Por revisar ${fresh.length}`], ['visto', `Revisados ${old.length}`]], which, (v) => { which = v; page.scrollTop = 0; render(); }, 'Qué aportes ver') : null);
    page.replaceChildren(h('div.aportes', h('h1', which === 'nuevo' ? (fresh.length ? `${plural(fresh.length, 'aporte', 'aportes')} por revisar` : 'No hay nada por revisar') : 'Aportes revisados'),
      which === 'nuevo' && fresh.length > 0 && h('p.muted', 'Aquí llega lo que no encaja con lo que ya había, los avisos de error y lo que manda quien solo puede proponer. Al aceptarlo, cada dato queda enlazado a un documento que dice quién lo contó.'), list.slice(0, 100).map(card), which === 'nuevo' && invite()));
  }
  render();
  return { refresh: () => { const y = page.scrollTop; render(); page.scrollTop = y; }, route() {}, destroy: () => host.classList.remove('veil') };
}
