import { readFile, writeFile, rename, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { COLLECTIONS } from '../public/lib/model.js';

const FILES = ['meta', ...COLLECTIONS];
const empty = (name) => (name === 'meta' ? { title: 'Árbol familiar', root: null } : []);

async function readData(dir, name) {
  const text = await readFile(path.join(dir, `${name}.json`), 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  try { return text === null ? empty(name) : JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch (e) { throw new Error(`${name}.json no es JSON válido: ${e.message}`); }
}

export async function loadData(dir) {
  const data = {};
  for (const name of FILES) data[name] = await readData(dir, name);
  return data;
}

/** Lo que ha contado la familia, aparte del árbol: no forma parte de él hasta que se acepta. */
export const loadAportes = (dir) => readData(dir, 'aportes');
export const saveAportes = (dir, aportes) => saveData(dir, { aportes }, ['aportes']);

/** Guarda solo lo que cambió, copiando antes la versión anterior a .history (últimas 200 copias). */
export async function saveData(dir, data, names = FILES) {
  const history = path.join(dir, '.history');
  await mkdir(history, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const name of names) {
    const file = path.join(dir, `${name}.json`), next = `${JSON.stringify(data[name], null, 2)}\n`;
    const current = await readFile(file, 'utf8').catch(() => null);
    if (current === next) continue;
    if (current !== null) await copyFile(file, path.join(history, `${stamp}.${name}.json`));
    await writeFile(`${file}.tmp`, next);
    await rename(`${file}.tmp`, file);
  }
  const old = (await readdir(history)).filter((f) => /^\d{4}-.*\.json$/.test(f)).sort().slice(0, -200);
  for (const f of old) await rm(path.join(history, f));
}
