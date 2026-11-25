-- ============================================================
--  CONTATECK · OT-0065 · REVERTIR los datos del CFDI de nómina
--  Quita las columnas y funciones nuevas y devuelve `crear_nomina` a la de OT-0038.
--  Ojo: borra los datos fiscales capturados de los empleados y los resultados de timbrado.
-- ============================================================
begin;

drop function if exists public.marcar_timbrado_nomina(uuid, text, text, text, text);
drop function if exists public.guardar_registro_patronal(text);
drop function if exists public.leer_registro_patronal();

alter table public.nomina_detalle
  drop column if exists cfdi_timbrado_por, drop column if exists cfdi_timbrado_en, drop column if exists cfdi_error,
  drop column if exists cfdi_fiscalapi_id, drop column if exists cfdi_uuid, drop column if exists cfdi_estado,
  drop column if exists otras_deducciones, drop column if exists imss, drop column if exists subsidio,
  drop column if exists isr_retenido, drop column if exists isr_bruto;

alter table public.empresas drop column if exists registro_patronal;

alter table public.empleados
  drop column if exists banco_sat, drop column if exists sindicalizado, drop column if exists entidad_federativa,
  drop column if exists riesgo_puesto, drop column if exists tipo_jornada, drop column if exists tipo_contrato,
  drop column if exists tipo_regimen_nomina, drop column if exists regimen_fiscal, drop column if exists cp_fiscal,
  drop column if exists numero_empleado;

-- crear_nomina como estaba en DEV (OT-0038): sin el desglose.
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
  select empresa_id into v_empresa_id from perfiles where id = auth.uid();
  if v_empresa_id is null then
    raise exception 'No se encontró tu perfil/empresa.';
  end if;
  if auth_rol() not in ('rh', 'admin', 'director') then
    raise exception 'No tienes permiso para procesar nómina.';
  end if;
  if p_detalle is null or jsonb_array_length(p_detalle) = 0 then
    raise exception 'La nómina no tiene empleados que pagar.';
  end if;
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
  insert into nominas (
    empresa_id, periodicidad, fecha_inicio, fecha_fin, dias,
    total_percepciones, total_deducciones, total_neto,
    empleados_pagados, estado, created_by
  ) values (
    v_empresa_id, p_periodicidad, p_fecha_inicio, p_fecha_fin, p_dias,
    v_tot_perc, v_tot_ded, v_tot_neto,
    v_conteo, 'pagada', auth.uid()
  ) returning id into v_nomina_id;
  for v_item in select * from jsonb_array_elements(p_detalle) loop
    v_base  := round(coalesce((v_item->>'sueldo_base')::numeric, 0), 2);
    v_extras := round(coalesce((v_item->>'otras_percepciones')::numeric, 0), 2);
    v_ded   := round(coalesce((v_item->>'deducciones')::numeric, 0), 2);
    v_neto  := round(v_base + v_extras - v_ded, 2);
    insert into nomina_detalle (
      nomina_id, empresa_id, empleado_id, nombre, puesto, salario_diario,
      sueldo_base, otras_percepciones, deducciones, neto, notas
    ) values (
      v_nomina_id, v_empresa_id,
      nullif(v_item->>'empleado_id', '')::uuid,
      v_item->>'nombre',
      v_item->>'puesto',
      round(coalesce((v_item->>'salario_diario')::numeric, 0), 2),
      v_base, v_extras, v_ded, v_neto,
      nullif(v_item->>'notas', '')
    );
  end loop;
  return jsonb_build_object('id', v_nomina_id, 'empleados_pagados', v_conteo, 'total_neto', v_tot_neto);
end;
$function$;

commit;
