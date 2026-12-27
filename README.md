# Baúl Digital: árbol familiar privado

Un sitio para reunir a la familia, sus documentos y su historia. Se usa en tu equipo o se publica en tu propia cuenta de Cloudflare para que la familia lo complete desde el teléfono, por invitación y sin contraseñas.

![El árbol en abanico, con una familia inventada](docs/img/arbol.png)

- **El árbol**, en abanico, círculo, líneas de vida o mapa, y visto desde el sitio de cada persona.
- **Documentos** con su transcripción y su fuente. Cada parentesco dice si está confirmado, es probable o es una hipótesis.
- **Un formulario de letra grande** para que cualquiera cuente lo que sabe, con una pregunta por pantalla.
- **Permisos y registro.** La familia completa y corrige; solo quien administra borra. Todo cambio queda anotado y se puede deshacer.
- **Sin dependencias ni compilación.** Node y módulos ES. Importa y exporta GEDCOM.

La interfaz está en español.

## Probarlo en un minuto

Hacen falta [Node](https://nodejs.org) 22.13 o posterior y git 2.29 o posterior.

```bash
git clone https://github.com/antaresnet/family-tree-vault.git
cd family-tree-vault
npm run demo     # una familia inventada, en http://localhost:4322
npm start        # tu árbol, vacío, en http://localhost:4321
```

No hay nada que instalar. En Windows también vale el doble clic en `abrir.cmd`.

## Compartirlo con tu familia

Cada familia publica su copia en su cuenta de Cloudflare: el árbol en una base de datos (D1), las fotos en un almacén privado (R2) y una puerta (Access) que pide el correo y manda un código. El uso normal de una familia cabe en los planes gratuitos; lo que se paga es el dominio, y es opcional.

**[Guía de despliegue, paso a paso](docs/despliegue.md)**

## Lo tuyo no está aquí

Este repositorio solo tiene el programa. Lo de cada familia vive en carpetas que git no guarda:

| Carpeta | Qué hay | Dónde se conserva |
| --- | --- | --- |
| `data/` | Personas, documentos y fotos | En tu equipo y, si publicas, en tu Cloudflare |
| `instancia/` | Nombre de la familia, dominio, identificadores y dibujos propios | En tu equipo, con copia privada en tu Cloudflare: `npm run copia` |
| `.salida/` | Lo que se genera para publicar | Se puede borrar siempre |

Antes de cada commit, `npm run privado` comprueba que no se cuele nada tuyo: ni correos, ni llaves, ni nombres que estén en tu árbol. Se activa con `npm run preparar`.

## Órdenes

| Quiero… | Hago… |
| --- | --- |
| Abrir mi árbol | `npm start` |
| Ver el ejemplo | `npm run demo` |
| Traer un árbol de otro programa | Menú del título › Importar GEDCOM, o `npm run import -- archivo.ged` |
| Revisar fechas imposibles y vínculos sin prueba | `npm run check` |
| Revisar mi configuración | `npm run preparar` |
| Publicar el programa | `npm run publicar` |
| Guardar copia de mi configuración y de la base de datos, o recuperarlas | `npm run copia` · `npm run copia -- recuperar` |
| Llevar el árbol a la nube, o traerlo | `npm run nube -- subir` · `npm run nube -- bajar` |
| Pasar las pruebas | `npm test` |

## Más

- [Despliegue en Cloudflare](docs/despliegue.md)
- [Administrar: invitaciones, permisos y registro](docs/administrar.md)
- [Seguridad y qué hacer si te atacan](docs/seguridad.md)
- [Cómo está hecho y cómo se cambia](docs/desarrollo.md)

## Licencia

[MIT](LICENSE): puedes usarlo, cambiarlo y compartirlo si conservas el aviso de autoría. El mapa del mundo es de [Natural Earth](https://www.naturalearthdata.com), de dominio público.
