// ============================================================
//  CONTATECK · OT-0088 · Ver una póliza SIN partidas no debe quedar en bucle (sin red)
//  Antes: verPoliza volvía a pedir las partidas una y otra vez y el recuadro se quedaba
//  en "Cargando partidas…" para siempre. Ahora se piden UNA vez y se muestra un aviso.
//  Uso:  cd backend && node test-poliza-sin-partidas.js
// ============================================================
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frontend');
const src = fs.readFileSync(path.join(raiz, 'contabilidad.js'), 'utf8').replace(/\r\n/g, '\n');
const ini = src.indexOf('  function verPoliza(');
const fin = src.indexOf('  // OT-0025: banner que explica el rol');
assert.ok(ini > 0 && fin > ini, 'no se encontró verPoliza en contabilidad.js');
const codigo = src.slice(ini, fin);

let pasaron = 0;
const pendientes = [];
function prueba(nombre, fn) { pendientes.push({ nombre, fn }); }

// Arma verPoliza con dependencias falsas. `asegurar` simula el backend.
function armar(poliza, asegurar) {
  const estado = { llamadas: 0, html: '', modal: 0 };
  const cbody = { set innerHTML(v) { estado.html = v; }, get innerHTML() { return estado.html; } };
  const deps = {
    getPolizas: () => [poliza],
    openModal: () => { estado.modal++; },
    cbody,
    asegurarAsientosPg: (p) => { estado.llamadas++; if (estado.llamadas > 8) throw new Error('BUCLE: se pidieron las partidas más de 8 veces'); return asegurar(p, estado); },
    esc: (s) => String(s ?? ''), num: (x) => Number(x) || 0, fmt: (x) => Number(x).toFixed(2),
    fechaCorta: (f) => String(f), bannerAjuste: () => '', botonAnularDuplicada: () => '', botonEditarPoliza: () => '',
  };
  const nombres = Object.keys(deps);
  const verPoliza = new Function(...nombres, codigo + '\n return verPoliza;')(...nombres.map((n) => deps[n]));
  return { verPoliza, estado };
}
const esperar = () => new Promise((r) => setTimeout(r, 20));

prueba('póliza de Postgres sin partidas: se piden UNA vez y se muestra el aviso (no queda cargando)', async () => {
  const { verPoliza, estado } = armar({ id: 'a', pgId: 'pg1', folio: 'E-1', tipo: 'Egreso', fecha: '2026-07-28', concepto: 'x', asientos: [] }, async (p) => p);
  verPoliza('a');
  await esperar();
  assert.strictEqual(estado.llamadas, 1, 'pidió las partidas ' + estado.llamadas + ' veces');
  assert.ok(estado.html.includes('data-sin-partidas'), 'no muestra el aviso de póliza sin partidas');
  assert.ok(!estado.html.includes('Cargando partidas'), 'se quedó en "Cargando partidas…"');
});
prueba('si el backend falla (la promesa se rechaza) tampoco hay bucle y se muestra el aviso', async () => {
  const { verPoliza, estado } = armar({ id: 'a', pgId: 'pg1', folio: 'E-1', tipo: 'Egreso', fecha: '2026-07-28', concepto: 'x' }, async () => { throw new Error('sin conexión'); });
  verPoliza('a');
  await esperar();
  assert.strictEqual(estado.llamadas, 1);
  assert.ok(estado.html.includes('data-sin-partidas') && !estado.html.includes('Cargando partidas'));
});
prueba('si las partidas llegan en la primera petición, se muestran y no hay aviso', async () => {
  const poliza = { id: 'a', pgId: 'pg1', folio: 'I-2', tipo: 'Ingreso', fecha: '2026-07-30', concepto: 'pagos', asientos: [] };
  const { verPoliza, estado } = armar(poliza, async (p) => { p.asientos = [{ codigo: '101', nombre: 'Caja', debe: 100, haber: 0 }, { codigo: '401', nombre: 'Ventas', debe: 0, haber: 100 }]; return p; });
  verPoliza('a');
  await esperar();
  assert.strictEqual(estado.llamadas, 1);
  assert.ok(estado.html.includes('Caja') && estado.html.includes('Ventas'), 'no mostró las partidas');
  assert.ok(!estado.html.includes('data-sin-partidas'), 'mostró el aviso aunque sí había partidas');
});
prueba('una póliza que ya trae sus partidas no las pide al backend', async () => {
  const { verPoliza, estado } = armar({ id: 'a', pgId: 'pg1', folio: 'D-3', tipo: 'Diario', fecha: '2026-07-29', concepto: 'x', asientos: [{ codigo: '101', nombre: 'Caja', debe: 5, haber: 0 }] }, async (p) => p);
  verPoliza('a');
  await esperar();
  assert.strictEqual(estado.llamadas, 0);
  assert.ok(estado.html.includes('Caja'));
});
prueba('una póliza local (sin pgId) y sin partidas no pide nada ni muestra el aviso', async () => {
  const { verPoliza, estado } = armar({ id: 'a', folio: 'L-1', tipo: 'Diario', fecha: '2026-07-29', concepto: 'x', asientos: [] }, async (p) => p);
  verPoliza('a');
  await esperar();
  assert.strictEqual(estado.llamadas, 0);
  assert.ok(!estado.html.includes('data-sin-partidas'));
});
prueba('el panel carga contabilidad.js con una versión que fuerza al navegador a bajar el arreglo', () => {
  const html = fs.readFileSync(path.join(raiz, 'dashboard.html'), 'utf8');
  const m = /contabilidad\.js\?v=(\d+)/.exec(html);
  assert.ok(m && Number(m[1]) >= 27, 'contabilidad.js debe tener ?v=27 o mayor (hoy: ' + (m && m[1]) + ')');
});

console.log('Póliza sin partidas (OT-0088)');
for (const { nombre, fn } of pendientes) {
  try { await fn(); pasaron++; console.log('  ✔ ' + nombre); } catch (e) { console.log('  ✘ ' + nombre + '\n    ' + e.message); process.exitCode = 1; }
}
console.log(process.exitCode ? '\nHAY FALLOS' : '\nTODO OK · ' + pasaron + ' pruebas');
