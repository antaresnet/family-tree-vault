// Nube simulada para probar worker/ sin publicar nada: D1 sobre SQLite, R2 en memoria y pases de Access firmados con una clave inventada.
// También sirve para verla en el navegador:  node test/support/nube-falsa.mjs --data demo-data --port 4340 --rol family
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../worker/index.js';
import { COLLECTIONS } from '../../public/lib/model.js';
import { loadData } from '../../scripts/store.mjs';
import { ask } from '../../worker/solicitudes.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TEAM = 'https://equipo-inventado.cloudflareaccess.com', AUD = 'aud-inventada', OWNER = 'duena@example.com', COUSIN = 'primo@example.com', AUNT = 'tia@example.com';

function fakeD1(db) {
  // node:sqlite no enlaza ?1, ?2… por posición, así que se convierten en parámetros con nombre.
  const statement = (sql, args = []) => {
    const run = () => { const st = db.prepare(sql.replace(/\?(\d+)/g, '$p$1')), named = Object.fromEntries(args.map((v, i) => [`p${i + 1}`, v]).filter(([k]) => new RegExp(`\\?${k.slice(1)}\\b`).test(sql))); return /^\s*SELECT/i.test(sql) ? { results: st.all(named).map((r) => ({ ...r })) } : (st.run(named), { results: [] }); };
    return { bind: (...values) => { if (values.some((v) => v === undefined)) throw new Error('D1 no admite undefined'); if (values.length > 100) throw new Error('D1 no admite más de 100 parámetros'); return statement(sql, values); }, run: async () => run(), all: async () => run(), first: async () => run().results[0] ?? null, now: run };
  };
  return { prepare: statement, async batch(list) { db.exec('BEGIN'); try { const out = list.map((s) => s.now()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
// En Cloudflare existe siempre; en Node, no. Aquí también falla si llega otro tamaño del que se dijo.
globalThis.FixedLengthStream ??= class extends TransformStream { constructor(size) { let n = 0; super({ transform(c, to) { n += c.length; to.enqueue(c); }, flush() { if (n !== size) throw new TypeError('FixedLengthStream: otro tamaño'); } }); } };
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json' };

const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
// Una sola clave para todas las nubes de una misma ejecución: el Worker recuerda las que ya ha pedido.
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);

export async function fakeCloud({ invited = [COUSIN, AUNT] } = {}) {
  const db = new DatabaseSync(':memory:'), files = new Map();
  db.exec(await readFile(path.join(root, 'worker/schema.sql'), 'utf8'));
  for (const email of invited) db.prepare("INSERT INTO members (email, first_at, last_at) VALUES (?, '', '')").run(email);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'clave-1' }, real = globalThis.fetch;
  // La regla «Familia» de Access, como la devuelve Cloudflare. `broken` simula una llave que ya no vale.
  const door = { broken: false, asked: [], rule: { id: 'regla-1', name: 'Familia', decision: 'allow', include: invited.map((email) => ({ email: { email } })), exclude: [], require: [], session_duration: '24h', reusable: true, app_count: 1, created_at: '2026-12-26T00:00:00Z', updated_at: '2026-12-26T00:00:00Z' } };
  const policy = async (init) => {
    door.asked.push(init.method);
    if (door.broken || init.headers.authorization !== 'Bearer llave-inventada') return Response.json({ success: false, errors: [{ code: 10000, message: 'Authentication error' }], result: null }, { status: 403 });
    if (init.method === 'PUT') { const next = JSON.parse(init.body); if (!next.include?.length) return Response.json({ success: false, errors: [{ code: 12130, message: 'include vacío' }], result: null }, { status: 400 }); door.sent = next; door.rule = { ...door.rule, ...next }; }
    return Response.json({ success: true, errors: [], result: door.rule });
  };
  // Las estadísticas de Cloudflare: `traffic.last` y `traffic.day` son listas de [cuántas, respuesta, sitio].
  const traffic = { last: [], day: [], top: [], broken: false, asked: [] }, rows = (list) => list.map(([count, edgeResponseStatus, clientRequestHTTPHost]) => ({ count, dimensions: { edgeResponseStatus, clientRequestHTTPHost } }));
  const graph = (init) => {
    const { query, variables } = JSON.parse(init.body); traffic.asked.push(variables);
    if (traffic.broken || init.headers.authorization !== 'Bearer llave-vigia' || variables.zone !== 'zona-1') return Response.json({ data: null, errors: [{ message: 'not authorized' }] }, { status: 403 });
    return Response.json({ data: { viewer: { zones: [/top:/.test(query) ? { top: traffic.top.map(([count, clientIp, clientCountryName]) => ({ count, dimensions: { clientIp, clientCountryName } })) } : { last: rows(traffic.last), day: rows(traffic.day) }] } }, errors: null });
  };
  // Quien va muy deprisa. `left` es lo que le queda a cada uno; sin tocar, no hay límite.
  const brake = { left: Infinity, spent: [], async limit({ key, delta = 1 }) { brake.spent.push([key, delta]); brake.left -= delta; return { success: brake.left >= 0 }; } };
  globalThis.fetch = async (url, init) => (String(url) === 'https://api.cloudflare.com/client/v4/graphql' ? graph(init) : String(url) === `${TEAM}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : String(url) === 'https://api.cloudflare.com/client/v4/accounts/cuenta-1/access/policies/regla-1' ? policy(init) : real(url, init));
  // El correo de Cloudflare: solo entrega a los verificados, como en el plan gratuito.
  const mail = { sent: [], verified: [OWNER], async send(m) { if (!mail.verified.includes(m.to)) throw Object.assign(new Error('Recipient not verified'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' }); mail.sent.push(m); return { messageId: `m-${mail.sent.length}` }; } };
  const env = {
    NAME: 'Familia Inventada', MAIL: mail, MAIL_FROM: 'avisos@example.com', SITE: 'https://arbol.example/', HOME: 'https://portada.example/', FRENO: brake, ZONE_ID: 'zona-1', WATCH_TOKEN: 'llave-vigia',
    DB: fakeD1(db), TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, OWNERS: `${OWNER}, otra@example.com`, CONTACT: 'contacto@example.com', ACCOUNT_ID: 'cuenta-1', DOOR_POLICY: 'regla-1', DOOR_TOKEN: 'llave-inventada',
    MEDIA: { async put(name, body, options) { files.set(name, { bytes: Buffer.from(await new Response(body).arrayBuffer()), options }); }, async get(name) { const f = files.get(name); return f ? { body: f.bytes, size: f.bytes.length } : null; } },
    ASSETS: { async fetch(req) { const { pathname } = new URL(req.url), file = path.join(root, 'public', pathname); try { return new Response(await readFile(file), { headers: { 'content-type': TYPES[pathname.split('.').pop()] ?? 'application/octet-stream' } }); } catch { return new Response('No existe', { status: 404 }); } } },
  };
  async function pass(email, change = {}, head = {}) {
    const now = Math.floor(Date.now() / 1000), text = `${b64({ alg: 'RS256', kid: 'clave-1', ...head })}.${b64({ iss: TEAM, aud: [AUD], email, iat: now, nbf: now, exp: now + 3600, ...change })}`;
    return `${text}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(text))).toString('base64url')}`;
  }
  const HOST = 'https://arbol.example';
  const call = async (method, url, { as, token, body, headers = {} } = {}) => {
    const jwt = token ?? (as && (await pass(as))), text = body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body);
    return worker.fetch(new Request(HOST + url, { method, body: text, headers: { ...(jwt && { 'cf-access-jwt-assertion': jwt }), ...(method !== 'GET' && { origin: HOST }), ...(text !== undefined && { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }), ...headers } }), env);
  };
  return { env, db, files, door, mail, traffic, brake, pass, call, ask: async (sent) => { const jobs = [], out = await ask(env, sent, (job) => jobs.push(job)); await Promise.all(jobs); return out; }, stop: () => { globalThis.fetch = real; db.close(); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const cloud = await fakeCloud(), port = +arg('port', 4340), dir = path.resolve(root, arg('data', 'demo-data')), data = await loadData(dir);
  await cloud.call('POST', '/api/mutate', { as: OWNER, body: { ops: [{ meta: data.meta }, ...COLLECTIONS.flatMap((collection) => data[collection].map((item) => ({ collection, item })))] } });
  const media = await readdir(path.join(dir, 'media')).catch(() => []);
  for (const name of media) cloud.files.set(name, { bytes: await readFile(path.join(dir, 'media', name)) });
  // Dos desconocidos piden entrar, y uno ya estaba invitado. `--llave no` deja la puerta de Cloudflare sin conectar.
  await cloud.ask({ name: 'Celia Prado', email: 'celia.prado@example.com', about: 'Soy hija de Ramón y nieta de Elvira. Vivo en Mérida.' }); await cloud.ask({ name: 'Tía Olga', email: AUNT, about: 'No me llega el código.' });
  if (arg('llave') === 'no') cloud.env.DOOR_TOKEN = '';
  const ROLES = { owner: OWNER, family: COUSIN, tia: AUNT };
  let email = ROLES[arg('rol', 'family')] ?? COUSIN;
  http.createServer(async (req, res) => {
    // Para cambiar de papel sin reiniciar: /soy/owner, /soy/family o /soy/tia
    const role = /^\/soy\/(\w+)$/.exec(req.url)?.[1];
    if (Object.hasOwn(ROLES, role ?? '')) { email = ROLES[role]; res.writeHead(302, { location: '/' }); return res.end(); }
    const chunks = []; for await (const c of req) chunks.push(c);
    const origin = `http://localhost:${port}`, body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
    const out = await worker.fetch(new Request(origin + req.url, { method: req.method, headers: { ...req.headers, 'cf-access-jwt-assertion': await cloud.pass(email) }, body }), cloud.env);
    res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(Buffer.from(await out.arrayBuffer()));
  }).listen(port, '127.0.0.1', () => console.log(`Nube simulada en http://localhost:${port} (${email}); nada se guarda al cerrar`));
}
