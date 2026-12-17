# activities

Atividades avulsas fora da musculação (corrida, Just Dance, bike…),
na tabela `activity_logs` da migration 0001 — sem migration nova.

- Registrar/editar (`/atividades/nova`, `/atividades/:id/editar`):
  tipo em chips grandes (Corrida, Caminhada, Ciclismo, Just Dance,
  Futebol, Natação, Dança ou Outro em texto livre), data (passado ok,
  futuro barrado), duração digitada como minutos ou "1h30", distância
  opcional em km (vírgula aceita), intensidade opcional
  (leve/moderada/forte) e observações. Erro de rede não apaga o
  formulário.
- Card na home com o resumo da semana atual (segunda a domingo:
  nº de atividades + tempo total) e a última atividade rotulada como
  tal. Atividade **não** interfere na rotação A/B/C/D nem no "último
  treino" de musculação.
- No Histórico, atividades entram na mesma linha do tempo das sessões
  de musculação, agrupadas por data e visualmente distintas (ícone do
  tipo, selo "atividade", borda tracejada), com editar/excluir.
- Sem offline nesta tela (como medidas/evolução): registrar exige
  internet. Sem gráficos por enquanto.
