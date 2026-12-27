// Prepara y publica tu árbol en Cloudflare a partir de instancia/config.json. Los datos no se tocan: van aparte, con `npm run nube`.
//   npm run preparar                    crea tu configuración la primera vez; después la revisa
//   npm run publicar                    pasa las pruebas y publica el árbol y la portada
//   npm run publicar -- arbol|portada   solo una de las dos partes
//   npm run publicar -- tablas          crea en la base de datos lo que falte
//   npm run publicar -- secreto NOMBRE  guarda un secreto: lo escribes tú y no pasa por ningún archivo
//   … --ensayo                          lo mismo sin publicar nada
import { spawn } from 'node:child_process';
import { access, cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { show, wrangler } from './cloudflare.mjs';
import { backup } from './copia.mjs';
import { CONFIG, EXAMPLE, OWN, prepare, readConfig, ROOT, stop, TREE } from './instancia.mjs';

const node = (...args) => new Promise((done, failed) => spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit' }).on('error', failed).on('exit', (code) => (code ? failed(stop('Las pruebas fallan: no se publica nada hasta que pasen.')) : done())));
const git = (...args) => new Promise((done) => spawn('git', args, { cwd: ROOT, stdio: 'ignore' }).on('error', () => done(false)).on('exit', (code) => done(!code)));
const SECRETS = { OWNERS: 'los correos de quien administra, separados por comas', DOOR_TOKEN: 'la llave que abre y cierra la regla «Familia»', WATCH_TOKEN: 'la llave con la que el vigía lee las estadísticas' };
/** Lo que aún falta, dicho con lo que deja de funcionar mientras tanto. */
export function missing(c) {
  const cf = c.cloudflare;
  return [
    !cf.cuenta && 'cloudflare.cuenta: sin ella se publica en la cuenta de la sesión que esté abierta.',
    !(cf.equipo && cf.audiencia) && 'cloudflare.equipo y cloudflare.audiencia: sin las dos, el árbol no se abre a nadie.',
    !cf.reglaFamilia && 'cloudflare.reglaFamilia: hay que añadir cada correo invitado a mano en Cloudflare.',
    !c.portada && 'portada: no hay página de bienvenida ni «Pedir acceso».',
    !c.remitente && 'remitente: no salen avisos por correo.',
    !cf.copias && 'cloudflare.copias: esta carpeta, instancia/, solo existe en este equipo. Se arregla con: npm run copia -- crear',
    !cf.zona && 'cloudflare.zona: el vigía solo mira lo que pasa dentro del árbol.',
  ].filter(Boolean);
}

async function ready() {
  // El aviso de privacidad se activa solo en cada copia del repositorio.
  await git('config', 'core.hooksPath', '.githooks');
  if (!(await access(CONFIG).then(() => true, () => false))) {
    await mkdir(path.join(OWN, 'portada'), { recursive: true }); await cp(EXAMPLE, CONFIG);
    return console.log('He creado instancia/config.json. Escribe ahí los datos de tu familia y repite: npm run preparar\nQué va en cada sitio: docs/despliegue.md');
  }
  const c = await readConfig(), left = missing(c);
  await prepare(c);
  console.log(`Configuración correcta: https://${c.arbol}/${c.portada ? ` y https://${c.portada}/` : ''}`);
  if (left.length) console.log(`\nPor completar en instancia/config.json (puedes ir por partes):\n${left.map((x) => `- ${x}`).join('\n')}`);
}
async function publish(args) {
  const trial = args.includes('--ensayo'), [what, name] = args.filter((a) => a !== '--ensayo'), c = await readConfig(), { tree, home } = await prepare(c);
  if (what === 'tablas') { if (!trial) await wrangler(['d1', 'execute', TREE, '--remote', '--yes', '--file', path.join(ROOT, 'worker', 'schema.sql')], tree); return console.log(trial ? 'Ensayo: no se ha tocado la base de datos.' : 'Base de datos al día. Solo se ha añadido lo que faltaba.'); }
  if (what === 'secreto') {
    if (!Object.hasOwn(SECRETS, name ?? '')) throw stop(`Di qué secreto: npm run publicar -- secreto NOMBRE\n${Object.entries(SECRETS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`);
    return trial ? console.log('Ensayo: no se ha guardado nada.') : show(['secret', 'put', name], tree);
  }
  if (what && !['arbol', 'portada'].includes(what)) throw stop(`No conozco «${what}». Puede ser: arbol, portada, tablas o secreto.`);
  if (what === 'portada' && !home) throw stop('No hay portada: falta tu dominio en «portada», en instancia/config.json.');
  await node('--test', 'test/*.test.mjs');
  // Antes de cambiar nada, por si hubiera que volver atrás.
  if (!trial) await backup();
  const deploy = (config) => show(['deploy', ...(trial ? ['--dry-run'] : [])], config);
  // Primero el árbol: la portada está unida a él y sin él no se puede publicar.
  if (what !== 'portada') await deploy(tree);
  if (home && what !== 'arbol') await deploy(home);
  console.log(trial ? '\nEnsayo terminado: no se ha publicado nada.' : '\nPublicado. Los datos no se han tocado.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [task, ...rest] = process.argv.slice(2);
  try { await (task === 'preparar' ? ready() : publish(rest)); } catch (e) { console.error(e.expected ? e.message : e); process.exitCode = 1; }
}
