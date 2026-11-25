// ============================================================
//  CONTATECK · OT-0065 · Datos fiscales del empleado: validación al guardar y compatibilidad con una base
//  que todavía NO tiene el SQL OT-0065 (guardar un empleado no debe romperse). Supabase FALSO en localhost.
//  Uso:  cd backend && node test-empleados-fiscales.js
// ============================================================
import http from 'http';
import { once } from 'events';

let columnasFiscales = false; // ¿la base falsa ya conoce las columnas nuevas?
const guardado = [];
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c));
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (url.pathname === '/rest/v1/perfiles') return send(200, { empresa_id: 'E1' });
    if (url.pathname === '/rest/v1/empleados' && (req.method === 'POST' || req.method === 'PATCH')) {
      const cuerpo = JSON.parse(b || '{}');
      if (!columnasFiscales && 'cp_fiscal' in cuerpo) return send(400, { code: 'PGRST204', message: "Could not find the 'cp_fiscal' column of 'empleados' in the schema cache" });
      guardado.push(cuerpo);
      return send(req.method === 'POST' ? 201 : 200, { id: 'emp-1', ...cuerpo });
    }
    send(404, {});
  });
});
fake.listen(0); await once(fake, 'listening');
process.env.SUPABASE_URL = 'http://127.0.0.1:' + fake.address().port;
process.env.SUPABASE_ANON_KEY = 'a';
const jwt = 'h.' + Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url') + '.s';

const { crear, actualizar } = await import('./src/supabaseCrud.js');
const { validarDatosFiscalesEmpleado } = await import('./src/nominaCfdi.js');

let fallas = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✔ ' : '  ✘ ') + m); if (!c) fallas++; };
const silencio = { warn() {}, error() {}, log() {} };
const emp = (x = {}) => ({ nombre: 'ANA', puesto: 'Contadora', sueldo: 500, cp_fiscal: '44100', regimen_fiscal: '605', tipo_contrato: '01', riesgo_puesto: '1', entidad_federativa: 'JAL', ...x });

console.log('Validación al guardar');
ok(validarDatosFiscalesEmpleado(emp()) === null, 'datos correctos: se aceptan');
ok(validarDatosFiscalesEmpleado({ nombre: 'X' }) === null, 'sin datos fiscales: se aceptan (se exigen al timbrar, no al guardar)');
ok(/5 dígitos/.test(validarDatosFiscalesEmpleado({ cp_fiscal: '441' })), 'CP de 3 dígitos: rechazado');
ok(/clase de riesgo/.test(validarDatosFiscalesEmpleado({ riesgo_puesto: '7' })), 'riesgo 7: rechazado');
ok(/3 letras/.test(validarDatosFiscalesEmpleado({ entidad_federativa: 'XX' })), 'entidad de 2 letras: rechazada');
ok(/Si o No/.test(validarDatosFiscalesEmpleado({ sindicalizado: 'quizá' })), 'sindicalizado inválido: rechazado');
ok(validarDatosFiscalesEmpleado({ cp_fiscal: '', tipo_contrato: null }) === null, 'vacío o nulo cuenta como "no capturado"');

console.log('Base SIN el SQL OT-0065 (columnas desconocidas)');
let r = await crear('empleados', jwt, emp(), silencio);
ok(r.ok && /falta aplicar el SQL OT-0065/.test(r.aviso || ''), 'crear: se guarda el empleado sin los datos fiscales y avisa');
ok(guardado.length === 1 && !('cp_fiscal' in guardado[0]) && guardado[0].nombre === 'ANA', 'lo guardado NO trae las columnas nuevas pero sí lo demás');
r = await actualizar('empleados', jwt, 'emp-1', emp({ puesto: 'Directora' }), silencio);
ok(r.ok && r.aviso && guardado.length === 2 && guardado[1].puesto === 'Directora', 'actualizar: igual, guarda lo demás y avisa');
r = await crear('empleados', jwt, { nombre: 'BETO', puesto: 'Auxiliar', sueldo: 300 }, silencio);
ok(r.ok && !r.aviso, 'un empleado sin datos fiscales se guarda normal, sin aviso');
r = await crear('empleados', jwt, emp({ cp_fiscal: '12' }), silencio);
ok(!r.ok && /5 dígitos/.test(r.error), 'un dato fiscal mal escrito se rechaza al guardar (antes de ir a la base)');

console.log('Base CON el SQL OT-0065');
columnasFiscales = true; guardado.length = 0;
r = await crear('empleados', jwt, emp(), silencio);
ok(r.ok && !r.aviso && guardado[0].cp_fiscal === '44100' && guardado[0].tipo_contrato === '01', 'crear: guarda los datos fiscales, sin aviso');
r = await actualizar('empleados', jwt, 'emp-1', { cp_fiscal: '44200' }, silencio);
ok(r.ok && !r.aviso && guardado[1].cp_fiscal === '44200', 'actualizar: guarda el cambio');
r = await crear('empleados', jwt, emp({ empresa_id: 'OTRA', created_by: 'otro', campo_raro: 1 }), silencio);
ok(r.ok && guardado[2].empresa_id === 'E1' && guardado[2].created_by === 'u1' && !('campo_raro' in guardado[2]), 'la lista blanca sigue: no se puede forzar empresa, autor ni columnas ajenas');

fake.close();
console.log(fallas ? `\n${fallas} FALLA(S)` : `\nTODO OK · ${n} pruebas`);
process.exit(fallas ? 1 : 0);
