# history

Histórico como linha do tempo única (`/historico`): sessões de
musculação **concluídas** e atividades avulsas misturadas por data
(mais recente primeiro, agrupadas por dia), cada uma com visual
próprio. Sessão cancelada continua no banco, mas não aparece aqui —
é ruído de engano/teste. O detalhe da sessão (`/historico/:id`)
reaproveita a tela da sessão em modo somente leitura (link direto
para uma cancelada não quebra). Atividade feita não é editável: só
excluir, a partir do próprio card. Exportação JSON/CSV entra numa
próxima etapa.
