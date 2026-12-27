// Llamadas al servidor: las mismas en este equipo y en la nube.
export const session = { role: 'owner', level: 'editar', cloud: false, email: '', person: null, contact: null, home: null };
const GONE = 'Tu acceso ha caducado. Vuelve a cargar la página para entrar otra vez: lo que has escrito no se pierde.';

export async function api(path, { body, file, name } = {}) {
  let res;
  const headers = { 'x-requested-with': 'XMLHttpRequest' };
  try {
    res = await fetch(path, file ? { method: 'POST', headers: { ...headers, 'x-filename': encodeURIComponent(name ?? file.name) }, body: file } : body ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers });
  } catch { throw new Error(session.cloud ? (navigator.onLine ? GONE : 'No hay conexión a internet. Prueba dentro de un momento.') : '¿Sigue abierto el servidor?'); }
  if (res.status === 401 || res.redirected) throw new Error(GONE);
  // Con «Under Attack Mode» activo, Cloudflare vuelve a comprobar el navegador cada cierto tiempo, y eso solo se puede hacer al cargar la página.
  if (res.headers.get('cf-mitigated')) throw new Error('El sitio está comprobando los navegadores por seguridad. Vuelve a cargar la página y sigue: lo que has escrito no se pierde.');
  const out = await res.json().catch(() => null);
  if (!res.ok || out === null) throw Object.assign(new Error(out?.error ?? 'El servidor no ha respondido bien. Prueba otra vez.'), { ask: out?.ask });
  return out;
}
export const whoAmI = async () => Object.assign(session, await api('/api/me'));
/** Quien administra entra con un correo, pero puede preferir enseñar otro. */
export const shownEmail = (email) => (session.role === 'owner' && email === session.email && session.contact ? session.contact : email);
/** Dice al servidor quién eres en el árbol: se recuerda con tu correo, en cualquier aparato. '' si no estás en la lista. */
export async function iAm(person) { session.person = (await api('/api/soy', { body: { person: person ?? '' } })).person; }

/** Los fallos de la página llegan al registro, para poder arreglarlos sin que nadie tenga que explicarlos. */
export function reportErrors() {
  const told = new Set();
  const tell = (e) => {
    const error = e.reason ?? e.error, message = String(error?.message ?? e.message ?? error ?? 'Error');
    if (!session.cloud || told.has(message) || told.size >= 5 || /ResizeObserver/.test(message)) return;
    told.add(message);
    api('/api/error', { body: { message, stack: String(error?.stack ?? ''), page: location.pathname + location.hash } }).catch(() => {});
  };
  addEventListener('error', tell); addEventListener('unhandledrejection', tell);
}

const BIGGEST = 3200;
/** Las fotos del móvil pesan mucho: se reducen antes de subirlas, sin que se note al mirarlas. Los PDF van tal cual. */
export async function lighten(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 15e5) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }), scale = Math.min(1, BIGGEST / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

/** Quién usa este navegador: { id, name }. En la nube manda lo que sabe el servidor; esto sirve en este equipo y para recordar el nombre. */
export const identity = {
  get: () => { try { return JSON.parse(localStorage.getItem('arbol-yo') ?? 'null'); } catch { return null; } },
  set: (who) => { try { localStorage.setItem('arbol-yo', JSON.stringify(who)); } catch { /* sin almacenamiento: se vuelve a preguntar */ } },
};
