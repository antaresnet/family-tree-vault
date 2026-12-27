// «Todos»: cada persona es un punto y los mismos puntos se recolocan en círculo, árbol, vidas o mapa.
import { buildSlots, easyName, fullName, linesTo } from '../lib/model.js';
import { lifespan } from '../lib/dates.js';
import { familyTrees, treeLayout, circleLayout, livesOf, lifeRows, linksOf, lastPlace } from '../lib/layouts.js';
import { pointOf } from '../lib/gazetteer.js';
import { h, icon, pill, plural, reducedMotion, segmented } from '../ui.js';
import { loadWorld, mercX, mercY } from './places.js';

// Los mismos cuatro tonos del abanico, más intensos para puntos pequeños. Comprobados para daltonismo.
const BRANCH = ['184 134 11', '31 122 69', '61 134 214', '194 65 124'], HOME = '38 42 35', SOFT = '93 98 89';
const SHAPES = [['circle', 'Círculo'], ['tree', 'Árbol'], ['lives', 'Vidas'], ['map', 'Mapa']];
const css = getComputedStyle(document.documentElement), SANS = css.getPropertyValue('--sans');
const NODE = ['x', 'y', 'len', 'r', 'ox', 'oy', 'a'], STYLE = ['circle', 'tree', 'lives', 'map'];
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const first = (s) => easyName(String(s ?? '').trim().split(/\s+/)[0] ?? '');

export function mount(host, app) {
  const s = app.settings, year = new Date().getFullYear();
  s.shape = SHAPES.some(([k]) => k === s.shape) ? s.shape : 'circle';
  const canvas = h('canvas.tree', { tabindex: 0, role: 'application', 'aria-label': 'Todas las personas de la familia. Con las flechas pasas de una a otra y con Intro abres su ficha.' });
  const tip = h('div.tip', { hidden: true }), ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, frame = 0, morph = 0, clock = 0, names = 1;
  let rings = { n: 0 }, nodes = [], byId = new Map(), links = [], lives = new Map(), family, axis = [], towns = [], lost = null, world = null;
  let now = null, only = null, hover = null, cursor = null, path = new Set(), span = [year - 100, year];
  let cam = { x: 0, y: 0, k: 1 }, style = { circle: 1, tree: 0, lives: 0, map: 0 };

  /* ---------- tarjeta con la cifra, el tiempo y las ramas ---------- */
  const count = h('strong.crowd-n'), title = h('h2'), note = h('p'), hist = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), hill = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  hist.setAttribute('viewBox', '0 0 100 20'); hist.setAttribute('preserveAspectRatio', 'none'); hist.setAttribute('aria-hidden', 'true'); hist.append(hill);
  const range = h('input', { type: 'range', 'aria-label': 'Año hasta el que se muestra la familia', oninput: () => { stop(); setYear(+range.value >= +range.max ? null : +range.value); } });
  const play = h('button.crowd-play', { type: 'button', onclick: () => (clock ? stop() : start()) });
  const branches = h('div.crowd-branches', { role: 'group', 'aria-label': 'Resaltar una rama' });
  const card = h('section.crowd', { 'aria-label': 'Resumen' }, h('div.crowd-head', count, h('div', title, note)), h('div.crowd-time', play, h('div.crowd-track', hist, range)),
    h('div.crowd-foot', branches, h('button.round', { type: 'button', 'aria-label': 'Volver al abanico', title: 'Volver al abanico', onclick: () => app.set({ chart: 'fan' }) }, icon('close'))));
  host.append(h('button.skip', { type: 'button', onclick: () => app.set({ chart: 'list' }) }, 'Ver la familia como lista'), canvas, card, tip);

  function describe() {
    const total = ix().people.size, shown = now == null ? total : nodes.filter((n) => lives.get(n.id)?.from <= now).length, me = first(ix().people.get(app.root)?.given);
    const guessed = [...lives.values()].filter((l) => l.guessFrom || l.guessTo).length, timeless = total - lives.size, away = nodes.filter((n) => !n.town).length;
    count.textContent = shown.toLocaleString('es');
    const people = shown === 1 ? 'persona' : 'personas';
    title.textContent = now != null ? `${people} ${shown === 1 ? 'había' : 'habían'} nacido en ${now}` : { circle: `${people}, con ${me} en el centro`, tree: `${people}, por generaciones`, lives: `${people}, y cada línea es una vida`, map: `${people}, en su último lugar conocido` }[s.shape];
    note.textContent = { circle: 'Cada anillo es un grado de parentesco. Toca un punto para ver quién es.', tree: 'Los mayores arriba, los más jóvenes abajo. Toca un punto para ver quién es.',
      lives: [guessed ? `Las líneas claras (${guessed}) son años calculados, porque nadie los ha escrito.` : 'Todas las fechas están escritas en alguna parte.', timeless && `${plural(timeless, 'persona no sale', 'personas no salen')}: ningún pariente cercano tiene fecha.`].filter(Boolean).join(' '),
      map: away ? `Los arcos unen a padres e hijos. De ${plural(away, 'persona', 'personas')} no sabemos el lugar.` : 'Los arcos unen a padres e hijos. Acércate y los pueblos se separan.' }[s.shape];
    range.setAttribute('aria-valuetext', now == null ? `Hoy: ${total} personas` : `${now}: ${shown} personas`);
    range.value = now ?? range.max;
    range.style.setProperty('--done', `${((+range.value - range.min) / (range.max - range.min)) * 100}%`);
  }
  function setYear(y) { now = y; describe(); paint(); }
  function stop() { cancelAnimationFrame(clock); clock = 0; play.replaceChildren(icon('play')); play.setAttribute('aria-label', 'Ver crecer la familia'); play.title = 'Ver crecer la familia'; }
  function start() {
    const [a, b] = span, from = now ?? a, began = performance.now(), time = 9000 * Math.max(0.15, (b - from) / (b - a));
    play.replaceChildren(icon('pause')); play.setAttribute('aria-label', 'Pausar'); play.title = 'Pausar';
    const tick = (t) => { const p = (t - began) / time; if (p >= 1) { stop(); setYear(null); return; } const y = Math.floor(lerp(from, b, Math.max(0, p))); if (y !== now) setYear(y); clock = requestAnimationFrame(tick); };
    clock = requestAnimationFrame(tick);
  }

  /* ---------- colocación ---------- */
  const ix = () => app.ix;
  const free = () => (app.panelOpen() && W > 900 ? W - 600 : W);
  const box = () => {
    // Arriba quedan los botones y abajo la tarjeta; con el teléfono tumbado los dos ocupan una sola fila.
    const wide = free(), top = W > 900 ? 92 : H < 480 ? 74 : 122, h = Math.max(140, card.offsetTop - top - (W > 900 ? 26 : H < 480 ? 14 : 28));
    return { w: Math.max(160, wide - (W > 900 ? 120 : 44)), h, cx: wide / 2, cy: top + h / 2 };
  };
  const branchOf = (id) => family.nodes.get(id)?.branch ?? null;
  const ringOf = (id) => family.nodes.get(id)?.ring ?? 9;

  function arrange(shape) {
    const { w, h: tall } = box(), n = nodes.length, out = new Map(), dot = Math.max(1.5, Math.min(7, Math.sqrt((w * tall) / n) * 0.11));
    const size = (id) => dot * (ringOf(id) === 0 ? 1.5 : ringOf(id) === 1 ? 1.25 : 1);
    axis = []; towns = []; lost = null;
    for (const node of nodes) node.town = null;
    if (shape !== 'circle') rings = { ...rings, n: style.circle > 0.02 ? rings.n : 0 };
    if (shape === 'circle' || shape === 'tree') {
      const spots = shape === 'circle' ? circleLayout(family) : treeLayout(family), xs = [...spots.values()].map((p) => p.x), ys = [...spots.values()].map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      let kx = Math.min(150, (w - 40) / Math.max(1, x1 - x0)), ky = Math.min(150, (tall - 46) / Math.max(1, y1 - y0));
      if (shape === 'circle') { kx = ky = Math.min(130, kx, ky); rings = { n: Math.max(...[...spots.values()].map((p) => p.ring)), k: kx, x: (-(x0 + x1) / 2) * kx, y: (-(y0 + y1) / 2) * ky - 8 }; }
      for (const [id, p] of spots) out.set(id, { x: (p.x - (x0 + x1) / 2) * kx, y: (p.y - (y0 + y1) / 2) * ky - 8, len: 0, r: Math.min(size(id), Math.max(1.5, kx * 0.42)), ox: 0, oy: 0, a: 1 });
    } else if (shape === 'lives' || shape === 'births') {
      const rows = shape === 'lives' ? lifeRows(family.nodes, lives) : [...lives.keys()].sort((a, b) => lives.get(a).from - lives.get(b).from);
      const labels = W > 900 ? 190 : 104, [a, b] = span, kx = (w - labels) / Math.max(1, b - a), row = Math.min(32, tall / Math.max(1, rows.length)), top = (-row * (rows.length - 1)) / 2, X = (y) => (y - a) * kx - w / 2;
      rows.forEach((id, i) => { const l = lives.get(id); out.set(id, { x: X(l.from), y: top + i * row, len: Math.max(0, l.to - l.from) * kx, r: Math.max(0.8, Math.min(3.2, row * 0.34)), ox: 0, oy: 0, a: l.guessFrom || l.guessTo ? 0.42 : 1 }); });
      const step = [10, 20, 25, 50, 100, 200].find((v) => v * kx > 54) ?? 500;
      for (let y = Math.ceil(a / step) * step; y <= b; y += step) axis.push({ x: X(y), text: y });
      axis.top = top - 14; axis.low = -top + 14; axis.at = X; axis.k = kx;
    } else {
      const spots = new Map();
      for (const node of nodes) {
        const place = ix().places.get(lastPlace(ix().people.get(node.id))), at = pointOf(place);
        if (!at) continue;
        node.town = place.id;
        if (!spots.has(place.id)) spots.set(place.id, { place, x: mercX(at.lon), y: mercY(at.lat), ids: [] });
        spots.get(place.id).ids.push(node.id);
      }
      const list = [...spots.values()], xs = list.map((p) => p.x), ys = list.map((p) => p.y), mx = list.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0.3, my = list.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0.47;
      const missing = nodes.filter((x) => !x.town).map((x) => x.id), base = missing.length ? 74 : 0, r = Math.max(1.6, Math.min(5.5, dot)), gap = r * 2 + 1.2;
      const k = Math.min(40000, (w * 0.76) / Math.max(0.004, Math.max(...xs, mx) - Math.min(...xs, mx)), ((tall - base) * 0.66) / Math.max(0.004, Math.max(...ys, my) - Math.min(...ys, my)));
      for (const t of list) {
        const grid = disc(t.ids.length);
        t.sx = (t.x - mx) * k; t.sy = (t.y - my) * k - base / 2; t.reach = Math.max(...grid.map(([, gy]) => gy)) * gap + r;
        t.ids.sort((a, b) => (branchOf(a) ?? 9) - (branchOf(b) ?? 9)).forEach((id, i) => out.set(id, { x: t.sx, y: t.sy, len: 0, r, ox: grid[i][0] * gap, oy: grid[i][1] * gap, a: 1 }));
        towns.push(t);
      }
      towns.sort((a, b) => b.ids.length - a.ids.length);
      const perRow = Math.max(1, Math.floor((w * 0.8) / (gap + 3)));
      missing.forEach((id, i) => { const inRow = Math.min(perRow, missing.length - Math.floor(i / perRow) * perRow); out.set(id, { x: ((i % perRow) - (inRow - 1) / 2) * (gap + 3), y: tall / 2 - 34 + Math.floor(i / perRow) * (gap + 3), len: 0, r, ox: 0, oy: 0, a: 0.45 }); });
      if (missing.length) lost = { x: 0, y: tall / 2 - 12 + Math.floor((missing.length - 1) / perRow) * (gap + 3), text: 'Sin lugar conocido todavía' };
      world = { k, mx, my, dy: -base / 2 };
    }
    for (const node of nodes) if (!out.has(node.id)) out.set(node.id, { x: 0, y: tall / 2, len: 0, r: dot, ox: 0, oy: 0, a: 0 });
    return out;
  }
  // Disco de puntos en cuadrícula, del centro hacia fuera.
  function disc(n) {
    const side = Math.ceil(Math.sqrt(n / Math.PI)) + 1, cells = [];
    for (let x = -side; x <= side; x++) for (let y = -side; y <= side; y++) cells.push([x, y]);
    return cells.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || a[1] - b[1] || a[0] - b[0]).slice(0, n);
  }
  /** Punto de partida: las celdas del abanico, para que se vea que son las mismas personas. */
  function fromFan() {
    const { w, h: tall } = box(), slots = buildSlots(ix(), app.root, { placeholderGen: 0 }).filter((x) => x.id), step = Math.min(w / 2, tall * 0.8) / (Math.max(...slots.map((x) => x.gen)) + 1);
    for (const node of nodes) Object.assign(node, { x: 0, y: tall * 0.3, len: 0, r: 3, ox: 0, oy: 0, a: 0 });
    for (const c of slots) { const a = ((-195 + 210 * ((c.t0 + c.t1) / 2)) * Math.PI) / 180; Object.assign(byId.get(c.id), { x: Math.cos(a) * step * c.gen, y: tall * 0.3 + Math.sin(a) * step * c.gen, r: Math.max(3, step * 0.16), a: 1 }); }
  }

  /** Lleva cada punto a su nuevo sitio pasando por los pasos indicados. Se puede interrumpir en cualquier momento. */
  function travel(steps) {
    cancelAnimationFrame(morph);
    for (const n of nodes) { n.x = (n.x - cam.x) * cam.k; n.y = (n.y - cam.y) * cam.k; n.len *= cam.k; }
    cam = { x: 0, y: 0, k: 1 };
    const run = ([step, ...rest]) => {
      if (!step) { names = 0; const t0 = performance.now(), show = (t) => { names = Math.min(1, (t - t0) / 180); paint(); if (names < 1) morph = requestAnimationFrame(show); }; morph = requestAnimationFrame(show); return; }
      const goal = arrange(step.shape), was = nodes.map((n) => NODE.map((k) => n[k])), look = { ...style }, end = step.shape === 'births' ? 'lives' : step.shape, t0 = performance.now();
      const set = (e) => { nodes.forEach((n, i) => { const g = goal.get(n.id); NODE.forEach((k, j) => { n[k] = lerp(was[i][j], g[k], e); }); }); for (const k of STYLE) style[k] = lerp(look[k], k === end ? 1 : 0, e); };
      if (reducedMotion() || !step.ms) { set(1); run(rest); return; }
      names = 0;
      const tick = (t) => { const p = Math.min(1, (t - t0) / step.ms); set(smooth(p)); draw(); if (p < 1) morph = requestAnimationFrame(tick); else run(rest); };
      morph = requestAnimationFrame(tick);
    };
    run(steps);
  }
  function reshape(shape, ms = 760) {
    const coming = shape === 'lives' && s.shape !== 'lives';
    s.shape = shape;
    travel(coming ? [{ shape: 'births', ms: 620 }, { shape, ms: 520 }] : [{ shape, ms }]);
    describe();
    if (shape === 'map') loadWorld().then((g) => { map = g; paint(); });
    centre();
  }
  let map = null;

  /* ---------- dibujo ---------- */
  const sx = (n) => (n.x - cam.x) * cam.k + box0.cx + n.ox * spread(), sy = (n) => (n.y - cam.y) * cam.k + box0.cy + n.oy * spread();
  const spread = () => Math.min(2.4, Math.max(1, Math.sqrt(cam.k)));
  let box0 = { cx: 0, cy: 0 };
  const tone = (id) => BRANCH[branchOf(id)] ?? HOME;
  function strength(n) {
    let a = n.a;
    if (now != null) { const l = lives.get(n.id); a *= l ? Math.max(0, Math.min(1, (now - l.from + 1) / Math.max(1, (span[1] - span[0]) * 0.012))) : 0; }
    if (only != null && branchOf(n.id) !== only) a *= 0.14;
    if (path.size && !path.has(n.id)) a *= 0.3;
    return a;
  }
  function draw() {
    frame = 0;
    const b = box(); box0 = { cx: b.cx, cy: b.cy };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const X = (x) => (x - cam.x) * cam.k + b.cx, Y = (y) => (y - cam.y) * cam.k + b.cy, grow = spread();
    if (map && style.map > 0.02 && world) {
      const k = world.k * cam.k;
      ctx.save(); ctx.globalAlpha = style.map; ctx.transform(k, 0, 0, k, X(-world.mx * world.k), Y(-world.my * world.k + world.dy));
      ctx.fillStyle = '#e9ebdf'; ctx.fill(map.land, 'evenodd'); ctx.lineWidth = 1 / k; ctx.strokeStyle = '#f7f7f2'; ctx.stroke(map.borders);
      ctx.restore();
    }
    if (axis.length && style.lives > 0.02) {
      ctx.globalAlpha = style.lives; ctx.lineWidth = 1; ctx.strokeStyle = '#e3e3da'; ctx.fillStyle = `rgb(${SOFT})`; ctx.font = `12px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const low = Math.min(Y(axis.low), b.cy + b.h / 2 + 2);
      for (const t of axis) { ctx.beginPath(); ctx.moveTo(X(t.x), Y(axis.top)); ctx.lineTo(X(t.x), low); ctx.stroke(); ctx.fillText(t.text, X(t.x), low + 4); }
      if (now != null) { ctx.strokeStyle = `rgb(${HOME})`; ctx.beginPath(); ctx.moveTo(X(axis.at(now)), Y(axis.top)); ctx.lineTo(X(axis.at(now)), low); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (style.circle > 0.02 && rings.n) {
      ctx.lineWidth = 1; ctx.strokeStyle = `rgb(228 229 219 / ${style.circle})`;
      for (let i = 1; i <= rings.n; i++) { ctx.beginPath(); ctx.arc(X(rings.x), Y(rings.y), rings.k * i * cam.k, 0, 7); ctx.stroke(); }
    }
    // Líneas entre padres e hijos: se curvan de una forma en el árbol y de otra en el mapa. La de una pareja salta por encima de las que haya en medio.
    const pale = nodes.length > 300 ? 0.2 : 0.42;
    for (const l of links) {
      const c = byId.get(l.b), couple = l.kind === 'partner', other = l.a2 && byId.get(l.a2);
      let p = byId.get(l.a);
      if (other && style.map > 0.5 && !p.town) p = other;
      let a = Math.min(strength(p) / (p.a || 1), strength(c) / (c.a || 1)) * Math.min(1, p.a * 2, c.a * 2) * (p.town && c.town ? 1 : 1 - style.map) * (couple ? 0.8 * (style.circle + style.tree) : pale * (1 - style.lives * 0.55));
      if (a < 0.01) continue;
      const hot = path.size && path.has(l.b) && (path.has(l.a) || path.has(l.a2)), joint = other ? 0.5 * (style.circle + style.tree) : 0, x1 = lerp(joint ? lerp(sx(p), sx(other), joint) : sx(p), sx(c), style.lives), y1 = joint ? lerp(sy(p), sy(other), joint) : sy(p), x2 = sx(c), y2 = sy(c), dx = x2 - x1, dy = y2 - y1;
      if (hot) a = Math.max(a, 0.9);
      const mid = y1 + dy / 2 - (l.over ? (Math.abs(dx) * 0.22 * l.over) / (l.over + 1) : 0), bend = style.map, c1x = lerp(x1 + dx / 3, x1, style.tree) + dy * 0.1 * bend, c1y = lerp(y1 + dy / 3, mid, style.tree) - Math.abs(dx) * 0.2 * bend, c2x = lerp(x1 + (dx * 2) / 3, x2, style.tree) + dy * 0.1 * bend, c2y = lerp(y1 + (dy * 2) / 3, mid, style.tree) - Math.abs(dx) * 0.2 * bend;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x2, y2);
      ctx.strokeStyle = `rgb(${couple ? '160 164 152' : tone(l.a)} / ${a})`; ctx.lineWidth = hot ? 2 : 1; ctx.stroke();
    }
    ctx.lineCap = 'round';
    for (const n of nodes) {
      const a = strength(n);
      if (a < 0.01) continue;
      const x = sx(n), y = sy(n), r = n.r * (style.lives > 0.5 ? Math.min(2, Math.max(1, cam.k ** 0.6)) : grow), life = lives.get(n.id);
      let len = n.len * cam.k;
      if (now != null && life && style.lives > 0.9) len = Math.min(len, Math.max(0, now - life.from) * axis.k * cam.k);
      if (x + len < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      ctx.fillStyle = ctx.strokeStyle = `rgb(${tone(n.id)} / ${a})`;
      if (len > 1) { ctx.lineWidth = r * 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke(); } else { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
      if (n.id === hover || n.id === cursor || n.id === app.route.params.p) { ctx.lineWidth = 2; ctx.strokeStyle = `rgb(${HOME})`; ctx.beginPath(); ctx.roundRect(x - r - 3.5, y - r - 3.5, len + 2 * r + 7, 2 * r + 7, r + 3.5); ctx.stroke(); }
    }
    if (names > 0) label(X, Y, b);
  }
  /** Nombres por orden de cercanía; el que no cabe sin tapar a otro no se escribe (al pasar por encima o tocar sí se ve). */
  function label(X, Y, b) {
    // Los puntos se apuntan en una cuadrícula de 6 px: así comprobar un nombre cuesta lo mismo con 20 personas que con 2.000.
    const taken = [], full = new Set(), cell = (x, y) => Math.floor(x / 6) * 8192 + Math.floor(y / 6);
    for (const n of nodes) { if (strength(n) < 0.05) continue; const y = sy(n), x = sx(n), end = Math.min(W, x + n.len * cam.k + n.r * 0.6); for (let at = Math.max(0, x - n.r * 0.6); at <= end; at += 5) { full.add(cell(at, y - n.r * 0.6)); full.add(cell(at, y + n.r * 0.6)); } }
    const over = (r) => { for (let x = r[0]; x < r[2] + 6; x += 6) for (let y = r[1] + 2; y < r[3]; y += 6) if (full.has(cell(Math.min(x, r[2]), y))) return true; return false; };
    const clash = (r) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
    const fits = (r, close) => r[0] > 4 && r[2] < free() - 4 && r[1] > 60 && r[3] < card.offsetTop - 2 && !clash(r) && (close || !over(r));
    const write = (text, x, y, font, ink) => { ctx.font = font; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgb(247 247 242 / .92)'; ctx.strokeText(text, x, y); ctx.fillStyle = ink; ctx.fillText(text, x, y); };
    ctx.textBaseline = 'middle';
    if (s.shape === 'map') {
      ctx.textAlign = 'center';
      for (const t of towns) {
        if (!t.ids.some((id) => strength(byId.get(id)) > 0.3)) continue;
        const x = X(t.sx), y = Y(t.sy) + t.reach * spread() + 11, text = easyName(t.place.name);
        ctx.font = `600 12.5px ${SANS}`;
        const half = ctx.measureText(text).width / 2, r = [x - half, y - 8, x + half, y + 8];
        if (!fits(r, true)) continue;
        taken.push(r); ctx.globalAlpha = names; write(text, x, y, `600 12.5px ${SANS}`, `rgb(${HOME})`);
      }
      if (lost && now == null) { ctx.globalAlpha = names; write(lost.text, X(lost.x), Y(lost.y), `12.5px ${SANS}`, `rgb(${SOFT})`); }
      ctx.globalAlpha = 1;
      return;
    }
    let tries = 0;
    for (const n of order) {
      if (strength(n) < 0.29 || (path.size && !path.has(n.id))) continue;
      if (tries++ > 500) break;
      const p = ix().people.get(n.id), root = n.id === app.root, size = root ? 15 : 12.5, x = sx(n), y = sy(n);
      if (x < -50 || y < 0 || x > W + 50 || y > H) continue;
      if (s.shape === 'lives') {
        const font = `${root ? 700 : 500} 12.5px ${SANS}`, at = x + n.len * cam.k + n.r + 7;
        ctx.font = font;
        const text = [fullName(p), `${first(p.given)} ${easyName(p.surname)}`.trim(), `${first(p.given)} ${first(p.surname)}`.trim(), first(p.given)].find((t, i) => i === 3 || at + ctx.measureText(t).width < free() - 8), wide = ctx.measureText(text).width, r = [at, y - 7, at + wide, y + 7];
        if (r[2] > free() || r[3] > card.offsetTop + 4 || clash([r[0], r[1] + 1, r[2], r[3] - 1]) || (!root && over(r))) continue;
        taken.push(r); ctx.textAlign = 'left'; ctx.globalAlpha = names; write(text, at, y, font, `rgb(${HOME})`);
        continue;
      }
      const a = first(p.given) || 'Sin nombre', c = first(p.surname), bold = `600 ${size}px ${SANS}`, thin = `${size - 1.5}px ${SANS}`;
      ctx.font = bold; let half = ctx.measureText(a).width / 2; ctx.font = thin; half = Math.max(half, ctx.measureText(c).width / 2);
      const high = size + (c ? size : 0) + 2, spots = [n.r + 5, -(n.r + 5 + high)].map((dy) => [x - half - 2, y + dy, x + half + 2, y + dy + high]), r = spots.find((q) => fits(q)) ?? (ringOf(n.id) < 2 ? spots.find((q) => fits(q, true)) : null);
      if (!r) continue;
      taken.push(r); ctx.textAlign = 'center'; ctx.globalAlpha = names;
      write(a, x, r[1] + size / 2 + 1, bold, `rgb(${HOME})`);
      if (c) write(c, x, r[1] + size * 1.5 + 1, thin, `rgb(${SOFT})`);
    }
    ctx.globalAlpha = 1;
  }
  let order = [];
  const paint = () => { frame ||= requestAnimationFrame(draw); };

  /* ---------- manejo ---------- */
  function zoomAt(px, py, f) {
    if (style[s.shape] < 0.999) return;
    const k = Math.min(60, Math.max(0.6, cam.k * f)), x = (px - box0.cx) / cam.k + cam.x, y = (py - box0.cy) / cam.k + cam.y;
    cam = { k, x: x - (px - box0.cx) / k, y: y - (py - box0.cy) / k };
    paint();
  }
  function nearest(px, py, reach = 16) {
    let best = null, near = reach;
    for (const n of nodes) {
      if (strength(n) < 0.04) continue;
      const x = sx(n), d = Math.hypot(px - Math.max(x, Math.min(px, x + n.len * cam.k)), py - sy(n)) - n.r;
      if (d < near) { near = d; best = n; }
    }
    return best;
  }
  function showTip(n, x, y) {
    tip.hidden = !n;
    if (!n) return;
    const p = ix().people.get(n.id), l = lives.get(n.id), when = lifespan(p) || (s.shape === 'lives' && l ? `calculado: hacia ${l.from}` : '');
    tip.replaceChildren(fullName(p), h('small', [app.kin(n.id), when].filter(Boolean).join(' · ')));
    tip.style.transform = `translate(${Math.max(120, Math.min(innerWidth - 120, x))}px, ${y - 16}px) translate(-50%, -100%)`;
  }
  const touches = new Map();
  let moved = 0, pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.offsetX, e.offsetY]); if (touches.size === 1) moved = 0; pinch = 0; });
  canvas.addEventListener('pointermove', (e) => {
    const last = touches.get(e.pointerId);
    if (!last) { const n = nearest(e.offsetX, e.offsetY); if (n?.id !== hover) { hover = n?.id ?? null; canvas.classList.toggle('over', !!n); paint(); } showTip(n, e.clientX, e.clientY); return; }
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; moved = 99; return; }
    moved += Math.abs(e.offsetX - last[0]) + Math.abs(e.offsetY - last[1]);
    if (moved < 5 || touches.size > 2) return;
    tip.hidden = true; canvas.classList.add('drag');
    cam = { ...cam, x: cam.x - (e.offsetX - last[0]) / cam.k, y: cam.y - (e.offsetY - last[1]) / cam.k };
    paint();
  });
  const release = (e) => {
    if (!touches.delete(e.pointerId)) return;
    canvas.classList.remove('drag');
    if (e.type === 'pointerup' && moved < 5) { const n = nearest(e.offsetX, e.offsetY, e.pointerType === 'touch' ? 26 : 16); if (n) { tip.hidden = true; app.openPerson(n.id); } else if (app.panelOpen()) app.openPerson(null); }
  };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; paint(); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); tip.hidden = true; zoomAt(e.offsetX, e.offsetY, Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode === 1 ? 30 : 1))) * (e.ctrlKey ? 0.01 : 0.0022))); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '-') return zoomAt(box0.cx, box0.cy, e.key === '+' ? 1.4 : 1 / 1.4);
    if (e.key === 'Enter') return void (cursor && app.openPerson(cursor));
    const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!dir) return;
    e.preventDefault();
    const at = byId.get(cursor ?? app.route.params.p ?? app.root);
    let best = null, score = Infinity;
    for (const n of nodes) {
      const dx = sx(n) - sx(at), dy = sy(n) - sy(at), ahead = dx * dir[0] + dy * dir[1];
      if (n === at || ahead < 1 || strength(n) < 0.04) continue;
      const v = ahead + 2.2 * Math.abs(dx * dir[1] + dy * dir[0]);
      if (v < score) { score = v; best = n; }
    }
    if (!best) return;
    cursor = best.id; paint();
    const box = canvas.getBoundingClientRect();
    showTip(best, box.left + sx(best), box.top + sy(best));
    app.announce([fullName(ix().people.get(cursor)), app.kin(cursor), lifespan(ix().people.get(cursor))].filter(Boolean).join(', '));
  });
  canvas.addEventListener('blur', () => { cursor = null; tip.hidden = true; paint(); });

  /* ---------- montaje ---------- */
  function centre() { app.setCentre(segmented(SHAPES, s.shape, (v) => { reshape(v); app.remember(); }, 'Forma del dibujo')); }
  function choose() {
    const id = app.route.params.p;
    path = new Set(id && id !== app.root ? [id, ...linesTo(ix(), app.root, id).flat()] : []);
    if (path.size === 1) path = new Set();
  }
  function gather() {
    const old = byId;
    family = familyTrees(ix(), app.root); lives = livesOf(ix(), year); links = linksOf(ix(), family);
    nodes = [...ix().people.keys()].map((id) => old.get(id) ?? { id, x: 0, y: 0, len: 0, r: 2, ox: 0, oy: 0, a: 0, town: null });
    byId = new Map(nodes.map((n) => [n.id, n]));
    order = [...nodes].sort((a, b) => ringOf(a.id) - ringOf(b.id));
    const births = [...lives.values()].map((l) => l.from), from = births.length ? Math.min(...births) : year - 100;
    span = [Math.floor((from - 2) / 10) * 10, year];
    range.min = span[0]; range.max = year + 1; range.step = 1;
    const bins = new Array(28).fill(0), smoothBins = [];
    for (const y of births) bins[Math.min(27, Math.floor(((y - span[0]) / (span[1] - span[0])) * 28))]++;
    for (let i = 0; i < 28; i++) smoothBins.push(((bins[i - 1] ?? 0) + 2 * bins[i] + (bins[i + 1] ?? 0)) / 4);
    const top = Math.max(1, ...smoothBins);
    hill.setAttribute('d', `M0 20 ${smoothBins.map((v, i) => `L${((i + 0.5) / 28) * 100} ${(20 - (v / top) * 18).toFixed(2)}`).join(' ')} L100 20Z`);
    const heads = [0, 1, 2, 3].map((b) => [...family.nodes].find(([, n]) => n.gen === 2 && n.branch === b)).filter(Boolean);
    branches.replaceChildren(...heads.map(([id, n]) => { const p = ix().people.get(id); return h('button.chip', { type: 'button', 'aria-pressed': String(only === n.branch), title: `Rama de ${fullName(p)}`, onclick: (e) => { only = only === n.branch ? null : n.branch; for (const b of branches.children) b.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', String(only != null)); paint(); } }, h('i', { style: { background: `rgb(${BRANCH[n.branch]})` } }), `${first(p.given)} ${first(p.surname)}`.trim()); }));
  }
  app.setTools(
    pill(h('button.square', { type: 'button', 'aria-label': 'Alejar', onclick: () => zoomAt(box0.cx, box0.cy, 1 / 1.6) }, icon('minus')), h('button.square', { type: 'button', 'aria-label': 'Acercar', onclick: () => zoomAt(box0.cx, box0.cy, 1.6) }, icon('plus'))),
    h('button.round', { type: 'button', 'aria-label': 'Ver a todos', title: 'Ver a todos', onclick: () => travel([{ shape: s.shape, ms: 420 }]) }, icon('expand')));
  host.classList.add('crowded');
  stop();
  const watcher = new ResizeObserver(() => {
    const fresh = !W;
    W = host.clientWidth; H = host.clientHeight; dpr = Math.min(3, devicePixelRatio || 1); canvas.width = W * dpr; canvas.height = H * dpr;
    if (!fresh) return travel([{ shape: s.shape, ms: 0 }]);
    gather(); choose(); describe(); fromFan(); style = { circle: 1, tree: 0, lives: 0, map: 0 };
    reshape(s.shape, 900);
    if (app.growing) { app.growing = false; start(); }
  });
  watcher.observe(host);
  return {
    refresh: () => { gather(); choose(); describe(); travel([{ shape: s.shape, ms: 500 }]); },
    route: () => { choose(); travel([{ shape: s.shape, ms: 420 }]); },
    show: () => { choose(); return true; },
    destroy: () => { host.classList.remove('crowded'); watcher.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(morph); cancelAnimationFrame(clock); },
  };
}
