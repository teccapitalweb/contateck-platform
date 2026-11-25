// ============================================================
//  CONTATECK · Backend · Timbrado de nómina (OT-0065 · etapa 2)
//
//  Servicio con dependencias INYECTADAS (cliente de Postgres del usuario, cliente del PAC, emisor), para
//  poder probarlo sin red. Las rutas (routes/nominas.js) le pasan las reales.
//
//  Reglas de seguridad:
//   · SOLO AMBIENTE DE PRUEBAS: con el PAC de producción se rechaza (el criterio contable del CFDI de nómina
//     está por validar con la contadora).
//   · Mismos roles que procesar nómina (RH, Admin, Director).
//   · Un recibo ya timbrado NO se vuelve a timbrar; un lote a la vez por nómina (candado).
//   · Cada recibo se revisa ANTES de llamar al PAC (empleado, patrón, desglose que cuadre con el neto).
//   · Si el PAC no contesta (red), se DETIENE el lote: ese recibo pudo haberse timbrado y no se marca como error.
//   · Un timbrado exitoso que no se pudo registrar en la base se reporta con su UUID (no se pierde).
// ============================================================
import { calcularSDI } from './motorFiscal.js';
import {
  CAMPOS_FISCALES_EMPLEADO, revisarRenglonParaTimbrar, construirNominaCfdi, antiguedadAnios,
} from './nominaCfdi.js';

export const ROLES_TIMBRAN_NOMINA = ['rh', 'admin', 'director'];

const COLUMNAS_EMPLEADO = ['id', 'nombre', 'puesto', 'departamento', 'fecha_ingreso', 'rfc', 'curp', 'nss', ...CAMPOS_FISCALES_EMPLEADO].join(', ');
const COLUMNAS_DETALLE = 'id, nomina_id, empleado_id, nombre, puesto, salario_diario, sueldo_base, otras_percepciones, deducciones, neto, isr_bruto, isr_retenido, subsidio, imss, otras_deducciones, cfdi_estado, cfdi_uuid, cfdi_fiscalapi_id, cfdi_error, cfdi_timbrado_en';

const enCurso = new Set(); // nominaId con un lote corriendo (candado en memoria)

// Lee la nómina, sus renglones, los empleados ligados y el registro patronal (todo con el token del usuario: RLS).
export async function cargarNomina(supabase, nominaId) {
  const { data: nomina, error: eN } = await supabase.from('nominas').select('id, periodicidad, fecha_inicio, fecha_fin, dias, estado').eq('id', nominaId).maybeSingle();
  if (eN) return { error: 'No se pudo leer la nómina.' };
  if (!nomina) return { error: 'Nómina no encontrada o no es de tu empresa.', status: 404 };

  const { data: renglones, error: eD } = await supabase.from('nomina_detalle').select(COLUMNAS_DETALLE).eq('nomina_id', nominaId).order('nombre', { ascending: true });
  if (eD) {
    return { error: 'La base todavía no tiene los datos de timbrado de nómina: falta aplicar el SQL OT-0065.', status: 409 };
  }

  const ids = [...new Set((renglones || []).map((r) => r.empleado_id).filter(Boolean))];
  const empleados = {};
  if (ids.length) {
    const { data: emps, error: eE } = await supabase.from('empleados').select(COLUMNAS_EMPLEADO).in('id', ids);
    if (eE) return { error: 'La base todavía no tiene los datos fiscales del empleado: falta aplicar el SQL OT-0065.', status: 409 };
    (emps || []).forEach((e) => { empleados[e.id] = e; });
  }

  const { data: registroPatronal, error: eR } = await supabase.rpc('leer_registro_patronal');
  if (eR) return { error: 'La base todavía no tiene el registro patronal: falta aplicar el SQL OT-0065.', status: 409 };

  return { nomina, renglones: renglones || [], empleados, registroPatronal: registroPatronal || '' };
}

function estadoRenglon(r, rev) {
  if (r.cfdi_estado === 'timbrado') return 'timbrado';
  if (!rev.listo) return 'incompleto';
  return r.cfdi_estado === 'error' ? 'reintentar' : 'listo';
}

// Revisión previa de TODA la nómina: qué recibos se pueden timbrar y qué le falta a cada uno. No llama al PAC.
export async function revisarNomina(supabase, nominaId) {
  const c = await cargarNomina(supabase, nominaId);
  if (c.error) return { ok: false, status: c.status || 400, error: c.error };
  const filas = c.renglones.map((r) => {
    const rev = revisarRenglonParaTimbrar({ renglon: r, empleado: c.empleados[r.empleado_id] || null, registroPatronal: c.registroPatronal, periodicidad: c.nomina.periodicidad });
    return {
      id: r.id, nombre: r.nombre, neto: Number(r.neto), estado: estadoRenglon(r, rev),
      uuid: r.cfdi_uuid || null, ultimoError: r.cfdi_error || null,
      problemas: r.cfdi_estado === 'timbrado' ? [] : rev.problemas,
    };
  });
  const cuenta = (e) => filas.filter((f) => f.estado === e).length;
  return {
    ok: true, nomina: c.nomina, registroPatronal: c.registroPatronal || null, renglones: filas,
    resumen: { total: filas.length, timbrados: cuenta('timbrado'), listos: cuenta('listo') + cuenta('reintentar'), incompletos: cuenta('incompleto') },
  };
}

/**
 * Timbra los recibos listos (todos, o los de detalleIds). Secuencial.
 * deps: { supabase, fiscalapi, emisor, cpExpedicion, fechaFn, enPruebas, unwrap, mensajeDeError, log }
 */
export async function timbrarNomina({ supabase, fiscalapi, emisor, cpExpedicion, fechaFn, enPruebas, unwrap, mensajeDeError, log = console }, nominaId, detalleIds) {
  if (!enPruebas) {
    return { ok: false, status: 403, error: 'El timbrado de nómina solo está habilitado en el ambiente de pruebas. En producción queda bloqueado hasta que la contadora valide el criterio fiscal del CFDI de nómina.' };
  }
  if (enCurso.has(nominaId)) return { ok: false, status: 409, error: 'Ya hay un timbrado de esta nómina en curso. Espera a que termine.' };
  enCurso.add(nominaId);
  try {
    const c = await cargarNomina(supabase, nominaId);
    if (c.error) return { ok: false, status: c.status || 400, error: c.error };
    let objetivo = c.renglones;
    if (Array.isArray(detalleIds) && detalleIds.length) {
      const pedidos = new Set(detalleIds);
      objetivo = c.renglones.filter((r) => pedidos.has(r.id));
      if (objetivo.length !== pedidos.size) return { ok: false, status: 400, error: 'Alguno de los recibos pedidos no pertenece a esta nómina.' };
    }

    const resultados = [];
    let detenido = false;
    for (const r of objetivo) {
      const base = { id: r.id, nombre: r.nombre };
      if (detenido) { resultados.push({ ...base, estado: 'sin_enviar', detalle: 'El lote se detuvo antes de llegar a este recibo.' }); continue; }
      if (r.cfdi_estado === 'timbrado') { resultados.push({ ...base, estado: 'ya_timbrado', uuid: r.cfdi_uuid }); continue; }
      const empleado = c.empleados[r.empleado_id] || null;
      const rev = revisarRenglonParaTimbrar({ renglon: r, empleado, registroPatronal: c.registroPatronal, periodicidad: c.nomina.periodicidad });
      if (!rev.listo) { resultados.push({ ...base, estado: 'incompleto', problemas: rev.problemas }); continue; }

      let invoice;
      try {
        const sdi = calcularSDI(Number(r.salario_diario) || 0, antiguedadAnios(empleado.fecha_ingreso, c.nomina.fecha_fin)).sdi;
        invoice = construirNominaCfdi({ renglon: r, empleado, registroPatronal: c.registroPatronal, nomina: c.nomina, emisor, cpExpedicion, sdi, fecha: fechaFn() });
      } catch (e) { resultados.push({ ...base, estado: 'incompleto', problemas: [{ campo: 'cfdi', mensaje: e.message }] }); continue; }

      let respuesta;
      try {
        respuesta = unwrap(await fiscalapi.invoices.create(invoice));
      } catch (err) {
        const info = mensajeDeError(err);
        if (err && err.response) {
          // El PAC contestó con un rechazo: no se timbró.
          const msg = [info.error, info.details].filter(Boolean).join(' ');
          await registrar(supabase, r.id, 'error', null, null, msg, log);
          resultados.push({ ...base, estado: 'rechazado', detalle: msg });
          continue;
        }
        // Sin respuesta (red/tiempo): pudo haberse timbrado. No se marca nada y se detiene el lote.
        resultados.push({ ...base, estado: 'incierto', detalle: 'No hubo respuesta del PAC: el recibo pudo haberse timbrado. Revisa en el PAC antes de reintentar.' });
        detenido = true;
        continue;
      }
      if (!respuesta.ok) {
        const msg = [respuesta.message, respuesta.details].filter(Boolean).join(' ') || 'El PAC rechazó el timbrado.';
        await registrar(supabase, r.id, 'error', null, null, msg, log);
        resultados.push({ ...base, estado: 'rechazado', detalle: msg });
        continue;
      }
      const uuid = respuesta.data && respuesta.data.uuid;
      const idPac = respuesta.data && respuesta.data.id;
      const reg = await registrar(supabase, r.id, 'timbrado', uuid, idPac, null, log);
      resultados.push(reg.ok
        ? { ...base, estado: 'timbrado', uuid, idPac }
        : { ...base, estado: 'timbrado_sin_registro', uuid, idPac, detalle: 'El PAC timbró pero no se pudo registrar en la base: anota el UUID y avisa a soporte. ' + reg.error });
    }

    const cuenta = (e) => resultados.filter((x) => x.estado === e).length;
    return {
      ok: true, resultados,
      resumen: { pedidos: objetivo.length, timbrados: cuenta('timbrado') + cuenta('timbrado_sin_registro'), rechazados: cuenta('rechazado'), incompletos: cuenta('incompleto'), inciertos: cuenta('incierto'), sinEnviar: cuenta('sin_enviar') },
      detenido,
    };
  } finally {
    enCurso.delete(nominaId);
  }
}

async function registrar(supabase, detalleId, estado, uuid, idPac, error, log) {
  const { error: e } = await supabase.rpc('marcar_timbrado_nomina', { p_detalle_id: detalleId, p_estado: estado, p_uuid: uuid, p_fiscalapi_id: idPac, p_error: error });
  if (e) { log.warn('[nomina] marcar_timbrado_nomina:', e.message); return { ok: false, error: e.message }; }
  return { ok: true };
}
