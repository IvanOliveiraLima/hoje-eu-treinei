# Modelo de dados — HojeEuTreinei

Fonte da verdade executável: as migrations em `supabase/migrations/`
(`0001_initial_schema.sql` com o schema,
`0002_import_workout_plan.sql` com a RPC de importação e
`0003_save_workout_plan.sql` com a RPC de cadastro/edição manual).
Tipos espelhados no front em `src/domain/types.ts`.

## Ideia central

**Ficha é prescrição; sessão é o que aconteceu.** Ao iniciar o treino A,
o app copia a prescrição para uma sessão do dia. Editar a ficha depois
nunca altera o histórico — e cada edição relevante da ficha vira uma nova
versão (ex.: v1 de readaptação, v2 com o plano cheio).

```text
profiles
exercises ──────────────┐
                        │
workout_plans           │
  └─ plan_versions      │
       └─ plan_workouts (A, B, C, D)
            └─ plan_workout_exercises ── plan_workout_exercise_alternatives
                        │ copia ao iniciar (RPC start_workout_session)
workout_sessions        │
  └─ session_exercises ─┘
       └─ session_sets

activity_logs      (corrida, bike, dança…)
body_measurements  (peso, cintura, braço…)
import_batches     (auditoria da importação)
```

## Tabelas

### `profiles`

Perfil do usuário logado: `id` (do Supabase Auth, criado por trigger no
cadastro), nome de exibição e timezone (padrão `America/Fortaleza`).

### `exercises`

Catálogo de exercícios. `user_id` nulo = exercício do sistema (legível
por qualquer autenticado; o seed traz um catálogo genérico); preenchido =
personalizado do usuário. Campos: nome (único por dono, via
`name_normalized`), grupo muscular, equipamento, `load_type`
(`external`, `bodyweight`, `bodyweight_plus`, `assisted`, `duration`),
`is_unilateral`, observações e `archived_at` (arquivar, não apagar).

### `workout_plans` → `plan_versions` → `plan_workouts`

A ficha (`workout_plans`: nome, objetivo, status ativa/arquivada,
`current_version_id`), suas versões numeradas (`plan_versions`: origem
`manual`/`import_json`/`import_markdown`/`ai`, observações) e os treinos
de cada versão (`plan_workouts`: código curto A/B/C/D, nome, foco,
ordem). A FK de `current_version_id` é composta para garantir que a
versão atual pertence à própria ficha e ao próprio dono.

### `plan_workout_exercises` (+ alternativas)

A prescrição de cada exercício num treino: ordem, `group_key` (mesmo
valor em exercícios seguidos = supersérie), séries-alvo, faixa de reps
(`target_reps_min/max`) **ou** tempo-alvo (`target_duration_seconds`,
para prancha e afins), descanso, RIR-alvo e observações.
`plan_workout_exercise_alternatives` guarda os exercícios alternativos
aceitos (ex.: agachamento goblet, no Smith ou leg press).

### `workout_sessions` → `session_exercises` → `session_sets`

A sessão do dia: origem na ficha (versão/treino, anulável), snapshots de
código/nome do treino, `local_date` (data no fuso do usuário, para o
histórico por dia), início/fim, status
(`in_progress`/`completed`/`cancelled`), percepção de esforço e
observações. Sessão cancelada não aparece no Histórico, que mostra
só as concluídas, e tem retenção curta: canceladas há mais de 7 dias
(corte por `updated_at`, que carimba o cancelamento) são apagadas
pela rotina semanal `cleanup_cancelled_sessions` (pg_cron, domingo
04:00 UTC) ou na hora pelo botão em Ajustes
(`cleanup_my_cancelled_sessions`, só as do próprio usuário) —
migration `0006`. Exercícios e séries da sessão caem por cascade.

`session_exercises`: exercício na sessão com snapshot de nome e da
prescrição, status (`pending`/`done`/`skipped`/`substituted`) — trocar
leg press por hack squat no dia registra o que foi feito, sem fingir que
era o prescrito.

`session_sets`: a unidade de verdade do progresso — número da série,
tipo (`warmup`/`working`), lado (`both`/`left`/`right`, para búlgaro e
remada unilateral), reps, carga em kg, RIR, duração quando for por
tempo, check de conclusão e horário.

### `activity_logs`

Atividade avulsa fora da musculação: tipo, data local, duração,
distância opcional (metros), intensidade e observação.

### `body_measurements`

Uma linha por medição: tipo (`weight`, `body_fat`, `waist`, `chest`,
`arm`, `thigh`, `calf`, `hip`, `neck`), valor e unidade coerente com o
tipo (kg, % ou cm, garantido por check), data local e observação.
Flexível sem virar JSON bagunçado; gráfico sai direto do índice
`(user_id, measurement_type, local_date)`.

### `import_batches`

Auditoria da importação de fichas: origem, status
(`pending`/`completed`/`failed`), payload bruto, mensagem de erro e a
versão de ficha gerada. É a trilha para quando um agente de IA gerar uma
ficha para importar.

## Regras

- **RLS em tudo:** toda tabela de usuário tem `user_id` e policy "só o
  dono acessa" para `authenticated`. Exercícios do sistema são só
  leitura. A anon key é pública; quem protege é o RLS.
- **FKs compostas `(id, user_id)`:** um registro filho nunca aponta para
  um pai de outro usuário, mesmo com bug no front.
- **UUIDs gerados no cliente** em sessões/exercícios/séries, para
  registrar offline e sincronizar sem duplicar. A fila de pendências
  (`pending_mutations`) vive só no IndexedDB do aparelho.
- **Snapshot em sessão:** nome do exercício e prescrição copiados;
  renomear exercício ou editar ficha não reescreve o passado.
- **Arquivar, não apagar** fichas e exercícios; `on delete` restrito onde
  apagar quebraria o histórico.
- **Unidades fixas no banco:** kg, cm, segundos, metros. Conversão, se um
  dia precisar, é só na tela.
- **Operações transacionais via RPC:** `start_workout_session` copia
  treino → sessão/exercícios/séries-alvo numa transação só (exercício
  unilateral gera uma série por lado) e é idempotente pelo ID da sessão
  vindo do cliente. `import_workout_plan(p_payload)` (migration 0002)
  recebe o JSON já validado no front, cria ficha + versão v1
  (`source = 'import_json'`) + treinos + prescrições + alternativas,
  registra o `import_batches` como concluído, aponta
  `current_version_id` e devolve o id da ficha — tudo ou nada, com
  `security invoker` (o RLS continua valendo). Exercícios casam por
  `name_normalized`, preferindo o do usuário ao do sistema; nome novo
  vira exercício personalizado do usuário.
  `save_workout_plan(p_payload, p_plan_id)` (migration 0003) recebe o
  mesmo payload vindo do formulário manual: sem `p_plan_id` cria a
  ficha; com `p_plan_id` atualiza nome/objetivo e cria a próxima
  versão (`source = 'manual'`), reaproveitando a materialização de
  versão da importação. Ficha arquivada não pode ser editada.
- **Índices para as telas:** histórico por data
  (`workout_sessions(user_id, local_date desc)`), evolução por exercício
  (`session_exercises(user_id, exercise_id)` + séries), medidas por tipo
  e data.

## Fora do MVP (sem quebrar o modelo)

Dieta/alimentação, fotos de progresso, catálogo gigante de exercícios
com vídeos e prescrição detalhada série a série (pirâmide, drop-set) —
esta última entraria como uma tabela de séries prescritas, se um dia
precisar.
