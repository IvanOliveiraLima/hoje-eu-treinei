# sessions

Sessão de treino do dia: iniciar a partir de um treino da ficha (cópia
transacional via RPC `start_workout_session`), registrar carga/reps/RIR
e check por série, pular ou substituir exercício, finalizar/cancelar.
Offline mínimo: alterações vão para a fila `pending_mutations` (Dexie)
e sincronizam quando a conexão voltar.
