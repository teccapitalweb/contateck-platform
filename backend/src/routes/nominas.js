// ============================================================
//  CONTATECK · Backend · Rutas de Nómina interna (Pieza 4)
//    POST /api/nominas  -> guarda una nómina procesada (encabezado
//                          + detalle) vía RPC atómica crear_nomina.
//  El candado de rol (rh/admin/director) vive dentro de la RPC y en
//  la política RLS de INSERT — aquí solo se exige autenticación.
// ============================================================
import { Router } from 'express';
import { verifyAuth } from '../supabaseAuth.js';
import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { crearNomina, listarNominas, detalleNomina } from '../supabaseNominas.js';
import { obtenerRolUsuario } from '../supabaseCfdis.js';
import { getFiscalapi, unwrap, mensajeDeError } from '../fiscalapi.js';
import { EMISOR_PRUEBA, CP_EMISOR, fechaMexico } from '../demo-data.js';
import { revisarNomina, timbrarNomina, ROLES_TIMBRAN_NOMINA } from '../timbradoNomina.js';
export const nominasRouter = Router();
nominasRouter.use(verifyAuth);
nominasRouter.post('/nominas', async (req, res) => {
  if (!req.user || !req.token) {
    return res.status(401).json({ ok: false, error: 'Falta autenticación.' });
  }
  const b = req.body || {};
  if (!b.periodicidad || !b.fechaInicio || !b.fechaFin || !Array.isArray(b.detalle) || !b.detalle.length) {
    return res.status(400).json({ ok: false, error: 'Faltan datos de la nómina (periodicidad, fechas o detalle).' });
  }
  const r = await crearNomina(req.token, {
    periodicidad: b.periodicidad,
    fechaInicio: b.fechaInicio,
    fechaFin: b.fechaFin,
    dias: b.dias,
    detalle: b.detalle,
  });
  res.status(r.ok ? 200 : 400).json(r);
});
// Historial: lista de nóminas pagadas.
nominasRouter.get('/nominas', async (req, res) => {
  if (!req.user || !req.token) return res.status(401).json({ ok: false, error: 'Falta autenticación.' });
  const r = await listarNominas(req.token);
  res.status(r.ok ? 200 : 400).json(r);
});
// Historial: detalle (empleados) de una nómina específica.
nominasRouter.get('/nominas/:id/detalle', async (req, res) => {
  if (!req.user || !req.token) return res.status(401).json({ ok: false, error: 'Falta autenticación.' });
  const r = await detalleNomina(req.token, req.params.id);
  res.status(r.ok ? 200 : 400).json(r);
});

// ---------------------------------------------------------------------------------------------
//  OT-0065 · Timbrado del CFDI de nómina (SOLO ambiente de pruebas; ver timbradoNomina.js)
//    GET  /api/nominas/:id/timbrado            -> revisión previa por recibo (qué falta), sin llamar al PAC
//    POST /api/nominas/:id/timbrar             { detalleIds?: [uuid] } -> timbra los recibos listos
//    GET  /api/nominas/detalle/:detalleId/pdf|xml -> el CFDI timbrado de un recibo
// ---------------------------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clienteDelUsuario = (token) => createClient(config.supabase.url, config.supabase.anonKey, {
  global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
});
const enPruebasPac = () => config.fiscalapi.apiUrl.includes('test.');

async function exigirRol(req, res, roles) {
  if (!req.user || !req.token) { res.status(401).json({ ok: false, error: 'Falta autenticación.' }); return false; }
  if (!config.supabase.url || !config.supabase.anonKey) { res.status(503).json({ ok: false, error: 'Postgres no está configurado en el backend.' }); return false; }
  const rol = await obtenerRolUsuario(req.token);
  if (!rol || !roles.includes(rol)) { res.status(403).json({ ok: false, error: 'No tienes permiso para esto (tu rol no lo permite).' }); return false; }
  return true;
}

nominasRouter.get('/nominas/:id/timbrado', async (req, res) => {
  if (!(await exigirRol(req, res, [...ROLES_TIMBRAN_NOMINA, 'contador']))) return;
  if (!UUID.test(req.params.id)) return res.status(400).json({ ok: false, error: 'Nómina no válida.' });
  const r = await revisarNomina(clienteDelUsuario(req.token), req.params.id);
  res.status(r.ok ? 200 : (r.status || 400)).json({ ...r, ambientePruebas: enPruebasPac() });
});

nominasRouter.post('/nominas/:id/timbrar', async (req, res) => {
  if (!(await exigirRol(req, res, ROLES_TIMBRAN_NOMINA))) return;
  if (!UUID.test(req.params.id)) return res.status(400).json({ ok: false, error: 'Nómina no válida.' });
  const ids = (req.body || {}).detalleIds;
  if (ids !== undefined && (!Array.isArray(ids) || ids.length > 200 || ids.some((x) => !UUID.test(String(x))))) {
    return res.status(400).json({ ok: false, error: 'La lista de recibos no es válida.' });
  }
  const r = await timbrarNomina({
    supabase: clienteDelUsuario(req.token), fiscalapi: enPruebasPac() ? getFiscalapi() : null, emisor: EMISOR_PRUEBA, cpExpedicion: CP_EMISOR,
    fechaFn: fechaMexico, enPruebas: enPruebasPac(), unwrap, mensajeDeError,
  }, req.params.id, ids);
  res.status(r.ok ? 200 : (r.status || 400)).json(r);
});

nominasRouter.get('/nominas/detalle/:detalleId/:tipo', async (req, res) => {
  if (!(await exigirRol(req, res, [...ROLES_TIMBRAN_NOMINA, 'contador']))) return;
  const { detalleId, tipo } = req.params;
  if (!UUID.test(detalleId) || !['pdf', 'xml'].includes(tipo)) return res.status(400).json({ ok: false, error: 'Solicitud no válida.' });
  // La RLS de nomina_detalle limita la búsqueda a la empresa del usuario: un id ajeno regresa vacío.
  const { data: fila } = await clienteDelUsuario(req.token).from('nomina_detalle').select('cfdi_estado, cfdi_fiscalapi_id').eq('id', detalleId).maybeSingle();
  if (!fila || fila.cfdi_estado !== 'timbrado' || !fila.cfdi_fiscalapi_id) return res.status(404).json({ ok: false, error: 'Este recibo no tiene CFDI timbrado.' });
  try {
    const fiscalapi = getFiscalapi();
    const raw = tipo === 'xml' ? await fiscalapi.invoices.getXml(fila.cfdi_fiscalapi_id) : await fiscalapi.invoices.getPdf({ invoiceId: fila.cfdi_fiscalapi_id });
    const r = unwrap(raw);
    const b64 = r.data?.base64File || r.data?.base64Content;
    if (!r.ok || !b64) return res.status(r.status || 400).json({ ok: false, error: r.message || 'No se pudo obtener el archivo.', details: r.details || '' });
    res.setHeader('Content-Type', tipo === 'xml' ? 'application/xml; charset=utf-8' : (r.data.contentType || 'application/pdf'));
    res.setHeader('Content-Disposition', `inline; filename="${r.data.fileName || ('nomina.' + tipo)}"`);
    return res.send(Buffer.from(b64, 'base64'));
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'No se pudo obtener el archivo.' });
  }
});
