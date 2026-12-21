# Meu Muque

> Antes chamado **HojeEuTreinei** (renomeado em 2026-12-20). O repositório, o domínio e o projeto Supabase mantêm o slug antigo por baixo.

PWA pessoal de registro de treinos: guardar fichas, registrar cada sessão
(carga, repetições e RIR por série), acompanhar histórico e evolução —
direto do celular, na academia, inclusive sem internet.

> **Status:** MVP em construção e publicado. Login/cadastro, fichas
> (lista, detalhe, cadastro/edição manual versionada e importação em
> Markdown ou JSON), sessão de treino com registro
> por série (inclusive registro retroativo de um dia passado),
> histórico, peso e medidas com gráfico, evolução por exercício,
> offline mínimo e aviso de nova versão do PWA já funcionam.

## Stack

- **Front-end:** React + TypeScript (strict) + Vite, como PWA instalável
  (`vite-plugin-pwa`/Workbox)
- **UI:** Tailwind CSS v4 + componentes no estilo shadcn/ui, ícones Lucide
- **Dados no front:** TanStack Query, React Hook Form + Zod, Recharts
- **Offline:** Dexie/IndexedDB com fila de mutações pendentes
  (`pending_mutations`) e sincronização posterior
- **Backend:** Supabase (Postgres + Auth + Row Level Security), sem
  backend próprio no MVP
- **Hospedagem:** Cloudflare Pages
- **Qualidade:** ESLint, Prettier, Vitest (+ Testing Library); Playwright
  entra quando houver fluxos críticos para testar de ponta a ponta

Decisões e porquês em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md);
modelo de dados em [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

## Como rodar

Pré-requisitos: Node 20+ (desenvolvido com Node 24) e npm.

```bash
npm install
cp .env.example .env.local   # preencha as variáveis do Supabase
npm run dev
```

Sem as variáveis do Supabase o app mostra uma tela explicando o que
falta configurar, em vez de quebrar. Com o `.env.local` preenchido,
`npm run dev` abre em http://localhost:5173: crie sua conta em
`/cadastro` (se a confirmação de e-mail estiver ligada no Supabase Auth,
confirme pelo link recebido antes de entrar), importe uma ficha em
`/fichas/importar` — o botão "Usar exemplo" preenche uma ficha de teste,
também salva em `docs/examples/plano-exemplo.md` e
`docs/examples/plano-exemplo.json` — e veja o detalhe
em `/fichas`. Para o banco, aplique as migrations de
`supabase/migrations/` e o `supabase/seed.sql` (passo a passo em
`docs/SUPABASE_SETUP.md`).

### Scripts

| Script            | O que faz                                |
| ----------------- | ---------------------------------------- |
| `npm run dev`     | Servidor de desenvolvimento (Vite)       |
| `npm run build`   | Type-check + build de produção (com PWA) |
| `npm run preview` | Pré-visualiza o build                    |
| `npm run lint`    | ESLint                                   |
| `npm test`        | Vitest (testes unitários)                |
| `npm run format`  | Prettier em todo o projeto               |

## Variáveis de ambiente

| Variável                 | Descrição                                             |
| ------------------------ | ----------------------------------------------------- |
| `VITE_SUPABASE_URL`      | URL do projeto Supabase                               |
| `VITE_SUPABASE_ANON_KEY` | Chave anon (pública por design; quem protege é o RLS) |

Nunca coloque a `service_role` key no front-end nem no repositório.

## Banco de dados

O schema vive em `supabase/migrations/` e o catálogo inicial de
exercícios em `supabase/seed.sql`. Com a
[Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase link --project-ref <seu-projeto>
supabase db push        # aplica as migrations
# seed: rode supabase/seed.sql no SQL Editor ou via supabase db reset (local)
```

## Roadmap do MVP

- [x] Login e cadastro (Supabase Auth), multiusuário por baixo
- [x] Fichas de treino versionadas (treinos A, B, C, D) com prescrição de
      exercícios, superséries e alternativas — lista, detalhe e arquivar
- [x] Importação de ficha em JSON validada (contrato em
      `src/domain/plan-import.ts`, RPC transacional `import_workout_plan`)
- [x] Cadastro e edição manual de ficha (`/fichas/nova`,
      `/fichas/:id/editar`): treinos/exercícios dinâmicos com sugestões
      do catálogo, supersérie, alternativas e prescrição por reps ou
      tempo; salvar uma edição cria uma nova versão da ficha (RPC
      transacional `save_workout_plan`, migration 0003) sem tocar nas
      sessões já registradas
- [x] Importação de ficha em Markdown (formato humano tolerante em
      `plan-markdown.ts`, convertido para o mesmo payload do JSON;
      origem `import_markdown` registrada via migration 0007;
      formato documentado em `docs/IMPORT.md`) — com isso o MVP de
      importação está fechado
- [x] Sessão copiada da ficha com carga/reps/RIR/check por série (ou o
      exercício inteiro de uma vez), timer de descanso global e
      persistente com alerta em 3/2/1s e ao zerar (vibração, beep
      liga/desliga, banner pulsante e notificação opcional), pular
      exercício,
      série extra, finalizar/cancelar
- [x] Histórico por dia e detalhe da sessão (somente leitura)
- [x] Última carga/reps por exercício, pré-preenchida na sessão
- [x] Evolução por exercício com gráfico (`/evolucao`, atalho na home
      e no Histórico): lista agrupada por ficha e divisão (A, B, C…)
      com busca e seções recolhíveis, um ponto por sessão concluída
      na data do treino (retroativa no ponto certo), carga máxima /
      volume / 1RM estimado (Epley, rotulado), tempo ou reps para
      exercício sem carga, direito × esquerdo no unilateral, recorde
      pessoal, variação e sessões com as séries; Recharts lazy, sem
      migration nova
- [x] Peso e medidas corporais com gráfico (`/medidas`, item próprio
      da barra inferior e card na home): registro por data (um por tipo/data, salvar de novo
      atualiza; índice único na migration 0004), peso, braço/coxa/
      panturrilha direito e esquerdo (migration 0005; registros antigos
      sem lado preservados), peito/cintura/quadril/pescoço/% gordura,
      gráfico direito × esquerdo por membro com diferença entre lados,
      Recharts lazy com média móvel de 7 dias no peso, meta de peso
      opcional salva no aparelho, resumo de variação e histórico com
      editar/excluir
- [x] Atividades avulsas (`/atividades/nova`, card na home com resumo
      da semana): tipos em chips (corrida, caminhada, ciclismo, Just
      Dance, futebol, natação, dança ou outro em texto livre), data,
      duração ("45" ou "1h30"), distância opcional em km, intensidade
      opcional e observações; entram na linha do tempo do Histórico
      misturadas às sessões de musculação por data, sem edição (errou,
      exclui e registra de novo) e com excluir, sem interferir na
      rotação A/B/C/D (tabela `activity_logs`, sem migration nova);
      sessões canceladas ficam fora do Histórico e são apagadas do
      banco depois de 7 dias (rotina semanal via pg_cron + botão
      "Limpar canceladas agora" em Ajustes; migration `0006`)
- [x] Exportação dos dados em JSON/CSV (Ajustes → Exportar dados):
      backup completo em JSON estruturado e restaurável no futuro
      (fichas com versões, sessões inclusive canceladas, medidas,
      atividades, catálogo e perfil; formato em `docs/EXPORT.md`) e
      CSVs de treinos/medidas/atividades para Excel pt-BR (`;`, BOM
      UTF-8, decimal com vírgula), compartilhados via Web Share API
      no celular com fallback para download. Restauração do backup
      ainda não existe. Uma ficha específica também pode ser
      exportada sozinha ("Exportar ficha" no detalhe dela, inclusive
      arquivada): JSON da versão atual no formato de importação,
      reimportável e compartilhável
- [x] PWA instalável com offline mínimo da sessão: reabrir a sessão ativa
      sem internet, editar local e sincronizar depois (iniciar sessão ainda
      exige internet). O preenchido no aparelho nunca é apagado por
      refetch/sync: edição entra na fila antes de ir à rede, o snapshot
      local é mesclado por cima da resposta do servidor e diferenças
      voltam para a fila
- [x] Aviso de nova versão do PWA: banner com "Atualizar"/"Depois", sem
      recarregar sozinho no meio do treino
- [x] Registro retroativo: lançar um treino de um dia passado (ficha,
      treino e data), com duração aproximada e histórico/rotação pela
      data do treino
- [x] Tela de Configurações (engrenagem na barra superior, entre o
      selo online/offline e o botão de sair; barra inferior: Início,
      Fichas, Histórico, Medidas): avisos de descanso (diagnóstico de
      vibração, som liga/desliga, notificação), exportação, integração
      com IA, limpeza de canceladas e conta

Fora do MVP: dieta/alimentação, IA dentro do app, importação por
PDF/foto, relatórios avançados, social, área de personal/aluno e
pagamentos.

## Pós-MVP

Prioridades definidas: integração com IA, melhorias visuais e
relatórios. O desenho da integração — agente externo (MCP/REST) com
token pessoal por escopos, leitura livre e proposta de ficha aprovada
pelo usuário no app, sem IA embutida — está em
[`docs/AI_INTEGRATION.md`](docs/AI_INTEGRATION.md), em fases:
tokens + leitura (**Fase 1 implementada**: migration 0008, Edge
Function `ai-gateway` com MCP/REST de leitura e seção em Ajustes →
Integração com IA), propostas com aprovação (**Fase 2
implementada**: migration 0009, escopo `propose` sempre junto de
`read`, `propose_plan`/`list_my_proposals` no MCP e
`POST`/`GET /v1/proposals` no REST, card de proposta pendente na
Home e em Fichas, tela de revisão com diff em `/propostas/:id`;
token antigo só de leitura não propõe — é preciso gerar um novo com
"Propor ficha") e escrita de registros (**Fase 3 implementada**:
migration 0010, escopo `write_logs` sempre junto de `read`,
`log_activity`/`log_measurements` no MCP e
`POST /v1/activities`/`POST /v1/measurements` no REST, origem
marcada com selo "via agente" no Histórico e em Medidas,
idempotência por `client_request_id`; token antigo sem o escopo não
registra — é preciso gerar um novo com "Registrar
atividade/medida"). OAuth 2.1 segue como evolução futura.

**Critério de pronto do MVP:** registrar 2 semanas de treinos reais pelo
celular na academia e ver histórico e evolução de carga sem precisar de
planilha paralela.

## Estrutura

```text
src/
  app/          App, rotas e providers (QueryClient, Router)
  components/   Componentes de UI reutilizáveis (estilo shadcn/ui)
  domain/       Tipos do domínio e schema de importação de ficha
  features/     auth, plans, sessions, history, measurements, evolution,
                activities, export, ai-integration, settings
  hooks/        Hooks compartilhados (ex.: useOnlineStatus)
  lib/          Cliente Supabase, banco local (Dexie) e utilidades
supabase/
  migrations/   Schema versionado do Postgres
  functions/    Edge Functions (ai-gateway: MCP/REST p/ IA)
  seed.sql      Exercícios genéricos do sistema
docs/           Arquitetura e modelo de dados
```

## Atualização do PWA

O service worker usa `registerType: 'prompt'`: quando uma versão nova é
publicada, o app mostra o banner "Nova versão disponível" e só atualiza
quando o usuário toca em **Atualizar** ("Depois" fecha o aviso naquela
sessão). A checagem roda ao abrir, a cada hora e ao voltar para o app.

Para testar localmente:

```bash
npm run build && npm run preview   # abre a versão 1 e instala o SW
# altere algo visível (ex.: um texto), depois:
npm run build                      # gera a versão 2
# com o preview ainda rodando, recarregue a página ou volte para a aba:
# o banner "Nova versão disponível" deve aparecer
```

Se o banner não aparecer de imediato, feche e reabra a aba do preview —
a checagem também acontece quando a página volta a ficar visível.

## Avisos de descanso (vibração, som e notificação)

Ao fim da pausa o app vibra (curto em 3/2/1s, forte ao zerar), apita
(beep WebAudio, liga/desliga no card em Configurações ou no banner do timer) e
destaca o banner com pulso visual (respeita `prefers-reduced-motion`).

Limitações honestas da plataforma:

- **Vibração não tem prompt de permissão.** Não existe API para
  "pedir permissão de vibração": o Chrome ignora `navigator.vibrate`
  sem interação prévia com a página, bloqueia vibração de página
  oculta/background, e o usuário pode bloquear a vibração do site nas
  configurações do site. O card **"Avisos de descanso"** em **Configurações** (engrenagem no topo) tem
  um botão **"Testar vibração"** que mostra se o navegador aceitou ou
  recusou o comando, para diagnosticar onde está o bloqueio.
- **Notificação é permissão separada** e é o caminho que vibra mesmo
  com o app minimizado (`registration.showNotification` com
  `vibrate`). Ela só é pedida quando o usuário toca em **"Ativar
  aviso de descanso"** em Configurações — nunca automaticamente. Se estiver
  bloqueada, o app não consegue reabrir o pedido: é preciso
  destravar nas configurações do site no Chrome (cadeado →
  Configurações do site → Notificações → Permitir) ou, no app
  instalado, em Configurações do Android → Apps → Meu Muque (ou
  Chrome) → Notificações.
- **Modo silencioso / Não perturbe suprime o aviso.** Com o aparelho
  no silencioso, o Android pode não vibrar nem tocar a notificação do
  app, e nenhum site contorna isso. Durante o treino, use o modo
  vibração ou uma exceção para o app/Chrome no Não perturbe.
- Se o Android congelar/matar o processo do PWA, nenhum alerta roda
  exatamente no zero; ao voltar ao app com o descanso vencido há
  pouco, o alerta dispara e o banner mostra "descanso concluído".
- No iOS não existe `navigator.vibrate`: ficam o beep, a notificação
  (PWA instalado, iOS 16.4+) e o destaque visual.
- O clique na notificação foca/abre o app pelo comportamento padrão
  do navegador; sem service worker customizado (o projeto usa
  `generateSW` do vite-plugin-pwa) não há handler próprio de
  `notificationclick` para navegar direto à sessão.
