// Abanico (y versión horizontal) dibujado en canvas para que miles de antepasados se muevan con fluidez.
import { anniversaries, buildSlots, closeFamily, easyName, fullName, initials } from '../lib/model.js';
import { lifespan } from '../lib/dates.js';
import { apartFrom } from '../lib/vinculos.js';
import { h, icon, menu, pill, plural, reducedMotion, mediaUrl } from '../ui.js';
import { peopleTable } from './list.js';
import * as everyone from './everyone.js';

const R0 = 122, RING = 104, COL = 210, TALL = 1150;
const START = (-195 * Math.PI) / 180, SPAN = (210 * Math.PI) / 180;
const PAPER = [247, 247, 242], INK = [38, 42, 35];
const BRANCH = [[205, 191, 163], [172, 211, 166], [160, 192, 214], [216, 176, 179]];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif'), SANS = getComputedStyle(document.documentElement).getPropertyValue('--sans');
const CARD = [255, 254, 251];

const measure = document.createElement('canvas').getContext('2d');
measure.font = `400 100px ${SERIF}`;
const widths = new Map();
const widthOf = (text) => { let w = widths.get(text); if (w === undefined) widths.set(text, (w = measure.measureText(text).width / 100)); return w; };

const angle = (t) => START + SPAN * t;
const inner = (gen) => (gen ? R0 + (gen - 1) * RING : 0);

export function mount(host, app) {
  const settings = app.settings;
  if (settings.chart === 'list') return mountList(host, app);
  if (settings.chart === 'all') return everyone.mount(host, app);
  const flat = settings.chart === 'flat';
  const canvas = h('canvas.tree', { tabindex: 0, role: 'application', 'aria-label': 'Árbol de antepasados. Flecha arriba: progenitores; abajo: descendiente y, desde el centro, pareja, hermanos e hijos; izquierda y derecha: siguiente de la fila; Intro: abrir ficha.' });
  const tip = h('div.tip', { hidden: true });
  const legend = h('div.legend', { hidden: true }, h('i'), 'Vínculo por confirmar');
  const welcome = h('div.welcome', { hidden: true });
  const today = h('div.today', { hidden: true });
  // Un dibujo no se puede recorrer con un lector de pantalla en el teléfono: la misma familia está también en una lista.
  const asList = h('button.skip', { type: 'button', onclick: () => app.set({ chart: 'list' }) }, 'Ver la familia como lista');
  host.append(asList, canvas, legend, welcome, today, tip);
  const ctx = canvas.getContext('2d');
  // Los nombres van en su propia capa: durante el zoom se escala y al parar se redibuja nítida.
  const sheet = document.createElement('canvas'), ink = sheet.getContext('2d');
  let pen = ctx, inked = null, crisp = 0;
  let slots = [], rows = [], kin = [], captions = [], W = 0, H = 0, dpr = 1, frame = 0, hover = null, cursor = null, lineage = new Set(), chosen = null, tween = 0, fitted = 1, home = null, moving = false, settle = 0;
  const cam = { x: 0, y: 0, k: 1 };
  const photo = new Image();
  photo.onload = () => paint();

  /* ---------- geometría ---------- */
  const mid = (s) => (s.t0 + s.t1) / 2;
  const breadth = (s) => (flat ? (s.t1 - s.t0) * TALL : (inner(s.gen) + RING / 2) * SPAN * (s.t1 - s.t0));
  const depth = () => (flat ? COL : RING);
  const dims = (s) => (s.kin ? [s.w * cam.k, s.h * cam.k] : breadth(s) > depth() * 1.25 && !flat ? [breadth(s) * cam.k, depth() * cam.k] : [depth() * cam.k, breadth(s) * cam.k]);
  /** Pareja, hermanos e hijos de la persona central: una fila bajo su círculo (o una columna a su izquierda en horizontal). */
  function placeKin() {
    kin = []; captions = [];
    const root = slots[0];
    if (!root?.id) return;
    const near = closeFamily(app.ix, root.id), phone = innerWidth < 640 && near.partners.length + near.siblings.length + near.children.length < 10;
    // En el teléfono, tarjetas más grandes y menos por fila: los nombres se leen sin acercar.
    const z = flat || phone ? 1.5 : 1, w = 172 * z, h = 58 * z, gap = 10 * z, between = 26 * z, head = 26 * z, most = innerHeight < 480 ? 1500 : innerWidth < 640 ? 560 : 900;
    const group = (side, name, add, people) => ({ name: people.length ? name : '', cells: [...people.map((p) => ({ kin: true, gen: -1, child: root, side, id: p.id, w, h })), { kin: true, gen: -1, child: root, side, id: null, text: people.length ? '+' : `+ ${add}`, w: people.length ? h : w, h }] });
    const groups = [group('partner', 'Pareja', 'Pareja', near.partners.map((x) => x.person))];
    // Un hermano se enlaza a través de los padres: sin ellos todavía no hay dónde colgarlo.
    if (app.ix.people.get(root.id).parents?.length) groups.push(group('sibling', 'Hermanos', 'Hermano o hermana', near.siblings));
    groups.push(group('child', 'Hijos', 'Hijo o hija', near.children));
    if (flat) {
      const tall = groups.reduce((sum, g) => sum + (g.name ? head : 0) + g.cells.length * (h + gap) - gap, (groups.length - 1) * between);
      let y = (TALL - tall) / 2;
      for (const g of groups) {
        if (g.name) { captions.push({ text: g.name, x: -30 - w, y: y + head / 2, size: 12 * z }); y += head; }
        for (const c of g.cells) { kin.push(Object.assign(c, { x: -30 - w + c.w / 2, y: y + h / 2 })); y += h + gap; }
        y += between - gap;
      }
      return;
    }
    const lines = [{ width: 0, cells: [] }];
    for (const g of groups) {
      const whole = g.cells.reduce((sum, c) => sum + c.w + gap, -gap);
      g.cells.forEach((c, i) => {
        let line = lines.at(-1);
        const space = line.cells.length ? (i ? gap : between) : 0;
        if (line.cells.length && line.width + space + (i ? c.w : Math.min(whole, most)) > most) lines.push((line = { width: 0, cells: [] }));
        const at = line.width + (line.cells.length ? space : 0);
        line.cells.push([c, at, i ? '' : g.name]);
        line.width = at + c.w;
      });
    }
    lines.forEach((line, n) => {
      const y = R0 + 20 + n * (h + head + 6) + head + h / 2;
      for (const [c, at, name] of line.cells) {
        kin.push(Object.assign(c, { x: at - line.width / 2 + c.w / 2, y }));
        if (name) captions.push({ text: name, x: at - line.width / 2, y: y - h / 2 - head / 2, size: 12 * z });
      }
    });
  }
  function centre(s) {
    if (s.kin) return [s.x, s.y];
    if (flat) return [(s.gen + 0.5) * COL, mid(s) * TALL];
    if (!s.gen) return [0, 0];
    const r = inner(s.gen) + RING / 2, a = angle(mid(s));
    return [Math.cos(a) * r, Math.sin(a) * r];
  }
  function bounds(all) {
    let [x0, y0, x1, y1] = flat ? [0, 0, rows.length * COL, TALL] : [-R0, -R0, R0, R0];
    if (all || flat || H >= 480) for (const c of kin) { x0 = Math.min(x0, c.x - c.w / 2); x1 = Math.max(x1, c.x + c.w / 2); y0 = Math.min(y0, c.y - c.h / 2 - 26); y1 = Math.max(y1, c.y + c.h / 2); }
    if (flat) return [x0, y0, x1, y1];
    for (const s of slots) if (s.gen) for (const t of [s.t0, mid(s), s.t1]) {
      const r = inner(s.gen) + RING, x = Math.cos(angle(t)) * r, y = Math.sin(angle(t)) * r;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }
  const free = () => (app.panelOpen() && W > 900 ? W - 600 : W);
  const toScreen = (x, y) => [(x - cam.x) * cam.k + W / 2, (y - cam.y) * cam.k + H / 2];
  /** Hueco que dejan los botones, de arriba abajo. En el teléfono se mide: cambia con el aviso del día, la muesca y la postura. */
  function clearing() {
    if (W > 900) return [94, H - 106];
    const at = (el, side) => (el && !el.hidden ? el.getBoundingClientRect()[side] : 0);
    return [Math.max(at(document.querySelector('#top .center'), 'bottom'), at(today, 'bottom'), 60) + 10, (at(document.getElementById('tools'), 'top') || H - 130) - 10];
  }
  function fitCamera(all) {
    const [x0, y0, x1, y1] = bounds(all), room = free(), [top, bottom] = clearing();
    const k = Math.min(1.6, (room - (W < 640 ? 28 : 90)) / (x1 - x0), Math.max(80, bottom - top) / (y1 - y0));
    fitted = k;
    return { k, x: (x0 + x1) / 2 + (W - room) / 2 / k, y: (y0 + y1) / 2 - ((top + bottom) / 2 - H / 2) / k };
  }
  function slotAt(px, py) {
    const x = (px - W / 2) / cam.k + cam.x, y = (py - H / 2) / cam.k + cam.y;
    const near = kin.find((c) => Math.abs(x - c.x) <= c.w / 2 && Math.abs(y - c.y) <= c.h / 2);
    if (near) return near;
    let gen, t;
    if (flat) { gen = Math.floor(x / COL); t = y / TALL; } else {
      const r = Math.hypot(x, y);
      gen = r < R0 ? 0 : 1 + Math.floor((r - R0) / RING);
      let a = Math.atan2(y, x);
      if (a > Math.PI / 2) a -= 2 * Math.PI;
      t = (a - START) / SPAN;
      if (!gen) return slots[0];
    }
    const row = rows[gen];
    if (!row || t < 0 || t > 1) return null;
    let lo = 0, hi = row.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (t < row[m].t0) hi = m - 1; else if (t > row[m].t1) lo = m + 1; else return row[m]; }
    return null;
  }

  /* ---------- dibujo ---------- */
  function outline(s) {
    ctx.beginPath();
    if (s.kin) { const [x, y] = toScreen(s.x - s.w / 2, s.y - s.h / 2); ctx.roundRect(x, y, s.w * cam.k, s.h * cam.k, 11 * cam.k); return; }
    if (flat) { const [x, y] = toScreen(s.gen * COL, s.t0 * TALL); ctx.rect(x, y, COL * cam.k, (s.t1 - s.t0) * TALL * cam.k); return; }
    const [cx, cy] = toScreen(0, 0), r = inner(s.gen) * cam.k;
    if (!s.gen) { ctx.arc(cx, cy, R0 * cam.k, 0, 7); return; }
    ctx.arc(cx, cy, r + RING * cam.k, angle(s.t0), angle(s.t1));
    ctx.arc(cx, cy, r, angle(s.t1), angle(s.t0), true);
    ctx.closePath();
  }
  function colour(s) {
    if (!s.gen) return s === cursor ? [232, 238, 228] : CARD;
    if (s.kin) { const c = s.id ? CARD : PAPER; return s === chosen || s === cursor ? mix(c, INK, 0.16) : s === hover ? mix(c, INK, 0.05) : c; }
    const base = mix(BRANCH[s.branch], PAPER, Math.min(0.55, (s.gen - 1) * 0.05));
    if (!s.id) return mix(base, PAPER, s === hover ? 0.6 : 0.82);
    let c = s.status === 'hypothesis' ? mix(base, PAPER, 0.55) : base;
    if (s === chosen || s === cursor) c = mix(c, INK, 0.3);
    else if (lineage.has(s)) c = mix(c, INK, 0.13);
    return s === hover ? mix(c, INK, 0.1) : c;
  }
  function visible(s) {
    if (s.gen < 4) return true;
    const [x, y] = toScreen(...centre(s)), reach = (Math.max(breadth(s), depth()) * cam.k) / 2 + depth() * cam.k * 0.5 + 4;
    return x > -reach && y > -reach && x < W + reach && y < H + reach;
  }
  // Elige una o dos líneas para el nombre según lo que quede más legible.
  function label(s, along, across) {
    if (!s.id && s.kin) return { lines: [s.text], size: Math.min(20, across * 0.3, (along * 0.86) / widthOf(s.text)), note: '' };
    if (!s.id) return { lines: [s.side === 'father' ? '+ Padre' : '+ Madre'], size: Math.min(20, across * 0.3, (along * 0.8) / widthOf('+ Madre')), note: '' };
    const p = app.ix.people.get(s.id), apart = s.side === 'sibling' && apartFrom(app.ix, s.child.id, p), note = apart ? `${apart.role === 'father' ? 'padre' : 'madre'}: ${easyName(apart.person.given)}` : lifespan(p);
    const fit = (lines) => Math.min(24, s.kin ? across * 0.34 : depth() * cam.k * (W < 640 ? 0.2 : 0.155), (along * 0.88) / Math.max(...lines.map(widthOf), note ? widthOf(note) * 0.66 : 0), (across * 0.84) / (lines.length * 1.16 + (note ? 0.9 : 0)));
    const one = [fullName(p)], two = p.given && p.surname ? [easyName(p.given), easyName(p.surname)] : one;
    const a = fit(one), b = fit(two);
    return b > a * 1.12 ? { lines: two, size: b, note } : { lines: one, size: a, note };
  }
  // Tamaños en escalones de medio píxel: así el navegador reutiliza las letras que ya dibujó.
  const step = (v) => Math.floor(v * 2) / 2;
  function write({ lines, size, note }, muted, put) {
    const total = lines.length * 1.16 + (note ? 0.9 : 0);
    let y = -total / 2;
    pen.fillStyle = css(muted ? [95, 100, 90] : INK);
    pen.globalAlpha = Math.min(1, (size - 4) / 1.6);
    for (const line of lines) { put(line, (y + 0.58) * size, `400 ${step(size)}px ${SERIF}`, 1); y += 1.16; }
    if (note && size * 0.66 >= 4) { pen.fillStyle = 'rgb(52 58 48)'; put(note, (y + 0.42) * size, `400 ${step(size * 0.66)}px ${SERIF}`, 0.66); }
    pen.globalAlpha = 1;
  }
  function straight(text, y, font) { pen.font = font; pen.fillText(text, 0, y); }
  // Tramo del radio que se ve en pantalla, para que el nombre no quede fuera en celdas muy largas.
  function visibleRadius(a, r0, r1) {
    const [cx, cy] = toScreen(0, 0), dx = Math.cos(a), dy = Math.sin(a), pad = 20;
    let lo = r0, hi = r1;
    for (const [o, d, max] of [[cx, dx, free()], [cy, dy, H]]) {
      if (Math.abs(d) < 1e-6) continue;
      const p = (pad - o) / d, q = (max - pad - o) / d;
      lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q));
    }
    return hi > lo ? [lo, hi] : [r0, r1];
  }
  function drawLabel(s) {
    const across = breadth(s) * cam.k, along = depth() * cam.k;
    if (across < 5) return;
    if (flat) {
      const text = label(s, along, Math.min(across, along));
      if (text.size < 4.7) return;
      const [x, y] = toScreen(...centre(s)), top = Math.max(y - across / 2, 0), bottom = Math.min(y + across / 2, H);
      pen.save(); pen.translate(x, bottom - top > text.size * 3 ? (top + bottom) / 2 : y); write(text, !s.id, straight); pen.restore();
      return;
    }
    const a = angle(mid(s)), r = (inner(s.gen) + RING / 2) * cam.k, [cx, cy] = toScreen(0, 0);
    if (across > along * 1.25) {
      const text = label(s, across, along);
      if (text.size < 4.7) return;
      write(text, !s.id, (line, y, font, scale) => {
        pen.font = font;
        const radius = r - y, px = step(text.size * scale);
        let at = a - (widthOf(line) * px) / 2 / radius;
        for (const ch of line) {
          const w = (widthOf(ch) * px) / radius;
          pen.save(); pen.translate(cx + Math.cos(at + w / 2) * radius, cy + Math.sin(at + w / 2) * radius); pen.rotate(at + w / 2 + Math.PI / 2); pen.fillText(ch, 0, 0); pen.restore();
          at += w;
        }
      });
      return;
    }
    const text = label(s, along, across);
    if (text.size < 4.7) return;
    let at = r;
    if (along > 260) {
      const [lo, hi] = visibleRadius(a, r - along / 2, r + along / 2), wide = Math.max(...text.lines.map(widthOf)) * text.size;
      at = hi - lo > wide ? Math.min(Math.max(r, lo + wide / 2), hi - wide / 2) : (lo + hi) / 2;
    }
    pen.save();
    pen.translate(cx + Math.cos(a) * at, cy + Math.sin(a) * at);
    pen.rotate(Math.cos(a) < 0 ? a + Math.PI : a);
    write(text, !s.id, straight);
    pen.restore();
  }
  function drawRoot() {
    const root = app.ix.people.get(slots[0]?.id);
    if (!root) return;
    if (flat) return drawLabel(slots[0]);
    const [cx, cy] = toScreen(0, 0), k = cam.k, r = 40 * k;
    pen.save();
    pen.beginPath(); pen.arc(cx, cy - 26 * k, r, 0, 7);
    pen.fillStyle = '#e4e9e0'; pen.fill();
    if (photo.naturalWidth) { pen.clip(); const side = Math.min(photo.naturalWidth, photo.naturalHeight); pen.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 3, side, side, cx - r, cy - 26 * k - r, 2 * r, 2 * r); }
    pen.restore();
    if (!photo.naturalWidth) { pen.fillStyle = '#52604f'; pen.font = `italic 400 ${28 * k}px ${SERIF}`; pen.fillText(initials(root), cx, cy - 25 * k); }
    const name = fullName(root), size = Math.min(17, 165 / widthOf(name)) * k;
    if (size > 4) { pen.fillStyle = css(INK); pen.font = `400 ${size}px ${SERIF}`; pen.fillText(name, cx, cy + 32 * k); pen.fillStyle = '#5d6259'; pen.font = `400 ${11 * k}px ${SERIF}`; pen.fillText(lifespan(root), cx, cy + 50 * k); }
  }
  function draw() {
    frame = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const seen = slots.filter(visible);
    for (const s of seen) {
      outline(s);
      ctx.fillStyle = css(colour(s)); ctx.fill();
      const px = breadth(s) * cam.k;
      if (px < 1.6 || !s.gen) continue;
      const doubt = s.id && s.status === 'hypothesis' && px > 7;
      ctx.setLineDash(doubt || !s.id ? [5, 4] : []);
      ctx.lineWidth = doubt ? 1.3 : Math.min(1.2, px * 0.09);
      ctx.strokeStyle = doubt ? css(mix(BRANCH[s.branch], INK, 0.32)) : s.id ? css(PAPER) : css(mix(BRANCH[s.branch], PAPER, 0.25));
      ctx.stroke();
    }
    for (const c of kin) {
      outline(c);
      ctx.fillStyle = css(colour(c)); ctx.fill();
      ctx.setLineDash(c.id ? [] : [5, 4]); ctx.lineWidth = 1.1; ctx.strokeStyle = css(c.id ? [214, 214, 202] : [198, 200, 187]); ctx.stroke();
    }
    ctx.setLineDash([]);
    // Quieto o arrastrando, los nombres van directos y nítidos. Solo el zoom los estira desde su capa.
    const ratio = inked ? cam.k / inked.k : 0, still = !moving || cam.k === crisp;
    if (still || !ratio || ratio > 3 || ratio < 0.33) {
      pen = still ? ctx : ink;
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!still) pen.clearRect(0, 0, W, H);
      pen.textAlign = 'center'; pen.textBaseline = 'middle';
      for (const s of seen) if (s.gen) drawLabel(s);
      drawRoot();
      for (const c of kin) {
        const text = label(c, ...dims(c));
        if (text.size < 4.7) continue;
        pen.save(); pen.translate(...toScreen(c.x, c.y)); write(text, !c.id, straight); pen.restore();
      }
      pen.textAlign = 'left'; pen.fillStyle = 'rgb(93 98 89)';
      for (const c of captions) if (c.size * cam.k > 5) { pen.font = `400 ${step(c.size * cam.k)}px ${SANS}`; pen.fillText(c.text, ...toScreen(c.x + 3, c.y)); }
      crisp = still ? cam.k : 0; inked = still ? null : { ...cam };
      if (!still) ctx.drawImage(sheet, 0, 0, W, H);
    } else {
      const [x, y] = toScreen(inked.x - W / 2 / inked.k, inked.y - H / 2 / inked.k);
      ctx.drawImage(sheet, x, y, W * ratio, H * ratio);
    }
    zoomLabel.textContent = `${Math.round(cam.k * 100)} %`;
  }
  const paint = () => { frame ||= requestAnimationFrame(draw); };
  function glide() { moving = true; clearTimeout(settle); settle = setTimeout(() => { moving = false; paint(); }, 130); }

  /* ---------- cámara ---------- */
  function moveTo(target, animate = true) {
    cancelAnimationFrame(tween);
    glide();
    if (!animate || reducedMotion()) { Object.assign(cam, target); paint(); return; }
    const from = { ...cam }, began = performance.now(), time = 460;
    const step = (now) => {
      const p = Math.min(1, (now - began) / time), e = p < 0.5 ? 8 * p ** 4 : 1 - (-2 * p + 2) ** 4 / 2;
      const k = Math.exp(Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * e);
      const s = Math.abs(target.k / from.k - 1) < 0.01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / target.k);
      Object.assign(cam, { k, x: from.x + (target.x - from.x) * s, y: from.y + (target.y - from.y) * s });
      glide();
      draw();
      if (p < 1) tween = requestAnimationFrame(step);
    };
    tween = requestAnimationFrame(step);
  }
  const limit = (k) => Math.min(120, Math.max(fitted * 0.5, k));
  function zoomAt(px, py, factor, animate) {
    const k = limit(cam.k * factor), x = (px - W / 2) / cam.k + cam.x, y = (py - H / 2) / cam.k + cam.y;
    moveTo({ k, x: x - (px - W / 2) / k, y: y - (py - H / 2) / k }, animate);
  }
  function focusSlot(s, animate = true) {
    const k = limit(Math.max(fitted, s.kin ? 14 / (s.h * 0.34) : Math.max(13 / (depth() * 0.155), 32 / breadth(s)))), [x, y] = centre(s);
    moveTo({ k, x: x + (W - free()) / 2 / k, y }, animate);
  }

  /* ---------- selección ---------- */
  function choose(id) {
    chosen = null; lineage = new Set();
    for (const s of slots) if (id && s.id === id) { chosen ??= s; for (let c = s; c; c = c.child) lineage.add(c); }
    if (id) chosen ??= kin.find((c) => c.id === id) ?? null;
    paint();
  }
  const activate = (s) => { if (!s) return; if (s.id) app.openPerson(s.id); else app.addRelative(s.child.id, s.side); };
  function point(e) {
    const s = slotAt(e.offsetX, e.offsetY);
    if (s !== hover) { hover = s; canvas.classList.toggle('over', !!s); paint(); }
    const p = s?.id && s.gen ? app.ix.people.get(s.id) : null;
    const small = p && label(s, ...dims(s)).size < 10;
    tip.hidden = !small;
    if (small) { tip.replaceChildren(fullName(p), h('small', lifespan(p))); tip.style.transform = `translate(${Math.min(e.clientX, innerWidth - 20)}px, ${e.clientY - 18}px) translate(-50%, -100%)`; }
  }
  const touches = new Map();
  let moved = 0, pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    cancelAnimationFrame(tween);
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (touches.size === 1) moved = 0;
    pinch = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = touches.get(e.pointerId);
    if (!last) return point(e);
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, gap / pinch, false);
      pinch = gap; moved = 99;
      return;
    }
    if (touches.size > 2) return;
    const dx = e.offsetX - last[0], dy = e.offsetY - last[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 5) return;
    canvas.classList.add('drag'); tip.hidden = true;
    cam.x -= dx / cam.k; cam.y -= dy / cam.k;
    glide(); paint();
  });
  const release = (e) => {
    if (!touches.delete(e.pointerId)) return;
    canvas.classList.remove('drag');
    if (e.type === 'pointerup' && moved < 5) activate(slotAt(e.offsetX, e.offsetY));
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; paint(); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); tip.hidden = true;
    const delta = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    zoomAt(e.offsetX, e.offsetY, Math.exp(-Math.max(-240, Math.min(240, delta)) * (e.ctrlKey ? 0.01 : 0.0022)), false);
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const at = cursor ?? chosen ?? slots[0];
    let to = null;
    if (at.kin && e.key.startsWith('Arrow')) to = e.key === 'ArrowUp' ? slots[0] : e.key === 'ArrowDown' ? null : kin[kin.indexOf(at) + (e.key === 'ArrowLeft' ? -1 : 1)];
    else if (e.key === 'ArrowUp') to = slots.find((s) => s.child === at && s.id) ?? slots.find((s) => s.child === at);
    else if (e.key === 'ArrowDown') to = at.child ?? kin[0];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const row = rows[at.gen]; to = row[row.indexOf(at) + (e.key === 'ArrowLeft' ? -1 : 1)]; }
    else if (e.key === 'Enter') { activate(cursor ?? chosen); return; } else if (e.key === '+' || e.key === '-') { zoomAt(W / 2, H / 2, e.key === '+' ? 1.4 : 1 / 1.4, false); return; } else return;
    e.preventDefault();
    if (!to) return;
    cursor = to;
    focusSlot(to, false);
    app.announce(to.id ? `${fullName(app.ix.people.get(to.id))}, ${app.kin(to.id)}` : to.kin ? `Añadir ${{ partner: 'pareja', sibling: 'hermano o hermana', child: 'hijo o hija' }[to.side]}` : `Falta ${to.side === 'father' ? 'el padre' : 'la madre'} de ${fullName(app.ix.people.get(to.child.id))}`);
  });
  canvas.addEventListener('focus', () => { if (canvas.matches(':focus-visible')) { cursor = chosen ?? slots[0]; paint(); } });
  canvas.addEventListener('blur', () => { cursor = null; paint(); });

  /* ---------- controles ---------- */
  const zoomLabel = h('span.zoom', '100 %');
  const gensLabel = h('span'), chartLabel = h('span', flat ? 'Horizontal' : 'Abanico');
  const maxGen = () => rows.length;
  app.setTools(
    pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => {
      const total = buildSlots(app.ix, app.root, { placeholderGen: 0 }).at(-1).gen + 1;
      const options = [3, 4, 5, 6, 8, 10, 12, 15, 20, 25].filter((n) => n < total);
      menu(e.currentTarget, [{ label: `Todas (${total})`, checked: !settings.gens, action: () => app.set({ gens: 0 }) }, ...options.map((n) => ({ label: `${n} generaciones`, checked: settings.gens === n, action: () => app.set({ gens: n }) }))]);
    } }, icon('layers'), gensLabel, icon('down'))),
    pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => chartMenu(e.currentTarget, app) }, icon('fan'), chartLabel, icon('down'))),
    pill(h('button.square', { type: 'button', 'aria-label': 'Alejar', onclick: () => zoomAt(free() / 2, H / 2, 1 / 1.6, true) }, icon('minus')), zoomLabel, h('button.square', { type: 'button', 'aria-label': 'Acercar', onclick: () => zoomAt(free() / 2, H / 2, 1.6, true) }, icon('plus'))),
    h('button.round', { type: 'button', 'aria-label': 'Ver el árbol completo', title: 'Ver el árbol completo', onclick: () => moveTo((home = fitCamera(true))) }, icon('expand')),
  );

  app.setCentre(pill(
    h('button', { type: 'button', onclick: () => { app.growing = true; app.set({ chart: 'all' }); } }, icon('play'), 'Ver crecer'),
    h('button', { type: 'button', onclick: () => app.set({ chart: 'all' }) }, icon('people'), 'Todos')));
  /** Tal día como hoy: cumpleaños, bodas y recuerdos de la familia. */
  function remind() {
    const day = new Date().toDateString(), near = settings.todayOff === day ? [] : anniversaries(app.ix, new Date(), 14).slice(0, 3);
    today.hidden = !near.length;
    today.replaceChildren(...(near.length ? [h('ul', near.map((e) => {
      const who = e.people.map((id) => app.ix.people.get(id)).filter(Boolean), when = e.wait === 0 ? 'Hoy' : e.wait === 1 ? 'Mañana' : `En ${e.wait} días`;
      const what = e.type === 'birth' ? (e.living ? `cumple ${e.years} años` : `nació hace ${e.years} años`) : e.type === 'death' ? `murió hace ${e.years} años` : `${e.years} años de su boda`;
      return h('li', h('button', { type: 'button', onclick: () => app.openPerson(who[0].id) }, h('small', when), h('span', `${who.map((p) => easyName(p.given)).join(' y ')}: ${what}`)));
    })), h('button.today-off', { type: 'button', 'aria-label': 'Ocultar por hoy', title: 'Ocultar por hoy', onclick: () => { settings.todayOff = day; app.remember(); const whole = atHome(); today.hidden = true; if (whole) moveTo((home = fitCamera())); canvas.focus({ preventScroll: true }); } }, icon('close'))] : []));
  }

  const atHome = () => !!home && ['x', 'y', 'k'].every((n) => cam[n] === home[n]);
  function rebuild(keepCamera) {
    remind();
    const wasFitted = atHome();
    inked = null;
    slots = app.root ? buildSlots(app.ix, app.root, { maxGen: settings.gens ? settings.gens - 1 : 40 }) : [];
    rows = [];
    for (const s of slots) (rows[s.gen] ??= []).push(s);
    for (const r of rows) r.sort((a, b) => a.t0 - b.t0);
    placeKin();
    hover = cursor = null;
    const root = app.ix.people.get(app.root), known = slots.filter((s) => s.id).length;
    if (root?.photo) { const url = mediaUrl(root.photo); if (!photo.src.endsWith(url)) photo.src = url; } else photo.removeAttribute('src');
    const shown = slots.reduce((g, s) => (s.id ? Math.max(g, s.gen) : g), 0) + 1;
    gensLabel.textContent = plural(shown, 'generación', 'generaciones');
    legend.hidden = !slots.some((s) => s.id && s.status === 'hypothesis') || W < 1180;
    welcome.hidden = known > 1 || !root;
    if (!welcome.hidden) welcome.replaceChildren(h('h1', 'Empieza por tus padres'), h('p', 'Toca un hueco del abanico para añadir a la persona que va ahí.'));
    choose(app.route.params.p);
    // Si se veía el árbol entero, se sigue viendo entero cuando crece.
    if (!keepCamera || wasFitted) { home = fitCamera(); moveTo(home, !!keepCamera); }
    paint();
  }
  const watcher = new ResizeObserver(() => {
    const first = !W;
    W = host.clientWidth; H = host.clientHeight; dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = sheet.width = W * dpr; canvas.height = sheet.height = H * dpr; inked = null;
    if (first) { rebuild(); if (app.route.params.p && chosen) focusSlot(chosen, false); } else { legend.hidden ||= W < 1180; draw(); }
  });
  watcher.observe(host);
  return {
    refresh: () => rebuild(true),
    // Al cerrar la ficha queda sitio de nuevo: si se veía el árbol entero, vuelve al centro.
    route: () => { const whole = atHome(); choose(app.route.params.p); if (whole && !app.panelOpen()) { home = fitCamera(); if (!atHome()) moveTo(home); } },
    show: (id) => { const s = slots.find((x) => x.id === id) ?? kin.find((x) => x.id === id); choose(id); if (s) focusSlot(s); return !!s; },
    destroy: () => { watcher.disconnect(); clearTimeout(settle); cancelAnimationFrame(frame); cancelAnimationFrame(tween); },
  };
}

function chartMenu(anchor, app) {
  menu(anchor, [['fan', 'Abanico', 'Tú en el centro, antepasados hacia fuera'], ['flat', 'Horizontal', 'Generaciones en columnas'], ['all', 'Todos', 'Cada persona es un punto: círculo, árbol, vidas y mapa'], ['list', 'Lista', 'Todas las personas, también tíos y primos']].map(([value, label, note]) => ({ label, note, checked: app.settings.chart === value, action: () => app.set({ chart: value }) })));
}

function mountList(host, app) {
  host.classList.add('veil');
  const page = h('div.page');
  host.append(page);
  app.setTools(pill(h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => chartMenu(e.currentTarget, app) }, icon('fan'), 'Lista', icon('down'))));
  const table = peopleTable(app);
  page.append(table.el);
  return { refresh: table.refresh, route() {}, show: () => false, destroy: () => host.classList.remove('veil') };
}
