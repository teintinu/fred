---
name: refactoring
description: Refatorar preservando comportamento, com testes e mudanças pequenas.
---

# Refatoração

1. Estabeleça a linha de base: testes atuais, comportamento observável e arquivos
   afetados.
2. Não misture refactor com mudança de produto na mesma alteração.
3. Faça mudanças pequenas, verificáveis e reversíveis.
4. Preserve contratos públicos e adicione testes de caracterização quando faltar
   cobertura.
5. Rode bun test e bun run build após cada bloco relevante.
6. Atualize a documentação consolidada quando a decisão ou o contrato mudar.
