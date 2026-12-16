# auth

Login e cadastro com Supabase Auth (e-mail/senha), guarda de rotas
(`/login`, `/cadastro`, rotas protegidas) e contexto de sessão
(`AuthProvider` + `useAuth`). Multiusuário por baixo, mesmo com um único
usuário no início: toda tabela tem `user_id` + Row Level Security.

Se a confirmação de e-mail estiver ligada no Supabase Auth, o cadastro
mostra a tela "confirme seu e-mail" e o login só funciona após o clique
no link. Sem as variáveis do Supabase no ambiente, o app mostra uma tela
explicativa em vez de quebrar.
