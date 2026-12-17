# Evolução por exercício

Tela `/evolucao` (atalho na home e no Histórico; detalhe também a
partir do exercício numa sessão do histórico) com a progressão de cada
exercício ao longo das sessões concluídas.

## Regras

- Só entram **séries concluídas de trabalho** (`is_completed`,
  `set_type = 'working'`) de **sessões concluídas** — cancelada, em
  andamento, aquecimento e série não marcada ficam fora.
- Cada `exercise_id` tem a própria evolução: alternativa/substituto
  não mistura com o exercício original. O título é o snapshot de nome
  mais recente.
- Um ponto por sessão, ordenado pela **data do treino**
  (`local_date` + `started_at`): sessão retroativa entra no ponto
  certo da curva. O mesmo exercício duas vezes na mesma sessão vira um
  ponto só, com todas as séries.
- Métricas conforme o exercício:
  - com carga: **carga máxima** (padrão), **volume**
    (Σ carga × reps) e **1RM estimado** (Epley, rotulado como
    estimativa);
  - por tempo (prancha): maior tempo e tempo total;
  - peso do corpo: mais reps numa série e reps totais.
- Exercício unilateral: linhas **direito × esquerdo** no mesmo
  gráfico (mais "Ambos" se houver série bilateral antiga).
- Resumo com recorde pessoal (primeira data em que foi alcançado),
  última sessão e variação vs. anterior/desde a primeira; lista das
  sessões com as séries e link para o histórico.
- Sem migration: `session_exercises`/`session_sets` já têm tudo. A
  busca pagina (1000 linhas) e consulta em lotes de IDs para o
  histórico não estourar o limite padrão do PostgREST.

## Arquivos

- `evolution-utils.ts` — agregação e métricas puras (testadas)
- `evolution-api.ts` / `evolution-hooks.ts` — busca no Supabase
- `EvolutionPages.tsx` — lista com busca e detalhe do exercício
- `EvolutionChart.tsx` — Recharts, carregado com `React.lazy`
