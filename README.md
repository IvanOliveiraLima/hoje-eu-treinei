# HojeEuTreinei

PWA pessoal de registro de treinos: guardar fichas, registrar cada sessão
(carga, repetições e RIR por série), acompanhar histórico e evolução —
direto do celular, na academia, inclusive sem internet.

> **Status:** esqueleto do MVP. A base (stack, modelo de dados, migration,
> PWA e tela inicial) está pronta; as funcionalidades entram nas próximas
> etapas, uma de cada vez.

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

Sem as variáveis do Supabase o app abre mesmo assim e mostra um aviso na
tela inicial — login e sincronização ficam desligados até configurar.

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

- [ ] Login (Supabase Auth), multiusuário por baixo
- [ ] Fichas de treino versionadas (treinos A, B, C, D) com prescrição de
      exercícios, superséries e alternativas
- [ ] Importação de ficha em JSON/Markdown validada (contrato em
      `src/domain/plan-import.ts`)
- [ ] Sessão copiada da ficha com carga/reps/RIR/check por série, pular e
      substituir exercício, finalizar/cancelar
- [ ] Histórico por dia e detalhe da sessão
- [ ] Evolução por exercício (última carga/reps e gráfico)
- [ ] Peso e medidas corporais com gráfico
- [ ] Atividades avulsas (tipo, duração, observação)
- [ ] Exportação dos dados em JSON/CSV
- [ ] PWA instalável com offline mínimo: abrir ficha/sessão sem internet,
      salvar local e sincronizar depois

Fora do MVP: dieta/alimentação, IA dentro do app, importação por
PDF/foto, relatórios avançados, social, área de personal/aluno e
pagamentos.

**Critério de pronto do MVP:** registrar 2 semanas de treinos reais pelo
celular na academia e ver histórico e evolução de carga sem precisar de
planilha paralela.

## Estrutura

```text
src/
  app/          App, rotas e providers (QueryClient, Router)
  components/   Componentes de UI reutilizáveis (estilo shadcn/ui)
  domain/       Tipos do domínio e schema de importação de ficha
  features/     auth, plans, sessions, history, measurements
  hooks/        Hooks compartilhados (ex.: useOnlineStatus)
  lib/          Cliente Supabase, banco local (Dexie) e utilidades
supabase/
  migrations/   Schema versionado do Postgres
  seed.sql      Exercícios genéricos do sistema
docs/           Arquitetura e modelo de dados
```
