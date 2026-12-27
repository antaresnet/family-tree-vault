// npm run import -- ruta/al/arbol.ged   → añade un GEDCOM a data/ (no borra nada; repetirlo actualiza lo importado)
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { importGedcom } from '../public/lib/gedcom.js';
import { COLLECTIONS } from '../public/lib/model.js';
import { loadData, saveData } from './store.mjs';

const [file, target = 'data'] = process.argv.slice(2);
if (!file) { console.error('Uso: npm run import -- ruta/al/arbol.ged'); process.exit(1); }
const bytes = await readFile(file);
const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
let text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes);
if (!utf16 && text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(bytes);
const incoming = importGedcom(text), dir = path.resolve(target), data = await loadData(dir);
for (const c of COLLECTIONS) {
  const map = new Map(data[c].map((x) => [x.id, x]));
  for (const item of incoming[c]) map.set(item.id, item);
  data[c] = [...map.values()];
}
await saveData(dir, data);
console.log(`Importado: ${incoming.people.length} personas, ${incoming.unions.length} uniones, ${incoming.documents.length} fuentes, ${incoming.places.length} lugares.`);
if (!data.meta.root) console.log('Falta elegir la persona central: ábrela en la aplicación y usa «Centrar el árbol aquí».');
