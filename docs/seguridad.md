# Seguridad

- **Nadie llega a los datos sin dos permisos**: el de Cloudflare Access y el de la lista de invitados, que el programa comprueba en cada petición. Con dominio propio, la dirección `workers.dev` está apagada para que no haya otra entrada.
- **Sin configurar, está cerrado.** Si falta algo del acceso, no entra nadie.
- **La página solo ejecuta su propio código** (`worker/seguridad.js`): ni programas ni estilos escritos dentro del HTML, ni de otros sitios, y el navegador rechaza el texto que intente convertirse en página.
- **Las subidas se miran por dentro**: el tipo sale del contenido del archivo, no de su nombre. Solo entran fotos y PDF.
- **Hay un freno** de 600 lecturas o 60 cambios por minuto y persona, para que una cuenta robada no pueda vaciar el árbol de golpe ni llenarlo.
- **La portada no tiene datos**: ni base de datos, ni fotos, ni secretos. Ahí nunca va un nombre, una fecha ni una foto de nadie.
- **Las llaves valen para una sola cosa** y son secretos del Worker, nunca archivos: `DOOR_TOKEN` cambia la regla «Familia» y `WATCH_TOKEN` lee estadísticas.

¿Has encontrado un fallo de seguridad? Avisa en privado desde la pestaña «Security» del repositorio, si está disponible, y no lo cuentes en un «issue» público.

## Ajustes del dominio

No están en estos archivos: se hacen una vez en el panel de Cloudflare.

| Ajuste | Dónde |
| --- | --- |
| Siempre https | Tu dominio › SSL/TLS › Edge Certificates › Always Use HTTPS |
| TLS 1.2 como mínimo | En la misma página, Minimum TLS Version |
| DNSSEC | Tu dominio › DNS › Settings |
| Aviso de ataques | Notifications › Add › HTTP DDoS Attack Alert |
| Sesión de Access con HTTP Only y SameSite Lax | Zero Trust › Access controls › Applications › la del árbol |

## El vigía

Cada cinco minutos (`worker/vigia.js`) mira si alguien ataca tu dominio o el árbol. Si es así, te escribe con los pasos para activar «Under Attack Mode», y otra vez cuando pasa. Solo mira y avisa: nunca cambia nada en Cloudflare. Lo último que ha visto está en **Administrar › Resumen**.

| Correo | Cuándo sale |
| --- | --- |
| Actividad sospechosa | En diez minutos se rechazan 1.000 peticiones o llegan 5.000 en total, y además es cinco veces lo normal |
| Ataque: activa «Under Attack Mode» | Lo mismo, con 5.000 rechazadas o 30.000 en total |
| Ya ha pasado | Media hora seguida de calma después de un aviso |
| Revisa la puerta del árbol | Tres o más peticiones llegan al programa sin haber pasado por Access |
| Una cuenta invitada hace cosas raras | Veinte intentos no permitidos desde el mismo correo en diez minutos |
| El vigía no puede ver el tráfico | Más de una hora sin cifras de Cloudflare; casi siempre, porque se ha borrado la llave |

Salen ocho correos al día como mucho. Los límites están al principio de `worker/vigia.js`. Los pequeños barridos de robots que Cloudflare para solo no avisan: los tiene cualquier página.

### Conectar el vigía

Sin su llave vigila solo lo que pasa dentro del árbol. Se hace una vez, con los [avisos por correo](despliegue.md#8-avisos-por-correo-opcional) ya funcionando:

1. Escribe el «Zone ID» de tu dominio en `cloudflare.zona`, en `instancia/config.json`, y ejecuta `npm run publicar -- arbol`.
2. En el panel de Cloudflare: Manage account › **Account API tokens** › Create token › **Start from scratch**. Donde pone «Entire Account», elige **Specified Domains** y, al lado, tu dominio. Abre **Analytics & Logs** y en «Zone Analytics» marca **Read**. Nada más. Después, Review token y Create.
3. Copia la llave y guárdala con `npm run publicar -- secreto WATCH_TOKEN`. No la pegues en ningún otro sitio.
4. En unos minutos te llega el correo «El vigía de tu sitio ya está en marcha».

## Si te atacan

1. Panel de Cloudflare › tu dominio › Overview. A la derecha, baja hasta **Quick Actions** y activa **Under Attack Mode**.
2. Abre tu portada: antes de cargar saldrá unos segundos una pantalla que comprueba el navegador. A la familia también le saldrá; quien tenga el árbol abierto puede necesitar recargar la página.
3. Cuando llegue el correo «Ya ha pasado», quítalo en el mismo sitio.

Si lo que sospechas es de una cuenta y no del tráfico, quítale el acceso en **Administrar › Personas**: se corta al momento.
