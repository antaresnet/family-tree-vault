import { fold } from '../lib/model.js';
import { dateOrder, formatDate } from '../lib/dates.js';
import { h, icon, pill, segmented, mediaUrl, isPdf, plural } from '../ui.js';
import { lazyRows, sortableTable } from './list.js';

export const DOC_TYPES = {
  bautismo: 'Bautismo', nacimiento: 'Nacimiento', matrimonio: 'Matrimonio', defuncion: 'Defunción', censo: 'Censo o padrón', notarial: 'Notarial', testamento: 'Testamento', pasaje: 'Migración', militar: 'Militar',
  prensa: 'Prensa', foto: 'Fotografía', carta: 'Carta', libro: 'Libro', testimonio: 'Testimonio oral', cita: 'Referencia', otro: 'Otro',
};
const tilt = (id) => { let n = 0; for (const c of id) n = (n * 31 + c.charCodeAt(0)) | 0; return ((Math.abs(n) % 100) / 100 - 0.5) * 2.4; };

/** Si se ve como imagen necesita un nombre; si no, ya lleva escrito el título. */
export const isPicture = (doc) => !!doc.file && !isPdf(doc.file);
export function thumb(doc, alt = '') {
  return isPicture(doc) ? h('img', { src: mediaUrl(doc.file), alt, loading: 'lazy', decoding: 'async' }) : h('span.paper', { style: { display: 'block' } }, doc.title, h('small', [DOC_TYPES[doc.type] ?? 'Documento', formatDate(doc.date)].filter(Boolean).join(' · ')));
}

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page');
  host.append(page);
  const s = app.settings;
  let rows, order = [];
  const setCell = (px) => { s.cell = Math.max(120, Math.min(460, px)); page.style.setProperty('--cell', `${s.cell}px`); zoom.textContent = `${Math.round(s.cell / 2.1)} %`; };
  const zoom = h('span.zoom');
  const chips = h('div.filters'), content = h('div');
  function render() {
    rows?.stop();
    const all = [...app.ix.documents.values()].sort((a, b) => dateOrder(a.date) - dateOrder(b.date));
    if (!all.length) {
      app.setTools(); app.setCentre();
      page.replaceChildren(h('div.void', h('h1', 'Aún no hay documentos'), h('p', 'Partidas, fotos, cartas, recortes de prensa: cada papel que añadas quedará enlazado a las personas que aparecen en él.'), h('button.solid', { type: 'button', onclick: () => app.editDoc() }, icon('plus'), 'Añadir documento')));
      return;
    }
    const kinds = [...Map.groupBy(all, (d) => d.type ?? 'otro')].sort((a, b) => b[1].length - a[1].length);
    if (s.docType && !kinds.some(([k]) => k === s.docType)) s.docType = '';
    chips.replaceChildren(...(kinds.length > 1 ? [['', all], ...kinds] : []).map(([k, list]) => h('button.chip', { type: 'button', 'aria-pressed': String((s.docType ?? '') === k), onclick: () => { s.docType = k; render(); } }, `${k ? DOC_TYPES[k] ?? k : 'Todos'} ${list.length}`)));
    order = s.docType ? all.filter((d) => (d.type ?? 'otro') === s.docType) : all;
    const open = (d) => app.openDoc(d.id, order.map((x) => x.id));
    app.setCentre(segmented([['gallery', 'Galería'], ['index', 'Índice']], s.docView, (v) => { s.docView = v; render(); }, 'Forma de ver los documentos'));
    if (s.docView === 'index') {
      app.setTools();
      const table = sortableTable([
        { key: 'title', label: 'Documento', value: (d) => fold(d.title), text: (d) => d.title },
        { key: 'date', label: 'Fecha', cls: 'num', value: (d) => dateOrder(d.date), text: (d) => formatDate(d.date) },
        { key: 'type', label: 'Tipo', cls: 'wide-only', value: (d) => DOC_TYPES[d.type] ?? '', text: (d) => DOC_TYPES[d.type] ?? '' },
        { key: 'archive', label: 'Procedencia', cls: 'wide-only', value: (d) => fold(d.archive) || 'zz', text: (d) => [d.archive, d.ref].filter(Boolean).join(', ') },
      ], { key: 'date', up: true }, open);
      table.set(order);
      content.replaceChildren(table.el);
    } else {
      app.setTools(pill(h('button.square', { type: 'button', 'aria-label': 'Más pequeños', onclick: () => setCell(s.cell / 1.25) }, icon('minus')), zoom, h('button.square', { type: 'button', 'aria-label': 'Más grandes', onclick: () => setCell(s.cell * 1.25) }, icon('plus'))));
      setCell(s.cell);
      const grid = h('div.gallery');
      content.replaceChildren(grid);
      rows = lazyRows(grid, order, (d) => h('button.sheet', { type: 'button', style: { '--tilt': `${tilt(d.id)}deg` }, 'aria-label': isPicture(d) ? [d.title, formatDate(d.date, { long: true })].filter(Boolean).join(', ') : null, title: d.title, onclick: () => open(d) }, thumb(d)), 60);
    }
    if (!content.parentNode) page.replaceChildren(chips, content);
  }
  render();
  return { refresh: render, route() {}, destroy: () => { rows?.stop(); host.classList.remove('veil'); } };
}

export const docCount = (n) => plural(n, 'documento', 'documentos');
