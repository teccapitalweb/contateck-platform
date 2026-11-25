// ============================================================
//  CONTATECK · Backend · CFDI de nómina (OT-0065)
//
//  Funciones PURAS (sin red, sin base) que preparan un recibo de nómina para el complemento de
//  nómina 1.2: revisan que el empleado, el patrón y el pago traigan TODO lo que el SAT exige
//  (y dicen exactamente qué falta) y arman el desglose por clave del SAT.
//
//  Solo AMBIENTE DE PRUEBAS: la ruta que timbra se niega a correr contra el PAC de producción
//  hasta que lo valide la contadora (ver rutas). Las reglas de abajo siguen la guía de llenado del
//  complemento de nómina del SAT; lo que es criterio contable está marcado "CRITERIO".
// ============================================================
import { rfcValido } from './validaciones.js';

const CURP = /^[A-Z]{4}\d{6}[HM][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/;

export const CATALOGOS = {
  // c_TipoRegimen (complemento nómina)
  tipoRegimen: { '02': 'Sueldos', '03': 'Jubilados', '04': 'Pensionados', '05': 'Asimilados: socios de cooperativas', '06': 'Asimilados: integrantes de consejos', '07': 'Asimilados: honorarios', '08': 'Asimilados: acciones', '09': 'Asimilados: otros', '10': 'Jubilados o pensionados', '11': 'Otro régimen', '12': 'Jubilados, pensionados o retiro', '13': 'Indemnización o separación' },
  // c_TipoContrato
  tipoContrato: { '01': 'Tiempo indeterminado', '02': 'Obra determinada', '03': 'Tiempo determinado', '04': 'Por temporada', '05': 'Sujeto a prueba', '06': 'Capacitación inicial', '07': 'Pago por hora', '08': 'Comisión laboral', '09': 'Sin relación de trabajo', '10': 'Jubilación, pensión o retiro', '99': 'Otro' },
  // c_TipoJornada
  tipoJornada: { '01': 'Diurna', '02': 'Nocturna', '03': 'Mixta', '04': 'Por hora', '05': 'Reducida', '06': 'Continuada', '07': 'Partida', '08': 'Por turnos', '99': 'Otra' },
  // c_RiesgoPuesto
  riesgoPuesto: { '1': 'Clase I', '2': 'Clase II', '3': 'Clase III', '4': 'Clase IV', '5': 'Clase V' },
  // c_Estado (México)
  entidad: ['AGU', 'BCN', 'BCS', 'CAM', 'CHP', 'CHH', 'COA', 'COL', 'DIF', 'DUR', 'GUA', 'GRO', 'HID', 'JAL', 'MEX', 'MIC', 'MOR', 'NAY', 'NLE', 'OAX', 'PUE', 'QUE', 'ROO', 'SLP', 'SIN', 'SON', 'TAB', 'TAM', 'TLA', 'VER', 'YUC', 'ZAC'],
};

// c_PeriodicidadPago según la periodicidad con que se guarda la nómina.
const PERIODICIDAD_SAT = { semanal: '02', catorcenal: '03', quincenal: '04', mensual: '05' };
export function periodicidadSat(periodicidad) { return PERIODICIDAD_SAT[String(periodicidad || '').toLowerCase()] || null; }

const dosDec = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

// Qué le falta (o tiene mal) a un empleado para poder timbrarle. [] = completo.
export function faltantesEmpleado(e) {
  const f = [];
  const x = e || {};
  const txt = (k) => String(x[k] == null ? '' : x[k]).trim();
  if (!txt('nombre')) f.push({ campo: 'nombre', mensaje: 'Falta el nombre.' });
  if (!txt('rfc')) f.push({ campo: 'rfc', mensaje: 'Falta el RFC.' });
  else if (!rfcValido(txt('rfc')) || txt('rfc').length !== 13) f.push({ campo: 'rfc', mensaje: 'El RFC debe ser de persona física (13 caracteres) con formato válido.' });
  if (!txt('curp')) f.push({ campo: 'curp', mensaje: 'Falta la CURP.' });
  else if (!CURP.test(txt('curp').toUpperCase())) f.push({ campo: 'curp', mensaje: 'La CURP no tiene un formato válido (18 caracteres).' });
  if (!txt('nss')) f.push({ campo: 'nss', mensaje: 'Falta el NSS (número de seguridad social, 11 dígitos).' });
  else if (!/^\d{11}$/.test(txt('nss'))) f.push({ campo: 'nss', mensaje: 'El NSS debe tener 11 dígitos.' });
  if (!txt('fecha_ingreso')) f.push({ campo: 'fecha_ingreso', mensaje: 'Falta la fecha de ingreso.' });
  if (!/^\d{5}$/.test(txt('cp_fiscal'))) f.push({ campo: 'cp_fiscal', mensaje: 'Falta el código postal fiscal (5 dígitos).' });
  if (!/^\d{3}$/.test(txt('regimen_fiscal'))) f.push({ campo: 'regimen_fiscal', mensaje: 'Falta el régimen fiscal del trabajador (p. ej. 605 Sueldos y salarios).' });
  if (!CATALOGOS.tipoRegimen[txt('tipo_regimen_nomina')]) f.push({ campo: 'tipo_regimen_nomina', mensaje: 'Falta el tipo de régimen de contratación (p. ej. 02 Sueldos).' });
  if (!CATALOGOS.tipoContrato[txt('tipo_contrato')]) f.push({ campo: 'tipo_contrato', mensaje: 'Falta el tipo de contrato (p. ej. 01 Tiempo indeterminado).' });
  if (!CATALOGOS.tipoJornada[txt('tipo_jornada')]) f.push({ campo: 'tipo_jornada', mensaje: 'Falta el tipo de jornada (p. ej. 01 Diurna).' });
  if (!CATALOGOS.riesgoPuesto[txt('riesgo_puesto')]) f.push({ campo: 'riesgo_puesto', mensaje: 'Falta la clase de riesgo del puesto (1 a 5).' });
  if (!CATALOGOS.entidad.includes(txt('entidad_federativa').toUpperCase())) f.push({ campo: 'entidad_federativa', mensaje: 'Falta la entidad federativa donde presta el servicio (clave de 3 letras, p. ej. JAL).' });
  return f;
}

// El patrón: el registro patronal es obligatorio cuando el trabajador tiene NSS.
export function faltantesPatron(registroPatronal) {
  const r = String(registroPatronal == null ? '' : registroPatronal).trim();
  if (!r) return [{ campo: 'registro_patronal', mensaje: 'Falta el registro patronal de la empresa (IMSS).' }];
  if (!/^[A-Za-z0-9]{1,11}$/.test(r)) return [{ campo: 'registro_patronal', mensaje: 'El registro patronal solo lleva letras y números (máximo 11).' }];
  return [];
}

// Arma el desglose por clave del SAT de un renglón de nomina_detalle y verifica que cuadre con lo pagado.
//  · Percepciones: 001 Sueldos (gravado) y, si hay, 038 Otros ingresos por salarios (CRITERIO: las "otras
//    percepciones" que captura RH se tratan como gravadas).
//  · Deducciones: 002 ISR = ISR determinado (bruto), 001 Seguridad social = IMSS, 004 Otros = otras deducciones.
//  · Otro pago 002 "Subsidio para el empleo" = subsidio EFECTIVAMENTE entregado = ISR bruto − ISR retenido
//    (el Motor Fiscal no entrega el excedente del subsidio); SubsidioCausado = subsidio causado.
//  Total = percepciones + otros pagos − deducciones, y debe coincidir con el neto pagado.
export function desgloseRenglon(r) {
  const x = r || {};
  const errores = [];
  const base = num(x.sueldo_base), extras = num(x.otras_percepciones) || 0;
  const bruto = num(x.isr_bruto), retenido = num(x.isr_retenido), subsidio = num(x.subsidio), imss = num(x.imss), otras = num(x.otras_deducciones);
  if ([bruto, retenido, subsidio, imss, otras].some((v) => v === null || !Number.isFinite(v))) {
    return { ok: false, errores: ['Esta nómina se guardó sin el desglose de ISR, IMSS y subsidio (es anterior a OT-0065): no se puede timbrar. Procesa una nómina nueva.'] };
  }
  if (!(base > 0)) errores.push('El sueldo base debe ser mayor a cero.');
  if ([bruto, retenido, subsidio, imss, otras, extras].some((v) => v < 0)) errores.push('Hay importes negativos en el desglose.');
  if (retenido > bruto + 0.005) errores.push('El ISR retenido no puede ser mayor que el ISR determinado.');
  const entregado = dosDec(bruto - retenido);
  if (entregado > subsidio + 0.005) errores.push('El subsidio entregado no puede ser mayor que el subsidio causado.');

  const percepciones = [{ earningTypeCode: '001', code: '001', concept: 'Sueldos, salarios, rayas y jornales', taxedAmount: dosDec(base), exemptAmount: 0 }];
  if (extras > 0) percepciones.push({ earningTypeCode: '038', code: '038', concept: 'Otros ingresos por salarios', taxedAmount: dosDec(extras), exemptAmount: 0 });
  const deducciones = [];
  if (imss > 0) deducciones.push({ deductionTypeCode: '001', code: '001', concept: 'Seguridad social', amount: dosDec(imss) });
  if (bruto > 0) deducciones.push({ deductionTypeCode: '002', code: '002', concept: 'ISR', amount: dosDec(bruto) });
  if (otras > 0) deducciones.push({ deductionTypeCode: '004', code: '004', concept: 'Otras deducciones', amount: dosDec(otras) });
  const otrosPagos = [];
  if (entregado > 0) otrosPagos.push({ otherPaymentTypeCode: '002', code: '002', concept: 'Subsidio para el empleo (efectivamente entregado al trabajador)', amount: entregado, subsidyCaused: dosDec(subsidio) });

  const totalPercepciones = dosDec(percepciones.reduce((s, p) => s + p.taxedAmount + p.exemptAmount, 0));
  const totalDeducciones = dosDec(deducciones.reduce((s, d) => s + d.amount, 0));
  const totalOtrosPagos = dosDec(otrosPagos.reduce((s, o) => s + o.amount, 0));
  const total = dosDec(totalPercepciones + totalOtrosPagos - totalDeducciones);
  const neto = num(x.neto);
  if (neto !== null && Math.abs(total - neto) > 0.01) {
    errores.push(`El total del CFDI ($${total.toFixed(2)}) no coincide con el neto pagado ($${neto.toFixed(2)}): el desglose no cuadra.`);
  }
  if (!(total > 0)) errores.push('El total del recibo debe ser mayor a cero.');
  return { ok: errores.length === 0, errores, percepciones, deducciones, otrosPagos, totalPercepciones, totalDeducciones, totalOtrosPagos, total };
}

// Resumen de TODO lo que impide timbrar un renglón: empleado + patrón + desglose + periodicidad.
export function revisarRenglonParaTimbrar({ renglon, empleado, registroPatronal, periodicidad }) {
  const problemas = [];
  if (!empleado) problemas.push({ campo: 'empleado', mensaje: 'El renglón no está ligado a un empleado del sistema.' });
  else faltantesEmpleado(empleado).forEach((p) => problemas.push(p));
  faltantesPatron(registroPatronal).forEach((p) => problemas.push(p));
  if (!periodicidadSat(periodicidad)) problemas.push({ campo: 'periodicidad', mensaje: `La periodicidad "${periodicidad}" no tiene clave del SAT.` });
  const d = desgloseRenglon(renglon);
  if (!d.ok) d.errores.forEach((m) => problemas.push({ campo: 'desglose', mensaje: m }));
  if (renglon && renglon.cfdi_estado === 'timbrado') problemas.push({ campo: 'cfdi', mensaje: 'Este recibo ya está timbrado.' });
  return { listo: problemas.length === 0, problemas, desglose: d };
}

// Campos fiscales de nómina que se capturan en el empleado (OT-0065).
export const CAMPOS_FISCALES_EMPLEADO = ['numero_empleado', 'cp_fiscal', 'regimen_fiscal', 'tipo_regimen_nomina', 'tipo_contrato', 'tipo_jornada', 'riesgo_puesto', 'entidad_federativa', 'sindicalizado'];

// Valida SOLO lo que venga capturado (vacío = "todavía no lo captura", válido al guardar; lo exige el timbrado).
// Devuelve null o el mensaje, para rechazar al guardar un dato mal escrito en vez de enterarse al timbrar.
export function validarDatosFiscalesEmpleado(d) {
  const x = d || {};
  const hay = (k) => x[k] !== undefined && x[k] !== null && String(x[k]).trim() !== '';
  const v = (k) => String(x[k]).trim();
  if (hay('cp_fiscal') && !/^\d{5}$/.test(v('cp_fiscal'))) return 'El código postal fiscal debe tener 5 dígitos.';
  if (hay('regimen_fiscal') && !/^\d{3}$/.test(v('regimen_fiscal'))) return 'El régimen fiscal debe ser una clave de 3 dígitos (p. ej. 605).';
  if (hay('tipo_regimen_nomina') && !CATALOGOS.tipoRegimen[v('tipo_regimen_nomina')]) return 'El tipo de régimen de contratación no es una clave válida del SAT (02 a 13).';
  if (hay('tipo_contrato') && !CATALOGOS.tipoContrato[v('tipo_contrato')]) return 'El tipo de contrato no es una clave válida del SAT.';
  if (hay('tipo_jornada') && !CATALOGOS.tipoJornada[v('tipo_jornada')]) return 'El tipo de jornada no es una clave válida del SAT.';
  if (hay('riesgo_puesto') && !CATALOGOS.riesgoPuesto[v('riesgo_puesto')]) return 'La clase de riesgo del puesto debe ser de 1 a 5.';
  if (hay('entidad_federativa') && !CATALOGOS.entidad.includes(v('entidad_federativa').toUpperCase())) return 'La entidad federativa debe ser la clave de 3 letras del SAT (p. ej. JAL, DIF, NLE).';
  if (hay('sindicalizado') && !['Si', 'No'].includes(v('sindicalizado'))) return 'Sindicalizado debe ser Si o No.';
  if (hay('numero_empleado') && v('numero_empleado').length > 15) return 'El número de empleado es demasiado largo (máximo 15 caracteres).';
  return null;
}

// ------------------------------------------------------------
//  Armado del CFDI de nómina (cuerpo para Fiscalapi, "por valores")
// ------------------------------------------------------------
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Antigüedad en semanas completas desde el ingreso hasta el fin del periodo (formato ISO 8601 "PnW" del SAT).
export function antiguedadSemanas(fechaIngreso, fechaFin) {
  const dias = diasEntre(String(fechaIngreso).slice(0, 10), String(fechaFin).slice(0, 10)) + 1;
  return Math.max(Math.floor(dias / 7), 0);
}

// Años completos de antigüedad (para el SDI).
export function antiguedadAnios(fechaIngreso, fechaFin) {
  return Math.max(Math.floor((diasEntre(String(fechaIngreso).slice(0, 10), String(fechaFin).slice(0, 10)) + 1) / 365.25), 0);
}

// El NumEmpleado es obligatorio en el complemento: el capturado o, si no hay, uno estable derivado del id.
export function numeroEmpleadoCfdi(empleado) {
  const n = String((empleado && empleado.numero_empleado) || '').trim();
  if (n) return n.slice(0, 15);
  return String((empleado && empleado.id) || '').replace(/-/g, '').slice(-10).toUpperCase() || '0000000001';
}

/**
 * Cuerpo de la factura de nómina (typeCode "N") para Fiscalapi.
 *  - renglon: fila de nomina_detalle; empleado: fila de empleados; nomina: { periodicidad, fecha_inicio, fecha_fin, dias }
 *  - emisor: objeto del patrón con su CSD (se inyecta desde el backend, nunca viene del navegador)
 *  - sdi: salario diario integrado calculado con el Motor Fiscal (SalarioBaseCotApor = SalarioDiarioIntegrado = SDI)
 *  - fecha: fecha-hora de expedición (AAAA-MM-DDThh:mm:ss, hora de México)
 * Lanza Error si el renglón no está listo: la ruta debe llamar antes a revisarRenglonParaTimbrar().
 */
export function construirNominaCfdi({ renglon, empleado, registroPatronal, nomina, emisor, cpExpedicion, sdi, fecha }) {
  const rev = revisarRenglonParaTimbrar({ renglon, empleado, registroPatronal, periodicidad: nomina.periodicidad });
  if (!rev.listo) throw new Error('El renglón de nómina no está listo para timbrar: ' + rev.problemas.map((p) => p.mensaje).join(' '));
  const d = rev.desglose;
  const fin = String(nomina.fecha_fin).slice(0, 10), ini = String(nomina.fecha_inicio).slice(0, 10);
  const ingreso = String(empleado.fecha_ingreso).slice(0, 10);
  const valorUnitario = dosDec(d.totalPercepciones + d.totalOtrosPagos);

  const employeeData = {
    curp: String(empleado.curp).trim().toUpperCase(),
    socialSecurityNumber: String(empleado.nss).trim(),
    laborRelationStartDate: ingreso,
    seniority: 'P' + antiguedadSemanas(ingreso, fin) + 'W',
    satContractTypeId: String(empleado.tipo_contrato).trim(),
    satWorkdayTypeId: String(empleado.tipo_jornada).trim(),
    satTaxRegimeTypeId: String(empleado.tipo_regimen_nomina).trim(),
    employeeNumber: numeroEmpleadoCfdi(empleado),
    satJobRiskId: String(empleado.riesgo_puesto).trim(),
    satPaymentPeriodicityId: periodicidadSat(nomina.periodicidad),
    satPayrollStateId: String(empleado.entidad_federativa).trim().toUpperCase(),
    baseSalaryForContributions: dosDec(sdi),
    integratedDailySalary: dosDec(sdi),
  };
  if (String(empleado.departamento || '').trim()) employeeData.department = String(empleado.departamento).trim().slice(0, 100);
  if (String(empleado.puesto || '').trim()) employeeData.position = String(empleado.puesto).trim().slice(0, 100);
  if (empleado.sindicalizado === 'Si') employeeData.satUnionizedStatusId = 'Si';

  const earnings = { earnings: d.percepciones };
  if (d.otrosPagos.length) earnings.otherPayments = d.otrosPagos;
  const payroll = {
    version: '1.2', payrollTypeCode: 'O', paymentDate: fin, initialPaymentDate: ini, finalPaymentDate: fin,
    daysPaid: Number(nomina.dias), earnings,
  };
  if (d.deducciones.length) payroll.deductions = d.deducciones;

  // Un solo concepto "Pago de nómina": ValorUnitario = percepciones + otros pagos; Descuento = deducciones (solo si hay).
  const item = {
    itemCode: '84111505',
    quantity: '1',
    unitOfMeasurementCode: 'ACT',
    description: 'Pago de nómina',
    unitPrice: valorUnitario.toFixed(2),
    taxObjectCode: '01',
    itemSku: 'NOMINA-' + String(renglon.id || '').replace(/-/g, '').slice(0, 12),
  };
  if (d.totalDeducciones > 0) item.discount = d.totalDeducciones.toFixed(2);

  return {
    versionCode: '4.0',
    series: 'NOM',
    date: fecha,
    paymentFormCode: '99',
    paymentMethodCode: 'PUE',
    currencyCode: 'MXN',
    exchangeRate: 1,
    typeCode: 'N',
    expeditionZipCode: cpExpedicion,
    exportCode: '01',
    issuer: { ...emisor, employerData: { employerRegistration: String(registroPatronal).trim().toUpperCase() } },
    recipient: {
      tin: String(empleado.rfc).trim().toUpperCase(),
      legalName: String(empleado.nombre).trim().toUpperCase(),
      zipCode: String(empleado.cp_fiscal).trim(),
      taxRegimeCode: String(empleado.regimen_fiscal).trim(),
      cfdiUseCode: 'CN01',
      employeeData,
    },
    items: [item],
    complement: { payroll },
  };
}
