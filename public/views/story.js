import { formatDate, yearOf } from '../lib/dates.js';
import { h, icon, iconButton, menu, pill, rich, saveFile } from '../ui.js';

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page'), toc = h('nav.toc', { 'aria-label': 'Capítulos' });
  host.append(toc, page);
  let sections = [];
  function markdown() {
    const chapters = [...app.ix.chapters.values()];
    return [`# ${app.data.meta.title}`, ...chapters.map((c) => {
      const notes = [];
      const body = String(c.body ?? '').replace(/\[\^([^\]\s]+)\]/g, (_, id) => { let n = notes.indexOf(id) + 1; if (!n) n = notes.push(id); return `[^${c.id}-${n}]`; }).replace(/\[([^\]]+)\]\((?:persona|doc):[^)]+\)/g, '$1');
      return [`## ${c.title}`, body, ...notes.map((id, i) => { const d = app.ix.documents.get(id); return `[^${c.id}-${i + 1}]: ${d ? [d.title, formatDate(d.date), d.archive, d.ref, d.url].filter(Boolean).join('. ') : id}`; })].join('\n\n');
    })].join('\n\n');
  }
  function render() {
    const chapters = [...app.ix.chapters.values()];
    toc.replaceChildren();
    if (!chapters.length) {
      app.setTools();
      page.replaceChildren(h('div.void', h('h1', 'El relato está por escribir'), h('p', 'Aquí se cuenta la historia de la familia por capítulos, con notas que abren el documento del que sale cada dato.'), h('button.solid', { type: 'button', onclick: () => app.editChapter() }, icon('plus'), app.owner ? 'Escribir el primer capítulo' : 'Contar una historia')));
      return;
    }
    app.setTools(pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [{ label: 'Imprimir o guardar en PDF', icon: 'doc', action: () => setTimeout(print, 60) }, { label: 'Texto con notas (Markdown)', icon: 'download', action: () => saveFile('relato.md', markdown(), 'text/markdown') }]) }, icon('download'), 'Descargar', icon('down'))));
    sections = chapters.map((c, i) => {
      const notes = [], body = rich(c.body, app, notes);
      return h('section.chapter', { id: `cap-${c.id}` }, app.canEdit && iconButton('edit', 'Editar capítulo', () => app.editChapter(c), '.pencil'),
        h('header', h('em', [c.branch, `Capítulo ${i + 1}`, yearOf(c.date)].filter(Boolean).join(' · ')), h('h2', c.title)), body,
        notes.length > 0 && h('ol.notes', notes.map((id) => { const d = app.ix.documents.get(id); return h('li', d ? h('button', { type: 'button', onclick: () => app.openDoc(id, notes) }, [d.title, formatDate(d.date), d.archive, d.ref].filter(Boolean).join('. ')) : `Documento ${id} no encontrado`); })));
    });
    page.replaceChildren(h('article.book', h('h1', app.data.meta.title), h('hr'), sections));
    toc.append(...chapters.map((c, i) => h('button', { type: 'button', title: c.title, 'aria-label': c.title, onclick: () => page.scrollTo({ top: sections[i].offsetTop - 90 }) }, h('i'))));
    mark();
  }
  const mark = () => { let now = 0; sections.forEach((s, i) => { if (s.offsetTop - 220 <= page.scrollTop) now = i; }); [...toc.children].forEach((b, i) => (i === now ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); };
  page.addEventListener('scroll', mark, { passive: true });
  render();
  return { refresh: () => { const y = page.scrollTop; render(); page.scrollTop = y; }, route() {}, destroy: () => host.classList.remove('veil') };
}
