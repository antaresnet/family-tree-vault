// Habla con Cloudflare mediante su programa oficial, wrangler, con la sesión que haya abierto quien administra.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, stop } from './instancia.mjs';

const env = () => ({ ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', NO_COLOR: '1' });
function command(args, config) {
  const npm = process.env.npm_execpath;
  if (!npm) throw stop('Ejecútalo con npm: npm run nube -- …  o  npm run publicar -- …');
  return [npm, 'exec', '--yes', '--package=wrangler@4', '--', 'wrangler', ...args, ...(config ? ['--config', config] : [])];
}
/** Ejecuta una orden y devuelve lo que escribe. */
export async function wrangler(args, config) {
  const r = await promisify(execFile)(process.execPath, command(args, config), { encoding: 'utf8', maxBuffer: 256e6, cwd: ROOT, env: env() })
    .catch((e) => { throw stop(`wrangler no ha podido: ${(e.stderr || e.stdout || e.message || '').trim().split('\n').slice(-12).join('\n')}`); });
  return r.stdout;
}
/** La misma orden a la vista: para publicar y para escribir un secreto, que así solo lo ve wrangler. */
export const show = (args, config) => new Promise((done, failed) => {
  const job = spawn(process.execPath, command(args, config), { stdio: 'inherit', cwd: ROOT, env: env() });
  job.on('error', failed); job.on('exit', (code) => (code ? failed(stop('wrangler no ha terminado bien. No se ha seguido con el resto.')) : done()));
});
