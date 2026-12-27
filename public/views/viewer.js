import { fullName, easyName } from '../lib/model.js';
import { formatDate, dateOrder, lifespan } from '../lib/dates.js';
import { h, icon, iconButton, pill, rich, segmented, mediaUrl, isPdf, safeUrl } from '../ui.js';
import { DOC_TYPES } from './documents.js';
import { avatar } from './person.js';

/** Imagen con zoom y arrastre. */
function scan(file, title, onzoom) {
  const stage = h('div.stage', { tabindex: 0, role: 'group', 'aria-label': `Imagen de ${title}. Más y menos para acercar o alejar, cero para verla entera. Con el ratón: rueda para acercar, arrastra para mover.` });
  const img = h('img', { src: mediaUrl(file), alt: title, draggable: 'false' }), mark = h('div.mark'), sheet = h('div.scan', img, mark);
  stage.append(sheet);
  let k = 1, x = 0, y = 0, base = 1, ready = false;
  const touches = new Map();
  let gap = 0;
  const apply = (smooth) => { sheet.style.transition = smooth ? 'transform 260ms var(--out)' : 'none'; sheet.style.transform = `translate(${x}px, ${y}px) scale(${k})`; onzoom?.(k / base); };
  const fit = (smooth) => {
    if (!img.naturalWidth) return;
    sheet.style.width = `${img.naturalWidth}px`; sheet.style.height = `${img.naturalHeight}px`;
    const W = stage.clientWidth, H = stage.clientHeight;
    base = k = Math.min((W - 40) / img.naturalWidth, (H - 8) / img.naturalHeight);
    x = (W - img.naturalWidth * k) / 2; y = (H - img.naturalHeight * k) / 2; ready = true;
    apply(smooth);
  };
  const zoom = (factor, px = stage.clientWidth / 2, py = stage.clientHeight / 2, smooth = false) => {
    const next = Math.min(base * 16, Math.max(base * 0.6, k * factor));
    x = px - ((px - x) * next) / k; y = py - ((py - y) * next) / k; k = next; apply(smooth);
  };
  img.addEventListener('load', () => fit());
  img.addEventListener('error', () => stage.replaceChildren(h('div.v-paper', h('h2', 'No se encuentra la imagen'), h('p', `Falta el archivo ${file} en la carpeta media.`))));
  const size = new ResizeObserver(() => { if (img.complete) fit(); });
  size.observe(stage);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoom(Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  stage.addEventListener('pointerdown', (e) => { if (!e.button) { stage.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; } });
  stage.addEventListener('pointermove', (e) => {
    const last = touches.get(e.pointerId);
    if (!last || !ready) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = stage.getBoundingClientRect();
      if (gap) zoom(d / gap, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      gap = d;
    } else { x += e.clientX - last[0]; y += e.clientY - last[1]; apply(); }
  });
  stage.addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '-') zoom(e.key === '+' ? 1.5 : 1 / 1.5, undefined, undefined, true); else if (e.key === '0') fit(true); });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, (e) => touches.delete(e.pointerId));
  stage.addEventListener('dblclick', () => (k > base * 1.05 ? fit(true) : zoom(2.6, undefined, undefined, true)));
  return {
    el: stage, zoom: (f) => zoom(f, undefined, undefined, true), fit: () => fit(true), destroy: () => size.disconnect(),
    /** Señala un fragmento; con go=true además lo acerca. */
    spot(region, go) {
      mark.classList.toggle('on', !!region);
      if (!region) return;
      Object.assign(mark.style, { left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` });
      if (!go || !ready) return;
      const w = img.naturalWidth, t = img.naturalHeight, W = stage.clientWidth, H = stage.clientHeight;
      k = Math.min(base * 10, (W * 0.84) / (region.w * w), (H * 0.6) / (region.h * t));
      x = W / 2 - (region.x + region.w / 2) * w * k; y = H / 2 - (region.y + region.h / 2) * t * k;
      apply(true);
    },
  };
}

export function createViewer(host, app) {
  let list = [], current = null, compare = null, page = 0, language = 'es', info = innerWidth > 900, stages = [], before = null;
  const isOpen = () => host.classList.contains('open');

  function render() {
    stages.forEach((s) => s.destroy());
    stages = [];
    const doc = app.ix.documents.get(current);
    if (!doc) return;
    const files = [doc.file, ...(doc.pages ?? [])].filter(Boolean), at = list.indexOf(current);
    page = Math.min(page, Math.max(0, files.length - 1));
    const zoom = h('span.zoom', '100 %');
    const view = (d, file, onzoom) => {
      if (!file) return h('div.stage', h('div.v-paper', h('h2', d.title), d.summary && h('p', d.summary), h('p.muted', { style: { color: '#6b6557' } }, 'Todavía no hay imagen de este documento.')));
      if (isPdf(file)) return h('div.stage', h('iframe', { src: mediaUrl(file), title: d.title }));
      const s = scan(file, d.title, onzoom);
      stages.push(s);
      return s.el;
    };
    const other = compare && app.ix.documents.get(compare);
    const go = (step) => { compare = null; page = 0; app.openDoc(list[(at + step + list.length) % list.length], list); };
    const caption = (d) => [formatDate(d.date), d.archive, d.ref].filter(Boolean).join(' · ');
    const url = safeUrl(doc.url);
    host.replaceChildren(
      h('div.v-main',
        h('div.v-count', list.length > 1 ? `${String(at + 1).padStart(String(list.length).length, '0')} / ${list.length}` : ''),
        h('div.v-stages', view(doc, files[page], (z) => { zoom.textContent = `${Math.round(z * 100)} %`; }), other && view(other, other.file)),
        list.length > 1 && !other && iconButton('left', 'Documento anterior', () => go(-1), '.v-nav.prev'),
        list.length > 1 && !other && iconButton('right', 'Documento siguiente', () => go(1), '.v-nav.next'),
        h('div.v-caption', h('h2', other ? `${doc.title}  ·  ${other.title}` : doc.title), h('p', other ? `${caption(doc)}  |  ${caption(other)}` : caption(doc)),
          files.length > 1 && h('p', h('button.turn', { type: 'button', 'aria-label': 'Página anterior', disabled: !page, onclick: () => { page--; render(); } }, '‹'), ` Página ${page + 1} de ${files.length} `, h('button.turn', { type: 'button', 'aria-label': 'Página siguiente', disabled: page === files.length - 1, onclick: () => { page++; render(); } }, '›'))),
        stages.length > 0 && h('div.v-zoom', pill(h('button.square', { type: 'button', 'aria-label': 'Alejar', onclick: () => stages.forEach((s) => s.zoom(1 / 1.5)) }, icon('minus')), zoom, h('button.square', { type: 'button', 'aria-label': 'Acercar', onclick: () => stages.forEach((s) => s.zoom(1.5)) }, icon('plus'))))),
      info ? details(doc, other) : '',
      h('div.v-top', other && h('button.ghost', { type: 'button', style: { background: '#252823' }, onclick: () => { compare = null; render(); } }, 'Dejar de comparar'),
        url && h('a.round', { href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Abrir la fuente original', 'aria-label': 'Abrir la fuente original' }, icon('out')),
        iconButton('info', info ? 'Ocultar detalles' : 'Ver detalles', () => { info = !info; render(); }), iconButton('close', 'Cerrar', () => app.openDoc(null))),
    );
  }

  function details(doc, other) {
    const spots = h('div');
    let active = null;
    for (const r of doc.regions ?? []) {
      const b = h('button.v-spot', { type: 'button', 'aria-pressed': 'false', onclick: () => {
        const on = active !== b;
        active?.setAttribute('aria-pressed', 'false');
        active = on ? b : null;
        b.setAttribute('aria-pressed', String(on));
        if (on) stages[0]?.spot(r, true); else { stages[0]?.spot(null); stages[0]?.fit(); }
      } }, icon('target'), r.label);
      b.addEventListener('pointerenter', () => { if (!active && (r.page ?? 0) === page) stages[0]?.spot(r); });
      b.addEventListener('pointerleave', () => { if (!active) stages[0]?.spot(null); });
      if ((r.page ?? 0) === page) spots.append(b);
    }
    for (const id of doc.compare ?? []) {
      const d = app.ix.documents.get(id);
      if (d) spots.append(h('button.v-spot', { type: 'button', 'aria-pressed': String(other === d), onclick: () => { compare = other === d ? null : id; render(); } }, icon('compare'), `Comparar con ${d.title}`));
    }
    const t = doc.transcription ?? {}, text = h('div.v-text');
    const both = t.original && t.es;
    const show = () => text.replaceChildren(...rich(t[both ? language : t.es ? 'es' : 'original'], app));
    const people = (doc.people ?? []).map((id) => app.ix.people.get(id)).filter(Boolean);
    show();
    const head = h('header', h('h3', 'Texto'), both && segmented([['es', 'Español actual'], ['original', 'Original']], language, function pick(v) { language = v; show(); head.lastChild.replaceWith(segmented([['es', 'Español actual'], ['original', 'Original']], v, pick, 'Versión del texto')); }, 'Versión del texto'));
    return h('aside.v-info', { 'aria-label': 'Detalles del documento' },
      h('span.muted', [DOC_TYPES[doc.type] ?? 'Documento', formatDate(doc.date), easyName(app.ix.places.get(doc.place)?.name)].filter(Boolean).join(' · ')),
      h('h2', doc.title), rich(doc.summary, app), spots,
      people.length > 0 && [h('hr'), h('header', h('h3', 'Quién aparece')), people.map((p) => h('button.row', { type: 'button', onclick: () => { app.openDoc(null, null, { p: p.id }); } }, avatar(p), h('span', h('strong', fullName(p)), h('small', [app.kin(p.id), lifespan(p)].filter(Boolean).join(' · ')))))],
      (t.original || t.es) && [h('hr'), head, t.note && h('p.muted', t.note), text],
      h('hr'), h('header', h('h3', 'Procedencia')), h('p', [doc.archive, doc.ref].filter(Boolean).join(', ') || 'Sin indicar'), doc.accessed && h('p.muted', `Consultado el ${formatDate(doc.accessed, { long: true })}`),
      app.canEdit && h('button.ghost', { type: 'button', style: { background: '#2a2e27' }, onclick: () => app.editDoc(doc) }, icon('edit'), 'Editar documento'));
  }

  addEventListener('keydown', (e) => {
    if (!isOpen() || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); app.openDoc(null); }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (list.length < 2 || compare) return;
    e.preventDefault();
    const at = list.indexOf(current);
    page = 0;
    app.openDoc(list[(at + (e.key === 'ArrowLeft' ? -1 : 1) + list.length) % list.length], list);
  }, true);

  return {
    isOpen, refresh: () => isOpen() && render(),
    open(id, ids) {
      if (!app.ix.documents.has(id)) return this.close();
      if (id !== current) { compare = null; page = 0; }
      current = id;
      list = ids?.includes(id) ? ids : list.includes(id) && isOpen() ? list : [...app.ix.documents.values()].sort((a, b) => dateOrder(a.date) - dateOrder(b.date)).map((d) => d.id);
      if (!isOpen()) before = document.activeElement;
      host.classList.add('open');
      host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true'); host.setAttribute('aria-label', 'Documento');
      render();
      if (!host.contains(document.activeElement)) host.querySelector('.v-top button:last-child')?.focus({ preventScroll: true });
    },
    close() { if (!isOpen()) return; host.classList.remove('open'); stages.forEach((s) => s.destroy()); stages = []; current = null; before?.isConnected && before.focus({ preventScroll: true }); },
  };
}
