// Puntos de entrada del Worker. El árbol, con su puerta, y una ranura para la portada.
// La portada solo está unida a `Solicitudes` (`homeConfig`, en scripts/instancia.mjs): puede dejar una solicitud y nada más. Nunca añadir aquí un método que lea.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { ask } from './solicitudes.js';

export { default } from './index.js';
export class Solicitudes extends WorkerEntrypoint {
  async pedir(sent) {
    try { return await ask(this.env, sent, (job) => this.ctx.waitUntil(job)); } catch (e) { console.error(e.stack ?? e); return { error: 'No se ha podido enviar. Prueba otra vez dentro de un momento.' }; }
  }
}
