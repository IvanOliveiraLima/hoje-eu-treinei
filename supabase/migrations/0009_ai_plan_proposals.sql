-- HojeEuTreinei — integração com IA, Fase 2 (propostas de ficha)
--
-- Ver docs/AI_INTEGRATION.md. Esta migration cria:
--   * plan_proposals: rascunho de ficha (nova ou nova versão de uma
--     ficha alvo) criado por um agente com escopo 'propose'. O agente
--     nunca altera a ficha direto: a proposta nasce 'pending' e só
--     vira ficha/versão quando o usuário aprova no app
--     (approve_plan_proposal, transacional). Recusar não toca em nada.
--   * Escopo 'propose' liberado em create_api_token. Decisão: propor
--     exige contexto, então 'propose' sempre vem acompanhado de
--     'read' (a RPC normaliza: pedir propose concede read+propose).
--     'write_logs' continua recusado até a Fase 3. Token antigo só
--     com 'read' NÃO ganha propose: é preciso criar um token novo
--     (não há edição de escopos de token existente, de propósito —
--     escopo novo = token novo, revogável separadamente).
--   * RPCs do gateway (só service_role): ai_propose_plan e
--     ai_list_my_proposals, com a mesma autorização/rate limit/
--     auditoria da Fase 1, agora generalizada por escopo
--     (ai_authorize). O payload é validado fundo aqui
--     (validate_ai_plan_payload), para proposta inválida nem nascer
--     e a aprovação não falhar depois por constraint.
--   * RPCs do usuário (auth.uid()): list_my_plan_proposals,
--     get_my_plan_proposal, approve_plan_proposal,
--     reject_plan_proposal.
--   * Origem 'ai_proposal' nas constraints de source de
--     plan_versions/import_batches: aprovar materializa pela mesma
--     lógica transacional existente (create_plan_version_from_payload)
--     registrando a origem e o vínculo proposta -> versão.
--   * Expiração: proposta pending expira em 30 dias (expires_at).
--     A leitura (list/get) e a criação de nova proposta marcam as
--     vencidas do usuário na hora; uma rotina semanal (pg_cron)
--     marca o restante. Aprovar vencida/decidida é erro.
--
-- Limite anti-spam: no máximo 5 propostas pending por usuário.
--
-- Ordem de publicação: aplicar esta migration ANTES do deploy da
-- Edge Function com propose_plan e ANTES do front com o card/tela
-- de revisão. O front e o gateway antigos não são afetados (as
-- RPCs da Fase 1 mantêm assinatura e comportamento).

-- ---------------------------------------------------------------------
-- Origem 'ai_proposal' nas versões e nos lotes de importação
-- ---------------------------------------------------------------------

alter table public.plan_versions
  drop constraint if exists plan_versions_source_check;
alter table public.plan_versions
  add constraint plan_versions_source_check
  check (source in (
    'manual', 'import_json', 'import_markdown', 'ai', 'ai_proposal'
  ));

alter table public.import_batches
  drop constraint if exists import_batches_source_check;
alter table public.import_batches
  add constraint import_batches_source_check
  check (source in (
    'manual', 'import_json', 'import_markdown', 'ai', 'ai_proposal'
  ));

-- ---------------------------------------------------------------------
-- plan_proposals
-- ---------------------------------------------------------------------

create table public.plan_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Qual agente/token propôs (auditoria).
  token_id uuid not null,
  -- Ficha alvo; nulo = proposta de ficha nova.
  target_plan_id uuid,
  -- Payload no formato de importação (formatVersion 1), já validado.
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  summary text check (summary is null or char_length(summary) <= 500),
  rationale text check (rationale is null or char_length(rationale) <= 2000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  decided_at timestamptz,
  resulting_plan_id uuid,
  resulting_version_id uuid,
  resulting_version_number integer
    check (resulting_version_number is null or resulting_version_number >= 1),
  unique (id, user_id),
  foreign key (token_id, user_id)
    references public.api_tokens (id, user_id) on delete cascade,
  foreign key (target_plan_id, user_id)
    references public.workout_plans (id, user_id) on delete cascade,
  foreign key (resulting_plan_id, user_id)
    references public.workout_plans (id, user_id)
    on delete set null (resulting_plan_id),
  foreign key (resulting_version_id, user_id)
    references public.plan_versions (id, user_id)
    on delete set null (resulting_version_id)
);

create index plan_proposals_user_status_idx
  on public.plan_proposals (user_id, status, created_at desc);
create index plan_proposals_token_idx
  on public.plan_proposals (token_id, created_at desc);

-- RLS: o dono lê as próprias propostas; escrita só via RPCs
-- (security definer), sem grant de insert/update/delete ao front.
alter table public.plan_proposals enable row level security;

create policy plan_proposals_owner_select on public.plan_proposals
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.plan_proposals from public, anon, authenticated;
grant select on public.plan_proposals to authenticated;
grant select, insert, update, delete
  on public.plan_proposals to service_role;

-- ---------------------------------------------------------------------
-- Autorização do gateway generalizada por escopo
-- ---------------------------------------------------------------------
-- Mesma lógica da Fase 1 (ai_authorize_read), agora recebendo o
-- escopo exigido e auditando com ele. ai_authorize_read vira uma
-- casca fina para as RPCs de leitura já publicadas não mudarem.

create or replace function public.ai_authorize(
  p_token_hash text,
  p_tool text,
  p_scope text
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
  if p_scope not in ('read', 'propose', 'write_logs') then
    raise exception 'HET_VALIDATION: escopo desconhecido.';
  end if;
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

  if not (p_scope = any (v_token.scopes)) then
    raise exception 'HET_FORBIDDEN_SCOPE: este token não tem o escopo "%". Crie um token com esse escopo em Ajustes → Integração com IA.', p_scope;
  end if;

  update public.api_tokens
  set last_used_at = now()
  where id = v_token.id;

  insert into public.api_audit_log (user_id, token_id, tool, scope, status)
  values (v_token.user_id, v_token.id, left(p_tool, 80), p_scope, 'ok');

  return v_token;
end;
$$;

comment on function public.ai_authorize(text, text, text) is
  'Uso interno do gateway: valida hash/estado/escopo, aplica rate limit por token, atualiza last_used_at e audita. Só service_role.';

revoke execute on function public.ai_authorize(text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_authorize(text, text, text)
  to service_role;

create or replace function public.ai_authorize_read(
  p_token_hash text,
  p_tool text
)
returns public.api_tokens
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.ai_authorize(p_token_hash, p_tool, 'read');
end;
$$;

revoke execute on function public.ai_authorize_read(text, text)
  from public, anon, authenticated;
grant execute on function public.ai_authorize_read(text, text)
  to service_role;

-- Auditoria de rejeição com o escopo da ferramenta. A versão de 3
-- argumentos da Fase 1 continua existindo (gateway antigo) e
-- delega com escopo 'read'.
create or replace function public.ai_record_rejected(
  p_token_hash text,
  p_tool text,
  p_status text,
  p_scope text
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
  if p_scope not in ('read', 'propose', 'write_logs') then
    raise exception 'HET_VALIDATION: escopo desconhecido.';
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
  values (v_token.user_id, v_token.id, left(p_tool, 80), p_scope, p_status);
  return true;
end;
$$;

revoke execute on function public.ai_record_rejected(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_record_rejected(text, text, text, text)
  to service_role;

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
begin
  return public.ai_record_rejected(p_token_hash, p_tool, p_status, 'read');
end;
$$;

revoke execute on function public.ai_record_rejected(text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_record_rejected(text, text, text)
  to service_role;

-- ---------------------------------------------------------------------
-- create_api_token: libera 'propose' (sempre junto de 'read')
-- ---------------------------------------------------------------------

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
  if 'write_logs' = any (v_scopes) then
    raise exception 'O escopo de registrar (write_logs) ainda não está disponível; ele chega na próxima fase.';
  end if;
  -- Propor exige contexto (ler a ficha atual para propor a nova
  -- versão): 'propose' sempre vem acompanhado de 'read'.
  if 'propose' = any (v_scopes) and not ('read' = any (v_scopes)) then
    v_scopes := array['read'] || v_scopes;
  end if;
  -- Ordem canônica para a tela e para comparações.
  select array_agg(s order by case s when 'read' then 0 else 1 end)
    into v_scopes
  from unnest(v_scopes) as s;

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
  'Cria um token pessoal de integração com IA e devolve o valor em claro uma única vez. Escopos: read e/ou propose (propose implica read); write_logs na Fase 3.';

revoke execute on function public.create_api_token(text, text[])
  from public, anon;
grant execute on function public.create_api_token(text, text[])
  to authenticated;

-- ---------------------------------------------------------------------
-- Validação profunda do payload de proposta
-- ---------------------------------------------------------------------
-- validate_plan_payload (0003) só barra o estrutural básico, porque
-- na importação o front valida fino com Zod antes. Aqui quem chama
-- é um agente externo, sem Zod: validamos tipos e faixas espelhando
-- src/domain/plan-import.ts, para a proposta nascer aprovável.
-- Erros com prefixo HET_VALIDATION para o gateway mapear 400.

create or replace function public.validate_ai_plan_payload(p_payload jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_workout jsonb;
  v_exercise jsonb;
  v_alternative jsonb;
  v_workout_index int;
  v_exercise_index int;
  v_value numeric;
begin
  begin
    perform public.validate_plan_payload(p_payload);
  exception when others then
    raise exception 'HET_VALIDATION: %', sqlerrm;
  end;

  if char_length(btrim(p_payload ->> 'name')) > 120 then
    raise exception 'HET_VALIDATION: o nome da ficha passa de 120 caracteres.';
  end if;
  if p_payload -> 'goal' is not null
     and jsonb_typeof(p_payload -> 'goal') not in ('string', 'null') then
    raise exception 'HET_VALIDATION: goal deve ser texto ou null.';
  end if;
  if char_length(coalesce(p_payload ->> 'goal', '')) > 200 then
    raise exception 'HET_VALIDATION: goal passa de 200 caracteres.';
  end if;
  if p_payload -> 'notes' is not null
     and jsonb_typeof(p_payload -> 'notes') not in ('string', 'null') then
    raise exception 'HET_VALIDATION: notes deve ser texto ou null.';
  end if;
  if char_length(coalesce(p_payload ->> 'notes', '')) > 1000 then
    raise exception 'HET_VALIDATION: notes passa de 1000 caracteres.';
  end if;
  if jsonb_array_length(p_payload -> 'workouts') > 20 then
    raise exception 'HET_VALIDATION: a ficha tem treinos demais (máximo 20).';
  end if;

  v_workout_index := 0;
  for v_workout in
    select value from jsonb_array_elements(p_payload -> 'workouts')
  loop
    v_workout_index := v_workout_index + 1;
    if jsonb_typeof(v_workout) <> 'object' then
      raise exception 'HET_VALIDATION: treino % deve ser um objeto.', v_workout_index;
    end if;
    if jsonb_typeof(v_workout -> 'code') is distinct from 'string'
       or char_length(btrim(v_workout ->> 'code')) not between 1 and 10 then
      raise exception 'HET_VALIDATION: treino % precisa de code de 1 a 10 caracteres.', v_workout_index;
    end if;
    if jsonb_typeof(v_workout -> 'name') is distinct from 'string'
       or char_length(btrim(v_workout ->> 'name')) not between 1 and 120 then
      raise exception 'HET_VALIDATION: treino % precisa de name de 1 a 120 caracteres.', v_workout_index;
    end if;
    if v_workout -> 'focus' is not null
       and jsonb_typeof(v_workout -> 'focus') not in ('string', 'null') then
      raise exception 'HET_VALIDATION: focus do treino % deve ser texto ou null.', v_workout_index;
    end if;
    if char_length(coalesce(v_workout ->> 'focus', '')) > 120 then
      raise exception 'HET_VALIDATION: focus do treino % passa de 120 caracteres.', v_workout_index;
    end if;
    if v_workout -> 'notes' is not null
       and jsonb_typeof(v_workout -> 'notes') not in ('string', 'null') then
      raise exception 'HET_VALIDATION: notes do treino % deve ser texto ou null.', v_workout_index;
    end if;
    if char_length(coalesce(v_workout ->> 'notes', '')) > 500 then
      raise exception 'HET_VALIDATION: notes do treino % passa de 500 caracteres.', v_workout_index;
    end if;
    if jsonb_typeof(v_workout -> 'exercises') is distinct from 'array'
       or jsonb_array_length(v_workout -> 'exercises') = 0 then
      raise exception 'HET_VALIDATION: o treino "%" precisa de pelo menos um exercício.',
        btrim(v_workout ->> 'code');
    end if;
    if jsonb_array_length(v_workout -> 'exercises') > 50 then
      raise exception 'HET_VALIDATION: o treino "%" tem exercícios demais (máximo 50).',
        btrim(v_workout ->> 'code');
    end if;

    v_exercise_index := 0;
    for v_exercise in
      select value from jsonb_array_elements(v_workout -> 'exercises')
    loop
      v_exercise_index := v_exercise_index + 1;
      if jsonb_typeof(v_exercise) <> 'object' then
        raise exception 'HET_VALIDATION: exercício % do treino % deve ser um objeto.',
          v_exercise_index, v_workout_index;
      end if;
      if jsonb_typeof(v_exercise -> 'exercise') is distinct from 'string'
         or char_length(btrim(v_exercise ->> 'exercise')) not between 1 and 160 then
        raise exception 'HET_VALIDATION: exercício % do treino % precisa de nome (exercise) de 1 a 160 caracteres.',
          v_exercise_index, v_workout_index;
      end if;

      -- sets: inteiro obrigatório 1..20.
      if jsonb_typeof(v_exercise -> 'sets') is distinct from 'number' then
        raise exception 'HET_VALIDATION: sets do exercício "%" deve ser um número inteiro.',
          btrim(v_exercise ->> 'exercise');
      end if;
      v_value := (v_exercise ->> 'sets')::numeric;
      if v_value <> trunc(v_value) or v_value < 1 or v_value > 20 then
        raise exception 'HET_VALIDATION: sets do exercício "%" deve ficar entre 1 e 20.',
          btrim(v_exercise ->> 'exercise');
      end if;

      -- Campos numéricos opcionais (null ou ausente = não informado).
      if v_exercise -> 'repsMin' is not null
         and jsonb_typeof(v_exercise -> 'repsMin') not in ('number', 'null') then
        raise exception 'HET_VALIDATION: repsMin do exercício "%" deve ser número ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'repsMin') = 'number' then
        v_value := (v_exercise ->> 'repsMin')::numeric;
        if v_value <> trunc(v_value) or v_value < 1 or v_value > 200 then
          raise exception 'HET_VALIDATION: repsMin do exercício "%" deve ficar entre 1 e 200.',
            btrim(v_exercise ->> 'exercise');
        end if;
      end if;
      if v_exercise -> 'repsMax' is not null
         and jsonb_typeof(v_exercise -> 'repsMax') not in ('number', 'null') then
        raise exception 'HET_VALIDATION: repsMax do exercício "%" deve ser número ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'repsMax') = 'number' then
        v_value := (v_exercise ->> 'repsMax')::numeric;
        if v_value <> trunc(v_value) or v_value < 1 or v_value > 200 then
          raise exception 'HET_VALIDATION: repsMax do exercício "%" deve ficar entre 1 e 200.',
            btrim(v_exercise ->> 'exercise');
        end if;
      end if;
      if jsonb_typeof(v_exercise -> 'repsMin') = 'number'
         and jsonb_typeof(v_exercise -> 'repsMax') = 'number'
         and (v_exercise ->> 'repsMax')::numeric
             < (v_exercise ->> 'repsMin')::numeric then
        raise exception 'HET_VALIDATION: repsMax do exercício "%" é menor que repsMin.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if v_exercise -> 'durationSeconds' is not null
         and jsonb_typeof(v_exercise -> 'durationSeconds') not in ('number', 'null') then
        raise exception 'HET_VALIDATION: durationSeconds do exercício "%" deve ser número ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'durationSeconds') = 'number' then
        v_value := (v_exercise ->> 'durationSeconds')::numeric;
        if v_value <> trunc(v_value) or v_value < 1 or v_value > 3600 then
          raise exception 'HET_VALIDATION: durationSeconds do exercício "%" deve ficar entre 1 e 3600.',
            btrim(v_exercise ->> 'exercise');
        end if;
      end if;
      if jsonb_typeof(v_exercise -> 'repsMin') is distinct from 'number'
         and jsonb_typeof(v_exercise -> 'durationSeconds') is distinct from 'number' then
        raise exception 'HET_VALIDATION: informe repsMin ou durationSeconds para o exercício "%".',
          btrim(v_exercise ->> 'exercise');
      end if;
      if v_exercise -> 'restSeconds' is not null
         and jsonb_typeof(v_exercise -> 'restSeconds') not in ('number', 'null') then
        raise exception 'HET_VALIDATION: restSeconds do exercício "%" deve ser número ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'restSeconds') = 'number' then
        v_value := (v_exercise ->> 'restSeconds')::numeric;
        if v_value <> trunc(v_value) or v_value < 0 or v_value > 1800 then
          raise exception 'HET_VALIDATION: restSeconds do exercício "%" deve ficar entre 0 e 1800.',
            btrim(v_exercise ->> 'exercise');
        end if;
      end if;
      if v_exercise -> 'targetRir' is not null
         and jsonb_typeof(v_exercise -> 'targetRir') not in ('number', 'null') then
        raise exception 'HET_VALIDATION: targetRir do exercício "%" deve ser número ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'targetRir') = 'number' then
        v_value := (v_exercise ->> 'targetRir')::numeric;
        if v_value < 0 or v_value > 10 then
          raise exception 'HET_VALIDATION: targetRir do exercício "%" deve ficar entre 0 e 10.',
            btrim(v_exercise ->> 'exercise');
        end if;
      end if;
      if v_exercise -> 'groupKey' is not null
         and jsonb_typeof(v_exercise -> 'groupKey') not in ('string', 'null') then
        raise exception 'HET_VALIDATION: groupKey do exercício "%" deve ser texto ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if v_exercise -> 'notes' is not null
         and jsonb_typeof(v_exercise -> 'notes') not in ('string', 'null') then
        raise exception 'HET_VALIDATION: notes do exercício "%" deve ser texto ou null.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if char_length(coalesce(v_exercise ->> 'notes', '')) > 500 then
        raise exception 'HET_VALIDATION: notes do exercício "%" passa de 500 caracteres.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if v_exercise -> 'alternatives' is not null
         and jsonb_typeof(v_exercise -> 'alternatives') <> 'array' then
        raise exception 'HET_VALIDATION: alternatives do exercício "%" deve ser uma lista de nomes.',
          btrim(v_exercise ->> 'exercise');
      end if;
      if jsonb_typeof(v_exercise -> 'alternatives') = 'array' then
        if jsonb_array_length(v_exercise -> 'alternatives') > 10 then
          raise exception 'HET_VALIDATION: o exercício "%" tem alternativas demais (máximo 10).',
            btrim(v_exercise ->> 'exercise');
        end if;
        for v_alternative in
          select value from jsonb_array_elements(v_exercise -> 'alternatives')
        loop
          if jsonb_typeof(v_alternative) <> 'string'
             or char_length(btrim(v_alternative #>> '{}')) not between 1 and 160 then
            raise exception 'HET_VALIDATION: alternativa do exercício "%" deve ser um nome de 1 a 160 caracteres.',
              btrim(v_exercise ->> 'exercise');
          end if;
        end loop;
      end if;
    end loop;
  end loop;
end;
$$;

comment on function public.validate_ai_plan_payload(jsonb) is
  'Validação profunda do payload de proposta de ficha (espelha o schema de importação do front). Erros com prefixo HET_VALIDATION.';

revoke execute on function public.validate_ai_plan_payload(jsonb)
  from public, anon, authenticated;
grant execute on function public.validate_ai_plan_payload(jsonb)
  to service_role;

-- ---------------------------------------------------------------------
-- Expiração de propostas
-- ---------------------------------------------------------------------

-- Marca como expired as pending vencidas. p_user_id nulo = todos
-- (rotina semanal); com usuário, só as dele (leitura/criação).
create or replace function public.expire_plan_proposals(
  p_user_id uuid default null
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  update public.plan_proposals
  set status = 'expired', decided_at = coalesce(decided_at, now())
  where status = 'pending'
    and expires_at <= now()
    and (p_user_id is null or user_id = p_user_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.expire_plan_proposals(uuid) is
  'Marca propostas pending vencidas (>30 dias) como expired. Sem usuário: rotina semanal.';

revoke execute on function public.expire_plan_proposals(uuid)
  from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'expire-plan-proposals'
  ) then
    perform cron.unschedule('expire-plan-proposals');
  end if;
end;
$$;

-- Domingo 04:45 UTC, depois das limpezas das migrations 0006/0008.
select cron.schedule(
  'expire-plan-proposals',
  '45 4 * * 0',
  $$select public.expire_plan_proposals()$$
);

-- ---------------------------------------------------------------------
-- RPCs do gateway (escopo propose, só service_role)
-- ---------------------------------------------------------------------

create or replace function public.ai_propose_plan(
  p_token_hash text,
  p_payload jsonb,
  p_title text default null,
  p_summary text default null,
  p_rationale text default null,
  p_target_plan_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_summary text := nullif(btrim(coalesce(p_summary, '')), '');
  v_rationale text := nullif(btrim(coalesce(p_rationale, '')), '');
  v_target_status text;
  v_target_name text;
  v_pending int;
  v_row public.plan_proposals%rowtype;
begin
  v_token := public.ai_authorize(p_token_hash, 'propose_plan', 'propose');

  perform public.validate_ai_plan_payload(p_payload);

  v_title := coalesce(
    v_title, 'Proposta: ' || btrim(p_payload ->> 'name')
  );
  if char_length(v_title) > 120 then
    raise exception 'HET_VALIDATION: o título da proposta passa de 120 caracteres.';
  end if;
  if char_length(coalesce(v_summary, '')) > 500 then
    raise exception 'HET_VALIDATION: o resumo da proposta passa de 500 caracteres.';
  end if;
  if char_length(coalesce(v_rationale, '')) > 2000 then
    raise exception 'HET_VALIDATION: a justificativa da proposta passa de 2000 caracteres.';
  end if;

  if p_target_plan_id is not null then
    select status, name into v_target_status, v_target_name
    from public.workout_plans
    where id = p_target_plan_id and user_id = v_token.user_id;
    if not found then
      raise exception 'HET_NOT_FOUND: ficha alvo não encontrada.';
    end if;
    if v_target_status = 'archived' then
      raise exception 'HET_VALIDATION: a ficha alvo está arquivada; proponha uma ficha nova ou escolha outra ficha.';
    end if;
  end if;

  perform public.expire_plan_proposals(v_token.user_id);

  select count(*) into v_pending
  from public.plan_proposals
  where user_id = v_token.user_id and status = 'pending';
  if v_pending >= 5 then
    raise exception 'HET_VALIDATION: já existem 5 propostas aguardando decisão do usuário. Aguarde a aprovação ou recusa antes de propor outra.';
  end if;

  insert into public.plan_proposals (
    user_id, token_id, target_plan_id, payload, title, summary, rationale
  ) values (
    v_token.user_id, v_token.id, p_target_plan_id, p_payload,
    v_title, v_summary, v_rationale
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'title', v_row.title,
    'summary', v_row.summary,
    'target_plan_id', v_row.target_plan_id,
    'target_plan_name', v_target_name,
    'created_at', v_row.created_at,
    'expires_at', v_row.expires_at,
    'message', 'Proposta criada e aguardando aprovação do usuário no app (card na Home e em Fichas).'
  );
end;
$$;

comment on function public.ai_propose_plan(text, jsonb, text, text, text, uuid) is
  'Gateway: cria proposta de ficha (escopo propose). Não altera nenhuma ficha; o usuário aprova no app. Só service_role.';

revoke execute on function public.ai_propose_plan(text, jsonb, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_propose_plan(text, jsonb, text, text, text, uuid)
  to service_role;

create or replace function public.ai_list_my_proposals(
  p_token_hash text,
  p_limit int default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_result jsonb;
begin
  v_token := public.ai_authorize(p_token_hash, 'list_my_proposals', 'propose');

  perform public.expire_plan_proposals(v_token.user_id);

  select jsonb_build_object(
    'items', coalesce(jsonb_agg(item order by item_created_at desc), '[]'::jsonb)
  )
  into v_result
  from (
    select
      pp.created_at as item_created_at,
      jsonb_build_object(
        'id', pp.id,
        'title', pp.title,
        'summary', pp.summary,
        'status', pp.status,
        'target_plan_id', pp.target_plan_id,
        'target_plan_name', wp.name,
        'proposed_by', t.name,
        'created_at', pp.created_at,
        'expires_at', pp.expires_at,
        'decided_at', pp.decided_at,
        'resulting_plan_id', pp.resulting_plan_id,
        'resulting_version_number', pp.resulting_version_number
      ) as item
    from public.plan_proposals pp
    join public.api_tokens t
      on t.id = pp.token_id and t.user_id = pp.user_id
    left join public.workout_plans wp
      on wp.id = pp.target_plan_id and wp.user_id = pp.user_id
    where pp.user_id = v_token.user_id
    order by pp.created_at desc
    limit v_limit
  ) listed;

  return v_result;
end;
$$;

comment on function public.ai_list_my_proposals(text, int) is
  'Gateway: propostas do usuário e seus status (escopo propose), sem o payload. Só service_role.';

revoke execute on function public.ai_list_my_proposals(text, int)
  from public, anon, authenticated;
grant execute on function public.ai_list_my_proposals(text, int)
  to service_role;

-- ---------------------------------------------------------------------
-- RPCs do usuário (revisão no app)
-- ---------------------------------------------------------------------

create or replace function public.list_my_plan_proposals(
  p_limit int default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_result jsonb;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para ver as propostas.';
  end if;

  perform public.expire_plan_proposals(v_user_id);

  select coalesce(jsonb_agg(item order by item_rank, item_created_at desc), '[]'::jsonb)
    into v_result
  from (
    select
      case when pp.status = 'pending' then 0 else 1 end as item_rank,
      pp.created_at as item_created_at,
      jsonb_build_object(
        'id', pp.id,
        'title', pp.title,
        'summary', pp.summary,
        'rationale', pp.rationale,
        'status', pp.status,
        'target_plan_id', pp.target_plan_id,
        'target_plan_name', wp.name,
        'proposed_by', t.name,
        'token_prefix', t.token_prefix,
        'created_at', pp.created_at,
        'expires_at', pp.expires_at,
        'decided_at', pp.decided_at,
        'resulting_plan_id', pp.resulting_plan_id,
        'resulting_version_number', pp.resulting_version_number
      ) as item
    from public.plan_proposals pp
    join public.api_tokens t
      on t.id = pp.token_id and t.user_id = pp.user_id
    left join public.workout_plans wp
      on wp.id = pp.target_plan_id and wp.user_id = pp.user_id
    where pp.user_id = v_user_id
    order by item_rank, pp.created_at desc
    limit v_limit
  ) listed;

  return v_result;
end;
$$;

comment on function public.list_my_plan_proposals(int) is
  'Propostas de ficha do usuário logado (pendentes primeiro, depois recentes decididas), sem o payload.';

revoke execute on function public.list_my_plan_proposals(int)
  from public, anon;
grant execute on function public.list_my_plan_proposals(int)
  to authenticated;

create or replace function public.get_my_plan_proposal(p_proposal_id uuid)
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
    raise exception 'É preciso estar logado para ver a proposta.';
  end if;

  perform public.expire_plan_proposals(v_user_id);

  select jsonb_build_object(
    'id', pp.id,
    'title', pp.title,
    'summary', pp.summary,
    'rationale', pp.rationale,
    'status', pp.status,
    'payload', pp.payload,
    'target_plan_id', pp.target_plan_id,
    'target_plan_name', wp.name,
    'target_plan_status', wp.status,
    'proposed_by', t.name,
    'token_prefix', t.token_prefix,
    'created_at', pp.created_at,
    'expires_at', pp.expires_at,
    'decided_at', pp.decided_at,
    'resulting_plan_id', pp.resulting_plan_id,
    'resulting_version_id', pp.resulting_version_id,
    'resulting_version_number', pp.resulting_version_number
  )
  into v_result
  from public.plan_proposals pp
  join public.api_tokens t
    on t.id = pp.token_id and t.user_id = pp.user_id
  left join public.workout_plans wp
    on wp.id = pp.target_plan_id and wp.user_id = pp.user_id
  where pp.id = p_proposal_id and pp.user_id = v_user_id;

  if v_result is null then
    raise exception 'Proposta não encontrada.';
  end if;
  return v_result;
end;
$$;

comment on function public.get_my_plan_proposal(uuid) is
  'Detalhe de uma proposta do usuário logado, com o payload para a tela de revisão/diff.';

revoke execute on function public.get_my_plan_proposal(uuid)
  from public, anon;
grant execute on function public.get_my_plan_proposal(uuid)
  to authenticated;

-- Aprovar: materializa a proposta na mesma transação. Com ficha
-- alvo, atualiza nome/objetivo e cria a próxima versão com origem
-- 'ai_proposal' (sessões passadas são snapshots, intactas). Sem
-- alvo, cria a ficha nova. Registra import_batches 'ai_proposal' e
-- o vínculo na proposta. A linha da proposta é travada: aprovar
-- duas vezes (ou aprovar e recusar ao mesmo tempo) não passa.
create or replace function public.approve_plan_proposal(p_proposal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_proposal public.plan_proposals%rowtype;
  v_plan_id uuid;
  v_version_id uuid;
  v_version_number int;
  v_plan_status text;
  v_batch_id uuid;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para aprovar a proposta.';
  end if;

  select * into v_proposal
  from public.plan_proposals
  where id = p_proposal_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Proposta não encontrada.';
  end if;
  if v_proposal.status = 'approved' then
    raise exception 'Esta proposta já foi aprovada.';
  end if;
  if v_proposal.status = 'rejected' then
    raise exception 'Esta proposta já foi recusada.';
  end if;
  if v_proposal.status = 'expired' or v_proposal.expires_at <= now() then
    raise exception 'Esta proposta expirou (30 dias sem decisão). Peça ao agente para propor de novo.';
  end if;

  perform public.validate_ai_plan_payload(v_proposal.payload);

  insert into public.import_batches (user_id, source, status, payload)
  values (v_user_id, 'ai_proposal', 'pending', v_proposal.payload)
  returning id into v_batch_id;

  if v_proposal.target_plan_id is not null then
    select status into v_plan_status
    from public.workout_plans
    where id = v_proposal.target_plan_id and user_id = v_user_id
    for update;
    if not found then
      raise exception 'A ficha alvo não existe mais.';
    end if;
    if v_plan_status = 'archived' then
      raise exception 'A ficha alvo foi arquivada depois da proposta. Recuse a proposta ou desarquive a ficha antes de aprovar.';
    end if;

    v_plan_id := v_proposal.target_plan_id;
    update public.workout_plans
    set name = btrim(v_proposal.payload ->> 'name'),
        goal = nullif(btrim(coalesce(v_proposal.payload ->> 'goal', '')), '')
    where id = v_plan_id and user_id = v_user_id;
  else
    insert into public.workout_plans (user_id, name, goal, status)
    values (
      v_user_id,
      btrim(v_proposal.payload ->> 'name'),
      nullif(btrim(coalesce(v_proposal.payload ->> 'goal', '')), ''),
      'active'
    )
    returning id into v_plan_id;
  end if;

  v_version_id := public.create_plan_version_from_payload(
    v_user_id, v_plan_id, v_proposal.payload, 'ai_proposal'
  );

  select version_number into v_version_number
  from public.plan_versions
  where id = v_version_id and user_id = v_user_id;

  update public.import_batches
  set status = 'completed', plan_version_id = v_version_id
  where id = v_batch_id and user_id = v_user_id;

  update public.plan_proposals
  set status = 'approved',
      decided_at = now(),
      resulting_plan_id = v_plan_id,
      resulting_version_id = v_version_id,
      resulting_version_number = v_version_number
  where id = v_proposal.id and user_id = v_user_id;

  return jsonb_build_object(
    'id', v_proposal.id,
    'status', 'approved',
    'resulting_plan_id', v_plan_id,
    'resulting_version_id', v_version_id,
    'resulting_version_number', v_version_number
  );
end;
$$;

comment on function public.approve_plan_proposal(uuid) is
  'Aprova uma proposta pendente do usuário logado: nova versão da ficha alvo ou ficha nova, origem ai_proposal, tudo numa transação.';

revoke execute on function public.approve_plan_proposal(uuid)
  from public, anon;
grant execute on function public.approve_plan_proposal(uuid)
  to authenticated;

create or replace function public.reject_plan_proposal(p_proposal_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_proposal public.plan_proposals%rowtype;
begin
  if v_user_id is null then
    raise exception 'É preciso estar logado para recusar a proposta.';
  end if;

  select * into v_proposal
  from public.plan_proposals
  where id = p_proposal_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Proposta não encontrada.';
  end if;
  if v_proposal.status = 'approved' then
    raise exception 'Esta proposta já foi aprovada.';
  end if;
  if v_proposal.status = 'rejected' then
    raise exception 'Esta proposta já foi recusada.';
  end if;
  if v_proposal.status = 'expired' or v_proposal.expires_at <= now() then
    raise exception 'Esta proposta expirou (30 dias sem decisão).';
  end if;

  update public.plan_proposals
  set status = 'rejected', decided_at = now()
  where id = v_proposal.id and user_id = v_user_id;

  return jsonb_build_object('id', v_proposal.id, 'status', 'rejected');
end;
$$;

comment on function public.reject_plan_proposal(uuid) is
  'Recusa uma proposta pendente do usuário logado, sem tocar em nenhuma ficha.';

revoke execute on function public.reject_plan_proposal(uuid)
  from public, anon;
grant execute on function public.reject_plan_proposal(uuid)
  to authenticated;
