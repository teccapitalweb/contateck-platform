# OT-0082 · Corrección del escaneo de secretos: una llave de Fiscalapi quedó en el historial público

**Rama:** `feature/OT-0082-correccion-escaneo-secretos` (sobre `integracion-local`). Solo documentación.

## Qué pasó
Al preparar la subida del repositorio se dijo (OT-0080) que el historial no tenía llaves reales. **Era incorrecto**: el escaneo buscaba la variable `FISCALAPI_API_KEY` y la real se llama `FISCALAPI_KEY`. Al ver en GitHub el commit "security: quitar llave real expuesta en .env.example" se repitió el escaneo con un patrón más amplio y se confirmó.

## Qué se encontró (sin reproducir ningún valor)
- `backend/.env.example` contuvo, del **24-jul al 11-ago-2026**, `FISCALAPI_KEY` (44 caracteres) y `FISCALAPI_TENANT` (UUID) reales, y `FISCALAPI_URL` de **pruebas** (`https://test.fiscalapi.com`). Commit que los agregó: `a3db065`; el que los quitó del archivo: `b07baf0`. **Siguen visibles en el historial del repositorio público.**
- Comparando sin mostrarlas: la llave de ese momento **no coincide** con la de `backend/.env` de hoy; el identificador de cuenta (`FISCALAPI_TENANT`) **sí** coincide.
- El escaneo amplio (líneas agregadas y borradas, todas las ramas) no encontró ninguna otra asignación con valor real.

## Riesgo
El ambiente es de **pruebas**, así que no hay timbres con validez fiscal. Aun así, quien tenga esa llave, si sigue activa, podría usar la cuenta de pruebas de Fiscalapi. La llave actual del backend es otra.

## Acciones y resolución
1. **Llave expuesta revocada el 30-nov-2026.** Al revisar el panel de Fiscalapi había dos llaves de pruebas, ambas activas: `contateck-backend` (creada el 22-jun-2026, la que estuvo en el historial) y `reemplazo llave expuesta ago 2026` (creada el 11-ago-2026, la que usan el backend y Railway, y que no coincide con la del historial). La persona responsable confirmó que Railway y su `.env` usan la de agosto y **revocó la del 22-jun** desde Acciones → Revocar API Key. Lo informó ella; esta revisión no pudo verlo en el panel ni probar el timbrado después. (Una versión anterior de esta OT decía que ya estaba revocada: era incorrecto, seguía activa hasta ese día.)
2. Revisar la alerta de "Security and quality" de GitHub y, si es esta llave, cerrarla como revocada.
3. **Decisión: no reescribir la historia.** Con la llave revocada no es necesario, y hacerlo cambiaría todos los commits de las ramas del repositorio público y obligaría a clonar de nuevo.
4. La llave nueva no se sube nunca a git.

## Qué se corrigió en el repositorio
`docs/Trabajo-Futuro.md` (sección 8) y la OT-0080 ya no afirman que el historial esté limpio y describen este hallazgo.
