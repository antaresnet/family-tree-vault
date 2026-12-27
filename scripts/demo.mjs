// Genera demo-data/: una familia INVENTADA para ver la aplicación llena. No toca data/.
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../public/lib/model.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo-data');
let seed = 20261221;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pad = (n) => String(n).padStart(2, '0');

const MEN = ['Antonio', 'José', 'Juan', 'Francisco', 'Manuel', 'Pedro', 'Diego', 'Tomás', 'Domingo', 'Sebastián', 'Andrés', 'Gaspar', 'Nicolás', 'Lorenzo', 'Mateo', 'Baltasar', 'Ignacio', 'Bartolomé'];
const WOMEN = ['María', 'Ana', 'Josefa', 'Isabel', 'Catalina', 'Francisca', 'Juana', 'Rosa', 'Teresa', 'Beatriz', 'Lucía', 'Inés', 'Manuela', 'Leonor', 'Antonia', 'Micaela', 'Úrsula', 'Dominga'];
const SURNAMES = ['Aldana', 'Barroeta', 'Cienfuegos', 'Dorante', 'Espinal', 'Figueral', 'Gallardo', 'Herrera', 'Izarra', 'Jaramillo', 'Lozada', 'Madriz', 'Noguera', 'Olivares', 'Pacheco', 'Quintana', 'Robaina', 'Salcedo', 'Tejera', 'Urbina', 'Valdés', 'Yanes', 'Zamora', 'Arocha', 'Betancor', 'Cabrera'];
const TRADES = ['labrador', 'zapatero', 'marinero', 'comerciante', 'escribano', 'carpintero', 'maestra', 'costurera', 'herrero', 'partera'];
const PLACES = [['Sevilla', 'España', 37.389, -5.984], ['Cádiz', 'España', 36.527, -6.289], ['Bilbao', 'España', 43.263, -2.935], ['La Laguna', 'Canarias, España', 28.487, -16.315], ['Las Palmas', 'Canarias, España', 28.124, -15.43], ['Lisboa', 'Portugal', 38.722, -9.139], ['Génova', 'Italia', 44.406, 8.946], ['La Habana', 'Cuba', 23.113, -82.366], ['San Juan', 'Puerto Rico', 18.466, -66.106], ['Santo Domingo', 'República Dominicana', 18.486, -69.931], ['Caracas', 'Venezuela', 10.48, -66.904], ['Cumaná', 'Venezuela', 10.456, -64.167], ['Cartagena', 'Colombia', 10.391, -75.479], ['Ciudad de Panamá', 'Panamá', 8.983, -79.519], ['Veracruz', 'México', 19.174, -96.134]]
  .map(([name, region, lat, lon], i) => ({ id: `l-${i + 1}`, name, region, lat, lon }));
const OLD = PLACES.slice(0, 7), NEW = PLACES.slice(7);

const people = [], unions = [], documents = [], stories = [];
const date = (y, gen) => (gen > 8 || rnd() < 0.18 ? `~${y}` : gen > 6 || rnd() < 0.25 ? String(y) : `${y}-${pad(int(1, 12))}-${pad(int(1, 28))}`);
function person(gen, sex, surname, year) {
  const old = year < 1760 ? rnd() < 0.85 : rnd() < 0.12;
  const given = gen === 0 ? 'Persona' : `${pick(sex === 'M' ? MEN : WOMEN)}${rnd() < 0.35 ? ` ${pick(sex === 'M' ? MEN : WOMEN)}` : ''}`;
  const p = { id: `p-${people.length + 1}`, given, surname: gen === 0 ? 'de Ejemplo' : surname, sex, birth: { date: date(year, gen), place: pick(old ? OLD : NEW).id }, parents: [], events: [] };
  if (gen < 2) p.living = true;
  else p.death = { date: date(year + int(38, 84), gen), place: old && rnd() < 0.7 ? p.birth.place : pick(NEW).id };
  if (gen > 1 && rnd() < 0.4) p.occupation = pick(TRADES);
  if (gen > 1 && old && NEW.some((x) => x.id === p.death.place)) p.events.push({ type: 'migration', date: `~${year + int(18, 36)}`, place: p.death.place, title: 'Cruza el Atlántico' });
  p.gen = gen;
  people.push(p);
  return p;
}
const root = person(0, 'M', 'de Ejemplo', 1988);
const surnameOf = new Map([[root.id, 'Aldana']]);
for (let i = 0; i < people.length; i++) {
  const child = people[i], gen = child.gen + 1;
  if (gen > 13) continue;
  const chance = gen <= 4 ? 1 : gen <= 7 ? 0.86 : gen <= 10 ? 0.72 : 0.58;
  const year = +child.birth.date.replace('~', '').slice(0, 4);
  const pair = ['M', 'F'].map((sex) => {
    if (rnd() > chance) return null;
    const p = person(gen, sex, sex === 'M' ? surnameOf.get(child.id) ?? child.surname : pick(SURNAMES), year - int(21, sex === 'M' ? 40 : 34));
    surnameOf.set(p.id, p.surname);
    child.parents.push({ id: p.id, role: sex === 'M' ? 'father' : 'mother', status: gen < 7 ? 'confirmed' : rnd() < 0.72 ? 'probable' : 'hypothesis' });
    return p;
  });
  if (pair[0] && pair[1]) unions.push({ id: `u-${unions.length + 1}`, partners: pair.map((p) => p.id), date: String(year - 1), place: child.birth.place });
}
// Dos primos que se casaron: la misma persona aparece por dos ramas.
const late = people.filter((p) => p.gen === 6 && p.sex === 'M');
const twin = people.find((p) => p.gen === 5 && p.parents[0] && p.parents[0].id !== late[0].id && Math.abs(+p.birth.date.replace('~', '').slice(0, 4) - +late[0].birth.date.replace('~', '').slice(0, 4) - 30) < 12);
if (twin) { const u = unions.find((x) => x.partners.includes(twin.parents[0].id) && x.partners.includes(twin.parents[1]?.id)); twin.parents[0].id = late[0].id; if (u) unions.splice(unions.indexOf(u), 1); }
// Hermanos y tíos cercanos.
for (const p of people.filter((x) => x.gen <= 2)) for (let k = int(1, 2); k > 0; k--) {
  const y = +p.birth.date.replace('~', '').slice(0, 4) - int(1, 4), s = person(Math.max(p.gen, 1), pick(['M', 'F']), p.surname === 'de Ejemplo' ? 'Aldana' : p.surname, y);
  s.parents = p.parents.map((l) => ({ ...l })); s.living = p.living;
  if (s.living) delete s.death;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function sheet(title) {
  const w = 900, h = int(0, 2) ? 1240 : 640, tone = pick(['#efe3c2', '#e9dfc9', '#f2ead6', '#e3d6b4']), ink = pick(['#3a2a1c', '#2e2622', '#44331f']);
  let lines = '';
  for (let y = 170; y < h - 150; y += 44) {
    let x = 90, d = `M${x} ${y}`;
    const end = rnd() < 0.15 ? 500 : w - 90;
    while (x < end) { const step = int(7, 15); d += rnd() < 0.14 ? ` m${step + 8} 0` : ` q${step / 2} ${-int(4, 22)} ${step} ${int(-3, 3)}`; x += step + (rnd() < 0.05 ? 8 : 0); }
    lines += `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${(1.3 + rnd()).toFixed(1)}" stroke-linecap="round" opacity=".8"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${tone}"/><rect x="16" y="16" width="${w - 32}" height="${h - 32}" fill="none" stroke="#a8946a" stroke-opacity=".4"/><text x="90" y="105" font-family="Georgia,serif" font-style="italic" font-size="34" fill="${ink}">${esc(title)}</text>${lines}<g transform="rotate(-9 ${w - 260} ${h - 90})"><rect x="${w - 430}" y="${h - 130}" width="330" height="62" fill="none" stroke="#7a4b8c" stroke-width="3" opacity=".7"/><text x="${w - 265}" y="${h - 89}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="25" fill="#7a4b8c" opacity=".8">EJEMPLO FICTICIO</text></g></svg>`;
}
const KINDS = [['bautismo', 'Bautismo de'], ['matrimonio', 'Matrimonio de'], ['defuncion', 'Entierro de'], ['notarial', 'Venta de tierras de'], ['censo', 'Padrón con la casa de'], ['pasaje', 'Licencia de embarque de']];
await rm(dir, { recursive: true, force: true });
await mkdir(path.join(dir, 'media'), { recursive: true });
const place = new Map(PLACES.map((p) => [p.id, p]));
const adults = people.filter((p) => p.gen >= 2);
for (let i = 0; i < 96; i++) {
  const p = adults[Math.floor((i / 96) ** 1.4 * adults.length)], [type, lead] = KINDS[i % KINDS.length];
  const y = +p.birth.date.replace('~', '').slice(0, 4), when = type === 'bautismo' ? y : type === 'defuncion' ? +p.death.date.replace('~', '').slice(0, 4) : y + int(22, 36);
  const title = `${lead} ${p.given} ${p.surname}`, file = `ejemplo-${i + 1}.svg`, town = place.get(p.birth.place);
  await writeFile(path.join(dir, 'media', file), sheet(title));
  const doc = {
    id: `d-${i + 1}`, type, title, date: String(when), place: town.id, file, people: [p.id, ...(type === 'bautismo' ? p.parents.map((l) => l.id) : [])],
    archive: `Archivo inventado de ${town.name}`, ref: `Libro ${int(1, 30)}, folio ${int(1, 240)}`, language: 'es',
    summary: `Documento de muestra. En un caso real, aquí se explica en pocas líneas qué dice el papel y por qué importa para ${p.given}.`,
    regions: [{ label: 'Nombre', x: 0.08, y: 0.06, w: 0.7, h: 0.06 }, { label: `Fecha: ${when}`, x: 0.08, y: 0.24, w: 0.84, h: 0.1 }, { label: 'Testigos', x: 0.08, y: 0.55, w: 0.84, h: 0.12 }],
    transcription: { original: `En la ciudad de ${town.name}, año de ${when}, pareció presente ${p.given} ${p.surname}, vezino della, e dixo [[que dava|lectura dudosa]] su poder cumplido…`, es: `En la ciudad de ${town.name}, en el año ${when}, compareció ${p.given} ${p.surname}, vecino de ella, y dijo [[que daba|lectura dudosa: la tinta está corrida]] su poder cumplido…`, note: 'Texto inventado. Las palabras subrayadas marcan lecturas dudosas.' },
  };
  if (i >= 6) doc.compare = [`d-${i - 5}`];
  documents.push(doc);
  const target = type === 'defuncion' ? p.death : type === 'bautismo' ? p.birth : null;
  if (target) target.docs = [...(target.docs ?? []), doc.id];
  if (type === 'bautismo') for (const l of p.parents) l.docs = [doc.id];
  if (i % 3 === 0 && type !== 'defuncion') stories.push({ id: `s-${stories.length + 1}`, date: String(when), title: pick(['Un viaje sin regreso', 'La casa de la esquina', 'Dos firmas y una cruz', 'El año de la sequía', 'Tres padrinos', 'Una herencia repartida']), body: `Relato de muestra sobre ${p.given} ${p.surname} en ${town.name}. Cada historia de la cronología nace de un documento concreto y enlaza a las personas que aparecen en él.`, people: [p.id], docs: [doc.id], place: town.id });
}
const [a, b, c] = [adults[0], adults[4], adults[9]];
const chapters = [['La casa de los abuelos', a, 'Rama paterna'], ['Los que cruzaron el mar', b, 'Rama materna'], ['Papeles y silencios', c, 'Lo que falta']].map(([title, p, branch], i) => ({
  id: `c-${i + 1}`, title, branch, date: p.birth.date, people: [p.id], docs: [`d-${i * 7 + 1}`, `d-${i * 7 + 2}`],
  body: `Este capítulo es ficticio. Sirve para mostrar cómo se lee el relato de la familia a partir de [${p.given}](persona:${p.id}).\n\nCada afirmación importante lleva una nota que abre el documento del que sale.[^d-${i * 7 + 1}] Si algo no se sabe, el texto lo dice.\n\n> «Y no firmó porque dixo no saber.»\n\nCuando dos papeles se contradicen, se cuentan los dos.[^d-${i * 7 + 2}] *Nada se rellena con imaginación.*`,
}));
for (const p of people) { delete p.gen; if (!p.events.length) delete p.events; }
for (const p of people) for (const l of p.parents) if (l.status === 'confirmed' && !l.docs) l.docs = ['d-1'];
const data = { meta: { title: 'Familia de ejemplo', root: root.id, demo: true }, people, unions, documents, places: PLACES, stories, chapters };
for (const [name, value] of Object.entries(data)) await writeFile(path.join(dir, `${name}.json`), `${JSON.stringify(value, null, 1)}\n`);
const errors = validate(data).filter((f) => f.level === 'error');
console.log(`Datos de ejemplo: ${people.length} personas, ${documents.length} documentos (${errors.length} errores de coherencia).`);
for (const e of errors.slice(0, 5)) console.log('  ', e.message);
