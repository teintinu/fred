---
name: clean-architecture
description: Manter as fronteiras entre domínio, casos de uso, ports e adapters.
---

# Arquitetura limpa

1. Domínio e casos de uso não importam adapters, HTTP, SQLite ou fornecedor.
2. Fornecedor entra por port e adapter; trocar provedor não muda o caso de uso.
3. Regras de dependência apontam para dentro.
4. Um arquivo tem uma responsabilidade; acima de aproximadamente 900 linhas,
   proponha divisão.
5. Prefira composição a condicionais por fornecedor espalhadas.
