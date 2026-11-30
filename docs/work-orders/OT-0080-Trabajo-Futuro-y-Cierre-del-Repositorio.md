# OT-0080 · Trabajo futuro y cierre del repositorio

**Rama:** `feature/OT-0080-trabajo-futuro` (sobre `integracion-local`). Solo documentación y `.gitignore`; no cambia código.

## Qué se hizo
- **`docs/Trabajo-Futuro.md` (nuevo):** guía para quien continúe: qué hay, cómo arrancar, qué variables de entorno hay que crear (solo los **nombres**, nunca valores), los pendientes de base de datos (SQL propuestos sin aplicar), la deuda técnica, los pendientes fiscales y de producto, un checklist para llevarlo a producción (no probado) y los cuidados de privacidad antes de hacer público el repositorio.
- **`README.md`:** corregida la línea vieja que decía que el frontend usaba Firebase "en migración" y agregado el enlace a la guía de trabajo futuro y al manual; se aclara que `backend/.env` no está en el repositorio.
- **`.gitignore`:** se excluye `backend/crear-usuarios-demo.mjs` (script local para crear cuentas de prueba; no es parte del producto).

## Revisión previa a subir el repositorio (27-nov-2026)
- **Historial completo** (`git log --all -p`): sin llaves privadas, sin `.env`, sin certificados, sin archivos de datos. **(Corregido en la OT-0082: esta primera revisión tenía un hueco; ver abajo.)** Lo único con aspecto de secreto es público o falso: la llave `anon` de Supabase (rol `anon`), una llave web de Firebase de un archivo heredado, el certificado y la contraseña públicos de **pruebas** del SAT, y llaves falsas dentro de las pruebas. `backend/.env.example` solo tiene texto de relleno.
- **Qué publica algo en la web:** únicamente el flujo `pages.yml`, al subir la rama `dev`. Subir otra rama o una etiqueta solo corre las pruebas (`pruebas.yml`).
- **Estado del remoto:** `integracion-local` ya estaba en GitHub desde el 26-nov (subida hecha por otra sesión). `main` y `dev` son anteriores a este trabajo.

## Pendiente de la persona responsable
Confirmar que el repositorio de GitHub es **privado**; el informe incluye el nombre y la matrícula de la alumna.

## Corrección (OT-0082, 30-nov-2026)
La revisión de arriba buscaba el nombre `FISCALAPI_API_KEY`, pero la variable real se llama `FISCALAPI_KEY`, así que **no vio** una llave real de Fiscalapi (ambiente de pruebas) que estuvo en `backend/.env.example` del 24-jul al 11-ago-2026 y que sigue en el historial público (commit `a3db065`; el `b07baf0` solo la quitó del archivo). Un escaneo más amplio (cualquier variable con `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `TENANT`, `API` o `CSD`, en líneas agregadas **y** borradas) encontró únicamente ese caso. Esa llave no es la que usa hoy el backend; la persona responsable informó que ya estaba revocada (OT-0082). Detalle y acciones en `docs/Trabajo-Futuro.md`, sección 8.
