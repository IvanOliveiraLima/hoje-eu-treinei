# measurements

Peso e medidas corporais (`/medidas`, atalho na home e link em
Ajustes): registro rápido por data — peso, braço, peito, cintura,
quadril, coxa, panturrilha, pescoço e % de gordura, preenchendo só o
que foi medido — com gráfico Recharts (carregado lazy) por métrica,
média móvel de 7 dias no peso, meta de peso opcional salva no
aparelho (`localStorage`, sem valor padrão no código), resumo de
variação (vs. anterior e vs. ~30 dias/primeiro registro, sem cor de
julgamento) e histórico por dia com editar/excluir.

Um registro por tipo e data: salvar de novo na mesma data atualiza o
existente (tratado em `measurements-api.ts`; a migration
`0004_body_measurements_unique.sql` garante com índice único).

Atividades avulsas fora da musculação (tipo, duração, distância
opcional, intensidade e observação) ainda entram numa próxima etapa,
provavelmente nesta mesma pasta.
