// Lo único que se ejecuta en la portada: recoge el formulario de «Pedir acceso» y lo pasa al panel de quien administra.
// Su única unión con el árbol es SOLICITUDES.pedir, que solo sabe apuntar. Desde aquí no se puede leer ningún dato de la familia.
const BIG = 12000, FIELDS = { nombre: 'name', correo: 'email', familia: 'about' };
/** Lo que alguien ha escrito, para volver a ponerlo en la página sin que se lea como código. */
const safe = (v) => String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Una página de la portada con los cambios pedidos. No se guarda en ningún sitio: puede llevar lo que escribió la persona. */
async function page(env, url, name, status, change) {
  const found = await env.ASSETS.fetch(new Request(new URL(name, url))), headers = new Headers(found.headers);
  for (const k of ['etag', 'content-length', 'content-encoding', 'last-modified']) headers.delete(k);
  // «no-transform»: si no, Cloudflare tapa los correos de la página y pide un programa para verlos.
  headers.set('cache-control', 'no-store, no-transform');
  return new Response(change(await found.text()), { status, headers });
}
/** El mismo formulario, con lo que ya había escrito y lo que falta. */
const again = (env, url, form, status, { field, error }) => page(env, url, '/pedir', status, (html) => {
  let out = html.replace('<title>', '<title>Falta algo · ').replace(/(<p class="aviso"[^>]*?) hidden><\/p>/, (_, start) => `${start}>${safe(error)}</p>`);
  for (const id of Object.keys(FIELDS)) {
    const text = safe(form.get(id) ?? ''), wrong = id === field ? ' aria-invalid="true" autofocus' : '';
    out = out.replace(new RegExp(`(<input id="${id}"[^>]*)>`), (_, start) => `${start} value="${text}"${wrong}>`).replace(new RegExp(`(<textarea id="${id}"[^>]*)></textarea>`), (_, start) => `${start}${wrong}>${text}</textarea>`);
  }
  return out;
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/pedir') return env.ASSETS.fetch(request);
    let form = new URLSearchParams();
    const retry = (status, wrong) => again(env, url, form, status, wrong);
    // Solo vale lo que se manda desde esta misma página.
    if (!['same-origin', null].includes(request.headers.get('sec-fetch-site')) || !String(request.headers.get('content-type')).startsWith('application/x-www-form-urlencoded')) return retry(403, { error: 'Rellena y envía la solicitud desde esta página.' });
    if (+request.headers.get('content-length') > BIG) return retry(413, { error: 'Has escrito demasiado. Cuéntalo más corto.' });
    const body = await request.text();
    if (body.length > BIG) return retry(413, { error: 'Has escrito demasiado. Cuéntalo más corto.' });
    form = new URLSearchParams(body);
    const done = () => page(env, url, '/pedido', 200, (html) => html.replace('<!--correo-->', () => ` a <strong>${safe((form.get('correo') ?? '').trim().toLowerCase())}</strong>`));
    // Casilla que una persona no ve: si viene rellena, lo ha enviado un programa. Se le dice que sí y no se apunta.
    if (form.get('web')) return done();
    const { success } = await env.FRENO.limit({ key: request.headers.get('cf-connecting-ip') ?? 'desconocida' });
    if (!success) return retry(429, { error: 'Has enviado varias seguidas. Espera un minuto y prueba otra vez.' });
    let out;
    try { out = await env.SOLICITUDES.pedir(Object.fromEntries(Object.entries(FIELDS).map(([id, key]) => [key, form.get(id) ?? '']))); } catch (e) { console.error(e.stack ?? e); }
    return out?.ok ? done() : retry(out?.field ? 400 : 503, out ?? { error: 'No se ha podido enviar. Prueba otra vez dentro de un momento.' });
  },
};
