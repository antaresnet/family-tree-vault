// Servidor local del árbol. Solo escucha en este equipo (127.0.0.1) y no se conecta a internet.
import http from 'node:http';
import { watch } from 'node:fs';
import { readFile, writeFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { applyOps } from './public/lib/model.js';
import { cleanAporte } from './public/lib/aportes.js';
import { loadData, saveData, loadAportes, saveAportes } from './scripts/store.mjs';
import { APP_CSP, DATA_CSP, kindOf, mediaCsp, NOT_MEDIA, SAFE, TYPES as MEDIA } from './worker/seguridad.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { ...Object.fromEntries(Object.entries(MEDIA).map(([ext, type]) => [`.${ext}`, type])), '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const MAX_JSON = 40e6, MAX_MEDIA = 80e6;

const fail = (status, message) => Object.assign(new Error(message), { status });

async function body(req, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw fail(413, 'El archivo es demasiado grande');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createApp({ dataDir }) {
  const publicDir = path.join(here, 'public'), mediaDir = path.join(dataDir, 'media');
  const clients = new Set();
  let queue = Promise.resolve();
  const inOrder = (job) => { const run = queue.then(job); queue = run.catch(() => {}); return run; };

  const json = (res, status, value) => { res.writeHead(status, { ...SAFE, 'content-security-policy': DATA_CSP, 'content-type': TYPES['.json'], 'cache-control': 'no-store' }); res.end(JSON.stringify(value)); };

  async function file(res, base, relative, csp) {
    const target = path.resolve(base, `.${path.sep}${relative}`);
    if (!target.startsWith(base + path.sep)) throw fail(404, 'No existe');
    const type = TYPES[path.extname(target).toLowerCase()];
    const info = type && (await stat(target).catch(() => null));
    if (!info?.isFile()) throw fail(404, 'No existe');
    res.writeHead(200, { 'content-type': type, 'content-length': info.size, 'cache-control': 'no-cache', ...SAFE, 'content-security-policy': csp(type) });
    res.end(await readFile(target));
  }

  async function mutate(ops) {
    const { data, touched } = applyOps(await loadData(dataDir), ops);
    await saveData(dataDir, data, touched);
    return data;
  }

  /** Lo que llega del formulario se guarda aparte y espera a que alguien lo revise. */
  async function receive(raw) {
    const item = { ...cleanAporte(raw), id: `a-${randomUUID().slice(0, 13)}`, at: new Date().toISOString(), status: 'nuevo' };
    await saveAportes(dataDir, [item, ...(await loadAportes(dataDir))]);
    return item;
  }
  async function settle(id, { status, ops }) {
    if (!['aceptado', 'descartado', 'nuevo'].includes(status)) throw fail(400, 'Estado desconocido');
    const list = await loadAportes(dataDir), found = list.find((x) => x.id === id);
    if (!found) throw fail(404, 'Ese aporte ya no existe');
    if (status === 'aceptado' && found.status === 'aceptado') throw fail(409, 'Ese aporte ya estaba aceptado');
    const data = ops?.length ? await mutate(ops) : await loadData(dataDir), { closed, ...rest } = found;
    await saveAportes(dataDir, list.map((x) => (x === found ? { ...rest, status, ...(status !== 'nuevo' && { closed: new Date().toISOString() }) } : x)));
    return data;
  }

  async function upload(req) {
    const wanted = decodeURIComponent(String(req.headers['x-filename'] ?? 'archivo'));
    if (!Object.hasOwn(MEDIA, path.extname(wanted).slice(1).toLowerCase())) throw fail(415, 'Sube una imagen (JPG, PNG, WebP, GIF, AVIF) o un PDF');
    const base = path.basename(wanted, path.extname(wanted)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'archivo';
    const bytes = await body(req, MAX_MEDIA);
    if (!bytes.length) throw fail(400, 'El archivo está vacío');
    const kind = kindOf(bytes);
    if (!kind) throw fail(415, NOT_MEDIA);
    await mkdir(mediaDir, { recursive: true });
    for (let n = 1; ; n++) {
      const name = `${base}${n > 1 ? `-${n}` : ''}.${kind}`;
      try { await writeFile(path.join(mediaDir, name), bytes, { flag: 'wx' }); return name; }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address()?.port;
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      // Otra web abierta en el navegador no debe poder leer ni modificar el árbol.
      if (!hosts.includes(req.headers.host)) throw fail(403, 'Acceso no permitido');
      if (req.headers.origin && !hosts.some((h) => req.headers.origin === `http://${h}`)) throw fail(403, 'Acceso no permitido');
      const { pathname } = new URL(req.url, 'http://localhost');
      const route = `${req.method} ${pathname}`;
      const parsed = async (max = MAX_JSON) => {
        if (!String(req.headers['content-type']).startsWith('application/json')) throw fail(415, 'Se esperaba JSON');
        try { return JSON.parse((await body(req, max)).toString('utf8')) ?? {}; } catch (e) { throw e.status ? e : fail(400, 'JSON no válido'); }
      };
      if (route === 'GET /api/me') return json(res, 200, { role: 'owner', level: 'editar', cloud: false });
      if (route === 'GET /api/aportes') return json(res, 200, await inOrder(() => loadAportes(dataDir)));
      if (route === 'GET /api/data') return json(res, 200, await inOrder(() => loadData(dataDir)));
      if (route === 'GET /api/live') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write(': hola\n\n');
        clients.add(res);
        return void req.on('close', () => clients.delete(res));
      }
      if (req.method === 'POST') {
        if (pathname === '/api/mutate') { const { ops } = await parsed(); return json(res, 200, await inOrder(() => mutate(ops))); }
        if (pathname === '/api/aportes') { const raw = await parsed(2e5); return json(res, 201, await inOrder(() => receive(raw))); }
        const one = /^\/api\/aportes\/(a-[\w-]{1,60})$/.exec(pathname);
        if (one) { const change = await parsed(); return json(res, 200, await inOrder(() => settle(one[1], change))); }
        if (pathname === '/api/media') {
          if (!req.headers['x-filename']) throw fail(400, 'Falta el nombre del archivo');
          return json(res, 200, { file: await upload(req) });
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'Método no permitido');
      const clean = decodeURIComponent(pathname);
      if (clean.startsWith('/media/')) return await file(res, mediaDir, clean.slice(7), mediaCsp);
      return await file(res, publicDir, { '/': 'index.html', '/aportar': 'aportar.html' }[clean] ?? clean.slice(1), () => APP_CSP);
    } catch (e) {
      const status = e.status ?? (e instanceof URIError ? 400 : 500);
      if (status === 500) console.error(e);
      if (!res.headersSent) json(res, status, { error: status === 500 ? `No se pudo completar: ${e.message}` : e.message }); else res.end();
    }
  });

  let timer;
  const watcher = watch(dataDir, (_, name) => {
    if (!name || !/^\w+\.json$/.test(name)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { for (const c of clients) c.write('data: cambio\n\n'); }, 250);
  });
  server.on('close', () => { watcher.close(); clearTimeout(timer); });
  server.closeLive = () => { for (const c of clients) c.end(); };
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const dataDir = path.resolve(here, arg('data', 'data')), port = +arg('port', 4321);
  await mkdir(path.join(dataDir, 'media'), { recursive: true });
  const server = createApp({ dataDir });
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `El puerto ${port} ya está en uso. Prueba: node server.mjs --port ${port + 10}` : e.message); process.exit(1); });
  server.listen(port, '127.0.0.1', () => console.log(`Árbol familiar en http://localhost:${port}  (datos: ${dataDir})`));
}
