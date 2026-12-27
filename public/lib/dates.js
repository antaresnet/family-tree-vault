// Fechas genealógicas. Se guardan como texto corto y ordenable:
//   "1875-03-12"  "1875-03"  "1875"      exactas (con la precisión que haya)
//   "~1875"  "<1875"  ">1875"            hacia / antes de / después de
//   "1870/1880"                          entre dos fechas
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PLAIN = /^(\d{3,4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

function plain(text) {
  const m = PLAIN.exec(text);
  if (!m) return null;
  const y = +m[1], mo = m[2] ? +m[2] : 0, d = m[3] ? +m[3] : 0;
  if (mo > 12 || (m[2] && mo < 1)) return null;
  if (m[3] && (d < 1 || d > new Date(Date.UTC(2000, mo, 0)).getUTCDate())) return null;
  return { y, m: mo, d };
}

export function parseDate(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const s = text.trim();
  if (s.includes('/')) {
    const [a, b, extra] = s.split('/');
    const from = plain(a), to = plain(b ?? '');
    if (!from || !to || extra !== undefined || order(from) > order(to)) return null;
    return { kind: 'between', ...from, to };
  }
  const kind = { '~': 'about', '<': 'before', '>': 'after' }[s[0]] ?? 'exact';
  const p = plain(kind === 'exact' ? s : s.slice(1));
  return p && { kind, ...p };
}

const order = (p) => p.y * 372 + Math.max(0, p.m - 1) * 31 + Math.max(0, p.d - 1);

/** Número para ordenar cronológicamente; Infinity si no hay fecha. */
export function dateOrder(text) {
  const p = parseDate(text);
  if (!p) return Infinity;
  if (p.kind === 'between') return (order(p) + order(p.to)) / 2;
  return order(p) + (p.kind === 'before' ? -0.5 : p.kind === 'after' ? 0.5 : 0);
}

export function yearOf(text) {
  const p = parseDate(text);
  if (!p) return null;
  return p.kind === 'between' ? Math.round((p.y + p.to.y) / 2) : p.y;
}

/** Años extremos posibles, para comprobar coherencia sin dar falsas alarmas. */
export function yearRange(text) {
  const p = parseDate(text);
  if (!p) return null;
  if (p.kind === 'between') return [p.y, p.to.y];
  if (p.kind === 'about') return [p.y - 5, p.y + 5];
  if (p.kind === 'before') return [-Infinity, p.y];
  if (p.kind === 'after') return [p.y, Infinity];
  return [p.y, p.y];
}

function plainLabel(p, months) {
  if (p.d) return months === SHORT ? `${p.d} ${SHORT[p.m - 1]} ${p.y}` : `${p.d} de ${MONTHS[p.m - 1]} de ${p.y}`;
  if (p.m) return months === SHORT ? `${SHORT[p.m - 1]} ${p.y}` : `${MONTHS[p.m - 1]} de ${p.y}`;
  return String(p.y);
}

export function formatDate(text, { long = false } = {}) {
  const p = parseDate(text);
  if (!p) return text || '';
  const months = long ? MONTHS : SHORT;
  const label = plainLabel(p, months);
  if (p.kind === 'about') return long ? `hacia ${label}` : `c. ${label}`;
  if (p.kind === 'before') return `antes de ${label}`;
  if (p.kind === 'after') return `después de ${label}`;
  if (p.kind === 'between') return `entre ${label} y ${plainLabel(p.to, months)}`;
  return label;
}

const yearLabel = (text) => {
  const p = parseDate(text);
  if (!p) return '';
  if (p.kind === 'between') return `${p.y}/${p.to.y}`;
  return ({ about: 'c. ', before: 'a. ', after: 'd. ' }[p.kind] ?? '') + p.y;
};

export function lifespan(person) {
  const b = yearLabel(person?.birth?.date), d = yearLabel(person?.death?.date);
  if (b && d) return `${b} – ${d}`;
  if (b) return `n. ${b}`;
  if (d) return `m. ${d}`;
  return '';
}

/** Convierte lo que escribe una persona ("12/03/1875", "hacia 1875", "marzo de 1875") al formato guardado. */
export function readHumanDate(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return { value: '' };
  if (parseDate(raw)) return { value: raw };
  let s = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  const between = /^entre (.+?) y (.+)$/.exec(s);
  if (between) {
    const a = readHumanDate(between[1]).value, b = readHumanDate(between[2]).value;
    const value = `${a}/${b}`;
    return parseDate(value) ? { value } : { error: 'No entiendo ese intervalo' };
  }
  let prefix = '';
  for (const [re, mark] of [[/^(hacia|c\.|ca\.?|circa|alrededor de|aprox\.?|sobre)\s*/, '~'], [/^(antes de|a\.)\s*/, '<'], [/^(despues de|d\.)\s*/, '>']]) {
    if (re.test(s)) { prefix = mark; s = s.replace(re, ''); break; }
  }
  const pad = (n) => String(n).padStart(2, '0');
  let m, value = null;
  if ((m = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(s))) value = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  else if ((m = /^(\d{1,2})[/.\-](\d{4})$/.exec(s))) value = `${m[2]}-${pad(m[1])}`;
  else if ((m = /^(?:(\d{1,2})(?:º|o)? (?:de )?)?([a-z]+)\.? (?:de |del )?(\d{4})$/.exec(s))) {
    const word = m[2].replace(/^set/, 'sept'), mo = SHORT.indexOf(word.slice(0, 3)) + 1;
    if (mo && MONTHS[mo - 1].startsWith(word)) value = `${m[3]}-${pad(mo)}${m[1] ? `-${pad(m[1])}` : ''}`;
  } else if (/^\d{3,4}$/.test(s)) value = s;
  if (value && parseDate(prefix + value)) return { value: prefix + value };
  return { error: 'Prueba con 12/03/1875, marzo de 1875, 1875 o «hacia 1875»' };
}
