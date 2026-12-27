// El árbol en la nube: misma API que server.mjs, con D1 para los datos, R2 para las fotos y Cloudflare Access en la puerta.
// Quien administra ve y cambia todo. La familia ve el árbol, lo completa y lo corrige según su permiso, y nunca borra. Todo queda en el registro.
import { COLLECTIONS } from '../public/lib/model.js';
import { cleanAporte } from '../public/lib/aportes.js';
import { identify, ownersOf } from './access.js';
import { arrive, commit, complain, entry, fail, identifyAs, invite, limit, member, now, undo } from './libro.js';
import { door } from './puerta.js';
import { APP_CSP, DATA_CSP, HEAD, HSTS, kindOf, mediaCsp, NOT_MEDIA, SAFE, TYPES } from './seguridad.js';
import { reject, requests } from './solicitudes.js';
import { NOBODY, watch } from './vigia.js';

const MAX_JSON = 10e6, MAX_MEDIA = 40e6, DAILY = 150, PAGE = 150;
const CLOUD = { ...SAFE, ...HSTS }, DATA = { ...CLOUD, 'content-security-policy': DATA_CSP, 'cache-control': 'no-store' };

const json = (value, status = 200) => new Response(typeof value === 'string' ? value : JSON.stringify(value), { status, headers: { ...DATA, 'content-type': 'application/json; charset=utf-8' } });

async function readJson(request, max) {
  if (!String(request.headers.get('content-type')).startsWith('application/json')) throw fail(415, 'Se esperaba JSON');
  if (+request.headers.get('content-length') > max) throw fail(413, 'Es demasiado grande');
  const text = await request.text();
  if (text.length > max) throw fail(413, 'Es demasiado grande');
  try { return JSON.parse(text); } catch { throw fail(400, 'JSON no válido'); }
}

/** Todo el árbol como texto JSON. A la familia no se le mandan las notas de investigación del dueño. */
async function readTree(env, me) {
  const field = me.role === 'owner' ? 'json' : "json_remove(json, '$.notes')";
  const [items, meta] = await env.DB.batch([env.DB.prepare(`SELECT collection, ${field} AS json FROM items ORDER BY n`), env.DB.prepare('SELECT key, value FROM meta')]);
  const lists = Object.fromEntries(COLLECTIONS.map((c) => [c, []])), info = { title: 'Árbol familiar', root: null };
  for (const row of items.results) lists[row.collection]?.push(row.json);
  for (const { key, value } of meta.results) if (!key.startsWith('#')) info[key] = JSON.parse(value);
  return `{"meta":${JSON.stringify(info)},${COLLECTIONS.map((c) => `${JSON.stringify(c)}:[${lists[c].join(',')}]`).join(',')}}`;
}

const slug = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'archivo';
/** Mira cómo empieza lo que llega sin guardar el archivo entero en la memoria. `send` lo manda completo a donde se le diga. */
async function peek(body, size) {
  const reader = body.getReader(), chunks = [], head = new Uint8Array(HEAD);
  let have = 0;
  while (have < HEAD) { const { value, done } = await reader.read(); if (done) break; head.set(value.subarray(0, HEAD - have), Math.min(have, HEAD)); chunks.push(value); have += value.length; }
  return { head: head.subarray(0, Math.min(have, HEAD)), drop: () => reader.cancel().catch(() => {}), async send(put) {
    const { readable, writable } = new FixedLengthStream(size), rest = async () => { const w = writable.getWriter(); for (const c of chunks) await w.write(c); w.releaseLock(); reader.releaseLock(); await body.pipeTo(writable); };
    await Promise.all([put(readable), rest()]);
  } };
}
async function upload(request, env, me) {
  let wanted;
  try { wanted = decodeURIComponent(request.headers.get('x-filename') ?? ''); } catch { throw fail(400, 'Nombre de archivo no válido'); }
  const [, base = '', ext = ''] = /^(.*)\.([a-z0-9]+)$/i.exec(wanted) ?? [];
  if (!Object.hasOwn(TYPES, ext.toLowerCase())) throw fail(415, 'Sube una foto (JPG, PNG o WebP) o un PDF');
  const size = +request.headers.get('content-length');
  if (!(size > 0)) throw fail(411, 'El archivo está vacío');
  if (size > MAX_MEDIA) throw fail(413, 'El archivo es demasiado grande (máximo 40 MB)');
  const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM log WHERE email = ?1 AND at >= ?2 AND kind = 'archivo'").bind(me.email, now().slice(0, 10)).first();
  if (me.role !== 'owner' && today.n >= DAILY) throw fail(429, 'Por hoy ya has subido muchísimos archivos. Sigue mañana, por favor.');
  const file = await peek(request.body, size), kind = kindOf(file.head);
  if (!kind) { await file.drop(); throw fail(415, NOT_MEDIA); }
  // El final al azar evita pisar un archivo que ya exista con el mismo nombre, y que se pueda adivinar.
  const name = `${slug(base)}-${crypto.randomUUID().slice(0, 8)}.${kind}`;
  await file.send((all) => env.MEDIA.put(name, all, { httpMetadata: { contentType: TYPES[kind] }, customMetadata: { by: me.email, at: now() } }));
  await entry(env, me, { kind: 'archivo', id: name, detail: `${Math.max(1, Math.round(size / 1024))} KB` }).run();
  return name;
}

async function media(name, env) {
  const type = TYPES[name.split('.').pop()?.toLowerCase()], found = type && /^[\w.-]{1,160}$/.test(name) && (await env.MEDIA.get(name));
  if (!found) throw fail(404, 'No existe');
  return new Response(found.body, { headers: { ...CLOUD, 'content-type': type, 'content-length': String(found.size), 'cache-control': 'private, max-age=86400', 'content-security-policy': mediaCsp(type) } });
}

const showAporte = (row) => ({ ...JSON.parse(row.json), id: row.id, at: row.at, email: row.email, status: row.status, closed: row.closed_at ?? undefined });

/** Quién es cada correo, su rol, qué puede y cuánto ha hecho. Quien administra sale aunque aún no haya entrado. Solo para quien administra. */
async function family(env) {
  const [members, cap, watcher] = await env.DB.batch([
    env.DB.prepare("SELECT m.email, m.person, m.level, m.first_at AS first, m.last_at AS last, (SELECT COUNT(DISTINCT tx) FROM log l WHERE l.email = m.email AND l.kind IN ('crear', 'cambiar', 'quitar')) AS changes FROM members m ORDER BY m.last_at DESC"),
    env.DB.prepare("SELECT value FROM meta WHERE key = '#cap'"), env.DB.prepare("SELECT value FROM meta WHERE key = '#vigia'"),
  ]);
  const owners = ownersOf(env), known = members.results.map((m) => ({ ...m, role: owners.includes(m.email) ? 'owner' : 'family' }));
  return { cap: cap.results[0]?.value ?? 'editar', watch: JSON.parse(watcher.results[0]?.value ?? 'null'), members: [...known, ...owners.filter((x) => !known.some((m) => m.email === x)).map((email) => ({ email, person: null, level: 'editar', first: '', last: '', changes: 0, role: 'owner' }))] };
}
/** Invitados, cómo está la puerta para cada uno y quién pide entrar. Si se pide un cambio en la puerta y falla, se apunta en el registro. */
async function guests(env, me, change) {
  const { state, emails, why } = await door(env, change), [{ members, cap }, asking] = await Promise.all([family(env), requests(env)]);
  if (why) await complain(env, me, 'error', `La puerta no responde\n${why}`);
  const known = new Set(members.map((m) => m.email));
  return { state, cap, requests: asking, guests: members.filter((m) => m.role !== 'owner').map((m) => ({ ...m, open: emails && emails.includes(m.email) })), strays: (emails ?? []).filter((x) => !known.has(x)) };
}
const SHOWN = { cambios: "kind IN ('crear', 'cambiar', 'quitar')", errores: "kind IN ('error', 'rechazado', 'pantalla')", accesos: "kind IN ('entrar', 'identidad', 'permiso', 'archivo', 'invitar', 'solicitud')", todo: '1 = 1' };
/** Una página del registro, de lo más nuevo a lo más viejo. */
async function readLog(env, params) {
  const about = SHOWN[params.get('ver')] ?? SHOWN.cambios, before = +params.get('antes') || 9e15, who = params.get('quien') || null, [collection = null, id = null] = (params.get('ficha') ?? '').split('/').map((x) => x || null);
  const { results } = await env.DB.prepare(`SELECT * FROM log WHERE ${about} AND n < ?1 AND (?2 IS NULL OR email = ?2) AND (?3 IS NULL OR (collection = ?3 AND id = ?4)) ORDER BY n DESC LIMIT ${PAGE}`).bind(before, who, collection, id).all();
  const undone = await env.DB.prepare("SELECT DISTINCT substr(detail, 9) AS tx FROM log WHERE detail >= 'deshace:' AND detail < 'deshace;'").all();
  return { rows: results, undone: undone.results.map((r) => r.tx), more: results.length === PAGE };
}

async function handle(request, env, seen) {
  const url = new URL(request.url), { pathname } = url, route = `${request.method} ${pathname}`;
  let me = await identify(request, env);
  seen.me = me;
  // Nadie mira o escribe tan deprisa: es un programa copiando el árbol o probando cosas. Guardar cuenta por diez.
  const reading = request.method === 'GET' || request.method === 'HEAD';
  if (env.FRENO && !(await env.FRENO.limit({ key: me.email, delta: reading ? 1 : 10 })).success) throw fail(429, 'Vas demasiado rápido. Espera un minuto y prueba otra vez.');
  const ask = `Habla con quien lo administra${env.CONTACT ? `: ${env.CONTACT}` : ''}.`;
  // Las páginas y los programas no llevan datos de nadie; todo lo demás depende del permiso de cada uno.
  if (pathname.startsWith('/api/') || pathname.startsWith('/media/')) me = seen.me = await member(env, me);
  if (me.level === 'fuera') throw Object.assign(fail(403, `${me.invited ? 'Tu acceso a este árbol está en pausa.' : 'A este árbol se entra por invitación, y este correo no la tiene.'} ${ask}`), { ask: !me.invited && env.HOME ? new URL('pedir', env.HOME).href : undefined });
  const owner = () => { if (me.role !== 'owner') throw fail(403, 'Esto solo puede hacerlo quien administra el árbol.'); };
  const helper = () => { if (me.level === 'mirar') throw fail(403, `Ahora mismo solo puedes mirar el árbol. ${ask}`); };
  // Otra web abierta en el navegador no debe poder escribir aquí aprovechando la sesión.
  if (!reading && request.headers.get('origin') !== url.origin) throw fail(403, 'Acceso no permitido');

  if (route === 'GET /api/me') {
    await arrive(env, me);
    return json({ role: me.role, email: me.email, cloud: true, person: me.person, level: me.level, contact: env.CONTACT || null, home: env.HOME || null });
  }
  if (route === 'POST /api/soy') {
    const { person } = await readJson(request, 1e4);
    if (person !== '' && (typeof person !== 'string' || !/^[\w-]{1,120}$/.test(person))) throw fail(400, 'No se entiende quién eres');
    await identifyAs(env, me, me.email, person);
    return json({ person });
  }
  if (route === 'GET /api/data') return json(await readTree(env, me));
  if (route === 'GET /api/version') {
    await arrive(env, me);
    const version = +((await env.DB.prepare("SELECT value FROM meta WHERE key = '#version'").first())?.value ?? 0);
    if (me.role !== 'owner') return json({ version, level: me.level, waiting: 0, news: 0 });
    const [waiting, asking, news] = await env.DB.batch([env.DB.prepare("SELECT COUNT(*) AS n FROM aportes WHERE status = 'nuevo'"), env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'nueva'"), env.DB.prepare("SELECT (SELECT COUNT(DISTINCT tx) FROM log WHERE n > CAST(COALESCE((SELECT value FROM meta WHERE key = '#seen:cambios'), '0') AS INTEGER) AND role = 'family' AND kind IN ('crear', 'cambiar')) AS changes, (SELECT COUNT(DISTINCT tx) FROM log WHERE n > CAST(COALESCE((SELECT value FROM meta WHERE key = '#seen:errores'), '0') AS INTEGER) AND role = 'family' AND kind IN ('error', 'pantalla', 'rechazado')) AS errors")]);
    return json({ version, level: me.level, waiting: waiting.results[0].n, requests: asking.results[0].n, news: news.results[0].changes + news.results[0].errors + asking.results[0].n, changes: news.results[0].changes, errors: news.results[0].errors });
  }
  if (route === 'POST /api/mutate') {
    const { ops } = await readJson(request, me.role === 'owner' ? MAX_JSON : 1e6);
    await commit(env, me, ops);
    return json(await readTree(env, me));
  }
  if (route === 'POST /api/media') { helper(); return json({ file: await upload(request, env, me) }); }
  if (route === 'GET /api/aportes') {
    const query = me.role === 'owner' ? env.DB.prepare('SELECT * FROM aportes ORDER BY n DESC LIMIT 500') : env.DB.prepare('SELECT * FROM aportes WHERE email = ?1 ORDER BY n DESC LIMIT 100').bind(me.email);
    return json((await query.all()).results.map(showAporte));
  }
  if (route === 'POST /api/aportes') {
    helper();
    const item = cleanAporte(await readJson(request, 2e5)), at = now(), id = `a-${crypto.randomUUID().slice(0, 13)}`;
    const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM aportes WHERE email = ?1 AND at >= ?2').bind(me.email, at.slice(0, 10)).first();
    if (today.n >= DAILY) throw fail(429, 'Por hoy ya has mandado muchísimo. Sigue mañana, por favor.');
    await env.DB.prepare('INSERT INTO aportes (id, at, email, json) VALUES (?1, ?2, ?3, ?4)').bind(id, at, me.email, JSON.stringify(item)).run();
    return json({ ...item, id, at, status: 'nuevo' }, 201);
  }
  const one = /^\/api\/aportes\/(a-[\w-]{1,60})$/.exec(pathname);
  if (one && request.method === 'POST') {
    const { status, ops } = await readJson(request, me.role === 'owner' ? MAX_JSON : 1e6);
    if (!['aceptado', 'descartado', 'nuevo'].includes(status)) throw fail(400, 'Estado desconocido');
    const row = await env.DB.prepare('SELECT status, email FROM aportes WHERE id = ?1').bind(one[1]).first();
    // Quien tiene permiso para editar puede pasar al árbol lo que acaba de contar, con las mismas reglas que cualquier cambio suyo.
    if (me.role !== 'owner' && !(row?.email === me.email && row.status === 'nuevo' && status === 'aceptado' && ops?.length)) owner();
    if (!row) throw fail(404, 'Ese aporte ya no existe');
    if (status === 'aceptado' && row.status === 'aceptado') throw fail(409, 'Ese aporte ya estaba aceptado');
    const close = env.DB.prepare('UPDATE aportes SET status = ?2, closed_at = ?3 WHERE id = ?1').bind(one[1], status, status === 'nuevo' ? null : now());
    if (ops?.length) await commit(env, me, ops, { detail: `aporte:${one[1]}`, also: () => [close] }); else await close.run();
    return json(await readTree(env, me));
  }
  if (route === 'GET /api/registro') { owner(); return json(await readLog(env, url.searchParams)); }
  const back = /^\/api\/registro\/(t-[\w-]{1,60})\/deshacer$/.exec(pathname);
  if (back && request.method === 'POST') { owner(); await undo(env, me, back[1]); return json(await readTree(env, me)); }
  if (route === 'GET /api/familia') { owner(); return json(await family(env)); }
  if (route === 'POST /api/familia') {
    owner();
    const change = await readJson(request, 1e4);
    if (Number.isInteger(change.seen)) await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE CAST(excluded.value AS INTEGER) > CAST(meta.value AS INTEGER)").bind(change.of === 'errores' ? '#seen:errores' : '#seen:cambios', String(change.seen)).run();
    else if (typeof change.person === 'string') await identifyAs(env, me, String(change.email), change.person);
    else {
      await limit(env, me, change);
      // Quitar o devolver el acceso también cierra o abre la puerta de Cloudflare.
      if (change.email) await guests(env, me, { [change.level === 'fuera' ? 'close' : 'open']: String(change.email) });
    }
    return json(await family(env));
  }
  if (route === 'GET /api/invitados') { owner(); return json(await guests(env, me)); }
  if (route === 'POST /api/invitados') {
    owner();
    const asked = await readJson(request, 1e4);
    if (asked.reject) { await reject(env, me, String(asked.reject)); return json(await guests(env, me)); }
    // Primero manda la base de datos: quien pierde el acceso deja de entrar aunque Cloudflare tarde o falle.
    if (asked.remove) { await limit(env, me, { email: String(asked.remove), level: 'fuera' }); return json(await guests(env, me, { close: String(asked.remove) })); }
    return json(await guests(env, me, { open: await invite(env, me, asked) }));
  }
  if (route === 'POST /api/error') {
    const { message, stack, page } = await readJson(request, 2e4);
    await complain(env, me, 'pantalla', [message, page, request.headers.get('user-agent'), stack].filter((x) => typeof x === 'string').map((x) => x.slice(0, 1200)).join('\n'));
    return json({ ok: true });
  }
  if (pathname.startsWith('/api/')) throw fail(404, 'No existe');
  if (!reading) throw fail(405, 'Método no permitido');
  if (pathname.startsWith('/media/')) { let name; try { name = decodeURIComponent(pathname.slice(7)); } catch { throw fail(400, 'Nombre no válido'); } return media(name, env); }

  const page = { '/': '/index.html', '/aportar': '/aportar.html' }[pathname] ?? pathname;
  const asset = await env.ASSETS.fetch(new Request(new URL(page, url), { method: request.method, headers: request.headers }));
  const headers = new Headers(asset.headers);
  // «no-transform», solo en las páginas: que Cloudflare no les añada su programa de estadísticas.
  const cache = /html/.test(headers.get('content-type') ?? '') ? 'private, no-cache, no-transform' : 'private, no-cache';
  for (const [k, v] of Object.entries({ ...CLOUD, 'content-security-policy': APP_CSP, 'cache-control': cache })) headers.set(k, v);
  return new Response(asset.body, { status: asset.status, headers });
}

// Contra una avalancha: de quien llega sin pase se anota como mucho una vez cada diez segundos.
let quiet = 0;
export default {
  async fetch(request, env) {
    const seen = {};
    try { return await handle(request, env, seen); } catch (e) {
      const status = e.status ?? 500, message = status === 500 ? 'Algo ha fallado. Prueba otra vez dentro de un momento.' : e.message;
      if (status === 500) console.error(e.stack ?? e);
      const { pathname } = new URL(request.url), about = `${request.method} ${pathname.slice(0, 300)} · ${status}\n${status === 500 ? e.stack ?? e : e.message}`;
      // Los fallos del servidor y los intentos de hacer algo no permitido también quedan en el registro.
      if (seen.me) { if (status === 500 || status === 429 || (request.method !== 'GET' && request.method !== 'HEAD')) await complain(env, seen.me, status === 500 ? 'error' : 'rechazado', about); }
      // Sin pase no se llega hasta aquí: lo para Cloudflare. Si alguien llega, la puerta está mal puesta, y el vigía avisa.
      else if (status === 403 && Date.now() > quiet) { quiet = Date.now() + 1e4; await complain(env, NOBODY, 'rechazado', about); }
      return pathname.startsWith('/api/') ? json({ error: message, ask: e.ask }, status) : new Response(message, { status, headers: { ...DATA, 'content-type': 'text/plain; charset=utf-8' } });
    }
  },
  /** Cada cinco minutos (`triggers`, en scripts/instancia.mjs). */
  async scheduled(event, env) { await watch(env); },
};
