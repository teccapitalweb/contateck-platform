// ============================================================
//  CONTATECK · OT-0065 · Prueba guiada del timbrado de nómina contra el PAC de PRUEBAS (etapa 2, sin pantalla todavía)
//
//  Qué hace:
//    1. Entra con tu correo y contraseña (se piden por consola; la contraseña va oculta; nunca las pegues en el chat).
//    2. Pide al backend la REVISIÓN PREVIA de una nómina (no gasta timbres) y la imprime: qué recibos están listos y,
//       de los que no, exactamente qué les falta.
//    3. Si hay recibos listos, te pide escribir SI y los timbra en el ambiente de PRUEBAS de Fiscalapi.
//    4. Imprime el resultado por recibo (UUID o el motivo del rechazo del PAC).
//  ESCRIBE en la base a la que apunte backend/.env (marca los recibos timbrados/rechazados). Úsalo SOLO en DEV.
//
//  Uso (con el backend corriendo; por defecto http://localhost:8081):
//    cd backend
//    node --env-file=<ruta a backend/.env> timbrar-nomina-prueba.js <idNomina> [urlBackend]
//  El id de la nómina: en DEV, select id, fecha_inicio, fecha_fin, empleados_pagados from nominas order by created_at desc;
// ============================================================
import { createClient } from '@supabase/supabase-js';
import readline from 'readline';
import { config } from './src/config.js';

const nominaId = process.argv[2];
const BACKEND = (process.argv[3] || 'http://localhost:8081').replace(/\/$/, '');
if (!nominaId) { console.error('Uso: node --env-file=<backend/.env> timbrar-nomina-prueba.js <idNomina> [urlBackend]'); process.exit(1); }
if (!config.supabase.url || !config.supabase.anonKey) { console.error('Falta la configuración de Supabase (usa --env-file con backend/.env).'); process.exit(1); }

function preguntar(texto, oculto = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      rl._writeToOutput = (s) => { if (s.startsWith(texto)) rl.output.write(texto); else rl.output.write('*'.repeat(Math.max(0, s.length - (s.includes('\n') ? 1 : 0))) + (s.includes('\n') ? '\n' : '')); };
    }
    rl.question(texto, (r) => { rl.close(); resolve(r); });
  });
}

const email = await preguntar('Correo (RH, Admin o Director de DEV): ');
const pass = await preguntar('Contraseña: ', true);
const sb = createClient(config.supabase.url, config.supabase.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: sesion, error: eLogin } = await sb.auth.signInWithPassword({ email: email.trim(), password: pass });
if (eLogin) { console.error('No se pudo iniciar sesión:', eLogin.message); process.exit(1); }
const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + sesion.session.access_token };

const rev = await fetch(`${BACKEND}/api/nominas/${nominaId}/timbrado`, { headers }).then((r) => r.json()).catch((e) => ({ ok: false, error: 'No hay conexión con el backend en ' + BACKEND + ' (' + e.message + ')' }));
if (!rev.ok) { console.error('\nRevisión previa falló:', rev.error); process.exit(1); }
console.log(`\nNómina ${rev.nomina.fecha_inicio} a ${rev.nomina.fecha_fin} (${rev.nomina.periodicidad}) · PAC de pruebas: ${rev.ambientePruebas ? 'SÍ' : 'NO (producción: se bloqueará)'} · registro patronal: ${rev.registroPatronal || '— falta —'}`);
for (const f of rev.renglones) {
  console.log(`\n  ${f.nombre} · neto $${f.neto.toFixed(2)} · ${f.estado.toUpperCase()}${f.uuid ? ' · UUID ' + f.uuid : ''}${f.ultimoError ? ' · último error: ' + f.ultimoError : ''}`);
  f.problemas.forEach((p) => console.log('      - ' + p.mensaje));
}
console.log(`\nResumen: ${rev.resumen.total} recibos · ${rev.resumen.timbrados} ya timbrados · ${rev.resumen.listos} listos · ${rev.resumen.incompletos} incompletos`);
if (!rev.resumen.listos) { console.log('No hay recibos listos para timbrar. Corrige lo que falta y vuelve a correr esto.'); await sb.auth.signOut(); process.exit(0); }

const ok = (await preguntar(`\nSe van a timbrar ${rev.resumen.listos} recibo(s) en el PAC de PRUEBAS y se registrará en la base. ¿Seguir? (escribe SI): `)).trim();
if (ok !== 'SI') { console.log('Cancelado, no se timbró nada.'); await sb.auth.signOut(); process.exit(0); }

const r = await fetch(`${BACKEND}/api/nominas/${nominaId}/timbrar`, { method: 'POST', headers, body: '{}' }).then((x) => x.json()).catch((e) => ({ ok: false, error: e.message }));
if (!r.ok) { console.error('\nNo se pudo timbrar:', r.error); process.exit(1); }
console.log('\nResultado:');
for (const x of r.resultados) {
  console.log(`  ${x.nombre}: ${x.estado.toUpperCase()}${x.uuid ? ' · UUID ' + x.uuid : ''}${x.detalle ? '\n      ' + x.detalle : ''}${x.problemas ? '\n      ' + x.problemas.map((p) => p.mensaje).join('\n      ') : ''}`);
}
console.log('\nResumen:', JSON.stringify(r.resumen), r.detenido ? '· EL LOTE SE DETUVO' : '');
await sb.auth.signOut();
