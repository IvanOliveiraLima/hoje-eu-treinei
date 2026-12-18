-- HojeEuTreinei — integração com IA, Fase 3 (write_logs)
--
-- Ver docs/AI_INTEGRATION.md. Esta migration cria:
--   * Origem do registro em activity_logs e body_measurements:
--     source ('manual' | 'agent'), source_token_id (qual token) e
--     source_token_name (nome do agente na hora do registro, para o
--     selo "via agente" continuar legível mesmo se o token for
--     revogado/apagado depois). Registros antigos e os do front
--     nascem 'manual' (default).
--   * Escopo 'write_logs' liberado em create_api_token. Como
--     'propose', ele sempre vem acompanhado de 'read' (registrar com
--     contexto: o agente lê antes para não duplicar). Combinações
--     livres de read/propose/write_logs. Token antigo sem o escopo
--     NÃO ganha write_logs: é preciso criar um token novo (não há
--     edição de escopos de token existente, de propósito).
--   * RPCs do gateway (só service_role): ai_log_activity e
--     ai_log_measurements, com a mesma autorização/rate limit/
--     auditoria das fases anteriores (ai_authorize, escopo
--     'write_logs'). Validação espelha o front (tipos de atividade,
--     faixas plausíveis de medida, data não futura no timezone do
--     perfil). Fora de escopo continua: apagar, editar histórico,
--     registrar sessão de força, aprovar proposta.
--   * Idempotência: client_request_id opcional nos dois registros.
--     Repetir a chamada com o mesmo id + token devolve o resultado
--     original sem duplicar (ai_write_requests), porque agente pode
--     retentar após timeout sem saber se gravou. Mesmo id com
--     payload diferente é erro de validação.
--
-- OAuth 2.1 NÃO entra nesta fase: segue como evolução futura
-- (docs/AI_INTEGRATION.md), o token pessoal continua sendo a
-- autenticação.
--
-- Ordem de publicação: aplicar esta migration ANTES do deploy da
-- Edge Function com log_activity/log_measurements e ANTES do front
-- com o escopo "Registrar" e os selos "via agente" (o front novo lê
-- as colunas de origem). Gateway e front antigos não são afetados.

-- ---------------------------------------------------------------------
-- Origem do registro: manual x agente
-- ---------------------------------------------------------------------

alter table public.activity_logs
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'agent')),
  add column if not exists source_token_id uuid,
  add column if not exists source_token_name text
    check (
      source_token_name is null
      or char_length(source_token_name) between 1 and 80
    );

alter table public.body_measurements
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'agent')),
  add column if not exists source_token_id uuid,
  add column if not exists source_token_name text
    check (
      source_token_name is null
      or char_length(source_token_name) between 1 and 80
    );

-- FK composta (token, dono): um registro nunca aponta para token de
-- outro usuário. Apagar o token mantém o registro e o nome de
-- origem; só o vínculo some.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'activity_logs_source_token_fk'
  ) then
    alter table public.activity_logs
      add constraint activity_logs_source_token_fk
      foreign key (source_token_id, user_id)
      references public.api_tokens (id, user_id)
      on delete set null (source_token_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'body_measurements_source_token_fk'
  ) then
    alter table public.body_measurements
      add constraint body_measurements_source_token_fk
      foreign key (source_token_id, user_id)
      references public.api_tokens (id, user_id)
      on delete set null (source_token_id);
  end if;
end;
$$;

comment on column public.activity_logs.source is
  'Origem do registro: manual (usuário no app) ou agent (agente de IA via write_logs).';
comment on column public.body_measurements.source is
  'Origem do registro: manual (usuário no app) ou agent (agente de IA via write_logs).';

-- ---------------------------------------------------------------------
-- Idempotência dos registros do agente
-- ---------------------------------------------------------------------
-- Uma linha por (token, client_request_id) com a ferramenta, a
-- impressão digital do payload e o resultado devolvido. Repetição
-- com o mesmo id devolve o resultado guardado (marcado
-- idempotent_replay) sem gravar de novo. Sem acesso do front (RLS
-- ligado, sem policy/grant para authenticated); retenção de 90 dias
-- pela rotina semanal, como o audit log.

create table public.ai_write_requests (
  token_id uuid not null,
  user_id uuid not null,
  client_request_id text not null
    check (char_length(client_request_id) between 1 and 128),
  tool text not null check (tool in ('log_activity', 'log_measurements')),
  request_fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (token_id, client_request_id),
  foreign key (token_id, user_id)
    references public.api_tokens (id, user_id) on delete cascade
);

create index ai_write_requests_created_idx
  on public.ai_write_requests (created_at);

alter table public.ai_write_requests enable row level security;

revoke all on public.ai_write_requests from public, anon, authenticated;
grant select, insert, update, delete
  on public.ai_write_requests to service_role;

comment on table public.ai_write_requests is
  'Idempotência do write_logs: resultado guardado por (token, client_request_id) para retentativa de agente não duplicar registro. Retenção de 90 dias.';

-- ---------------------------------------------------------------------
-- create_api_token: escopo write_logs liberado
-- ---------------------------------------------------------------------
-- Mesma função das migrations 0008/0009, agora aceitando os três
-- escopos em combinação livre. 'propose' e 'write_logs' implicam
-- 'read' (agir exige contexto). Ordem canônica read, propose,
-- write_logs para a tela e para comparações.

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
  -- Propor e registrar exigem contexto (ler antes de agir):
  -- 'propose'/'write_logs' sempre vêm acompanhados de 'read'.
  if ('propose' = any (v_scopes) or 'write_logs' = any (v_scopes))
    and not ('read' = any (v_scopes)) then
    v_scopes := array['read'] || v_scopes;
  end if;
  -- Ordem canônica para a tela e para comparações.
  select array_agg(
    s order by case s
      when 'read' then 0
      when 'propose' then 1
      else 2
    end
  )
    into v_scopes
  from unnest(v_scopes) as s;

  -- het_ + 32 bytes aleatórios em base64url (43 caracteres).
  v_token := 'het_' || rtrim(
    translate(encode(gen_random_bytes(32), 'base64'), '+/', '-_'),
    '='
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
  'Cria um token pessoal de integração com IA e devolve o valor em claro uma única vez. Escopos read/propose/write_logs em combinação livre; propose e write_logs implicam read.';

revoke execute on function public.create_api_token(text, text[])
  from public, anon;
grant execute on function public.create_api_token(text, text[])
  to authenticated;

-- ---------------------------------------------------------------------
-- Ajudantes internos do write_logs
-- ---------------------------------------------------------------------

-- Hoje no timezone do perfil (a data do registro não pode ser
-- futura para o usuário, mesmo que em UTC já seja amanhã).
create or replace function public.ai_today_for_user(p_user_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select timezone from public.profiles where id = p_user_id),
    'America/Fortaleza'
  ))::date;
$$;

revoke execute on function public.ai_today_for_user(uuid)
  from public, anon, authenticated;
grant execute on function public.ai_today_for_user(uuid)
  to service_role;

-- Repetição idempotente: devolve o resultado guardado (marcado) se
-- o (token, client_request_id) já foi processado com o mesmo
-- payload; erro se o id foi reusado com payload/ferramenta
-- diferente; null se é a primeira vez. A serialização por token do
-- ai_authorize (advisory lock transacional) impede corrida entre
-- duas chamadas simultâneas do mesmo token.
create or replace function public.ai_write_replay(
  p_token_id uuid,
  p_client_request_id text,
  p_tool text,
  p_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.ai_write_requests%rowtype;
begin
  if p_client_request_id is null then
    return null;
  end if;
  if char_length(p_client_request_id) > 128 then
    raise exception 'HET_VALIDATION: client_request_id passa de 128 caracteres.';
  end if;

  select * into v_existing
  from public.ai_write_requests
  where token_id = p_token_id
    and client_request_id = p_client_request_id;

  if not found then
    return null;
  end if;
  if v_existing.tool <> p_tool
    or v_existing.request_fingerprint <> p_fingerprint then
    raise exception 'HET_VALIDATION: client_request_id já usado com outro registro. Gere um id novo para um registro novo.';
  end if;
  return v_existing.result
    || jsonb_build_object('idempotent_replay', true);
end;
$$;

revoke execute on function public.ai_write_replay(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_write_replay(uuid, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------
-- log_activity: registrar atividade avulsa
-- ---------------------------------------------------------------------
-- Validação espelha o formulário do front
-- (src/features/activities/activity-utils.ts): tipos conhecidos ou
-- 'Outro' com custom_type, duração > 0 e até 24h, distância até
-- 1000 km, observação até 500 caracteres, data não futura.

create or replace function public.ai_log_activity(
  p_token_hash text,
  p_type text,
  p_custom_type text default null,
  p_local_date date default null,
  p_duration_seconds int default null,
  p_distance_meters numeric default null,
  p_intensity text default null,
  p_notes text default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_type text := btrim(coalesce(p_type, ''));
  v_custom text := btrim(coalesce(p_custom_type, ''));
  v_activity_type text;
  v_local_date date;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_fingerprint text;
  v_replay jsonb;
  v_row public.activity_logs%rowtype;
  v_result jsonb;
begin
  v_token := public.ai_authorize(p_token_hash, 'log_activity', 'write_logs');

  -- Tipo conhecido (caixa ignorada, gravado na forma canônica) ou
  -- 'Outro' + custom_type, como os chips do formulário.
  select preset into v_activity_type
  from unnest(array[
    'Corrida', 'Caminhada', 'Ciclismo', 'Just Dance',
    'Futebol', 'Natação', 'Dança'
  ]) as preset
  where lower(preset) = lower(v_type);

  if v_activity_type is null then
    if lower(v_type) = 'outro' then
      if v_custom = '' then
        raise exception 'HET_VALIDATION: para type "Outro", informe custom_type com o nome da atividade.';
      end if;
      if char_length(v_custom) > 60 then
        raise exception 'HET_VALIDATION: custom_type passa de 60 caracteres.';
      end if;
      v_activity_type := v_custom;
    else
      raise exception 'HET_VALIDATION: tipo de atividade desconhecido: "%". Use Corrida, Caminhada, Ciclismo, Just Dance, Futebol, Natação, Dança ou type "Outro" com custom_type.', v_type;
    end if;
  end if;

  v_local_date := coalesce(
    p_local_date, public.ai_today_for_user(v_token.user_id)
  );
  if v_local_date > public.ai_today_for_user(v_token.user_id) then
    raise exception 'HET_VALIDATION: a data da atividade não pode ser no futuro.';
  end if;
  if v_local_date < date '2000-01-01' then
    raise exception 'HET_VALIDATION: data da atividade muito antiga — confira o ano.';
  end if;

  if p_duration_seconds is null
    or p_duration_seconds < 1 or p_duration_seconds > 86400 then
    raise exception 'HET_VALIDATION: duration_seconds é obrigatório e deve ficar entre 1 e 86400 (24h).';
  end if;
  if p_distance_meters is not null
    and (p_distance_meters <= 0 or p_distance_meters > 1000000) then
    raise exception 'HET_VALIDATION: distance_meters deve ficar entre 1 e 1000000 (1000 km) — confira se não enviou em km.';
  end if;
  if p_intensity is not null
    and p_intensity not in ('leve', 'moderada', 'forte') then
    raise exception 'HET_VALIDATION: intensity deve ser "leve", "moderada" ou "forte".';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'HET_VALIDATION: notes passa de 500 caracteres.';
  end if;

  v_fingerprint := md5(jsonb_build_object(
    'type', v_activity_type,
    'local_date', v_local_date,
    'duration_seconds', p_duration_seconds,
    'distance_meters', p_distance_meters,
    'intensity', p_intensity,
    'notes', v_notes
  )::text);
  v_replay := public.ai_write_replay(
    v_token.id, nullif(btrim(coalesce(p_client_request_id, '')), ''),
    'log_activity', v_fingerprint
  );
  if v_replay is not null then
    return v_replay;
  end if;

  insert into public.activity_logs (
    user_id, activity_type, local_date, duration_seconds,
    distance_meters, intensity, notes,
    source, source_token_id, source_token_name
  ) values (
    v_token.user_id, v_activity_type, v_local_date, p_duration_seconds,
    p_distance_meters, p_intensity, v_notes,
    'agent', v_token.id, v_token.name
  )
  returning * into v_row;

  v_result := jsonb_build_object(
    'id', v_row.id,
    'type', v_row.activity_type,
    'date', to_char(v_row.local_date, 'YYYY-MM-DD'),
    'duration_seconds', v_row.duration_seconds,
    'distance_meters', v_row.distance_meters,
    'intensity', v_row.intensity,
    'notes', v_row.notes,
    'source', v_row.source,
    'source_token_name', v_row.source_token_name,
    'created_at', v_row.created_at,
    'idempotent_replay', false,
    'message', 'Atividade registrada e marcada como vinda do agente. O usuário pode excluí-la no Histórico.'
  );

  if nullif(btrim(coalesce(p_client_request_id, '')), '') is not null then
    insert into public.ai_write_requests (
      token_id, user_id, client_request_id, tool,
      request_fingerprint, result
    ) values (
      v_token.id, v_token.user_id, btrim(p_client_request_id),
      'log_activity', v_fingerprint, v_result
    );
  end if;

  return v_result;
end;
$$;

comment on function public.ai_log_activity(text, text, text, date, int, numeric, text, text, text) is
  'Gateway write_logs: registra atividade avulsa marcada como vinda do agente, com idempotência opcional por client_request_id. Só service_role.';

revoke execute on function public.ai_log_activity(
  text, text, text, date, int, numeric, text, text, text
) from public, anon, authenticated;
grant execute on function public.ai_log_activity(
  text, text, text, date, int, numeric, text, text, text
) to service_role;

-- ---------------------------------------------------------------------
-- log_measurements: registrar medidas corporais (upsert por data)
-- ---------------------------------------------------------------------
-- Um registro por (usuário, tipo, data), como a tela /medidas:
-- registrar de novo na mesma data atualiza. A resposta devolve, por
-- medida, o valor anterior substituído (previous) para o agente
-- avisar o usuário quando sobrescreveu algo — inclusive registro
-- manual. Tipos legados sem lado (arm/thigh/calf) são recusados:
-- membro se registra por lado (arm_right/arm_left etc.).
-- Faixas plausíveis espelham src/features/measurements/
-- measurement-utils.ts. Tudo numa transação: ou grava o lote
-- inteiro, ou nada.

create or replace function public.ai_log_measurements(
  p_token_hash text,
  p_local_date date default null,
  p_measurements jsonb default null,
  p_client_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token public.api_tokens%rowtype;
  v_local_date date;
  v_item jsonb;
  v_type text;
  v_value numeric;
  v_unit text;
  v_expected_unit text;
  v_min numeric;
  v_max numeric;
  v_notes text;
  v_seen text[] := array[]::text[];
  v_previous public.body_measurements%rowtype;
  v_row public.body_measurements%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_fingerprint text;
  v_replay jsonb;
  v_result jsonb;
begin
  v_token := public.ai_authorize(
    p_token_hash, 'log_measurements', 'write_logs'
  );

  if p_measurements is null
    or jsonb_typeof(p_measurements) <> 'array'
    or jsonb_array_length(p_measurements) < 1
    or jsonb_array_length(p_measurements) > 20 then
    raise exception 'HET_VALIDATION: measurements deve ser uma lista de 1 a 20 itens {type, value, unit?, notes?}.';
  end if;

  v_local_date := coalesce(
    p_local_date, public.ai_today_for_user(v_token.user_id)
  );
  if v_local_date > public.ai_today_for_user(v_token.user_id) then
    raise exception 'HET_VALIDATION: a data das medidas não pode ser no futuro.';
  end if;
  if v_local_date < date '2000-01-01' then
    raise exception 'HET_VALIDATION: data das medidas muito antiga — confira o ano.';
  end if;

  v_fingerprint := md5(jsonb_build_object(
    'local_date', v_local_date,
    'measurements', p_measurements
  )::text);
  v_replay := public.ai_write_replay(
    v_token.id, nullif(btrim(coalesce(p_client_request_id, '')), ''),
    'log_measurements', v_fingerprint
  );
  if v_replay is not null then
    return v_replay;
  end if;

  for v_item in select * from jsonb_array_elements(p_measurements)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'HET_VALIDATION: cada medida deve ser um objeto {type, value, unit?, notes?}.';
    end if;

    v_type := btrim(coalesce(v_item ->> 'type', ''));

    -- Faixa plausível e unidade por tipo (espelho do front).
    select meta.unit, meta.min_value, meta.max_value
      into v_expected_unit, v_min, v_max
    from (values
      ('weight', 'kg', 20::numeric, 400::numeric),
      ('arm_right', 'cm', 10::numeric, 80::numeric),
      ('arm_left', 'cm', 10::numeric, 80::numeric),
      ('chest', 'cm', 40::numeric, 200::numeric),
      ('waist', 'cm', 30::numeric, 250::numeric),
      ('hip', 'cm', 40::numeric, 250::numeric),
      ('thigh_right', 'cm', 20::numeric, 120::numeric),
      ('thigh_left', 'cm', 20::numeric, 120::numeric),
      ('calf_right', 'cm', 15::numeric, 80::numeric),
      ('calf_left', 'cm', 15::numeric, 80::numeric),
      ('neck', 'cm', 20::numeric, 80::numeric),
      ('body_fat', '%', 2::numeric, 70::numeric)
    ) as meta(type, unit, min_value, max_value)
    where meta.type = v_type;

    if v_expected_unit is null then
      if v_type in ('arm', 'thigh', 'calf') then
        raise exception 'HET_VALIDATION: "%" é o tipo antigo sem lado. Registre por lado: %_right e/ou %_left.', v_type, v_type, v_type;
      end if;
      raise exception 'HET_VALIDATION: tipo de medida desconhecido: "%". Tipos: weight, arm_right, arm_left, chest, waist, hip, thigh_right, thigh_left, calf_right, calf_left, neck, body_fat.', v_type;
    end if;
    if v_type = any (v_seen) then
      raise exception 'HET_VALIDATION: tipo "%" repetido no mesmo registro.', v_type;
    end if;
    v_seen := v_seen || v_type;

    if jsonb_typeof(v_item -> 'value') is distinct from 'number' then
      raise exception 'HET_VALIDATION: value de "%" deve ser um número.', v_type;
    end if;
    v_value := (v_item ->> 'value')::numeric;
    if v_value < v_min or v_value > v_max then
      raise exception 'HET_VALIDATION: % fora da faixa esperada (%–% %). Confira o valor.', v_type, v_min, v_max, v_expected_unit;
    end if;

    v_unit := nullif(btrim(coalesce(v_item ->> 'unit', '')), '');
    if v_unit is not null and v_unit <> v_expected_unit then
      raise exception 'HET_VALIDATION: unidade de "%" deve ser "%", não "%".', v_type, v_expected_unit, v_unit;
    end if;

    -- notes ausente mantém a observação existente no upsert; notes
    -- presente (inclusive null) substitui, como na tela.
    v_notes := case
      when v_item ? 'notes'
        then nullif(btrim(coalesce(v_item ->> 'notes', '')), '')
      else null
    end;
    if v_notes is not null and char_length(v_notes) > 500 then
      raise exception 'HET_VALIDATION: notes de "%" passa de 500 caracteres.', v_type;
    end if;

    select * into v_previous
    from public.body_measurements
    where user_id = v_token.user_id
      and measurement_type = v_type
      and local_date = v_local_date;

    insert into public.body_measurements (
      user_id, measurement_type, value, unit, local_date, notes,
      source, source_token_id, source_token_name
    ) values (
      v_token.user_id, v_type, v_value, v_expected_unit, v_local_date,
      v_notes, 'agent', v_token.id, v_token.name
    )
    on conflict (user_id, measurement_type, local_date)
    do update set
      value = excluded.value,
      unit = excluded.unit,
      notes = case
        when v_item ? 'notes' then excluded.notes
        else public.body_measurements.notes
      end,
      source = 'agent',
      source_token_id = excluded.source_token_id,
      source_token_name = excluded.source_token_name
    returning * into v_row;

    v_items := v_items || jsonb_build_object(
      'id', v_row.id,
      'type', v_row.measurement_type,
      'value', v_row.value,
      'unit', v_row.unit,
      'notes', v_row.notes,
      'replaced', v_previous.id is not null,
      'previous', case
        when v_previous.id is null then null
        else jsonb_build_object(
          'value', v_previous.value,
          'unit', v_previous.unit,
          'notes', v_previous.notes,
          'source', v_previous.source,
          'source_token_name', v_previous.source_token_name
        )
      end
    );
  end loop;

  v_result := jsonb_build_object(
    'date', to_char(v_local_date, 'YYYY-MM-DD'),
    'measurements', v_items,
    'source', 'agent',
    'source_token_name', v_token.name,
    'idempotent_replay', false,
    'message', 'Medidas registradas e marcadas como vindas do agente. Itens com replaced=true sobrescreveram um registro da mesma data — avise o usuário do valor anterior.'
  );

  if nullif(btrim(coalesce(p_client_request_id, '')), '') is not null then
    insert into public.ai_write_requests (
      token_id, user_id, client_request_id, tool,
      request_fingerprint, result
    ) values (
      v_token.id, v_token.user_id, btrim(p_client_request_id),
      'log_measurements', v_fingerprint, v_result
    );
  end if;

  return v_result;
end;
$$;

comment on function public.ai_log_measurements(text, date, jsonb, text) is
  'Gateway write_logs: registra medidas com upsert por (tipo, data), devolve o valor anterior substituído e marca a origem do agente. Idempotência opcional por client_request_id. Só service_role.';

revoke execute on function public.ai_log_measurements(text, date, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.ai_log_measurements(text, date, jsonb, text)
  to service_role;

-- ---------------------------------------------------------------------
-- Leitura passa a mostrar a origem (list_activities/list_measurements)
-- ---------------------------------------------------------------------
-- Mesmas RPCs da Fase 1, agora com source/source_token_name por
-- item, para o agente distinguir o que ele registrou do manual.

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
          'notes', pg.notes,
          'source', pg.source,
          'source_token_name', pg.source_token_name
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
          'notes', pg.notes,
          'source', pg.source,
          'source_token_name', pg.source_token_name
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

-- ---------------------------------------------------------------------
-- Retenção da idempotência: 90 dias, rotina semanal
-- ---------------------------------------------------------------------

create or replace function public.cleanup_ai_write_requests(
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
  delete from public.ai_write_requests
  where created_at < now() - make_interval(days => p_older_than_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.cleanup_ai_write_requests(int) is
  'Apaga registros de idempotência do write_logs mais antigos que p_older_than_days (padrão 90). Só rotina semanal/administração.';

revoke execute on function public.cleanup_ai_write_requests(int)
  from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'cleanup-ai-write-requests'
  ) then
    perform cron.unschedule('cleanup-ai-write-requests');
  end if;
end;
$$;

-- Domingo 04:50 UTC, depois das limpezas das migrations 0006/0008/0009.
select cron.schedule(
  'cleanup-ai-write-requests',
  '50 4 * * 0',
  $$select public.cleanup_ai_write_requests(90)$$
);
