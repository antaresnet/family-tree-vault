import { easyName, fullName, fold, search, STATUS, EVENT_TYPES } from './lib/model.js';
import { childrenOfOne, otherParent, relate } from './lib/vinculos.js';
import { shareOptions } from './lib/aportes.js';
import { formatDate, lifespan, readHumanDate } from './lib/dates.js';
import { h, icon, dialog, newId, safeUrl } from './ui.js';
import { session } from './api.js';
import { DOC_TYPES } from './views/documents.js';

const field = (label, input, hint) => h('label.field', h('span', label), input, hint && h('small', hint));
const text = (value, attrs) => h('input', { type: 'text', value: value ?? '', autocomplete: 'off', ...attrs });
const area = (value, attrs) => h('textarea', { value: value ?? '', ...attrs });
const select = (options, value) => { const el = h('select', Object.entries(options).map(([v, label]) => h('option', { value: v }, label))); el.value = value; return el; };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));

function dateField(label, value) {
  const input = text(formatDate(value, { long: true }), { placeholder: '12/03/1875, 1875, hacia 1875…' }), hint = h('small');
  const read = () => { const r = readHumanDate(input.value); hint.textContent = r.error ?? ''; hint.className = r.error ? 'bad' : ''; input.setAttribute('aria-invalid', String(!!r.error)); return r; };
  input.addEventListener('change', () => { const r = read(); if (r.value) input.value = formatDate(r.value, { long: true }); });
  return { el: h('label.field', h('span', label), input, hint), read: () => { const r = read(); if (r.error) { input.focus(); throw new Error(`${label}: ${r.error}`); } return r.value || undefined; } };
}

let lists = 0;
function placeField(app, label, id) {
  const name = (p) => [p.name, p.region].filter(Boolean).join(', '), key = `lugares-${++lists}`, p = app.ix.places.get(id);
  const input = text(p && name(p), { list: key, placeholder: 'Ciudad, provincia, país' });
  return { el: h('label.field', h('span', label), input, h('datalist', { id: key }, [...app.ix.places.values()].map((x) => h('option', { value: name(x) })))),
    /** Devuelve el id; si el lugar es nuevo, añade su alta a ops. */
    read(ops) {
      const value = input.value.trim();
      if (!value) return undefined;
      const known = [...app.ix.places.values(), ...ops.filter((o) => o.collection === 'places').map((o) => o.item)].find((x) => fold(name(x)) === fold(value));
      if (known) return known.id;
      const [first, ...rest] = value.split(',').map((x) => x.trim()).filter(Boolean), item = clean({ id: newId('l'), name: first, region: rest.join(', ') });
      ops.push({ collection: 'places', item });
      return item.id;
    } };
}

/** Selector de personas o documentos con búsqueda. La familia añade; quitar lo que ya estaba es cosa de quien administra. */
function pickField(app, label, kind, ids, { max = 99, skip = [], onchange } = {}) {
  let chosen = [...(ids ?? [])].filter((id) => (kind === 'person' ? app.ix.people : app.ix.documents).has(id));
  const fixed = new Set(app.owner ? [] : chosen), title = (id) => (kind === 'person' ? fullName(app.ix.people.get(id)) : app.ix.documents.get(id).title);
  const picked = h('div.picked'), input = text('', { placeholder: kind === 'person' ? 'Buscar persona…' : 'Buscar documento…' }), results = h('div');
  const draw = () => { picked.replaceChildren(...chosen.map((id) => (fixed.has(id) ? h('span', title(id)) : h('button', { type: 'button', 'aria-label': `Quitar ${title(id)}`, onclick: () => { chosen = chosen.filter((x) => x !== id); draw(); onchange?.(); } }, title(id), icon('close'))))); input.hidden = chosen.length >= max; };
  input.addEventListener('input', () => results.replaceChildren(...search(app.ix, input.value, 40).filter((r) => r.kind === kind && !chosen.includes(r.item.id) && !skip.includes(r.item.id)).slice(0, 5).map((r) => h('button.row', { type: 'button', onclick: () => { chosen.push(r.item.id); input.value = ''; results.replaceChildren(); draw(); onchange?.(); if (!input.hidden) input.focus(); } }, h('span.avatar', icon(kind === 'person' ? 'person' : 'doc')), h('span', h('strong', r.title), h('small', kind === 'person' ? [app.kin(r.item.id), lifespan(r.item)].filter(Boolean).join(' · ') : formatDate(r.item.date)))))));
  draw();
  return { el: h('div.field', h('span', label), picked, input, results), get: () => chosen };
}

function open(app, title, build, { remove, wide } = {}) {
  // Se guarda contra el árbol de cuando se abrió el formulario: así se nota si otra persona cambió lo mismo mientras tanto.
  const before = app.data, save = (ops, message) => app.save(ops, message, before, { strict: true });
  if (!app.owner) remove = null;
  const error = h('small.bad', { role: 'alert' }), ok = h('button.solid', { type: 'submit' }, 'Guardar');
  let armed = false;
  const del = remove && h('button.ghost.danger', { type: 'button', onclick: async () => { if (!armed) { armed = true; del.textContent = remove.confirm; return; } try { await save(remove.ops(), remove.done); box.close(); remove.after?.(); } catch (x) { error.textContent = x.message; } } }, icon('trash'), remove.label);
  const { body, submit } = build(save);
  const form = h('form.form', { onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = '';
    ok.disabled = true;
    try { if (await submit()) box.close(); } catch (x) { error.textContent = x.message; } finally { ok.disabled = false; }
  } }, body, h('div.field', error), h('div.actions', del, h('button.ghost', { type: 'button', onclick: () => box.close() }, 'Cancelar'), ok));
  const box = dialog(title, form, { wide });
  if (matchMedia('(pointer: fine)').matches) form.querySelector('input:not([type=file]), textarea, select')?.focus();
  return box;
}

const RELATIVES = { father: 'Añadir padre', mother: 'Añadir madre', partner: 'Añadir pareja', child: 'Añadir hijo o hija', sibling: 'Añadir hermano o hermana' };

function personFields(app, p, withParents) {
  const f = {
    given: text(p.given, { required: true }), surname: text(p.surname), sex: select({ U: 'Sin indicar', F: 'Mujer', M: 'Hombre' }, p.sex ?? 'U'), occupation: text(p.occupation), living: h('input', { type: 'checkbox', checked: !!p.living }),
    bd: dateField('Fecha de nacimiento', p.birth?.date), bp: placeField(app, 'Lugar de nacimiento', p.birth?.place), dd: dateField('Fecha de muerte', p.death?.date), dp: placeField(app, 'Lugar de muerte', p.death?.place),
    story: area(p.story, { rows: 5 }),
  };
  const death = h('div.pair', { hidden: !!p.living }, f.dd.el, f.dp.el);
  f.living.addEventListener('change', () => { death.hidden = f.living.checked; });
  const body = [h('div.pair', field('Nombre', f.given), field('Apellidos', f.surname)), h('div.pair', field('Sexo', f.sex), field('Oficio', f.occupation)), h('div.pair', f.bd.el, f.bp.el), h('label.checkline', f.living, 'Es una persona viva'), death, withParents && field('Historia', f.story, app.owner && 'Puedes citar un documento con [^id] y enlazar a alguien con [nombre](persona:id).')];
  const read = (ops) => {
    const fact = (old, date, place) => { const e = clean({ ...old, date, place }); return Object.keys(e).length ? e : undefined; };
    return clean({ ...p, given: f.given.value.trim(), surname: f.surname.value.trim(), sex: f.sex.value, occupation: f.occupation.value.trim(), living: f.living.checked || undefined, story: withParents ? f.story.value.trim() : p.story,
      birth: fact(p.birth, f.bd.read(), f.bp.read(ops)), death: f.living.checked ? undefined : fact(p.death, f.dd.read(), f.dp.read(ops)) });
  };
  return { body, read, f };
}
const withLists = (p) => ({ ...p, parents: p.parents ?? [], ...(p.events && { events: p.events }) });

export const forms = {
  person(app, p) {
    open(app, p ? 'Editar persona' : 'Añadir persona', (save) => {
      const { body, read } = personFields(app, p ?? { id: newId('p') }, true);
      const links = [['father', 'Padre'], ['mother', 'Madre']].map(([role, label]) => {
        const link = p?.parents?.find((l) => l.role === role) ?? {};
        return { role, link, who: pickField(app, label, 'person', [link.id].filter(Boolean), { max: 1 }), status: select(STATUS, link.status ?? 'probable'), docs: pickField(app, 'Documento que lo prueba', 'document', link.docs) };
      });
      return { body: [body, p && h('details', h('summary', 'Padres y pruebas'), h('div.form', { style: { marginTop: '14px' } }, !app.owner && p.parents?.length > 0 && h('p.muted', { style: { margin: 0 } }, 'Si alguno de sus padres está mal, usa «Avisar de un error»: quitarlo cambia el árbol de mucha gente.'), links.map((l) => [h('div.pair', l.who.el, field('Certeza', l.status)), l.docs.el])))], submit: async () => {
        const ops = [], item = withLists(read(ops));
        if (p) item.parents = [...links.flatMap((l) => (l.who.get().length ? [clean({ ...(l.who.get()[0] === l.link.id ? l.link : {}), id: l.who.get()[0], role: l.role, status: l.status.value, docs: l.docs.get() })] : [])), ...(p.parents ?? []).filter((l) => l.role !== 'father' && l.role !== 'mother')];
        if (item.parents.some((l) => l.id === item.id)) throw new Error('Una persona no puede ser su propio progenitor');
        ops.push({ collection: 'people', item });
        if (!(await save(ops, 'Guardado'))) return false;
        app.openPerson(item.id);
        return true;
      } };
    }, { remove: p && p.id !== app.root && { label: 'Eliminar', confirm: `¿Eliminar a ${p.given}? Pulsa otra vez`, done: session.cloud ? 'Persona eliminada. Se puede deshacer desde el registro' : 'Persona eliminada (queda copia en data/.history)', after: () => app.openPerson(null), ops: () => [
      { collection: 'people', remove: p.id },
      ...(app.ix.children.get(p.id) ?? []).map((id) => { const c = app.ix.people.get(id); return { collection: 'people', item: { ...c, parents: c.parents.filter((l) => l.id !== p.id) } }; }),
      ...(app.ix.unionsOf.get(p.id) ?? []).map((u) => ({ collection: 'unions', remove: u.id })),
      ...(app.ix.docsOf.get(p.id) ?? []).map((d) => ({ collection: 'documents', item: { ...d, people: d.people.filter((x) => x !== p.id) } })),
      ...(app.ix.storiesOf.get(p.id) ?? []).map((s) => ({ collection: 'stories', item: { ...s, people: s.people.filter((x) => x !== p.id) } })),
    ] } });
  },

  relative(app, id, kind) {
    const ix = app.ix, base = ix.people.get(id), sex = { father: 'M', mother: 'F' }[kind];
    if (kind === 'sibling' && !base.parents?.length) { app.announceError(`Añade primero al padre o a la madre de ${base.given}: así sus hermanos quedan enlazados.`); return; }
    open(app, `${RELATIVES[kind]} de ${fullName(base)}`, (save) => {
      const guess = kind === 'father' || kind === 'sibling' ? base.surname?.split(' ')[0] : '';
      const { body, read } = personFields(app, { id: newId('p'), sex: sex ?? 'U', surname: guess, living: base.living && kind === 'sibling' }, false);
      // Quien ya está en el árbol no se vuelve a escribir: su ficha se queda como está y solo se enlaza.
      const fresh = h('fieldset.form', body), linked = h('p.muted', { hidden: true, style: { margin: 0 } }, 'Se enlaza con su ficha, que se queda como está.');
      const existing = pickField(app, '¿Ya está en el árbol? Búscala aquí', 'person', [], { max: 1, skip: [id], onchange: () => adapt() }), found = () => app.ix.people.get(existing.get()[0]);
      // Un hermano puede serlo solo de padre o de madre, y un hijo puede ser de una pareja anterior. Con varias parejas no se da ninguna por supuesta.
      const options = shareOptions(ix, base, kind), ask = kind === 'child', pickOne = ['', 'Elige…'];
      const share = options.length > 0 && select(Object.fromEntries(ask ? [pickOne, ...options] : options), ask && options.length > 2 ? '' : options[0][0]), shareField = share && field(ask ? 'Su otro padre o madre' : '¿De los mismos padres?', share);
      if (ask && share) share.required = true;
      const alone = kind === 'partner' ? childrenOfOne(ix, id) : [], kids = alone.map((c) => [c.id, h('input', { type: 'checkbox', onchange: () => adapt() })]);
      const status = select(STATUS, 'probable'), proof = pickField(app, 'Documento que lo prueba (si lo tienes)', 'document', []), chosenKids = () => kids.filter(([, box]) => box.checked).map(([x]) => x);
      const certainty = h('div.pair', field('Certeza del vínculo', status, 'Usa «Confirmado» si lo sabes de primera mano o hay documento.'), proof.el);
      function adapt() {
        const p = found();
        fresh.hidden = fresh.disabled = !!p; linked.hidden = !p;
        // De quien ya tiene a su otro padre o madre no hay nada que preguntar.
        if (ask && share) { const settled = !!p && !!otherParent(ix, p, id); shareField.hidden = share.disabled = settled; if (p && !settled) share.value = ''; }
        certainty.hidden = kind === 'sibling' || (kind === 'partner' && !chosenKids().length);
      }
      adapt();
      return { body: [app.ix.people.size > 2 && existing.el, linked, fresh, shareField,
        kids.length > 0 && h('fieldset.field', h('legend', `¿Cuáles de los hijos de ${easyName(base.given)} lo son también de esta pareja?`), kids.map(([x, box]) => h('label.checkline', box, fullName(ix.people.get(x))))), certainty], submit: async () => {
        const ops = [], old = found(), person = old ?? withLists(read(ops));
        ops.push(...relate(ix, { base, kind, person, found: !!old, share: share && !share.disabled ? share.value : undefined, kids: chosenKids(), status: status.value, docs: proof.get(), unionId: newId('u') }));
        return save(ops, `${fullName(person)}: guardado`);
      } };
    });
  },

  event(app, p, index) {
    const e = index === undefined ? {} : p.events[index];
    const without = () => (p.events ?? []).filter((_, i) => i !== index);
    open(app, index === undefined ? `Un hecho en la vida de ${p.given}` : 'Editar hecho', (save) => {
      const { birth, death, marriage, ...types } = EVENT_TYPES, type = select(types, e.type ?? 'residence'), title = text(e.title, { placeholder: 'Opcional: Abre su propio taller' }), date = dateField('Fecha', e.date), place = placeField(app, 'Lugar', e.place), note = area(e.text), docs = pickField(app, 'Documentos', 'document', e.docs);
      return { body: [h('div.pair', field('Tipo', type), field('Título', title)), h('div.pair', date.el, place.el), field('Descripción', note), docs.el], submit: async () => {
        const ops = [], item = clean({ ...e, type: type.value, title: title.value.trim(), date: date.read(), place: place.read(ops), text: note.value.trim(), docs: docs.get() });
        const events = index === undefined ? [...(p.events ?? []), item] : p.events.map((x, i) => (i === index ? item : x));
        return save([...ops, { collection: 'people', item: { ...p, events } }], 'Hecho guardado');
      } };
    }, { remove: index !== undefined && { label: 'Eliminar', confirm: '¿Eliminar? Pulsa otra vez', done: 'Hecho eliminado', ops: () => [{ collection: 'people', item: { ...p, events: without() } }] } });
  },

  document(app, d = {}) {
    const exists = !!d.id;
    open(app, exists ? 'Editar documento' : 'Añadir documento', (save) => {
      const file = h('input', { type: 'file', accept: 'image/*,.pdf', multiple: true });
      const f = { title: text(d.title, { required: true, placeholder: 'Partida de bautismo de…' }), type: select(DOC_TYPES, d.type ?? 'otro'), archive: text(d.archive, { placeholder: 'Archivo, web o familiar que lo conserva' }), ref: text(d.ref, { placeholder: 'Libro, folio, número…' }), url: text(d.url, { type: 'url', placeholder: 'https://' }), summary: area(d.summary, { rows: 3 }), es: area(d.transcription?.es, { rows: 4 }), original: area(d.transcription?.original, { rows: 4 }), note: text(d.transcription?.note) };
      const date = dateField('Fecha', d.date), place = placeField(app, 'Lugar', d.place), people = pickField(app, 'Personas que aparecen', 'person', d.people);
      return { body: [
        field(exists && d.file ? 'Añadir más páginas' : 'Imagen o PDF', file, session.cloud ? 'Si tiene varias páginas, elige todas las fotos a la vez.' : 'Se copia a la carpeta media del proyecto. Varias imágenes = varias páginas.'),
        h('div.pair', field('Título', f.title), field('Tipo', f.type)), h('div.pair', date.el, place.el), people.el, field('Qué cuenta este documento', f.summary),
        h('div.pair', field('Procedencia', f.archive), field('Referencia', f.ref)), field('Enlace a la fuente', f.url),
        h('details', { open: !!d.transcription }, h('summary', 'Transcripción'), h('div.form', { style: { marginTop: '14px' } }, field('En español actual', f.es, 'Marca lo dudoso así: [[palabra|por qué]].'), field('Texto original', f.original), field('Aclaración', f.note)))],
      submit: async () => {
        const ops = [], url = f.url.value.trim();
        if (url && !safeUrl(url)) throw new Error('El enlace debe empezar por http:// o https://');
        const base = { date: date.read(), place: place.read(ops) }, files = [];
        for (const x of file.files) { const name = await app.upload(x); if (!name) return false; files.push(name); }
        const all = [d.file, ...(d.pages ?? []), ...files].filter(Boolean), transcription = clean({ es: f.es.value.trim(), original: f.original.value.trim(), note: f.note.value.trim() });
        const item = { ...clean({ ...d, id: d.id ?? newId('d'), title: f.title.value.trim(), type: f.type.value, ...base, archive: f.archive.value.trim(), ref: f.ref.value.trim(), url, summary: f.summary.value.trim(), file: all[0], pages: all.slice(1), transcription: Object.keys(transcription).length ? transcription : undefined }), people: people.get() };
        return save([...ops, { collection: 'documents', item }], 'Documento guardado');
      } };
    }, { wide: true, remove: exists && { label: 'Eliminar', confirm: '¿Eliminar? Pulsa otra vez', done: 'Documento eliminado (la imagen sigue en media)', after: () => app.openDoc(null), ops: () => {
      const drop = (list) => list?.filter((x) => x !== d.id), ops = [{ collection: 'documents', remove: d.id }];
      const strip = (e) => (e?.docs ? clean({ ...e, docs: drop(e.docs) }) : e);
      for (const p of app.ix.people.values()) { const item = { ...p, parents: (p.parents ?? []).map(strip), ...(p.birth && { birth: strip(p.birth) }), ...(p.death && { death: strip(p.death) }), ...(p.events && { events: p.events.map(strip) }) }; if (JSON.stringify(item) !== JSON.stringify(p)) ops.push({ collection: 'people', item }); }
      for (const [c, map] of [['unions', app.ix.unions], ['stories', app.ix.stories], ['chapters', app.ix.chapters]]) for (const x of map.values()) if (x.docs?.includes(d.id) || x.body?.includes(`[^${d.id}]`)) ops.push({ collection: c, item: { ...strip(x), ...(x.body && { body: x.body.replaceAll(`[^${d.id}]`, '') }) } });
      for (const x of app.ix.documents.values()) if (x.compare?.includes(d.id)) ops.push({ collection: 'documents', item: { ...x, compare: drop(x.compare) } });
      return ops;
    } } });
  },

  writing(app, collection, s) {
    const chapter = collection === 'chapters';
    open(app, `${s ? 'Editar' : 'Nueva'} ${chapter ? 'parte del relato' : 'historia'}`, (save) => {
      const title = text(s?.title, { required: true }), branch = text(s?.branch, { placeholder: 'Rama o tema (opcional)' }), date = dateField('Fecha', s?.date), place = placeField(app, 'Lugar', s?.place), body = area(s?.body, { rows: chapter ? 14 : 6, required: true }), people = pickField(app, 'Personas', 'person', s?.people), docs = pickField(app, 'Documentos que lo prueban', 'document', s?.docs);
      return { body: [h('div.pair', field('Título', title), chapter ? field('Rama', branch) : place.el), date.el, field('Texto', body, app.owner ? 'Una línea en blanco separa párrafos. [^id-documento] crea una nota al pie.' : 'Una línea en blanco separa párrafos.'), people.el, docs.el], submit: () => {
        const ops = [];
        return save([...ops, { collection, item: clean({ ...s, id: s?.id ?? newId(chapter ? 'c' : 's'), title: title.value.trim(), branch: branch.value.trim(), date: date.read(), ...(chapter ? {} : { place: place.read(ops) }), body: body.value.trim(), people: people.get(), docs: docs.get() }) }].concat(ops), 'Guardado');
      } };
    }, { wide: true, remove: s && { label: 'Eliminar', confirm: '¿Eliminar? Pulsa otra vez', done: 'Eliminado', ops: () => [{ collection, remove: s.id }] } });
  },

  place(app, p) {
    open(app, p.name, (save) => {
      const name = text(p.name, { required: true }), region = text(p.region), coords = text(p.lat != null ? `${p.lat}, ${p.lon}` : '', { placeholder: '10.4806, -66.9036' });
      return { body: [h('div.pair', field('Nombre', name), field('Provincia, país', region)), field('Coordenadas', coords, 'Latitud, longitud. En la mayoría de los mapas web salen al hacer clic derecho sobre un punto.')], submit: () => {
        const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(coords.value);
        if (coords.value.trim() && !(m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180)) throw new Error('Escribe las coordenadas como 10.4806, -66.9036');
        const { lat, lon, ...rest } = p;
        return save([{ collection: 'places', item: clean({ ...rest, name: name.value.trim(), region: region.value.trim(), ...(m && { lat: +m[1], lon: +m[2] }) }) }], 'Lugar guardado');
      } };
    });
  },
};
