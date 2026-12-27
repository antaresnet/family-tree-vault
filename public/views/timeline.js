import { eventsOf, fullName, easyName } from '../lib/model.js';
import { dateOrder, formatDate, yearOf } from '../lib/dates.js';
import { h, icon, rich, segmented } from '../ui.js';
import { lazyRows } from './list.js';
import { avatar } from './person.js';
import { thumb } from './documents.js';

const listNames = new Intl.ListFormat('es');
export function who(app, ids) {
  const people = (ids ?? []).map((id) => app.ix.people.get(id)).filter(Boolean);
  if (!people.length) return null;
  const names = people.length > 3 ? [...people.slice(0, 2).map(fullName), `${people.length - 2} más`] : people.map(fullName);
  return h('button.who', { type: 'button', onclick: () => app.openPerson(people[0].id) }, h('span.stack', people.slice(0, 3).map((p) => avatar(p))), h('span', listNames.format(names)));
}

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page'), rail = h('div.rail', { role: 'group', 'aria-label': 'Ir a un siglo' });
  host.append(page, rail);
  app.setTools();
  let rows;
  function render() {
    rows?.stop();
    const s = app.settings;
    const all = s.timeline === 'events';
    app.setCentre(segmented([['stories', 'Historias'], ['events', 'Todos los hechos']], s.timeline, (v) => { s.timeline = v; page.scrollTop = 0; render(); }, 'Qué mostrar'));
    const items = all ? eventsOf(app.ix).filter((e) => e.date) : [...app.ix.stories.values()].sort((a, b) => dateOrder(a.date) - dateOrder(b.date));
    rail.replaceChildren();
    if (!items.length) {
      page.replaceChildren(h('div.void', h('h1', all ? 'Todavía no hay fechas' : 'Aún no hay historias'), h('p', all ? 'Los nacimientos, bodas y viajes aparecerán aquí en cuanto alguien tenga una fecha.' : 'Una historia cuenta algo que pasó y enseña el documento que lo prueba.'), !all && h('button.solid', { type: 'button', onclick: () => app.editStory() }, icon('plus'), app.owner ? 'Escribir una historia' : 'Contar una historia')));
      return;
    }
    let lastYear = null;
    const years = items.map((i) => yearOf(i.date));
    const row = (item) => {
      const year = yearOf(item.date), label = year === lastYear ? '' : year ?? '';
      lastYear = year;
      const place = easyName(app.ix.places.get(item.place)?.name);
      if (all) return h('article.moment.plain', { 'data-year': year }, h('div.year', label), h('i.dot'), h('div', h('strong', item.title), h('span.muted', `  ${[formatDate(item.date), place].filter(Boolean).join(' · ')}`), h('div', who(app, item.people))));
      const doc = app.ix.documents.get(item.docs?.[0]);
      return h('article.moment', { 'data-year': year }, h('div.year', label), h('i.dot'), h('div', doc && h('button', { type: 'button', style: { display: 'block', width: '100%', textAlign: 'left' }, 'aria-label': `Abrir ${doc.title}`, onclick: () => app.openDoc(doc.id, item.docs) }, thumb(doc))),
        h('div', h('h2', item.title), rich(item.body, app), h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px' } }, who(app, item.people), app.canEdit && h('button.muted', { type: 'button', onclick: () => app.editStory(item) }, 'Editar'))));
    };
    const list = h('div.timeline');
    page.replaceChildren(list);
    rows = lazyRows(list, items, row, all ? 90 : 24);
    const known = years.filter((y) => y != null);
    const span = known.at(-1) - known[0], step = span > 160 ? 50 : span > 60 ? 20 : 10;
    const marks = [...new Set(known.map((y) => Math.floor(y / step) * step))];
    if (marks.length > 2 && marks.length < 26) for (const m of marks) rail.append(h('button', { type: 'button', 'data-mark': m, onclick: () => {
      const i = years.findIndex((y) => y >= m);
      rows.until(i + 20);
      page.scrollTo({ top: list.children[i].offsetTop - 0 });
    } }, m));
    mark();
  }
  function mark() {
    const buttons = [...rail.children];
    if (!buttons.length) return;
    const at = document.elementsFromPoint(innerWidth / 2, 170).find((e) => e.closest?.('.moment'))?.closest('.moment')?.dataset.year;
    let now = buttons[0];
    if (at) for (const b of buttons) if (+b.dataset.mark <= +at) now = b;
    for (const b of buttons) b === now ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current');
  }
  let tick = 0;
  page.addEventListener('scroll', () => { tick ||= requestAnimationFrame(() => { tick = 0; mark(); }); }, { passive: true });
  render();
  return { refresh: () => { const y = page.scrollTop; render(); page.scrollTop = y; }, route() {}, destroy: () => { rows?.stop(); cancelAnimationFrame(tick); host.classList.remove('veil'); } };
}
