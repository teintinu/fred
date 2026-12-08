FRED

Fred é o coordenador de sessões do DeepSeek Harness.

Estado atual:

a) shell web com header, conteúdo e sidebar;
b) workspaces com clone e submodules;
c) sessões brainstorm com branch e worktree;
d) documentos product/*;
e) fila de comentários;
f) envio ao DH;
g) resposta e diff;
h) descarte ou commit/push/PR.

Serviços no k8s:

- fred-coordinator: interface e API;
- dh: DeepSeek Harness.

URL:

https://fred.teintinu.com

Desenvolvimento:

  bun test
  bun run build
  bun src/server.ts

Variáveis principais:

  DATA_DIR
  FRED_ACCESS_CODE
  FRED_SESSION_SECRET
  DH_URL
  DH_TOKEN
  GitHub: conecte pela interface ou configure GITHUB_TOKEN no Secret fred-env
         para push, PR e repositórios privados.

O banco novo fica em DATA_DIR/fred-coordinator.db.

Verificado em produção, incluindo repositório privado e PR:

- login por código;
- clone de repositório público;
- sessão brainstorm com worktree;
- fila de comentário;
- envio ao DH real;
- resposta e diff em product/PRD.md. Os worktrees ficam dentro de
DATA_DIR/workspaces/worktrees para o DH aceitar o mesmo caminho.
