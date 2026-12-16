-- HojeEuTreinei — cadastro/edição manual de ficha
--
-- Nova RPC save_workout_plan(p_payload, p_plan_id): sem p_plan_id cria
-- uma ficha nova; com p_plan_id edita a ficha existente criando uma
-- NOVA versão (source = 'manual') e apontando current_version_id para
-- ela. Versões antigas e sessões já registradas (snapshots) não são
-- tocadas: editar a ficha nunca reescreve o histórico.
--
-- O payload é o mesmo contrato da importação JSON (formatVersion 1,
-- src/domain/plan-import.ts). A lógica de validar o payload e de
-- materializar uma versão (treinos + exercícios + alternativas) foi
-- extraída para funções internas compartilhadas, e import_workout_plan
-- foi redefinida usando as mesmas funções, sem mudar o comportamento:
-- continua criando ficha nova com v1 'import_json' e registrando o
-- import_batches.
--
-- security invoker em tudo: roda com as permissões do usuário logado,
-- então o Row Level Security continua sendo a proteção real.
-- Exercícios continuam resolvidos por nome via resolve_import_exercise
-- (prefere o do usuário, depois o do sistema, senão cria personalizado).
--
-- Ordem de publicação: aplicar esta migration ANTES de publicar o
-- front com as telas /fichas/nova e /fichas/:id/editar, pois elas
-- chamam save_workout_plan. O front antigo não é afetado.

-- Validações estruturais do payload, com mensagens em pt-BR.
-- (A validação fina de tipos/faixas acontece no front com Zod e nas
-- constraints das tabelas; aqui barramos o que geraria erro cru.)
create or replace function public.validate_plan_payload(p_payload jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload da ficha inválido: esperado um objeto JSON.';
  end if;

  if coalesce(p_payload ->> 'formatVersion', '') <> '1' then
    raise exception 'Versão de formato não suportada: use formatVersion 1.';
  end if;

  if coalesce(btrim(p_payload ->> 'name'), '') = '' then
    raise exception 'A ficha precisa de um nome.';
  end if;

  if jsonb_typeof(p_payload -> 'workouts') is distinct from 'array'
     or jsonb_array_length(p_payload -> 'workouts') = 0 then
    raise exception 'A ficha precisa de pelo menos um treino.';
  end if;

  -- Códigos de treino repetidos quebrariam a unicidade (versão, código);
  -- melhor avisar com clareza do que deixar o erro cru da constraint.
  if exists (
    select 1
    from jsonb_array_elements(p_payload -> 'workouts') as w
    group by upper(btrim(w ->> 'code'))
    having count(*) > 1
  ) then
    raise exception 'Há códigos de treino repetidos na ficha (ex.: dois treinos "A").';
  end if;
end;
$$;

revoke all on function public.validate_plan_payload(jsonb) from public;
grant execute on function public.validate_plan_payload(jsonb)
  to authenticated;

-- Materializa uma nova versão da ficha a partir do payload e aponta
-- current_version_id para ela. Pressupõe payload já validado e ficha
-- existente do próprio usuário. Trava a linha da ficha para duas
-- edições simultâneas não colidirem no version_number.
create or replace function public.create_plan_version_from_payload(
  p_user_id uuid,
  p_plan_id uuid,
  p_payload jsonb,
  p_source text
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_version_id uuid;
  v_version_number integer;
  v_workout jsonb;
  v_exercise jsonb;
  v_alternative text;
  v_workout_id uuid;
  v_prescription_id uuid;
  v_exercise_id uuid;
  v_workout_index integer;
  v_exercise_index integer;
  v_alternative_index integer;
begin
  perform 1
  from public.workout_plans
  where id = p_plan_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Ficha não encontrada.';
  end if;

  select coalesce(max(version_number), 0) + 1
  into v_version_number
  from public.plan_versions
  where plan_id = p_plan_id and user_id = p_user_id;

  insert into public.plan_versions (
    user_id, plan_id, version_number, source, notes
  ) values (
    p_user_id,
    p_plan_id,
    v_version_number,
    p_source,
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), '')
  )
  returning id into v_version_id;

  v_workout_index := 0;
  for v_workout in
    select value from jsonb_array_elements(p_payload -> 'workouts')
  loop
    if coalesce(btrim(v_workout ->> 'code'), '') = ''
       or coalesce(btrim(v_workout ->> 'name'), '') = '' then
      raise exception 'Todo treino precisa de código e nome.';
    end if;

    if jsonb_typeof(v_workout -> 'exercises') is distinct from 'array'
       or jsonb_array_length(v_workout -> 'exercises') = 0 then
      raise exception 'O treino "%" precisa de pelo menos um exercício.',
        btrim(v_workout ->> 'code');
    end if;

    insert into public.plan_workouts (
      user_id, plan_version_id, code, name, focus, position, notes
    ) values (
      p_user_id,
      v_version_id,
      btrim(v_workout ->> 'code'),
      btrim(v_workout ->> 'name'),
      nullif(btrim(coalesce(v_workout ->> 'focus', '')), ''),
      v_workout_index,
      nullif(btrim(coalesce(v_workout ->> 'notes', '')), '')
    )
    returning id into v_workout_id;

    v_exercise_index := 0;
    for v_exercise in
      select value from jsonb_array_elements(v_workout -> 'exercises')
    loop
      v_exercise_id := public.resolve_import_exercise(
        p_user_id,
        v_exercise ->> 'exercise',
        case
          when (v_exercise ->> 'durationSeconds') is not null
           and (v_exercise ->> 'repsMin') is null
          then 'duration'
          else 'external'
        end
      );

      insert into public.plan_workout_exercises (
        user_id, plan_workout_id, exercise_id, position, group_key,
        target_sets, target_reps_min, target_reps_max,
        target_duration_seconds, rest_seconds, target_rir, notes
      ) values (
        p_user_id,
        v_workout_id,
        v_exercise_id,
        v_exercise_index,
        nullif(btrim(coalesce(v_exercise ->> 'groupKey', '')), ''),
        (v_exercise ->> 'sets')::integer,
        (v_exercise ->> 'repsMin')::integer,
        (v_exercise ->> 'repsMax')::integer,
        (v_exercise ->> 'durationSeconds')::integer,
        (v_exercise ->> 'restSeconds')::integer,
        (v_exercise ->> 'targetRir')::numeric,
        nullif(btrim(coalesce(v_exercise ->> 'notes', '')), '')
      )
      returning id into v_prescription_id;

      if jsonb_typeof(v_exercise -> 'alternatives') = 'array' then
        v_alternative_index := 0;
        for v_alternative in
          select value #>> '{}'
          from jsonb_array_elements(v_exercise -> 'alternatives')
        loop
          insert into public.plan_workout_exercise_alternatives (
            user_id, plan_workout_exercise_id, exercise_id, position
          ) values (
            p_user_id,
            v_prescription_id,
            public.resolve_import_exercise(
              p_user_id, v_alternative, 'external'
            ),
            v_alternative_index
          )
          on conflict (plan_workout_exercise_id, exercise_id) do nothing;
          v_alternative_index := v_alternative_index + 1;
        end loop;
      end if;

      v_exercise_index := v_exercise_index + 1;
    end loop;

    v_workout_index := v_workout_index + 1;
  end loop;

  update public.workout_plans
  set current_version_id = v_version_id
  where id = p_plan_id and user_id = p_user_id;

  return v_version_id;
end;
$$;

revoke all on function public.create_plan_version_from_payload(
  uuid, uuid, jsonb, text
) from public;
grant execute on function public.create_plan_version_from_payload(
  uuid, uuid, jsonb, text
) to authenticated;

-- Importação JSON: mesmo comportamento da migration 0002, agora
-- reaproveitando as funções internas acima.
create or replace function public.import_workout_plan(p_payload jsonb)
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

  perform public.validate_plan_payload(p_payload);

  insert into public.import_batches (user_id, source, status, payload)
  values (v_user_id, 'import_json', 'pending', p_payload)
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
    v_user_id, v_plan_id, p_payload, 'import_json'
  );

  update public.import_batches
  set status = 'completed', plan_version_id = v_version_id
  where id = v_batch_id and user_id = v_user_id;

  return v_plan_id;
end;
$$;

revoke all on function public.import_workout_plan(jsonb) from public;
grant execute on function public.import_workout_plan(jsonb)
  to authenticated;

-- Cadastro/edição manual: p_plan_id nulo cria a ficha (v1 'manual');
-- com p_plan_id, atualiza nome/objetivo e cria a próxima versão
-- 'manual'. Sessões passadas são snapshots e não são alteradas.
create or replace function public.save_workout_plan(
  p_payload jsonb,
  p_plan_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_plan_id uuid := p_plan_id;
  v_status text;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado. Faça login para salvar a ficha.';
  end if;

  perform public.validate_plan_payload(p_payload);

  if v_plan_id is null then
    insert into public.workout_plans (user_id, name, goal, status)
    values (
      v_user_id,
      btrim(p_payload ->> 'name'),
      nullif(btrim(coalesce(p_payload ->> 'goal', '')), ''),
      'active'
    )
    returning id into v_plan_id;
  else
    select status into v_status
    from public.workout_plans
    where id = v_plan_id and user_id = v_user_id
    for update;
    if not found then
      raise exception 'Ficha não encontrada.';
    end if;
    if v_status = 'archived' then
      raise exception 'Ficha arquivada não pode ser editada.';
    end if;

    update public.workout_plans
    set name = btrim(p_payload ->> 'name'),
        goal = nullif(btrim(coalesce(p_payload ->> 'goal', '')), '')
    where id = v_plan_id and user_id = v_user_id;
  end if;

  perform public.create_plan_version_from_payload(
    v_user_id, v_plan_id, p_payload, 'manual'
  );

  return v_plan_id;
end;
$$;

revoke all on function public.save_workout_plan(jsonb, uuid) from public;
grant execute on function public.save_workout_plan(jsonb, uuid)
  to authenticated;
