---
name: brainstorm
description: Conduzir brainstorm e consolidar a especificação em PR, sem branch durante a conversa.
---

# Brainstorm

1. Toda conversa nova começa como brainstorm.
2. O brainstorm edita uma especificação em rascunho a cada mensagem. O rascunho
   não cria branch.
3. O PM conduz a conversa, registra decisões, alternativas e dúvidas em aberto.
4. A branch só nasce quando o PO conclui o brainstorm e a conversa já contém
   contexto suficiente.
5. Ao concluir, o Fred cria uma branch a partir de main, grava a especificação em
   docs/brainstorm, traduz as linhas alteradas se o projeto mantiver segundo
   idioma e abre um PR em draft.
6. O PR de brainstorm é um artefato de especificação; a revisão usa os critérios
   de especificação.
7. O agente nunca aprova nem faz merge do próprio PR.
