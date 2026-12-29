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

El formulario pregunta solo por lo que falta, empezando por lo más cercano a quien lo abre. Cuando a varios hermanos les falta la madre o el padre, lo pregunta **una sola vez** para todos: ofrece a las parejas que ya están en el árbol, por si es una de ellas, y pide decir de quiénes lo es, porque los hermanos pueden ser de madres distintas. Si a alguno ya le habían puesto la suya, la respuesta espera en «Aportes» y al aceptarla no se le cambia.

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

Todas van a `arbol-familiar-copias`, un almacén privado de R2 en tu cuenta. El sitio no tiene acceso a él. Se guardan dos cosas:

- **Tu configuración**: `instancia/` (nombre, dominios, identificadores, dibujos y notas) y `CLAUDE.local.md`, que solo existen en tu equipo.
- **La base de datos entera**: el árbol, los invitados, sus permisos, las solicitudes y el registro de cambios. Las fotos no van aquí: mira [El árbol y las fotos](#el-árbol-y-las-fotos-data).

**Se hacen solas** antes de publicar (`npm run publicar`) y antes de cada `git push`, y solo si algo ha cambiado. Si fallan, avisan y no frenan lo que estabas haciendo. Lo que cambia la familia entre una y otra no dispara ninguna: si hay mucho movimiento, ejecuta `npm run copia` de vez en cuando.

| Quiero… | Hago… |
| --- | --- |
| Crear el almacén, una sola vez | `npm run copia -- crear` |
| Guardar una copia ahora | `npm run copia` |
| Ver las que hay | `npm run copia -- lista` |
| Recuperar mi configuración | `npm run copia -- recuperar` |
| Recuperar la base de datos, como archivo | `npm run copia -- recuperar base` |
| Recuperar una anterior | Añade la fecha: `npm run copia -- recuperar 2027-01-31` (o con la hora, `2027-01-31 18:05`) |

- Cada copia se vuelve a descargar y se compara antes de darla por buena. La de la base de datos, además, se carga entera en una de paso para comprobar que se puede restaurar. Las anteriores no se borran nunca.
- Recuperar no pisa nada: si ya tienes `instancia/`, la copia queda aparte, en `.salida/recuperada-…`, para que compares. La base de datos se queda en un archivo `.sql` y la nube sigue igual.
- **En un equipo nuevo:** descarga el repositorio, `npx wrangler@4 login`, `npm run copia -- recuperar`, `npm run preparar` y `npm run nube -- bajar`. Con eso lo tienes todo otra vez. Los secretos no hacen falta: siguen en Cloudflare.
- Son archivos `.tgz` y `.sql.gz` normales: también se pueden descargar desde el panel, en R2, y abrir sin este programa. Llevan correos y datos de la familia: no los mandes a nadie.

### Volver atrás la base de datos

Para un cambio suelto no hace falta nada de esto: quien administra lo deshace en «Administrar», pestaña «Cambios». Esto es para un desastre.

1. **Si ha sido hace poco**, Cloudflare guarda la historia de la base de datos: 7 días en el plan gratuito y 30 en el de pago. Es lo más rápido. Pon la hora exacta a la que quieres volver. Eso **pierde todo lo que se haya hecho después**, así que guarda antes una copia:
   ```bash
   npm run copia
   npx wrangler@4 d1 time-travel restore arbol-familiar --config .salida/wrangler.json --timestamp "2027-01-31T18:05:00Z"
   ```
   La hora va en UTC. La orden pide confirmación y al terminar enseña un código para deshacerla: apúntalo.
2. **Si es más antiguo, o la base de datos ya no existe**, usa una copia. Solo se carga en una base de datos vacía:
   ```bash
   npm run copia -- recuperar base 2027-01-31
   npx wrangler@4 d1 execute arbol-familiar --remote --config .salida/wrangler.json --file .salida/base-….sql
   ```
   Si la base de datos ya no está, `npm run publicar` crea antes una vacía; no uses `-- tablas`, que la copia ya las trae. Si sigue ahí pero estropeada, prueba primero el punto 1: vaciarla o borrarla no tiene vuelta.

### El árbol y las fotos: `data/`

- El árbol bueno es el de la nube. `npm run nube -- bajar` lo trae entero a `data/`, con las fotos. Hazlo de vez en cuando y copia esa carpeta a otro disco: así tienes el árbol también fuera de Cloudflare.
- Antes de cada cambio hecho en tu equipo se guarda la versión anterior en `data/.history/` (las últimas 200).
- La exportación GEDCOM normal oculta a quien vive o podría vivir. La «completa» no: no la publiques.
