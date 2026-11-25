// ============================================================
//  CONTATECK · OT-0065 · Pruebas del timbrado de nómina (servicio con dependencias falsas: sin red, sin PAC, sin base)
//  Uso:  cd backend && node test-timbrado-nomina.js
// ============================================================
import assert from 'assert';
import { revisarNomina, timbrarNomina, cargarNomina } from './src/timbradoNomina.js';
import { construirNominaCfdi, antiguedadSemanas, numeroEmpleadoCfdi } from './src/nominaCfdi.js';
import { unwrap, mensajeDeError } from './src/fiscalapi.js';

let pasaron = 0;
async function ok(nombre, fn) { try { await fn(); pasaron++; console.log('  ✔ ' + nombre); } catch (e) { console.log('  ✘ ' + nombre + '\n    ' + e.message); process.exitCode = 1; } }

const N1 = '11111111-1111-4111-8111-111111111111';
const nomina = { id: N1, periodicidad: 'quincenal', fecha_inicio: '2026-11-01', fecha_fin: '2026-11-15', dias: 15, estado: 'pagada' };
const empleadoOk = (id, x = {}) => ({ id, nombre: 'Juan Pérez Gómez', puesto: 'Contador', departamento: 'Contabilidad', fecha_ingreso: '2024-01-15', rfc: 'HEGJ800101AB1', curp: 'HEGJ800101HJCRRN09', nss: '12345678901', cp_fiscal: '44100', regimen_fiscal: '605', tipo_regimen_nomina: '02', tipo_contrato: '01', tipo_jornada: '01', riesgo_puesto: '1', entidad_federativa: 'JAL', sindicalizado: 'No', numero_empleado: 'E-001', ...x });
const renglon = (id, empId, x = {}) => ({ id, nomina_id: N1, empleado_id: empId, nombre: 'Juan Pérez Gómez', puesto: 'Contador', salario_diario: 500, sueldo_base: 7500, otras_percepciones: 0, deducciones: 900, neto: 6600, isr_bruto: 700, isr_retenido: 500, subsidio: 200, imss: 400, otras_deducciones: 0, cfdi_estado: null, cfdi_uuid: null, cfdi_fiscalapi_id: null, cfdi_error: null, ...x });

// ---------- Fake de Postgres (mínimo): from().select().eq()/in()/order()/maybeSingle() y rpc() ----------
function fakeSupabase(db) {
  db.rpcCalls = [];
  const consulta = (tabla) => {
    let filas = db[tabla] || [];
    const q = {
      select() { return q; },
      eq(k, v) { filas = filas.filter((f) => f[k] === v); return q; },
      in(k, vs) { filas = filas.filter((f) => vs.includes(f[k])); return q; },
      order() { return q; },
      maybeSingle: async () => ({ data: filas[0] || null, error: null }),
      then(res, rej) { return Promise.resolve({ data: filas, error: db.falla && db.falla[tabla] ? { message: 'columna inexistente' } : null }).then(res, rej); },
    };
    return q;
  };
  return {
    from: (t) => consulta(t),
    rpc: async (nombre, args) => {
      db.rpcCalls.push({ nombre, args });
      if (nombre === 'leer_registro_patronal') return db.sinPatron ? { data: null, error: { message: 'no existe' } } : { data: db.registroPatronal ?? null, error: null };
      if (nombre === 'marcar_timbrado_nomina') {
        if (db.fallaMarcar) return { data: null, error: { message: 'permiso denegado' } };
        const f = db.nomina_detalle.find((x) => x.id === args.p_detalle_id);
        f.cfdi_estado = args.p_estado; f.cfdi_uuid = args.p_uuid; f.cfdi_fiscalapi_id = args.p_fiscalapi_id; f.cfdi_error = args.p_error;
        return { data: { id: args.p_detalle_id, estado: args.p_estado }, error: null };
      }
      return { data: null, error: { message: 'rpc desconocida' } };
    },
  };
}
const nuevaBase = () => ({
  nominas: [nomina],
  empleados: [empleadoOk('e1'), empleadoOk('e2', { nombre: 'Ana Ruiz', curp: null }), empleadoOk('e3', { nombre: 'Luis Vega' })],
  nomina_detalle: [renglon('d1', 'e1'), renglon('d2', 'e2', { nombre: 'Ana Ruiz' }), renglon('d3', 'e3', { nombre: 'Luis Vega', isr_bruto: null, isr_retenido: null, subsidio: null, imss: null, otras_deducciones: null })],
  registroPatronal: 'Y1234567890',
});
const emisor = { tin: 'EKU9003173C9', legalName: 'ESCUELA KEMPER URGATE', taxRegimeCode: '601', taxCredentials: [{ base64File: 'X', fileType: 0, password: 'p' }] };
const deps = (db, fiscalapi, x = {}) => ({ supabase: fakeSupabase(db), fiscalapi, emisor, cpExpedicion: '42501', fechaFn: () => '2026-11-15T10:00:00', enPruebas: true, unwrap, mensajeDeError, log: { warn() {} }, ...x });
const pacOk = () => { const llamadas = []; return { llamadas, invoices: { create: async (inv) => { llamadas.push(inv); return { succeeded: true, httpStatusCode: 200, data: { uuid: 'UUID-' + llamadas.length, id: 'FA-' + llamadas.length } }; } } }; };

console.log('Armado del CFDI');
await ok('cuerpo del CFDI de nómina: tipo N, uso CN01, un concepto con descuento, complemento con claves del SAT', () => {
  const inv = construirNominaCfdi({ renglon: renglon('d1', 'e1'), empleado: empleadoOk('e1'), registroPatronal: 'y1234567890', nomina, emisor, cpExpedicion: '42501', sdi: 524.65, fecha: '2026-11-15T10:00:00' });
  assert.strictEqual(inv.typeCode, 'N'); assert.strictEqual(inv.paymentFormCode, '99'); assert.strictEqual(inv.paymentMethodCode, 'PUE');
  assert.strictEqual(inv.recipient.cfdiUseCode, 'CN01'); assert.strictEqual(inv.recipient.zipCode, '44100'); assert.strictEqual(inv.recipient.taxRegimeCode, '605');
  assert.strictEqual(inv.recipient.tin, 'HEGJ800101AB1'); assert.strictEqual(inv.recipient.legalName, 'JUAN PÉREZ GÓMEZ');
  assert.strictEqual(inv.issuer.employerData.employerRegistration, 'Y1234567890'); assert.strictEqual(inv.issuer.tin, 'EKU9003173C9');
  assert.strictEqual(inv.items.length, 1); assert.strictEqual(inv.items[0].itemCode, '84111505'); assert.strictEqual(inv.items[0].taxObjectCode, '01');
  assert.strictEqual(inv.items[0].unitPrice, '7700.00'); assert.strictEqual(inv.items[0].discount, '1100.00'); // 7,500 + 200 subsidio; 700 ISR + 400 IMSS
  const p = inv.complement.payroll;
  assert.strictEqual(p.version, '1.2'); assert.strictEqual(p.payrollTypeCode, 'O'); assert.strictEqual(p.daysPaid, 15);
  assert.strictEqual(p.paymentDate, '2026-11-15'); assert.strictEqual(p.initialPaymentDate, '2026-11-01'); assert.strictEqual(p.finalPaymentDate, '2026-11-15');
  assert.deepStrictEqual(p.earnings.earnings.map((e) => e.earningTypeCode), ['001']); assert.strictEqual(p.earnings.otherPayments[0].otherPaymentTypeCode, '002');
  assert.deepStrictEqual(p.deductions.map((x) => [x.deductionTypeCode, x.amount]), [['001', 400], ['002', 700]]);
  const e = inv.recipient.employeeData;
  assert.strictEqual(e.satPaymentPeriodicityId, '04'); assert.strictEqual(e.satPayrollStateId, 'JAL'); assert.strictEqual(e.baseSalaryForContributions, 524.65);
  assert.strictEqual(e.employeeNumber, 'E-001'); assert.strictEqual(e.laborRelationStartDate, '2024-01-15'); assert.match(e.seniority, /^P\d+W$/);
  assert.strictEqual('satUnionizedStatusId' in e, false);
});
await ok('sin deducciones no hay descuento ni bloque de deducciones; sin otras percepciones no hay 038', () => {
  const inv = construirNominaCfdi({ renglon: renglon('d1', 'e1', { isr_bruto: 0, isr_retenido: 0, subsidio: 0, imss: 0, deducciones: 0, neto: 7500 }), empleado: empleadoOk('e1'), registroPatronal: 'Y1', nomina, emisor, cpExpedicion: '42501', sdi: 500, fecha: 'f' });
  assert.strictEqual('discount' in inv.items[0], false); assert.strictEqual('deductions' in inv.complement.payroll, false); assert.strictEqual('otherPayments' in inv.complement.payroll.earnings, false);
});
await ok('un renglón incompleto NO se arma (lanza con el motivo)', () => {
  assert.throws(() => construirNominaCfdi({ renglon: renglon('d1', 'e1'), empleado: empleadoOk('e1', { curp: '' }), registroPatronal: 'Y1', nomina, emisor, cpExpedicion: '42501', sdi: 500, fecha: 'f' }), /CURP/);
});
await ok('antigüedad en semanas y número de empleado de respaldo', () => {
  assert.strictEqual(antiguedadSemanas('2026-11-01', '2026-11-15'), 2); assert.strictEqual(antiguedadSemanas('2026-11-15', '2026-11-15'), 0);
  assert.strictEqual(numeroEmpleadoCfdi({ numero_empleado: ' A-9 ' }), 'A-9'); assert.match(numeroEmpleadoCfdi({ id: 'abcdef12-3456-7890-abcd-ef1234567890' }), /^[0-9A-F]{10}$/);
});

console.log('Revisión previa');
await ok('clasifica cada recibo sin llamar al PAC: listo / incompleto (dice qué falta) / nómina vieja sin desglose', async () => {
  const db = nuevaBase();
  const r = await revisarNomina(fakeSupabase(db), N1);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.renglones.map((x) => x.estado), ['listo', 'incompleto', 'incompleto']);
  assert.ok(r.renglones[1].problemas.some((p) => p.campo === 'curp')); assert.ok(r.renglones[2].problemas.some((p) => /anterior a OT-0065/.test(p.mensaje)));
  assert.deepStrictEqual(r.resumen, { total: 3, timbrados: 0, listos: 1, incompletos: 2 });
});
await ok('sin registro patronal ningún recibo está listo', async () => {
  const db = nuevaBase(); db.registroPatronal = '';
  const r = await revisarNomina(fakeSupabase(db), N1);
  assert.strictEqual(r.resumen.listos, 0); assert.ok(r.renglones[0].problemas.some((p) => p.campo === 'registro_patronal'));
});
await ok('nómina inexistente: 404; base sin el SQL: 409 con el motivo', async () => {
  assert.strictEqual((await revisarNomina(fakeSupabase(nuevaBase()), '22222222-2222-4222-8222-222222222222')).status, 404);
  const db = nuevaBase(); db.falla = { nomina_detalle: true };
  const r = await revisarNomina(fakeSupabase(db), N1); assert.strictEqual(r.status, 409); assert.match(r.error, /OT-0065/);
});

console.log('Timbrado');
await ok('en producción NO timbra y no toca nada', async () => {
  const db = nuevaBase(); const pac = pacOk();
  const r = await timbrarNomina(deps(db, pac, { enPruebas: false }), N1);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.status, 403); assert.match(r.error, /solo está habilitado en el ambiente de pruebas/);
  assert.strictEqual(pac.llamadas.length, 0); assert.strictEqual(db.rpcCalls.length, 0);
});
await ok('timbra SOLO el recibo listo; los incompletos no llegan al PAC; el UUID queda registrado', async () => {
  const db = nuevaBase(); const pac = pacOk();
  const r = await timbrarNomina(deps(db, pac), N1);
  assert.strictEqual(r.ok, true); assert.strictEqual(pac.llamadas.length, 1);
  assert.deepStrictEqual(r.resultados.map((x) => x.estado), ['timbrado', 'incompleto', 'incompleto']);
  assert.deepStrictEqual(r.resumen, { pedidos: 3, timbrados: 1, rechazados: 0, incompletos: 2, inciertos: 0, sinEnviar: 0 });
  const d1 = db.nomina_detalle[0]; assert.strictEqual(d1.cfdi_estado, 'timbrado'); assert.strictEqual(d1.cfdi_uuid, 'UUID-1'); assert.strictEqual(d1.cfdi_fiscalapi_id, 'FA-1');
  assert.strictEqual(db.nomina_detalle[1].cfdi_estado, null, 'el incompleto queda sin tocar');
});
await ok('un recibo ya timbrado no se vuelve a enviar', async () => {
  const db = nuevaBase(); const pac = pacOk();
  await timbrarNomina(deps(db, pac), N1);
  const r2 = await timbrarNomina(deps(db, pac), N1);
  assert.strictEqual(pac.llamadas.length, 1); assert.strictEqual(r2.resultados[0].estado, 'ya_timbrado'); assert.strictEqual(r2.resultados[0].uuid, 'UUID-1');
});
await ok('el PAC rechaza: se registra el error, no se marca timbrado, y se puede reintentar', async () => {
  const db = nuevaBase();
  const pacMal = { invoices: { create: async () => ({ succeeded: false, httpStatusCode: 400, message: 'CP inválido', details: 'El código postal del receptor no existe' }) } };
  const r = await timbrarNomina(deps(db, pacMal), N1, ['d1']);
  assert.strictEqual(r.resultados[0].estado, 'rechazado'); assert.match(r.resultados[0].detalle, /CP inválido/);
  assert.strictEqual(db.nomina_detalle[0].cfdi_estado, 'error'); assert.match(db.nomina_detalle[0].cfdi_error, /código postal/); assert.strictEqual(db.nomina_detalle[0].cfdi_uuid, null);
  assert.strictEqual((await revisarNomina(fakeSupabase(db), N1)).renglones[0].estado, 'reintentar');
  const pac = pacOk(); const r2 = await timbrarNomina(deps(db, pac), N1, ['d1']);
  assert.strictEqual(r2.resultados[0].estado, 'timbrado'); assert.strictEqual(db.nomina_detalle[0].cfdi_estado, 'timbrado'); assert.strictEqual(db.nomina_detalle[0].cfdi_error, null);
});
await ok('excepción con respuesta del PAC (HTTP 400 del SDK) = rechazo, el lote sigue', async () => {
  const db = nuevaBase(); db.nomina_detalle.push(renglon('d4', 'e1', { nombre: 'Otro' })); let n = 0;
  const pac = { invoices: { create: async () => { n++; if (n === 1) { const e = new Error('x'); e.response = { status: 400, data: { message: 'Régimen inválido', details: '' } }; throw e; } return { succeeded: true, data: { uuid: 'U2', id: 'F2' } }; } } };
  const r = await timbrarNomina(deps(db, pac), N1, ['d1', 'd4']);
  assert.deepStrictEqual(r.resultados.map((x) => x.estado), ['rechazado', 'timbrado']);
});
await ok('SIN respuesta del PAC (red): el lote SE DETIENE, no se marca error y el resto queda sin enviar', async () => {
  const db = nuevaBase(); db.nomina_detalle.push(renglon('d4', 'e1', { nombre: 'Otro' })); let n = 0;
  const pac = { invoices: { create: async () => { n++; throw new Error('socket hang up'); } } };
  const r = await timbrarNomina(deps(db, pac), N1, ['d1', 'd4']);
  assert.deepStrictEqual(r.resultados.map((x) => x.estado), ['incierto', 'sin_enviar']); assert.strictEqual(r.detenido, true); assert.strictEqual(n, 1);
  assert.strictEqual(db.nomina_detalle[0].cfdi_estado, null, 'un recibo incierto NO se marca como error');
  assert.strictEqual(db.rpcCalls.filter((c) => c.nombre === 'marcar_timbrado_nomina').length, 0);
});
await ok('el PAC timbra pero la base no registra: se reporta con su UUID', async () => {
  const db = nuevaBase(); db.fallaMarcar = true;
  const r = await timbrarNomina(deps(db, pacOk()), N1, ['d1']);
  assert.strictEqual(r.resultados[0].estado, 'timbrado_sin_registro'); assert.strictEqual(r.resultados[0].uuid, 'UUID-1'); assert.match(r.resultados[0].detalle, /anota el UUID/);
  assert.strictEqual(r.resumen.timbrados, 1);
});
await ok('recibos pedidos de otra nómina: 400 y no se timbra nada', async () => {
  const db = nuevaBase(); const pac = pacOk();
  const r = await timbrarNomina(deps(db, pac), N1, ['d1', 'zzz']);
  assert.strictEqual(r.status, 400); assert.strictEqual(pac.llamadas.length, 0);
});
await ok('candado: dos lotes simultáneos de la misma nómina, el segundo se rechaza', async () => {
  const db = nuevaBase(); let liberar; const espera = new Promise((r) => { liberar = r; });
  const pacLento = { invoices: { create: async () => { await espera; return { succeeded: true, data: { uuid: 'U', id: 'F' } }; } } };
  const primero = timbrarNomina(deps(db, pacLento), N1, ['d1']);
  await new Promise((r) => setTimeout(r, 20));
  const segundo = await timbrarNomina(deps(db, pacOk()), N1, ['d1']);
  assert.strictEqual(segundo.status, 409); liberar(); await primero;
  const tercero = await timbrarNomina(deps(db, pacOk()), N1, ['d1']);
  assert.strictEqual(tercero.ok, true, 'el candado se libera al terminar');
});

console.log(process.exitCode ? '\nHAY FALLAS' : `\nTODO OK · ${pasaron} pruebas`);
