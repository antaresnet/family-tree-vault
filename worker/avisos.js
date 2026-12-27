// Correos a quien administra: cuando alguien pide entrar y cuando el vigía ve algo raro. Nunca frenan nada: si el correo falla, queda en Errores.
import { ownersOf } from './access.js';
import { complain } from './libro.js';

/** Avisos de solicitudes al día. El formulario es público: nadie debe poder llenar el buzón de quien administra. */
const DAILY = 10;
// El nombre lo escribe un desconocido: solo letras, para que no pueda meter un enlace en el correo.
const letters = (name) => name.replace(/[^\p{L}\p{M}'’ -]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Alguien';

/** Manda un correo a quien administra. Dice si ha salido. Cloudflare solo entrega a correos verificados en la cuenta: vale el primero de OWNERS que acepte. */
export async function mail(env, subject, text, what) {
  if (!env.MAIL || !env.MAIL_FROM) return false;
  const owners = ownersOf(env); let why = '';
  for (const to of owners) { try { await env.MAIL.send({ from: { email: env.MAIL_FROM, name: env.NAME || 'Árbol familiar' }, to, subject, text }); return true; } catch (e) { why += `\n${e.code ?? ''} ${e.message}`; } }
  await complain(env, { email: owners[0], role: 'owner' }, 'error', `No se pudo mandar ${what}${why}`);
  return false;
}

export async function notify(env, name) {
  try {
    if (!env.MAIL || !env.MAIL_FROM) return;
    const since = new Date(Date.now() - 86400e3).toISOString(), { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM requests WHERE last_at >= ?1').bind(since).first();
    if (n > DAILY) return;
    const who = letters(name), last = n === DAILY ? '\n\nHoy ya han llegado muchas solicitudes. No te mandaré más avisos hasta mañana: míralas en el panel.' : '';
    await mail(env, `${who} pide entrar en el árbol`, `${who} pide entrar en el árbol de la familia.\n\nMira quién dice ser y decide aquí:\n${env.SITE}#/invitar\n\nCualquiera puede escribir ahí el nombre que quiera. Antes de aprobar, confirma por teléfono o WhatsApp que el correo es suyo.${last}\n\nEste correo se manda solo. No hace falta contestarlo.`, 'el aviso de una solicitud');
  } catch (e) { console.error('Aviso sin mandar:', e.stack ?? e); }
}
