// ============================================================
//  CONTATECK · Backend · Correo saliente (Resend, vía HTTP)
//
//  Nunca lanza: devuelve { enviado, motivo } para que quien lo llame decida
//  qué avisar al usuario sin que un fallo de correo tumbe la operación.
//  Sin dependencias nuevas: usa fetch (Node 18+).
// ============================================================
import { config } from './config.js';

const API = 'https://api.resend.com/emails';
const TIMEOUT_MS = 8000;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escaparHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
}

export function correoConfigurado(cfg = config.correo) {
  return Boolean(cfg && cfg.apiKey && cfg.remitente);
}

export async function enviarCorreo({ para, asunto, html, texto }, log = console, cfg = config.correo, fetchFn = fetch) {
  if (!correoConfigurado(cfg)) return { enviado: false, motivo: 'no_configurado' };
  try {
    const resp = await fetchFn(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.remitente, to: [para], subject: asunto, html, text: texto }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resp.ok) {
      log.warn(`[correo] Resend respondió ${resp.status}`);
      return { enviado: false, motivo: 'rechazado' };
    }
    return { enviado: true };
  } catch (e) {
    log.warn('[correo] no se pudo enviar:', e.name === 'TimeoutError' ? 'tiempo de espera agotado' : e.message);
    return { enviado: false, motivo: 'error_red' };
  }
}

export function armarCorreoInvitacion({ empresa, rol, expiraEn, appUrl = config.correo.appUrl }) {
  const nombreEmpresa = empresa || 'una empresa';
  const nombreRol = rol || 'miembro';
  const vence = expiraEn ? new Date(expiraEn).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' }) : '';
  const enlace = appUrl ? `${appUrl}/login.html` : '';

  const texto = [
    `Te invitaron a unirte a ${nombreEmpresa} en CONTATECK con el rol "${nombreRol}".`,
    enlace ? `Entra aquí con este mismo correo para aceptar: ${enlace}` : 'Entra a CONTATECK con este mismo correo para aceptar la invitación.',
    vence ? `La invitación vence el ${vence}.` : '',
    'Si no esperabas este mensaje, puedes ignorarlo.',
  ].filter(Boolean).join('\n\n');

  const boton = enlace
    ? `<p style="margin:24px 0"><a href="${escaparHtml(enlace)}" style="background:#1d4ed8;color:#fff;padding:12px 22px;border-radius:6px;text-decoration:none;font-weight:600">Aceptar invitación</a></p>`
    : '<p>Entra a CONTATECK con este mismo correo para aceptar la invitación.</p>';
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1f2937;line-height:1.5">
<h2 style="margin:0 0 12px">Te invitaron a CONTATECK</h2>
<p>Te invitaron a unirte a <b>${escaparHtml(nombreEmpresa)}</b> con el rol <b>${escaparHtml(nombreRol)}</b>.</p>
${boton}
${vence ? `<p style="color:#6b7280;font-size:13px">La invitación vence el ${escaparHtml(vence)}. Usa el mismo correo al que llegó este mensaje.</p>` : ''}
<p style="color:#6b7280;font-size:13px">Si no esperabas este mensaje, puedes ignorarlo.</p>
</div>`;

  return { asunto: `Invitación a ${nombreEmpresa} en CONTATECK`, html, texto };
}
