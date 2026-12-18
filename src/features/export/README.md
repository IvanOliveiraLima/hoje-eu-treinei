# Exportação de dados

Seção "Exportar dados" em Ajustes (`ExportSettings.tsx`): backup
completo em JSON e CSVs de treinos/medidas/atividades para planilha.
No detalhe de uma ficha, "Exportar ficha" (`ExportPlanButton.tsx`)
exporta só aquela ficha, no formato de importação (reimportável).
É o backup do usuário — o plano gratuito do Supabase não tem backup
automático. Formato documentado em `docs/EXPORT.md`.

- `export-utils.ts` — funções puras: montagem do backup aninhado
  (ids preservados, sessões canceladas incluídas), CSV pt-BR
  (`;`, BOM UTF-8, decimal com vírgula, escape), nomes de arquivo e
  resumo de contagem.
- `export-api.ts` — leitura paginada de todas as tabelas do usuário
  (PostgREST corta em 1000 linhas); RLS limita ao dono, exercícios
  do sistema vêm junto porque as prescrições apontam para eles.
- `plan-export.ts` — conversão pura da versão atual da ficha para o
  formato de importação (`formatVersion` 1), slug e nome do arquivo;
  teste de ida e volta contra o schema de `plan-import`.
- Entrega (`export-delivery.ts`, compartilhada): Web Share API com
  arquivo quando disponível (guardar no Drive/arquivos é o uso real
  no celular), fallback para download via Blob; cancelar o
  compartilhamento não baixa nada.
- A busca é reaproveitada entre exportações na mesma visita à tela.
- Restauração do backup ainda não existe: export é backup/planilha,
  importar de volta é futuro.
