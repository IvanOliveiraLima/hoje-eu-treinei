# plans

Fichas de treino versionadas: lista de fichas ativas (`/fichas`),
detalhe com treinos e prescrição de exercícios — séries, faixa de reps
ou tempo, descanso, RIR-alvo, superséries e alternativas
(`/fichas/:id`) —, arquivar ficha, importação em Markdown ou JSON
(`/fichas/importar`): o Markdown humano e tolerante (`plan-markdown.ts`,
erros com número da linha) é convertido para o mesmo payload do JSON,
validado pelo schema em `src/domain/plan-import.ts`, com prévia antes
de gravar via RPC transacional `import_workout_plan` (origem
`import_markdown`/`import_json`, migration 0007; formato em
`docs/IMPORT.md`),
e cadastro/edição manual (`/fichas/nova`, `/fichas/:id/editar` em
`PlanFormPage.tsx` + conversão/validação pura em `plan-form.ts`): o
formulário gera o mesmo payload da importação e salva via RPC
transacional `save_workout_plan` (migration 0003); editar cria uma
nova versão da ficha e preserva sessões passadas. Exercícios são
sugeridos a partir do catálogo (sistema + personalizados) e nomes
novos viram exercícios personalizados, como na importação.
