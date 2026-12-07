AGENTS.md — FRED RECOMECADO

1. ESTADO ATUAL

1.1 O Fred anterior foi descartado. Nao existe codigo de aplicacao, banco,
teste, build, deploy ou artefato ativo neste repositorio.

1.2 A pasta docs/archive/ contem o material anterior. Ela e inativa, serve
apenas como referencia e nao e fonte de verdade.

1.3 O novo projeto comeca do zero. Toda decisao nova deve ser registrada em
docs/ ativo, em Markdown, no idioma da conversa.

2. PROXIMO PRODUTO

2.1 O Fred sera um coordenador do DeepSeek Harness (DH) no Kubernetes.

2.2 O DH executara em Deployment proprio, com imagem Python, SDK oficial e
wrapper HTTP interno.

2.3 Fred e DH compartilham workspaces e sessoes.

2.4 O conceito de conversa por thread foi descartado. O trabalho acontece em
sessoes.

2.5 Cada sessao tem tipo, branch, worktree, session do DH e comentarios em
fila.

2.6 O primeiro tipo de sessao e brainstorm.

2.7 Brainstorm so altera arquivos em product/.

2.8 Se product/ estiver vazia, criar PRD.md, SPEC-DOMAIN.md,
SPEC-IMPLEMENTATION.md e SPEC-INFRASTRUCTURE.md.

2.9 O PO seleciona trechos de arquivos ou da resposta do DH, cria comentarios e
envia a lista ao DH.

2.10 A resposta do DH e exibida com diff por arquivo, incluindo novos,
modificados e excluidos.

2.11 O fim da sessao descarta o worktree ou faz commit, push e PR.

2.12 OpenHands, design system e o modelo anterior de artefatos foram removidos.

3. PROCESSO

3.1 Trabalhar em passos pequenos, um por vez, com confirmacao do PO quando a
decisao mudar o produto.

3.2 Nao implementar fases futuras sem pedido explicito.

3.3 Nao importar codigo, banco, artefatos ou decisoes da pasta archive/.

3.4 O repositorio comeca vazio de codigo. Cada novo arquivo precisa de
justificativa no passo corrente.

3.5 Nao usar OpenHands.

4. SKILLS

4.1 Os skills locais ficam em .agents/skills/.

4.2 Eles descrevem o processo de trabalho e nao substituem as decisoes deste
arquivo.

5. SEGURANCA

5.1 Segredo nunca entra no repositorio.

5.2 A chave DeepSeek fica em Secret do Kubernetes.

5.3 O DH nao e exposto publicamente.

6. ENTREGA

6.1 Antes de considerar uma etapa pronta, provar o comportamento com teste ou
evidencia verificavel.

6.2 Nao prometer deploy, commit ou PR que nao aconteceu.
