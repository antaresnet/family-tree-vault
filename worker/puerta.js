// La lista de correos de la puerta (la regla «Familia» de Cloudflare Access). Se cambia desde la pantalla «Invitar».
// DOOR_TOKEN es una llave que solo sirve para esa regla: con ella no se puede tocar nada más de la cuenta.
// La puerta es la primera barrera; la segunda es `member` en libro.js, que tampoco deja pasar a quien no esté invitado.
import { ownersOf } from './access.js';

const mailOf = (rule) => rule?.email?.email?.toLowerCase();
const READ_ONLY = ['id', 'uid', 'created_at', 'updated_at', 'app_count', 'reusable', 'precedence'];

async function ask(env, change) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.ACCOUNT_ID}/access/policies/${env.DOOR_POLICY}`, { method: change ? 'PUT' : 'GET', headers: { authorization: `Bearer ${env.DOOR_TOKEN}`, 'content-type': 'application/json' }, body: change && JSON.stringify(change), signal: AbortSignal.timeout(8000) });
  const out = await res.json().catch(() => null);
  if (!res.ok || !out?.result) throw new Error(`Cloudflare respondió ${res.status}: ${(out?.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ').slice(0, 300)}`);
  return out.result;
}
const listOf = (rule) => (rule.include ?? []).map(mailOf).filter(Boolean);

/**
 * Lee la lista y, si hace falta, la cambia: `open` abre a un correo y `close` se la cierra. Lo demás de la regla se deja como está.
 * Devuelve { state: 'lista', emails } o, si no se ha podido, { state: 'sin-llave' | 'fallo', emails: null, why }.
 */
export async function door(env, { open, close } = {}) {
  if (!env.DOOR_TOKEN || !env.DOOR_POLICY || !env.ACCOUNT_ID) return { state: 'sin-llave', emails: null };
  try {
    const rule = await ask(env), now = listOf(rule);
    if (rule.decision !== 'allow') throw new Error('La regla de la puerta ya no es de las que dejan pasar');
    if (!(open && !now.includes(open)) && !(close && now.includes(close))) return { state: 'lista', emails: now };
    const include = [...rule.include.filter((r) => mailOf(r) !== (close ?? open)), ...(open ? [{ email: { email: open } }] : [])];
    // Una regla no puede quedarse vacía: si no queda nadie, se deja a quien administra, que ya podía entrar.
    if (!include.length) include.push({ email: { email: ownersOf(env)[0] } });
    const next = Object.fromEntries(Object.entries(rule).filter(([k, v]) => !READ_ONLY.includes(k) && v !== null));
    const emails = listOf(await ask(env, { ...next, include }));
    if (open ? !emails.includes(open) : emails.includes(close)) throw new Error('Cloudflare no ha guardado el cambio');
    return { state: 'lista', emails };
  } catch (e) { return { state: 'fallo', emails: null, why: String(e.message ?? e) }; }
}
