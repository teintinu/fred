# FRED COORDENADOR

## 1. Estado

O Fred atual é uma aplicação Bun/TypeScript com shell web próprio.

Ele coordena sessões do DeepSeek Harness no Kubernetes.

## 2. Shell

O header contém:

- workspace ativo;
- botão de adicionar workspace;
- sessão atual;
- status da sessão;
- logout.

O conteúdo contém:

- abas Documento, Diff e Resposta do DH;
- seletor de arquivo;
- documentos renderizados em Markdown;
- diff unificado;
- resposta do DH.

A sidebar contém:

- sessões;
- criação de sessão;
- fila de comentários;
- envio ao DH;
- descarte;
- commit, push e PR.

## 3. Workspace

Adicionar workspace clona o repositório em:

```text
DATA_DIR/workspaces/<nome>-<sufixo>
```

O clone roda com submodules recursivos.

O workspace ativo é o contexto de novas sessões.

## 4. Sessão

O tipo inicial é `brainstorm`.

Cada sessão:

- cria uma branch `fred/brainstorm-<sufixo>`;
- cria um worktree em `DATA_DIR/workspaces/worktrees/session-<sufixo>`;
- inicializa submodules;
- garante os documentos em `product/`;
- recebe um `dshSessionId`.

Documentos iniciais:

```text
product/PRD.md
product/SPEC-DOMAIN.md
product/SPEC-IMPLEMENTATION.md
product/SPEC-INFRASTRUCTURE.md
```

## 5. Comentários

O PO seleciona um trecho do documento ou da resposta do DH.

O Fred abre o compositor com:

- arquivo de origem;
- trecho selecionado;
- resumo;
- comentário.

Cada item fica na fila e pode ser removido antes do envio.

O botão enviar manda a fila inteira ao DH, com o skill BRAINSTORM.

## 6. Execução no DH

O Fred chama:

```text
POST /v1/runs
```

com:

```json
{
  "workspace": "caminho do worktree",
  "sessionId": "fred-...",
  "prompt": "fila formatada",
  "skill": "conteúdo do skill"
}
```

Depois consulta `GET /v1/runs/<id>` até concluir.

A sessão fica `working` durante a execução e volta para `idle` ou `error`.

## 7. Diff

O Fred lê `git status --porcelain -uall` e `git diff` no worktree.

A lista de arquivos indica:

- novo;
- modificado;
- excluído.

O diff e a lista consideram apenas `product/`.

## 8. Encerramento

Descartar:

- remove o worktree;
- remove a branch;
- remove a sessão.

Finalizar:

- faz commit;
- faz push da branch;
- tenta criar PR no GitHub se `GITHUB_TOKEN` existir;
- marca a sessão como encerrada.

A sessão não apaga os documentos consolidados.

O fluxo completo foi validado com um repositório privado descartável: clone,
sessão, comentário, edição pelo DH, commit, push e PR.

## 9. Segurança

- login por código de acesso;
- cookie assinado;
- token interno do DH;
- DH não exposto publicamente;
- Markdown escapa HTML bruto;
- nenhuma credencial no repositório.

## 10. Limitações atuais

- clone de repositório privado usa o token do GitHub conectado ou o GITHUB_TOKEN;
- PR depende de conectar o GitHub pela interface ou configurar `GITHUB_TOKEN` no Secret `fred-env`;
- o token OAuth é guardado criptografado no banco local;
- o editor é somente leitura;
- o DH pode ser demorado e a sessão expira após 30 minutos de espera;
- não há histórico visual de versões fora do Git.
