# Configuração do Supabase

Passo a passo para criar o projeto remoto do HojeEuTreinei e aplicar o schema.

## 1. Criar o projeto

No [dashboard do Supabase](https://supabase.com/dashboard):

1. **New project** na sua organização.
2. Nome: `hoje-eu-treinei`
3. Database password: gere uma forte e guarde no seu gerenciador de senhas.
   Ela **não** vai para o repositório nem para o front-end.
4. Região: **South America (São Paulo)** (`sa-east-1`), a mais próxima.
5. Plano: **Free**.

> Atenção ao limite do plano Free: projetos gratuitos podem pausar após
> cerca de uma semana de baixa atividade e não têm backup automático.
> O uso regular do app (registrar treinos) mantém o projeto ativo, e a
> exportação JSON/CSV do MVP é a rede de segurança dos dados.

## 2. Aplicar migration e seed

### Opção A — SQL Editor (sem instalar nada)

1. Abra **SQL Editor** no projeto.
2. Cole e execute o conteúdo de
   [`supabase/migrations/0001_initial_schema.sql`](../supabase/migrations/0001_initial_schema.sql).
3. Depois cole e execute [`supabase/seed.sql`](../supabase/seed.sql)
   (33 exercícios genéricos do sistema; idempotente, pode rodar de novo).

### Opção B — Supabase CLI

```bash
supabase link --project-ref <project-ref>
supabase db push
psql "<connection-string>" -f supabase/seed.sql
```

O `<project-ref>` aparece na URL do dashboard e em
**Project Settings → General**.

## 3. Ligar o front-end

Em **Project Settings → API**, copie:

- **Project URL** → `VITE_SUPABASE_URL`
- **anon public key** → `VITE_SUPABASE_ANON_KEY`

Essas duas são públicas por design: quem protege os dados é o Row Level
Security. A **service_role key nunca** vai para o front-end, para o
repositório ou para variáveis `VITE_*`.

Localmente, crie um `.env.local` (ignorado pelo git) a partir do
[`.env.example`](../.env.example). No Cloudflare Pages, cadastre as mesmas
variáveis nas configurações do projeto.

## 4. Auth

- **Authentication → Providers → Email**: habilitado (login por e-mail/senha
  no MVP).
- **Authentication → URL Configuration**: `Site URL` com a URL de produção
  do Cloudflare Pages quando existir; em desenvolvimento,
  `http://localhost:5173`.
- O cadastro cria automaticamente uma linha em `public.profiles` via trigger
  da migration inicial.

## 5. Verificação rápida

No SQL Editor:

```sql
select count(*) from public.exercises where user_id is null; -- 33
select tablename, rowsecurity from pg_tables
where schemaname = 'public' order by tablename; -- tudo true
```
