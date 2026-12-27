// Personas: quién pide entrar, quién puede, qué puede hacer y cuándo entró. Solo lo ve quien administra; el servidor lo comprueba en cada llamada.
import { easyName, fullName } from '../lib/model.js';
import { LEVELS } from '../lib/permisos.js';
import { h, icon, plural, segmented, toast } from '../ui.js';
import { api, session } from '../api.js';
import { avatar } from './person.js';
import { adminBar, lastSeen, when } from './registro.js';

const ABOUT = { editar: 'Completa y corrige el árbol. No puede borrar nada.', revisar: 'Lo que cuente espera en «Aportes» a que lo aceptes.', mirar: 'Ve el árbol, sin cambiar nada.' };

/** `from`: la solicitud que se está aprobando. */
const blank = () => ({ email: '', person: null, level: 'editar', error: '', from: null });
const TOKENS = 'https://dash.cloudflare.com/?to=/:account/settings/api-tokens', WORKERS = 'https://dash.cloudflare.com/?to=/:account/workers-and-pages', RULES = 'https://dash.cloudflare.com/?to=/:account/one/access-controls/policies';
const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

export function mount(host, app) {
  host.classList.add('veil');
  const page = h('div.page'), person = (id) => app.ix.people.get(id);
  host.append(page);
  let list = null, busy = false, adding = !!app.route.params.nuevo, fresh = null, turn = 0, draft = blank();
  /** Cómo dijo llamarse quien pidió entrar, para saludar aunque no se sepa quién es en el árbol. */
  const called = new Map();

  /** Los otros correos con los que entra la misma persona. */
  const others = (g) => (g.person ? list.guests.filter((x) => x !== g && x.level !== 'fuera' && x.person === g.person).map((x) => x.email) : []);
  /** El mensaje dice qué correo usar: a cualquier otro no le llega el código, y Cloudflare no avisa de ello. */
  function letter(guest) {
    const p = person(guest.person), link = session.home ?? new URL('./', location.href.split('#')[0]).href;
    const name = p?.given ?? called.get(guest.email);
    return `Hola${name ? `, ${easyName(name.split(' ')[0])}` : ''}. Estoy reuniendo la historia de la familia y quiero que la veas: ${link}\n\n1. Abre el enlace${session.home ? ', pulsa «Entrar»' : ''} y escribe ${others(guest).length ? 'uno de estos correos' : 'este correo'}: ${[guest.email, ...others(guest)].join(' o ')}\n2. Te llegará un código a ese correo. Escríbelo para entrar.\n\nVerás el árbol desde tu sitio. Puedes completar lo que falte y corregir lo que esté mal.`;
  }
  async function load() {
    const mine = ++turn;
    try { const got = await api('/api/invitados'); if (mine === turn) { list = got; render(); } } catch (e) { if (mine === turn) toast(e.message, { error: true }); }
  }
  async function send(body, message) {
    turn++; busy = true;
    try { list = await api('/api/invitados', { body }); if (message) toast(message); return true; } catch (e) { draft.error = e.message; if (!body.level) toast(e.message, { error: true }); return false; } finally { busy = false; }
  }

  /** Permisos y quién es quién. El servidor devuelve otra lista, así que después se vuelve a pedir esta. */
  async function change(body, message) {
    if (busy) return;
    turn++; busy = true;
    try { await api('/api/familia', { body }); toast(message); } catch (e) { toast(e.message, { error: true }); } finally { busy = false; }
    await load();
  }

  /* ---------- mensaje para mandar ---------- */
  function share(guest) {
    const text = letter(guest), byHand = list.state === 'sin-llave';
    return h('section.ask', { tabindex: '-1' }, h('h2', `Ahora mándale el enlace${person(guest.person) ? ` a ${easyName(person(guest.person).given.split(' ')[0])}` : ''}`),
      byHand ? h('p.warned', icon('warn'), h('span', 'Falta un paso: Cloudflare todavía no conoce este correo y no le mandará el código. Conecta la puerta (aviso de arriba) o añade ', h('strong', guest.email), ' en la regla «Familia» de ', out(RULES, 'Cloudflare'), '.')) : !guest.open && h('p.warned', icon('warn'), h('span', 'La puerta aún no está abierta para ese correo: si le escribes ya, no le llegará el código. Pulsa «Abrir la puerta» en su ficha.')),
      h('p', 'El programa no manda correos: elige cómo hacérselo llegar.'), h('blockquote', text),
      h('div.asks', h('button.solid', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Mensaje copiado'); } catch { toast('No se ha podido copiar. Selecciona el texto a mano.', { error: true }); } } }, 'Copiar mensaje'),
        h('a.ghost', { href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
        h('a.ghost', { href: `mailto:${guest.email}?subject=${encodeURIComponent('El árbol de nuestra familia')}&body=${encodeURIComponent(text)}` }, 'Correo')));
  }

  /* ---------- formulario ---------- */
  const leave = () => { adding = false; draft = blank(); render(); };
  function form() {
    const asked = draft.from;
    const input = h('input', { type: 'email', value: draft.email, required: true, autocomplete: 'off', placeholder: 'nombre@ejemplo.com', oninput: () => { draft.email = input.value; } });
    const p = person(draft.person), wrong = h('small.bad', { role: 'alert' }, draft.error), about = h('small', ABOUT[draft.level]);
    const go = h('button.solid', { type: 'submit' }, asked ? 'Aprobar' : 'Invitar');
    return h('form.ask.invite', { onsubmit: async (e) => {
      e.preventDefault();
      if (busy) return;
      const email = draft.email.trim().toLowerCase(), old = list?.guests.find((g) => g.email === email);
      if (old && old.level !== 'fuera') { draft.error = 'Ese correo ya está invitado. Lo tienes en la lista de abajo.'; return render(); }
      draft.error = ''; go.disabled = true; go.textContent = asked ? 'Aprobando…' : 'Invitando…';
      if (await send({ email, level: draft.level, ...(draft.person && { person: draft.person }) })) { if (asked) called.set(email, asked.name); fresh = email; adding = false; draft = blank(); app.checkNews(); }
      render(); if (fresh === email) page.querySelector('.ask[tabindex]')?.focus();
    } },
      asked ? h('div', h('p.muted', asked.email), h('blockquote', asked.about), wrong) : h('label.field', h('span', 'Correo'), input, wrong),
      h('div.field', h('span', 'Quién es en el árbol (si lo sabes)'), h('button.row.choose', { type: 'button', onclick: () => app.pickPerson(asked ? `¿Quién es ${asked.name}?` : '¿A quién invitas?', 'Así verá el árbol desde su sitio nada más entrar. Si no lo eliges, se lo preguntará la primera vez.', (id) => { draft.person = id; render(); }) }, p ? avatar(p) : h('span.avatar', icon('person')), h('span', p ? easyName(fullName(p)) : 'Elegir a la persona'), icon('down'))),
      h('div.field', h('span', 'Qué podrá hacer'), segmented(Object.keys(ABOUT).map((v) => [v, LEVELS[v]]), draft.level, (v) => { draft.level = v; render(); }, 'Qué podrá hacer'), about),
      h('div.actions', h('button.ghost', { type: 'button', onclick: leave }, 'Cancelar'), go));
  }

  /* ---------- quién pide entrar ---------- */
  function request(r) {
    const known = list.guests.find((g) => g.email === r.email), inside = known && known.level !== 'fuera', no = r.status === 'rechazada';
    const act = async (body, message) => { if (busy) return; await send(body, message); app.checkNews(); render(); };
    const approve = () => { adding = true; fresh = null; draft = { ...blank(), email: r.email, person: known?.person || null, from: r }; render(); page.scrollTop = 0; page.querySelector('.invite .choose')?.focus(); };
    const tag = r.owner ? h('span.tag', 'Es tu correo') : inside ? h('span.tag.confirmed', 'Ya tiene invitación') : known ? h('span.tag.hypothesis', 'Le quitaste el acceso') : no ? h('span.tag', 'Rechazada') : h('span.tag.hypothesis', 'Sin invitación');
    return h('article.aporte.entry', h('header', h('div.by', h('span.avatar', icon('person')), h('div', h('h2', r.name), h('p.muted', r.email), h('p.muted', [when(r.last), r.times > 1 && `lo ha pedido ${r.times} veces`].filter(Boolean).join(' · ')))), tag),
      h('blockquote', r.about),
      r.owner ? h('p.muted', 'Con este correo ya administras el árbol: no hace falta aprobarlo.') : inside && h('p.muted', 'Si ha vuelto a pedirlo, quizá no le llega el código. Mándale otra vez el enlace y dile que use este correo.'),
      h('div.actions', !no && h('button.ghost', { type: 'button', onclick: () => act({ reject: r.email }, r.owner || inside ? 'Solicitud descartada' : `Solicitud de ${r.name} rechazada`) }, r.owner || inside ? 'Descartar' : 'Rechazar'),
        !r.owner && (inside ? h('button.solid', { type: 'button', onclick: async () => { fresh = r.email; await act({ email: r.email }); page.scrollTop = 0; page.querySelector('.ask[tabindex]')?.focus(); } }, 'Mandarle el enlace') : h('button.solid', { type: 'button', onclick: approve }, no ? 'Aprobar de todos modos' : 'Aprobar'))));
  }

  /* ---------- la lista ---------- */
  function guest(g) {
    const p = person(g.person), out = g.level === 'fuera';
    let armed = false;
    const act = async (body, message) => { if (busy) return; await send(body, message); render(); };
    const remove = h('button.ghost', { type: 'button', onclick: () => { if (!armed) { armed = true; remove.textContent = '¿Quitar el acceso? Pulsa otra vez'; return; } remove.disabled = true; if (fresh === g.email) fresh = null; act({ remove: g.email }, `${g.email} ya no puede entrar`); } }, 'Quitar acceso');
    const may = h('select', { 'aria-label': `Qué puede hacer ${g.email}`, onchange: () => change({ email: g.email, level: may.value }, 'Permiso cambiado') }, Object.keys(ABOUT).map((v) => h('option', { value: v }, LEVELS[v]))); may.value = g.level;
    const state = out ? h('span.tag', 'Ya no puede entrar') : g.open === false ? h('span.tag.hypothesis', 'Puerta sin abrir') : g.last ? h('span.tag.confirmed', 'Ha entrado') : h('span.tag', 'Sin entrar aún');
    return h('article.aporte.entry', h('header', h('div.by', p ? avatar(p) : h('span.avatar', icon('person')), h('div', h('h2', p ? h('button.link', { type: 'button', onclick: () => app.openPerson(p.id) }, easyName(fullName(p))) : g.email), h('p.muted', [p ? g.email : g.person === '' ? 'No está en la lista' : 'No ha dicho quién es', g.changes > 0 && plural(g.changes, 'cambio', 'cambios')].filter(Boolean).join(' · ')))), state),
      g.last && h('dl.stays', h('div', h('dt', 'Última visita'), h('dd', lastSeen(g.last))), g.first && h('div', h('dt', 'Primera vez'), h('dd', when(g.first)))),
      !out && others(g).length > 0 && h('p.muted', `También entra con ${others(g).join(', ')}. Si ese correo no es suyo, corrígelo en «Cambiar quién es».`),
      !out && h('label.may', h('span', 'Permiso'), may),
      h('div.actions', out ? h('button.ghost', { type: 'button', onclick: () => act({ email: g.email }, `${g.email} puede volver a entrar`) }, 'Volver a invitar') : [remove, h('button.ghost', { type: 'button', onclick: () => app.pickPerson(`¿Quién es ${g.email}?`, 'Cambia desde dónde ve el árbol esa persona.', (id) => change({ email: g.email, person: id ?? '' }, 'Guardado')) }, 'Cambiar quién es'), g.changes > 0 && h('button.ghost', { type: 'button', onclick: () => { app.only = g.email; app.go('registro', { ver: 'cambios' }); } }, 'Ver sus cambios'), g.open === false && h('button.ghost', { type: 'button', onclick: () => act({ email: g.email }) }, 'Abrir la puerta'), h('button.ghost', { type: 'button', onclick: () => { fresh = g.email; render(); page.scrollTop = 0; page.querySelector('.ask[tabindex]')?.focus(); } }, 'Ver mensaje')]));
  }
  const doorNote = () => ({
    'sin-llave': h('details.banner.warn.steps', h('summary', icon('warn'), h('span', h('strong', 'Falta conectar la puerta de Cloudflare. '), 'Hasta entonces, a quien invites no le llegará el código. Se hace una sola vez: ver los pasos.'), icon('down')),
      h('ol', h('li', 'Abre ', out(TOKENS, 'las llaves de tu cuenta de Cloudflare'), ' y pulsa «Create token» › «Start from scratch».'),
        h('li', 'Donde pone «Entire Account», elige «Specified Access Policies» y marca «Familia». En «Individual Access Policy», marca «Read» y «Admin».'),
        h('li', 'Pulsa «Review token» y «Create token». Copia la llave: solo se enseña una vez.'),
        h('li', 'En ', out(WORKERS, 'Workers & Pages'), ' › arbol-familiar › Settings, pulsa «Add variable». En «Key» escribe ', h('strong', 'DOOR_TOKEN'), ', marca «Secret», pega la llave en «Value» y pulsa «Add variable and deploy».'),
        h('li', 'Vuelve aquí y recarga la página. Si este aviso ya no está, pulsa «Abrir la puerta» en quien falte.')),
      h('p', 'Con esa llave solo se puede cambiar la lista de correos que pueden entrar. Nada más de tu cuenta.')),
    fallo: h('div.banner.warn', icon('warn'), h('span', 'Cloudflare no ha respondido o la llave ya no vale. Lo que ves aquí está guardado, pero puede faltar abrir o cerrar la puerta a alguien.'), h('button.ghost', { type: 'button', onclick: load }, 'Reintentar')),
  })[list.state];

  function render() {
    app.setTools(); app.setCentre(adminBar(app, 'personas'));
    const y = page.scrollTop, just = list?.guests.find((g) => g.email === fresh && g.level !== 'fuera'), inside = list?.guests.filter((g) => g.level !== 'fuera') ?? [], gone = list?.guests.filter((g) => g.level === 'fuera') ?? [], asking = list?.requests.filter((r) => r.status === 'nueva' && r.email !== draft.from?.email) ?? [], refused = list?.requests.filter((r) => r.status === 'rechazada' && r.email !== draft.from?.email && !inside.some((g) => g.email === r.email)) ?? [];
    page.replaceChildren(h('div.aportes', h('div.headline', h('h1', draft.from ? `Aprobar a ${draft.from.name}` : adding ? 'Invitar a la familia' : 'Personas'), !adding && list && h('button.solid', { type: 'button', onclick: () => { adding = true; render(); page.scrollTop = 0; page.querySelector('.invite input')?.focus(); } }, icon('plus'), 'Invitar a alguien')),
      h('p.muted', 'Solo entra quien tú invites, con un código que llega a su correo. No hay contraseñas. Todos entran como familiares: nadie más que tú administra ni borra.'),
      list && doorNote(), just && share(just), adding && form(),
      !list ? h('p.muted', 'Cargando…') : [
        asking.length > 0 && [h('h2.part', plural(asking.length, 'persona pide entrar', 'personas piden entrar')), h('p.muted', 'Lo han pedido desde la portada, donde cualquiera puede escribir. Antes de aprobar, confirma por teléfono o WhatsApp que ese correo es de quien dice ser.'), asking.map(request)],
        h('h2.part', inside.length ? plural(inside.length, 'persona invitada', 'personas invitadas') : 'Todavía no has invitado a nadie'), inside.map(guest),
        list.strays.length > 0 && h('div.banner.warn', icon('warn'), h('span', `En Cloudflare también está ${list.strays.join(', ')}, pero sin invitación no pasa de la entrada. Invita ese correo o quítalo allí.`)),
        gone.length > 0 && [h('h2.part', 'Ya no pueden entrar'), gone.map(guest)],
        refused.length > 0 && h('details.refused', h('summary', plural(refused.length, 'solicitud rechazada', 'solicitudes rechazadas')), refused.map(request)),
        inside.length > 0 && h('section.ask', h('h2', 'Lo máximo que puede hacer la familia'), h('p.muted', { editar: 'Cada cual puede lo que diga su ficha. Nadie borra: eso solo lo haces tú.', revisar: 'Nadie toca el árbol: lo que cuentan espera en «Aportes» a que lo aceptes.', mirar: 'Solo ven el árbol. Útil si quieres parar todos los cambios un rato.' }[list.cap]),
          segmented(Object.keys(ABOUT).map((v) => [v, LEVELS[v]]), list.cap, (v) => change({ cap: v }, 'Límite cambiado para toda la familia'), 'Lo máximo que puede hacer la familia')),
      ]));
    page.scrollTop = y;
  }
  render(); load();
  return { news() { if (!adding && !busy) load(); }, refresh() { if (list && !page.contains(document.activeElement?.closest('input, form, select'))) render(); }, route() { if (app.route.params.nuevo && !adding) { adding = true; render(); page.scrollTop = 0; } }, destroy: () => { turn++; host.classList.remove('veil'); } };
}
