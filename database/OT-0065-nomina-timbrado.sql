-- ============================================================
--  CONTATECK · OT-0065 · Datos para el CFDI de nómina (Etapa 1)
--
--  *** PREPARADO, NO APLICADO EN NINGUNA BASE. Revisar antes de DEV. Es idempotente. ***
--  Antes de correrlo: comparar `crear_nomina` real de DEV con la de la sección 4 (solo cambia
--  que ahora también guarda el desglose; en DEV hoy es la original de OT-0038, sin las
--  validaciones de OT-0047, que siguen sin aplicarse).
--
--  Por qué: para timbrar el CFDI de nómina (complemento 1.2) hacen falta datos que hoy no existen:
--    · del EMPLEADO: CP fiscal, régimen fiscal, tipo de régimen de contratación, tipo de contrato,
--      tipo de jornada, riesgo de puesto, entidad federativa, sindicalizado, número de empleado, banco.
--      (RFC, CURP, NSS, fecha de ingreso, cuenta y puesto ya se capturan; el SDI se calcula con el Motor Fiscal.)
--    · del PATRÓN: registro patronal.
--    · del PAGO: el desglose por clave del SAT. Hoy `nomina_detalle.deducciones` es UN total (ISR + IMSS + otras).
--      Se agregan ISR bruto, ISR retenido, subsidio, IMSS y otras deducciones por empleado.
--  Todo es OPCIONAL en la base (columnas nulas): una nómina vieja o un empleado sin esos datos sigue funcionando;
--  simplemente no es timbrable, y el sistema dice exactamente qué le falta.
--
--  Además `nomina_detalle` guarda el resultado del timbrado de cada empleado (uuid, id del PAC, estado, error).
--  El CFDI de nómina NO se guarda en `cfdis` a propósito: esa tabla alimenta Cobranza (cfdis_saldo), KPIs de
--  ingresos y alertas de "CFDI sin póliza"; meter ahí un CFDI tipo N los contaminaría.
--
--  Reversa: OT-0065-nomina-timbrado-rollback.sql
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1) Empleados: datos fiscales del trabajador (todos opcionales)
-- ------------------------------------------------------------
alter table public.empleados add column if not exists numero_empleado      text;
alter table public.empleados add column if not exists cp_fiscal            text;   -- 5 dígitos
alter table public.empleados add column if not exists regimen_fiscal       text;   -- c_RegimenFiscal del receptor (605 sueldos y salarios)
alter table public.empleados add column if not exists tipo_regimen_nomina  text;   -- c_TipoRegimen (02 sueldos)
alter table public.empleados add column if not exists tipo_contrato        text;   -- c_TipoContrato (01 por tiempo indeterminado)
alter table public.empleados add column if not exists tipo_jornada         text;   -- c_TipoJornada (01 diurna)
alter table public.empleados add column if not exists riesgo_puesto        text;   -- c_RiesgoPuesto (1 a 5)
alter table public.empleados add column if not exists entidad_federativa   text;   -- c_Estado (3 letras: JAL, DIF…)
alter table public.empleados add column if not exists sindicalizado        text;   -- 'Si' | 'No'
alter table public.empleados add column if not exists banco_sat            text;   -- c_Banco (3 dígitos), solo si se paga por transferencia

-- Formatos que no dejan pasar basura (nulo siempre se permite).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'empleados_cp_fiscal_chk') then
    alter table public.empleados add constraint empleados_cp_fiscal_chk check (cp_fiscal is null or cp_fiscal ~ '^[0-9]{5}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'empleados_riesgo_puesto_chk') then
    alter table public.empleados add constraint empleados_riesgo_puesto_chk check (riesgo_puesto is null or riesgo_puesto in ('1','2','3','4','5'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'empleados_sindicalizado_chk') then
    alter table public.empleados add constraint empleados_sindicalizado_chk check (sindicalizado is null or sindicalizado in ('Si','No'));
  end if;
end $$;

-- ------------------------------------------------------------
-- 2) Empresa: registro patronal (IMSS)
-- ------------------------------------------------------------
alter table public.empresas add column if not exists registro_patronal text;

-- Solo RH/Admin/Director de la empresa lo capturan (la tabla empresas no tiene política de UPDATE para clientes).
create or replace function public.guardar_registro_patronal(p_registro text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_empresa uuid := auth_empresa_id();
  v_reg     text := nullif(upper(trim(coalesce(p_registro, ''))), '');
begin
  if v_empresa is null then raise exception 'No se encontró tu perfil/empresa.'; end if;
  if auth_rol() not in ('rh', 'admin', 'director') then
    raise exception 'No tienes permiso para capturar el registro patronal.';
  end if;
  if v_reg is not null and (length(v_reg) > 11 or v_reg !~ '^[A-Z0-9]+$') then
    raise exception 'El registro patronal solo lleva letras y números (máximo 11 caracteres).';
  end if;
  update empresas set registro_patronal = v_reg where id = v_empresa;
  return jsonb_build_object('registroPatronal', v_reg);
end;
$$;

create or replace function public.leer_registro_patronal()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select registro_patronal from empresas where id = auth_empresa_id()
$$;

-- ------------------------------------------------------------
-- 3) nomina_detalle: desglose por clave + resultado del timbrado
-- ------------------------------------------------------------
alter table public.nomina_detalle add column if not exists isr_bruto          numeric;  -- ISR determinado (antes del subsidio)
alter table public.nomina_detalle add column if not exists isr_retenido       numeric;  -- ISR retenido (después del subsidio)
alter table public.nomina_detalle add column if not exists subsidio           numeric;  -- subsidio para el empleo causado
alter table public.nomina_detalle add column if not exists imss               numeric;  -- cuota obrera IMSS
alter table public.nomina_detalle add column if not exists otras_deducciones  numeric;  -- captura manual
alter table public.nomina_detalle add column if not exists cfdi_estado        text;     -- null = sin timbrar | 'timbrado' | 'error'
alter table public.nomina_detalle add column if not exists cfdi_uuid          text;
alter table public.nomina_detalle add column if not exists cfdi_fiscalapi_id  text;
alter table public.nomina_detalle add column if not exists cfdi_error         text;
alter table public.nomina_detalle add column if not exists cfdi_timbrado_en   timestamptz;
alter table public.nomina_detalle add column if not exists cfdi_timbrado_por  uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nomina_detalle_cfdi_estado_chk') then
    alter table public.nomina_detalle add constraint nomina_detalle_cfdi_estado_chk check (cfdi_estado is null or cfdi_estado in ('timbrado','error'));
  end if;
end $$;

-- Resultado del timbrado de UN empleado. Solo RH/Admin/Director de la empresa; nunca se sobrescribe un timbrado
-- existente (un CFDI timbrado solo se cancela ante el SAT, no se "re-timbra" encima).
create or replace function public.marcar_timbrado_nomina(
  p_detalle_id uuid, p_estado text, p_uuid text, p_fiscalapi_id text, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_empresa uuid := auth_empresa_id();
  v_actual  text;
begin
  if v_empresa is null then raise exception 'No se encontró tu perfil/empresa.'; end if;
  if auth_rol() not in ('rh', 'admin', 'director') then
    raise exception 'No tienes permiso para timbrar nómina.';
  end if;
  if p_estado not in ('timbrado', 'error') then
    raise exception 'Estado de timbrado no válido.';
  end if;
  select cfdi_estado into v_actual from nomina_detalle where id = p_detalle_id and empresa_id = v_empresa;
  if not found then raise exception 'Renglón de nómina no encontrado o no es de tu empresa.'; end if;
  if v_actual = 'timbrado' then raise exception 'Este recibo ya está timbrado.'; end if;
  update nomina_detalle
     set cfdi_estado = p_estado,
         cfdi_uuid = case when p_estado = 'timbrado' then p_uuid else null end,
         cfdi_fiscalapi_id = case when p_estado = 'timbrado' then p_fiscalapi_id else null end,
         cfdi_error = case when p_estado = 'error' then left(p_error, 500) else null end,
         cfdi_timbrado_en = now(),
         cfdi_timbrado_por = auth.uid()
   where id = p_detalle_id and empresa_id = v_empresa;
  return jsonb_build_object('id', p_detalle_id, 'estado', p_estado);
end;
$$;

-- ------------------------------------------------------------
-- 4) crear_nomina: igual a la actual de DEV (OT-0038) + guarda el desglose por empleado.
--    Cambia SOLO el INSERT del detalle (5 columnas nuevas, nulas si el cliente no las manda).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crear_nomina(p_periodicidad text, p_fecha_inicio date, p_fecha_fin date, p_dias integer, p_detalle jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_empresa_id  uuid;
  v_nomina_id   uuid;
  v_item        jsonb;
  v_tot_perc    numeric(14,2) := 0;
  v_tot_ded     numeric(14,2) := 0;
  v_tot_neto    numeric(14,2) := 0;
  v_conteo      integer := 0;
  v_base        numeric(12,2);
  v_extras      numeric(12,2);
  v_ded         numeric(12,2);
  v_neto        numeric(12,2);
begin
  -- Empresa del usuario (mismo patrón que crear_poliza_completa).
  select empresa_id into v_empresa_id from perfiles where id = auth.uid();
  if v_empresa_id is null then
    raise exception 'No se encontró tu perfil/empresa.';
  end if;

  -- Solo quien gestiona nómina (mismos roles que dan de alta empleados
  -- y que la política INSERT de la tabla ya exige).
  if auth_rol() not in ('rh', 'admin', 'director') then
    raise exception 'No tienes permiso para procesar nómina.';
  end if;

  if p_detalle is null or jsonb_array_length(p_detalle) = 0 then
    raise exception 'La nómina no tiene empleados que pagar.';
  end if;

  -- Totales calculados EN EL SERVIDOR a partir del detalle — no se
  -- confía en totales mandados por el cliente (se recalculan aquí).
  for v_item in select * from jsonb_array_elements(p_detalle) loop
    v_base  := round(coalesce((v_item->>'sueldo_base')::numeric, 0), 2);
    v_extras := round(coalesce((v_item->>'otras_percepciones')::numeric, 0), 2);
    v_ded   := round(coalesce((v_item->>'deducciones')::numeric, 0), 2);
    v_neto  := round(v_base + v_extras - v_ded, 2);
    v_tot_perc := v_tot_perc + v_base + v_extras;
    v_tot_ded  := v_tot_ded + v_ded;
    v_tot_neto := v_tot_neto + v_neto;
    v_conteo   := v_conteo + 1;
  end loop;

  -- Encabezado.
  insert into nominas (
    empresa_id, periodicidad, fecha_inicio, fecha_fin, dias,
    total_percepciones, total_deducciones, total_neto,
    empleados_pagados, estado, created_by
  ) values (
    v_empresa_id, p_periodicidad, p_fecha_inicio, p_fecha_fin, p_dias,
    v_tot_perc, v_tot_ded, v_tot_neto,
    v_conteo, 'pagada', auth.uid()
  ) returning id into v_nomina_id;

  -- Detalle (snapshot por empleado).
  for v_item in select * from jsonb_array_elements(p_detalle) loop
    v_base  := round(coalesce((v_item->>'sueldo_base')::numeric, 0), 2);
    v_extras := round(coalesce((v_item->>'otras_percepciones')::numeric, 0), 2);
    v_ded   := round(coalesce((v_item->>'deducciones')::numeric, 0), 2);
    v_neto  := round(v_base + v_extras - v_ded, 2);
    insert into nomina_detalle (
      nomina_id, empresa_id, empleado_id, nombre, puesto, salario_diario,
      sueldo_base, otras_percepciones, deducciones, neto, notas,
      isr_bruto, isr_retenido, subsidio, imss, otras_deducciones   -- OT-0065
    ) values (
      v_nomina_id, v_empresa_id,
      nullif(v_item->>'empleado_id', '')::uuid,
      v_item->>'nombre',
      v_item->>'puesto',
      round(coalesce((v_item->>'salario_diario')::numeric, 0), 2),
      v_base, v_extras, v_ded, v_neto,
      nullif(v_item->>'notas', ''),
      round(nullif(v_item->>'isr_bruto', '')::numeric, 2),
      round(nullif(v_item->>'isr_retenido', '')::numeric, 2),
      round(nullif(v_item->>'subsidio', '')::numeric, 2),
      round(nullif(v_item->>'imss', '')::numeric, 2),
      round(nullif(v_item->>'otras_deducciones', '')::numeric, 2)
    );
  end loop;

  return jsonb_build_object(
    'id', v_nomina_id,
    'empleados_pagados', v_conteo,
    'total_neto', v_tot_neto
  );
end;
$function$;

-- ------------------------------------------------------------
-- 5) Permisos de ejecución
-- ------------------------------------------------------------
revoke execute on function public.guardar_registro_patronal(text)  from public, anon;
revoke execute on function public.leer_registro_patronal()         from public, anon;
revoke execute on function public.marcar_timbrado_nomina(uuid, text, text, text, text) from public, anon;
grant  execute on function public.guardar_registro_patronal(text)  to authenticated;
grant  execute on function public.leer_registro_patronal()         to authenticated;
grant  execute on function public.marcar_timbrado_nomina(uuid, text, text, text, text) to authenticated;

commit;

-- ============================================================
--  Validación después de correr esto (solo lectura):
--   select column_name from information_schema.columns
--    where table_name = 'empleados' and column_name in
--      ('numero_empleado','cp_fiscal','regimen_fiscal','tipo_regimen_nomina','tipo_contrato','tipo_jornada',
--       'riesgo_puesto','entidad_federativa','sindicalizado','banco_sat');                       -- 10 filas
--   select column_name from information_schema.columns
--    where table_name = 'nomina_detalle' and column_name in
--      ('isr_bruto','isr_retenido','subsidio','imss','otras_deducciones','cfdi_estado','cfdi_uuid',
--       'cfdi_fiscalapi_id','cfdi_error','cfdi_timbrado_en','cfdi_timbrado_por');                -- 11 filas
--   select prosrc ~ 'isr_bruto' as guarda_desglose from pg_proc where proname = 'crear_nomina'; -- true
-- ============================================================
