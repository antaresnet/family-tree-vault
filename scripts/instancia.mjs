// Une el programa, que es de todos, con lo propio de cada familia: `instancia/` (fuera del repositorio).
// De ahí salen las dos configuraciones de Cloudflare y la portada ya escrita, en `.salida/`, que se puede borrar siempre.
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OWN = path.join(ROOT, 'instancia'), CONFIG = path.join(OWN, 'config.json'), EXAMPLE = path.join(ROOT, 'instancia.ejemplo.json'), OUT = path.join(ROOT, '.salida');
/** El Worker, la base de datos y el almacén se llaman igual en todas las cuentas. */
export const TREE = 'arbol-familiar';
const DATE = '2026-12-01';

export const stop = (message) => Object.assign(new Error(message), { expected: true });

const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/, MAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i, HEX = /^[0-9a-f]{32}$/;
const RULES = {
  nombre: [/^.{2,80}$/, 'el nombre que sale en la pestaña y al compartir el enlace', true], titulo: [/^.{2,40}$/, 'el título grande de la portada', true], dibujo: [/^.{20,200}$/, 'qué se ve en el dibujo, para quien no puede verlo (20 letras o más)', true],
  pais: [/^[a-z]{2}_[A-Z]{2}$/, 'idioma y país, como es_ES o es_MX', true], arbol: [HOST, 'la dirección del árbol, sin https:// ni barras', true], portada: [HOST, 'tu dominio, sin https:// ni barras'],
  contacto: [MAIL, 'el correo que verá la familia'], remitente: [MAIL, 'el correo que firma los avisos'],
  'cloudflare.cuenta': [HEX, 'el «Account ID»: 32 letras y números'], 'cloudflare.zona': [HEX, 'el «Zone ID»: 32 letras y números'], 'cloudflare.equipo': [/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/, 'https://tu-equipo.cloudflareaccess.com'],
  'cloudflare.audiencia': [/^[0-9a-f]{64}$/, 'el «Audience» de la aplicación: 64 letras y números'], 'cloudflare.reglaFamilia': [/^[0-9a-f-]{36}$/, 'el identificador de la regla «Familia»'], 'cloudflare.workerPortada': [/^[a-z0-9][a-z0-9-]{1,50}$/, 'minúsculas, números y guiones'], 'cloudflare.copias': [/^(?!arbol-familiar$)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'el almacén de las copias: minúsculas, números y guiones, y nunca el de las fotos'],
};
/** La configuración completa, con lo que falte vacío. Se para si algo no puede ser. */
export function clean(raw) {
  const get = (key) => String(key.split('.').reduce((o, k) => o?.[k], raw) ?? '').trim(), wrong = [];
  for (const [key, [form, about, needed]] of Object.entries(RULES)) { const v = get(key); if (v ? !form.test(v) : needed) wrong.push(`- ${key}: ${about}`); }
  if (wrong.length) throw stop(`Revisa instancia/config.json:\n${wrong.join('\n')}`);
  const c = { cloudflare: {} };
  for (const key of Object.keys(RULES)) { const [a, b] = key.split('.'); if (b) c[a][b] = get(key); else c[a] = get(key); }
  c.cloudflare.workerPortada ||= 'arbol-portada';
  if (c.arbol.endsWith('.workers.dev') && (c.portada || c.remitente || c.cloudflare.zona)) throw stop('Sin dominio propio no hay portada, avisos por correo ni vigía: deja vacíos «portada», «remitente» y «cloudflare.zona» en instancia/config.json.');
  if (c.cloudflare.zona && !c.portada) throw stop('Para que el vigía mire el tráfico («cloudflare.zona») hace falta la portada: escribe tu dominio en «portada», en instancia/config.json.');
  return c;
}
export async function readConfig(file = CONFIG) {
  let text;
  try { text = await readFile(file, 'utf8'); } catch { throw stop('Todavía no hay configuración. Créala con: npm run preparar'); }
  try { return clean(JSON.parse(text)); } catch (e) { throw e.expected ? e : stop(`${path.relative(ROOT, file)} no es un JSON válido: ${e.message}`); }
}

const some = (list) => Object.fromEntries(Object.entries(list).filter(([, v]) => v));
/** Configuración de wrangler para el árbol. Aquí no va ninguna contraseña ni el correo con el que se administra: son secretos del Worker. */
export function treeConfig(c, up = '..') {
  const cf = c.cloudflare, own = !c.arbol.endsWith('.workers.dev');
  return {
    name: TREE,
    // Fijada para que nunca se publique en otra cuenta aunque cambie la sesión.
    ...some({ account_id: cf.cuenta }),
    main: `${up}/worker/entrada.js`, compatibility_date: DATE,
    // Con dominio, solo por su dominio: la dirección workers.dev sería otra puerta, y a esa no le llega «Under Attack Mode». Tampoco hay direcciones de prueba.
    workers_dev: !own, ...(own && { routes: [{ pattern: c.arbol, custom_domain: true }] }), preview_urls: false,
    // El Worker comprueba quién eres antes de entregar cualquier archivo.
    assets: { directory: `${up}/public`, binding: 'ASSETS', run_worker_first: true, html_handling: 'none', not_found_handling: 'none' },
    d1_databases: [{ binding: 'DB', database_name: TREE }], r2_buckets: [{ binding: 'MEDIA', bucket_name: TREE }],
    // Avisos a quien administra (worker/avisos.js). Con el plan gratuito, Cloudflare solo entrega a los correos verificados de la cuenta.
    ...(c.remitente && { send_email: [{ name: 'MAIL', allowed_sender_addresses: [c.remitente] }] }),
    // TEAM_DOMAIN y POLICY_AUD dicen quién guarda la puerta: vacíos, el árbol no se abre a nadie. ACCOUNT_ID y DOOR_POLICY, qué regla cambia la pantalla «Invitar».
    vars: some({ NAME: c.nombre, SITE: `https://${c.arbol}/`, HOME: c.portada && `https://${c.portada}/`, CONTACT: c.contacto, MAIL_FROM: c.remitente, TEAM_DOMAIN: cf.equipo, POLICY_AUD: cf.audiencia, ACCOUNT_ID: cf.cuenta, DOOR_POLICY: cf.reglaFamilia, ZONE_ID: cf.zona }),
    // Seiscientas peticiones por minuto y persona; guardar cuenta por diez. Nadie mira el árbol tan deprisa.
    ratelimits: [{ name: 'FRENO', namespace_id: '261227', simple: { limit: 600, period: 60 } }],
    // El vigía (worker/vigia.js) mira cada cinco minutos si hay un ataque.
    triggers: { crons: ['*/5 * * * *'] },
    observability: { enabled: true },
  };
}
/** Configuración de wrangler para la portada: archivos y un formulario. Sin base de datos, sin fotos y sin secretos. */
export function homeConfig(c, up = '../..') {
  return {
    name: c.cloudflare.workerPortada, main: `${up}/portada/worker.js`, ...some({ account_id: c.cloudflare.cuenta }), compatibility_date: DATE,
    workers_dev: false, preview_urls: false, routes: [{ pattern: c.portada, custom_domain: true }],
    assets: { directory: './public', binding: 'ASSETS', not_found_handling: '404-page', run_worker_first: ['/pedir'] },
    // Su única unión con el árbol: una ranura por la que solo se puede dejar una solicitud (worker/entrada.js). Por ahí no se lee nada.
    services: [{ binding: 'SOLICITUDES', service: TREE, entrypoint: 'Solicitudes' }],
    // Cinco envíos por minuto desde el mismo sitio.
    ratelimits: [{ name: 'FRENO', namespace_id: '261226', simple: { limit: 5, period: 60 } }],
    observability: { enabled: true },
  };
}

const safe = (v) => v.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
/** Pone los datos de la familia en una página. Un hueco sin dato es un error: nunca se publica a medias. */
export const fill = (text, c, name = 'la plantilla') => text.replace(/\{\{(\w+)\}\}/g, (_, key) => { if (typeof c[key] !== 'string' || !c[key]) throw stop(`Falta «${key}» para escribir ${name}.`); return safe(c[key]); });

/** Escribe la portada en `to`: las páginas del programa con los datos de la familia y, si los hay, sus propios dibujos. */
export async function writeHome(c, to, own = path.join(OWN, 'portada')) {
  const from = path.join(ROOT, 'portada', 'public'), names = await readdir(from), mine = await readdir(own).catch(() => []);
  // Solo se cambian dibujos que ya existen: así nada de `instancia/` acaba publicado por descuido.
  const odd = mine.filter((n) => !names.includes(n) || !/\.(webp|jpg|png|svg)$/.test(n));
  if (odd.length) throw stop(`En instancia/portada solo pueden ir dibujos con el mismo nombre que los de portada/public. Sobra: ${odd.join(', ')}`);
  await rm(to, { recursive: true, force: true }); await mkdir(to, { recursive: true });
  for (const name of names) {
    if (/\.html$|^_redirects$/.test(name)) await writeFile(path.join(to, name), fill(await readFile(path.join(from, name), 'utf8'), c, name));
    else await cp(path.join(mine.includes(name) ? own : from, name), path.join(to, name));
  }
}
/** Deja en `out` todo lo que hace falta para publicar. Devuelve dónde está cada configuración. */
export async function prepare(c, { out = OUT, own } = {}) {
  const tree = path.join(out, 'wrangler.json'), home = path.join(out, 'portada', 'wrangler.json'), show = (v) => `${JSON.stringify(v, null, 2)}\n`;
  const up = (from) => path.relative(from, ROOT).replaceAll('\\', '/');
  await mkdir(path.dirname(home), { recursive: true });
  await writeFile(tree, show(treeConfig(c, up(out))));
  if (!c.portada) return { tree, home: null };
  await writeHome(c, path.join(out, 'portada', 'public'), own);
  await writeFile(home, show(homeConfig(c, up(path.dirname(home)))));
  return { tree, home };
}
