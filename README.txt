FRED — COPILOTO DO PO

1. O QUE É

1.1 Fred é uma aplicação web instalável (PWA) de dono único para o Product Owner
operar projetos de software por voz ou por texto.

1.2 Dois modos, uma sessão:

a) modo voz: orbe reativo, microfone, transcrição e palco visual sob demanda;
b) modo texto: conversa completa, projetos, fila de features, atividade e aba
   com execução interna pelo OpenHands.

1.3 Em produção: https://fred.teintinu.com

1.4 O acesso é privado por código do dono. O código fica em .fred-secrets.env,
na máquina do operador, e no Secret fred-env do cluster.

2. O QUE DÁ PARA FAZER HOJE

2.1 Voz em cascata: segurar o microfone, falar, soltar e usar Parar para
interromper. Microfone aberto apenas durante a fala. O áudio é limpo de
silêncio antes de ir para o STT.

2.2 Falar ou escrever comandos como:

a) mostre o diff;
b) abra o kanban de features;
c) abra os gráficos;
d) abra os protótipos;
e) criar workspace;
f) coloque a feature de voz no topo;
g) promover versão v0.4.0-beta.1 para beta;
h) instalar aplicativo;
i) mudar para modo texto.

2.3 Trocar provedores no configurador, sem reiniciar e sem tocar em código:

a) voz em cascata: STT do navegador, OpenAI, Grok ou Gemini; TTS do navegador,
   OpenAI ou Gemini;
b) voz live experimental: navegador, Gemini Live, OpenAI Realtime, Grok Voice;
c) linguagem: DeepSeek (prioridade), OpenAI, Gemini, Grok, respostas locais;
d) runtime: local, OpenHands;
e) Git: GitHub, GitLab;
f) issues: GitHub, GitLab, Linear, Jira;
g) teintinu-net: URL e token.

2.4 Enviar documentos, imagens e vídeos no brainstorm e na prototipação e gerar
um protótipo a partir deles.

2.5 Enviar prompt longo: o Fred divide em tópicos e discute um por vez.

2.6 Instalar o PWA apenas pelo configurador, seção Aplicativo.

2.7 Continuar com o shell aberto quando a rede cai.

2.8 Criar workspace com o link Git do projeto raiz e adicionar submódulos dentro
dele. O workspace ativo alimenta o diff. O Fred também pode ser workspace de si
mesmo durante o desenvolvimento.

2.9 Replanejar uso de LLMs por faixa de horário. O assistente pesquisa o
catálogo público do OpenRouter, cai para a tabela local se a rede falhar, sugere
um JSON e só grava depois da aprovação. O servidor escolhe o provedor pela hora
local.

2.10 Trocar de workspace por voz: "usar workspace nome", "alternar workspace" ou
"qual workspace está ativo". O modo voz opera um workspace ativo por vez.

2.11 Ativar notificações de tarefa no configurador, seção Aplicativo.

2.12 Anotar rápido por voz: "anotar no workspace Fred: ideia". A anotação cria
ou continua um brainstorm persistente, visível no canvas Brainstorm.

2.13 O histórico de voz aparece no modo texto; correções como "ou melhor"
geram uma decisão consolidada.

2.14 O login é feito com GitHub, pedindo repo, project e read:org para
commit/push, issues, milestones e projects. Depois que o OAuth App está
configurado, o Fred aceita apenas login GitHub; o código de acesso serve só ao
primeiro acesso e à configuração.

2.15 O LLM do OpenHands acompanha o provedor ativo do Fred, inclusive mudanças
de chave, modelo e faixa horária.

2.16 Brainstorm e kanban são por workspace: cada quadro mostra apenas as sessões
e tarefas do workspace ativo.

2.17 Publicar ou publique significa git add, git commit, git push e deploy
manual em fred.teintinu.com; não inclui merge nem marcar o PR como pronto.

2.18 Sessões e dispositivos conectados recebem atualizações em tempo real por
SSE: workspace ativo, kanban, brainstorm, configuração e conversa.

2.19 "Resolver pendências" fala as tarefas abertas por prioridade. Review de PR
mostra uma mudança por vez, fala um resumo humano e só libera merge após todas
as aprovações.

2.20 Na entrada, o Fred pede a escolha do workspace quando há mais de um ou
nenhum ativo. A voz aceita "usar workspace nome", "ativar workspace nome" e
"escolher workspace".

2.21 O configurador é um assistente por LLM com JSON dinâmico. Ele explica a
configuração, orienta a obter chaves e pesquisa custos por horário.

2.22 O Laya é interno ao cluster; o configurador testa pelo servidor do Fred e
oferece um proxy restrito, sem exigir acesso ao endereço interno.

2.23 Cada workspace tem suas próprias conversas, com título automático, ponto de
trabalho e remoção automática ao resolver. A ativação de workspace fica dentro
da tela Workspaces, em um botão por workspace.

2.24 Cada resposta mostra o papel do agente, como PM, DBA, UX, UI, PD, SecOps,
SRE, DE, DS ou DA, com avatar e tooltip da missão. Mensagens do PO ficam à
direita e as do agente à esquerda.

2.25 Não há botão Resolver. A conversa vira ticket ou PR e é removida
automaticamente quando a tarefa conclui, o PR é mergeado, as pendências acabam
ou o PO pede para encerrar.

2.26 O OpenHands usa o workspace /projects registrado automaticamente pelo Fred.
O iframe é protegido pelo forwardAuth do Traefik, que valida a sessão do PO antes
de o static server injetar a chave de sessão.

2.27 Toda conversa nova é um brainstorm, a menos que a primeira mensagem comece
com um comando operacional. O botão Brainstorm foi removido. O ícone da aba
Conversa abre o popover de status, GitHub, OpenHands, ticket e PR.

2.28 Enquanto trabalha, o Fred mostra um balão Pensando com linhas de andamento
animadas até substituir pela resposta final.

2.29 O campo da conversa aceita colar arquivos. O arquivo é enviado ao servidor,
aparece como chip e segue junto da próxima mensagem para o LLM; texto colado
continua texto.

2.30 Com workspace ativo e sem features, a barra lateral diz que ainda não há
feature priorizada e aponta o Kanban; não pede para conectar um workspace.

2.31 O texto e os anexos selecionados no campo da conversa ficam em localStorage
por workspace e conversa. Refresh, troca de conversa ou de workspace restauram o
rascunho; enviar remove.

2.32 Uma frase conversacional não vira comando de canvas por classificação do
Laya. Só uma mensagem que comece com comando explícito pode abrir diff, kanban,
protótipos, ajustes ou workspace.

2.33 Em brainstorm, refactor ou análise, o Fred lê o workspace, a documentação,
as skills, a estrutura do código e o histórico da conversa antes de responder.
Ele não pede checkout, anexos ou arquivos que já estão no repositório.

2.34 Cada conversa do Fred é vinculada automaticamente a uma conversa interna do
OpenHands, com o histórico de projeto e o workspace ativo. O PO não abre o
OpenHands: pedidos acionáveis são decididos pelo PM, repassados ao executor e o
resultado volta para a conversa.

2.35 O PM pode dividir um pedido amplo em até quatro tarefas paralelas. Cada
tarefa usa um worktree isolado, uma branch própria e uma conversa interna do
OpenHands; o resultado volta para a conversa principal.

2.36 Ao concluir uma tarefa com mudanças, o Fred commita o worktree, empurra a
branch e abre o PR usando o token GitHub do PO. O PR volta para a conversa e pode
ser revisado no próprio Fred.

2.37 O review identifica o PR como código, especificação, arquitetura ou
protótipo e aplica critérios próprios para cada tipo.

2.38 O painel de pendências lista também os PRs abertos, com draft, base, head e
dependência. Brainstorm não abre branch; execução que depende de PR aberto é
bloqueada com explicação.

2.39 O brainstorm não cria feature no início. Quando o valor de negócio fica
claro, a feature nasce em draft e pode ser alterada, dividida ou removida. A
documentação é de features, com especificação consolidada e histórico separado,
e o índice fica em docs/features/INDEX.txt. Ao concluir, o Fred abre um PR draft
a partir de main; o merge libera a prototipação.

2.40 A arquitetura segue problema, solução, infraestrutura e consolidação da
feature. A consolidação do workspace gera YAML, SVG e HTML a partir dos
fragmentos das features e não bloqueia o planejamento individual.

2.41 O planejamento vive no GitHub Issues. A issue de planejamento fechada como
concluída aprova e inicia a execução. Todo PR de implementação exige aprovação do
PO e instruções de teste local.

2.42 Na implementação, cada issue tem PR, branch e worktree próprios. Todo PR
exige aprovação do PO no Fred ou no GitHub, contém instruções de teste local e
remove branch/worktree após o merge.

2.43 O deploy sobe automaticamente em alfa, homologa manualmente, promove beta
por pedido manual e producao por pedido manual. Beta e producao usam o mesmo
artefato imutavel.

2.44 A fundação do ciclo de vida registra feature draft, identificação F-NNN,
fase e vínculo com a conversa. As fases seguintes evoluem sobre essa base.

2.45 O planejamento cria issues filhas, tarefas e conversas quando a issue de
planejamento é fechada como concluída. O servidor sincroniza esse estado
automaticamente.

2.46 Uma conversa pode originar várias features draft. A primeira fica também no
campo feature_id da conversa; todas aguardam o merge da especificação.

2.47 O PR do brainstorm grava uma especificação por feature vinculada em
docs/features, mantendo o caminho draft até a ativação.

2.48 O protótipo da feature nasce como um único HTML com abas, cenários,
personas e escolha registrada.

2.49 O protótipo da feature é publicado em PR draft, atualizado para a
alternativa escolhida e marcado como pronto após a escolha.

2.50 A arquitetura da feature só começa depois do merge do PR do protótipo; a
escolha marca o PR como pronto.

2.51 A arquitetura publica problema, solução e infraestrutura em PRs separados,
na ordem, e exige merge das três antes do planejamento. A consolidação ainda
será ligada.

2.52 A consolidação da feature gera HTML, YAML e SVG em PR próprio; o
planejamento exige as três partes e a consolidação aprovadas.

2.53 A consolidação do workspace gera workspace-deps.yaml, dependencies.svg,
consolidation.lock.yaml e docs/architecture/index.html em PR próprio.

2.54 PRs de implementação carregam instruções de teste local; após o merge, o
Fred remove branch e worktree do job.

2.55 Releases guardam tag, ambiente, features, origem e homologação; a
promoção manual não executa rollout.

2.56 Release alfa move a feature para deploy; homologação de produção conclui a
feature.

2.57 Release alfa e beta criam tarefa de homologação; rollback fica registrado
com nota e data, sem rollout automático.

2.58 A proteção de branch exige aprovação, checks verdes e bloqueia force push.

2.59 Tarefas de implementação podem iniciar job próprio; o merge conclui a
tarefa e, quando todas terminam, a feature vai para deploy.

2.60 Planejamento aprovado inicia até quatro jobs independentes quando OpenHands
está configurado.

2.61 A visão do ciclo da feature agrega especificação, protótipo, arquitetura,
consolidação, planejamento, tarefas e releases.

2.62 Checkbox marcado permite merge automático pelo PM; desmarcado exige merge
do PO. A política global pode ser sobrescrita por .fred/config.yaml.

2.63 Tarefa de alto risco sem motivo bloqueia o planejamento; o PR mostra a
política e a origem do merge.

2.64 Brainstorm tem assunto travado: continuação não abre canvas nem executa
comando operacional.

2.65 O PO pode comentar trechos de mensagens; o comentário é destacado, salvo
localmente e enviado com a próxima mensagem, com o contexto original.

2.66 O brainstorm separa features automaticamente, mostra a árvore à esquerda e
abre uma conversa própria por feature com entendimento completo.

2.67 A árvore do brainstorm permite fechar, adiar, reabrir e excluir features
draft sem encerrar a conversa.

2.68 A conversa tem diff próprio e exclusão com descarte de mensagens, jobs,
worktrees, tarefas e features draft; features ativas permanecem.

2.69 O popover da conversa mostra só tipo, título, estado, papel, ticket, PR e
ações; dados de workspace ficam no workspace.

2.70 A feature é criada automaticamente e confirmada na árvore, com PR próprio
por feature; concluir brainstorm não exclui a conversa.

2.71 O brainstorm é exploratório e não consolida; features percebidas aparecem
na árvore e a consolidação só acontece por pedido do PO.

2.72 O brainstorm explora hipóteses sem priorizar ou cortar escopo; o papel é PM
e as possibilidades percebidas entram na árvore.

2.73 O brainstorm mantém um documento de produto editável (SPEC/PRD) com nome,
visão, objetivos, papéis, regras, riscos, pesquisas e próximos passos.

2.74 O Fred v2 inicia em /v2: shell por artefatos, documentos Markdown somente
leitura, revisão por threads, work items e renderizadores próprios.

2.75 O Fred é de uso pessoal e dono único. Cada conversa faz uma coisa; o PM pode
delegar tarefas sem conversa com o PO, inclusive em paralelo. O OpenHands pode
criar branch, commit e PR, mas nunca aprova, faz merge, cria tag ou faz deploy.
O PR pode conter código, especificação, documento de arquitetura ou protótipo. Tarefa
concluída ou bloqueada aparece na central de notificações do PWA enquanto o Fred
estiver em segundo plano.

3. O QUE AINDA É DEMONSTRATIVO

3.1 Nada. O banco nasce vazio, sem seed, features, tarefas, eventos, versões,
métricas ou protótipos de exemplo.

3.2 O diff usa o clone do workspace ativo. Sem workspace, o painel fica vazio e
oferece o caminho para criar um.

3.3 O modo live é experimental. A cascata está pronta e é o padrão.

3.3.1 Vídeo é armazenado e citado; a análise de vídeo ainda não existe.

3.3.2 O protótipo gerado a partir de anexo usa LLM quando há chave e um fallback
local navegável quando não há.

3.4 A ligação real com GitHub, Linear e Jira tem adapter e teste de conexão, mas
ainda não alimenta o kanban sozinha.

3.5 O assistente de LLMs usa o catálogo público do OpenRouter com fallback para
uma tabela local; confirme o preço no link antes de aprovar.

3.6 O laya-serve roda no namespace fred em http://laya-serve:8000, com o
checkpoint multilingual. O Fred usa /v1/systemone para escolhas simples e cai
nas regras locais se não houver resposta.

3.7 O OpenHands roda na teintinu-net em
https://openhands.teintinu.com/canvas, namespace openhands. O Fred seleciona o
runtime automaticamente e usa o OpenHands como executor interno, sem expor a
interface dele ao PO.

3.8 A lista completa está em docs/09-backlog-e-riscos.txt.

4. STACK

a) Backend: Bun 1.3 e TypeScript, sem dependências npm.
b) Banco: SQLite embutido, modo WAL.
c) Frontend: HTML, CSS e JavaScript puros, sem build no frontend.
d) PWA: manifesto, service worker, ícones, offline e atalhos.
e) Infra: Kubernetes k3s, Traefik, cert-manager e Let's Encrypt.
f) Runtime de agentes: OpenHands externo por URL.

5. RODAR LOCAL

5.1 Requisito: Bun 1.3 ou superior.

a) bun install
b) bun run dev
c) abrir http://127.0.0.1:17010

5.2 Em desenvolvimento, o código padrão é fred-dev. Em produção ele é
obrigatório e gerado no deploy.

5.3 Para apontar para um OpenHands local ou remoto:

a) FRED_OPENHANDS_URL=https://sua-instancia bun run dev

6. TESTES E BUILD

a) bun test
b) bun run build
c) bun run start

6.1 A suíte cobre autenticação, roteador de comandos, catálogo de provedores,
workspaces, protótipos e rotas HTTP.

7. DEPLOY

7.0 Checkpoints: scripts/checkpoint.sh faz commit, push e PR em draft sem
merge e sem deploy.

7.1 Primeiro DNS:

./scripts/dns-upsert.sh

7.2 Imagem de runtime com git para linux/amd64, apenas quando ainda não estiver
no nó:

./scripts/build-runtime-image.sh

7.3 Deploy completo:

./scripts/deploy-k8s.sh --version vX.Y.Z-alpha.N

7.4 Ensaio sem tocar no cluster:

./scripts/deploy-k8s.sh --dry-run

7.5 O deploy é manual, verifica /health e /ready por HTTPS e não executa Git.
Detalhes em docs/08-operacao-deploy.txt.

8. DOCUMENTAÇÃO

8.1 Ordem de leitura:

a) AGENTS.md;
b) docs/00-visao-e-regras.txt;
c) docs/01-arquitetura-solucao.txt;
d) docs/02-arquitetura-aplicacao.txt;
e) docs/03-arquitetura-infra-dados.txt;
f) docs/04-interface-dual-mode.txt;
g) docs/05-esteira-scrum.txt;
h) docs/06-integracoes-abstratas.txt;
i) docs/07-pwa-instalacao.txt;
j) docs/08-operacao-deploy.txt;
k) docs/glossario-negocio.txt;
l) docs/09-backlog-e-riscos.txt;
m) docs/10-arquitetura-ux-ui.txt;
n) docs/11-workspaces.txt;
o) docs/HISTORICO-DECISOES.txt, somente sob pedido.

8.2 A pasta rascunhos/ guarda o material legado congelado. Ela só é lida quando
o PO pedir explicitamente.

9. ESTRUTURA

+ fred/
  + AGENTS.md
  + README.txt
  + docs/
  + rascunhos/
  + src/
  + public/
  + tests/
  + deploy/kubernetes.yaml
  + deploy/Dockerfile.runtime
  + scripts/deploy-k8s.sh
  + scripts/build-runtime-image.sh
  + scripts/dns-upsert.sh
  + scripts/checkpoint.sh
  + .env.example

10. SEGURANÇA

10.1 Sessão por cookie HttpOnly assinado com HMAC.

10.2 Código do dono comparado em tempo constante, com limite de tentativas.

10.3 Nenhuma chave de fornecedor chega ao navegador.

10.4 Áudio não é persistido.

10.5 Cabeçalhos de segurança e CSP ativos.

11. SUPORTE

11.1 Logs: kubectl -n fred logs deploy/fred --tail=200

11.2 Health: https://fred.teintinu.com/health

11.3 Readiness: https://fred.teintinu.com/ready

11.4 Problemas comuns e correções: docs/08-operacao-deploy.txt, seção 11.
