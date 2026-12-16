# Deploy no Cloudflare Pages

O HojeEuTreinei é publicado como site estático (SPA/PWA) no Cloudflare Pages,
conectado a este repositório do GitHub.

## Configuração do projeto Pages

- **Nome do projeto:** `hoje-eu-treinei`
- **Branch de produção:** `main-dev`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Root directory:** `/` (raiz do repositório)

## Variáveis de ambiente (Production e Preview)

| Variável                 | Valor                       |
| ------------------------ | --------------------------- |
| `VITE_SUPABASE_URL`      | URL do projeto Supabase     |
| `VITE_SUPABASE_ANON_KEY` | anon public key do Supabase |

As duas são públicas por design. Quem protege os dados é o Row Level
Security. A `service_role` key nunca entra no Pages.

## SPA fallback

`public/_redirects` contém `/* /index.html 200`, para rotas como `/fichas`
e `/login` funcionarem ao abrir ou recarregar direto nelas.

## Depois do primeiro deploy

1. No Supabase, em **Authentication → URL Configuration**, defina a
   **Site URL** como a URL `*.pages.dev` do projeto e adicione a mesma URL
   em **Redirect URLs**. Sem isso, links de confirmação de e-mail apontam
   para `localhost`.
2. Abra a URL no celular e instale o PWA (menu do navegador →
   "Adicionar à tela inicial").
3. Cada push na `main-dev` gera um novo deploy de produção. Outras branches
   geram preview deployments.
