# OT-0081 · Fusión de `dev` (landing, login y registro rediseñados) en `integracion-local`

**Rama:** `feature/OT-0081-fusion-dev` (sobre `integracion-local`). Se hizo una fusión con `origin/dev` (commit `054568b`, 30-sep-2026) para que la rama final tenga también el rediseño que el equipo hizo en `dev` después del 15-sep.

## Por qué
`integracion-local` salió de `dev` el 15-sep-2026. Después, `dev` recibió 16 commits (PR #35 al #38: rediseño de la landing, el login y el registro, footer con contacto y redes, ajuste del flujo de registro) que `integracion-local` no tenía. Sin esta fusión, la entrega tendría el panel completo pero la landing, el login y el registro en su versión vieja.

## Qué entró de `dev`
Landing nueva (`index.html`), registro (`registro.html`, `auth-registro.js`), login rediseñado (fondo y textos), logo en imagen en el panel y en el login, efecto parallax del panel de marca (`app.js`), estilos (`styles.css`) e imágenes nuevas en `frontend/img/`. Se descartó el archivo con nombre corrupto que `dev` ya había limpiado.

## Conflictos y cómo se resolvieron
- **Un solo conflicto real: `frontend/index.html`.** `integracion-local` había agregado (dc29692) un menú móvil para la landing (24 líneas: `.nav-toggle`); el rediseño de `dev` trae su **propio** menú móvil (`.nav-burger` con menú desplegable) y reescribe esa parte de la página. Se tomó **la versión de `dev` completa**; el parche de `integracion-local` quedó sustituido. El resultado es idéntico a `index.html` de `dev`.
- **`app.js`, `dashboard.html`, `login.html` y `styles.css` se fusionaron solos.** Se comprobó que la fusión conserva ambos lados: respecto a `integracion-local`, solo se agregó lo de `dev` (app.js +15, dashboard.html 2 líneas, login.html 74, styles.css 147); respecto a `dev`, solo quedan nuestras diferencias (versiones de scripts, selector de empresa, buscador, etc., y las correcciones de login).

## Pruebas
`npm run test:ci` en verde con el árbol fusionado; los 26+ archivos JS pasan la revisión de sintaxis.

## No verificado / a tener en cuenta
- La revisión visual de la landing, el login y el registro se hace en el panel después de integrar.
- `dev` conserva un comentario de que el registro vuelve a `dashboard.html` "mientras se arregla CORS en Railway": es un tema pendiente del equipo, no de esta fusión.
- Esta fusión **no** cambia `dev` ni `main`; solo `integracion-local`.
