# Funciones del panel y su estado

Lista de lo que el panel **ofrecía como botón o acción** y estaba marcado como "siguiente fase" al 25-nov-2026, y en qué quedó. Solo se marca "hecho" lo que funciona y se probó; lo demás dice qué falta o qué se acotó. Hoy el panel ya no tiene ningún aviso "siguiente fase" (lo comprueba `backend/test-interfaz.js`).

| Función del panel | Dónde | Estado | Evidencia | Qué falta o qué matizar |
|---|---|---|---|---|
| Exportar el dashboard (Excel/CSV) | Dashboard | **Hecho** | `OT-0060-Sin-Botones-Muertos.md`; `test-interfaz.js`; CSV real de Empresa Demo C abierto en el visor | La impresión real del navegador no se verificó (se probó el HTML generado) |
| Imprimir / PDF del dashboard | Dashboard | **Hecho** | Mismo | Igual: sale por el diálogo de impresión del navegador |
| Timbrado masivo de facturas | Facturación | **Hecho; probado con servidor simulado; falta un lote real contra el PAC de pruebas** | `OT-0063-Timbrado-Masivo.md`; `test-facturacion-masiva.js` (16) y `test-facturacion-masiva-ruta.js` (6); prueba de la ventana en navegador (lote con timbrada, duplicado, rechazo y corte de red) | Un lote real contra Fiscalapi (pruebas), hecho por una persona con su sesión |
| Timbrar nómina (CFDI de nómina) | Nómina | **En construcción, solo ambiente de pruebas.** Etapas 1 y 2 hechas en local (datos fiscales del empleado, registro patronal, desglose por clave del SAT, validaciones, armado del CFDI de nómina y ruta de timbrado con bloqueo en producción, con pruebas); faltan la **prueba contra el PAC de pruebas** y la pantalla (etapa 3). Mientras tanto la nómina ofrece cálculo, historial y recibos imprimibles | `OT-0065-Timbrado-de-Nomina-Etapa-1.md`; `test-nomina-cfdi.js` (18), `test-empleados-fiscales.js` (15), `test-timbrado-nomina.js` (16), `test-timbrado-nomina-ruta.js` (14), SQL probado en Postgres en memoria (24); antecedente: `OT-0062` | Aplicar el SQL en DEV; etapa 2 con rondas de prueba contra Fiscalapi; criterios contables (ISR bruto + subsidio entregado, otras percepciones) por validar con la contadora; en producción quedará bloqueado hasta esa validación |

Pruebas automáticas de toda la rama: `npm run test:ci` = 13 suites en verde (incluye 22 pruebas del timbrado masivo).
