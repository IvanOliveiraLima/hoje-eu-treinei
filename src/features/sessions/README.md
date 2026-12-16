# sessions

Sessão de treino do dia (`/sessao/:id`): iniciar a partir de um treino da
ficha (cópia transacional via RPC `start_workout_session`, UUID gerado no
cliente), registrar carga/reps/RIR e check por série com pré-preenchimento
da última performance, timer de descanso com vibração, pular exercício,
série extra, observações, finalizar (esforço 1–10 + resumo) ou cancelar.

Offline mínimo: a sessão ativa fica em cache no IndexedDB
(`sessionSnapshots`) e reabre sem internet; edições sem conexão vão para a
fila `pendingMutations` e sincronizam no evento `online` ou ao abrir o
app, com indicador de pendências na tela. Iniciar uma sessão ainda exige
internet (a cópia é uma RPC no servidor) e conflito entre aparelhos é
"última escrita vence". Detalhes e limites em `sync.ts`.

Arquivos: `sessions-api.ts` (consultas), `sessions-hooks.ts` (TanStack
Query), `sync.ts` (fila offline), `session-utils.ts` (funções puras com
testes), `StartWorkoutButton.tsx` e `SessionPage.tsx`. O histórico
(`/historico`) vive em `features/history` e reaproveita a tela da sessão
em modo somente leitura.

Registro retroativo (`/treino-anterior`, a partir da home ou do detalhe da
ficha): escolhe ficha, treino e data (sem futuro) e cria a sessão com
`local_date` daquele dia. A tela da sessão mostra o selo "Registro
retroativo", sem relógio ao vivo nem timer de descanso; ao finalizar,
pede a duração aproximada e realinha `started_at`/`finished_at` para o
dia do treino. Histórico, rotação e "última performance" ordenam pela
data do treino (`local_date`), não pela de criação. Sem migration nova:
o retroativo é reconhecido por `local_date` anterior ao dia de criação.
