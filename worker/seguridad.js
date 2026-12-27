// Lo que protege cada respuesta y cada archivo que se sube. Igual en este equipo (server.mjs) y en la nube (worker/index.js).

/**
 * Qué puede hacer una página del árbol: solo lo suyo. Sin estilos ni programas escritos dentro del HTML, y sin forma de
 * convertir un texto en código («trusted-types»): aunque alguien colara uno en una ficha, el navegador no lo ejecutaría.
 */
export const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
/** Un dato o un error: nada que ejecutar ni que enseñar dentro de otra página. */
export const DATA_CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// El visor de PDF del navegador no funciona dentro de «sandbox» ni con «default-src 'none'».
const MEDIA_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox", PDF_CSP = "base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
export const mediaCsp = (type) => (type === TYPES.pdf ? PDF_CSP : MEDIA_CSP);

/** En todas las respuestas. */
export const SAFE = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), usb=()',
};
/** Solo en la nube: durante un año, este navegador no vuelve a probar sin cifrar. */
export const HSTS = { 'strict-transport-security': 'max-age=31536000; includeSubDomains' };

/** Lo único que se guarda y se sirve como foto o documento. Sin SVG: puede llevar programas dentro. */
export const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf' };
/** Con estos primeros bytes basta para saber qué es un archivo. */
export const HEAD = 1024;
/**
 * Qué es de verdad un archivo, por cómo empieza y no por cómo se llama: su extensión, o null si no es una foto ni un PDF.
 * Muchas fotos de WhatsApp dicen .jpg y son WebP: no se rechazan, se guardan con el nombre que les toca.
 */
export function kindOf(head) {
  const text = String.fromCharCode(...head.subarray(0, HEAD)), at = (i, s) => text.startsWith(s, i);
  if (at(0, '\xff\xd8\xff')) return 'jpg';
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  if (at(4, 'ftyp') && /avi[fs]/.test(text.slice(8, 40))) return 'avif';
  return text.includes('%PDF-') ? 'pdf' : null;
}
export const NOT_MEDIA = 'Ese archivo no es una foto (JPG, PNG o WebP) ni un PDF';
