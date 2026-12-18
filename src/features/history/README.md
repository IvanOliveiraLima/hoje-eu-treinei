# history

Histórico como linha do tempo única (`/historico`): sessões de
musculação **concluídas** e atividades avulsas misturadas por data
(mais recente primeiro, agrupadas por dia), cada uma com visual
próprio. Sessão cancelada não aparece aqui — é ruído de
engano/teste — e é apagada do banco depois de 7 dias (rotina semanal
ou botão em Ajustes; ver migration `0006`). O detalhe da sessão (`/historico/:id`)
reaproveita a tela da sessão em modo somente leitura (link direto
para uma cancelada não quebra). Atividade feita não é editável: só
excluir, a partir do próprio card.
