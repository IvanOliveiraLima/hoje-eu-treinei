-- Importação em Markdown: a RPC de importação passa a aceitar a origem
-- (p_source) para registrar 'import_markdown' na versão e no lote, em
-- vez de gravar tudo como 'import_json'. As constraints de source já
-- aceitavam 'import_markdown' desde a migration 0001; o payload é o
-- mesmo formatVersion 1 (o front converte o Markdown antes).
--
-- A função antiga import_workout_plan(jsonb) é removida e recriada com
-- p_source default 'import_json', para não deixar duas sobrecargas
-- ambíguas para o PostgREST. Chamadas antigas só com p_payload seguem
-- funcionando e registrando 'import_json'.

drop function if exists public.import_workout_plan(jsonb);

create function public.import_workout_plan(
  p_payload jsonb,
  p_source text default 'import_json'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_plan_id uuid;
  v_version_id uuid;
  v_batch_id uuid;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado. Faça login para importar a ficha.';
  end if;

  if p_source not in ('import_json', 'import_markdown') then
    raise exception 'Origem de importação inválida: %.', p_source;
  end if;

  perform public.validate_plan_payload(p_payload);

  insert into public.import_batches (user_id, source, status, payload)
  values (v_user_id, p_source, 'pending', p_payload)
  returning id into v_batch_id;

  insert into public.workout_plans (user_id, name, goal, status)
  values (
    v_user_id,
    btrim(p_payload ->> 'name'),
    nullif(btrim(coalesce(p_payload ->> 'goal', '')), ''),
    'active'
  )
  returning id into v_plan_id;

  v_version_id := public.create_plan_version_from_payload(
    v_user_id, v_plan_id, p_payload, p_source
  );

  update public.import_batches
  set status = 'completed', plan_version_id = v_version_id
  where id = v_batch_id and user_id = v_user_id;

  return v_plan_id;
end;
$$;

revoke all on function public.import_workout_plan(jsonb, text) from public;
grant execute on function public.import_workout_plan(jsonb, text)
  to authenticated;
