// El vigía: cada cinco minutos mira si alguien ataca el sitio y, si es así, avisa por correo a quien administra con los pasos a seguir.
// Solo mira y avisa: nunca cambia nada en Cloudflare. Las cifras del tráfico las da Cloudflare con el secreto WATCH_TOKEN, que solo sabe leer estadísticas.
// En los correos no va nada que pueda escribir un atacante: ni direcciones de páginas ni nombres de programas, solo cifras, países e IP.
import { mail } from './avisos.js';
import { now } from './libro.js';

/** Quien llega al programa sin haber pasado por la puerta de Cloudflare. No debería ocurrir nunca. */
export const NOBODY = { email: '(sin pase)', role: 'nadie', person: null };
const MINUTE = 6e4, HOUR = 60 * MINUTE, SPAN = 10, LATE = 3, CALM = 30 * MINUTE, MAX_MAILS = 8;
// Un sitio pequeño recibe unas 2.000 peticiones al día y algún barrido de un solo robot, de 200 o 300 rechazadas. Eso lo tiene cualquier página y no pide hacer nada: por eso el listón está bastante más arriba.
/** En diez minutos: desde cuántas peticiones es un pico, si además son cinco veces más de lo normal; y desde cuántas es un ataque serio. */
const SPIKE = { refused: 1000, total: 5000 }, HUGE = { refused: 5000, total: 30000 }, TIMES = 5;

/** 0: normal. 1: pico. 2: ataque serio. */
export function judge(seen, usual) {
  const over = (k) => seen[k] >= Math.max(SPIKE[k], usual[k] * TIMES);
  if (!over('refused') && !over('total')) return 0;
  return seen.refused >= HUGE.refused || seen.total >= HUGE.total ? 2 : 1;
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z', host = (url) => new URL(url).host;
async function graph(env, fields, variables) {
  const names = Object.keys(variables).map((k) => `$${k}: Time!`).join(', ');
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { authorization: `Bearer ${env.WATCH_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: `query ($zone: string!, ${names}) { viewer { zones(filter: { zoneTag: $zone }) { ${fields} } } }`, variables: { zone: env.ZONE_ID, ...variables } }) });
  const out = await res.json().catch(() => null), zone = out?.data?.viewer?.zones?.[0];
  if (!zone) throw new Error(`Cloudflare no da las cifras (${res.status}) ${String(out?.errors?.[0]?.message ?? '').slice(0, 200)}`);
  return zone;
}
const GROUP = 'count dimensions { edgeResponseStatus clientRequestHTTPHost }';
/** Peticiones de los últimos diez minutos y lo normal en diez minutos según el día anterior. Rechazadas: las que Cloudflare o el sitio no han atendido y, en el árbol, las que se han quedado en la puerta. */
async function traffic(env, at) {
  const to = at - LATE * MINUTE, from = to - SPAN * MINUTE, tree = host(env.SITE);
  const zone = await graph(env, `last: httpRequestsAdaptiveGroups(limit: 500, filter: { datetime_geq: $from, datetime_lt: $to }) { ${GROUP} } day: httpRequestsAdaptiveGroups(limit: 500, filter: { datetime_geq: $since, datetime_lt: $from }) { ${GROUP} }`, { since: iso(from - 24 * HOUR), from: iso(from), to: iso(to) });
  const add = (rows, slots) => {
    const sum = (list) => Math.round(list.reduce((n, r) => n + r.count, 0) / slots);
    return { total: sum(rows), refused: sum(rows.filter(({ dimensions: d }) => (d.edgeResponseStatus >= 400 && d.edgeResponseStatus < 500) || (d.clientRequestHTTPHost === tree && d.edgeResponseStatus === 302))) };
  };
  return { ...add(zone.last, 1), usual: add(zone.day, 24 * 60 / SPAN), from, to };
}
const COUNTRY = new Intl.DisplayNames('es', { type: 'region' });
const country = (code) => { try { return COUNTRY.of(code); } catch { return code === 'T1' ? 'red Tor' : 'país desconocido'; } };
/** De dónde vienen. Si no se puede saber, el aviso sale igual. */
async function origins(env, { from, to }) {
  try {
    const { top } = await graph(env, 'top: httpRequestsAdaptiveGroups(limit: 3, orderBy: [count_DESC], filter: { datetime_geq: $from, datetime_lt: $to }) { count dimensions { clientIp clientCountryName } }', { from: iso(from), to: iso(to) });
    return top.filter((r) => /^[0-9a-f:.]{3,45}$/i.test(r.dimensions.clientIp)).map((r) => `- ${r.dimensions.clientIp} (${country(r.dimensions.clientCountryName)}): ${many(r.count)}`).join('\n');
  } catch { return ''; }
}

/* ---------- lo que se escribe ---------- */
const many = (n) => n.toLocaleString('es', { useGrouping: 'always' });
const BYE = '\n\nEste correo se manda solo. No hace falta contestarlo.';
const panel = (env, view) => `${env.SITE}#/registro${view ? `?ver=${view}` : ''}`;
const steps = (env, zone) => `1. Abre https://dash.cloudflare.com/${env.ACCOUNT_ID}/${zone}\n2. A la derecha, baja hasta «Quick Actions» y activa «Under Attack Mode».\n3. Abre https://${zone}/ y comprueba que carga. Antes saldrá unos segundos una pantalla que comprueba el navegador: es lo normal, y a la familia también le saldrá.`;
function alarm(env, level, seen, from) {
  const zone = host(env.HOME);
  return [level > 1 ? `Ataque a ${zone}: activa «Under Attack Mode»` : `Actividad sospechosa en ${zone}`,
    `En los últimos diez minutos han llegado ${many(seen.total)} peticiones; lo normal son unas ${many(seen.usual.total)}. Se han rechazado ${many(seen.refused)}.${from ? `\n\nDe dónde vienen más:\n${from}` : ''}\n\n${level > 1 ? 'Es un ataque serio. Haz esto ahora:' : 'Si el sitio va lento o las cifras siguen subiendo, haz esto:'}\n\n${steps(env, zone)}\n\nQue haya muchas peticiones no quiere decir que alguien haya entrado: sin invitación, la puerta no deja pasar. ${level > 1 ? '' : 'Si va a más, te escribo otra vez. '}Cuando se calme te aviso, para que lo quites.${BYE}`];
}
const calm = (env, state) => [`Ya ha pasado: ${host(env.HOME)} vuelve a estar tranquilo`, `Llevamos media hora con el tráfico normal. En el peor momento se rechazaron ${many(state.peak)} peticiones en diez minutos.\n\nSi activaste «Under Attack Mode», ya puedes quitarlo en el mismo sitio:\nhttps://dash.cloudflare.com/${env.ACCOUNT_ID}/${host(env.HOME)}${BYE}`];
const hello = (env, seen) => ['El vigía de tu sitio ya está en marcha', `Desde ahora miro ${host(env.HOME)} y el árbol cada cinco minutos. Si hay un pico de actividad maliciosa te escribo a este correo con los pasos para activar «Under Attack Mode», y otra vez cuando pase.\n\nAhora mismo todo está tranquilo: ${many(seen.total)} peticiones en los últimos diez minutos, ${many(seen.refused)} rechazadas.\n\nPuedes ver cómo va en el panel:\n${panel(env)}${BYE}`];
const OWN = {
  puerta: (env) => ['Revisa la puerta del árbol', `Están llegando al árbol peticiones que no han pasado por la puerta de Cloudflare. El programa las rechaza y nadie ha visto nada, pero la puerta debería haberlas parado antes.\n\nMira en Cloudflare, en Zero Trust › Access controls › Applications, que la aplicación del árbol siga ahí y con su regla. Los intentos están en:\n${panel(env, 'errores')}${BYE}`],
  cuenta: (env) => ['Una cuenta invitada hace cosas raras', `Desde una cuenta invitada han llegado muchos intentos no permitidos en pocos minutos. Puede ser un fallo del programa, o que otra persona esté usando ese correo.\n\nMira cuál es:\n${panel(env, 'errores')}\n\nSi no te cuadra, quítale el acceso en «Personas»: se corta al momento y se lo puedes devolver después.${BYE}`],
  ciego: (env) => ['El vigía no puede ver el tráfico', `Hace más de una hora que Cloudflare no me da las cifras del sitio, así que no te avisaría de un ataque. Lo más probable es que la llave WATCH_TOKEN haya caducado o se haya borrado.\n\nEl motivo exacto está en el panel, en «Vigilancia»:\n${panel(env)}${BYE}`],
};

/** Una ronda. Lo que se ve queda en `meta`, en la clave #vigia, y es lo que enseña el panel. */
export async function watch(env, at = Date.now()) {
  const [kept, log] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM meta WHERE key = '#vigia'"),
    // Solo las últimas anotaciones: leer el registro entero cada cinco minutos gastaría la cuota de la base de datos.
    env.DB.prepare("SELECT email, COUNT(*) AS n FROM log WHERE n > (SELECT COALESCE(MAX(n), 0) - 600 FROM log) AND at >= ?1 AND kind = 'rechazado' GROUP BY email").bind(new Date(at - SPAN * MINUTE).toISOString()),
  ]);
  const old = JSON.parse(kept.results[0]?.value ?? '{}'), state = { level: 0, ...old, told: { ...old.told }, sent: (old.sent ?? []).filter((x) => x > at - 24 * HOUR), at: now(), on: !!(env.WATCH_TOKEN && env.ZONE_ID) };
  const tell = async ([subject, text], free) => {
    if (!free && state.sent.length >= MAX_MAILS) return false;
    const ok = await mail(env, subject, text, 'un aviso del vigía');
    if (ok) state.sent.push(at);
    return ok;
  };
  const once = async (what, rest) => { if (at - (state.told[what] ?? 0) > rest && (await tell(OWN[what](env)))) state.told[what] = at; };

  if (state.on) {
    try {
      const seen = await traffic(env, at);
      // Mientras dura un ataque, lo normal es lo de antes de empezar: si no, el propio ataque acabaría pareciendo normal.
      if (state.level) seen.usual = state.usual;
      const level = judge(seen, seen.usual);
      Object.assign(state, { total: seen.total, refused: seen.refused, blind: undefined, why: undefined });
      if (level) {
        if (!state.level) Object.assign(state, { usual: seen.usual, since: at, peak: 0, warned: 0 });
        state.level = Math.max(level, state.level); state.last = at; state.peak = Math.max(state.peak, seen.refused);
        if (level > state.warned && (await tell(alarm(env, level, seen, await origins(env, seen))))) state.warned = level;
      } else if (state.level && at - state.last >= CALM) {
        // Lo que se avisó se cierra siempre, aunque ya se hayan mandado muchos correos hoy.
        if (!state.warned || (await tell(calm(env, state), true))) Object.assign(state, { level: 0, warned: 0, usual: undefined, since: undefined, last: undefined, peak: undefined });
      } else if (!state.level && !state.told.hola && (await tell(hello(env, seen)))) state.told.hola = at;
    } catch (e) {
      console.error('El vigía no ve el tráfico:', e.message);
      state.why = e.message; state.blind ??= at;
      if (at - state.blind > HOUR) await once('ciego', 24 * HOUR);
    }
  }
  const tries = (who) => log.results.filter((r) => (r.email === NOBODY.email) === who).reduce((n, r) => Math.max(n, r.n), 0);
  if (tries(true) >= 3) await once('puerta', 6 * HOUR);
  if (tries(false) >= 20) await once('cuenta', 6 * HOUR);
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('#vigia', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(state)).run();
  return state;
}
