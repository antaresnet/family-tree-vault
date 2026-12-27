// Comprueba quién llama. Cloudflare Access pide el correo y un código; cada petición llega con un pase firmado
// que aquí se verifica (firma, emisor, destinatario y caducidad). Sin configuración completa no entra nadie.
const fail = (status, message) => Object.assign(new Error(message), { status });
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const parse = (part) => JSON.parse(new TextDecoder().decode(bytes(part)));
const HOUR = 36e5;

let cache = { team: '', at: 0, keys: new Map() };
async function keyFor(team, kid) {
  const age = Date.now() - cache.at;
  // Las claves rotan: si llega una desconocida se vuelve a preguntar, pero no más de una vez cada 30 segundos.
  if (cache.team !== team || age > HOUR || (!cache.keys.has(kid) && age > 3e4)) {
    const res = await fetch(`${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw fail(503, 'No se ha podido comprobar tu acceso. Prueba dentro de un momento.');
    const { keys } = await res.json(), next = new Map();
    for (const jwk of keys ?? []) if (jwk.kty === 'RSA') next.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    cache = { team, at: Date.now(), keys: next };
  }
  return cache.keys.get(kid);
}

/** Correos que administran (secreto OWNERS). Puede haber varios, también de la misma persona. Los demás son familiares. */
export const ownersOf = (env) => String(env.OWNERS ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
/** { email, role: 'owner' | 'family' }. Lanza 403 si el pase no vale y 503 si falta configurar el acceso. */
export async function identify(request, env) {
  const team = String(env.TEAM_DOMAIN ?? '').replace(/\/$/, ''), owners = ownersOf(env);
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !env.POLICY_AUD || !owners.length) throw fail(503, 'Este árbol todavía no está listo: falta configurar el acceso.');
  const denied = fail(403, 'No tienes acceso a este árbol. Pide a quien te lo compartió que añada tu correo.');
  const parts = String(request.headers.get('cf-access-jwt-assertion') ?? '').split('.');
  if (parts.length !== 3) throw denied;
  let head, claims, signature;
  try { head = parse(parts[0]); claims = parse(parts[1]); signature = bytes(parts[2]); } catch { throw denied; }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') throw denied;
  const key = await keyFor(team, head.kid);
  if (!key || !(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) throw denied;
  const now = Date.now() / 1000, audience = [claims.aud].flat();
  if (claims.iss !== team || !audience.includes(env.POLICY_AUD) || !(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) throw denied;
  const email = String(claims.email ?? '').toLowerCase();
  if (!email.includes('@')) throw denied;
  return { email, role: owners.includes(email) ? 'owner' : 'family' };
}
