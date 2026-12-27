import { fullName, fold, easyName } from '../lib/model.js';
import { dateOrder, formatDate } from '../lib/dates.js';
import { h, plural } from '../ui.js';

/** Añade filas por tandas al acercarse al final: con miles de elementos la página sigue ligera. */
export function lazyRows(container, items, render, batch = 80) {
  let at = 0;
  const sentinel = h(container.tagName === 'TBODY' ? 'tr' : 'div', { 'aria-hidden': 'true' });
  const more = () => { sentinel.before(...items.slice(at, at + batch).map(render)); at += batch; if (at >= items.length) { seen.disconnect(); sentinel.remove(); } };
  const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) more(); }, { rootMargin: '900px' });
  container.replaceChildren(sentinel);
  more();
  if (at < items.length) seen.observe(sentinel);
  return { until(index) { while (at <= index && at < items.length) more(); }, stop: () => seen.disconnect() };
}

export function sortableTable(columns, initial, open) {
  let sort = initial, items = [], rows;
  const body = h('tbody');
  const heads = columns.map((c) => h('th', { scope: 'col', class: c.cls }, h('button', { type: 'button', onclick: () => { sort = { key: c.key, up: sort.key === c.key ? !sort.up : true }; fill(); } }, c.label)));
  const fill = () => {
    rows?.stop();
    const col = columns.find((c) => c.key === sort.key);
    const sorted = items.map((x) => [col.value(x), x]).sort(([a], [b]) => { const d = typeof a === 'number' ? (a === b ? 0 : a - b) : String(a).localeCompare(String(b), 'es'); return a === Infinity || b === Infinity ? d : sort.up ? d : -d; }).map((x) => x[1]);
    heads.forEach((th, i) => (columns[i] === col ? th.setAttribute('aria-sort', sort.up ? 'ascending' : 'descending') : th.removeAttribute('aria-sort')));
    rows = lazyRows(body, sorted, (x) => h('tr', columns.map((c, i) => h('td', { class: c.cls }, i ? c.text(x) : h('button', { type: 'button', onclick: () => open(x) }, c.text(x))))));
  };
  return { el: h('table.table', h('thead', h('tr', heads)), body), set(list) { items = list; fill(); } };
}

export function peopleTable(app) {
  const place = (id) => easyName(app.ix.places.get(id)?.name);
  const table = sortableTable([
    { key: 'name', label: 'Nombre', value: (p) => fold(`${p.surname} ${p.given}`), text: fullName },
    { key: 'kin', label: 'Parentesco', value: (p) => app.kin(p.id) || 'zz', text: (p) => app.kin(p.id) || '—' },
    { key: 'birth', label: 'Nacimiento', cls: 'num', value: (p) => dateOrder(p.birth?.date), text: (p) => formatDate(p.birth?.date) },
    { key: 'death', label: 'Muerte', cls: 'num wide-only', value: (p) => dateOrder(p.death?.date), text: (p) => formatDate(p.death?.date) },
    { key: 'place', label: 'Lugar de nacimiento', cls: 'wide-only', value: (p) => fold(place(p.birth?.place)) || 'zz', text: (p) => place(p.birth?.place) },
  ], { key: 'name', up: true }, (p) => app.openPerson(p.id));
  const count = h('p.muted', { style: { textAlign: 'center' } });
  const refresh = () => { const all = [...app.ix.people.values()]; count.textContent = plural(all.length, 'persona', 'personas'); table.set(all); };
  refresh();
  return { el: h('div', count, table.el), refresh };
}
