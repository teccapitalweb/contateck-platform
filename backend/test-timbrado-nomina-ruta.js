// ============================================================
//  CONTATECK · OT-0065 · Rutas de timbrado de nómina: permisos y validación de entrada
//  Backend real en memoria + Supabase FALSO en localhost. No llega al PAC ni a la base.
//  Uso:  cd backend && node test-timbrado-nomina-ruta.js
// ============================================================
import http from 'http';
import { once } from 'events';

const jwt = (sub) => 'h.' + Buffer.from(JSON.stringify({ sub })).toString('base64url') + '.s';
const T = { director: jwt('u-dir'), vendedor: jwt('u-ven'), auditor: jwt('u-aud'), contador: jwt('u-con') };
const rolDe = { [T.director]: 'director', [T.vendedor]: 'vendedor', [T.auditor]: 'auditor', [T.contador]: 'contador' };
const fake = http.createServer((req, res) => {
  const tok = (req.headers.authorization || '').replace('Bearer ', '');
  const send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/auth/v1/user') return rolDe[tok] ? send(200, { id: tok.slice(0, 8), email: 'x@x.mx' }) : send(401, { msg: 'no' });
  if (url.pathname === '/rest/v1/perfiles') return send(200, { roles: { nombre: rolDe[tok] } });
  send(200, []); // cualquier otra tabla: vacía
});
fake.listen(0); await once(fake, 'listening');
process.env.SUPABASE_URL = 'http://127.0.0.1:' + fake.address().port;
process.env.SUPABASE_ANON_KEY = 'a'; process.env.SUPABASE_SERVICE_ROLE_KEY = 's'; process.env.REQUIRE_AUTH = 'true';
process.env.FISCALAPI_URL = 'https://live.fiscalapi.com'; // simula PRODUCCIÓN: el timbrado debe bloquearse

const { default: express } = await import('express');
const { nominasRouter } = await import('./src/routes/nominas.js');
const app = express(); app.use(express.json()); app.use('/api', nominasRouter);
const srv = app.listen(0); await once(srv, 'listening');
const BASE = 'http://127.0.0.1:' + srv.address().port + '/api';

let fallas = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fallas++; };
const llamar = async (metodo, ruta, token, cuerpo) => {
  const r = await fetch(BASE + ruta, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  let j = null; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  return { status: r.status, j };
};
const NOM = '11111111-1111-4111-8111-111111111111', DET = '22222222-2222-4222-8222-222222222222';

let r = await llamar('POST', `/nominas/${NOM}/timbrar`, null, {});
ok(r.status === 401, 'timbrar sin sesión: 401');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.vendedor, {});
ok(r.status === 403, 'timbrar como vendedor: 403');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.contador, {});
ok(r.status === 403, 'timbrar como contador: 403 (mismos roles que procesar nómina: RH, Admin, Director)');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.auditor, {});
ok(r.status === 403, 'timbrar como auditor: 403');
r = await llamar('POST', '/nominas/no-es-uuid/timbrar', T.director, {});
ok(r.status === 400, 'id de nómina inválido: 400');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.director, { detalleIds: ['x'] });
ok(r.status === 400, 'lista de recibos inválida: 400');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.director, { detalleIds: 'todos' });
ok(r.status === 400, 'detalleIds que no es lista: 400');
r = await llamar('POST', `/nominas/${NOM}/timbrar`, T.director, {});
ok(r.status === 403 && /solo está habilitado en el ambiente de pruebas/.test(r.j.error), 'PAC de producción: el director recibe el bloqueo y nada se timbra');
r = await llamar('GET', `/nominas/${NOM}/timbrado`, T.auditor);
ok(r.status === 403, 'la revisión previa no es para el auditor: 403');
r = await llamar('GET', `/nominas/${NOM}/timbrado`, T.contador);
ok(r.status === 404 && r.j.ambientePruebas === false, 'revisión: el contador puede pedirla (nómina que no existe: 404) y la respuesta dice si es ambiente de pruebas');
r = await llamar('GET', `/nominas/${DET}/xyz`, T.director);
ok(r.status === 404 || r.status === 400, 'descarga con tipo inválido no entra');
r = await llamar('GET', `/nominas/detalle/${DET}/pdf`, T.vendedor);
ok(r.status === 403, 'descargar el CFDI como vendedor: 403');
r = await llamar('GET', `/nominas/detalle/${DET}/pdf`, T.director);
ok(r.status === 404 && /no tiene CFDI timbrado/.test(r.j.error), 'descargar un recibo sin timbrar (o ajeno): 404');
r = await llamar('GET', '/nominas/detalle/no-uuid/pdf', T.director);
ok(r.status === 400, 'descarga con id inválido: 400');

srv.close(); fake.close();
console.log(fallas ? `\n${fallas} FALLA(S)` : `\nTODO OK · ${n} pruebas`);
process.exit(fallas ? 1 : 0);
