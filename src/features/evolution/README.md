# Evolução por exercício

Tela `/evolucao` (atalho na home e no Histórico; detalhe também a
partir do exercício numa sessão do histórico) com a progressão de cada
exercício ao longo das sessões concluídas.

## Regras

- A lista é agrupada por **ficha ativa → divisão (A, B, C…) →
  exercícios na ordem da prescrição** da versão atual, em seções
  recolhíveis (começam expandidas; buscando, tudo abre). Exercício
  prescrito em mais de uma divisão/ficha aparece em cada lugar, com o
  mesmo detalhe. Prescrito ainda sem registro aparece esmaecido como
  "sem registro ainda", tocável para o estado vazio do detalhe.
- Exercício com histórico mas fora das fichas atuais (ficha
  antiga/arquivada, removido numa edição, alternativa executada) fica
  na seção final **"Fora das fichas atuais"** — nada some da tela.
  Alternativa prescrita não entra no grupo (só o exercício principal é
  prescrição); sem ficha nenhuma, a lista é só essa seção, intitulada
  "Exercícios registrados". A busca casa exercício, ficha e divisão
  (código, nome e foco) e esconde grupos vazios.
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
