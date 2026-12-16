# Arquitetura — HojeEuTreinei

Registro das decisões do MVP e dos porquês. O modelo de dados em si está
em [`DATA_MODEL.md`](DATA_MODEL.md).

## Visão geral

```text
Celular (PWA instalado)
  React + TypeScript + Vite
  ├─ TanStack Query ....... cache de dados do servidor
  ├─ Dexie/IndexedDB ...... ficha/sessão em cache + fila pending_mutations
  └─ Workbox .............. app shell em cache (abre sem internet)
        │  HTTPS (anon key + JWT do usuário)
        ▼
Supabase
  ├─ Auth ................. login
  ├─ Postgres + RLS ....... dados, com "só o dono acessa" em toda tabela
  └─ RPC .................. operações transacionais (iniciar sessão, importar)
        ▲
Cloudflare Pages .......... hospeda o front (deploy a partir do GitHub)
```

Não há backend próprio no MVP: o front fala direto com o Supabase, e a
segurança vem do Row Level Security, não de esconder chaves.

## Decisões

### React + Vite como PWA, não Next.js/Astro

O app é uma ferramenta logada, mobile-first e interativa o tempo todo.
SSR/SEO não importam aqui, e um SPA/PWA simplifica o offline e o deploy
estático na Cloudflare Pages. Astro é ótimo para sites de conteúdo; para
registrar série a série na academia, React direto é mais simples.

### Supabase sem backend próprio (por enquanto)

Postgres de verdade, Auth e RLS prontos, custo zero no plano free e
migrations versionadas no repositório. Um backend em Spring Boot é a
zona de conforto do autor e pode entrar depois — por exemplo, como API
pública para integração com agentes de IA — mas no MVP ele só adicionaria
hospedagem e operação sem resolver nenhum problema real do produto.
Alternativas pontuais: Supabase Edge Functions para lógica que precise
rodar no servidor.

### Offline mínimo, sincronização simples

A parte difícil do projeto não é o framework: é registrar treino sem
internet e sincronizar depois sem duplicar nem perder dados.

- O Supabase é a fonte da verdade.
- O celular guarda cache (ficha atual, sessão ativa) e uma fila de
  mutações pendentes no IndexedDB (`pending_mutations`, via Dexie).
- IDs de sessão/exercício/série são UUIDs **gerados no cliente**, então
  reenviar uma mutação é idempotente.
- Ao voltar a conexão, a fila é drenada em ordem.
- Conflitos complexos de múltiplos dispositivos ficam fora do MVP: o uso
  inicial é de uma pessoa, num celular.

### Ficha versionada, sessão copiada

Editar a ficha nunca altera o histórico: cada edição relevante vira uma
nova `plan_version`, e iniciar um treino copia a prescrição para uma
sessão com snapshots (nome do exercício, séries-alvo etc.). A cópia é uma
função transacional no Postgres (`start_workout_session`), assim como
será a importação de ficha: ou faz tudo, ou não faz nada.

### Importação como contrato

A ficha entra por JSON (e depois Markdown) validado com Zod
(`src/domain/plan-import.ts`, com `formatVersion`). Isso serve para
importar à mão, exportar de volta e, no futuro, para um agente de IA
gerar/ajustar fichas sem acesso direto ao banco. Cada importação fica
registrada em `import_batches` com payload, origem e erros.

### UI

Tailwind CSS v4 (plugin do Vite) + componentes próprios no estilo
shadcn/ui (`src/components/ui`), mobile-first e tema escuro. Formulários
com React Hook Form + Zod; gráficos com Recharts; estado de servidor com
TanStack Query.

## Riscos conhecidos e mitigações

### Supabase free pausa projetos parados

Projetos gratuitos podem ser pausados após cerca de uma semana de baixa
atividade. Registrando treinos várias vezes por semana isso não deve
acontecer; depois de uma viagem longa, pode ser preciso retomar o
projeto no painel do Supabase (há janela de restauração). Limites do
free na época da decisão: 500 MB de banco, 50 mil usuários ativos/mês,
1 GB de arquivos, 5 GB de egress e até 2 projetos ativos — folga de
sobra para uso pessoal.

### Sem backup automático no free

Mitigação em duas frentes: exportação JSON/CSV faz parte do MVP e dumps
periódicos do banco podem ser agendados depois. Os dados nunca devem
ficar presos no Supabase.

### RLS é a proteção real

A anon key vai no front-end e é pública por design. Portanto:

- Toda tabela de usuário tem RLS habilitado com policy "só o dono"
  (`user_id = auth.uid()`), inclusive tabelas filhas.
- Exercícios do sistema (`user_id` nulo) são apenas legíveis.
- A `service_role` key nunca entra no front-end nem no repositório.
- FKs compostas `(id, user_id)` impedem que um registro filho aponte
  para um pai de outro usuário, mesmo com bug no front.

## Qualidade

- TypeScript strict, ESLint e Prettier desde o esqueleto.
- Vitest para lógica (ex.: schema de importação) e componentes.
- Playwright entra quando existirem fluxos críticos (login, iniciar
  sessão, registrar série) para testar de ponta a ponta.
