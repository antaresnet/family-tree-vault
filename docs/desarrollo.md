# Cómo está hecho

Node y módulos ES, sin dependencias y sin compilación: lo que hay en `public/` es lo que recibe el navegador.

```
              ┌──────────────── programa (este repositorio) ────────────────┐
 tu equipo    │ server.mjs ─ scripts/store.mjs ─► data/                     │
              │      │                                                      │
              │      ├── public/      la aplicación y su lógica (lib/)      │
              │      │                                                      │
 Cloudflare   │ worker/ ─► D1 (árbol y registro), R2 (fotos), Access (puerta)│
              │      ▲                                                      │
              │      └── solo «pedir» ── portada/   página pública          │
              └─────────────────────────────────────────────────────────────┘
 lo tuyo        instancia/config.json ─► scripts/instancia.mjs ─► .salida/ ─► wrangler
```

| Carpeta | Qué hay |
| --- | --- |
| `public/lib/` | Lógica pura: fechas, parentescos, dibujos, GEDCOM, permisos. La usan el navegador, el servidor local y la nube |
| `public/views/` | Una vista por archivo |
| `server.mjs` | La API en tu equipo, solo en 127.0.0.1 |
| `worker/` | La misma API en Cloudflare, con identidad, permisos, registro y vigía |
| `portada/` | La página pública: otro Worker, sin acceso a los datos |
| `scripts/instancia.mjs` | Une el programa con la configuración de cada familia |
| `test/` | Pruebas con `node:test`. `test/support/nube-falsa.mjs` simula D1, R2 y Access |

Las decisiones y las reglas que no se deben romper están en [CLAUDE.md](../CLAUDE.md). Sirven igual para personas que para asistentes de programación.

## Cambiar algo

```bash
git switch -c mi-cambio
npm test
node test/support/nube-falsa.mjs --rol family   # la nube, simulada, en http://localhost:4340 (antes, npm run demo:datos una vez)
npm run publicar -- --ensayo                    # lo que se publicaría, sin publicarlo
git commit -am "Qué cambia y por qué"
git push -u origin mi-cambio
```

En `--rol` puedes poner `owner`, `family` o `tia`. Prueba siempre a 390 y 320 px de ancho.

Al publicar y al hacer `git push` se guarda también una copia de `instancia/` y de la base de datos en tu almacén privado, si han cambiado (`scripts/copia.mjs`; ver [Copias](administrar.md#copias)).

Las pruebas se pasan solas en cada cambio que llega a GitHub. Publicar en Cloudflare se hace desde tu equipo: el repositorio no tiene, ni debe tener, llaves de nadie.

## Lo de cada familia, aparte

Si algo depende de la familia (un nombre, un dominio, un dibujo), no se escribe en el programa. Va en `instancia/config.json`, y `scripts/instancia.mjs` lo pone en su sitio. Para añadir un ajuste nuevo: `RULES` en ese archivo, `instancia.ejemplo.json`, la tabla de [despliegue.md](despliegue.md) y una prueba.

`npm run privado` mira lo que git está a punto de guardar y para el commit si encuentra:

- archivos de `data/` o `instancia/`, correos, llaves o identificadores de Cloudflare;
- tus dominios y correos, y los nombres y apellidos de `data/people.json`.

Los ejemplos y las pruebas usan familias inventadas. Si un nombre corriente de un ejemplo coincide con el de un pariente, añádelo a `permitir` en `instancia/privado.json`; ahí también puedes poner en `buscar` otras palabras que no quieras ver nunca en el repositorio.

```json
{ "buscar": ["el pueblo de mis abuelos"], "permitir": ["ana", "josé"] }
```
