/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Este arquivo nao e fonte de verdade do Fred. O conteudo abaixo foi
   preservado como referencia historica do produto anterior (documentacao
   em Markdown, gerada antes da especificacao V6.0).
   Regras:
     a) o agente nao le esta pasta por iniciativa propria;
     b) nao editar, nao citar como contrato e nao copiar Markdown daqui;
     c) a fonte de verdade atual esta em docs/ e AGENTS.md.
   Origem: fred-ws/fred/docs/adr/0000-spike-resultados.md
   ============================================================ */

# ADR 0000 — Resultados dos spikes de fundação

| Campo | Valor |
|---|---|
| Data | 2026-11-16 |
| Status | Aceito para a fundação; spikes pendentes marcados |
| Decisores | José Fernando Tolentino + agente |
| Relacionados | [PRD.md](../../PRD.md) · [SPECS.md](../../SPECS.md) · [PLAN.md](../../PLAN.md) |

> **Status em 2026-12-03:** histórico. As decisões de documento/PDF/Android foram substituídas pelo pivô do cockpit multi-projeto ([PRD 2.0](../../PRD.md), [SPECS 2.0](../../SPECS.md)). As evidências de DSH, DeepSeek e teintinu-net continuam válidas; onde este ADR divergir do SPECS, o SPECS vence.

## Contexto

Antes de implementar o Fred v3, era preciso provar que a arquitetura escolhida funciona fora do app desktop e que o ambiente teintinu-net está acessível. Este ADR registra o que foi verificado, o que ficou pendente e as consequências.

Nenhum segredo é registrado aqui. A chave DeepSeek e o Client ID Google estão em `.env.local` (gitignored), copiados de `~/dsv/cvv-mgp`.

---

## 1. DSH fora do app desktop — **validado**

### O que foi feito

- Instalação de `@deepseek-ai/dsh@0.2.2-rc.1` via npm em um diretório temporário.
- Execução do CLI com Node **24.21.0** (o runtime do app desktop, em modo Node), com `DSH_HOME` isolado.
- Boot do perfil ACP:

```bash
DSH_HOME=./dsh-home \
ELECTRON_RUN_AS_NODE=1 \
"/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  --expose-internals ./node_modules/@deepseek-ai/dsh/lib/bin.js \
  --profile acp --help
```

- Cliente ACP mínimo com `@agentclientprotocol/sdk`: `initialize` → `session/new` → `session/prompt`.

### Resultado

```text
[llm-deepseek-api-key] model listing from https://api.deepseek.com/models loaded 2 model(s), skipped 0 row(s)
connected protocol=1 caps={"mcpCapabilities":{"http":true},"promptCapabilities":{"image":false,"audio":false,"embeddedContext":false},"sessionCapabilities":{"close":{},"list":{},"resume":{}}}
session=897b41e6-fe12-449f-8b93-15d85ba2c4cf
ok
[stop] end_turn
```

- Protocolo ACP **1**.
- `mcpCapabilities.http = true` (MCP HTTP suportado).
- `sessionCapabilities`: `close`, `list`, `resume`.
- Prompt com a chave DeepSeek do repositório respondeu `ok` e `end_turn`.

### Consequências

- É viável usar o DSH como **motor de agentes** de um produto web, fora do Electron.
- O sidecar precisa de **Node 24.9+**; Bun continua sendo o runtime do produto.
- A integração será por **ACP stdio** + **MCP HTTP** em loopback.
- A versão será **pinada**; atualizar exige teste de contrato.
- Ainda falta validar:
  - chamada real de uma ferramenta MCP HTTP;
  - perfil customizado sem `bash`/`write`/`edit`;
  - `session/resume` após restart;
  - comportamento de permissões `session/request_permission`.

---

## 2. DeepSeek — **validado**

- `GET https://api.deepseek.com/models` com a chave do repositório retornou:
  - `deepseek-flash` — DeepSeek-V4.1-Flash, contexto 1.048.576, saída 393.216, esforço `low|high|max` (padrão `high`), entrada texto+imagem;
  - `deepseek-v4-pro` — DeepSeek-V4-Pro, contexto 1.048.576, saída 393.216, esforço `low|high|max` (padrão `high`), texto.
- A chave está em `.env.local` como `DEEPSEEK_API_KEY`; nunca é impressa em log.
- O DSH usa o transporte Anthropic Messages em `https://api.deepseek.com/anthropic`; o fallback direto pode usar o endpoint OpenAI-compatible.

### Consequências

- `deepseek-v4-pro` para síntese/edição complexa; `deepseek-flash` para opiniões, resumos e voz.
- O contexto de 1M é um teto, não um orçamento: o produto usa memória em níveis e orçamento de ~40k tokens por turno.
- Custo e latência serão medidos por turno/especialista.

---

## 3. Cluster teintinu-net — **acessível**

Acesso via container `teintinu-net-app-1` (SSH para o control plane):

```bash
docker exec teintinu-net-app-1 ssh -T \
  -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile=/data/ssh/known_hosts \
  -i /data/ssh/id_ed25519 \
  root@srv1550081.hstgr.cloud \
  '/usr/local/bin/k3s kubectl get nodes -o wide'
```

Nós observados:

| Host | Papel | IP interno | Versão |
|---|---|---|---|
| `srv1550081.hstgr.cloud` | control-plane | `187.124.248.88` | v1.36.5+k3s1 |
| `srv1159895.hstgr.cloud` | worker | `187.41.110.244` | v1.36.5+k3s1 |

- `ClusterIssuer/letsencrypt-prod` pronto.
- Ingress existentes: `auth.hoda5.com`, `ecovila.teintinu.com`, `net.teintinu.com`, `portal-cvv.teintinu.com`, `upr-explicacao.teintinu.com`.
- O padrão de deploy dos projetos irmãos usa o container do gerenciador para SSH; o Fred seguirá o mesmo padrão.

### Consequências

- Deploy do Fred em namespace `fred`, Ingress `fred.teintinu.com`, TLS `letsencrypt-prod`.
- O deploy será manual, por script, sem git automático.

---

## 4. DNS `fred.teintinu.com` — **pendente**

- Em 2026-11-16, `dig +short fred.teintinu.com A` não retornou registro e `curl https://fred.teintinu.com` falhou com `Could not resolve host`.
- É preciso registrar o projeto no gerenciador `net.teintinu.com` (catálogo) ou criar o A record para os IPs `187.124.248.88` e `187.41.110.244`.

### Consequências

- O deploy da Fase 7 depende dessa etapa manual.
- Até lá, o desenvolvimento usa `localhost`.

---

## 5. Google — **Client ID disponível; origem pendente**

- O repositório CVV contém `VITE_GOOGLE_CLIENT_ID` (client ID público, tipo Web). Foi copiado para `.env.local`.
- Não há **client secret** nem refresh token nos repositórios consultados; o fluxo escolhido (Google Identity Services / ID token) não exige secret no cliente.
- A origem `https://fred.teintinu.com` (e `http://localhost:5173`) precisa ser autorizada no Google Cloud Console.
- Recomendação: criar um **client OAuth dedicado do Fred** para não misturar consentimento/branding com o CVV.

### Consequências

- Login web e Android podem usar o mesmo Client ID Web, mas a origem precisa ser autorizada.
- Se a origem não for autorizada, o login falha antes de chegar à API.

---

## 6. Voz — **decisão corrigida e ampliada**

### 6.1 O que o DeepSeek oferece

Em 2026-11-13, o DeepSeek passou a oferecer **ASR** e **TTS** como APIs separadas, além das capacidades de texto:

| API | Endpoint | Streaming? | Português? | Observação |
|---|---|---|---|---|
| ASR | `POST /v1/tools/asr` | **Não** (arquivo completo) | **Sim** | 8 MiB / 120 s por requisição |
| TTS | `POST /v1/tools/tts` + WebSocket | Sim (texto em chunks) | **Não** | vozes `stella`/`tide`; idiomas zh/yue/en/ja/ko/ms/ar/id/th/vi |

**Não existe speech-to-speech em tempo real.** O modelo de texto continua no meio; a conversa por voz é composta.

### 6.2 Testes locais

- **ASR:** WAV pt-BR de 8,8 s gerado com a voz Luciana (macOS) → transcrição exata; latência total ~2,8 s (inclui upload). Bom fallback, não serve para “live”.
- **TTS:** a API gerou áudio WAV para uma frase em português, mas o round-trip TTS → ASR retornou `Hola este m teste en português dobra sim` — pronúncia instável. A documentação não lista português. **Não usar para pt-BR.**
- **DSH SenseVoice:** cobre zh/en/yue/ja/ko, não português. Também não é usado.

### 6.3 Decisão

- STT principal: **Web Speech API** / `SpeechRecognizer` (pt-BR).
- Fallback: **DeepSeek ASR** (pt-BR, em lote, ≤120 s) ou **Whisper** no servidor.
- TTS: **sistema** (Web Speech/Android) ou **Azure/ElevenLabs**; **não DeepSeek TTS** para pt-BR.
- “Live audio” de verdade exigiria provedor de voz em tempo real (OpenAI Realtime, Gemini Live, Azure Voice Live) ou composição própria com VAD/barge-in.

---

## 7. PDF e Android Auto — **pendentes**

- **PDF:** validar um template Typst com capa, sumário, figura, citação e referências no padrão ABNT; comparar com `abntyp`/`quati-abnt` e decidir.
- **Android Auto:** validar um app mínimo com `CarAppService`/categoria messaging no Desktop Head Unit (DHU), incluindo TTS e resposta por voz. Se o TTS do app não tocar no carro, usar notificação de mensagens com `CarAppExtender`.

---

## 8. Decisões registradas

| ID | Decisão | Status |
|---|---|---|
| AD-03 | DSH ACP como motor, com fallback direto | Aceita |
| AD-04 | Node 24 apenas para o sidecar DSH | Aceita |
| AD-05 | SQLite + filesystem canônico | Aceita |
| AD-06 | `document.json` canônico + Markdown derivado | Aceita |
| AD-08 | Typst para PDF | Aceita (validar template) |
| AD-10 | Voz nativa + ASR DeepSeek/Whisper; TTS nativo/Azure; não SenseVoice/TTS DeepSeek | Aceita |
| AD-11 | PWA + app Kotlin fino para Android Auto | Aceita (validar DHU) |
| AD-12 | Google ID token + allowlist | Aceita |

---

## 9. Pendências para o fim da Fase 0

- [ ] MCP HTTP tool call real.
- [ ] Perfil DSH sem ferramentas de escrita.
- [ ] `session/resume` após restart.
- [ ] Google web (origem autorizada) e Android.
- [ ] PDF ABNT de 5–10 páginas.
- [ ] Android Auto no DHU.
- [ ] DNS/TLS de `fred.teintinu.com`.

---

## 10. Referências externas

- Android for Cars — visão geral: <https://developer.android.com/training/cars>
- Testar apps para carros (DHU): <https://developer.android.com/training/cars/testing>
- Apps de comunicação no carro: <https://developer.android.com/design/ui/cars/guides/app-types/communications>
- Agent Client Protocol: <https://agentclientprotocol.com>
- Model Context Protocol: <https://modelcontextprotocol.io>
- DSH no npm: <https://www.npmjs.com/package/@deepseek-ai/dsh>
- Typst `abntyp`: <https://typst.app/universe/package/abntyp/>
- DeepSeek ASR: <https://api-docs.deepseek.com/guides/asr>
- DeepSeek TTS: <https://api-docs.deepseek.com/guides/tts>
- DeepSeek — suíte de APIs do app (2026-11-13): <https://api-docs.deepseek.com/news/news261113>

---

*Este ADR é evidência, não promessa. O que não foi testado está marcado como pendente.*
