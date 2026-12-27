// Piezas de interfaz sin dependencias. Todo texto entra como nodo de texto: los datos nunca se interpretan como HTML.
export function h(spec, props, ...children) {
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { children.unshift(props); props = null; }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'style' && typeof value === 'object') for (const [k, v] of Object.entries(value)) k.startsWith('--') ? el.style.setProperty(k, v) : (el.style[k] = v);
    else if (key === 'value' || key === 'checked' || key === 'hidden' || key === 'disabled') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6 6 18', down: 'm7 10 5 5 5-5', left: 'm14 6-6 6 6 6', right: 'm10 6 6 6-6 6',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', layers: 'm12 4 8 4-8 4-8-4 8-4ZM4 12l8 4 8-4M4 16l8 4 8-4', fan: 'M3 17a9 9 0 0 1 18 0M8 17a4 4 0 0 1 8 0M12 8v5M5 11l4 3M19 11l-4 3', edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4',
  tree: 'M12 20v-7M6 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 9v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V9', more: 'M6 12h.01M12 12h.01M18 12h.01', camera: 'M4 8h3l2-3h6l2 3h3v11H4V8ZM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  path: 'M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM8 6h7a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h7', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5M12 8h.01', out: 'M8 16 17 7M9 7h8v8', target: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 2v4M12 18v4M2 12h4M18 12h4',
  play: 'M8 5v14l11-7L8 5Z', pause: 'M8 5v14M16 5v14', people: 'M9 5a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 9 5ZM3 19c.6-3.3 2.9-5 6-5s5.400 1.700 6 5M16 5.400a3 3 0 0 1 0 5.600M17.500 14.300c2 .6 3.200 2.200 3.500 4.700', inbox: 'M4 13l3-8h10l3 8v6H4v-6ZM4 13h5l1 2.500h4L15 13h5', heart: 'M12 20S4 15 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15 12 20 12 20Z', spark: 'M12 4l1.800 6.200L20 12l-6.200 1.800L12 20l-1.800-6.200L4 12l6.200-1.800L12 4Z', speak: 'M4 5h16v11H11l-5 4v-4H4V5Z',
  compare: 'M4 5h6v14H4zM14 5h6v14h-6z', download: 'M12 4v11M7 11l5 5 5-5M5 20h14', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', check: 'm5 12 5 5 9-10', warn: 'M12 4 2.5 20h19L12 4ZM12 10v5M12 17.5h.01', doc: 'M6 3h8l4 4v14H6zM14 3v4h4', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', shield: 'M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6l7-3ZM9 12l2 2 4-4', undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 20c1-4 4-6 8-6s7 2 8 6', pin: 'M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? 2.6 : 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export const iconButton = (name, label, onclick, cls = '') => h(`button.round${cls}`, { type: 'button', 'aria-label': label, title: label, onclick }, icon(name));

let closeMenu = null;
/** Al cambiar de pantalla no queda ningún menú abierto encima. */
export const closeMenus = () => closeMenu?.();
/** Menú anclado a un botón. items: { label, note, icon, checked, action } | 'line' */
export function menu(anchor, items) {
  const again = closeMenu?.anchor === anchor;
  closeMenu?.();
  if (again) return;
  const list = h('div.menu', { role: 'menu' }, items.filter(Boolean).map((it) => (it === 'line' ? h('hr') : h('button', { type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': it.checked === undefined ? null : String(it.checked), onclick: () => { close(); anchor.isConnected && anchor.focus({ preventScroll: true }); it.action(); } }, h('span.tick', it.checked ? icon('check') : it.icon ? icon(it.icon) : null), h('span', it.label, it.note && h('small', it.note))))));
  // Va dentro de la zona de la página a la que pertenece y se pinta en la capa superior, para que ningún recorte lo tape.
  const zone = list.showPopover ? anchor.closest('header, nav, main, aside, section[aria-label], dialog') : null;
  if (zone) list.setAttribute('popover', 'manual');
  (zone ?? document.body).append(list);
  if (zone) list.showPopover();
  const a = anchor.getBoundingClientRect(), b = list.getBoundingClientRect();
  const up = a.bottom + b.height + 12 > innerHeight && a.top > b.height;
  const left = Math.max(8, Math.min(innerWidth - b.width - 8, a.left + a.width / 2 > innerWidth / 2 ? a.right - b.width : a.left));
  Object.assign(list.style, { left: `${left}px`, top: `${up ? a.top - b.height - 8 : a.bottom + 8}px`, transformOrigin: `${a.left + a.width / 2 - left}px ${up ? '100%' : '0'}` });
  list.dataset.open = '';
  const buttons = [...list.querySelectorAll('button')];
  (buttons.find((x) => x.getAttribute('aria-checked') === 'true') ?? buttons[0])?.focus({ preventScroll: true });
  const outside = (e) => { if (!list.contains(e.target) && !anchor.contains(e.target)) close(); };
  const keys = (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); }
    else if (e.key === 'Tab') { close(); anchor.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); buttons.at(e.key === 'Home' ? 0 : -1)?.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); buttons.at((i + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length)?.focus(); }
  };
  function close() { list.remove(); anchor.setAttribute('aria-expanded', 'false'); removeEventListener('pointerdown', outside, true); list.removeEventListener('keydown', keys); closeMenu = null; }
  closeMenu = Object.assign(close, { anchor });
  anchor.setAttribute('aria-expanded', 'true');
  addEventListener('pointerdown', outside, true);
  list.addEventListener('keydown', keys);
}

let toastBox;
export function toast(message, { error = false } = {}) {
  toastBox ??= document.body.appendChild(h('div', { class: 'toasts', popover: 'manual', 'aria-live': 'polite' }));
  // Se vuelve a abrir para quedar por encima de la última ventana, que si no lo taparía.
  try { toastBox.hidePopover(); toastBox.showPopover(); } catch { /* navegador antiguo: se ve igual si no hay ventana abierta */ }
  const el = h(`div.toast${error ? '.bad' : ''}`, { role: error ? 'alert' : 'status' }, message);
  toastBox.append(el);
  setTimeout(() => { el.classList.add('gone'); setTimeout(() => el.remove(), 220); }, error ? 7000 : 2800);
}

/** Ventana modal nativa: el foco y Escape los gestiona el navegador. */
export function dialog(title, content, { wide = false, onclose } = {}) {
  const el = h(`dialog.modal${wide ? '.wide' : ''}`, { 'aria-label': title }, h('div.modal-head', h('h2', title), iconButton('close', 'Cerrar', () => el.close())), content);
  el.addEventListener('close', () => { el.remove(); onclose?.(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });
  let downOnBackdrop = false;
  el.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === el; });
  el.addEventListener('click', (e) => { if (e.target === el && downOnBackdrop) el.close(); });
  document.body.append(el);
  el.showModal();
  return el;
}

export const segmented = (options, current, pick, label) => h('div.segmented', { role: 'group', 'aria-label': label }, options.map(([value, text]) => h('button', { type: 'button', 'aria-pressed': String(value === current), onclick: () => pick(value) }, text)));

export const pill = (...children) => h('div.pill', ...children);
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const plural = (n, one, many) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;
export const safeUrl = (url) => (/^https?:\/\//i.test(url ?? '') ? url : null);
export const mediaUrl = (file) => `/media/${encodeURIComponent(file)}`;
export const isPdf = (file) => /\.pdf$/i.test(file ?? '');
export const newId = (kind) => `${kind}-${crypto.randomUUID().slice(0, 8)}`;

export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Texto con marcas mínimas: párrafos, > cita, **negrita**, *cursiva*, [texto](persona:id | doc:id | https://…),
 * [^id-documento] como nota al pie y [[palabra|por qué es dudosa]].
 */
export function rich(text, app, notes) {
  const TOKEN = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|\[\^([^\]\s]+)\]|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*/g;
  const inline = (s) => {
    const out = [];
    let at = 0;
    for (const m of s.matchAll(TOKEN)) {
      if (m.index > at) out.push(s.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) out.push(h('span.unsure', { tabindex: 0, title: m[2] || 'Lectura dudosa' }, m[1], h('span.sr', ` (${m[2] || 'lectura dudosa'})`)));
      else if (m[3]) {
        const doc = app.ix.documents.get(m[3]);
        let n = notes ? notes.indexOf(m[3]) + 1 : 1;
        if (notes && !n) n = notes.push(m[3]);
        out.push(h('button.footnote', { type: 'button', title: doc?.title ?? 'Documento no encontrado', 'aria-label': `Nota ${n}: ${doc?.title ?? 'documento no encontrado'}`, onclick: () => doc && app.openDoc(doc.id) }, n));
      } else if (m[4]) {
        const [, kind, id] = /^(persona|doc):(.+)$/.exec(m[5]) ?? [];
        if (kind) out.push(h('button.link', { type: 'button', onclick: () => (kind === 'persona' ? app.openPerson(id) : app.openDoc(id)) }, m[4]));
        else if (safeUrl(m[5])) out.push(h('a', { href: m[5], target: '_blank', rel: 'noopener noreferrer' }, m[4]));
        else out.push(m[4]);
      } else if (m[6]) out.push(h('strong', m[6]));
      else out.push(h('em', m[7]));
    }
    if (at < s.length) out.push(s.slice(at));
    return out;
  };
  return String(text ?? '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => (p.startsWith('>') ? h('blockquote', inline(p.replace(/^>\s?/gm, ''))) : h('p', p.split('\n').flatMap((line, i) => [i ? h('br') : null, ...inline(line)]))));
}
