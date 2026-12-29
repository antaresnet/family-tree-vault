# Árbol familiar: guía para trabajar en este proyecto

Aplicación sin dependencias (Node + módulos ES), en el equipo de cada familia o en su cuenta de Cloudflare. Interfaz y datos en español. No añadir paquetes ni paso de compilación sin una razón fuerte.

- `server.mjs` API y archivos (solo 127.0.0.1) · `scripts/store.mjs` lectura y escritura con copias
- `public/lib/` lógica pura con pruebas: `dates.js`, `model.js` (parentescos, abanico, validación), `gedcom.js`
- `public/views/` una vista por archivo · `public/forms.js` formularios · `public/ui.js` piezas comunes
- `public/aportar.*` formulario de la familia (letra grande, una pregunta por pantalla) · `public/lib/aportes.js` qué es un aporte, cómo entra en el árbol y cuál puede entrar sin revisión (`easyOps`) y qué se pregunta (`openQuestions`: por el padre o la madre de varios hermanos, una sola vez) · `public/views/inbox.js` revisión
- `public/lib/vinculos.js` cómo se enlaza a un pariente nuevo o que ya estaba (`relate`): nunca repite ni pisa un vínculo
- `public/lib/permisos.js` qué puede cambiar la familia · `worker/libro.js` guarda y anota en una sola transacción, y deshace · `public/views/registro.js` panel «Administrar»: resumen, cambios, errores y accesos
- `public/views/invitar.js` pestaña «Personas» del panel: invitaciones, permisos y última visita (solo quien administra) · `worker/puerta.js` abre y cierra la regla «Familia» de Cloudflare Access con el secreto `DOOR_TOKEN`
- `worker/seguridad.js` cabeceras, política de contenido y tipo real de los archivos, para `server.mjs` y para la nube. La política no admite estilos ni programas dentro del HTML: nada de `style="…"`, `onclick="…"` ni `innerHTML`. Al subir archivos manda el contenido, no el nombre
- `worker/vigia.js` cada cinco minutos mira el tráfico (secreto `WATCH_TOKEN`, solo lectura) y avisa por correo de los ataques. Nunca cambia nada en Cloudflare ni escribe en un correo algo que pueda haber puesto un atacante
- `worker/solicitudes.js` quién pide entrar sin estar invitado (tabla `requests`); aprobar es `invite` · `portada/worker.js` recoge el formulario de `/pedir` · `worker/avisos.js` correo a quien administra por cada solicitud nueva (`MAIL`, diez al día, sin nada que escriba el desconocido salvo las letras de su nombre) · `worker/entrada.js` puntos de entrada del Worker
- `public/lib/layouts.js` dibujos de «Todos» (círculo, árbol, vidas, mapa) · `public/lib/gazetteer.js` ciudades conocidas · `public/vendor/world.json` mapa del mundo (Natural Earth, dominio público, nombres en español); lo dibuja `loadWorld()` en `public/views/places.js`
- `portada/` página pública: otro Worker, sin datos y sin programas en el navegador. Su única unión con el árbol es `Solicitudes.pedir`, que solo apunta: nunca darle un método que lea, ni decir por fuera si un correo está invitado. Nunca poner ahí nombres, fechas ni fotos de la familia.
- `worker/` la misma API en Cloudflare (D1, R2 y Access) · `scripts/nube.mjs` sube y baja los datos · `test/support/nube-falsa.mjs` nube simulada: `node test/support/nube-falsa.mjs --data demo-data --rol family`
- **Si está publicado, el árbol bueno es el de la nube.** Antes de tocar `data/`: `npm run nube -- bajar`. Después, y con el permiso del usuario: `npm run nube -- subir`.
- La API existe dos veces, en `server.mjs` y en `worker/index.js`: un cambio en una va también en la otra. Personas, permisos y registro solo existen en la nube: aquí siempre eres quien administra.
- **Dos roles: administrador (los correos de `OWNERS`) y familiar (el resto).** Se decide en `ownersOf` (`worker/access.js`); no añadir más roles sin que lo pida quien mantiene el proyecto.
- **Nadie de la familia borra nada, solo quien administra.** Lo decide el servidor con `checkFamily`; la pantalla solo evita ofrecerlo. Un campo nuevo en los datos se añade a `SHAPES`, o la familia no podrá tocarlo.
- **Se entra por invitación.** Un correo sin fila en `members` no pasa, aunque Access lo deje. Al quitar el acceso manda primero la base de datos y después la puerta.
- **Todo cambio pasa por `commit`** (`worker/libro.js`), que lo anota en `log`. Nunca escribir en `items` por otro camino. A `log` solo se le añade.
- Los formularios guardan con el `save` que reciben de `open()`: manda solo lo que cambia (`asPatches`) y así nadie pisa lo de otra persona.
- La familia recibe todo menos `notes`. Lo privado (dudas delicadas, conjeturas) va en `notes`, nunca en la `note` de un vínculo ni en `summary`.
- `demo-data/` es una familia inventada generada por `scripts/demo.mjs`. Nunca mezclarla con `data/`.
- Todo texto de datos entra en la página como nodo de texto (`h()`), nunca con `innerHTML`.
- **Accesible y pensada para el teléfono.** Botones de 44 px en pantallas táctiles, campos con letra de 16 px, contraste de 4,5 a 1 y todo utilizable con teclado y lector de pantalla. Lo que solo está dibujado (abanico, mapa) tiene su lista. `test/pagina.test.mjs` vigila lo que se puede vigilar. Probar siempre a 390 y 320 px, y tumbado (844 × 390).
- Un `import` nuevo en `public/` se añade también como `modulepreload` en `index.html` o `aportar.html`: la prueba avisa si falta.

Después de tocar código: `npm test`. Si cambia lo que alguien ve o hace, también su guía en `docs/`. Después de tocar `data/`: `npm run check` debe dar 0 errores.

## El repositorio es público

- **Nada de una familia real va en el repositorio**: ni nombres, correos, dominios o identificadores, ni en el código, las pruebas, los documentos, los mensajes de commit o los nombres de rama. Los ejemplos son inventados y usan `example.com` o `ejemplo.org`.
- Lo de cada familia vive en `instancia/` (configuración, dibujos, notas), `data/` y `CLAUDE.local.md`, que git no guarda. Si algo depende de la familia, es un campo de `instancia/config.json`, no una constante.
- `scripts/instancia.mjs` lee esa configuración y escribe en `.salida/` los ajustes de wrangler y la portada. No hay `wrangler.jsonc` en la raíz: nunca llamar a `wrangler deploy` a mano, sino `npm run publicar` (`-- arbol`, `-- portada`, `-- tablas`, `-- --ensayo`), y solo con permiso del usuario.
- `npm run privado` revisa lo que git va a guardar y corre solo antes de cada commit. No saltárselo con `--no-verify`; si avisa de un nombre corriente de un ejemplo, se añade a `permitir` en `instancia/privado.json`, después de mirarlo.
- **Todo cambio o mejora termina con su copia.** `instancia/` y `CLAUDE.local.md` no están en ningún otro sitio: después de tocarlos, y al acabar cualquier trabajo en el programa, ejecutar `npm run copia` y comprobar que dice «Copia guardada y comprobada» o «ya estaba copiada». Guarda también la base de datos entera (`base/`), que lleva los correos de la familia: una exportación nunca se queda en el disco ni va a git. También corre sola antes de publicar y antes de cada `git push` (`.githooks/pre-push`), pero ahí un fallo solo avisa. `scripts/copia.mjs` nunca borra una copia ni pisa lo que hay al recuperar, y el Worker nunca tiene acceso a ese almacén.
- El Worker, la base de datos y el almacén se llaman `arbol-familiar` en todas las cuentas (`TREE`): cambiarlo dejaría a las familias que ya publicaron con un árbol vacío.

## Formato de `data/`

Fechas: `1875-03-12`, `1875-03`, `1875`, `~1875` (hacia), `<1875` (antes), `>1875` (después), `1870/1880` (entre).

- `people.json` `{ id: "p-…", given, surname, sex: "M"|"F"|"U", living, occupation, photo, birth: {date, place, docs}, death: {…}, events: [{type, title, date, place, text, docs}], parents: [{id, role: "father"|"mother", status, docs, note}], story, notes }`
- `unions.json` `{ id: "u-…", partners: [id, id], date, place, docs }`
- `documents.json` `{ id: "d-…", type, title, date, place, people, archive, ref, url, accessed, file, pages, summary, regions: [{label, x, y, w, h, page}], compare: [id], transcription: {original, es, note} }`. `regions` va de 0 a 1 respecto a la imagen. Tipos en `public/views/documents.js`.
- `places.json` `{ id: "l-…", name, region, lat, lon }`
- `aportes.json` lo que manda la familia: `{ id: "a-…", at, kind: "datos"|"familiar"|"foto"|"historia"|"error", person, relation, share, facts, files, source, name, status: "nuevo"|"aceptado"|"descartado" }`. No forma parte del árbol hasta aceptarlo.
- `stories.json` (cronología) y `chapters.json` (relato) `{ id, title, date, body, people, docs }`, más `place` o `branch`
- Marcas en los textos: `[^d-id]` nota al pie, `[nombre](persona:p-id)`, `[[palabra|por qué es dudosa]]`, `*cursiva*`, `> cita`

## Reglas de investigación

Un antepasado equivocado arrastra a todos los que cuelgan de él. Por eso:

1. **Nada sin fuente.** Cada persona o vínculo nuevo lleva un documento con archivo, referencia y enlace. Si no lo hay, no se añade; se anota como pista en `notes`.
2. **Certeza honesta.** `confirmed`: un documento nombra a padres e hijo, o lo sabe la familia de primera mano. `probable`: varios indicios independientes coinciden. `hypothesis`: encaja, pero falta prueba. En `note` se explica por qué.
3. **Un árbol ajeno no es una fuente.** Los árboles públicos solo sirven de pista hasta ver el documento original.
4. **Mismo nombre no es misma persona.** Antes de unir dos registros, comprobar lugar, fechas, cónyuge, padres y padrinos.
5. **Transcribir lo que pone.** Original con su grafía, versión en español actual aparte y lo dudoso marcado. No completar con imaginación.
6. **Las contradicciones se cuentan**, no se esconden: ambas versiones en `note` o en la historia.
7. **De lo reciente a lo antiguo**, generación a generación, sin saltos.
8. **Personas vivas:** `living: true`. No buscar ni guardar datos suyos más allá de lo que aporte la familia.
9. **Antes de buscar en servicios externos**, tener el permiso del usuario para enviar esos nombres. No iniciar sesión por él ni descargar archivos sin que lo apruebe.
10. Respetar las condiciones de cada archivo: si no permite copiar la imagen, guardar la cita y el enlace sin `file`.
