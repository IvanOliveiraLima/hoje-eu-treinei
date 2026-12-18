-- HojeEuTreinei — limpeza de sessões canceladas
--
-- Sessão cancelada é ruído (engano, teste, treino iniciado sem querer):
-- já não aparece no Histórico e agora também não fica no banco para
-- sempre. Política de retenção: canceladas há mais de 7 dias são
-- apagadas por uma rotina semanal (pg_cron, domingo 04:00 UTC), e o
-- usuário pode disparar a mesma limpeza na hora em Ajustes.
--
-- Campo de corte: updated_at (quando a sessão foi cancelada — o
-- trigger set_updated_at carimba a mudança de status). NÃO usamos
-- finished_at porque cancelamento retroativo grava finished_at no
-- meio-dia do dia do treino, o que tornaria a sessão elegível na hora;
-- nem created_at, que é a criação, não o cancelamento.
--
-- Filhos caem por cascade: session_exercises referencia
-- workout_sessions (id, user_id) on delete cascade e session_sets
-- referencia session_exercises (id, user_id) on delete cascade
-- (migration 0001). Apagar a sessão apaga exercícios e séries dela.
--
-- Segurança:
-- - cleanup_cancelled_sessions (rotina geral, todos os usuários) é
--   security definer e tem o execute revogado de public/anon/
--   authenticated: só roda pelo pg_cron (usuário postgres) ou por
--   quem administra o banco. Nenhum usuário logado apaga dado alheio.
-- - cleanup_my_cancelled_sessions (botão em Ajustes) é security
--   invoker, exige auth.uid() e apaga só as canceladas do próprio
--   usuário, com o mesmo corte de 7 dias. O RLS continua valendo.
--
-- pg_cron no Supabase: a extensão é instalada no schema pg_catalog
-- (create extension ... with schema pg_catalog) e os jobs vivem em
-- cron.job, executando como o usuário que agendou (postgres, via
-- migration). O agendamento abaixo é idempotente: se já houver job
-- com o mesmo nome, ele é removido antes de reagendar, então rodar a
-- migration de novo não duplica a rotina.
--
-- Ordem de publicação: aplicar esta migration ANTES de publicar o
-- front com o botão "Limpar canceladas agora" em Ajustes, pois ele
-- chama cleanup_my_cancelled_sessions. O front antigo não é afetado.

-- Rotina geral: apaga canceladas de todos os usuários além da
-- retenção e devolve quantas foram apagadas.
create or replace function public.cleanup_cancelled_sessions(
  p_older_than_days int default 7
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted int;
begin
  if p_older_than_days is null or p_older_than_days < 0 then
    raise exception 'p_older_than_days precisa ser maior ou igual a zero.';
  end if;

  delete from public.workout_sessions
  where status = 'cancelled'
    and updated_at < now() - make_interval(days => p_older_than_days);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.cleanup_cancelled_sessions(int) is
  'Apaga sessões canceladas há mais de p_older_than_days dias (corte por updated_at) de todos os usuários. Só para a rotina semanal (pg_cron) e administração do banco.';

revoke execute on function public.cleanup_cancelled_sessions(int)
  from public, anon, authenticated;

-- Limpeza manual do próprio usuário (botão em Ajustes), mesmo corte.
create or replace function public.cleanup_my_cancelled_sessions()
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted int;
begin
  if auth.uid() is null then
    raise exception 'É preciso estar logado para limpar as sessões canceladas.';
  end if;

  delete from public.workout_sessions
  where user_id = auth.uid()
    and status = 'cancelled'
    and updated_at < now() - interval '7 days';

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.cleanup_my_cancelled_sessions() is
  'Apaga as sessões canceladas há mais de 7 dias do usuário logado e devolve quantas foram apagadas.';

revoke execute on function public.cleanup_my_cancelled_sessions()
  from public, anon;
grant execute on function public.cleanup_my_cancelled_sessions()
  to authenticated;

-- Agendamento semanal: domingo 04:00 UTC (01:00 em Fortaleza).
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (
    select 1 from cron.job where jobname = 'cleanup-cancelled-sessions'
  ) then
    perform cron.unschedule('cleanup-cancelled-sessions');
  end if;
end;
$$;

select cron.schedule(
  'cleanup-cancelled-sessions',
  '0 4 * * 0',
  $$select public.cleanup_cancelled_sessions(7)$$
);
