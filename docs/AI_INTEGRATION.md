# Integração com IA — desenho

Documento de desenho (pós-MVP). **Fases 1, 2 e 3 implementadas**
(tokens + leitura via MCP/REST, propostas de ficha com aprovação
no app e registro de atividade/medida com marcação de origem —
ver "Status da Fase 1", "Status da Fase 2" e "Status da Fase 3"
no fim). OAuth 2.1 segue como evolução futura. Prioridade
definida com o Ivan: integração com IA primeiro, depois melhorias
visuais e relatórios. A ponte manual de hoje — exportar JSON/CSV
([`EXPORT.md`](EXPORT.md)) e importar ficha em Markdown/JSON
([`IMPORT.md`](IMPORT.md)) — continua existindo; a integração é o
agente acessar direto, com permissão do usuário, sem copiar e colar
arquivo.

## Decisões (2026-12-18)

Decisões tomadas com o Ivan em 2026-12-18:

- **Token pessoal com escopos, revogável**, gerado pelo usuário em
  Ajustes.
- **API fina + servidor MCP por cima**, mesma lógica nos dois.
- **O agente não altera a ficha direto.** Ele cria uma _proposta_
  (rascunho) e o usuário aprova ou recusa no app. Leitura é livre
  com o token; escrita em ficha passa pelo ok do usuário.
- **Token sem expiração por padrão**; o usuário revoga manualmente
  quando quiser. `expires_at` continua opcional no modelo, mas a
  UX de criação não exige validade.
- **Proposta pendente aparece em card na Home e na tela de
  Fichas** (além de Ajustes), para não ficar esquecida.
- **`write_logs` entra**: o agente pode registrar atividade avulsa
  e medida corporal, com escopo próprio e marcação de origem.
- **Vários tokens por usuário, um por agente**, com escopos
  distintos — revogar um não afeta os outros.

## Objetivos e não-objetivos

Objetivos:

- Um agente externo (o do Ivan ou o de outro usuário) ler fichas,
  sessões, evolução, medidas e atividades para acompanhar o treino:
  check-in semanal com dados reais, sugestão de progressão de carga,
  análise de consistência.
- O agente propor uma ficha nova ou uma nova versão de uma ficha
  existente, com justificativa, para aprovação no app.
- Funcionar com qualquer cliente MCP/REST que aceite header de
  autenticação — sem amarrar o app a um fornecedor de IA.

Não-objetivos:

- **IA dentro do app**: sem chat embutido, sem chamada a modelo a
  partir do front, sem chave de API de IA no projeto. O agente é
  externo e traz o próprio modelo.
- O agente apagar dados, alterar histórico ou aprovar a própria
  proposta (ver escopos).
- Substituir exportação/importação manual: elas seguem como backup
  e ponte universal.

## Arquitetura

```text
Agente de IA (MCP ou REST)
  │  Authorization: Bearer het_...   (token pessoal do usuário)
  ▼
Supabase Edge Function "ai-gateway" (Deno, verify_jwt = false)
  ├─ POST /mcp        MCP remoto (Streamable HTTP, endpoint único)
  └─ /v1/...          REST simples, mesmos handlers
  │  valida token + escopo, chama RPC com service_role
  ▼
Postgres
  ├─ RPCs security definer: validam token/escopo, forçam user_id
  ├─ api_tokens / plan_proposals / api_audit_log (novas)
  └─ tabelas atuais (RLS continua valendo para o front)
```

- **Gateway único**: uma Edge Function serve MCP e REST chamando os
  mesmos handlers internos. MCP é o caminho principal (é o padrão
  que agentes falam); REST é o fallback simples e depurável.
- **`verify_jwt = false` com autenticação própria**: o agente não
  tem sessão do Supabase Auth; ele apresenta o token pessoal. A
  função valida o token antes de qualquer coisa e rejeita o resto.
- **Lógica de dados em RPCs Postgres `security definer`** que
  recebem o token (ou seu hash), validam existência, revogação,
  expiração e escopo, derivam o `user_id` do token e filtram tudo
  por ele. **Nunca confiar em `user_id` vindo do corpo da
  requisição** — ele nem faz parte do contrato.
- **`service_role` só dentro da função/RPC**, nunca exposta ao
  agente, ao front ou ao repositório (regra que já vale hoje, ver
  [`ARCHITECTURE.md`](ARCHITECTURE.md)). O front continua falando
  direto com o Supabase via anon key + JWT + RLS, sem mudança.
- Respostas **compactas e paginadas**, pensadas para contexto de
  LLM: resumo antes de detalhe, limite padrão baixo (ex.: 20 itens)
  com cursor/`offset`, campos enxutos (sem ids internos quando um
  nome resolve).

### Alternativa considerada: Cloudflare Worker

O front já vive na Cloudflare Pages, então um Worker seria natural.
Prós: cold start menor, deploy junto do front, bom para MCP remoto.
Contras: novo segredo para gerenciar (a `service_role` ou uma
credencial de banco fora do Supabase), mais um deploy para operar e
a lógica de validação longe dos dados. **Edge Function primeiro**:
fica perto do banco, usa os segredos que o Supabase já injeta e não
cria superfície nova de operação. Se cold start ou limite do plano
free apertarem, migrar o gateway para Worker é trocar a casca — os
handlers e as RPCs não mudam.

### Autenticação: token pessoal agora, OAuth depois

A especificação do MCP prevê OAuth 2.1 para servidores remotos. Na
v1, **token pessoal estático** via `Authorization: Bearer het_...`:
clientes MCP aceitam headers customizados na configuração do
servidor, e o usuário cola o token uma vez. Limite assumido: quem
tem o token age com os escopos dele até revogar — por isso escopo
mínimo por padrão e revogação imediata (ver Segurança); por
decisão de 2026-12-18 o token não expira por padrão. **OAuth 2.1 entra como evolução futura** (não entrou na Fase 3), quando
houver usuários além do Ivan ou clientes que não aceitem header
customizado.

## Modelo de dados novo

Três tabelas, todas com `user_id` e RLS "só o dono" para o front
(o usuário gerencia os próprios tokens e propostas pela tela de
Ajustes). O agente nunca acessa as tabelas direto: só via gateway.

### `api_tokens`

| Campo          | Descrição                                                   |
| -------------- | ----------------------------------------------------------- |
| `id`           | UUID                                                        |
| `user_id`      | Dono do token                                               |
| `name`         | Rótulo do usuário (ex.: "Muse", "agente do notebook")       |
| `token_hash`   | SHA-256 do token — **o token em claro nunca é gravado**     |
| `prefix`       | Prefixo visível para identificar (ex.: `het_a1b2…`)         |
| `scopes`       | `text[]` — subconjunto de `read`, `propose`, `write_logs`   |
| `created_at`   | Criação                                                     |
| `last_used_at` | Último uso (atualizado pelo gateway)                        |
| `expires_at`   | Opcional; nulo = sem expiração (padrão, decisão 2026-12-18) |
| `revoked_at`   | Revogação; preenchido = token morto, sem apagar a linha     |

RLS: o dono lista/cria/revoga os próprios, mas `token_hash` nunca
sai do banco para o front (select sem essa coluna, via view ou
colunas explícitas na query). O token em claro é mostrado **uma
única vez**, na criação.

### `plan_proposals`

| Campo               | Descrição                                               |
| ------------------- | ------------------------------------------------------- |
| `id`                | UUID                                                    |
| `user_id`           | Dono (derivado do token)                                |
| `token_id`          | Token que propôs (auditoria: qual agente)               |
| `target_plan_id`    | Ficha alvo; nulo = proposta de ficha nova               |
| `payload`           | `jsonb` no formato de importação (`formatVersion: 1`)   |
| `title` / `summary` | Título curto e resumo do que muda, escritos pelo agente |
| `rationale`         | Justificativa (por que essa mudança, com base em quê)   |
| `status`            | `pending` / `approved` / `rejected` / `expired`         |
| `created_at`        | Criação                                                 |
| `decided_at`        | Quando o usuário aprovou/recusou                        |
| `resulting_plan_id` | Ficha criada/afetada na aprovação                       |
| `resulting_version` | Número da versão gerada na aprovação                    |

O payload é o mesmo contrato da importação
(`src/domain/plan-import.ts`): o agente pode enviar JSON ou
Markdown, o gateway converte/valida com o parser e o schema
existentes e grava já normalizado. Proposta inválida nem nasce —
o erro volta para o agente corrigir.

### `api_audit_log`

`token_id`, `user_id`, ferramenta/endpoint chamado, escopo usado,
status (ok/erro/negado) e `created_at`. **Sem payload**: nada de
conteúdo de ficha, medida ou token no log. Visível ao usuário em
Ajustes ("últimas chamadas do seu agente"), com retenção curta
(ex.: 90 dias, rotina de limpeza no espírito da migration 0006).

### Origem registrada

Aprovar uma proposta materializa a ficha pela mesma lógica
transacional das RPCs atuais (`import_workout_plan` /
`save_workout_plan`, migrations 0002/0003/0007), registrando a
origem como **`ai_proposal`** na versão e no `import_batches` —
hoje as constraints aceitam `manual`/`import_json`/
`import_markdown`/`ai` desde a 0001, então a fase 2 inclui uma
migration estendendo o check para `ai_proposal` (ou reusar `ai` e
ligar ao `plan_proposals.id`; decidir na implementação, o
importante é a trilha ficha → proposta → token).

## Escopos

| Escopo       | Permite                                                             | Fase |
| ------------ | ------------------------------------------------------------------- | ---- |
| `read`       | Ler fichas, sessões, evolução, medidas, atividades e resumos        | 1    |
| `propose`    | Criar proposta de ficha (nova ou nova versão) e listar as próprias  | 2    |
| `write_logs` | Registrar atividade avulsa e medida corporal, marcadas com a origem | 3    |

Explicitamente **fora de qualquer escopo**: apagar dados, editar ou
apagar histórico (sessões, séries, medidas já registradas), alterar
ficha direto sem proposta, aprovar/recusar proposta, gerenciar
tokens. Escopo padrão ao criar token: **só `read`**; ligar escopo
de escrita pede confirmação reforçada na tela.

Registros via `write_logs` nascem marcados como vindos de agente
(coluna de origem ou `token_id` na linha) para o usuário distinguir
do que ele mesmo lançou — e continuam editáveis/excluíveis por ele
no app, como qualquer registro.

## Ferramentas MCP e endpoints REST

Mesma lógica, dois transportes. Nome da ferramenta = operação;
REST usa `GET /v1/...` para leitura e `POST` para proposta/registro.

| Ferramenta            | Escopo       | O que devolve/faz                                                                                         |
| --------------------- | ------------ | --------------------------------------------------------------------------------------------------------- |
| `get_profile_summary` | `read`       | Nome, timezone, ficha ativa, último treino, peso atual — o "quem é" em uma chamada                        |
| `list_plans`          | `read`       | Fichas (ativas e arquivadas) com versão atual e divisões, sem prescrição completa                         |
| `get_plan`            | `read`       | Uma ficha na versão atual, divisões e prescrições (formato da exportação individual)                      |
| `list_sessions`       | `read`       | Sessões com filtros de data e status; resumo por sessão, sem séries                                       |
| `get_session`         | `read`       | Uma sessão com exercícios e séries                                                                        |
| `exercise_evolution`  | `read`       | Série histórica de um exercício (carga máx./volume/1RM estimado), como na tela Evolução                   |
| `list_measurements`   | `read`       | Medidas por tipo e período                                                                                |
| `list_activities`     | `read`       | Atividades avulsas por período                                                                            |
| `weekly_summary`      | `read`       | Agregado pronto para check-in: treinos da semana, volume, atividades, peso e variação vs. semana anterior |
| `propose_plan`        | `propose`    | Cria proposta (payload Markdown ou JSON + título/resumo/justificativa); devolve o id e o status `pending` |
| `list_my_proposals`   | `propose`    | Propostas do token/usuário e seus status (para o agente saber se foi aprovada)                            |
| `log_activity`        | `write_logs` | Registra atividade avulsa marcada como vinda do agente; idempotente com `client_request_id`               |
| `log_measurements`    | `write_logs` | Registra medidas (upsert por tipo/data) marcadas com a origem; devolve o valor anterior substituído       |

Convenções:

- Datas locais `YYYY-MM-DD` no timezone do perfil; números como
  números; enums com os valores do banco (mesmas regras da
  exportação).
- Erros em formato estável (`code` + mensagem em pt-BR): token
  inválido/revogado, escopo insuficiente, payload inválido (com os
  erros de validação, incluindo linha do Markdown), não encontrado.
- `weekly_summary` é a ferramenta-estrela do check-in: o agente não
  precisa baixar o histórico inteiro para conversar sobre a semana.

## Fluxo de proposta

1. O agente lê o contexto (`weekly_summary`, `get_plan`,
   `exercise_evolution`) e chama `propose_plan` com a ficha completa
   proposta (não um patch: o payload é a ficha inteira no formato
   de importação, como na edição manual que gera nova versão).
2. A proposta nasce `pending` e aparece no app em **card na Home
   e na tela de Fichas** (decisão de 2026-12-18), além da seção em
   Ajustes → Integração com IA.
3. O usuário abre a proposta e vê título, resumo, justificativa do
   agente e um **diff legível** contra a versão atual da ficha
   alvo: divisões e exercícios adicionados/removidos, prescrição
   alterada (séries/reps/descanso/RIR), alternativas e superséries.
   Para ficha nova, a prévia é a mesma da importação.
4. **Aprovar** materializa via RPC transacional existente: nova
   versão da ficha alvo (sessões passadas intactas, como sempre) ou
   ficha nova, com origem `ai_proposal` e vínculo à proposta.
   **Recusar** arquiva a proposta sem tocar em nada.
5. Proposta pendente **expira em 30 dias** (rotina marca
   `expired`), para não acumular rascunho esquecido. O agente pode
   consultar o desfecho com `list_my_proposals`.

O diff é calculado no front a partir dos dois payloads (atual ×
proposto) — função pura, testável, sem migration.

## Segurança

- Token com prefixo `het_` + aleatório forte (≥ 32 bytes,
  base64url); no banco só o SHA-256. Comparação por hash, nunca
  por token em claro.
- Mostrado uma única vez na criação, com botão de copiar e aviso
  de guardar como senha. Depois, só o prefixo identifica o token.
- Revogação imediata (o gateway valida a cada chamada; sem cache
  de token válido além da requisição).
- **Sem expiração por padrão** (decisão de 2026-12-18): o usuário
  revoga manualmente quando quiser. `expires_at` segue opcional
  no modelo para quem quiser validade, mas a UX não a exige.
- **Rate limit por token** (ex.: 60 req/min, 1.000/dia — folga para
  agente, trava para abuso), aplicado no gateway e registrado no
  audit log quando estourar.
- Audit log visível ao usuário; **nunca logar o token** (nem em
  erro, nem em debug da função).
- Escopo mínimo por padrão (`read`); escrita exige ligar
  conscientemente, com confirmação reforçada.
- O gateway não aceita `user_id` do cliente em nenhuma operação;
  o dono vem do token, forçado nas RPCs.

## UX — Ajustes → Integração com IA

Nova seção na tela de Ajustes:

- **Criar token**: nome (um token por agente — vários por usuário,
  com escopos distintos), escopos (checkboxes com explicação de
  uma linha cada; `read` pré-marcado) e **sem validade exigida**
  (token não expira por padrão; revogação é manual). Ao criar,
  mostra o token uma vez + **instruções de conexão prontas para
  copiar**: URL do endpoint MCP, header `Authorization` e um
  exemplo de configuração genérico.
- **Tokens existentes**: nome, prefixo, escopos, criado em, último
  uso e botão **Revogar** (com confirmação). Vários tokens
  coexistem, um por agente.
- **Propostas pendentes**: lista com badge; tocar abre a tela de
  revisão com diff, aprovar e recusar. Card de proposta pendente
  também na **Home** e na **tela de Fichas** (decisão de
  2026-12-18), sumindo após a decisão.
- **Últimas chamadas**: resumo do audit log (ferramenta, quando,
  ok/erro), para o usuário enxergar o que o agente fez.

## Fases de implementação

### Fase 1 — Tokens + leitura (REST e MCP) ✅ implementada

Migration `0008_ai_tokens_read.sql` (`api_tokens` + `api_audit_log`
— `plan_proposals` nasce na fase 2), RPCs de leitura com validação
de token/escopo, Edge Function `ai-gateway` com `/mcp` e `/v1`,
seção em Ajustes para criar/listar/revogar token e ver as últimas
chamadas. Detalhes e endpoints reais em "Status da Fase 1" abaixo.

Aceite: criar token só `read` no app, conectar um cliente MCP com
o header, `weekly_summary` e `list_sessions` respondendo com os
dados do dono; token revogado ou sem escopo recebe erro claro;
nenhuma chamada enxerga dado de outro usuário (teste com dois
usuários); audit log registrando sem payload.

### Fase 2 — Propostas com aprovação no app ✅ implementada

Escopo `propose`, `propose_plan`/`list_my_proposals`, card de
proposta pendente na Home e na tela de Fichas, tela de revisão
com diff, aprovação materializando via RPC existente com origem
registrada, expiração de 30 dias.

Aceite: agente propõe nova versão da ficha atual; usuário vê o
diff, aprova e a ficha ganha a versão seguinte sem tocar no
histórico; recusar não muda nada; proposta inválida é rejeitada na
criação com erros legíveis para o agente. **Decisão de
implementação:** o gateway aceita só o payload JSON do formato de
importação (`formatVersion 1`) — o parser de Markdown vive no
front e duplicá-lo na Edge Function criaria duas fontes de verdade;
agentes que preferirem Markdown podem gerá-lo para o usuário colar
em Fichas → Importar, como hoje. Detalhes em "Status da Fase 2".

### Fase 3 — Escrita de registros ✅ implementada (OAuth fora)

Escopo `write_logs` — confirmado na decisão de 2026-12-18:
agente registra atividade/medida com escopo próprio e marcação
de origem. **OAuth 2.1 não entrou nesta entrega**: segue como
evolução futura, mantendo o token pessoal como autenticação.

Aceite: agente registra uma atividade e ela aparece no Histórico
marcada como vinda dele; medida registrada aparece em Medidas com
o selo "via agente"; retentar com o mesmo `client_request_id` não
duplica. Detalhes em "Status da Fase 3".

### Riscos

- **Edge Function no plano free**: limites de invocação e cold
  start existem; para uso pessoal (check-in semanal, propostas
  ocasionais) a folga é grande. Se apertar, gateway migra para
  Cloudflare Worker sem mudar contrato nem RPCs.
- **Compatibilidade de clientes MCP**: Streamable HTTP é o
  transporte atual da spec, mas clientes variam no suporte a
  header customizado; o REST equivalente cobre quem não falar MCP
  direito, e as instruções de conexão devem ser testadas com o
  cliente real do Ivan na fase 1.
- **Token vazado** age com os escopos dele: mitigado por escopo
  mínimo, revogação e audit log — mas é o risco que
  justifica proposta com aprovação em vez de escrita direta.
- **Payload de proposta grande/errado**: validação pelo schema
  existente antes de gravar e limite de tamanho no gateway.

## Status da Fase 1 (implementada)

Peças entregues:

- **Migration `0008_ai_tokens_read.sql`**: `api_tokens` (hash
  SHA-256 único, prefixo visível, escopos com check, sem expiração
  por padrão) e `api_audit_log` (sem payload, retenção de 90 dias
  com rotina semanal via pg_cron). Gestão pelo front só via RPCs
  `create_api_token` / `list_api_tokens` / `revoke_api_token` /
  `list_my_api_audit_log` — o front nunca lê `token_hash` (sem
  grant nessa coluna). Na Fase 1, `create_api_token` só concede o
  escopo `read`; `propose`/`write_logs` são recusados até as
  fases 2/3. Token: `het_` + 32 bytes de `gen_random_bytes` em
  base64url, mostrado uma única vez.
- **RPCs de leitura `ai_*`** (`security definer`, `search_path`
  vazio, execute só para `service_role`): recebem o **hash** do
  token, validam estado + escopo `read`, forçam o `user_id` do
  token, aplicam rate limit de 60/min e 1000/dia por token
  (contado no audit log, com advisory lock por token), atualizam
  `last_used_at` e auditam. Erros com prefixo estável
  (`HET_UNAUTHORIZED`, `HET_FORBIDDEN_SCOPE`, `HET_RATE_LIMITED`,
  `HET_NOT_FOUND`, `HET_VALIDATION`). Como a exceção desfaz a
  transação, o gateway registra a rejeição numa chamada separada
  (`ai_record_rejected`, best-effort, com teto de linhas rejeitadas
  por minuto).
- **Edge Function `ai-gateway`** (`supabase/functions/ai-gateway/`,
  `verify_jwt = false`): MCP Streamable HTTP stateless em `/mcp`
  (respostas JSON, sem stream SSE; `initialize`, `ping`,
  `tools/list`, `tools/call`) e REST equivalente em `/v1`. O token
  vira SHA-256 no gateway e nunca é logado; sem CORS permissivo;
  corpo limitado a 64 KiB; freio em memória para falhas de
  autenticação repetidas. Como deployar e testar:
  `supabase/functions/ai-gateway/README.md`.
- **Ajustes → Integração com IA**: criar token (nome; `read`
  marcado, `propose`/`write_logs` desabilitados "em breve"), token
  mostrado uma vez com copiar + instruções de conexão copiáveis,
  lista de tokens com revogação e últimas chamadas do audit log.

Endpoints reais (base:
`https://<projeto>.supabase.co/functions/v1/ai-gateway`, header
`Authorization: Bearer het_...` em tudo, exceto `/health`, que não devolve dado nenhum):

| Ferramenta MCP        | REST                          | Parâmetros                                       |
| --------------------- | ----------------------------- | ------------------------------------------------ |
| `get_profile_summary` | `GET /v1/profile-summary`     | —                                                |
| `list_plans`          | `GET /v1/plans`               | `status` (`active`/`archived`)                   |
| `get_plan`            | `GET /v1/plans/:id`           | `plan_id`                                        |
| `list_sessions`       | `GET /v1/sessions`            | `from`, `to`, `status`, `limit`, `offset`        |
| `get_session`         | `GET /v1/sessions/:id`        | `session_id`                                     |
| `exercise_evolution`  | `GET /v1/exercises/evolution` | `exercise` (ou `name`) ou `exercise_id`, `limit` |
| `list_measurements`   | `GET /v1/measurements`        | `type`, `from`, `to`, `limit`, `offset`          |
| `list_activities`     | `GET /v1/activities`          | `from`, `to`, `limit`, `offset`                  |
| `weekly_summary`      | `GET /v1/weekly-summary`      | `week_start` (opcional)                          |

Ordem de publicação: **migration 0008 → deploy da Edge Function →
front**. Validação local: testes unitários do roteamento MCP/REST
com RPC mockada e das utilidades da tela; o aceite completo
(conectar cliente MCP real, isolamento entre dois usuários) pede o
ambiente publicado.

## Status da Fase 2 (implementada)

Peças entregues:

- **Migration `0009_ai_plan_proposals.sql`**: tabela
  `plan_proposals` (payload `formatVersion 1`, título/resumo/
  justificativa, status `pending`/`approved`/`rejected`/`expired`,
  `expires_at` de 30 dias, vínculo com a versão resultante), RLS
  de leitura do dono e escrita só via RPCs. Origem `ai_proposal`
  liberada nas constraints de `plan_versions`/`import_batches`.
- **Escopo `propose`**: `create_api_token` passa a aceitá-lo,
  sempre acompanhado de `read` (propor exige contexto; pedir só
  `propose` concede `read` + `propose`). `write_logs` continua
  recusado até a Fase 3. **Token antigo só com `read` não ganha
  `propose`** e não há edição de escopos de token existente, de
  propósito: escopo novo = token novo, revogável separadamente.
  Quem já tinha token de leitura precisa gerar um token novo com
  "Propor ficha" marcado em Ajustes → Integração com IA.
- **RPCs do gateway** (só `service_role`, mesma autorização/rate
  limit/auditoria da Fase 1, agora generalizada por escopo em
  `ai_authorize`): `ai_propose_plan` valida o payload fundo
  (`validate_ai_plan_payload`, espelhando o schema de importação
  do front), confere que a ficha alvo é do dono e está ativa,
  limita a 5 propostas `pending` por usuário e insere a proposta;
  `ai_list_my_proposals` devolve status sem o payload.
- **RPCs do usuário** (`auth.uid()`): `list_my_plan_proposals`
  (pendentes primeiro + recentes decididas, com nome do agente e
  da ficha alvo), `get_my_plan_proposal` (com payload, para a tela
  de revisão), `approve_plan_proposal` (transacional, com lock da
  linha: com alvo, atualiza nome/objetivo e cria a próxima versão
  com origem `ai_proposal` pela lógica existente; sem alvo, cria a
  ficha nova; registra `import_batches` e o vínculo
  proposta → versão) e `reject_plan_proposal`. Aprovar/recusar
  proposta decidida ou expirada é erro em pt-BR; aprovar duas
  vezes não passa.
- **Expiração**: proposta `pending` expira em 30 dias. A leitura
  (listar/detalhe) e a criação de nova proposta marcam as vencidas
  do usuário na hora; rotina semanal via pg_cron
  (`expire-plan-proposals`, domingo 04:45 UTC) marca o restante.
- **Gateway**: ferramentas MCP `propose_plan` e
  `list_my_proposals`; REST `POST /v1/proposals` (201) e
  `GET /v1/proposals`. Só JSON no gateway (decisão acima); erros
  mapeados como na Fase 1 e auditoria de rejeição com o escopo da
  ferramenta.
- **Front**: card de proposta pendente na **Home** e na tela de
  **Fichas** (decisão do Ivan), lista também em Ajustes →
  Integração com IA; tela de revisão em `/propostas/:id` com
  título, resumo, justificativa, agente de origem, ficha alvo e
  **diff legível** contra a versão atual (divisões/exercícios
  novos, removidos e alterados, função pura testada em
  `proposal-diff.ts`; sem alvo, mostra a ficha proposta inteira);
  aprovar/recusar com confirmação e, após aprovar, navegação para
  a ficha. Criação de token com "Propor ficha" habilitado
  (`write_logs` segue "em breve").

Ordem de publicação: **migration 0009 → deploy da Edge Function →
front**. Validação local: testes do diff puro e do gateway com RPC
mockada (propose/list, REST POST/GET, escopo insuficiente); o
aceite completo (agente real propondo, aprovação no aparelho) pede
o ambiente publicado e um token novo com `propose`.

## Status da Fase 3 (implementada)

Peças entregues:

- **Migration `0010_ai_write_logs.sql`**: colunas de origem em
  `activity_logs` e `body_measurements` — `source`
  (`manual`/`agent`, default `manual`; registros antigos são
  manuais), `source_token_id` (FK composta com o dono, `set null`
  ao apagar o token) e `source_token_name` (nome do agente na hora
  do registro, para o selo continuar legível após revogação).
  Tabela `ai_write_requests` para idempotência (sem acesso do
  front, retenção de 90 dias com rotina semanal via pg_cron).
- **Escopo `write_logs`**: `create_api_token` passa a aceitá-lo,
  sempre acompanhado de `read` (registrar exige contexto), em
  combinação livre com `propose`. **Token antigo sem o escopo não
  ganha `write_logs`** e não há edição de escopos de token
  existente: quem já tinha token precisa gerar um novo com
  "Registrar atividade/medida" marcado em Ajustes → Integração
  com IA.
- **RPCs do gateway** (só `service_role`, mesma
  autorização/rate limit/auditoria das fases anteriores, escopo
  `write_logs`): `ai_log_activity` valida como o formulário do
  front (tipos conhecidos ou "Outro" com `custom_type`, duração
  1–86400s, distância até 1000 km, intensidade, observação até 500
  caracteres, data não futura no timezone do perfil) e insere
  marcada `agent`; `ai_log_measurements` valida tipos (membro
  sempre por lado; legado sem lado é recusado com orientação),
  faixas plausíveis e unidade espelhando o front, faz upsert por
  (tipo, data) numa transação e devolve por item `replaced` e
  `previous` (valor/origem substituídos) para o agente avisar o
  usuário. `list_activities`/`list_measurements` passam a devolver
  `source`/`source_token_name` por item. Fora de escopo continua:
  apagar, editar histórico, registrar sessão de força, aprovar
  proposta.
- **Idempotência**: `client_request_id` opcional nos dois
  registros. Repetir a chamada com o mesmo id + token devolve o
  resultado original com `idempotent_replay: true`, sem duplicar
  (a serialização por token do `ai_authorize` impede corrida);
  reusar o id com payload ou ferramenta diferente é erro de
  validação. Sem o id, cada chamada grava um registro novo.
- **Gateway**: ferramentas MCP `log_activity` e
  `log_measurements`; REST `POST /v1/activities` e
  `POST /v1/measurements` (201), nos mesmos caminhos do GET de
  leitura. Erros mapeados como nas fases anteriores e auditoria de
  rejeição com o escopo `write_logs`.
- **Front**: caixa "Registrar atividade/medida" habilitada na
  criação de token; selo discreto "via agente · <nome>" no card de
  atividade do Histórico e no item de medida em Medidas (registro
  manual não mostra nada); origem também no backup JSON e na
  coluna "Origem" dos CSVs de atividades/medidas. Botões de copiar
  token/instruções ganharam feedback no próprio botão ("Token
  copiado ✓" por ~2s, `aria-live`; falha pede cópia manual).
- **OAuth 2.1 fora desta entrega**, como evolução futura: o token
  pessoal continua sendo a autenticação.

Ordem de publicação: **migration 0010 → deploy da Edge Function →
front**. Validação local: testes do gateway com RPC mockada
(log_activity/log_measurements no MCP e no REST, escopo
insuficiente, corpo inválido), das utilidades de escopo e da
origem no CSV; o aceite completo (agente real registrando,
selo no aparelho, retentativa idempotente) pede o ambiente
publicado e um token novo com `write_logs`.

## Retenção e limpezas (migration 0011)

Pedido do Ivan em 2026-12-18: o log de chamadas já tinha retenção,
mas tokens revogados ficavam para sempre. Estado das rotinas
semanais (pg_cron, domingo UTC):

- **Chamadas do agente** (`api_audit_log`, sem payload): 90 dias
  (`cleanup_api_audit_log`, 04:30, migration 0008).
- **Tokens revogados**: apagados 30 dias após a revogação
  (`cleanup_revoked_api_tokens`, 04:55, migration 0011). O
  histórico gerado sobrevive: `plan_proposals` e `api_audit_log`
  ganharam snapshot do nome do agente (`proposed_by_name`,
  `token_name`, preenchidos no backfill e nas RPCs de escrita) e
  as FKs viraram `on delete set null (token_id)`; leituras usam
  `coalesce(snapshot, nome atual, 'agente removido')`. Atividades e
  medidas já tinham `source_token_name` (migration 0010). As
  linhas de idempotência (`ai_write_requests`) caem em cascade
  com o token — token revogado não repete chamada.
- **Propostas pendentes**: expiram em 30 dias (04:45, migration
  0009); decididas permanecem como histórico.
- **Idempotência** (`ai_write_requests`): 90 dias (04:50,
  migration 0010).

A tela Ajustes → Integração com IA mostra a nota de retenção
("Chamadas do agente ficam registradas por 90 dias; tokens
revogados são removidos após 30 dias…"). Ordem de publicação:
**migration 0011 → front** (gateway não muda; assinaturas das RPCs
são as mesmas).
