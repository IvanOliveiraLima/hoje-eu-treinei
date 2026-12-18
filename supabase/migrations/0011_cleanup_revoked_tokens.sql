-- HojeEuTreinei — limpeza de tokens revogados + retenção transparente
--
-- Pedido do Ivan (2026-12-18): o log de chamadas já tinha retenção
-- de 90 dias (migration 0008), mas tokens revogados ficavam para
-- sempre na lista. Agora token revogado há mais de 30 dias é
-- apagado por rotina semanal — sem apagar o histórico que ele
-- gerou:
--
--   * Snapshot de nome: plan_proposals.proposed_by_name e
--     api_audit_log.token_name guardam o nome do agente na hora do
--     registro (mesmo espírito de source_token_name da 0010). As
--     linhas existentes são preenchidas via join com api_tokens e
--     as RPCs de escrita passam a gravar o snapshot.
--   * As FKs compostas (token_id, user_id) de plan_proposals e
--     api_audit_log deixam de ser `on delete cascade` e viram
--     `on delete set null (token_id)`, com token_id nullable:
--     apagar o token zera a referência, proposta e log sobrevivem.
--   * Leituras usam coalesce(snapshot, nome atual do token,
--     'agente removido') e left join — proposta/log de token já
--     limpo continua aparecendo, com o nome da época.
--   * cleanup_revoked_api_tokens(30) + pg_cron semanal domingo
--     04:55 UTC, depois das outras limpezas (04:00 sessões
--     canceladas, 04:30 auditoria, 04:45 propostas expiradas,
--     04:50 idempotência). ai_write_requests segue em cascade:
--     token revogado não repete chamada, então a linha de
--     idempotência dele não tem mais uso.
--
-- Ordem de publicação: aplicar esta migration ANTES do front com
-- a nota de retenção. Gateway não muda (as RPCs mantêm assinatura).

-- ---------------------------------------------------------------------
-- Snapshots de nome + backfill
-- ---------------------------------------------------------------------

alter table public.plan_proposals
  add column if not exists proposed_by_name text
    check (proposed_by_name is null
      or char_length(btrim(proposed_by_name)) between 1 and 80);

alter table public.api_audit_log
  add column if not exists token_name text
    check (token_name is null
      or char_length(btrim(token_name)) between 1 and 80);

update public.plan_proposals pp
set proposed_by_name = t.name
from public.api_tokens t
where t.id = pp.token_id and t.user_id = pp.user_id
  and pp.proposed_by_name is null;

update public.api_audit_log a
set token_name = t.name
from public.api_tokens t
where t.id = a.token_id and t.user_id = a.user_id
  and a.token_name is null;

-- ---------------------------------------------------------------------
-- FKs: cascade -> set null (token_id), token_id nullable
-- ---------------------------------------------------------------------
-- Os nomes automáticos das constraints compostas seriam
-- plan_proposals_token_id_user_id_fkey e
-- api_audit_log_token_id_user_id_fkey, mas a busca em pg_constraint
-- não depende disso: derruba qualquer FK de token_id para
-- api_tokens nas duas tabelas e recria com set null.

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select con.conname, rel.relname
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class rel on rel.oid = con.conrelid
    join pg_catalog.pg_namespace ns on ns.oid = rel.relnamespace
    join pg_catalog.pg_class ref on ref.oid = con.confrelid
    where con.contype = 'f'
      and ns.nspname = 'public'
      and rel.relname in ('plan_proposals', 'api_audit_log')
      and ref.relname = 'api_tokens'
  loop
    execute format(
      'alter table public.%I drop constraint %I',
      v_constraint.relname, v_constraint.conname
    );
  end loop;
end;
$$;

alter table public.plan_proposals
  alter column token_id drop not null;
alter table public.api_audit_log
  alter column token_id drop not null;

alter table public.plan_proposals
  add constraint plan_proposals_token_id_user_id_fkey
  foreign key (token_id, user_id)
  references public.api_tokens (id, user_id)
  on delete set null (token_id);

alter table public.api_audit_log
  add constraint api_audit_log_token_id_user_id_fkey
  foreign key (token_id, user_id)
  references public.api_tokens (id, user_id)
  on delete set null (token_id);

-- Grants/RLS não mudam: select do dono nas duas tabelas já cobre as
-- colunas novas (grant é na tabela, não por coluna).

-- ---------------------------------------------------------------------
-- Escrita gravando o snapshot
-- ---------------------------------------------------------------------
-- ai_authorize e ai_record_rejected são as únicas portas de escrita
-- do audit log; ai_propose_plan é a única de plan_proposals.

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

  insert into public.api_audit_log (
    user_id, token_id, token_name, tool, scope, status
  )
  values (
    v_token.user_id, v_token.id, v_token.name,
    left(p_tool, 80), p_scope, 'ok'
  );

  return v_token;
end;
$$;

comment on function public.ai_authorize(text, text, text) is
  'Uso interno do gateway: valida hash/estado/escopo, aplica rate limit por token, atualiza last_used_at e audita (com snapshot do nome do token). Só service_role.';

revoke execute on function public.ai_authorize(text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_authorize(text, text, text)
  to service_role;

-- A versão de 3 argumentos (Fase 1) delega para esta.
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

  insert into public.api_audit_log (
    user_id, token_id, token_name, tool, scope, status
  )
  values (
    v_token.user_id, v_token.id, v_token.name,
    left(p_tool, 80), p_scope, p_status
  );
  return true;
end;
$$;

revoke execute on function public.ai_record_rejected(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ai_record_rejected(text, text, text, text)
  to service_role;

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
    user_id, token_id, proposed_by_name, target_plan_id,
    payload, title, summary, rationale
  ) values (
    v_token.user_id, v_token.id, v_token.name, p_target_plan_id,
    p_payload, v_title, v_summary, v_rationale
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
  'Gateway: cria proposta de ficha (escopo propose), com snapshot do nome do agente. Não altera nenhuma ficha; o usuário aprova no app. Só service_role.';

revoke execute on function public.ai_propose_plan(text, jsonb, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_propose_plan(text, jsonb, text, text, text, uuid)
  to service_role;

-- ---------------------------------------------------------------------
-- Leituras com snapshot (left join: token já limpo não some)
-- ---------------------------------------------------------------------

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
        'token_name', coalesce(a.token_name, t.name, 'agente removido'),
        'token_prefix', t.token_prefix,
        'tool', a.tool,
        'scope', a.scope,
        'status', a.status,
        'created_at', a.created_at
      ) as item
    from public.api_audit_log a
    left join public.api_tokens t
      on t.id = a.token_id and t.user_id = a.user_id
    where a.user_id = v_user_id
    order by a.created_at desc
    limit v_limit
  ) listed;

  return v_result;
end;
$$;

comment on function public.list_my_api_audit_log(int) is
  'Últimas chamadas dos agentes do usuário logado (ferramenta, escopo, status, quando), sem payload. Nome do agente vem do snapshot; token já limpo não some do log.';

revoke execute on function public.list_my_api_audit_log(int)
  from public, anon;
grant execute on function public.list_my_api_audit_log(int)
  to authenticated;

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
        'proposed_by',
          coalesce(pp.proposed_by_name, t.name, 'agente removido'),
        'created_at', pp.created_at,
        'expires_at', pp.expires_at,
        'decided_at', pp.decided_at,
        'resulting_plan_id', pp.resulting_plan_id,
        'resulting_version_number', pp.resulting_version_number
      ) as item
    from public.plan_proposals pp
    left join public.api_tokens t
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
        'proposed_by',
          coalesce(pp.proposed_by_name, t.name, 'agente removido'),
        'token_prefix', t.token_prefix,
        'created_at', pp.created_at,
        'expires_at', pp.expires_at,
        'decided_at', pp.decided_at,
        'resulting_plan_id', pp.resulting_plan_id,
        'resulting_version_number', pp.resulting_version_number
      ) as item
    from public.plan_proposals pp
    left join public.api_tokens t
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
  'Propostas de ficha do usuário logado (pendentes primeiro, depois recentes decididas), sem o payload. Nome do agente vem do snapshot.';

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
    'proposed_by',
      coalesce(pp.proposed_by_name, t.name, 'agente removido'),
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
  left join public.api_tokens t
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
  'Detalhe de uma proposta do usuário logado, com o payload para a tela de revisão/diff. Nome do agente vem do snapshot.';

revoke execute on function public.get_my_plan_proposal(uuid)
  from public, anon;
grant execute on function public.get_my_plan_proposal(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- Limpeza de tokens revogados: 30 dias, rotina semanal
-- ---------------------------------------------------------------------
-- Propostas, log de chamadas e registros via agente sobrevivem
-- (FK set null + snapshot de nome). Linhas de idempotência
-- (ai_write_requests) caem em cascade de propósito.

create or replace function public.cleanup_revoked_api_tokens(
  p_older_than_days int default 30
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

  delete from public.api_tokens
  where revoked_at is not null
    and revoked_at < now() - make_interval(days => p_older_than_days);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.cleanup_revoked_api_tokens(int) is
  'Apaga tokens de integração revogados há mais de p_older_than_days dias (padrão 30). Propostas/log/registros sobrevivem com snapshot do nome. Só rotina semanal/administração.';

revoke execute on function public.cleanup_revoked_api_tokens(int)
  from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'cleanup-revoked-api-tokens'
  ) then
    perform cron.unschedule('cleanup-revoked-api-tokens');
  end if;
end;
$$;

-- Domingo 04:55 UTC (01:55 em Fortaleza), depois das limpezas das
-- migrations 0006/0008/0009/0010.
select cron.schedule(
  'cleanup-revoked-api-tokens',
  '55 4 * * 0',
  $$select public.cleanup_revoked_api_tokens(30)$$
);
