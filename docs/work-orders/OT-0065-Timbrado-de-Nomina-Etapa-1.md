# OT-0065 · Timbrado del CFDI de nómina · Etapa 1 (datos, desglose y validaciones)

**Rama:** `feature/OT-0065-timbrado-nomina` (sale de `integracion-local` en `cde3c96`). Solo local, sin push. **El SQL no está aplicado en ninguna base.**
Esto reemplaza el "acotado" de la OT-0062 para el timbrado: el usuario pidió construirlo **solo en ambiente de pruebas y por etapas**. Esta es la etapa 1; el botón "Timbrar nómina" todavía **no** existe (etapas 2 y 3).

## Qué faltaba (hallazgos de la OT-0062 y de esta revisión)
- Datos del empleado que no se capturaban (CP y régimen fiscal, régimen de contratación, contrato, jornada, riesgo, entidad, sindicalizado).
- Registro patronal de la empresa.
- El cálculo guardaba las deducciones como **un solo total** (`nomina_detalle.deducciones`): sin ISR, IMSS ni subsidio por separado no hay CFDI posible.
- Un detalle: `crear_nomina` en DEV es la original de OT-0038 (las validaciones de OT-0047 siguen sin aplicarse; no se mezclaron aquí).

## Qué se hizo
| Pieza | Qué hace |
|---|---|
| `database/OT-0065-nomina-timbrado.sql` (+ `-rollback.sql`) | 10 columnas fiscales opcionales en `empleados` (con formato validado), `empresas.registro_patronal` con sus funciones `guardar_registro_patronal()` / `leer_registro_patronal()` (solo RH/Admin/Director), 5 columnas de desglose y 6 de resultado de timbrado en `nomina_detalle`, `marcar_timbrado_nomina()` (nunca sobrescribe un timbrado) y `crear_nomina` = la actual de DEV + guarda el desglose. Idempotente. |
| `backend/src/nominaCfdi.js` | Funciones puras: qué le falta a un empleado / al patrón / al renglón para timbrar (mensajes en español, con el nombre del campo) y el **desglose por clave del SAT**: percepción 001 (y 038 si hay otras percepciones), deducciones 001 IMSS, 002 ISR (bruto) y 004 otras, y **otro pago 002 "subsidio para el empleo"** = subsidio efectivamente entregado (ISR bruto − retenido). Verifica que percepciones + otros pagos − deducciones = **el neto que se pagó**; si no cuadra, no se timbra. |
| `supabaseCrud.js`, `supabaseEmpleados.js` | Los empleados guardan y leen los datos fiscales; valida formatos al guardar; el auditor sigue sin verlos; **si la base aún no tiene el SQL, guardar un empleado no se rompe**: se guarda lo demás y se avisa. |
| `data-firestore.js` | El formulario de empleado trae los campos nuevos (opcionales al guardar; el timbrado dice qué falta). |
| `nomina.js` | Al aprobar una nómina manda el desglose (ISR bruto/retenido, subsidio, IMSS, otras deducciones). Una base sin el SQL lo ignora y todo sigue como antes. |

## Criterios contables (a validar con la contadora antes de producción)
- ISR en la deducción = ISR **determinado** (bruto); el subsidio aparece como otro pago 002 por lo **efectivamente entregado**, con el causado en `SubsidioCausado`. Es la forma en que el total del CFDI cuadra con el neto que paga el sistema.
- Las "otras percepciones" que captura RH se timbran como 038 gravadas.
- No se capturan banco ni cuenta del trabajador en el CFDI (son opcionales); no hay horas extra, incapacidades ni otros conceptos.

## Pruebas
- `database/OT-0065-prueba-sql-pglite.mjs` (24, en Postgres en memoria): idempotente; formatos; permisos del registro patronal y del marcado de timbrado; aislamiento entre empresas; `crear_nomina` guarda el desglose y mantiene la regla de rol; un timbrado no se sobrescribe; rollback.
- `node test-nomina-cfdi.js` (18): faltantes por campo, desglose por clave, subsidio mayor al ISR, importes imposibles, desglose que no cuadra con el neto, nómina anterior sin desglose.
- `node test-empleados-fiscales.js` (15): validaciones al guardar, base **sin** el SQL (se guarda y se avisa), base **con** el SQL, lista blanca intacta.
- `npm run test:ci` en verde (incluye las dos nuevas).

## Sin verificar
- El formulario de empleado con los campos nuevos **no se vio en pantalla** (solo se revisó su código).
- Nada de esto se ha probado contra DEV ni contra el PAC.

## Lo que sigue
- **Para continuar:** aplicar `OT-0065-nomina-timbrado.sql` en DEV (después de comparar `crear_nomina` real con la del archivo).
- **Etapa 2:** armar el complemento de nómina para Fiscalapi, resolver los IDs de catálogo del PAC, ruta de timbrado **solo en ambiente de pruebas** y guardado del resultado. Exige rondas de prueba contra el PAC de pruebas con una persona.
- **Etapa 3:** botón y pantalla (resultado por empleado, UUID, PDF/XML) y captura del registro patronal.
