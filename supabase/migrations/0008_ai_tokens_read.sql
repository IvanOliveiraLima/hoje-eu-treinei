-- HojeEuTreinei — integração com IA, Fase 1 (tokens + leitura)
--
-- Ver docs/AI_INTEGRATION.md. Esta migration cria:
--   * api_tokens: tokens pessoais do usuário para agentes de IA.
--     Só o hash SHA-256 fica no banco; o token em claro (het_...)
--     é mostrado uma única vez, na criação, pela RPC
--     create_api_token. Vários tokens por usuário (um por agente),
--     sem expiração por padrão, revogação manual.
--   * api_audit_log: uma linha por chamada do gateway (ferramenta,
--     escopo, status), sem payload e sem token. Retenção de 90 dias
--     com rotina semanal (pg_cron), no espírito da migration 0006.
--   * RPCs de gestão para o front (criar/listar/revogar token,
--     listar auditoria): security definer, exigem auth.uid() e só
--     mexem nos dados do próprio usuário. O front nunca lê
--     token_hash: não há grant de select nessa coluna e as RPCs de
--     listagem não a retornam.
--   * RPCs de leitura para o gateway (ai_*): security definer,
--     search_path vazio, execute revogado de public/anon/
--     authenticated — só a service_role (Edge Function ai-gateway)
--     chama. Cada uma recebe o HASH do token (o gateway calcula o
--     SHA-256; o token em claro nunca chega ao banco), valida
--     token ativo + escopo 'read', deriva o user_id do token
--     (nunca do cliente), aplica rate limit por token
--     (60/min, 1000/dia, contado no audit log), atualiza
--     last_used_at, grava a auditoria e devolve jsonb compacto.
--
-- Erros das RPCs de leitura têm prefixo estável para o gateway
-- mapear HTTP: HET_UNAUTHORIZED (401), HET_FORBIDDEN_SCOPE (403),
-- HET_RATE_LIMITED (429), HET_NOT_FOUND (404), HET_VALIDATION (400).
--
-- Auditoria de chamadas rejeitadas: quando uma RPC de leitura
-- levanta exceção, a transação inteira volta atrás — inclusive um
-- eventual insert de auditoria. Por isso o gateway, ao receber
-- HET_FORBIDDEN_SCOPE / HET_RATE_LIMITED / HET_NOT_FOUND /
-- HET_VALIDATION / HET_UNAUTHORIZED de token conhecido, chama
-- ai_record_rejected numa transação separada (best-effort) para a
-- tentativa ficar registrada. Token desconhecido não gera linha
-- (não há dono a quem atribuir).
--
-- Ordem de publicação: aplicar esta migration ANTES de publicar o
-- front com a seção "Integração com IA" e antes do deploy da Edge
-- Function ai-gateway. O front antigo não é afetado.

-- ---------------------------------------------------------------------
-- api_tokens
-- ---------------------------------------------------------------------

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- SHA-256 (hex) do token em claro. O token nunca é gravado.
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  -- Prefixo visível para identificar o token na tela (ex.: het_a1b2c3d4).
  token_prefix text not null check (char_length(token_prefix) between 4 and 32),
  scopes text[] not null default array['read']
    check (
      cardinality(scopes) >= 1
      and scopes <@ array['read', 'propose', 'write_logs']
    ),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  -- Opcional; nulo = sem expiração (padrão, decisão de 2026-12-18).
  expires_at timestamptz,
  revoked_at timestamptz,
  unique (id, user_id)
);

create index api_tokens_user_created_idx
  on public.api_tokens (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- api_audit_log
-- ---------------------------------------------------------------------

create table public.api_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_id uuid not null,
  tool text not null check (char_length(tool) between 1 and 80),
  scope text not null check (scope in ('read', 'propose', 'write_logs')),
  status text not null
    check (status in ('ok', 'error', 'denied', 'rate_limited')),
  created_at timestamptz not null default now(),
  foreign key (token_id, user_id)
    references public.api_tokens (id, user_id) on delete cascade
);

create index api_audit_log_token_created_idx
  on public.api_audit_log (token_id, created_at desc);
create index api_audit_log_user_created_idx
  on public.api_audit_log (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- RLS e privilégios
-- ---------------------------------------------------------------------
-- api_tokens: o front gerencia só pelas RPCs abaixo. Mesmo assim há
-- policy "só o dono" e grant de select por coluna SEM token_hash,
-- como defesa em profundidade: um select direto autenticado nunca
-- alcança o hash, e insert/update/delete direto não têm grant.
-- api_audit_log: o dono lê as próprias linhas (a tela usa a RPC
-- list_my_api_audit_log, mas a leitura direta também é segura:
-- não há payload nem token na tabela).

alter table public.api_tokens enable row level security;
alter table public.api_audit_log enable row level security;

create policy api_tokens_owner_select on public.api_tokens
  for select to authenticated
  using (user_id = auth.uid());

create policy api_audit_log_owner_select on public.api_audit_log
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.api_tokens from public, anon, authenticated;
revoke all on public.api_audit_log from public, anon, authenticated;

grant select (
  id, user_id, name, token_prefix, scopes,
  created_at, last_used_at, expires_at, revoked_at
) on public.api_tokens to authenticated;

grant select on public.api_audit_log to authenticated;

grant select, insert, update, delete
  on public.api_tokens, public.api_audit_log to service_role;

-- ---------------------------------------------------------------------
-- RPCs de gestão (front, usuário logado)
-- ---------------------------------------------------------------------

-- Cria um token e devolve o valor em claro UMA vez. A geração usa
-- pgcrypto (gen_random_bytes + digest), que no Supabase vive no
-- schema extensions e localmente pode viver em public — por isso o
-- search_path inclui os dois e todas as tabelas são qualificadas.
-- Fase 1: só o escopo 'read' pode ser concedido; propose/write_logs
-- entram nas fases 2/3 e até lá são recusados aqui, mesmo que o
-- check da coluna já os conheça.
create or replace function public.create_api_token(
  p_name text,
  p_scopes text[] default array['read']
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_scopes text[];
  v_token text;
  v_row public.api_tokens%rowtype;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para criar um token.';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'Dê um nome ao token (1 a 80 caracteres), ex.: o nome do agente.';
  end if;

  select coalesce(array_agg(distinct s), array[]::text[])
    into v_scopes
  from unnest(coalesce(p_scopes, array['read'])) as s;
  if cardinality(v_scopes) = 0 then
    v_scopes := array['read'];
  end if;
  if not (v_scopes <@ array['read', 'propose', 'write_logs']) then
    raise exception 'Escopo inválido. Escopos conhecidos: read, propose, write_logs.';
  end if;
  if v_scopes <> array['read'] then
    raise exception 'Nesta fase só o escopo de leitura (read) está disponível; propor ficha e registrar chegam nas próximas fases.';
  end if;

  -- het_ + 32 bytes aleatórios em base64url (43 caracteres).
  v_token := 'het_' || translate(
    encode(gen_random_bytes(32), 'base64'), '+/=', '-_'
  );

  insert into public.api_tokens (
    user_id, name, token_hash, token_prefix, scopes
  ) values (
    v_user_id,
    v_name,
    encode(digest(v_token, 'sha256'), 'hex'),
    left(v_token, 12),
    v_scopes
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token', v_token,
    'token_prefix', v_row.token_prefix,
    'scopes', to_jsonb(v_row.scopes),
    'created_at', v_row.created_at
  );
end;
$$;

comment on function public.create_api_token(text, text[]) is
  'Cria um token pessoal de integração com IA para o usuário logado e devolve o valor em claro uma única vez. Fase 1: só escopo read.';

revoke execute on function public.create_api_token(text, text[])
  from public, anon;
grant execute on function public.create_api_token(text, text[])
  to authenticated;

-- Lista os tokens do usuário, sem hash e sem o valor em claro.
create or replace function public.list_api_tokens()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para listar os tokens.';
  end if;

  select coalesce(jsonb_agg(item order by item_created_at desc), '[]'::jsonb)
    into v_result
  from (
    select
      t.created_at as item_created_at,
      jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'token_prefix', t.token_prefix,
        'scopes', to_jsonb(t.scopes),
        'created_at', t.created_at,
        'last_used_at', t.last_used_at,
        'expires_at', t.expires_at,
        'revoked_at', t.revoked_at
      ) as item
    from public.api_tokens t
    where t.user_id = v_user_id
  ) listed;

  return v_result;
end;
$$;

comment on function public.list_api_tokens() is
  'Lista os tokens de integração do usuário logado (sem hash, sem o valor em claro).';

revoke execute on function public.list_api_tokens() from public, anon;
grant execute on function public.list_api_tokens() to authenticated;

-- Revoga um token do usuário (idempotente: revogar de novo devolve
-- a revogação original). O gateway valida a cada chamada, então a
-- revogação vale já na próxima requisição do agente.
create or replace function public.revoke_api_token(p_token_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.api_tokens%rowtype;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para revogar um token.';
  end if;

  update public.api_tokens
  set revoked_at = coalesce(revoked_at, now())
  where id = p_token_id and user_id = v_user_id
  returning * into v_row;

  if not found then
    raise exception 'Token não encontrado.';
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'token_prefix', v_row.token_prefix,
    'revoked_at', v_row.revoked_at
  );
end;
$$;

comment on function public.revoke_api_token(uuid) is
  'Revoga um token de integração do usuário logado, com efeito imediato no gateway.';

revoke execute on function public.revoke_api_token(uuid) from public, anon;
grant execute on function public.revoke_api_token(uuid) to authenticated;

-- Últimas chamadas dos agentes do usuário (auditoria visível).
create or replace function public.list_my_api_audit_log(
  p_limit int default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para ver as chamadas do agente.';
  end if;

  select coalesce(jsonb_agg(item order by item_created_at desc), '[]'::jsonb)
    into v_result
  from (
    select
      a.created_at as item_created_at,
      jsonb_build_object(
        'id', a.id,
        'token_name', t.name,
        'token_prefix', t.token_prefix,
        'tool', a.tool,
        'scope', a.scope,
        'status', a.status,
        'created_at', a.created_at
      ) as item
    from public.api_audit_log a
    join public.api_tokens t
      on t.id = a.token_id and t.user_id = a.user_id
    where a.user_id = v_user_id
    order by a.created_at desc
    limit v_limit
  ) listed;

  return v_result;
end;
$$;

comment on function public.list_my_api_audit_log(int) is
  'Últimas chamadas dos agentes do usuário logado (ferramenta, escopo, status, quando), sem payload.';

revoke execute on function public.list_my_api_audit_log(int)
  from public, anon;
grant execute on function public.list_my_api_audit_log(int)
  to authenticated;

-- ---------------------------------------------------------------------
-- Autorização do gateway (uso interno das RPCs ai_*)
-- ---------------------------------------------------------------------
-- Valida o hash, o estado do token e o escopo; aplica o rate limit
-- contado no audit log; atualiza last_used_at; grava a auditoria
-- 'ok' e devolve a linha do token (de onde sai o user_id forçado).
-- O advisory lock por token serializa chamadas concorrentes do
-- mesmo token para o rate limit não ser furado em paralelo.

create or replace function public.ai_authorize_read(
  p_token_hash text,
  p_tool text
)
returns public.api_tokens
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_last_minute int;
  v_last_day int;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'HET_UNAUTHORIZED: token inválido.';
  end if;

  select * into v_token
  from public.api_tokens
  where token_hash = p_token_hash;

  if not found then
    raise exception 'HET_UNAUTHORIZED: token inválido.';
  end if;
  if v_token.revoked_at is not null then
    raise exception 'HET_UNAUTHORIZED: token revogado.';
  end if;
  if v_token.expires_at is not null and v_token.expires_at <= now() then
    raise exception 'HET_UNAUTHORIZED: token expirado.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_token.id::text)
  );

  select
    count(*) filter (where created_at > now() - interval '1 minute'),
    count(*) filter (where created_at > now() - interval '1 day')
    into v_last_minute, v_last_day
  from public.api_audit_log
  where token_id = v_token.id
    and created_at > now() - interval '1 day';

  if v_last_minute >= 60 or v_last_day >= 1000 then
    raise exception 'HET_RATE_LIMITED: limite de chamadas do token atingido (60/min, 1000/dia). Tente de novo em instantes.';
  end if;

  if not ('read' = any (v_token.scopes)) then
    raise exception 'HET_FORBIDDEN_SCOPE: este token não tem o escopo de leitura (read).';
  end if;

  update public.api_tokens
  set last_used_at = now()
  where id = v_token.id;

  insert into public.api_audit_log (user_id, token_id, tool, scope, status)
  values (v_token.user_id, v_token.id, left(p_tool, 80), 'read', 'ok');

  return v_token;
end;
$$;

comment on function public.ai_authorize_read(text, text) is
  'Uso interno do gateway: valida hash/estado/escopo read, aplica rate limit por token, atualiza last_used_at e audita. Só service_role.';

revoke execute on function public.ai_authorize_read(text, text)
  from public, anon, authenticated;
grant execute on function public.ai_authorize_read(text, text)
  to service_role;

-- Registra uma chamada rejeitada (transação separada do gateway,
-- porque a exceção da RPC de leitura desfaz a auditoria dela).
-- Token desconhecido não gera linha. Para um token conhecido em
-- flood de rejeições, no máximo 5 linhas rejeitadas por minuto —
-- a auditoria não vira vetor de enchimento do banco.
create or replace function public.ai_record_rejected(
  p_token_hash text,
  p_tool text,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_recent_rejected int;
begin
  if p_status not in ('denied', 'error', 'rate_limited') then
    raise exception 'HET_VALIDATION: status de auditoria inválido.';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  select * into v_token
  from public.api_tokens
  where token_hash = p_token_hash;
  if not found then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_token.id::text)
  );

  select count(*) into v_recent_rejected
  from public.api_audit_log
  where token_id = v_token.id
    and status <> 'ok'
    and created_at > now() - interval '1 minute';
  if v_recent_rejected >= 5 then
    return false;
  end if;

  insert into public.api_audit_log (user_id, token_id, tool, scope, status)
  values (v_token.user_id, v_token.id, left(p_tool, 80), 'read', p_status);
  return true;
end;
$$;

comment on function public.ai_record_rejected(text, text, text) is
  'Uso interno do gateway: audita chamada rejeitada de token conhecido (denied/error/rate_limited), com teto por minuto. Só service_role.';

revoke execute on function public.ai_record_rejected(text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_record_rejected(text, text, text)
  to service_role;

-- ---------------------------------------------------------------------
-- RPCs de leitura do gateway (escopo read)
-- ---------------------------------------------------------------------

-- get_profile_summary: o "quem é" em uma chamada.
create or replace function public.ai_profile_summary(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'get_profile_summary');

  select jsonb_build_object(
    'display_name', p.display_name,
    'timezone', p.timezone,
    'active_plan', (
      select jsonb_build_object(
        'id', wp.id,
        'name', wp.name,
        'goal', wp.goal,
        'current_version', pv.version_number,
        'workouts', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'code', pw.code, 'name', pw.name, 'focus', pw.focus
            ) order by pw.position
          )
          from public.plan_workouts pw
          where pw.plan_version_id = wp.current_version_id
            and pw.user_id = v_token.user_id
        ), '[]'::jsonb)
      )
      from public.workout_plans wp
      left join public.plan_versions pv on pv.id = wp.current_version_id
      where wp.user_id = v_token.user_id and wp.status = 'active'
      order by wp.updated_at desc
      limit 1
    ),
    'last_completed_session', (
      select jsonb_build_object(
        'id', ws.id,
        'date', to_char(ws.local_date, 'YYYY-MM-DD'),
        'workout_code', ws.workout_code,
        'workout_name', ws.workout_name
      )
      from public.workout_sessions ws
      where ws.user_id = v_token.user_id and ws.status = 'completed'
      order by ws.local_date desc, ws.started_at desc
      limit 1
    ),
    'current_weight', (
      select jsonb_build_object(
        'value_kg', bm.value,
        'date', to_char(bm.local_date, 'YYYY-MM-DD')
      )
      from public.body_measurements bm
      where bm.user_id = v_token.user_id
        and bm.measurement_type = 'weight'
      order by bm.local_date desc, bm.measured_at desc
      limit 1
    ),
    'completed_sessions_total', (
      select count(*) from public.workout_sessions ws
      where ws.user_id = v_token.user_id and ws.status = 'completed'
    ),
    'activities_total', (
      select count(*) from public.activity_logs al
      where al.user_id = v_token.user_id
    )
  )
  into v_result
  from public.profiles p
  where p.id = v_token.user_id;

  return coalesce(v_result, jsonb_build_object(
    'display_name', null,
    'timezone', 'America/Fortaleza',
    'active_plan', null,
    'last_completed_session', null,
    'current_weight', null,
    'completed_sessions_total', 0,
    'activities_total', 0
  ));
end;
$$;

revoke execute on function public.ai_profile_summary(text)
  from public, anon, authenticated;
grant execute on function public.ai_profile_summary(text) to service_role;

-- list_plans: fichas com versão atual e divisões (sem prescrição).
create or replace function public.ai_list_plans(
  p_token_hash text,
  p_status text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'list_plans');

  if p_status is not null and p_status not in ('active', 'archived') then
    raise exception 'HET_VALIDATION: status deve ser active ou archived.';
  end if;

  select jsonb_build_object(
    'items', coalesce(jsonb_agg(item order by item_status, item_updated_at desc), '[]'::jsonb)
  )
  into v_result
  from (
    select
      wp.status as item_status,
      wp.updated_at as item_updated_at,
      jsonb_build_object(
        'id', wp.id,
        'name', wp.name,
        'goal', wp.goal,
        'status', wp.status,
        'current_version', pv.version_number,
        'updated_at', wp.updated_at,
        'workouts', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'code', pw.code,
              'name', pw.name,
              'focus', pw.focus,
              'exercise_count', (
                select count(*)
                from public.plan_workout_exercises pwe
                where pwe.plan_workout_id = pw.id
                  and pwe.user_id = v_token.user_id
              )
            ) order by pw.position
          )
          from public.plan_workouts pw
          where pw.plan_version_id = wp.current_version_id
            and pw.user_id = v_token.user_id
        ), '[]'::jsonb)
      ) as item
    from public.workout_plans wp
    left join public.plan_versions pv on pv.id = wp.current_version_id
    where wp.user_id = v_token.user_id
      and (p_status is null or wp.status = p_status)
  ) listed;

  return v_result;
end;
$$;

revoke execute on function public.ai_list_plans(text, text)
  from public, anon, authenticated;
grant execute on function public.ai_list_plans(text, text) to service_role;

-- get_plan: uma ficha na versão atual, com prescrições e alternativas.
create or replace function public.ai_get_plan(
  p_token_hash text,
  p_plan_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'get_plan');

  select jsonb_build_object(
    'id', wp.id,
    'name', wp.name,
    'goal', wp.goal,
    'status', wp.status,
    'current_version', pv.version_number,
    'version_notes', pv.notes,
    'workouts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'code', pw.code,
          'name', pw.name,
          'focus', pw.focus,
          'notes', pw.notes,
          'exercises', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'exercise', e.name,
                'exercise_id', e.id,
                'alternatives', coalesce((
                  select jsonb_agg(ea.name order by alt.position)
                  from public.plan_workout_exercise_alternatives alt
                  join public.exercises ea on ea.id = alt.exercise_id
                  where alt.plan_workout_exercise_id = pwe.id
                    and alt.user_id = v_token.user_id
                ), '[]'::jsonb),
                'group_key', pwe.group_key,
                'sets', pwe.target_sets,
                'reps_min', pwe.target_reps_min,
                'reps_max', pwe.target_reps_max,
                'duration_seconds', pwe.target_duration_seconds,
                'rest_seconds', pwe.rest_seconds,
                'target_rir', pwe.target_rir,
                'notes', pwe.notes
              ) order by pwe.position
            )
            from public.plan_workout_exercises pwe
            join public.exercises e on e.id = pwe.exercise_id
            where pwe.plan_workout_id = pw.id
              and pwe.user_id = v_token.user_id
          ), '[]'::jsonb)
        ) order by pw.position
      )
      from public.plan_workouts pw
      where pw.plan_version_id = wp.current_version_id
        and pw.user_id = v_token.user_id
    ), '[]'::jsonb)
  )
  into v_result
  from public.workout_plans wp
  left join public.plan_versions pv on pv.id = wp.current_version_id
  where wp.id = p_plan_id and wp.user_id = v_token.user_id;

  if v_result is null then
    raise exception 'HET_NOT_FOUND: ficha não encontrada.';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.ai_get_plan(text, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_get_plan(text, uuid) to service_role;

-- list_sessions: resumo por sessão (sem séries), filtros e paginação.
-- Status padrão: completed. Use p_status = 'all' para todos.
create or replace function public.ai_list_sessions(
  p_token_hash text,
  p_from date default null,
  p_to date default null,
  p_status text default 'completed',
  p_limit int default 20,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'list_sessions');

  if p_status is not null
     and p_status not in ('completed', 'in_progress', 'cancelled', 'all') then
    raise exception 'HET_VALIDATION: status deve ser completed, in_progress, cancelled ou all.';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'HET_VALIDATION: a data inicial é maior que a data final.';
  end if;

  with filtered as (
    select ws.*
    from public.workout_sessions ws
    where ws.user_id = v_token.user_id
      and (p_from is null or ws.local_date >= p_from)
      and (p_to is null or ws.local_date <= p_to)
      and (
        p_status is null or p_status = 'all' or ws.status = p_status
      )
  ),
  page as (
    select * from filtered
    order by local_date desc, started_at desc
    limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(item order by item_date desc, item_started desc)
      from (
        select
          pg.local_date as item_date,
          pg.started_at as item_started,
          jsonb_build_object(
            'id', pg.id,
            'date', to_char(pg.local_date, 'YYYY-MM-DD'),
            'workout_code', pg.workout_code,
            'workout_name', pg.workout_name,
            'status', pg.status,
            'duration_minutes', case
              when pg.finished_at is not null then
                round(extract(epoch from (pg.finished_at - pg.started_at)) / 60)::int
            end,
            'perceived_effort', pg.perceived_effort,
            'exercises_done', (
              select count(*) from public.session_exercises se
              where se.session_id = pg.id
                and se.user_id = v_token.user_id
                and se.status = 'done'
            ),
            'exercises_total', (
              select count(*) from public.session_exercises se
              where se.session_id = pg.id
                and se.user_id = v_token.user_id
            ),
            'sets_completed', (
              select count(*)
              from public.session_sets ss
              join public.session_exercises se
                on se.id = ss.session_exercise_id
               and se.user_id = ss.user_id
              where se.session_id = pg.id
                and ss.user_id = v_token.user_id
                and ss.is_completed
                and ss.set_type = 'working'
            ),
            'volume_kg', (
              select round(coalesce(sum(ss.load_kg * ss.reps), 0), 2)
              from public.session_sets ss
              join public.session_exercises se
                on se.id = ss.session_exercise_id
               and se.user_id = ss.user_id
              where se.session_id = pg.id
                and ss.user_id = v_token.user_id
                and ss.is_completed
                and ss.set_type = 'working'
                and ss.load_kg is not null
                and ss.reps is not null
            ),
            'notes', pg.notes
          ) as item
        from page pg
      ) items
    ), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'limit', v_limit,
    'offset', v_offset
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.ai_list_sessions(text, date, date, text, int, int)
  from public, anon, authenticated;
grant execute on function public.ai_list_sessions(text, date, date, text, int, int)
  to service_role;

-- get_session: uma sessão com exercícios e séries.
create or replace function public.ai_get_session(
  p_token_hash text,
  p_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'get_session');

  select jsonb_build_object(
    'id', ws.id,
    'date', to_char(ws.local_date, 'YYYY-MM-DD'),
    'timezone', ws.timezone,
    'workout_code', ws.workout_code,
    'workout_name', ws.workout_name,
    'status', ws.status,
    'started_at', ws.started_at,
    'finished_at', ws.finished_at,
    'duration_minutes', case
      when ws.finished_at is not null then
        round(extract(epoch from (ws.finished_at - ws.started_at)) / 60)::int
    end,
    'perceived_effort', ws.perceived_effort,
    'notes', ws.notes,
    'exercises', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'exercise', se.exercise_name,
          'exercise_id', se.exercise_id,
          'status', se.status,
          'group_key', se.group_key,
          'target', jsonb_build_object(
            'sets', se.target_sets,
            'reps_min', se.target_reps_min,
            'reps_max', se.target_reps_max,
            'duration_seconds', se.target_duration_seconds,
            'rest_seconds', se.rest_seconds,
            'target_rir', se.target_rir
          ),
          'notes', se.notes,
          'sets', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'set_number', ss.set_number,
                'set_type', ss.set_type,
                'side', ss.side,
                'load_kg', ss.load_kg,
                'reps', ss.reps,
                'rir', ss.rir,
                'duration_seconds', ss.duration_seconds,
                'is_completed', ss.is_completed,
                'notes', ss.notes
              ) order by ss.set_number, ss.side, ss.set_type
            )
            from public.session_sets ss
            where ss.session_exercise_id = se.id
              and ss.user_id = v_token.user_id
          ), '[]'::jsonb)
        ) order by se.position
      )
      from public.session_exercises se
      where se.session_id = ws.id and se.user_id = v_token.user_id
    ), '[]'::jsonb)
  )
  into v_result
  from public.workout_sessions ws
  where ws.id = p_session_id and ws.user_id = v_token.user_id;

  if v_result is null then
    raise exception 'HET_NOT_FOUND: sessão não encontrada.';
  end if;
  return v_result;
end;
$$;

revoke execute on function public.ai_get_session(text, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_get_session(text, uuid) to service_role;

-- exercise_evolution: pontos recentes por sessão concluída e recordes
-- de todo o histórico. Aceita nome (busca normalizada, exercício do
-- usuário antes do sistema) ou id. Só séries working concluídas de
-- sessões concluídas, como na tela Evolução.
create or replace function public.ai_exercise_evolution(
  p_token_hash text,
  p_exercise text default null,
  p_exercise_id uuid default null,
  p_limit int default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_exercise_id uuid;
  v_exercise_name text;
  v_normalized text := lower(btrim(coalesce(p_exercise, '')));
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'exercise_evolution');

  if p_exercise_id is not null then
    select e.id, e.name into v_exercise_id, v_exercise_name
    from public.exercises e
    where e.id = p_exercise_id
      and (e.user_id = v_token.user_id or e.user_id is null);
    if not found then
      raise exception 'HET_NOT_FOUND: exercício não encontrado.';
    end if;
  elsif v_normalized <> '' then
    select e.id, e.name into v_exercise_id, v_exercise_name
    from public.exercises e
    where e.name_normalized = v_normalized
      and (e.user_id = v_token.user_id or e.user_id is null)
    order by e.user_id nulls last
    limit 1;
    if not found then
      -- Exercício só no snapshot (catálogo apagado/renomeado):
      -- ainda dá para evoluir pelo nome registrado nas sessões.
      select se.exercise_name into v_exercise_name
      from public.session_exercises se
      where se.user_id = v_token.user_id
        and lower(btrim(se.exercise_name)) = v_normalized
      order by se.created_at desc
      limit 1;
      if not found then
        raise exception 'HET_NOT_FOUND: exercício não encontrado.';
      end if;
    end if;
  else
    raise exception 'HET_VALIDATION: informe o nome ou o id do exercício.';
  end if;

  with sets as (
    select
      ws.id as session_id,
      ws.local_date,
      ws.started_at,
      ss.load_kg,
      ss.reps,
      ss.duration_seconds
    from public.session_sets ss
    join public.session_exercises se
      on se.id = ss.session_exercise_id and se.user_id = ss.user_id
    join public.workout_sessions ws
      on ws.id = se.session_id and ws.user_id = se.user_id
    where ss.user_id = v_token.user_id
      and ws.status = 'completed'
      and ss.is_completed
      and ss.set_type = 'working'
      and (
        (v_exercise_id is not null and se.exercise_id = v_exercise_id)
        or (
          v_exercise_id is null
          and lower(btrim(se.exercise_name)) = v_normalized
        )
      )
  ),
  points as (
    select
      session_id,
      local_date,
      started_at,
      count(*) as sets_completed,
      max(load_kg) as max_load_kg,
      round(coalesce(sum(load_kg * reps), 0), 2) as volume_kg,
      round(max(load_kg * (1 + reps / 30.0)), 2) as estimated_1rm_kg,
      sum(reps) as total_reps,
      max(reps) as max_reps,
      sum(duration_seconds) as total_duration_seconds,
      max(duration_seconds) as max_duration_seconds
    from sets
    group by session_id, local_date, started_at
  ),
  recent as (
    select * from points
    order by local_date desc, started_at desc
    limit v_limit
  )
  select jsonb_build_object(
    'exercise', v_exercise_name,
    'exercise_id', v_exercise_id,
    'sessions_total', (select count(*) from points),
    'points', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'date', to_char(r.local_date, 'YYYY-MM-DD'),
          'session_id', r.session_id,
          'sets_completed', r.sets_completed,
          'max_load_kg', r.max_load_kg,
          'volume_kg', r.volume_kg,
          'estimated_1rm_kg', r.estimated_1rm_kg,
          'total_reps', r.total_reps,
          'max_reps', r.max_reps,
          'total_duration_seconds', r.total_duration_seconds,
          'max_duration_seconds', r.max_duration_seconds
        ) order by r.local_date, r.started_at
      )
      from recent r
    ), '[]'::jsonb),
    'records', jsonb_build_object(
      'max_load_kg', (select max(max_load_kg) from points),
      'best_volume_kg', (select max(volume_kg) from points),
      'best_estimated_1rm_kg', (select max(estimated_1rm_kg) from points),
      'most_reps_in_set', (select max(max_reps) from points),
      'longest_duration_seconds', (select max(max_duration_seconds) from points)
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.ai_exercise_evolution(text, text, uuid, int)
  from public, anon, authenticated;
grant execute on function public.ai_exercise_evolution(text, text, uuid, int)
  to service_role;

-- list_measurements: medidas por tipo/período, mais recentes primeiro.
create or replace function public.ai_list_measurements(
  p_token_hash text,
  p_type text default null,
  p_from date default null,
  p_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'list_measurements');

  if p_type is not null and p_type not in (
    'weight', 'body_fat', 'arm', 'arm_right', 'arm_left', 'chest',
    'waist', 'hip', 'thigh', 'thigh_right', 'thigh_left',
    'calf', 'calf_right', 'calf_left', 'neck'
  ) then
    raise exception 'HET_VALIDATION: tipo de medida desconhecido.';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'HET_VALIDATION: a data inicial é maior que a data final.';
  end if;

  with filtered as (
    select bm.*
    from public.body_measurements bm
    where bm.user_id = v_token.user_id
      and (p_type is null or bm.measurement_type = p_type)
      and (p_from is null or bm.local_date >= p_from)
      and (p_to is null or bm.local_date <= p_to)
  ),
  page as (
    select * from filtered
    order by local_date desc, measured_at desc
    limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'date', to_char(pg.local_date, 'YYYY-MM-DD'),
          'type', pg.measurement_type,
          'value', pg.value,
          'unit', pg.unit,
          'notes', pg.notes
        ) order by pg.local_date desc, pg.measured_at desc
      )
      from page pg
    ), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'limit', v_limit,
    'offset', v_offset
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.ai_list_measurements(text, text, date, date, int, int)
  from public, anon, authenticated;
grant execute on function public.ai_list_measurements(text, text, date, date, int, int)
  to service_role;

-- list_activities: atividades avulsas por período.
create or replace function public.ai_list_activities(
  p_token_hash text,
  p_from date default null,
  p_to date default null,
  p_limit int default 20,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'list_activities');

  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'HET_VALIDATION: a data inicial é maior que a data final.';
  end if;

  with filtered as (
    select al.*
    from public.activity_logs al
    where al.user_id = v_token.user_id
      and (p_from is null or al.local_date >= p_from)
      and (p_to is null or al.local_date <= p_to)
  ),
  page as (
    select * from filtered
    order by local_date desc, created_at desc
    limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pg.id,
          'date', to_char(pg.local_date, 'YYYY-MM-DD'),
          'type', pg.activity_type,
          'duration_seconds', pg.duration_seconds,
          'distance_meters', pg.distance_meters,
          'intensity', pg.intensity,
          'notes', pg.notes
        ) order by pg.local_date desc, pg.created_at desc
      )
      from page pg
    ), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'limit', v_limit,
    'offset', v_offset
  )
  into v_result;

  return v_result;
end;
$$;

revoke execute on function public.ai_list_activities(text, date, date, int, int)
  from public, anon, authenticated;
grant execute on function public.ai_list_activities(text, date, date, int, int)
  to service_role;

-- Agregado de uma semana (segunda a domingo) para o weekly_summary.
create or replace function public.ai_week_aggregate(
  p_user_id uuid,
  p_week_start date
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'week_start', to_char(p_week_start, 'YYYY-MM-DD'),
    'week_end', to_char(p_week_start + 6, 'YYYY-MM-DD'),
    'sessions_completed', (
      select count(*) from public.workout_sessions ws
      where ws.user_id = p_user_id
        and ws.status = 'completed'
        and ws.local_date between p_week_start and p_week_start + 6
    ),
    'workouts_done', coalesce((
      select jsonb_agg(distinct ws.workout_code)
      from public.workout_sessions ws
      where ws.user_id = p_user_id
        and ws.status = 'completed'
        and ws.workout_code is not null
        and ws.local_date between p_week_start and p_week_start + 6
    ), '[]'::jsonb),
    'sets_completed', (
      select count(*)
      from public.session_sets ss
      join public.session_exercises se
        on se.id = ss.session_exercise_id and se.user_id = ss.user_id
      join public.workout_sessions ws
        on ws.id = se.session_id and ws.user_id = se.user_id
      where ss.user_id = p_user_id
        and ws.status = 'completed'
        and ss.is_completed
        and ss.set_type = 'working'
        and ws.local_date between p_week_start and p_week_start + 6
    ),
    'volume_kg', (
      select round(coalesce(sum(ss.load_kg * ss.reps), 0), 2)
      from public.session_sets ss
      join public.session_exercises se
        on se.id = ss.session_exercise_id and se.user_id = ss.user_id
      join public.workout_sessions ws
        on ws.id = se.session_id and ws.user_id = se.user_id
      where ss.user_id = p_user_id
        and ws.status = 'completed'
        and ss.is_completed
        and ss.set_type = 'working'
        and ss.load_kg is not null
        and ss.reps is not null
        and ws.local_date between p_week_start and p_week_start + 6
    ),
    'activities', (
      select count(*) from public.activity_logs al
      where al.user_id = p_user_id
        and al.local_date between p_week_start and p_week_start + 6
    ),
    'activity_duration_seconds', (
      select coalesce(sum(al.duration_seconds), 0)
      from public.activity_logs al
      where al.user_id = p_user_id
        and al.local_date between p_week_start and p_week_start + 6
    ),
    'latest_weight_kg', (
      select bm.value
      from public.body_measurements bm
      where bm.user_id = p_user_id
        and bm.measurement_type = 'weight'
        and bm.local_date <= p_week_start + 6
      order by bm.local_date desc, bm.measured_at desc
      limit 1
    )
  );
$$;

revoke execute on function public.ai_week_aggregate(uuid, date)
  from public, anon, authenticated;
grant execute on function public.ai_week_aggregate(uuid, date)
  to service_role;

-- weekly_summary: semana atual (ou a de p_week_start) vs. anterior.
-- A semana começa na segunda, no timezone do perfil.
create or replace function public.ai_weekly_summary(
  p_token_hash text,
  p_week_start date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_timezone text;
  v_week_start date;
  v_current jsonb;
  v_previous jsonb;
begin
  v_token := public.ai_authorize_read(p_token_hash, 'weekly_summary');

  select coalesce(p.timezone, 'America/Fortaleza')
    into v_timezone
  from public.profiles p
  where p.id = v_token.user_id;
  v_timezone := coalesce(v_timezone, 'America/Fortaleza');

  v_week_start := date_trunc(
    'week',
    coalesce(p_week_start, (now() at time zone v_timezone)::date)
  )::date;

  v_current := public.ai_week_aggregate(v_token.user_id, v_week_start);
  v_previous := public.ai_week_aggregate(v_token.user_id, v_week_start - 7);

  return jsonb_build_object(
    'timezone', v_timezone,
    'current_week', v_current,
    'previous_week', v_previous,
    'weight_change_kg', case
      when v_current ->> 'latest_weight_kg' is not null
       and v_previous ->> 'latest_weight_kg' is not null
      then round(
        (v_current ->> 'latest_weight_kg')::numeric
        - (v_previous ->> 'latest_weight_kg')::numeric, 2
      )
    end
  );
end;
$$;

revoke execute on function public.ai_weekly_summary(text, date)
  from public, anon, authenticated;
grant execute on function public.ai_weekly_summary(text, date)
  to service_role;

-- ---------------------------------------------------------------------
-- Retenção da auditoria: 90 dias, rotina semanal
-- ---------------------------------------------------------------------

create or replace function public.cleanup_api_audit_log(
  p_older_than_days int default 90
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted int;
begin
  if p_older_than_days is null or p_older_than_days < 1 then
    raise exception 'p_older_than_days precisa ser maior ou igual a 1.';
  end if;

  delete from public.api_audit_log
  where created_at < now() - make_interval(days => p_older_than_days);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.cleanup_api_audit_log(int) is
  'Apaga linhas de auditoria da integração com IA mais antigas que p_older_than_days (padrão 90). Só rotina semanal/administração.';

revoke execute on function public.cleanup_api_audit_log(int)
  from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'cleanup-api-audit-log'
  ) then
    perform cron.unschedule('cleanup-api-audit-log');
  end if;
end;
$$;

-- Domingo 04:30 UTC (01:30 em Fortaleza), depois da limpeza das
-- sessões canceladas (04:00 UTC, migration 0006).
select cron.schedule(
  'cleanup-api-audit-log',
  '30 4 * * 0',
  $$select public.cleanup_api_audit_log(90)$$
);
