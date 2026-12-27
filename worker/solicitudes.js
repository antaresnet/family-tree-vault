// Quien no está invitado puede pedir acceso desde la portada. Aquí solo se apunta: nadie entra hasta que lo aprueba quien administra.
// Lo que llega lo ha escrito un desconocido. Se limpia, se recorta y nunca se contesta si ese correo ya estaba invitado.
import { ownersOf } from './access.js';
import { notify } from './avisos.js';
import { entry, fail, MAIL, now } from './libro.js';

/** Con tantas esperando, casi seguro que es un abuso: se deja de apuntar hasta que se revisen. */
const FULL = 100;
// Fuera lo que no se ve: con esos caracteres se puede hacer pasar un correo o un nombre por otro.
const clean = (v, max) => String(v ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
const line = (v, max) => clean(String(v ?? '').replace(/\s+/g, ' '), max);

/** Apunta una solicitud. Devuelve { ok: true } o { field, error } con lo que hay que corregir. `later` deja el aviso para después de contestar: así no tarda más ni se nota nada por fuera. */
export async function ask(env, sent, later = () => {}) {
  const name = line(sent?.name, 80), email = line(sent?.email, 300).toLowerCase(), about = clean(sent?.about, 500);
  if (name.length < 2) return { field: 'nombre', error: 'Escribe tu nombre y tu apellido.' };
  if (email.length > 200 || !MAIL.test(email)) return { field: 'correo', error: 'Ese correo no parece completo. Revísalo.' };
  if (about.length < 3) return { field: 'familia', error: 'Cuenta de quién eres familia, para saber quién eres.' };
  const [old, waiting] = await env.DB.batch([env.DB.prepare('SELECT status FROM requests WHERE email = ?1').bind(email), env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'nueva'")]);
  if (old.results[0]?.status !== 'nueva' && waiting.results[0].n >= FULL) return { error: 'Ahora mismo hay muchas solicitudes esperando. Prueba dentro de unos días, o avisa a tu familiar.' };
  // Una fila por correo. Si ya estaba aprobada y lo vuelve a pedir, es que algo no va: vuelve a la lista. Una rechazada no molesta otra vez.
  await env.DB.prepare("INSERT INTO requests (email, name, about, first_at, last_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (email) DO UPDATE SET name = excluded.name, about = excluded.about, last_at = excluded.last_at, times = times + 1, status = CASE status WHEN 'aprobada' THEN 'nueva' ELSE status END, closed_at = CASE status WHEN 'aprobada' THEN NULL ELSE closed_at END").bind(email, name, about, now()).run();
  // Solo se avisa si es nueva: insistir no manda otro correo.
  if (!old.results[0] || old.results[0].status === 'aprobada') later(notify(env, name));
  return { ok: true };
}

/** Las que esperan y las rechazadas. `owner`: ese correo ya administra el árbol. */
export async function requests(env) {
  const { results } = await env.DB.prepare("SELECT email, name, about, first_at AS first, last_at AS last, times, status FROM requests WHERE status <> 'aprobada' ORDER BY last_at DESC LIMIT 300").all(), owners = ownersOf(env);
  return results.map((r) => ({ ...r, owner: owners.includes(r.email) }));
}
/** Rechaza una solicitud. No se borra: se puede aprobar más tarde. Aprobar es invitar (`invite`, en libro.js). */
export async function reject(env, me, email) {
  const old = await env.DB.prepare('SELECT status FROM requests WHERE email = ?1').bind(email).first();
  if (!old) throw fail(404, 'Esa solicitud ya no existe');
  if (old.status !== 'nueva') return;
  await env.DB.batch([env.DB.prepare("UPDATE requests SET status = 'rechazada', closed_at = ?2 WHERE email = ?1").bind(email, now()), entry(env, me, { kind: 'solicitud', id: email, before: old.status, after: 'rechazada' })]);
}
