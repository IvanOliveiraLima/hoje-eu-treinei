# measurements

Peso e medidas corporais (`/medidas`, item próprio da barra
inferior e atalho "Registrar medidas" na home): registro rápido por data — peso, braço,
coxa e panturrilha com lado direito e esquerdo separados (pares lado
a lado no formulário, preenchimento independente), peito, cintura,
quadril, pescoço e % de gordura, preenchendo só o que foi medido —
com gráfico Recharts (carregado lazy) por métrica; membro mostra
direito × esquerdo no mesmo gráfico, com a diferença atual entre os
lados no resumo, para acompanhar a proporção.
média móvel de 7 dias no peso, meta de peso opcional salva no
aparelho (`localStorage`, sem valor padrão no código), resumo de
variação (vs. anterior e vs. ~30 dias/primeiro registro, sem cor de
julgamento) e histórico por dia com editar/excluir.

Um registro por tipo e data: salvar de novo na mesma data atualiza o
existente (tratado em `measurements-api.ts`; a migration
`0004_body_measurements_unique.sql` garante com índice único). Cada
lado é um `measurement_type` próprio (`arm_right`/`arm_left` etc.,
migration `0005_body_measurements_sides.sql` — aplicar antes de
publicar o front que grava os tipos novos); os tipos antigos sem
lado (`arm`, `thigh`, `calf`) continuam aceitos e aparecem como
"(sem lado)", sem lado inventado para registro legado.

Atividades avulsas fora da musculação (tipo, duração, distância
opcional, intensidade e observação) ainda entram numa próxima etapa,
provavelmente nesta mesma pasta.
