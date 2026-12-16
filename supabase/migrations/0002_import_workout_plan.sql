-- HojeEuTreinei — RPC de importação de ficha em JSON
--
-- Recebe o payload já validado no front pelo schema Zod
-- (src/domain/plan-import.ts, formatVersion 1) e cria, numa transação
-- só: workout_plans + plan_versions v1 (source = 'import_json') +
-- plan_workouts + plan_workout_exercises + alternativas, registrando a
-- importação em import_batches e apontando current_version_id para a v1.
-- Se qualquer passo falhar, nada é gravado.
--
-- security invoker: roda com as permissões do usuário logado, então o
-- Row Level Security continua sendo a proteção real. Exercícios são
-- resolvidos por nome normalizado (lower + trim, igual à coluna
-- gerada name_normalized): prefere o exercício do próprio usuário,
-- depois o do sistema; se não existir nenhum, cria um exercício
-- personalizado do usuário.

-- Resolve (ou cria) o exercício de um nome vindo da importação.
create or replace function public.resolve_import_exercise(
  p_user_id uuid,
  p_name text,
  p_load_type text default 'external'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_name text := btrim(p_name);
  v_normalized text := lower(btrim(p_name));
  v_exercise_id uuid;
begin
  if v_name is null or v_name = '' then
    raise exception 'Nome de exercício vazio na importação.';
  end if;

  -- Prefere o exercício do usuário; senão, o do sistema (user_id nulo).
  select id into v_exercise_id
  from public.exercises
  where name_normalized = v_normalized
    and (user_id = p_user_id or user_id is null)
  order by user_id nulls last
  limit 1;
  if found then
    return v_exercise_id;
  end if;

  insert into public.exercises (user_id, name, load_type)
  values (
    p_user_id,
    v_name,
    case
      when p_load_type in (
        'external', 'bodyweight', 'bodyweight_plus', 'assisted', 'duration'
      ) then p_load_type
      else 'external'
    end
  )
  on conflict (user_id, name_normalized) where user_id is not null
    do nothing
  returning id into v_exercise_id;

  if v_exercise_id is null then
    -- Corrida com outra importação simultânea: relê o que foi criado.
    select id into v_exercise_id
    from public.exercises
    where name_normalized = v_normalized
      and (user_id = p_user_id or user_id is null)
    order by user_id nulls last
    limit 1;
  end if;

  return v_exercise_id;
end;
$$;

revoke all on function public.resolve_import_exercise(uuid, text, text)
  from public;
grant execute on function public.resolve_import_exercise(uuid, text, text)
  to authenticated;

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
  if v_user_id is null then
    raise exception 'Usuário não autenticado. Faça login para importar a ficha.';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload de importação inválido: esperado um objeto JSON.';
  end if;

  if coalesce((p_payload ->> 'formatVersion')::integer, 0) <> 1 then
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

  insert into public.plan_versions (
    user_id, plan_id, version_number, source, notes
  ) values (
    v_user_id,
    v_plan_id,
    1,
    'import_json',
    nullif(btrim(coalesce(p_payload ->> 'notes', '')), '')
  )
  returning id into v_version_id;

  update public.workout_plans
  set current_version_id = v_version_id
  where id = v_plan_id and user_id = v_user_id;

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
      v_user_id,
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
        v_user_id,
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
        v_user_id,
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
            v_user_id,
            v_prescription_id,
            public.resolve_import_exercise(
              v_user_id, v_alternative, 'external'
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

  update public.import_batches
  set status = 'completed', plan_version_id = v_version_id
  where id = v_batch_id and user_id = v_user_id;

  return v_plan_id;
end;
$$;

revoke all on function public.import_workout_plan(jsonb) from public;
grant execute on function public.import_workout_plan(jsonb)
  to authenticated;
