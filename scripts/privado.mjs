// Vigila que nada de tu familia llegue al repositorio. Se ejecuta solo antes de cada commit (.githooks) y con `npm run privado`.
// Mira lo que git guardaría, no lo que hay en la carpeta. Tiene dos redes:
//   - siempre: carpetas que no pueden estar, correos, llaves e identificadores de Cloudflare;
//   - si existe `instancia/`: además, tus dominios, identificadores y correos, y los nombres y apellidos de data/people.json.
// `instancia/privado.json`: { "buscar": ["otra palabra"], "permitir": ["ana"] }. «permitir» es para nombres corrientes que también usan los ejemplos inventados.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLE, OWN, ROOT } from './instancia.mjs';

const BANNED = /^(data|demo-data|instancia|\.salida)\/|(^|\/)(CLAUDE\.local\.md|\.wrangler|\.dev\.vars|\.env)|\.(ged|sql\.gz|sqlite|db)$/i;
const BINARY = /\.(webp|jpe?g|png|gif|avif|ico|pdf)$/i, VENDOR = /^public\/vendor\//;
const RULES = [
  // Los dominios de ejemplo están reservados para esto y no son de nadie.
  ['un correo', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, (m) => /@([\w-]+\.)*(example\.(com|org|net)|ejemplo\.(com|org)|users\.noreply\.github\.com|tudominio\.org)$|\.example$|^noreply@anthropic\.com$|^git@github\.com$/i.test(m)],
  ['un identificador de Cloudflare', /(?<![0-9a-f])[0-9a-f]{32}(?:[0-9a-f]{32})?(?![0-9a-f])/gi, () => false],
  ['un identificador', /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi, (m) => /^0{8}-/.test(m)],
  ['una dirección de Access', /[a-z0-9-]+\.cloudflareaccess\.com/gi, (m) => /^(tu-equipo|equipo-inventado|equipo-ejemplo|otro)\./i.test(m)],
  ['una llave', /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_|github_pat_|sk-|xox[abp]-|AKIA|cf[a-z]{2}_)[A-Za-z0-9_-]{16,}/g, () => false],
];
const flat = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'san', 'santa', 'y']);

/** Lo que hay que buscar de esta familia: `words`, nombres sueltos; `bits`, trozos que no deben salir en ningún sitio. Lo que sigue como en el ejemplo no es de nadie. */
export function secretsOf(config = {}, people = [], own = {}, example = {}) {
  const allowed = new Set((own.permitir ?? []).map(flat)), words = new Set(), bits = new Set((own.buscar ?? []).map(flat));
  const values = (x) => { const c = x.cloudflare ?? {}; return [x.nombre, x.portada, x.arbol, x.contacto, x.remitente, c.cuenta, c.zona, c.equipo, c.audiencia, c.reglaFamilia].filter(Boolean).map(flat); }, sample = values(example);
  for (const v of values(config)) if (!sample.includes(v)) bits.add(v);
  for (const p of people) for (const w of `${p.given ?? ''} ${p.surname ?? ''}`.split(/[^\p{L}]+/u)) { const f = flat(w); if (f.length > 2 && !SMALL.has(f) && !allowed.has(f)) words.add(f); }
  return { words, bits };
}
/** Lo que no debería estar en un archivo: [línea, qué es, qué pone]. */
export function scan(name, text, { words, bits }, rules = RULES) {
  if (BANNED.test(name)) return [[0, 'un archivo que no va en el repositorio', name]];
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const [what, form, fine] of rules) for (const [m] of line.matchAll(form)) if (!fine(m)) found.push([i + 1, what, m]);
    const low = flat(line);
    for (const b of bits) if (low.includes(b)) found.push([i + 1, 'un dato tuyo', b]);
    // Los nombres propios, solo con mayúscula: «rosa» o «cruz» también son palabras. El mapa y las ciudades son listas públicas.
    if (words.size && !VENDOR.test(name) && !name.endsWith('gazetteer.js')) for (const [m] of line.matchAll(/\p{Lu}\p{L}{2,}/gu)) if (words.has(flat(m))) found.push([i + 1, 'un nombre de tu familia', m]);
  });
  return found;
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256e6 });
const read = async (file, empty) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return empty; throw e; } };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const about = process.argv.indexOf('--mensaje'), own = secretsOf(await read(path.join(OWN, 'config.json'), {}), await read(path.join(ROOT, 'data', 'people.json'), []), await read(path.join(OWN, 'privado.json'), {}), await read(EXAMPLE, {}));
  const bad = [], check = (name, text) => { for (const [line, what, m] of scan(name, text, own)) bad.push(`${name}${line ? `:${line}` : ''}  ${what}: ${m}`); };
  let count = 0;
  if (about > 0) check('el mensaje del commit', (await readFile(process.argv[about + 1], 'utf8')).split('\n').filter((l) => !l.startsWith('#')).join('\n'));
  else {
    // Lo que está preparado para el commit, tal como quedaría guardado, aunque el archivo ya sea otro.
    for (const name of git('-c', 'core.quotepath=false', 'ls-files', '--cached').split('\n').filter(Boolean)) { count++; check(name, BINARY.test(name) ? '' : git('show', `:${name}`)); }
    // La firma también se publica. Aquí solo se busca lo tuyo: con qué correo firma cada cual es cosa suya.
    if (own.bits.size) for (const [, what, m] of scan('', git('var', 'GIT_AUTHOR_IDENT').replace(/ \d+ [+-]\d+\s*$/, ''), own, [])) bad.push(`quien firma el commit  ${what}: ${m}`);
  }
  if (bad.length) { console.error(`Alto: esto no puede ir al repositorio.\n${bad.slice(0, 40).join('\n')}${bad.length > 40 ? `\n… y ${bad.length - 40} más` : ''}\n\nCámbialo por algo inventado o pásalo a instancia/. Si es un nombre corriente de un ejemplo, añádelo a «permitir» en instancia/privado.json.`); process.exitCode = 1; }
  else if (about < 0) console.log(`Nada tuyo en los ${count} archivos del repositorio.${own.words.size ? ` Buscados: ${own.words.size} nombres y ${own.bits.size} datos.` : ' No hay instancia/ aquí: solo se ha mirado lo general.'}`);
}
