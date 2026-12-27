# Administrar el árbol

Hay dos papeles:

- **Administrador**: los correos del secreto `OWNERS`. Ve y edita todo, y es quien puede borrar, invitar y ver el registro. Puedes tener varios correos tuyos: cada uno necesita también una regla de Access que le deje pasar.
- **Familiar**: todos los demás. Ve personas, documentos, fotos y la nota de cada parentesco, y puede completar y corregir. No ve la pestaña «Notas» ni puede quitar nada: ni una ficha, ni un dato, ni un vínculo. Lo impone el servidor, no solo la pantalla.

La primera vez, cada familiar dice quién es en el árbol y desde entonces lo ve desde su sitio, en cualquier aparato.

## El panel

El botón **Administrar**, arriba a la derecha, solo lo ves tú:

| Pestaña | Qué enseña |
| --- | --- |
| Resumen | Cuándo entró cada persona por última vez, qué hay sin ver y lo último que ha pasado |
| Personas | Quién pide entrar, invitar, quitar el acceso, qué puede hacer cada correo y el máximo para toda la familia |
| Cambios | Quién, cuándo, qué había y qué quedó. Con **Deshacer** en cada guardado |
| Errores | Fallos del servidor, fallos en la pantalla de alguien e intentos no permitidos |
| Accesos | Cada visita, quién ha dicho ser, qué archivos ha subido y qué permisos has cambiado |

La última visita se apunta cada cinco minutos mientras alguien tiene el árbol a la vista. Si vuelve después de media hora, cuenta como otra visita.

Los permisos son **Edita**, **Propone** (lo que cuenta espera en «Aportes»), **Solo mira** y **Sin acceso**. Se aplican al momento. Para parar todos los cambios un rato, pon a la familia en «Solo mira».

El registro no se puede modificar ni borrar: la propia base de datos lo rechaza. Lo que alguien cuenta en el formulario sencillo entra solo si completa algo que faltaba. Si contradice lo que hay, parece repetir a un pariente o avisa de un error, espera en «Aportes».

## Invitar

Se entra **por invitación**. Hay dos barreras: Cloudflare solo manda el código a los correos de su lista, y el programa comprueba además que ese correo esté invitado.

En el menú del título, **Invitar a la familia**. Escribe el correo, elige quién es en el árbol y qué podrá hacer. Después te da el mensaje para mandárselo: el programa no envía nada por ti. Desde ahí también se quita el acceso, que se corta al momento.

### Conectar las invitaciones

Para que la pantalla abra también la puerta de Cloudflare necesita una llave. Se hace una vez, y la llave solo sirve para la regla «Familia»: con ella no se puede tocar nada más de la cuenta. Mientras no exista, hay que añadir cada correo a mano en esa regla.

1. Comprueba que `cloudflare.cuenta` y `cloudflare.reglaFamilia` están en `instancia/config.json` y publicados.
2. En el panel de Cloudflare: Manage account › **Account API tokens** › Create token › **Start from scratch**. Donde pone «Entire Account», elige **Specified Access Policies** y, al lado, **Familia**. En «Individual Access Policy» marca **Read** y **Admin**. Después, Review token y Create.
3. Copia la llave y guárdala con `npm run publicar -- secreto DOOR_TOKEN`. No la pegues en ningún otro sitio.
4. Abre «Invitar a la familia»: el aviso amarillo tiene que haber desaparecido.

## Pedir acceso

Quien no tiene invitación puede pedirla en la portada, en `/pedir`: nombre, correo y de quién es familia. Llega a **Administrar › Personas**, con un número en el escudo, y ahí decides:

- **Aprobar** es invitar: eliges quién es en el árbol y qué podrá hacer, se abre la puerta y te da el mensaje para mandárselo.
- **Rechazar** no borra nada: la solicitud queda plegada al final. Si esa persona insiste, no te vuelve a avisar.

Cualquiera puede escribir ahí el nombre que quiera. Antes de aprobar, confirma por otro medio que el correo es de quien dice ser. La página contesta siempre lo mismo, también si ese correo ya estaba invitado, para que nadie averigüe quién tiene acceso.

El formulario solo puede **dejar** una solicitud: la portada está unida al árbol por una ranura (`worker/entrada.js`) que no lee nada. Admite cinco envíos por minuto desde el mismo sitio y cien solicitudes en espera.

Si has configurado `remitente`, cada solicitud nueva te manda un correo. Va al primero de `OWNERS` que esté verificado en Cloudflare, con un tope de diez al día. Si un aviso no sale, queda en **Administrar › Errores** y la solicitud no se pierde.

La pantalla de entrada de Cloudflare puede llevar tu nombre y una frase que mande a `/pedir` a quien no reciba el código: Zero Trust › Reusable components › Custom pages › **Access login page**. Sale en todas las aplicaciones de la cuenta que usan Access.

## Copias

### Tu configuración: `instancia/`

El árbol está en la nube y el programa en el repositorio, pero `instancia/` (nombre, dominios, identificadores, dibujos y notas) y `CLAUDE.local.md` solo existen en tu equipo. Su copia va a `arbol-familiar-copias`, un almacén privado de R2 en tu cuenta. El sitio no tiene acceso a él.

**Se hace sola** al publicar (`npm run publicar`) y antes de cada `git push`, y solo si algo ha cambiado. Si falla, avisa y no frena lo que estabas haciendo.

| Quiero… | Hago… |
| --- | --- |
| Crear el almacén, una sola vez | `npm run copia -- crear` |
| Guardar una copia ahora | `npm run copia` |
| Ver las que hay | `npm run copia -- lista` |
| Recuperar la última | `npm run copia -- recuperar` |
| Recuperar una anterior | `npm run copia -- recuperar 2027-01-31` (o con la hora, `2027-01-31 18:05`) |

- Cada copia se vuelve a descargar y se compara antes de darla por buena. Las anteriores no se borran nunca.
- Recuperar no pisa nada: si ya tienes `instancia/`, la copia queda aparte, en `.salida/recuperada-…`, para que compares.
- **En un equipo nuevo:** descarga el repositorio, `npx wrangler@4 login`, `npm run copia -- recuperar`, `npm run preparar` y `npm run nube -- bajar`. Con eso lo tienes todo otra vez. Los secretos no hacen falta: siguen en Cloudflare.
- Son archivos `.tgz` normales: también se pueden descargar desde el panel, en R2, y abrir sin este programa.

### El árbol y las fotos: `data/`

- El árbol bueno es el de la nube. `npm run nube -- bajar` lo trae entero a `data/`, con las fotos. Hazlo de vez en cuando y copia esa carpeta a otro disco: así tienes el árbol también fuera de Cloudflare.
- Antes de cada cambio hecho en tu equipo se guarda la versión anterior en `data/.history/` (las últimas 200).
- La exportación GEDCOM normal oculta a quien vive o podría vivir. La «completa» no: no la publiques.
