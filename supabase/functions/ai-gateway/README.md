# ai-gateway — integração com IA (leitura + propostas de ficha)

Edge Function que expõe os dados de treino do usuário para um agente
de IA externo, com token pessoal gerado em **Ajustes → Integração
com IA**. Desenho completo em
[`docs/AI_INTEGRATION.md`](../../../docs/AI_INTEGRATION.md).

- `index.ts` — casca Deno: adapta `Request`/`Response` e chama as
  RPCs `ai_*` via PostgREST com a chave de serviço (injetada pelo
  Supabase, nunca exposta).
- `handler.ts` — lógica pura e testável: roteamento REST/MCP,
  autenticação por token (SHA-256 antes de ir ao banco),
  mapeamento de erros. Testes em
  `src/features/ai-integration/gateway-handler.test.ts`.

## Pré-requisitos

1. Migrations `0008_ai_tokens_read.sql` e
   `0009_ai_plan_proposals.sql` aplicadas (tabelas
   `api_tokens`/`api_audit_log`/`plan_proposals` e RPCs `ai_*`).
2. `verify_jwt = false` para esta função (já está em
   `supabase/config.toml`): o agente autentica com o token pessoal
   `het_...`, não com JWT do Supabase Auth.

## Deploy

```bash
supabase functions deploy ai-gateway
```

Sem segredos extras para configurar: a função usa `SUPABASE_URL` e
a chave de serviço que o Supabase injeta no ambiente
(`SUPABASE_SERVICE_ROLE_KEY` ou `SUPABASE_SECRET_KEYS`).

Ordem de publicação: **migration → deploy desta função → front**
(Fase 1: 0008; Fase 2: 0009). A seção em Ajustes chama as RPCs de
gestão/revisão; o gateway chama as RPCs `ai_*`.

## Testar com curl

Gere um token em Ajustes → Integração com IA e use no lugar de
`het_SEU_TOKEN` (não cole token real em script versionado):

```bash
BASE="https://SEU-PROJETO.supabase.co/functions/v1/ai-gateway"
TOKEN="het_SEU_TOKEN"

# Saúde (sem autenticação, sem dados)
curl "$BASE/health"

# REST: resumo da semana
curl "$BASE/v1/weekly-summary" -H "Authorization: Bearer $TOKEN"

# REST: últimas sessões concluídas
curl "$BASE/v1/sessions?limit=5" -H "Authorization: Bearer $TOKEN"

# MCP: listar ferramentas
curl -X POST "$BASE/mcp" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# MCP: chamar weekly_summary
curl -X POST "$BASE/mcp" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"weekly_summary","arguments":{}}}'
```

## Propostas de ficha (escopo `propose`)

Token com escopo `propose` (sempre junto de `read`; token antigo só
de leitura não propõe — gere um novo em Ajustes → Integração com
IA) pode propor uma ficha nova ou nova versão de uma ficha
existente. Nada muda direto: a proposta nasce `pending`, aparece em
card na Home e em Fichas, e só vira ficha/versão com a aprovação do
usuário no app. Máximo de 5 pendentes por usuário; expiram em 30
dias. O gateway aceita só o payload JSON do formato de importação
(`formatVersion 1`) — Markdown continua sendo para o usuário colar
em Fichas → Importar.

```bash
# REST: propor nova versão (target_plan_id opcional; sem ele, ficha nova)
curl -X POST "$BASE/v1/proposals" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"title":"Nova versão","summary":"Mais volume de braço","rationale":"Evolução estagnada","target_plan_id":"UUID-DA-FICHA","payload":{"formatVersion":1,"name":"Hipertrofia","workouts":[{"code":"A","name":"Superiores","exercises":[{"exercise":"Supino reto","sets":4,"repsMin":8,"repsMax":12}]}]}}'

# REST: listar propostas e status
curl "$BASE/v1/proposals?limit=5" -H "Authorization: Bearer $TOKEN"

# MCP: ferramentas propose_plan e list_my_proposals (tools/call)
```

Erros: `401` token ausente/inválido/revogado, `403` escopo
insuficiente, `429` rate limit (60/min, 1000/dia por token), `404`
não encontrado, `400` parâmetro inválido. Corpo de erro REST:
`{ "error": { "code": "HET_...", "message": "..." } }`.
