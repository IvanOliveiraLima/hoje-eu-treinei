# plans

Fichas de treino versionadas: lista de fichas ativas (`/fichas`),
detalhe com treinos e prescrição de exercícios — séries, faixa de reps
ou tempo, descanso, RIR-alvo, superséries e alternativas
(`/fichas/:id`) —, arquivar ficha e importação em JSON
(`/fichas/importar`) validada pelo schema em `src/domain/plan-import.ts`,
com prévia antes de gravar via RPC transacional `import_workout_plan`.

Editor manual de ficha e importação em Markdown ficam para depois.
