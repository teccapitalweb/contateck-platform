// ============================================================
//  CONTATECK · OT-0065 · Pruebas de las reglas del CFDI de nómina (puras, sin red ni base)
//  Uso:  cd backend && node test-nomina-cfdi.js
// ============================================================
import assert from 'assert';
import { faltantesEmpleado, faltantesPatron, desgloseRenglon, revisarRenglonParaTimbrar, periodicidadSat } from './src/nominaCfdi.js';

let pasaron = 0;
function ok(nombre, fn) { try { fn(); pasaron++; console.log('  ✔ ' + nombre); } catch (e) { console.log('  ✘ ' + nombre + '\n    ' + e.message); process.exitCode = 1; } }

const empleado = (x = {}) => ({
  nombre: 'JUAN PEREZ GOMEZ', rfc: 'HEGJ800101AB1', curp: 'HEGJ800101HJCRRN09', nss: '12345678901', fecha_ingreso: '2024-01-15',
  cp_fiscal: '44100', regimen_fiscal: '605', tipo_regimen_nomina: '02', tipo_contrato: '01', tipo_jornada: '01', riesgo_puesto: '1', entidad_federativa: 'JAL', ...x,
});
// Quincena de $7,500: ISR bruto 700, subsidio causado 200 (se entrega: 700 − 500 retenido = 200), IMSS 400 → neto 6,600... 7,500 − 500 − 400 = 6,600
const renglon = (x = {}) => ({ sueldo_base: 7500, otras_percepciones: 0, isr_bruto: 700, isr_retenido: 500, subsidio: 200, imss: 400, otras_deducciones: 0, deducciones: 900, neto: 6600, ...x });

console.log('Empleado');
ok('un empleado completo no tiene faltantes', () => assert.deepStrictEqual(faltantesEmpleado(empleado()), []));
ok('un empleado de captura vieja dice TODO lo que le falta, con el nombre del campo', () => {
  const f = faltantesEmpleado({ nombre: 'ANA', rfc: 'HEGJ800101AB1', curp: null, nss: null, fecha_ingreso: '2024-01-15' });
  assert.deepStrictEqual(f.map((x) => x.campo), ['curp', 'nss', 'cp_fiscal', 'regimen_fiscal', 'tipo_regimen_nomina', 'tipo_contrato', 'tipo_jornada', 'riesgo_puesto', 'entidad_federativa']);
});
ok('RFC de persona moral, CURP, NSS, CP y claves con formato malo se rechazan', () => {
  const campos = faltantesEmpleado(empleado({ rfc: 'EKU9003173C9', curp: 'XXX', nss: '123', cp_fiscal: '4410', riesgo_puesto: '9', entidad_federativa: 'ZZZ', tipo_contrato: '77', tipo_jornada: '00', tipo_regimen_nomina: '99', regimen_fiscal: '60' })).map((x) => x.campo);
  assert.deepStrictEqual(campos, ['rfc', 'curp', 'nss', 'cp_fiscal', 'regimen_fiscal', 'tipo_regimen_nomina', 'tipo_contrato', 'tipo_jornada', 'riesgo_puesto', 'entidad_federativa']);
});
ok('la entidad acepta minúsculas y los espacios sobrantes no cuentan como captura', () => {
  assert.deepStrictEqual(faltantesEmpleado(empleado({ entidad_federativa: 'jal' })), []);
  assert.ok(faltantesEmpleado(empleado({ cp_fiscal: '   ' })).some((x) => x.campo === 'cp_fiscal'));
});
ok('null o vacío no truena', () => { assert.ok(faltantesEmpleado(null).length > 5); assert.ok(faltantesEmpleado({}).length > 5); });

console.log('Patrón y periodicidad');
ok('registro patronal: falta / mal formato / bien', () => {
  assert.strictEqual(faltantesPatron('').length, 1); assert.strictEqual(faltantesPatron(null).length, 1);
  assert.strictEqual(faltantesPatron('AB-12').length, 1); assert.strictEqual(faltantesPatron('ABCDEFGHIJKL').length, 1);
  assert.deepStrictEqual(faltantesPatron('Y1234567890'), []);
});
ok('periodicidad de la nómina → clave c_PeriodicidadPago', () => {
  assert.deepStrictEqual(['semanal', 'catorcenal', 'quincenal', 'mensual', 'diaria', null].map(periodicidadSat), ['02', '03', '04', '05', null, null]);
});

console.log('Desglose por clave del SAT');
ok('quincena de $7,500: percepción 001, deducciones IMSS e ISR bruto, subsidio entregado, y el total = neto pagado', () => {
  const d = desgloseRenglon(renglon());
  assert.strictEqual(d.ok, true, d.errores.join('|'));
  assert.deepStrictEqual(d.percepciones.map((p) => [p.earningTypeCode, p.taxedAmount]), [['001', 7500]]);
  assert.deepStrictEqual(d.deducciones.map((x) => [x.deductionTypeCode, x.amount]), [['001', 400], ['002', 700]]);
  assert.deepStrictEqual(d.otrosPagos.map((o) => [o.otherPaymentTypeCode, o.amount, o.subsidyCaused]), [['002', 200, 200]]);
  assert.strictEqual(d.totalPercepciones, 7500); assert.strictEqual(d.totalDeducciones, 1100); assert.strictEqual(d.totalOtrosPagos, 200); assert.strictEqual(d.total, 6600);
});
ok('otras percepciones y otras deducciones generan sus claves (038 y 004)', () => {
  const d = desgloseRenglon(renglon({ otras_percepciones: 500, otras_deducciones: 100, deducciones: 1000, neto: 7000 }));
  assert.strictEqual(d.ok, true, d.errores.join('|'));
  assert.deepStrictEqual(d.percepciones.map((p) => p.earningTypeCode), ['001', '038']);
  assert.ok(d.deducciones.some((x) => x.deductionTypeCode === '004' && x.amount === 100));
  assert.strictEqual(d.total, 7000);
});
ok('subsidio mayor al ISR: el excedente NO se entrega (otro pago = ISR bruto − retenido = bruto)', () => {
  // ISR determinado 50, subsidio causado 300 → retenido 0, entregado 50; IMSS 100; neto 4,000 − 100 = 3,900
  const d = desgloseRenglon({ sueldo_base: 4000, otras_percepciones: 0, isr_bruto: 50, isr_retenido: 0, subsidio: 300, imss: 100, otras_deducciones: 0, neto: 3900 });
  assert.strictEqual(d.ok, true, d.errores.join('|'));
  assert.strictEqual(d.otrosPagos[0].amount, 50); assert.strictEqual(d.otrosPagos[0].subsidyCaused, 300); assert.strictEqual(d.total, 3900);
});
ok('sin subsidio ni ISR: no se generan claves vacías', () => {
  const d = desgloseRenglon({ sueldo_base: 20000, isr_bruto: 0, isr_retenido: 0, subsidio: 0, imss: 0, otras_deducciones: 0, neto: 20000 });
  assert.strictEqual(d.ok, true); assert.deepStrictEqual(d.deducciones, []); assert.deepStrictEqual(d.otrosPagos, []);
});
ok('una nómina anterior (sin desglose) dice por qué no se puede timbrar', () => {
  const d = desgloseRenglon({ sueldo_base: 7500, deducciones: 900, neto: 6600 });
  assert.strictEqual(d.ok, false); assert.ok(/anterior a OT-0065/.test(d.errores[0]));
});
ok('si el desglose no cuadra con el neto pagado, NO se timbra', () => {
  const d = desgloseRenglon(renglon({ neto: 6000 }));
  assert.strictEqual(d.ok, false); assert.ok(/no coincide con el neto/.test(d.errores.join('|')));
});
ok('importes imposibles: retenido > bruto, entregado > causado, negativos, sueldo cero', () => {
  assert.ok(/mayor que el ISR determinado/.test(desgloseRenglon(renglon({ isr_retenido: 800 })).errores.join('|')));
  assert.ok(/subsidio entregado/.test(desgloseRenglon(renglon({ subsidio: 100 })).errores.join('|')));
  assert.ok(/negativos/.test(desgloseRenglon(renglon({ imss: -5 })).errores.join('|')));
  assert.ok(/mayor a cero/.test(desgloseRenglon(renglon({ sueldo_base: 0 })).errores.join('|')));
});
ok('centavos: se redondea a 2 decimales y la tolerancia es de 1 centavo', () => {
  const d = desgloseRenglon({ sueldo_base: 3333.335, isr_bruto: 100.004, isr_retenido: 100.004, subsidio: 0, imss: 50.555, otras_deducciones: 0, neto: 3182.78 });
  assert.strictEqual(d.ok, true, d.errores.join('|'));
});

console.log('Revisión completa del renglón');
ok('todo completo → listo', () => {
  const r = revisarRenglonParaTimbrar({ renglon: renglon(), empleado: empleado(), registroPatronal: 'Y1234567890', periodicidad: 'quincenal' });
  assert.strictEqual(r.listo, true, JSON.stringify(r.problemas));
});
ok('junta TODOS los problemas: empleado, patrón, periodicidad, desglose y ya timbrado', () => {
  const r = revisarRenglonParaTimbrar({ renglon: renglon({ cfdi_estado: 'timbrado', neto: 1 }), empleado: empleado({ curp: '' }), registroPatronal: '', periodicidad: 'diaria' });
  assert.strictEqual(r.listo, false);
  assert.deepStrictEqual([...new Set(r.problemas.map((p) => p.campo))], ['curp', 'registro_patronal', 'periodicidad', 'desglose', 'cfdi']);
});
ok('renglón sin empleado ligado', () => {
  const r = revisarRenglonParaTimbrar({ renglon: renglon(), empleado: null, registroPatronal: 'Y1', periodicidad: 'quincenal' });
  assert.ok(r.problemas.some((p) => p.campo === 'empleado'));
});

console.log(process.exitCode ? '\nHAY FALLAS' : `\nTODO OK · ${pasaron} pruebas`);
