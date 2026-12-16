# sessions

Sessão de treino do dia (`/sessao/:id`): iniciar a partir de um treino da
ficha (cópia transacional via RPC `start_workout_session`, UUID gerado no
cliente), registrar carga/reps/RIR e check por série — ou o exercício inteiro de
uma vez, com desfazer — com pré-preenchimento da última performance,
timer de descanso global, pular exercício, série extra, observações,
finalizar (esforço 1–10 + resumo) ou cancelar.

Timer de descanso (`rest-timer.tsx`): vive no layout, visível em qualquer
tela com atalho para voltar à sessão, e persiste o instante de término
(`endsAt`) no localStorage — minimizar, trocar de app ou reabrir o PWA
recalcula o restante pelo relógio. Alerta em 3/2/1s e forte ao zerar
(`rest-alerts.ts`): vibração, beep WebAudio liga/desliga persistido,
banner pulsante (respeita `prefers-reduced-motion`) e, com a permissão
de notificação concedida, notificação via service worker com
`vibrate` — o caminho que vibra minimizado. Vibração da página não tem
prompt de permissão e o Chrome a bloqueia em background; o card
"Avisos de descanso" em Configurações (`/configuracoes`,
`RestAlertSettings.tsx`) tem "Testar
vibração" com diagnóstico do retorno da chamada e o botão que pede a
permissão de notificação (só a partir do toque, nunca automático; se
bloqueada, orienta a destravar nas configurações). Com o processo
congelado/morto nenhum alerta roda no zero: ao voltar com o descanso
vencido há pouco, alerta e mostra "descanso concluído". iOS não tem
`navigator.vibrate`: ficam beep, notificação e o aviso visual. Sem SW
customizado (`generateSW`), o clique na notificação usa o
comportamento padrão do navegador, sem navegar direto à sessão.

Offline mínimo, com prioridade para o aparelho: toda edição entra
primeiro na fila `pendingMutations` (durável) e só depois tenta a rede;
o snapshot da sessão é gravado na hora (espelho síncrono no localStorage

- IndexedDB) e, ao reabrir, é mesclado por cima da resposta do servidor
  (`session-merge.ts`) — série marcada como feita nunca volta desmarcada
  por refetch, flush ou app morto no meio do envio, e qualquer diferença
  volta para a fila. Sincroniza no evento `online` ou ao abrir o app, com
  indicador de pendências. Iniciar uma sessão ainda exige internet (a
  cópia é uma RPC no servidor) e conflito entre aparelhos é "última
  escrita vence". Detalhes e limites em `sync.ts` e `session-merge.ts`.

Arquivos: `sessions-api.ts` (consultas + snapshot), `sessions-hooks.ts`
(TanStack Query), `sync.ts` (fila offline), `session-merge.ts`
(reconciliação aparelho × servidor), `rest-timer.tsx` (timer global), `rest-alerts.ts` (vibração/beep/
notificação), `RestAlertSettings.tsx` (card de diagnóstico em Configurações),
`session-utils.ts` (funções puras com testes), `StartWorkoutButton.tsx`
e `SessionPage.tsx`. O histórico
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
