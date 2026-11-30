# OT-0088 · Ver una póliza sin partidas ya no deja la pantalla en bucle

**Rama:** `feature/OT-0088-poliza-sin-partidas` (sobre `integracion-local`). Frontend: `contabilidad.js` (`?v=27`).

## Qué pasó
Al tomar las capturas del informe (30-nov-2026), abrir con "Ver" las pólizas `DEMO-D-00003` y `E-00005` de Empresa Demo C dejó el recuadro en "Cargando partidas…" para siempre. En la red se veían cientos de peticiones iguales al backend (`/api/polizas-completas/<id>/partidas`, todas con respuesta `200` y `partidas: []`).

## Causa
`verPoliza` pedía las partidas de una póliza de Postgres y, al terminar, **se volvía a llamar a sí misma**. Si la póliza no tenía partidas (o el backend fallaba), seguía sin tenerlas, así que pedía de nuevo, sin fin. Esas dos pólizas son datos de ejemplo antiguos con cabecera y sin partidas; con datos normales no ocurre, pero un fallo del backend lo habría provocado igual.

## Qué se cambió
- `verPoliza(id, yaPidio)`: las partidas se piden **una sola vez**. Si después de eso sigue sin haberlas (o la petición falló), se muestra la póliza con un aviso: "Esta póliza no tiene partidas registradas, o no se pudieron cargar…".
- Una póliza que sí trae partidas, o una póliza local, se comporta igual que antes.
- `dashboard.html`: `contabilidad.js?v=27`. La prueba de exportación (`test-exportar-csv.js`) ya no exige exactamente `?v=26`, sino `26` o mayor.

## Pruebas
- Nueva: `backend/test-poliza-sin-partidas.js` (6 pruebas, sin red), incluida en `npm run test:ci` (ahora 21 suites). Verificada con mutación: con el código viejo la prueba **falla** (se detecta el bucle).
- `npm run test:ci` completo en verde.

## Fuera de alcance
Las pólizas de ejemplo sin partidas siguen en la base DEV; no se borraron (no son un dato real y no estorban).
