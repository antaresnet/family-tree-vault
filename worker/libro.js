// Cada cambio y su anotación en el registro se guardan juntos, en una sola transacción: o los dos o ninguno.
import { COLLECTIONS } from '../public/lib/model.js';
import { ownersOf } from './access.js';
import { applyPatch, checkFamily, hasLoop, LEVELS, ONLY_ADMIN, stricter, toPatch } from '../public/lib/permisos.js';

// Un texto enviado a D1 no puede pasar de 2 MB: los guardados grandes van en trozos.
const CHUNK = 15e5, MAX_FAMILY_OPS = 60, DAILY_CHANGES = 500, DAILY_ERRORS = 100;
export const fail = (status, message) => Object.assign(new Error(message), { status });
export const now = () => new Date().toISOString();
const mark = (kind) => `${kind}-${crypto.randomUUID().slice(0, 13)}`;

/* ---------- quién es quién ---------- */
/** Ficha de quien llama: qué persona del árbol es y qué puede hacer. Quien administra siempre puede todo. */
export async function member(env, me) {
  const [row, cap] = await env.DB.batch([env.DB.prepare('SELECT person, level, last_at FROM members WHERE email = ?1').bind(me.email), env.DB.prepare("SELECT value FROM meta WHERE key = '#cap'")]);
  const mine = row.results[0], limit = cap.results[0]?.value ?? 'editar';
  // Se entra por invitación: sin fila propia no se pasa, aunque Cloudflare haya abierto la puerta.
  return { ...me, person: mine?.person ?? null, seen: mine?.last_at || null, invited: !!mine, level: me.role === 'owner' ? 'editar' : !mine || mine.level === 'fuera' ? 'fuera' : stricter(mine.level, limit) };
}
const REST = 30 * 6e4, STEP = 5 * 6e4;
/** Apunta que alguien está mirando el árbol, como mucho cada cinco minutos. Volver tras media hora sin mirar es otra visita, y queda en el registro. */
export async function arrive(env, me) {
  const at = now(), away = me.seen ? Date.parse(at) - Date.parse(me.seen) : Infinity;
  if (away < STEP) return;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO members (email, first_at, last_at) VALUES (?1, ?2, ?2) ON CONFLICT (email) DO UPDATE SET last_at = excluded.last_at, first_at = CASE WHEN first_at = \'\' THEN excluded.first_at ELSE first_at END').bind(me.email, at),
    ...(away > REST ? [entry(env, me, { kind: 'entrar', detail: me.seen ? null : 'Primera vez' })] : []),
  ]);
}
export const MAIL = /^[^\s@<>"',;:()[\]\\]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
/** Invita un correo, o vuelve a dejar entrar a quien ya no podía. Si ese correo había pedido acceso, su solicitud queda aprobada. Devuelve el correo tal como queda apuntado. */
export async function invite(env, me, { email, person = null, level = 'editar' }) {
  const mail = String(email ?? '').trim().toLowerCase();
  if (mail.length > 200 || !MAIL.test(mail)) throw fail(400, 'Ese correo no parece completo. Revísalo.');
  if (ownersOf(env).includes(mail)) throw fail(400, 'Ese correo ya administra el árbol: no hace falta invitarlo.');
  if (!Object.hasOwn(LEVELS, level) || level === 'fuera') throw fail(400, 'Permiso desconocido');
  if (person !== null && (typeof person !== 'string' || !(await env.DB.prepare("SELECT 1 AS si FROM items WHERE collection = 'people' AND id = ?1").bind(person).first()))) throw fail(404, 'Esa persona ya no está en el árbol');
  const old = await env.DB.prepare('SELECT person, level FROM members WHERE email = ?1').bind(mail).first();
  const settle = env.DB.prepare("UPDATE requests SET status = 'aprobada', closed_at = ?2 WHERE email = ?1 AND status <> 'aprobada'").bind(mail, now());
  if (old && old.level !== 'fuera') { await settle.run(); return mail; }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO members (email, person, level, first_at, last_at) VALUES (?1, ?2, ?3, '', '') ON CONFLICT (email) DO UPDATE SET level = excluded.level, person = COALESCE(excluded.person, person)").bind(mail, person, level),
    entry(env, me, { kind: 'invitar', id: mail, before: old?.level ?? null, after: level, detail: person }), settle,
  ]);
  return mail;
}
export async function identifyAs(env, me, email, person) {
  if (person !== null && person !== '' && !(await env.DB.prepare("SELECT 1 AS si FROM items WHERE collection = 'people' AND id = ?1").bind(person).first())) throw fail(404, 'Esa persona ya no está en el árbol');
  const old = await env.DB.prepare('SELECT person FROM members WHERE email = ?1').bind(email).first();
  if (!old && email !== me.email) throw fail(404, 'Ese correo no está invitado');
  if (old && old.person === person) return;
  const at = now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO members (email, person, first_at, last_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT (email) DO UPDATE SET person = excluded.person').bind(email, person, at),
    entry(env, me, { kind: 'identidad', id: email, before: old?.person ?? null, after: person }),
  ]);
}
export async function limit(env, me, { email, level, cap }) {
  const asked = level ?? cap;
  if (!Object.hasOwn(LEVELS, asked) || (cap && cap === 'fuera')) throw fail(400, 'Permiso desconocido');
  if (cap) {
    const old = (await env.DB.prepare("SELECT value FROM meta WHERE key = '#cap'").first())?.value ?? 'editar';
    return env.DB.batch([env.DB.prepare("INSERT INTO meta (key, value) VALUES ('#cap', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(cap), entry(env, me, { kind: 'permiso', before: old, after: cap })]);
  }
  if (ownersOf(env).includes(String(email).toLowerCase())) throw fail(400, 'Ese correo administra el árbol: siempre puede todo.');
  const old = await env.DB.prepare('SELECT level FROM members WHERE email = ?1').bind(String(email)).first();
  if (!old) throw fail(404, 'Ese correo no está invitado');
  return env.DB.batch([env.DB.prepare('UPDATE members SET level = ?2 WHERE email = ?1').bind(email, level), entry(env, me, { kind: 'permiso', id: email, before: old.level, after: level })]);
}

/* ---------- registro ---------- */
const cut = (v, max) => (v == null ? null : String(v).slice(0, max));
/** Una anotación suelta: visitas, permisos, errores… */
export const entry = (env, me, { kind, tx = mark('t'), collection = null, id = null, before = null, after = null, detail = null, at = now() }) => env.DB.prepare('INSERT INTO log (at, email, role, person, tx, kind, collection, id, before, after, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)').bind(at, me.email, me.role, me.person ?? null, tx, kind, collection, id, before, after, cut(detail, 4000));
/** Errores e intentos rechazados. Con tope diario: nadie debe poder llenar el registro a base de fallos. */
export async function complain(env, me, kind, detail) {
  try {
    const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM log WHERE email = ?1 AND at >= ?2 AND kind IN ('error', 'rechazado', 'pantalla')").bind(me.email, now().slice(0, 10)).first();
    if (today.n < DAILY_ERRORS) await entry(env, me, { kind, detail }).run();
  } catch (e) { console.error('No se pudo anotar el error', e.message); }
}

/* ---------- cambios ---------- */
const key = (c, id) => `${c}/${id}`;
const checkId = (c, id) => { if (!COLLECTIONS.includes(c)) throw fail(400, 'Colección desconocida'); if (typeof id !== 'string' || !/^[\w-]{1,120}$/.test(id)) throw fail(400, 'Identificador no válido'); };

/**
 * Aplica los cambios de `me`. Admite { collection, item } (ficha entera), { collection, id, set, was } (solo lo que cambia),
 * { collection, remove } y { meta }. `also` son consultas que van en la misma transacción; `detail` queda en el registro.
 */
export async function commit(env, me, ops, { also = () => [], detail = null } = {}) {
  if (!Array.isArray(ops) || !ops.length) throw fail(400, 'No hay cambios que guardar');
  if (me.role !== 'owner') {
    if (me.level !== 'editar') throw fail(403, 'Ahora mismo no puedes cambiar el árbol. Cuéntalo en el formulario.');
    if (ops.length > MAX_FAMILY_OPS) throw fail(413, 'Son demasiados cambios de una vez');
  }
  // Si alguien guarda en el mismo instante, la transacción se anula sola y se vuelve a intentar sobre lo último.
  for (let turn = 0; ; turn++) {
    const { queries, tx } = await prepare(env, me, ops, detail);
    try { await env.DB.batch([...queries, ...also(tx)]); return tx; } catch (e) {
      if (!/malformed json/i.test(e.message)) throw e;
      if (turn >= 9) throw fail(409, 'Hay varias personas guardando a la vez. Prueba otra vez en un momento.');
      // Una espera al azar, cada vez mayor, para que no vuelvan a coincidir.
      await new Promise((r) => setTimeout(r, Math.random() * 40 * (turn + 1)));
    }
  }
}

async function prepare(env, me, ops, detail) {
  const at = now(), tx = mark('t'), family = me.role !== 'owner', wanted = new Set();
  for (const op of ops) {
    if (op?.meta && typeof op.meta === 'object') { if (family) throw fail(403, 'El nombre y el centro del árbol solo los cambia quien lo administra.'); continue; }
    const id = op?.remove ?? op?.id ?? op?.item?.id;
    checkId(op?.collection, id);
    if (op.remove && family) throw fail(403, ONLY_ADMIN);
    if (op.set || family) wanted.add(key(op.collection, id));
  }
  const [version, found, today] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM meta WHERE key = '#version'"),
    env.DB.prepare("SELECT i.collection, i.id, i.json FROM json_each(?1) o JOIN items i ON i.collection = substr(o.value, 1, instr(o.value, '/') - 1) AND i.id = substr(o.value, instr(o.value, '/') + 1)").bind(JSON.stringify([...wanted])),
    env.DB.prepare("SELECT COUNT(*) AS n FROM log WHERE email = ?1 AND at >= ?2 AND kind IN ('crear', 'cambiar')").bind(me.email, at.slice(0, 10)),
  ]);
  if (family && today.results[0].n >= DAILY_CHANGES) throw fail(429, 'Por hoy ya has cambiado muchísimo. Sigue mañana, por favor.');
  const current = new Map(found.results.map((r) => [key(r.collection, r.id), JSON.parse(r.json)])), last = new Map(), metas = [], refs = new Set();
  for (const op of ops) {
    if (op.meta) { metas.push(...Object.entries(op.meta).filter(([k]) => /^\w{1,40}$/.test(k))); continue; }
    const c = op.collection, id = op.remove ?? op.id ?? op.item.id, k = key(c, id), before = last.has(k) ? last.get(k).item : current.get(k) ?? null;
    if (family && op.item && before) throw fail(409, 'Esa ficha ya existe. Vuelve a cargar la página.');
    const item = op.remove ? null : op.set ? applyPatch(before, op) : op.item;
    if (family) for (const r of checkFamily(c, before, item)) refs.add(r);
    last.set(k, { c, id, item });
  }
  if (family) await checkLinks(env, last, refs);

  const queries = [], base = version.results[0]?.value ?? '0';
  // Con la versión que se leyó. Si ya es otra, json() recibe algo mal escrito a propósito y D1 anula la transacción entera.
  queries.push(env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('#version', '0')"), env.DB.prepare("UPDATE meta SET value = CASE WHEN value = ?1 THEN CAST(CAST(value AS INTEGER) + 1 AS TEXT) ELSE json('{' || value) END WHERE key = '#version'").bind(base));
  for (const [k, v] of metas) {
    const text = JSON.stringify(v ?? null);
    queries.push(
      env.DB.prepare("INSERT INTO log (at, email, role, person, tx, kind, collection, id, before, after, detail) SELECT ?1, ?2, ?3, ?4, ?5, 'cambiar', 'meta', ?6, (SELECT value FROM meta WHERE key = ?6), ?7, ?8 WHERE ?7 IS NOT (SELECT value FROM meta WHERE key = ?6)").bind(at, me.email, me.role, me.person ?? null, tx, k, text, detail),
      env.DB.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, text),
    );
  }
  let chunk = [], size = 0;
  const flush = () => {
    if (!chunk.length) return;
    const list = JSON.stringify(chunk);
    if (list.length > 19e5) throw fail(413, 'Una de las fichas es demasiado larga');
    queries.push(
      env.DB.prepare("INSERT INTO log (at, email, role, person, tx, kind, collection, id, before, after, detail) SELECT ?2, ?3, ?4, ?5, ?6, CASE WHEN i.json IS NULL THEN 'crear' WHEN o.j IS NULL THEN 'quitar' ELSE 'cambiar' END, o.c, o.id, i.json, o.j, ?7 FROM (SELECT key AS k, json_extract(value, '$.c') AS c, json_extract(value, '$.id') AS id, json_extract(value, '$.json') AS j FROM json_each(?1)) o LEFT JOIN items i ON i.collection = o.c AND i.id = o.id WHERE i.json IS NOT o.j ORDER BY o.k").bind(list, at, me.email, me.role, me.person ?? null, tx, detail),
      env.DB.prepare("DELETE FROM items WHERE EXISTS (SELECT 1 FROM json_each(?1) o WHERE json_extract(o.value, '$.json') IS NULL AND items.collection = json_extract(o.value, '$.c') AND items.id = json_extract(o.value, '$.id'))").bind(list),
      env.DB.prepare("INSERT INTO items (collection, id, json, at, who) SELECT json_extract(value, '$.c'), json_extract(value, '$.id'), json_extract(value, '$.json'), ?2, ?3 FROM json_each(?1) WHERE json_extract(value, '$.json') IS NOT NULL ON CONFLICT (collection, id) DO UPDATE SET json = excluded.json, at = excluded.at, who = excluded.who").bind(list, at, me.email),
    );
    chunk = []; size = 0;
  };
  for (const { c, id, item } of last.values()) {
    const json = item && JSON.stringify(item), n = (json?.length ?? 0) * 1.2 + 200;
    if (size + n > CHUNK) flush();
    chunk.push({ c, id, json }); size += n;
  }
  flush();
  return { queries, tx };
}

/** Lo que se menciona tiene que existir, y nadie puede acabar siendo antepasado de sí mismo. */
async function checkLinks(env, last, refs) {
  const missing = [...refs].filter((r) => !last.get(r)?.item);
  if (missing.length) {
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM json_each(?1) o JOIN items i ON i.collection = substr(o.value, 1, instr(o.value, '/') - 1) AND i.id = substr(o.value, instr(o.value, '/') + 1)").bind(JSON.stringify(missing)).all();
    if (results[0].n < missing.length) throw fail(409, 'Se menciona a alguien o algo que ya no está en el árbol. Vuelve a cargar la página.');
  }
  const touched = [...last.values()].filter((x) => x.c === 'people' && x.item?.parents?.length);
  if (!touched.length) return;
  const { results } = await env.DB.prepare("SELECT id, json_extract(json, '$.parents') AS parents FROM items WHERE collection = 'people' AND json_array_length(json, '$.parents') > 0").all();
  const links = new Map(results.map((r) => [r.id, JSON.parse(r.parents).map((l) => l.id)]));
  for (const x of touched) links.set(x.id, x.item.parents.map((l) => l.id));
  if (hasLoop(links, touched.map((x) => x.id))) throw fail(400, 'Así alguien acabaría siendo su propio antepasado. Revisa a quién has elegido.');
}

/** Devuelve las fichas de un guardado a como estaban. Si alguien las ha tocado después, no se pisa: se avisa. */
export async function undo(env, me, tx) {
  const { results: rows } = await env.DB.prepare("SELECT kind, collection, id, before, after, detail FROM log WHERE tx = ?1 AND kind IN ('crear', 'cambiar', 'quitar') ORDER BY n DESC").bind(tx).all();
  if (!rows.length) throw fail(404, 'Ese cambio no está en el registro');
  if (await env.DB.prepare("SELECT 1 AS si FROM log WHERE detail = ?1 AND kind IN ('crear', 'cambiar', 'quitar') LIMIT 1").bind(`deshace:${tx}`).first()) throw fail(409, 'Ese cambio ya estaba deshecho');
  const made = rows.filter((r) => r.kind === 'crear'), keys = JSON.stringify(rows.map((r) => key(r.collection, r.id)));
  for (const r of made) {
    const used = await env.DB.prepare("SELECT 1 AS si FROM items WHERE instr(json, ?1) > 0 AND NOT EXISTS (SELECT 1 FROM json_each(?2) o WHERE o.value = items.collection || '/' || items.id) LIMIT 1").bind(JSON.stringify(r.id), keys).first();
    if (used) throw fail(409, 'Otras fichas ya usan lo que se añadió en este cambio. Deshaz antes esos cambios, o corrígelo a mano desde la ficha.');
  }
  const ops = [];
  for (const r of rows) {
    if (r.collection === 'meta') ops.push({ meta: { [r.id]: JSON.parse(r.before ?? 'null') } });
    else if (r.kind === 'crear') {
      const live = await env.DB.prepare('SELECT json FROM items WHERE collection = ?1 AND id = ?2').bind(r.collection, r.id).first();
      if (live && live.json !== r.after) throw fail(409, 'Lo que se añadió ha cambiado después. Deshaz antes los cambios más recientes de esa ficha.');
      if (live) ops.push({ collection: r.collection, remove: r.id });
    } else if (r.kind === 'quitar') ops.push({ collection: r.collection, item: JSON.parse(r.before) });
    else { const patch = r.after && toPatch(r.collection, JSON.parse(r.after), JSON.parse(r.before)); if (patch) ops.push(patch); }
  }
  if (!ops.length) throw fail(409, 'No queda nada que deshacer en ese cambio');
  const aporte = /^aporte:(a-[\w-]+)$/.exec(rows[0].detail ?? '')?.[1];
  try { return await commit(env, me, ops, { detail: `deshace:${tx}`, also: () => (aporte ? [env.DB.prepare("UPDATE aportes SET status = 'descartado', closed_at = ?2 WHERE id = ?1").bind(aporte, now())] : []) }); } catch (e) {
    throw e.status === 409 && /mientras escribías/.test(e.message) ? fail(409, 'Esa ficha ha cambiado después. Deshaz antes los cambios más recientes.') : e;
  }
}
