// Mapa propio en canvas: no pide teselas a ningún servidor, así que nadie sabe qué lugares consultas.
import { eventsOf, fullName, parentLinks, easyName } from '../lib/model.js';
import { formatDate, lifespan, yearOf } from '../lib/dates.js';
import { pointOf } from '../lib/gazetteer.js';
import { h, icon, iconButton, menu, pill, plural, reducedMotion } from '../ui.js';
import { avatar } from './person.js';

export const mercX = (lon) => (lon + 180) / 360;
export const mercY = (lat) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

/**
 * Rusia, Fiyi y otros cruzan la línea de cambio de fecha: sus puntos saltan de 180 a -180 y dejarían rayas de lado a lado.
 * Se dibujan seguidos, aunque un trozo pase de 180. La Antártida da la vuelta entera: esa se deja como viene.
 */
export function unwrap(ring) {
  let shift = 0;
  const out = ring.map(([x, y], i) => { const jump = i ? x - ring[i - 1][0] : 0; if (jump > 180) shift -= 360; else if (jump < -180) shift += 360; return [x + shift, y]; });
  if (shift) return ring;
  const xs = out.map((p) => p[0]), middle = (Math.min(...xs) + Math.max(...xs)) / 2, back = Math.ceil(middle / 360 - 0.5) * 360; // justo en la línea: al lado derecho
  return back ? out.map(([x, y]) => [x - back, y]) : out;
}

let world;
/** Convierte un TopoJSON (Natural Earth) en trazados listos para dibujar. */
export function loadWorld() {
  world ??= fetch('vendor/world.json').then((r) => (r.ok ? r.json() : null)).then((topo) => {
    if (!topo) return null;
    const { scale: [kx, ky], translate: [tx, ty] } = topo.transform;
    const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * kx + tx, y * ky + ty]; }); });
    const land = new Path2D(), borders = new Path2D(), names = [];
    const line = (path, pts, start) => pts.forEach(([lon, lat], i) => (i || !start ? path.lineTo(mercX(lon), mercY(lat)) : path.moveTo(mercX(lon), mercY(lat))));
    const uses = new Map();
    for (const g of topo.objects.countries.geometries) {
      const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
      let best = null;
      for (const rings of polys) for (const ring of rings) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const a of ring) uses.set(a < 0 ? ~a : a, (uses.get(a < 0 ? ~a : a) ?? 0) + 1);
        const pts = unwrap(ring.flatMap((a) => (a < 0 ? [...arcs[~a]].reverse() : arcs[a])));
        for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        line(land, pts, true); land.closePath();
        const area = (x1 - x0) * (y1 - y0);
        if (!best || area > best.area) best = { area, x: mercX((x0 + x1) / 2), y: mercY((y0 + y1) / 2), w: (x1 - x0) / 360 };
      }
      if (best && g.properties?.name) names.push({ ...best, name: g.properties.name });
    }
    for (const [i, n] of uses) if (n > 1) line(borders, arcs[i], true);
    return { land, borders, names };
  }).catch(() => null);
  return world;
}

export function mount(host, app) {
  const canvas = h('canvas.map', { tabindex: 0, role: 'application', 'aria-label': 'Mapa de los lugares de la familia. Las flechas lo mueven; más y menos lo acercan o alejan. Para abrir un lugar, usa la lista que va delante.' }), index = h('nav.skip.places', { 'aria-label': 'Lugares del mapa' }), credit = h('div.credit'), zoomLabel = h('span.zoom'), periodLabel = h('span', 'Todos los años');
  host.append(index, canvas, credit);
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, geo = null, points = [], moves = [], clusters = [], hover = null, side = null, frame = 0, tween = 0, period = null, home = 1;
  const cam = { x: 0.35, y: 0.42, k: 1000 };
  const styles = getComputedStyle(document.documentElement), sans = styles.getPropertyValue('--sans');

  function gather() {
    const inPeriod = (d) => { if (!period) return true; const y = yearOf(d); return y != null && y >= period && y < period + 100; };
    const map = new Map();
    for (const e of eventsOf(app.ix)) {
      const p = app.ix.places.get(e.place), spot = pointOf(p);
      if (!spot || !inPeriod(e.date)) continue;
      if (!map.has(p.id)) map.set(p.id, { place: p, x: mercX(spot.lon), y: mercY(spot.lat), events: [], people: new Set() });
      const point = map.get(p.id);
      point.events.push(e);
      e.people.forEach((id) => point.people.add(id));
    }
    points = [...map.values()].sort((a, b) => b.events.length - a.events.length);
    const flows = new Map();
    for (const child of app.ix.people.values()) for (const link of parentLinks(app.ix, child)) {
      const a = map.get(app.ix.people.get(link?.id)?.birth?.place), b = map.get(child.birth?.place);
      if (!a || !b || a === b || !inPeriod(child.birth?.date)) continue;
      const key = `${a.place.id}>${b.place.id}`;
      if (!flows.has(key)) flows.set(key, { a, b, n: 0 });
      flows.get(key).n++;
    }
    moves = [...flows.values()];
  }
  const toScreen = (x, y) => [(x - cam.x) * cam.k + W / 2, (y - cam.y) * cam.k + H / 2];
  const radius = (n) => Math.min(24, 11 + Math.log2(n) * 1.5);
  function group() {
    clusters = [];
    for (const p of points) {
      const [x, y] = toScreen(p.x, p.y), r = radius(p.events.length);
      const near = clusters.find((c) => Math.hypot(c.sx - x, c.sy - y) < c.r + r * 0.5);
      if (near) { near.members.push(p); near.n += p.events.length; near.r = radius(near.n); } else clusters.push({ sx: x, sy: y, r, n: p.events.length, members: [p] });
    }
  }
  function draw() {
    frame = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = geo ? '#e3ebea' : '#f7f7f2';
    ctx.fillRect(0, 0, W, H);
    const [ox, oy] = toScreen(0, 0);
    if (geo) {
      ctx.save();
      ctx.transform(cam.k, 0, 0, cam.k, ox, oy);
      ctx.fillStyle = '#f9f9f4'; ctx.fill(geo.land, 'evenodd');
      ctx.lineWidth = 0.8 / cam.k; ctx.strokeStyle = '#c4d3d1'; ctx.stroke(geo.land);
      ctx.lineWidth = 0.9 / cam.k; ctx.strokeStyle = '#dcdcd1'; ctx.stroke(geo.borders);
      ctx.restore();
    } else {
      ctx.strokeStyle = '#e6e7dd'; ctx.lineWidth = 1; ctx.beginPath();
      const step = [30, 15, 10, 5, 2, 1].find((d) => (d / 360) * cam.k > 60) ?? 30;
      for (let lon = -180; lon <= 180; lon += step) { const [x] = toScreen(mercX(lon), 0); ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let lat = -80; lat <= 80; lat += step) { const [, y] = toScreen(0, mercY(lat)); ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    group();
    const seen = clusters.filter((c) => c.sx > -40 && c.sy > -40 && c.sx < W + 40 && c.sy < H + 40), taken = seen.map((c) => [c.sx - c.r, c.sy - c.r, c.sx + c.r, c.sy + c.r]);
    const free = (x, y, w, tall) => { const box = [x - w / 2 - 3, y - tall / 2, x + w / 2 + 3, y + tall / 2]; if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return false; taken.push(box); return true; };
    ctx.font = `500 12.5px ${sans}`;
    for (const c of seen) {
      c.name = easyName(c.members[0].place.name) + (c.members.length > 1 ? ` +${c.members.length - 1}` : '');
      const w = ctx.measureText(c.name).width, side = c.r + w / 2 + 7;
      c.label = [[0, c.r + 13], [0, -c.r - 12], [side, 0], [-side, 0]].map(([dx, dy]) => [c.sx + dx, c.sy + dy]).find(([x, y]) => free(x, y, w, 15));
    }
    if (geo) {
      ctx.fillStyle = '#6a7062'; ctx.font = `11px ${sans}`; ctx.letterSpacing = '2px';
      for (const c of geo.names) { const px = c.w * cam.k, [x, y] = toScreen(c.x, c.y), name = c.name.toUpperCase(); if (px > 60 && px < 4000 && x > 0 && y > 0 && x < W && y < H) { const w = ctx.measureText(name).width; if (w < px * 1.1 && free(x, y, w, 13)) ctx.fillText(name, x, y); } }
      ctx.letterSpacing = '0px';
    }
    for (const m of moves) {
      const [x1, y1] = toScreen(m.a.x, m.a.y), [x2, y2] = toScreen(m.b.x, m.b.y), far = Math.hypot(x2 - x1, y2 - y1);
      if (far < 24) continue;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + x2) / 2 + (y2 - y1) * 0.16, (y1 + y2) / 2 - Math.abs(x2 - x1) * 0.16, x2, y2);
      ctx.strokeStyle = `rgb(176 138 84 / ${Math.min(0.6, 0.16 + m.n * 0.035)})`; ctx.lineWidth = Math.min(4, 0.9 + m.n * 0.12); ctx.stroke();
    }
    for (const c of seen) {
      ctx.beginPath(); ctx.arc(c.sx, c.sy, c.r, 0, 7); ctx.fillStyle = c === hover || c.members[0].place.id === side ? '#8a6a3e' : '#2f4a42'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `600 ${c.n > 999 ? 11 : 12}px ${sans}`; ctx.fillText(c.n.toLocaleString('es'), c.sx, c.sy + 0.5);
      if (!c.label) continue;
      ctx.font = `500 12.5px ${sans}`; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgb(249 249 244 / .9)'; ctx.strokeText(c.name, ...c.label); ctx.fillStyle = '#34403a'; ctx.fillText(c.name, ...c.label);
    }
    zoomLabel.textContent = `${Math.round((cam.k / home) * 100)} %`;
  }
  const paint = () => { frame ||= requestAnimationFrame(draw); };
  function moveTo(target, animate) {
    cancelAnimationFrame(tween);
    if (!animate || reducedMotion()) { Object.assign(cam, target); paint(); return; }
    const from = { ...cam }, began = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - began) / 420), e = p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2, k = Math.exp(Math.log(from.k) + Math.log(target.k / from.k) * e);
      const s = Math.abs(target.k / from.k - 1) < 0.01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / target.k);
      Object.assign(cam, { k, x: from.x + (target.x - from.x) * s, y: from.y + (target.y - from.y) * s });
      draw();
      if (p < 1) tween = requestAnimationFrame(step);
    };
    tween = requestAnimationFrame(step);
  }
  function frameOf(list) {
    if (!list.length) return { x: 0.4, y: 0.43, k: Math.max(W, 900) };
    const xs = list.map((p) => p.x), ys = list.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min(60000, (W * 0.7) / Math.max(x1 - x0, 0.002), (H * 0.58) / Math.max(y1 - y0, 0.002)) };
  }
  /** Que el mundo no se salga de la pantalla: si cabe entero, va centrado. */
  const hold = ({ x, y, k }) => { const within = (v, half) => (half >= 0.5 ? 0.5 : Math.min(1.03 - half, Math.max(half - 0.03, v))); return { k, x: within(x, W / 2 / k), y: within(y, H / 2 / k) }; };
  const zoomAt = (px, py, f, animate) => { const k = Math.min(4e5, Math.max(W * 0.95, cam.k * f)), x = (px - W / 2) / cam.k + cam.x, y = (py - H / 2) / cam.k + cam.y; moveTo(hold({ k, x: x - (px - W / 2) / k, y: y - (py - H / 2) / k }), animate); };
  const at = (e) => clusters.findLast((c) => Math.hypot(c.sx - e.offsetX, c.sy - e.offsetY) <= c.r + 3);

  let panel = null;
  function openPlace(id) {
    panel?.remove(); panel = null; side = id;
    paint();
    const p = app.ix.places.get(id), point = points.find((x) => x.place.id === id);
    if (!p) return;
    const people = [...(point?.people ?? [])].map((x) => app.ix.people.get(x));
    panel = h('section.side', { 'aria-label': p.name }, h('header', h('div', h('h2', easyName(p.name)), h('span.muted', [easyName(p.region), plural(people.length, 'persona', 'personas'), plural(point?.events.length ?? 0, 'hecho', 'hechos')].filter(Boolean).join(' · '))), h('div', { style: { display: 'flex', gap: '6px' } }, app.owner && iconButton('edit', 'Editar lugar', () => app.editPlace(p)), iconButton('close', 'Cerrar', () => openPlace(null)))),
      people.slice(0, 200).map((x) => { const mine = point.events.filter((e) => e.people.includes(x.id)); return h('button.row', { type: 'button', onclick: () => app.openPerson(x.id) }, avatar(x), h('span', h('strong', fullName(x)), h('small', mine.map((e) => [e.title, formatDate(e.date)].filter(Boolean).join(' ')).join(' · ') || lifespan(x)))); }));
    host.append(panel);
  }
  const touches = new Map();
  let moved = 0, gap = 0;
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; cancelAnimationFrame(tween); canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.offsetX, e.offsetY]); if (touches.size === 1) moved = 0; gap = 0; });
  canvas.addEventListener('pointermove', (e) => {
    const last = touches.get(e.pointerId);
    if (!last) { const c = at(e) ?? null; if (c !== hover) { hover = c; canvas.classList.toggle('over', !!c); paint(); } return; }
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / gap); gap = d; moved = 99; return; }
    moved += Math.abs(e.offsetX - last[0]) + Math.abs(e.offsetY - last[1]);
    if (moved > 4) { cam.x -= (e.offsetX - last[0]) / cam.k; cam.y -= (e.offsetY - last[1]) / cam.k; Object.assign(cam, hold(cam)); paint(); }
  });
  canvas.addEventListener('pointerup', (e) => {
    touches.delete(e.pointerId);
    const c = moved < 5 && at(e);
    if (!c) return;
    if (c.members.length > 1 && cam.k < 2e5) moveTo(frameOf(c.members), true); else openPlace(c.members[0].place.id);
  });
  canvas.addEventListener('pointercancel', (e) => touches.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode === 1 ? 30 : 1))) * (e.ctrlKey ? 0.01 : 0.0022))); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const step = 90 / cam.k, d = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[e.key];
    if (d) { e.preventDefault(); moveTo(hold({ ...cam, x: cam.x + d[0], y: cam.y + d[1] })); } else if (e.key === '+' || e.key === '-') zoomAt(W / 2, H / 2, e.key === '+' ? 1.5 : 1 / 1.5);
  });

  function controls() {
    index.replaceChildren(h('ul', [...points].sort((a, b) => a.place.name.localeCompare(b.place.name, 'es')).map((p) => h('li', h('button', { type: 'button', onclick: () => app.go('lugares', { l: p.place.id }) }, easyName(p.place.name))))));
    const unplaced = [...app.ix.places.values()].filter((p) => !pointOf(p));
    app.setTools(
      app.owner && unplaced.length > 0 && pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, unplaced.slice(0, 60).map((p) => ({ label: easyName(p.name), note: easyName(p.region), icon: 'pin', action: () => app.editPlace(p) }))) }, icon('pin'), `${unplaced.length} sin ubicar`)),
      pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => {
        const centuries = [...new Set(eventsOf(app.ix).filter((x) => x.place && x.date).map((x) => Math.floor(yearOf(x.date) / 100) * 100))].sort((a, b) => a - b);
        const pick = (c, label) => ({ label, checked: period === c, action: () => { period = c; periodLabel.textContent = label; gather(); if (side) openPlace(side); paint(); } });
        menu(e.currentTarget, [pick(null, 'Todos los años'), ...centuries.map((c) => pick(c, `${c}–${c + 99}`))]);
      } }, icon('calendar'), periodLabel, icon('down'))),
      pill(h('button.square', { type: 'button', 'aria-label': 'Alejar', onclick: () => zoomAt(W / 2, H / 2, 1 / 1.7, true) }, icon('minus')), zoomLabel, h('button.square', { type: 'button', 'aria-label': 'Acercar', onclick: () => zoomAt(W / 2, H / 2, 1.7, true) }, icon('plus'))),
      h('button.round', { type: 'button', 'aria-label': 'Ver todos los lugares', title: 'Ver todos los lugares', onclick: () => moveTo(frameOf(points), true) }, icon('expand')));
  }
  gather(); controls();
  loadWorld().then((g) => { geo = g; credit.textContent = g ? 'Mapa: Natural Earth' : 'Sin mapa base instalado: solo se muestran posiciones'; paint(); });
  const watcher = new ResizeObserver(() => {
    const first = !W;
    W = host.clientWidth; H = host.clientHeight; dpr = Math.min(3, devicePixelRatio || 1); canvas.width = W * dpr; canvas.height = H * dpr;
    if (first) { Object.assign(cam, frameOf(points)); home = cam.k; if (app.route.params.l) api.route(); }
    draw();
  });
  const api = {
    refresh: () => { gather(); controls(); if (side) openPlace(side); paint(); },
    route: () => { const point = points.find((p) => p.place.id === app.route.params.l); if (point) { moveTo({ x: point.x, y: point.y, k: Math.max(cam.k, home * 3) }); openPlace(point.place.id); } },
    destroy: () => { watcher.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(tween); },
  };
  watcher.observe(host);
  return api;
}
