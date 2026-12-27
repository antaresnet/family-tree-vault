// GEDCOM 5.5/7: el formato que exportan Ancestry, MyHeritage, Geneanet, Gramps, etc.
import { yearRange } from './dates.js';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const EVENTS = { BAPM: 'baptism', CHR: 'baptism', BURI: 'burial', RESI: 'residence', CENS: 'census', EMIG: 'migration', IMMI: 'migration', OCCU: 'occupation', EDUC: 'education', PROP: 'property', EVEN: 'other', NATU: 'other', WILL: 'other' };

function parseLines(text) {
  const root = { level: -1, children: [] };
  const stack = [root];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/.exec(raw);
    if (!m) continue;
    const node = { level: +m[1], xref: m[2], tag: m[3].toUpperCase(), value: m[4] ?? '', children: [] };
    while (stack[stack.length - 1].level >= node.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (node.tag === 'CONC') parent.value += node.value;
    else if (node.tag === 'CONT') parent.value += `\n${node.value}`;
    else { parent.children.push(node); stack.push(node); }
  }
  return root.children;
}
const kid = (n, tag) => n?.children.find((c) => c.tag === tag);
const kids = (n, tag) => n?.children.filter((c) => c.tag === tag) ?? [];

export function dateFromGedcom(text) {
  const s = String(text ?? '').toUpperCase().replace(/@#[^@]*@/g, '').replace(/\(.*\)/g, '').trim();
  const one = (t) => {
    const m = /^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})(?:\/\d{2})?$/.exec(t.trim());
    if (!m) return '';
    const mo = m[2] ? MONTHS.indexOf(m[2]) + 1 : 0;
    if (m[2] && !mo) return '';
    return m[3] + (mo ? `-${String(mo).padStart(2, '0')}${m[1] ? `-${m[1].padStart(2, '0')}` : ''}` : '');
  };
  let m;
  if ((m = /^(?:BET|FROM) (.+) (?:AND|TO) (.+)$/.exec(s))) { const a = one(m[1]), b = one(m[2]); return a && b ? `${a}/${b}` : a || b; }
  if ((m = /^(ABT|CAL|EST|INT|BEF|AFT|FROM|TO) (.+)$/.exec(s))) { const d = one(m[2]); return d && ({ BEF: '<', AFT: '>', FROM: '>', TO: '<' }[m[1]] ?? '~') + d; }
  return one(s);
}

export function dateToGedcom(text) {
  const one = (t) => { const [y, m, d] = t.split('-'); return [d && String(+d), m && MONTHS[m - 1], y].filter(Boolean).join(' '); };
  if (!text) return '';
  if (text.includes('/')) return `BET ${text.split('/').map(one).join(' AND ')}`;
  const mark = { '~': 'ABT ', '<': 'BEF ', '>': 'AFT ' }[text[0]];
  return mark ? mark + one(text.slice(1)) : one(text);
}

/** Lo importado entra como «probable»: otro árbol no es una fuente primaria. */
export function importGedcom(text, { prefix = 'g' } = {}) {
  const records = parseLines(text);
  const id = (kind, xref) => `${kind}-${prefix}${xref.replace(/@/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const out = { people: [], unions: [], documents: [], places: [], stories: [], chapters: [] };
  const people = new Map(), docs = new Map(), places = new Map();
  const place = (node) => {
    const name = kid(node, 'PLAC')?.value.trim();
    if (!name) return undefined;
    if (!places.has(name)) {
      const parts = name.split(',').map((x) => x.trim()).filter(Boolean);
      const item = { id: `l-${prefix}${places.size + 1}`, name: parts[0] || name, region: parts.slice(1).join(', ') };
      const map = kid(kid(node, 'PLAC'), 'MAP');
      const coord = (tag) => { const v = kid(map, tag)?.value ?? ''; const n = parseFloat(v.replace(/^[NSEW]/i, '')); return Number.isFinite(n) ? (/^[SW]/i.test(v) ? -n : n) : null; };
      if (map && coord('LATI') != null && coord('LONG') != null) { item.lat = coord('LATI'); item.lon = coord('LONG'); }
      places.set(name, item);
      out.places.push(item);
    }
    return places.get(name).id;
  };
  const cites = (node) => [...new Set(kids(node, 'SOUR').map((s) => docs.get(s.value)?.id).filter(Boolean))];
  const event = (node) => {
    const e = { date: dateFromGedcom(kid(node, 'DATE')?.value) || undefined, place: place(node), docs: cites(node) };
    if (!e.docs.length) delete e.docs;
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    return e;
  };
  for (const r of records) if (r.tag === 'SOUR' && r.xref) {
    const doc = { id: id('d', r.xref), type: 'cita', title: kid(r, 'TITL')?.value || kid(r, 'ABBR')?.value || 'Fuente sin título', archive: kid(r, 'PUBL')?.value || kid(r, 'AUTH')?.value || '', people: [] };
    docs.set(r.xref, doc);
    out.documents.push(doc);
  }
  for (const r of records) if (r.tag === 'INDI' && r.xref) {
    const name = kid(r, 'NAME');
    const m = /^([^/]*)(?:\/([^/]*)\/)?(.*)$/.exec(name?.value ?? '');
    const p = {
      id: id('p', r.xref), given: (kid(name, 'GIVN')?.value || `${m[1]} ${m[3]}`).replace(/\s+/g, ' ').trim(),
      surname: (kid(name, 'SURN')?.value.replace(/,\s*/g, ' ') || m[2] || '').trim(), sex: { M: 'M', F: 'F' }[kid(r, 'SEX')?.value] ?? 'U', parents: [], events: [],
    };
    const birth = kid(r, 'BIRT'), death = kid(r, 'DEAT');
    if (birth) p.birth = event(birth);
    if (death) p.death = event(death);
    for (const c of r.children) if (EVENTS[c.tag]) {
      const text = [c.value, kid(c, 'TYPE')?.value, kid(c, 'NOTE')?.value].filter((x) => x && x !== 'Y' && !x.startsWith('@')).join(' · ');
      if (c.tag === 'OCCU' && !p.occupation) p.occupation = c.value;
      p.events.push({ type: EVENTS[c.tag], ...event(c), ...(text && { text }) });
    }
    const notes = kids(r, 'NOTE').map((n) => (n.value.startsWith('@') ? records.find((x) => x.xref === n.value)?.value : n.value)).filter(Boolean);
    if (notes.length) p.notes = notes.join('\n\n');
    const year = parseInt((p.birth?.date ?? '').replace(/^\D/, ''), 10);
    if (!death && (!year || year > new Date().getFullYear() - 105)) p.living = !!year;
    for (const d of new Set([...cites(r), ...cites(birth), ...cites(death)])) out.documents.find((x) => x.id === d).people.push(p.id);
    people.set(r.xref, p);
    out.people.push(p);
  }
  for (const r of records) if (r.tag === 'FAM') {
    const father = people.get(kid(r, 'HUSB')?.value), mother = people.get(kid(r, 'WIFE')?.value);
    const partners = [father, mother].filter(Boolean).map((p) => p.id);
    if (partners.length === 2) out.unions.push({ id: id('u', r.xref ?? `f${out.unions.length}`), partners, ...(kid(r, 'MARR') ? event(kid(r, 'MARR')) : {}) });
    for (const c of kids(r, 'CHIL')) {
      const child = people.get(c.value);
      if (!child) continue;
      if (father) child.parents.push({ id: father.id, role: 'father', status: 'probable' });
      if (mother) child.parents.push({ id: mother.id, role: 'mother', status: 'probable' });
    }
  }
  return out;
}

/**
 * Quién puede seguir vivo, aunque nadie lo haya marcado: sin defunción y nacido hace menos de 110 años,
 * o sin ninguna fecha y a tres generaciones o menos por encima de alguien vivo.
 */
export function presumedLiving(people, today = new Date().getFullYear()) {
  const byId = new Map(people.map((p) => [p.id, p])), year = (p) => yearRange(p.birth?.date)?.[1];
  const recent = (p) => !p.death && (p.living || year(p) > today - 110);
  const alive = new Set(people.filter(recent).map((p) => p.id));
  let level = [...alive];
  for (let n = 0; n < 3; n++) {
    level = level.flatMap((id) => (byId.get(id)?.parents ?? []).map((l) => l.id)).filter((id) => { const p = byId.get(id); return p && !p.death && year(p) === undefined; });
    level.forEach((id) => alive.add(id));
  }
  return alive;
}

/** Por defecto oculta los datos de las personas vivas: un GEDCOM suele acabar compartido. */
export function exportGedcom(data, { includeLiving = false } = {}) {
  const lines = ['0 HEAD', '1 SOUR ARBOL_FAMILIAR', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', '1 SUBM @SUB1@', '0 @SUB1@ SUBM', '1 NAME Árbol familiar'];
  const places = new Map(data.places.map((p) => [p.id, p])), private_ = includeLiving ? new Set() : presumedLiving(data.people);
  const person = new Map(data.people.map((p, i) => [p.id, { p, x: `@I${i + 1}@`, famc: null, fams: [] }]));
  const doc = new Map(data.documents.map((d, i) => [d.id, { d, x: `@S${i + 1}@` }]));
  const text = (level, tag, value) => String(value).split('\n').flatMap((line, i) => (line.match(/.{1,200}/gsu) ?? ['']).map((part, j) => (i || j ? `${level + 1} ${i && !j ? 'CONT' : 'CONC'} ${part}` : `${level} ${tag} ${part}`)));
  const event = (tag, e) => {
    if (!e) return;
    lines.push(`1 ${tag}`);
    if (e.date) lines.push(`2 DATE ${dateToGedcom(e.date)}`);
    const pl = places.get(e.place);
    if (pl) lines.push(`2 PLAC ${[pl.name, pl.region].filter(Boolean).join(', ')}`);
    if (e.text) lines.push(...text(2, 'NOTE', e.text));
    for (const id of e.docs ?? []) if (doc.has(id)) lines.push(`2 SOUR ${doc.get(id).x}`);
  };
  const families = new Map();
  const family = (a, b) => { const key = `${a ?? ''}|${b ?? ''}`; if (!families.has(key)) families.set(key, { a, b, children: [], union: null }); return families.get(key); };
  for (const p of data.people) {
    const by = (role, sex) => p.parents?.find((l) => (l.role ?? (person.get(l.id)?.p.sex === sex ? role : '')) === role && person.has(l.id))?.id;
    const f = by('father', 'M'), m = by('mother', 'F');
    if (f || m) family(f, m).children.push(p.id);
  }
  for (const u of data.unions) {
    let [a, b] = (u.partners ?? []).filter((x) => person.has(x));
    if (!a || !b) continue;
    if (person.get(a).p.sex === 'F' && person.get(b).p.sex !== 'F') [a, b] = [b, a];
    family(a, b).union = u;
  }
  [...families.values()].forEach((f, i) => {
    f.x = `@F${i + 1}@`;
    for (const id of [f.a, f.b]) if (id) person.get(id).fams.push(f.x);
    for (const c of f.children) person.get(c).famc = f.x;
  });
  const EV = { baptism: 'BAPM', burial: 'BURI', residence: 'RESI', census: 'CENS', migration: 'EMIG', education: 'EDUC', property: 'PROP' };
  for (const { p, x, famc, fams } of person.values()) {
    const hidden = private_.has(p.id);
    lines.push(`0 ${x} INDI`, `1 NAME ${hidden ? 'Privado //' : `${p.given ?? ''} /${p.surname ?? ''}/`}`);
    if (p.sex === 'M' || p.sex === 'F') lines.push(`1 SEX ${p.sex}`);
    if (!hidden) {
      event('BIRT', p.birth); event('DEAT', p.death);
      if (p.occupation) lines.push(`1 OCCU ${p.occupation}`);
      for (const e of p.events ?? []) if (e.type !== 'occupation') event(EV[e.type] ?? 'EVEN', e);
      if (p.notes) lines.push(...text(1, 'NOTE', p.notes));
    }
    if (famc) lines.push(`1 FAMC ${famc}`);
    for (const f of fams) lines.push(`1 FAMS ${f}`);
  }
  for (const f of families.values()) {
    lines.push(`0 ${f.x} FAM`);
    if (f.a) lines.push(`1 HUSB ${person.get(f.a).x}`);
    if (f.b) lines.push(`1 WIFE ${person.get(f.b).x}`);
    for (const c of f.children) lines.push(`1 CHIL ${person.get(c).x}`);
    if (f.union && ![f.a, f.b].some((id) => private_.has(id))) event('MARR', f.union);
  }
  const hiddenDoc = (d) => (d.people ?? []).some((id) => private_.has(id));
  for (const { d, x } of doc.values()) {
    lines.push(`0 ${x} SOUR`, ...text(1, 'TITL', hiddenDoc(d) ? 'Documento de una persona viva' : d.title));
    if (!hiddenDoc(d)) { const pub = [d.archive, d.ref, d.url].filter(Boolean).join(' · '); if (pub) lines.push(...text(1, 'PUBL', pub)); }
  }
  lines.push('0 TRLR');
  return `${lines.join('\n')}\n`;
}
