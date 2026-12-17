-- Peso e medidas: um registro por usuário, tipo e data.
--
-- A tela /medidas já trata isso no cliente (salvar na mesma data
-- atualiza o registro existente), mas sem constraint no banco uma
-- corrida ou escrita manual poderia duplicar. Esta migration remove
-- duplicatas eventuais (mantendo a mais recente de cada grupo) e
-- cria o índice único que garante a regra.

delete from public.body_measurements duplicate
using public.body_measurements kept
where duplicate.user_id = kept.user_id
  and duplicate.measurement_type = kept.measurement_type
  and duplicate.local_date = kept.local_date
  and (
    duplicate.measured_at < kept.measured_at
    or (
      duplicate.measured_at = kept.measured_at
      and duplicate.created_at < kept.created_at
    )
    or (
      duplicate.measured_at = kept.measured_at
      and duplicate.created_at = kept.created_at
      and duplicate.id < kept.id
    )
  );

create unique index if not exists body_measurements_user_type_date_unique
  on public.body_measurements (user_id, measurement_type, local_date);
