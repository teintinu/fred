FRED — RECOMECO

O Fred anterior foi descartado.

Estado atual:

a) o repositorio nao tem codigo de aplicacao;
b) nao existe banco novo;
c) docs/archive/ preserva o material antigo apenas como referencia inativa;
d) os skills locais continuam em .agents/skills/;
e) o proximo passo e desenhar e implementar o Fred coordenador do DeepSeek
   Harness no Kubernetes.

Direcao confirmada:

a) DH em Deployment proprio no mesmo cluster;
b) imagem Python com o SDK do DH e wrapper HTTP;
c) mesma chave e modelo DeepSeek do Fred;
d) Fred e DH com os mesmos workspaces e sessoes;
e) sessoes com tipo, branch e worktree;
f) primeiro tipo: brainstorm;
g) brainstorm edita apenas product/;
h) comentarios em fila, enviados juntos ao DH;
i) diff por arquivo e fim de sessao com descarte ou commit/push/PR.

O proximo passo deve ser um unico passo pequeno e verificavel.


ESTADO DO PASSO ATUAL

O contrato do servico DH foi criado em docs/00-dh-service.md.

Imagem fred-dh:0.1.0 construida e importada no cluster. Deployment dh esta
Running e /health responde 200.

Implementado em dh/:

a) wrapper HTTP com execucao assincrona;
b) Dockerfile;
c) testes unitarios do contrato.

Implementado em deploy/:

a) Deployment e Service do DH.

O Fred ainda nao foi criado. A proxima etapa e construir a imagem, criar o
Secret dh-env e aplicar o Deployment.
