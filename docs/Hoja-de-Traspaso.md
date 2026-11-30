# Hoja de traspaso · CONTATECK

Para quien continúe el proyecto. Complementa `docs/Trabajo-Futuro.md` (qué falta) y no repite su contenido. **No contiene llaves, contraseñas ni certificados.**

Fecha de cierre de la residencia: 30-nov-2026.

## 1. Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Todo el trabajo terminado | Rama **`integracion-local`** de `teccapitalweb/contateck-platform` (repositorio público; frontend y backend juntos) |
| `dev` y `main` | Son **anteriores**: no tienen este trabajo. Para llevarlo a `dev` se abre un Pull Request `integracion-local` → `dev` (ver sección 3) |
| Correos de invitación con Resend (sin terminar) | Rama `feature/OT-0078-exportar-mayor-proveedores-estados` (1 commit, no fusionada) |
| Propuesta alternativa de nómina, ya sustituida por la OT-0064 | Rama `feature/OT-0065-timbrado-nomina` (solo referencia; no fusionar sin revisar) |
| Repositorio antiguo con Firebase | `teccapitalweb/contateck-backend`, **privado**, sin cambios desde hace meses. No es el proyecto actual |
| Qué hizo cada cambio y por qué | `docs/work-orders/` (una orden de trabajo por cambio) |
| Cronograma contra lo construido, roles, manual | `docs/informe/` |

## 2. Lo que NO está en el repositorio

- **`backend/.env`**: las llaves reales. Cada persona crea el suyo desde `backend/.env.example` (los nombres de las variables están en `docs/Trabajo-Futuro.md`, sección 3). Quien tenga el `.env` actual debe entregarlo por un medio seguro, nunca por git ni por correo abierto.
- **Cuentas de servicios** (se piden al responsable anterior): GitHub (organización `teccapitalweb`), Supabase (proyecto DEV), Railway y Fiscalapi (ambiente de pruebas). Conviene que cada una tenga al menos dos administradores.
- **Usuarios de demostración**: se crean con un script local que no está en git. Quien lo necesite puede crearlos desde el panel de Supabase (Authentication) y darles su fila de membresía; los roles y la empresa de pruebas ("Empresa Demo C") están descritos en `docs/informe/diagramas/04-Matriz-de-Roles-y-Permisos.md`.

## 3. Primeros pasos recomendados

1. Leer `docs/Trabajo-Futuro.md` completo (secciones 4 a 7).
2. Arrancar en local con `docs/informe/Guia-de-Instalacion-y-Operacion.md` y correr `npm run test:ci` en `backend/` (debe terminar en verde, sin red ni llaves).
3. **Antes de fusionar nada en `dev`**: confirmar de qué rama despliega Railway y a qué proyecto de Supabase apunta. Fusionar en `dev` publica el panel en GitHub Pages y puede actualizar el backend. Varios cambios de base de datos (OT-0056, OT-0064, OT-0072) solo están aplicados en DEV; si producción es otra base, el código nuevo puede fallar contra ella.
4. Consolidar la base de datos en **una migración única** que la reconstruya desde cero. Hoy se armó con scripts sucesivos en `database/`; los que dicen `PROPUESTA` no están aplicados.
5. Validar con un contador los criterios fiscales marcados "por validar" **antes** de timbrar nada real.

## 4. Cosas que conviene saber

- El proyecto de Supabase en plan gratuito **se pausa** tras unos 7 días sin uso y no tiene respaldos automáticos. Los datos actuales son de demostración.
- El timbrado (facturas y nómina) es del **ambiente de pruebas** de Fiscalapi. Con un emisor real hacen falta el CSD, el registro patronal y los datos fiscales reales de cada empleado.
- Una llave de pruebas de Fiscalapi estuvo en el historial público; se **revocó el 30-nov-2026** (hasta ese día seguía activa) y se decidió no reescribir la historia (ver OT-0082). En Fiscalapi debe quedar activa una sola llave: la de reemplazo. La llave vigente nunca debe subirse a git.
- Antes de cada subida, correr un escaneo de secretos que revise **también las líneas borradas** del historial.
- El frontend no se compila: al cambiar un archivo JS hay que subir su versión (`?v=N`) en `frontend/dashboard.html`, o el navegador usa el caché.
