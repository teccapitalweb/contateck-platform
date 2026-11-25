// ============================================================
//  CONTATECK · OT-0065 · Prueba del SQL de datos de nómina en un Postgres EN MEMORIA (no toca ninguna base)
//  Uso (en una carpeta temporal con `npm i @electric-sql/pglite`, copiando este archivo junto a node_modules):
//    node OT-0065-prueba-sql-pglite.mjs <ruta a la carpeta database/>
// ============================================================
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';

const REPO = path.resolve(process.argv[2] || '.') + path.sep;
const db = new PGlite();
let fallas = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); if (!c) fallas++; };
async function como(uid, sql) {
  await db.exec(`select set_config('request.jwt.claim.sub','${uid}', false);`);
  try { return await db.query(sql); } finally { await db.exec(`select set_config('request.jwt.claim.sub','',false);`); }
}
async function err(uid, sql) { try { await como(uid, sql); return null; } catch (e) { return e.message; } }

const D = '00000000-0000-0000-0000-0000000000d1', V = '00000000-0000-0000-0000-0000000000e1', R = '00000000-0000-0000-0000-0000000000a1';
const E1 = '11111111-1111-1111-1111-111111111111', E2 = '22222222-2222-2222-2222-222222222222';
await db.exec(`
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create table empresas (id uuid primary key, nombre text);
create table perfiles (id uuid primary key, empresa_id uuid, rol text);
create table empleados (id uuid primary key default gen_random_uuid(), empresa_id uuid, nombre text);
create table nominas (id uuid primary key default gen_random_uuid(), empresa_id uuid, periodicidad text, fecha_inicio date, fecha_fin date, dias int, total_percepciones numeric, total_deducciones numeric, total_neto numeric, empleados_pagados int, estado text, created_by uuid);
create table nomina_detalle (id uuid primary key default gen_random_uuid(), nomina_id uuid references nominas(id), empresa_id uuid, empleado_id uuid, nombre text not null, puesto text, salario_diario numeric, sueldo_base numeric not null default 0, otras_percepciones numeric not null default 0, deducciones numeric not null default 0, neto numeric not null default 0, notas text);
create function auth_empresa_id() returns uuid language sql stable as $$ select empresa_id from perfiles where id = auth.uid() $$;
create function auth_rol() returns text language sql stable as $$ select rol from perfiles where id = auth.uid() $$;
insert into empresas values ('${E1}','Empresa 1'),('${E2}','Empresa 2');
insert into perfiles values ('${D}','${E1}','director'),('${V}','${E1}','vendedor'),('${R}','${E2}','director');
`);

const sql = fs.readFileSync(REPO + 'OT-0065-nomina-timbrado.sql', 'utf8');
await db.exec(sql); await db.exec(sql);
ok(true, 'OT-0065-nomina-timbrado.sql corre completo y dos veces (idempotente)');

let r = await db.query(`select count(*)::int n from information_schema.columns where table_name='empleados' and column_name in ('numero_empleado','cp_fiscal','regimen_fiscal','tipo_regimen_nomina','tipo_contrato','tipo_jornada','riesgo_puesto','entidad_federativa','sindicalizado','banco_sat')`);
ok(r.rows[0].n === 10, 'empleados: 10 columnas nuevas');
r = await db.query(`select count(*)::int n from information_schema.columns where table_name='nomina_detalle' and column_name in ('isr_bruto','isr_retenido','subsidio','imss','otras_deducciones','cfdi_estado','cfdi_uuid','cfdi_fiscalapi_id','cfdi_error','cfdi_timbrado_en','cfdi_timbrado_por')`);
ok(r.rows[0].n === 11, 'nomina_detalle: 11 columnas nuevas');

// formatos
ok((await db.query(`insert into empleados (empresa_id, nombre, cp_fiscal, riesgo_puesto, sindicalizado) values ('${E1}','Ana','42501','1','No') returning id`)).rows.length === 1, 'empleado con datos válidos');
ok(/cp_fiscal/.test((await err(null, `insert into empleados (empresa_id, nombre, cp_fiscal) values ('${E1}','X','4250')`)) || ''), 'CP fiscal de 4 dígitos: rechazado');
ok(/riesgo_puesto/.test((await err(null, `insert into empleados (empresa_id, nombre, riesgo_puesto) values ('${E1}','X','9')`)) || ''), 'riesgo de puesto 9: rechazado');
ok(/sindicalizado/.test((await err(null, `insert into empleados (empresa_id, nombre, sindicalizado) values ('${E1}','X','Tal vez')`)) || ''), 'sindicalizado inválido: rechazado');

// registro patronal
ok((await err(V, `select guardar_registro_patronal('A1234567890')`)) !== null, 'un vendedor no captura el registro patronal');
r = await como(D, `select guardar_registro_patronal(' y1234567890 ') as r`);
ok(r.rows[0].r.registroPatronal === 'Y1234567890', 'director lo captura (se normaliza a mayúsculas)');
ok(/máximo 11|solo lleva/.test((await err(D, `select guardar_registro_patronal('ABC-123')`)) || ''), 'caracteres inválidos: rechazado');
ok(/máximo 11/.test((await err(D, `select guardar_registro_patronal('ABCDEFGHIJKL')`)) || ''), 'más de 11 caracteres: rechazado');
r = await como(D, `select leer_registro_patronal() as v`); ok(r.rows[0].v === 'Y1234567890', 'se lee de la empresa propia');
r = await como(R, `select leer_registro_patronal() as v`); ok(r.rows[0].v === null, 'otra empresa no ve el registro patronal de la primera');

// crear_nomina guarda el desglose
const det = JSON.stringify([{ nombre: 'Ana', puesto: 'Contadora', salario_diario: 500, sueldo_base: 7500, otras_percepciones: 0, deducciones: 900, notas: 'x', isr_bruto: 700, isr_retenido: 500, subsidio: 200, imss: 400, otras_deducciones: 0 }, { nombre: 'Beto', sueldo_base: 3000, deducciones: 100 }]);
await como(D, `select crear_nomina('quincenal','2026-11-01','2026-11-15',15,'${det}'::jsonb)`);
r = await db.query(`select nombre, isr_bruto, isr_retenido, subsidio, imss, otras_deducciones, neto from nomina_detalle order by nombre`);
ok(Number(r.rows[0].isr_bruto) === 700 && Number(r.rows[0].subsidio) === 200 && Number(r.rows[0].imss) === 400 && Number(r.rows[0].neto) === 6600, 'crear_nomina guarda el desglose y el neto');
ok(r.rows[1].isr_bruto === null && r.rows[1].imss === null, 'si no se manda el desglose, queda nulo (nómina "sin desglose")');
ok((await err(V, `select crear_nomina('quincenal','2026-11-01','2026-11-15',15,'${det}'::jsonb)`)) !== null, 'un vendedor no procesa nómina (regla original intacta)');

// marcar timbrado
const id = (await db.query(`select id from nomina_detalle where nombre='Ana'`)).rows[0].id;
ok(/permiso/.test((await err(V, `select marcar_timbrado_nomina('${id}','timbrado','U','F',null)`)) || ''), 'un vendedor no marca timbrados');
ok(/no es de tu empresa|no encontrado/.test((await err(R, `select marcar_timbrado_nomina('${id}','timbrado','U','F',null)`)) || ''), 'otra empresa no marca renglones ajenos');
ok(/no válido/.test((await err(D, `select marcar_timbrado_nomina('${id}','hecho','U','F',null)`)) || ''), 'estado inválido: rechazado');
await como(D, `select marcar_timbrado_nomina('${id}','error',null,null,'El PAC rechazó el CP')`);
r = await db.query(`select cfdi_estado, cfdi_error, cfdi_uuid from nomina_detalle where id='${id}'`);
ok(r.rows[0].cfdi_estado === 'error' && /CP/.test(r.rows[0].cfdi_error) && r.rows[0].cfdi_uuid === null, 'un error queda registrado (y se puede reintentar)');
await como(D, `select marcar_timbrado_nomina('${id}','timbrado','UUID-1','FA-1',null)`);
r = await db.query(`select cfdi_estado, cfdi_uuid, cfdi_error from nomina_detalle where id='${id}'`);
ok(r.rows[0].cfdi_estado === 'timbrado' && r.rows[0].cfdi_uuid === 'UUID-1' && r.rows[0].cfdi_error === null, 'timbrado queda con su UUID y sin error');
ok(/ya está timbrado/.test((await err(D, `select marcar_timbrado_nomina('${id}','timbrado','OTRO','OTRO',null)`)) || ''), 'un recibo timbrado no se sobrescribe');

// rollback
await db.exec(fs.readFileSync(REPO + 'OT-0065-nomina-timbrado-rollback.sql', 'utf8'));
r = await db.query(`select count(*)::int n from information_schema.columns where table_name in ('empleados','nomina_detalle','empresas') and column_name in ('cp_fiscal','isr_bruto','registro_patronal','cfdi_uuid')`);
ok(r.rows[0].n === 0, 'el rollback quita las columnas');
await como(D, `select crear_nomina('quincenal','2026-11-16','2026-11-30',15,'${JSON.stringify([{ nombre: 'Ana', sueldo_base: 100, deducciones: 10, isr_bruto: 5 }])}'::jsonb)`);
ok(true, 'tras el rollback crear_nomina sigue funcionando (ignora el desglose)');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO OK');
process.exit(fallas ? 1 : 0);
