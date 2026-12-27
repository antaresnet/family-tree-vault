import { closeFamily, descendantsOf, easyName, fullName, initials, eventsOf, linesTo, parentLinks, STATUS, easyPhrase } from '../lib/model.js';
import { apartFrom, childrenByPartner } from '../lib/vinculos.js';
import { formatDate, lifespan } from '../lib/dates.js';
import { h, icon, iconButton, menu, plural, reducedMotion, rich, segmented, mediaUrl } from '../ui.js';
import { session } from '../api.js';
import { isPicture, thumb } from './documents.js';

export const avatar = (p) => h('span.avatar', { 'aria-hidden': 'true' }, p.photo ? h('img', { src: mediaUrl(p.photo), alt: '', loading: 'lazy' }) : initials(p));
const statusTag = (status) => status && h(`span.tag.${status}`, STATUS[status]);

export function createPanel(host, app) {
  let current = null, tab = 'story', before = null;
  const cite = (ids) => (ids ?? []).map((id) => app.ix.documents.get(id)).filter(Boolean).map((d) => h('button.cite', { type: 'button', onclick: () => app.openDoc(d.id, ids) }, `Ver ${d.title}`));
  const personRow = (p, extra) => h('button.row', { type: 'button', onclick: () => app.openPerson(p.id) }, avatar(p), h('span', h('strong', fullName(p)), h('small', lifespan(p) || app.kin(p.id))), extra);

  function render() {
    const p = app.ix.people.get(current);
    if (!p) return;
    const scroll = host.scrollTop, before = app.data, has = (role) => p.parents?.some((l) => l.role === role);
    const kin = app.kin(p.id), docs = app.ix.docsOf.get(p.id) ?? [];
    const upload = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { const f = upload.files[0]; if (!f) return; const file = await app.upload(f); if (file) app.save([{ collection: 'people', item: { ...p, photo: file } }], 'Foto guardada', before); } });
    host.replaceChildren(
      h('div.sheet-top', h('button.round', { type: 'button', 'aria-label': 'Más opciones', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [
        app.root === p.id ? app.lens && { label: 'Volver a mi sitio', icon: 'undo', action: () => app.lookFrom(null) } : { label: 'Ver el árbol desde aquí', note: 'Cómo lo vería esta persona', icon: 'target', action: () => app.lookFrom(p.id) },
        ...(app.owner ? [{ label: 'Centrar el árbol aquí', note: session.cloud ? 'Para quien no haya dicho quién es' : null, icon: 'tree', action: () => app.save([{ meta: { root: p.id } }], `El árbol parte ahora de ${fullName(p)}`) }, session.cloud && { label: 'Quién ha cambiado esta ficha', icon: 'shield', action: () => app.go('registro', { ficha: `people/${p.id}` }) }] : app.canTell ? [{ label: 'Avisar de un error', icon: 'warn', action: () => app.tell('error', p.id) }, { label: 'Contar una historia', icon: 'heart', action: () => app.tell('historia', p.id) }] : []),
        ...(app.canTell ? ['line', !has('father') && { label: 'Añadir padre', icon: 'plus', action: () => app.addRelative(p.id, 'father') }, !has('mother') && { label: 'Añadir madre', icon: 'plus', action: () => app.addRelative(p.id, 'mother') },
        { label: 'Añadir pareja', icon: 'plus', action: () => app.addRelative(p.id, 'partner') }, { label: 'Añadir hijo o hija', icon: 'plus', action: () => app.addRelative(p.id, 'child') }, { label: 'Añadir hermano o hermana', icon: 'plus', action: () => app.addRelative(p.id, 'sibling') },
        'line', { label: 'Añadir documento', icon: 'doc', action: () => app.editDoc({ people: [p.id] }) }] : []),
      ]) }, icon('more')), iconButton('close', 'Cerrar', () => app.openPerson(null))),
      h('div.sheet-body',
        h('div.who-head', h('div.portrait', avatar(p), app.canEdit && h('button', { type: 'button', 'aria-label': 'Cambiar foto', title: 'Cambiar foto', onclick: () => upload.click() }, icon('camera')), upload), h('div', h('h2', fullName(p)), h('p', [kin && kin[0].toUpperCase() + kin.slice(1), lifespan(p), easyPhrase(p.occupation)].filter(Boolean).join(' · ')))),
        h('div.two', h('button.solid', { type: 'button', onclick: () => app.showInTree(p.id) }, icon('tree'), 'Ver en el árbol'), app.canTell && h('button.ghost', { type: 'button', onclick: () => app.editPerson(p) }, ...(app.canEdit ? [icon('edit'), 'Editar'] : [icon('speak'), 'Contar algo']))),
        segmented([['story', 'Historia'], ['family', 'Familia'], ['sources', 'Fuentes'], ...(app.owner ? [['notes', 'Notas']] : [])], tab, (v) => { tab = v; render(); host.scrollTop = 0; }, 'Secciones'),
        { story, family, sources, notes }[tab](p, docs)),
    );
    host.scrollTop = scroll;
  }

  function story(p, docs) {
    const lines = linesTo(app.ix, app.root, p.id), events = eventsOf(app.ix, p.id), doubtful = lines.length > 0 && lines.every((line) => line.some((id, i) => i && app.ix.people.get(line[i - 1]).parents.find((l) => l.id === id)?.status === 'hypothesis'));
    return [
      doubtful && h('div.banner.warn', icon('warn'), h('span', 'Esta línea contiene un vínculo por confirmar.')),
      lines.length > 0 && lines[0].length > 2 && h('button.banner', { type: 'button', onclick: () => app.showLines(p, lines) }, icon('path'), h('span', lines.length === 1 ? `Ver la línea familiar hasta ${app.you}` : `${plural(lines.length, 'línea familiar', 'líneas familiares')} hasta ${app.you}`), icon('right')),
      p.story ? rich(p.story, app) : h('p.muted', 'Todavía no hay una historia escrita. ', app.canTell && h('button.link', { type: 'button', onclick: () => (app.canEdit ? app.editPerson(p) : app.tell('historia', p.id)) }, app.canEdit ? 'Escribirla' : 'Contar una')),
      lights(p),
      docs.length > 0 && h('section.section', h('header', h('h3', 'Documentos'), h('span.muted', docs.length)), h('div.strip', docs.map((d) => h('button', { type: 'button', 'aria-label': isPicture(d) ? d.title : null, title: d.title, onclick: () => app.openDoc(d.id, docs.map((x) => x.id)) }, thumb(d))))),
      h('section.section', h('header', h('h3', 'Su vida'), app.canTell && iconButton('plus', 'Añadir un hecho', () => app.editEvent(p))),
        events.length ? h('ol.life', events.map((e) => {
          const place = app.ix.places.get(e.place), partner = e.type === 'marriage' && app.ix.people.get(e.people.find((x) => x !== p.id));
          return h('li', h('strong', e.title), partner && [' con ', h('button.link', { type: 'button', onclick: () => app.openPerson(partner.id) }, fullName(partner))],
            h('span.muted', [formatDate(e.date, { long: true }), place && easyName([place.name, place.region].filter(Boolean).join(', '))].filter(Boolean).join(' · ')), e.text && h('div', e.text), cite(e.docs),
            app.canEdit && e.own !== undefined && h('button.cite', { type: 'button', style: { marginLeft: e.docs?.length ? '12px' : 0 }, onclick: () => app.editEvent(p, e.own) }, 'Editar'));
        })) : h('p.muted', app.canTell ? 'Añade nacimiento, viajes, oficios o cualquier hecho que conozcas.' : 'Todavía no hay nada apuntado.')),
    ];
  }

  /** Quiénes existen gracias a esta persona. Al imaginar que no hubiera nacido, sus luces se apagan una a una. */
  function lights(p) {
    const rows = descendantsOf(app.ix, p.id), total = rows.flat().length;
    if (!total) return null;
    const mine = rows.some((r) => r.includes(app.root)), given = easyName(p.given?.split(' ')[0]) || 'esta persona', most = 24;
    const names = ['Hijos', 'Nietos', 'Bisnietos', 'Tataranietos'], number = h('strong'), text = h('span'), bulbs = [];
    const line = (row, i) => h('div', h('small', names[i] ?? `${i + 1}.ª generación`), h('ul', row.slice(0, most).map((id) => {
      const q = app.ix.people.get(id), el = h(`li${id === app.root ? '.me' : ''}`, h('button', { type: 'button', onclick: () => app.openPerson(id) }, h('i'), id === app.root && app.isMe ? 'Tú' : fullName(q)));
      bulbs.push({ el, worth: 1, me: id === app.root });
      return el;
    }), row.length > most && (() => { const el = h('li', h('span', h('i'), `y ${row.length - most} más`)); bulbs.push({ el, worth: row.length - most }); return el; })()));
    const body = rows.map(line), box = h('section.lights', { 'aria-label': `Descendientes de ${fullName(p)}` });
    // La persona central se apaga la última, aunque tenga hijos.
    const order = [...bulbs.filter((b) => !b.me), ...bulbs.filter((b) => b.me)];
    let off = false, timer = 0;
    const say = (n) => { number.textContent = n.toLocaleString('es'); text.textContent = off ? `${n === 1 ? ' persona no estaría' : ' personas no estarían'} aquí${n === total && mine ? (app.isMe ? ', y la última eres tú.' : `, y la última es ${easyName(app.ix.people.get(app.root).given.split(' ')[0])}.`) : '.'}` : `${total === 1 ? ' persona existe' : ' personas existen'} gracias a ${given}.`; };
    const toggle = h('button.lights-toggle', { type: 'button', 'aria-pressed': 'false', onclick: () => {
      off = !off; clearTimeout(timer);
      box.classList.toggle('off', off); toggle.setAttribute('aria-pressed', String(off)); label.textContent = off ? `Pero ${given} sí nació` : `¿Y si ${given} no hubiera nacido?`;
      if (!off) { for (const b of order) b.el.classList.remove('out'); say(total); return; }
      const pace = reducedMotion() ? 0 : Math.max(70, Math.min(420, 3600 / order.length));
      let i = 0, gone = 0;
      const next = () => { if (!box.isConnected && i) return; const b = order[i++]; if (!b) return; b.el.classList.add('out'); gone += b.worth; say(gone); if (pace) timer = setTimeout(next, i === order.length - 1 ? pace * 2.4 : pace); else next(); };
      say(0); timer = setTimeout(next, pace);
    } }), label = h('span', `¿Y si ${given} no hubiera nacido?`);
    toggle.append(icon('spark'), label);
    box.append(toggle, h('p', { 'aria-live': 'off' }, number, text), ...body);
    say(total);
    return box;
  }

  function family(p) {
    const parents = parentLinks(app.ix, p), { partners, siblings } = closeFamily(app.ix, p.id), broods = childrenByPartner(app.ix, p.id);
    const half = (c) => { const apart = apartFrom(app.ix, p.id, c); return apart && h('span.tag', `${apart.role === 'father' ? 'Padre' : 'Madre'}: ${easyName(apart.person.given)}`); };
    const add = (kind, label) => app.canTell && h('button.row', { type: 'button', onclick: () => app.addRelative(p.id, kind) }, h('span.avatar', icon('plus')), h('span.muted', label));
    return [
      h('section.group', h('h3', 'Padres'), parents.map((l, i) => (l ? h('div', personRow(app.ix.people.get(l.id), statusTag(l.status)), l.note && h('p.muted', { style: { margin: '0 12px 8px 64px' } }, l.note)) : add(i ? 'mother' : 'father', i ? 'Añadir madre' : 'Añadir padre')))),
      h('section.group', h('h3', 'Pareja'), partners.map(({ person, union }) => personRow(person, union?.date && h('span.tag', formatDate(union.date)))), add('partner', 'Añadir pareja')),
      // Con más de una pareja, cada hijo sale con su otro padre o madre.
      broods.length > 1 ? broods.map(({ other, children }, i) => h('section.group', h('h3', other ? `Hijos con ${easyName(fullName(other))}` : 'Hijos sin otro padre o madre apuntado'), children.map((c) => personRow(c)), i === broods.length - 1 && add('child', 'Añadir hijo o hija')))
        : h('section.group', h('h3', 'Hijos'), broods.flatMap((b) => b.children).map((c) => personRow(c)), add('child', 'Añadir hijo o hija')),
      h('section.group', h('h3', 'Hermanos'), siblings.map((c) => personRow(c, half(c))), add('sibling', 'Añadir hermano o hermana')),
    ];
  }

  function sources(p, docs) {
    const links = (p.parents ?? []).map((l) => [l, app.ix.people.get(l.id)]).filter(([, q]) => q);
    return [
      links.length > 0 && h('section.group', h('h3', '¿Cómo sabemos quiénes fueron sus padres?'), links.map(([l, q]) => h('div', { style: { padding: '9px 12px' } }, h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, h('strong', fullName(q)), statusTag(l.status)), h('div.muted', l.note), l.docs?.length ? cite(l.docs) : h('span.muted', 'Sin documento que lo respalde todavía.')))),
      h('section.group', h('h3', 'Documentos donde aparece'), docs.length ? docs.map((d) => h('button.row', { type: 'button', onclick: () => app.openDoc(d.id, docs.map((x) => x.id)) }, h('span.avatar', icon('doc')), h('span', h('strong', d.title), h('small', [formatDate(d.date), d.archive, d.ref].filter(Boolean).join(' · '))))) : h('p.empty', 'Ninguno por ahora.')),
      app.canTell && h('button.ghost', { type: 'button', onclick: () => app.editDoc({ people: [p.id] }) }, icon('plus'), 'Añadir documento'),
    ];
  }

  function notes(p) {
    const before = app.data;
    const box = h('textarea', { value: p.notes ?? '', rows: 10, placeholder: 'Dudas, pistas, cosas que preguntar a la familia…' });
    const save = h('button.solid', { type: 'button', onclick: () => app.save([{ collection: 'people', item: { ...p, notes: box.value.trim() || undefined } }], 'Notas guardadas', before) }, 'Guardar notas');
    return h('div.form', h('label.field', h('span', 'Notas de investigación'), box), h('div.actions', save));
  }

  return {
    isOpen: () => host.classList.contains('open'),
    refresh: () => { if (current && !app.ix.people.has(current)) return app.openPerson(null); if (current && !(tab === 'notes' && host.contains(document.activeElement))) render(); },
    open(id) {
      if (id !== current) tab = 'story';
      const fresh = id !== current;
      if (!current) before = document.activeElement;
      current = id;
      render();
      if (fresh) host.scrollTop = 0;
      host.classList.add('open');
    },
    close() { if (!current) return; current = null; host.classList.remove('open'); if (host.contains(document.activeElement)) before?.isConnected ? before.focus({ preventScroll: true }) : document.activeElement.blur(); },
  };
}
