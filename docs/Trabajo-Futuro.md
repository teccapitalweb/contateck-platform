# Trabajo futuro · CONTATECK

Guía para quien continúe el proyecto. Dice **qué hay, qué falta y qué cuidar**. Todo lo que aquí se afirma sale del repositorio y de las revisiones hechas hasta el 27-nov-2026; lo que no se pudo comprobar se marca como tal. **No contiene ninguna llave, contraseña ni certificado**: solo los *nombres* de las variables que hay que crear.

## 1. Estado al cierre de la residencia (27-nov-2026)

- **Dónde está el trabajo:** rama `integracion-local` de este repositorio (y la etiqueta de cierre `v1.0-residencia-2026-11`, si ya se creó). `main` y `dev` son anteriores y **no** tienen este trabajo.
- **Qué hace el sistema:** panel web de contabilidad, ventas y cobranza, facturación CFDI 4.0, nómina, SAT y Fiscal (obligaciones, DIOT, IVA, contabilidad electrónica), equipo y roles, y un asistente de consulta por reglas. Seis roles (director, admin, contador, auditor, rh, vendedor) con aislamiento por empresa (RLS).
- **Qué se probó:** `npm run test:ci` (sin red, sin llaves y sin base de datos) y revisiones en pantalla de los roles en la empresa de pruebas "Empresa Demo C". El detalle está en `docs/informe/` (`Matriz-Cronograma-vs-Plataforma.md`, `Funciones-del-Panel-vs-Estado.md`, `Manual-de-Usuario.md`).
- **Qué NO está listo para producción:** ver las secciones 3 a 6. En resumen: el timbrado es de **pruebas**, los criterios fiscales están **por validar con un contador**, y varios cambios de base de datos están **propuestos y sin aplicar**.

## 2. Cómo arrancar

Pasos completos en `docs/informe/Guia-de-Instalacion-y-Operacion.md`. Resumen: Node 22+, `cd backend && npm install`, copiar `backend/.env.example` a `backend/.env`, llenarlo, `npm start`, y servir `frontend/` con cualquier servidor de archivos.

## 3. Lo que NO está en el repositorio (y debe crearse)

Los secretos **no se suben nunca** (`.gitignore` excluye `.env`, `*.key`, `*.cer`, `*.pfx` y `csd/`). Cada persona crea su `backend/.env` a partir de `backend/.env.example`. Variables (solo nombres):

| Variable | De dónde sale |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Panel de Supabase → Project Settings → API. La `anon` es pública; la `service_role` es **secreta** y nunca va al frontend |
| `FISCALAPI_URL`, `FISCALAPI_KEY`, `FISCALAPI_TENANT` | Cuenta del proveedor de timbrado (pruebas o producción) |
| `EMISOR_RFC`, `EMISOR_NOMBRE`, `EMISOR_REGIMEN`, `EMISOR_CP`, `EMISOR_CSD_CER`, `EMISOR_CSD_KEY`, `EMISOR_CSD_PASSWORD` | **Solo producción:** datos y certificado de sello digital (CSD) reales de la empresa emisora. Sin ellos se usa el certificado público de pruebas del SAT |
| `EMISOR_REGISTRO_PATRONAL` | Registro patronal del IMSS de la empresa (obligatorio en el CFDI de nómina con contratos 01 a 08). Con el emisor de pruebas se usa un valor de ejemplo |
| `REQUIRE_AUTH`, `ALLOWED_ORIGINS`, `PORT` | Operación del backend: `REQUIRE_AUTH=true` **siempre** en producción |
| `ASISTENTE_MODO`, `ANTHROPIC_API_KEY`, `IA_*` | Solo si algún día se activa el modo IA del asistente (hoy está en `reglas`, sin costo) |
| `FIREBASE_SERVICE_ACCOUNT` | Heredado; ver sección 5 |

**Respalda tu `.env` en un lugar seguro** (un gestor de contraseñas): no está en git y, si se pierde, hay que recrear las llaves.

## 4. Pendientes de base de datos

Los scripts de `database/` se corren a mano en el SQL Editor de Supabase. **Los que dicen `PROPUESTA` no se han ejecutado.**

| Pendiente | Archivo | Nota |
|---|---|---|
| Cerrar la escritura de `cfdis_proveedor` a contador, admin y director | `OT-0070-cfdis-proveedor-solo-contables-PROPUESTA.sql` | Hoy la regla solo exige ser de la misma empresa |
| Exigir póliza de causación al confirmar pagos | `OT-0051-pagos-exigir-causacion-PROPUESTA.sql` | Opcional; hoy solo hay alerta |
| Revocar escritura al rol `anon` | ver `OT-0047-Comparacion-Esquema-DEV.md` | Endurecimiento sin aplicar |
| Aplicar en **producción** lo que ya está en DEV | OT-0056 (multiempresa), OT-0064 (desglose y timbrado de nómina), OT-0072 (editar y cancelar un pago) | No existe aún un proyecto de producción probado |
| Limpieza opcional de columnas de una propuesta alternativa de nómina | ver el cierre de la OT-0064 | Columnas vacías que no estorban |
| **Migración única para reconstruir la base desde cero** | — | No existe: se construyó con scripts sucesivos. Consolidarla es lo primero antes de producción |
| Endurecer la **lectura** por rol | — | Hoy cualquier rol de la empresa puede leer facturas, pólizas y ventas si habla directo con la API (la pantalla se lo oculta, la base no) |

## 5. Deuda técnica conocida

- **Firebase heredado:** `frontend/firebase-config.js`, `frontend/data-firestore.js` (parte del formulario de empleados y pólizas) y un panel de plataforma "Firebase (heredado)". La fuente oficial de datos y de autenticación es Supabase. Conviene retirarlo.
- **El frontend no se compila:** son archivos JS sueltos, con versión manual en `dashboard.html` (`?v=N`) para saltar el caché. Un empaquetador o un componente de interfaz reduciría errores.
- **Pruebas:** las de aislamiento contra una base real (`test-aislamiento-empresas.js`, `test-rls-aislamiento.js`…) necesitan credenciales y no están en `test:ci`. Faltan pruebas de extremo a extremo con navegador y revisión en teléfonos.
- **Asistente:** reconoce temas por palabras clave; el modo IA existe y no se probó con un proveedor real.
- **Conteos y cifras** del informe salen de búsquedas en el código y de consultas a DEV; vuelve a medirlos si cambian.

## 6. Pendientes fiscales y de producto

**Necesitan a un contador** (no se resolvieron: la contadora no respondió; se trabajó con fuentes oficiales y todo está marcado "por validar"): criterios de nómina (percepciones, ISR y subsidio como deducción y otro pago), fórmulas de IVA, DIOT e ISR, revisión del Código Agrupador, qué hacer con pólizas anuladas, y el doble ingreso Ventas contra Facturación.

**Producto que no existe:**
- Timbrado de nómina y masivo con un **emisor real** (CSD, registro patronal y datos fiscales reales de cada empleado).
- Cancelar CFDI de nómina; nóminas extraordinarias, incapacidades, horas extra y finiquitos.
- Corregir un pago **ya confirmado**; REP (complemento de pago) para facturas a plazo.
- ISR provisional exacto (hoy es un estimado solo para el régimen 601).
- Presentar declaraciones ante el SAT (hoy se registran; la presentación se hace en su portal con la e.firma).

## 7. Llevarlo a producción (checklist, **no probado**)

1. Proyecto de Supabase de producción, con plan de pago (el gratuito se **pausa** tras ~7 días sin uso) y respaldos.
2. Consolidar y probar una migración única; aplicar las propuestas de la sección 4.
3. Backend en un servicio (el proyecto usó Railway) con `REQUIRE_AUTH=true`, `ALLOWED_ORIGINS` correcto y las variables de la sección 3.
4. Emisor real: CSD y registro patronal reales; validar los criterios fiscales con un contador **antes** de timbrar nada real.
5. Frontend: hoy se publica en GitHub Pages **al subir la rama `dev`** (`.github/workflows/pages.yml`). **Cuidado:** cualquier push a `dev` publica el panel en internet.
6. Dominio y HTTPS; revisar el aviso de privacidad y los términos.
7. Prueba completa por rol en producción, y retirar las cuentas y datos de demostración.

## 8. Secretos y privacidad (el repositorio es PÚBLICO)

El repositorio `teccapitalweb/contateck-platform` es **público**. Revisión del historial completo (27-nov-2026, repetida con un escaneo más amplio el 30-nov-2026):

- **Hallazgo: una llave real de Fiscalapi estuvo expuesta.** Del 24-jul al 11-ago-2026, `backend/.env.example` tuvo la llave de la API (`FISCALAPI_KEY`) y el identificador de cuenta (`FISCALAPI_TENANT`) del ambiente de **pruebas** (`test.fiscalapi.com`). El commit `b07baf0` los quitó del archivo, pero **siguen en el historial público** (commit `a3db065`). Se comprobó, sin mostrarla, que esa llave **no es la que usa hoy el backend**; el identificador de cuenta sí es el mismo. **Estado:** el 30-nov-2026 se revisó el panel de Fiscalapi: la llave expuesta (creada el 22-jun-2026, descripción `contateck-backend`) seguía **activa** junto a la de reemplazo (creada el 11-ago-2026). Ese mismo día la persona responsable la **revocó** desde Acciones → Revocar API Key (lo informó ella; no se pudo comprobar desde el repositorio). La llave de reemplazo es la que usan el backend y Railway y se guarda solo en `backend/.env`. Con la llave expuesta revocada, que siga visible en el historial no permite usar la cuenta; se decidió **no reescribir la historia**. La llave nueva nunca debe subirse a git ni escribirse en `.env.example`.
- **Lo demás con aspecto de secreto es público o falso:** la llave `anon` de Supabase (pública por diseño), una llave web de Firebase de código heredado, el certificado y la contraseña públicos de **pruebas** del SAT y llaves falsas dentro de las pruebas. No hay `.env`, certificados ni archivos de datos en el historial.
- **Datos personales a la vista:** en `docs/informe/` el nombre y la matrícula de la alumna; en `docs/work-orders/` y `database/` algunos correos (de la cuenta del equipo y personales); en `frontend/data.js` y `database/seed.sql` RFC de empresas de demostración; y la referencia del proyecto de Supabase DEV. Quitarlos de la rama actual **no** los borra del historial: para eso habría que reescribir la historia (decisión destructiva y de todo el equipo).
- **Otro repositorio:** `teccapitalweb/contateck-backend` es **privado** y quedó sin cambios desde hace meses (versión anterior con Firebase). El trabajo actual vive en `contateck-platform` (frontend y backend juntos).
- **Antes de seguir publicando:** volver a correr un escaneo de secretos que revise **también las líneas borradas** del historial, no solo las agregadas.

## 9. Dónde leer más

| Qué | Dónde |
|---|---|
| Arquitectura y estándares | `docs/engineering/` |
| Una orden de trabajo por cambio (qué se hizo, por qué, qué falta) | `docs/work-orders/` |
| Cronograma contra lo construido; funciones y su estado | `docs/informe/Matriz-Cronograma-vs-Plataforma.md`, `Funciones-del-Panel-vs-Estado.md` |
| Roles y permisos; diagramas | `docs/informe/diagramas/` |
| Manual de usuario | `docs/informe/Manual-de-Usuario.md` |
| Traspaso: dónde está cada cosa y primeros pasos | `docs/Hoja-de-Traspaso.md` |
| Instalación y operación | `docs/informe/Guia-de-Instalacion-y-Operacion.md` |
