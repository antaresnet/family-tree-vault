# Publicarlo en Cloudflare

Al terminar tendrás dos direcciones: una portada pública, sin ningún dato (`tudominio.org`), y el árbol, al que solo entra quien invites (`arbol.tudominio.org`).

El orden importa. **Los datos se suben los últimos**, cuando ya has comprobado que la puerta cierra. Hasta entonces el programa responde «todavía no está listo» y no abre a nadie.

## Qué necesitas

- Node 22.13 o posterior y este repositorio descargado.
- Una cuenta de Cloudflare, con la verificación en dos pasos activada.
- **R2** activado una vez en el panel (menú R2). Cloudflare pide una tarjeta aunque no pases de lo gratuito.
- Recomendado: un dominio en esa cuenta. Sin él también funciona; mira [Sin dominio propio](#sin-dominio-propio).

## 1. Tu configuración

```bash
npm run preparar
```

La primera vez crea `instancia/config.json`. Ábrelo y rellena lo que ya sepas; el resto lo irás completando en los pasos siguientes. Repite la orden cuando quieras: revisa lo escrito y te dice qué falta.

| Campo | Qué es |
| --- | --- |
| `nombre` | El nombre completo: «Baúl Digital Familia Prado» |
| `titulo` | El título grande de la portada |
| `dibujo` | Qué se ve en el dibujo, para quien usa lector de pantalla |
| `pais` | Idioma y país: `es_ES`, `es_MX`… |
| `portada` | Tu dominio: `tudominio.org` |
| `arbol` | La dirección del árbol: `arbol.tudominio.org` |
| `contacto` | El correo que verá la familia si algo falla |
| `remitente` | El correo que firma los avisos. Vacío hasta el paso 8 |
| `cloudflare.cuenta` | «Account ID». En el panel, busca «Copy account ID» (Ctrl + K) |
| `cloudflare.zona` | «Zone ID». En la página de tu dominio, al final de «Overview», apartado «API». Vacío hasta el paso 9 |
| `cloudflare.equipo`, `audiencia`, `reglaFamilia` | Salen en los pasos 4 y 5 |
| `cloudflare.workerPortada` | Nombre del Worker de la portada. Puedes dejar el que viene |
| `cloudflare.copias` | El almacén de las copias. Se rellena solo en el paso 2 |

Aquí no va ninguna contraseña. Aun así, la carpeta `instancia/` no se sube nunca al repositorio: su copia va a un almacén privado de tu cuenta, que se crea en el paso siguiente.

## 2. Publicar el programa, sin datos

```bash
npx wrangler@4 login
npm run publicar
npm run publicar -- tablas
```

La primera orden abre el navegador: comprueba que la sesión sea de la cuenta correcta. La segunda pasa las pruebas, crea la base de datos y el almacén, y publica las dos partes. La tercera prepara la base de datos.

Y para no perder nunca tu configuración ni la base de datos:

```bash
npm run copia -- crear
npm run copia
```

Eso crea un almacén privado, distinto del de las fotos, y guarda la primera copia. Desde entonces se hace sola; mira [Copias](administrar.md#copias).

Con `-- --ensayo` al final, `npm run publicar` hace lo mismo sin publicar nada.

## 3. Di quién administra

```bash
npm run publicar -- secreto OWNERS
```

Escribe tu correo cuando lo pida; si usas varios, separados por comas. Quien esté en esta lista ve y borra todo. No se enseña a nadie.

## 4. Pon la puerta

En el panel de Cloudflare:

1. **Zero Trust.** Si es la primera vez, elige un nombre de equipo y el plan Free (hasta 50 personas).
2. **Integrations › Identity providers › Add new › One-time PIN.** Es lo que manda el código al correo.
3. **Workers & Pages › `arbol-familiar` › Security › Enable access**, para todo el tráfico («All traffic»). No uses «Protect all Workers»: cerraría también tus otros programas.
4. **Zero Trust › Access controls › Applications**, y abre la aplicación recién creada:
   - Crea una regla «Allow» llamada **Familia**, solo para esta aplicación, con Include › Emails y tu correo.
   - En «Login methods», marca **One-time PIN**.
   - En la sesión, HTTP Only y SameSite Lax.
5. Abre la regla «Familia». Su identificador son las 36 letras y guiones de la dirección de la página, entre `policies/` y `/edit`: va en `reglaFamilia`.

## 5. Une la puerta con el programa

Abre `https://arbol.tudominio.org` en una ventana privada. Te llevará a una dirección como esta:

`https://tu-equipo.cloudflareaccess.com/cdn-cgi/access/login/…?kid=…`

- El principio, hasta `.com`, va en `equipo`.
- Lo que hay detrás de `kid=`, 64 letras y números, va en `audiencia`.

```bash
npm run publicar
```

## 6. Comprueba la puerta

En una ventana privada:

- Tiene que pedir el correo antes de enseñar nada.
- Con un correo que no esté en la regla no debe llegar ningún código.
- Con el tuyo, entras a un árbol vacío y ves el botón **Administrar**.

Si algo de esto falla, no sigas.

## 7. Sube tu árbol e invita

```bash
npm run nube -- subir
```

Después, en el menú del título, **Invitar a la familia**. Para que invitar desde ahí abra también la puerta de Cloudflare hace falta una llave: el propio panel enseña los pasos. También están en [Administrar](administrar.md#conectar-las-invitaciones).

Desde este momento **el árbol bueno es el de la nube**. Usa `npm run nube -- bajar` como copia de seguridad y antes de cambiar nada en tu equipo. Si los dos lados han cambiado, el programa se para antes de pisar nada.

## 8. Avisos por correo (opcional)

Para que te llegue un correo cuando alguien pida entrar:

1. **Compute › Email Service › Email Sending › Onboard Domain**, y elige tu dominio. Cloudflare añade los registros. Si ya usas ese dominio para tu correo, revisa antes lo que va a añadir.
2. En **Destination addresses**, añade y verifica tu correo. Con el plan gratuito solo se puede escribir a direcciones verificadas.
3. Escribe el remitente en `remitente`, por ejemplo `avisos@tudominio.org`, y ejecuta `npm run publicar -- arbol`.

## 9. El vigía y los ajustes del dominio (opcional, recomendado)

El vigía mira el tráfico cada cinco minutos y te escribe si alguien ataca el sitio. Necesita `zona` en la configuración y una llave que solo sabe leer estadísticas. Los pasos, y los ajustes del dominio que conviene activar, están en [Seguridad](seguridad.md).

## Tu propio dibujo

La portada trae un árbol genérico. Para poner el tuyo, deja en `instancia/portada/` archivos **con el mismo nombre** y ejecuta `npm run publicar -- portada`:

| Archivo | Tamaño |
| --- | --- |
| `arbol-480.webp`, `arbol-720.webp`, `arbol-960.webp` | 480 × 315, 720 × 472 y 960 × 630, menos de 180 KB |
| `compartir.jpg` | 1200 × 630, menos de 300 KB. Sale al enviar el enlace por WhatsApp y lleva el título escrito |
| `icon.svg`, `icono-180.png` | Los iconos |

El navegador guarda los `arbol-*.webp` un año: quien ya haya visitado la portada puede tardar en ver un dibujo nuevo.

## Sin dominio propio

Deja vacíos `portada`, `remitente` y `cloudflare.zona`, y pon en `arbol` la dirección gratuita, `arbol-familiar.TU-CUENTA.workers.dev` (el final sale en Workers & Pages, en «Your subdomain»). Funciona el árbol, con su puerta y sus invitaciones. No hay portada, ni «Pedir acceso», ni avisos por correo, ni vigilancia del tráfico.

## Actualizar

```bash
git pull
npm run publicar
```

Publicar cambia el programa, nunca los datos. Si una versión trae cambios en `worker/schema.sql`, ejecuta también `npm run publicar -- tablas`: solo añade lo que falta.

## Si algo no va

| Lo que pasa | Por qué |
| --- | --- |
| «Todavía no está listo: falta configurar el acceso» | Falta `equipo`, `audiencia` o el secreto `OWNERS` |
| «No tienes acceso a este árbol» sin haber pedido el correo | La petición no ha pasado por Access: repite el paso 4.3 |
| Pide el correo, pero el código no llega | Ese correo no está en la regla «Familia», o ha ido a la carpeta de no deseado |
| «A este árbol se entra por invitación» | Está en la regla de Cloudflare, pero no invitado en el programa |
| La dirección no existe recién publicada | El DNS tarda. Espera una hora o prueba con datos móviles |
| `wrangler` dice que no tienes permiso | La sesión es de otra cuenta: `npx wrangler@4 login` |
