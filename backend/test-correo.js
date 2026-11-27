// ============================================================
//  CONTATECK · Correo de invitaciones (sin red: fetch simulado)
//  Uso:  cd backend && node test-correo.js
// ============================================================
import assert from 'assert';
import { enviarCorreo, armarCorreoInvitacion, correoConfigurado, escaparHtml } from './src/correo.js';

let pasaron = 0;
async function ok(nombre, fn) { try { await fn(); pasaron++; console.log('  ✔ ' + nombre); } catch (e) { console.log('  ✘ ' + nombre + '\n    ' + e.message); process.exitCode = 1; } }
const log = { warn() {} };
const cfg = { apiKey: 're_prueba', remitente: 'CONTATECK <a@b.com>', appUrl: 'https://app.test' };
const msg = { para: 'ana@x.com', asunto: 'Hola', html: '<p>x</p>', texto: 'x' };

console.log('Correo');
await ok('sin llave o remitente no se envía ni se llama a la red', async () => {
  let llamado = false;
  const r = await enviarCorreo(msg, log, { apiKey: '', remitente: '' }, async () => { llamado = true; });
  assert.deepStrictEqual(r, { enviado: false, motivo: 'no_configurado' });
  assert.strictEqual(llamado, false);
  assert.strictEqual(correoConfigurado({ apiKey: 'k', remitente: '' }), false);
});
await ok('envía a Resend con llave, remitente y destinatario', async () => {
  let visto;
  const r = await enviarCorreo(msg, log, cfg, async (url, op) => { visto = { url, op }; return { ok: true }; });
  assert.strictEqual(r.enviado, true);
  assert.strictEqual(visto.url, 'https://api.resend.com/emails');
  assert.strictEqual(visto.op.headers.Authorization, 'Bearer re_prueba');
  const cuerpo = JSON.parse(visto.op.body);
  assert.deepStrictEqual(cuerpo.to, ['ana@x.com']);
  assert.strictEqual(cuerpo.from, cfg.remitente);
});
await ok('respuesta de error de Resend no lanza y se reporta rechazado', async () => {
  const r = await enviarCorreo(msg, log, cfg, async () => ({ ok: false, status: 422 }));
  assert.deepStrictEqual(r, { enviado: false, motivo: 'rechazado' });
});
await ok('caída de red no lanza y se reporta error_red', async () => {
  const r = await enviarCorreo(msg, log, cfg, async () => { throw new Error('ECONNRESET'); });
  assert.deepStrictEqual(r, { enviado: false, motivo: 'error_red' });
});
await ok('la llave nunca aparece en el cuerpo del correo', async () => {
  let cuerpo;
  await enviarCorreo(msg, log, cfg, async (u, op) => { cuerpo = op.body; return { ok: true }; });
  assert.ok(!cuerpo.includes('re_prueba'));
});

console.log('Plantilla de invitación');
await ok('incluye empresa, rol y enlace al login', () => {
  const m = armarCorreoInvitacion({ empresa: 'Mi Empresa', rol: 'contador', expiraEn: '2026-12-10T12:00:00Z', appUrl: 'https://app.test' });
  assert.ok(m.asunto.includes('Mi Empresa'));
  assert.ok(m.html.includes('https://app.test/login.html') && m.texto.includes('https://app.test/login.html'));
  assert.ok(m.html.includes('contador'));
});
await ok('sin APP_URL no inventa un enlace', () => {
  const m = armarCorreoInvitacion({ empresa: 'X', rol: 'rh', appUrl: '' });
  assert.ok(!m.html.includes('href='));
});
await ok('escapa HTML en el nombre de la empresa (no inyecta etiquetas)', () => {
  const m = armarCorreoInvitacion({ empresa: '<script>alert(1)</script>', rol: 'rh', appUrl: '' });
  assert.ok(!m.html.includes('<script>'));
  assert.strictEqual(escaparHtml('a&b"c'), 'a&amp;b&quot;c');
});

console.log(`\n${pasaron} pruebas pasaron.`);
