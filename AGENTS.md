AGENTS.md — FRED (GUIA VINCULANTE PARA PESSOAS E AGENTES)

Este arquivo vale para qualquer sessão de trabalho no repositório Fred. Em caso de
conflito entre a conversa informal e este arquivo, este arquivo vence. Em caso de
conflito entre este arquivo e a pasta docs/, a pasta docs/ vence, exceto nas regras
de processo descritas aqui.

1. LEITURA OBRIGATÓRIA E ORDEM DE LEITURA

1.1 Antes de qualquer alteração, leia, nesta ordem:

a) AGENTS.md, este arquivo.
b) docs/00-visao-e-regras.txt.
c) docs/02-arquitetura-aplicacao.txt.
d) docs/03-arquitetura-infra-dados.txt.
e) O documento específico da área tocada: 01 para negócio, 04 para interface,
   05 para esteira SCRUM, 06 para integrações, 07 para PWA, 08 para operação,
   10 para arquitetura de UX e UI, 11 para workspaces e submódulos, 12 para
   brainstorm e anotação rápida, 13 para pendências e review de PR, 14 para
   configuração assistida, 15 para conversas por workspace e 16 para papéis
   dos agentes.

1.2 A pasta rascunhos/ é material legado congelado.

a) Nenhum agente lê rascunhos/ por iniciativa própria, nem para "entender o
   histórico", nem para desempatar decisão.
b) A leitura de rascunhos/ só acontece quando o PO pedir explicitamente, por
   exemplo: "leia rascunhos/LEGADO-SPECS.md".
c) Mesmo quando pedida, a leitura é informativa. O conteúdo de rascunhos/ não é
   contrato, não é fonte de verdade e não pode justificar decisão.
d) Proibido copiar Markdown, links, formatação ou nomenclatura de rascunhos/ para
   docs/, para o código ou para a interface.

1.3 Fonte de verdade: docs/ e este AGENTS.md. O histórico de decisões fica em
docs/HISTORICO-DECISOES.txt e não deve ser lido durante a execução normal, a não
ser que o PO peça.

1.4 Idioma:

a) Interface, mensagens de erro, documentação e respostas de voz em português do
   Brasil.
b) Código, nomes de funções, tipos, tabelas, rotas, variáveis de ambiente e
   mensagens de commit em inglês.
c) Não misture os dois idiomas no mesmo artefato.

2. O QUE É O FRED

2.1 Fred é uma aplicação web instalável (PWA) de dono único. O PO opera projetos
de software por voz ou por texto, vê o trabalho dos agentes em tempo real, compara
protótipos, prioriza o portfólio, revisa mudanças e promove versões.

2.2 O Fred tem dois modos operacionais, alternáveis a qualquer momento:

a) Modo voz em cascata: microfone aberto apenas enquanto o PO segura o botão;
   STT transcreve, o LLM pensa e o TTS fala. O botão Parar interrompe fala,
   raciocínio e gravação. Palco visual abre sob demanda para diff, gráfico,
   kanban, protótipo, anexos, tópicos, workspaces e ajustes.
b) Modo texto: interface completa com conversa, árvore de projetos, atividade
   e configurações. O OpenHands é executor interno; o PO não precisa abrir a
   interface dele.

2.3 O que o Fred não é:

a) Não é um editor de código.
b) Não substitui o OpenHands; usa o OpenHands como executor interno quando
   FRED_OPENHANDS_URL está configurada.
c) Não faz deploy automático de beta ou produção.
d) Não guarda segredo de fornecedor no navegador.
e) Não é multiusuário nesta versão.

3. REGRAS DE PRODUTO INEGOCIÁVEIS

3.1 O PO decide a política. O PM pode executar o merge quando a tarefa permite
pm; o PO executa o merge quando a tarefa exige po. Promoção de versão e deploy
em beta/produção continuam atos do PO.

3.2 Trabalho em checkpoints curtos e Pull Request em draft.

a) A cada aproximadamente dez minutos de trabalho, o agente faz um checkpoint:
   stage apenas arquivos da tarefa, commit, push da branch e criação ou
   atualização de um Pull Request em modo draft.
b) O script de referência é scripts/checkpoint.sh. Ele nunca faz merge, nunca
   marca o PR como pronto e nunca faz deploy.
c) O PR permanece em draft até o trabalho estar pronto para merge. O PM marca
   como pronto e executa o merge quando a política permitir; senão, o PO
   executa.
d) Comentários de review no PR fazem parte da conversa. Se o PR for de
   brainstorm, responda no próprio PR; se for de código, responda e aplique a
   correção na mesma branch.
e) O deploy continua manual e explícito. Merge em branch não publica nada. Alfa
   pode ser automático pelo pipeline do projeto; beta e produção exigem pedido
   e aprovação do PO.

3.2.1 O checkpoint não autoriza commit de segredo, banco local, upload,
node_modules, build ou artefato de deploy. O script bloqueia esses caminhos.

3.2.2 Se o repositório ainda não tem remote ou branch de trabalho, o agente
registra o bloqueio, faz commit local quando possível e pede ao PO o destino do
PR. Nunca faz force push.

3.3 Nada silencioso. Toda ação relevante vira evento auditável no painel de
atividade e, quando possível, mensagem de voz.

3.4 Voz primeiro, texto sempre. Toda ação essencial tem caminho por voz e caminho
por texto. Se o microfone falhar, o modo texto continua funcionando.

3.5 Instalação do PWA sempre acessível dentro do configurador, seção Aplicativo.
A tela de voz e a barra superior não exibem botão de instalar. Não esconda esse
caminho dentro do configurador.

3.6 Integrações abstratas são obrigatórias. Todo fornecedor externo entra por um
port e por um adapter. O domínio e a interface não conhecem nomes de fornecedor.
Trocar Gemini por OpenAI, GitHub por GitLab ou Linear por Jira não pode exigir
mudança em caso de uso.

3.6.1 DeepSeek é a primeira escolha para raciocínio e conversa. Gemini, OpenAI e
Grok entram como alternativa, para visão de imagens e para voz. O configurador
mostra DeepSeek primeiro e tem ação de prioridade.

3.6.2 Voz em cascata é o padrão. O modo live é experimental e só pode ser
ativado pelo configurador. A cascata usa STT, LLM e TTS separados e o microfone
abre apenas durante a fala do PO. Antes de enviar áudio ao STT, remova silêncio
de borda e encurte pausas longas; se a limpeza falhar, envie o original.

3.6.3 Toda configuração de fornecedor, modelo, chave e URL entra pelo
configurador. Não criar campo de segredo em outro lugar.

3.7 Segredo nunca no repositório. Chaves ficam em variáveis de ambiente, em
Secret do Kubernetes ou em arquivo local ignorado pelo Git. O catálogo público de
provedores nunca devolve chave, token ou segredo.

3.8 Documentação em texto plano. Ver seção 10.

3.9 Prompt longo vira tópicos.

a) Pedido acima de aproximadamente 800 caracteres é dividido em tópicos antes
   de chegar ao LLM.
b) O PO discute um tópico por vez; o brainstorm é o fluxo que mais usa isso.
c) Ao fim de cada tópico, a documentação consolidada é atualizada no idioma em
   que o PO está falando. Se o projeto mantém segundo idioma, a tradução
   acontece apenas no commit final e apenas nas linhas alteradas.
d) Nenhuma decisão pode existir apenas na conversa. Se não está em docs/ ou no
   PR, não está preservada.

3.10 Anexos.

a) Documentos, imagens e vídeos podem ser enviados no brainstorm e na
   prototipação.
b) Texto é extraído; imagem entra no contexto quando o modelo tem visão; vídeo
   fica disponível para prévia e citação.
c) O limite padrão é 25 MB por arquivo, configurável no configurador. Colar
   arquivos no campo da conversa envia o arquivo, mostra um chip e o inclui na
   próxima mensagem ao LLM; colar texto continua sendo texto.
d) Anexo não é segredo. Nunca envie credencial em anexo.
e) O canvas de protótipo pode gerar um protótipo a partir dos anexos. Sem LLM,
   o fallback local é obrigatório; HTML gerado é sanitizado e servido em sandbox.

3.11 Workspaces e submódulos.

a) Workspace é um clone raso de um repositório raiz Git, feito dentro de
   DATA_DIR/workspaces, com o link HTTPS ou SSH informado pelo PO.
b) Submódulos são repositórios adicionados dentro do clone do projeto raiz.
c) O workspace ativo alimenta o diff. Sem workspace, o diff fica vazio; nenhum
   dado de exemplo é exibido.
d) O Fred pode ser workspace de si mesmo enquanto o projeto Fred estiver em
   desenvolvimento. Esse workspace é temporário e o PO o remove ao concluir.

3.12 Uso de LLMs por horário.

a) A programação é um JSON versionado com timezone, defaultProvider e rules de
   faixa horária, provedor e motivo.
b) O servidor resolve a faixa pela hora local antes de escolher o LLM. Se o
   provedor não tiver chave, mantém o ativo com fallback.
c) O assistente replanejar uso de llms pesquisa o catálogo público do
   OpenRouter, cai para a tabela local se a consulta falhar, gera uma sugestão e
   só grava depois da aprovação do PO.
d) O assistente não envia token, chave ou configuração secreta ao LLM.

3.13 Configurações e alternância de modo.

a) O botão de configurações aparece apenas no modo texto. Um comando de voz que
   peça ajustes muda para o modo texto e só então abre o configurador.
b) O botão de alternância de modo é apenas um ícone, com rótulo acessível.
c) O modo voz trabalha com um workspace ativo por vez. O comando "usar workspace
   nome", "alternar workspace" ou "qual workspace está ativo" troca ou informa.

3.14 Laya para escolhas simples.

a) Laya é um decisor HTTP externo, opcional. O Fred usa /v1/systemone para
   escolher workspace ambíguo e classificar intenção simples. Laya só pode
   transformar em ação uma mensagem que comece com comando explícito; frase
   conversacional nunca abre canvas por classificação do Laya.
b) Sem LAYA_URL, ou se o Laya não responder, o Fred usa as regras locais.
c) O Fred nunca envia chave de LLM ao Laya; envia apenas o pedido e as opções.
d) O laya-serve roda no namespace fred em http://laya-serve:8000, com o
   checkpoint multilingual e cache em /srv/fred/laya.

3.15 OpenHands automático.

a) Se FRED_OPENHANDS_URL estiver definida, o runtime OpenHands é selecionado
   automaticamente.
b) Na inicialização em produção, o Fred sonda candidatos conhecidos de OpenHands
   e grava a URL se encontrar um serviço saudável.
c) A instância OpenHands roda na teintinu-net em openhands.teintinu.com/canvas,
   namespace openhands, com chave em openhands-env.
d) O Fred cria conversas no OpenHands por POST /api/openhands/conversation,
   com a chave de sessão e o LLM ativo do Fred no servidor.
e) Cada conversa do Fred é vinculada automaticamente a uma conversa interna do
   OpenHands, com o histórico de projeto filtrado e o workspace ativo. O PO
   resolve tudo pela conversa do Fred; não há aba nem iframe do OpenHands.
   Pedidos acionáveis são decididos pelo PM e repassados ao OpenHands; o
   resultado volta para a conversa do Fred.
f) Sem serviço encontrado, o runtime local permanece e o Fred informa que o
   OpenHands não está configurado.
g) O workspace ativo é montado no OpenHands no mesmo caminho do host e a
   conversa usa esse caminho, não /projects.

3.16 Brainstorm como conversa.

a) Toda conversa nova nasce como brainstorm. A primeira mensagem define o tipo:
   brainstorm ou trabalho.
b) Comando operacional no início da primeira mensagem, como mostrar o diff,
   abrir o kanban, revisar um PR ou enviar ao OpenHands, muda o tipo para
   trabalho.
c) O botão Brainstorm da barra lateral foi removido.
d) O ícone ao lado da aba Conversa e o popover mostram o estado: brainstorm
   aguardando resposta, trabalhando, ticket, PR ou ociosa.
e) Uma conversa de brainstorm continua no assunto dela. Depois da primeira
   mensagem, a fala não abre canvas nem vira comando operacional; o PM responde
   com o histórico e sem ações. Para outro assunto, abra outra conversa.
f) O PM mapeia features, capacidades e hipóteses automaticamente e as mostra em
   árvore à esquerda, sem exigir valor de negócio fechado.
g) Cada feature abre uma conversa própria com entendimento completo e continua
   como brainstorm de ideias, críticas, recomendações e sugestões.
h) A árvore permite conversar, confirmar e abrir o PR da feature, revisar o PR,
   fechar, deixar para depois, reabrir e excluir a feature draft. Fechar não
   encerra a conversa do brainstorm.
i) A criação de feature é automática e não existe ação manual no popover.
j) Concluir brainstorm abre a especificação em PR apenas para features sem PR
   individual e mantém a conversa; excluir descarta as alterações.

3.17 Conversa entre voz e texto.

a) A fala do modo voz e a conversa do modo texto usam o mesmo histórico
   persistido em conversation_messages.
b) O histórico de voz aparece no modo texto com o rótulo voz.
c) Quando o PO se corrige, a decisão final é gravada como uma mensagem
   consolidada, sem apagar a fala original.
d) O Fred só considera a conversa continuada quando o texto e a voz apontam
   para o mesmo histórico do servidor.

3.18 Notificações de tarefa.

a) Tarefa concluída ou bloqueada gera evento no SSE /api/notifications.
b) O PWA usa a notificação do sistema quando o PO autoriza. No celular, a
   notificação aparece na central do PWA instalado enquanto o Fred estiver em
   segundo plano.
c) Sem permissão ou com o Fred fechado, o evento não vira notificação do
   sistema; o painel de atividade continua registrando.

3.19 Login GitHub e escopos.

a) O Fred aceita login pelo GitHub via OAuth App, com escopos read:user,
   user:email, repo, project e read:org. Quando o OAuth App está configurado,
   o Fred aceita apenas login GitHub; o código de acesso existe só para o
   primeiro acesso e para configurar o app.
b) O token do login fica cifrado no SQLite e serve para commit, push, issues,
   milestones e projects.
c) Sem repo, project ou read:org o login é recusado; o código de acesso continua
   como fallback.
d) GITHUB_TOKEN continua aceitando token manual para o mesmo conjunto de
   operações.

3.20 Sincronismo de LLM com OpenHands.

a) O OpenHands usa o mesmo provedor de LLM ativo no Fred, não um DeepSeek fixo.
b) Ao salvar configuração, mudar a programação horária ou iniciar, o Fred
   sincroniza modelo, chave e base URL via /api/settings.
c) POST /api/openhands/conversation usa o provedor ativo no momento da criação
   da conversa.

3.21 Kanban e brainstorm por workspace.

a) Cada tarefa do kanban guarda workspace_id e workspace_name.
b) O estado e as rotas de criar, mudar status e remover tarefas usam o workspace
   ativo.
c) Brainstorm e kanban nunca misturam workspaces diferentes.

3.22 Sincronização em tempo real.

a) GET /api/live abre um SSE autenticado para atualizações de estado.
b) Troca de workspace, tarefas, brainstorm, configuração e conversa geram
   eventos com areas e o cliente atualiza a tela aberta sem recarregar.
c) Duas sessões ou dispositivos veem a mesma troca de workspace e o mesmo
   kanban/brainstorm em tempo real, como um documento compartilhado.
d) A sincronização é de estado, não edição colaborativa caractere a caractere.

3.23 Pendências e review de PR.

a) "resolver pendências" fala as tarefas abertas por prioridade e permite
   concluir, pular ou revisar.
b) Review de PR usa a URL da tarefa, mostra uma mudança por vez e fala um resumo
   humano sem números de tarefa nem código literal.
b.1 O review identifica o artefato como código, especificação, arquitetura ou
   protótipo e aplica critérios próprios. A explicação e a resposta usam esses
   critérios, sem misturar exigências de código com documento ou protótipo.
c) O merge só é permitido quando todas as mudanças carregadas foram aprovadas;
   diff parcial mantém o merge bloqueado.
d) A revisão persiste aprovações, notas e posição no SQLite.

3.24 Entrada e troca de workspace.

a) O Fred trabalha com um workspace ativo por vez.
b) Na entrada de uma sessão nova com mais de um workspace, o Fred mostra o
   seletor de workspace. Sem workspace ativo, o seletor também aparece.
c) O seletor permite ativar por toque no modo texto e a voz aceita "usar
   workspace nome", "ativar workspace nome" ou "escolher workspace".
d) A troca atualiza diff, tarefas, brainstorm e pendências para o workspace
   ativo.

3.25 Configuração assistida.

a) O configurador tem Assistente, JSON, Aplicativo e Sessão. Não há uma tela
   para cada campo.
b) O assistente explica o estado, interpreta pedidos como voz ao vivo com Gemini
   e aponta a chave e o link oficial quando falta autorização.
c) O assistente nunca envia chave ao LLM. Mudança sem chave não é aplicada.
d) A aba JSON é o estado efetivo dos campos usados; segredos aparecem como ***.
e) Custos por horário são pesquisados no catálogo público do OpenRouter.

3.26 Laya interno.

a) O laya-serve é interno ao cluster e o PO não precisa acessar o endereço.
b) O configurador mostra o estado e testa o Laya pelo servidor do Fred.
c) /api/laya/proxy aceita apenas /health e /v1/systemone.

3.28 Conversas por workspace.

a) Cada workspace tem suas conversas; a barra lateral mostra a lista do
   workspace ativo.
b) O título da conversa é criado a partir da primeira mensagem do PO. Toda
   conversa nova começa como brainstorm; a primeira mensagem operacional vira
   trabalho.
c) O status working aparece como ponto verde pulsando e é compartilhado por
   SSE; ao terminar volta para idle. No modo texto, um balão Pensando mostra
   linhas de andamento animadas até a resposta final.
d) Não existe botão Resolver. A conversa vira ticket ao criar tarefa e vira PR
   ao receber URL de pull request ou abrir review.
e) A conversa é removida automaticamente quando a tarefa vinculada conclui, o
   PR é mergeado, todas as pendências terminam ou o PO pede para encerrar.
f) Cada conversa tem conversation_id próprio; voz e texto usam o mesmo
   histórico. tasks e review guardam conversation_id.
g) O texto digitado e os anexos selecionados são salvos em localStorage por
   workspace e conversa; refresh, troca de conversa ou de workspace restauram o
   rascunho. Enviar a mensagem remove o rascunho.

3.32 Coordenação e execução.

a) O Fred é o único assistente do PO, de uso pessoal e dono único.
b) O Fred decide, mantém conversa, workspace, skills e histórico; o OpenHands
   executa em segundo plano.
c) Cada conversa faz uma coisa. O PM pode abrir tarefas delegadas sem conversa
   com o PO; elas podem rodar em paralelo.
d) O OpenHands pode criar branch, commit e PR, mas nunca aprova, faz merge, cria
   tag ou faz deploy. A aprovação é do Fred ou do PO no GitHub.
e) O PR pode conter código, especificação de brainstorm, documento de
   arquitetura ou protótipo descartável; a revisão é por artefato, não só por
   diff de código.
f) O DeepSeek Harness é avaliado como cérebro/planejador alternativo, atrás da
   mesma porta de execução; não substitui o OpenHands nesta fase.
g) Qualidade do agente é a prioridade; custo é a segunda.

3.42 Documento de produto do brainstorm.

a) Todo brainstorm mantém um documento vivo com nome, resumo, visão, objetivos,
   papéis, problemas, soluções possíveis, regras, leitura técnica, restrições,
   métricas, riscos, pesquisas, pontos em aberto, decisões, glossário e próximos
   passos.
b) O documento é atualizado automaticamente após cada resposta e pode ser
   editado no popover em Documento. A edição manual prevalece.
c) Concluir o brainstorm usa o documento para gerar o SPEC/PRD; cada PR de
   feature usa o documento e os detalhes da feature.
d) O documento não substitui as features nem o histórico da conversa.

3.41 Diff e exclusão de conversa.

a) O popover lista as alterações da conversa, incluindo worktrees, features e
   tarefas.
b) Excluir a conversa remove mensagens, jobs, worktrees, branches, tarefas e
   features draft.
c) Features ativas e PRs já abertos não são apagados; PRs são avisados.
d) Depois de excluída, a conversa não altera mais nada.

3.40 Comentários de trecho.

a) O PO pode selecionar trechos de mensagens próprias e antigas.
b) O trecho comentado ganha destaque e o comentário abre em popover.
c) Textarea vazio remove; texto preenchido salva automaticamente.
d) Os comentários ficam no localStorage por conversa.
e) Comentários pendentes seguem com a próxima mensagem.
f) O LLM recebe o trecho, o comentário e a mensagem original no contexto.

3.39 Deploy.

a) Alfa e automatico apos merge; beta e producao sao pedidos manuais do PO.
b) Beta pode receber tudo homologado e elegivel em alfa ou apenas features
   escolhidas.
c) Producao usa o mesmo artefato homologado em beta, sem rebuild.
d) A homologacao e manual, com pendencia, conversa, checklist e evidencias.
e) Feature reprovada gera bloqueio; a conversa pode faze-la voltar a qualquer
   fase.
f) Ha rollback automatico em falha de smoke test e manual por pedido do PO.
g) O PO sempre ve o plano e confirma antes de beta e producao.

3.38 Implementação.

a) Um PR por issue, uma branch por issue e um worktree isolado.
b) PRs independentes podem rodar em paralelo.
c) O PM executa o merge quando a tarefa permite pm e os checks estão verdes; o
   PO executa o merge quando a tarefa exige po.
d) O PR contém instruções de teste local e só sai do draft com testes e build
   verdes.
e) Branch e worktree são removidos automaticamente após o merge, para qualquer
   PR.
f) O Fred pode criar repositório no GitHub, com branch protection e workflow
   inicial; o programador documenta e ajusta GitHub Actions.
g) Falta de decisão bloqueia a tarefa e gera pendência; a fase não muda
   automaticamente.
h) Arquiteto, QA, Backend e Frontend entram como papéis; o desenvolvimento vem
   por skills de linguagem, banco, framework, testes e deploy.

3.37 Planejamento.

a) A fonte do planejamento é o GitHub Issues, sem arquivos de plano e sem PR de
   planejamento.
b) A issue de planejamento fechada como concluída aprova e inicia a execução;
   fechada como não planejada cancela.
c) O plano aprovado autoriza a execução. O checkbox define se o PM ou o PO
   executa o merge. O PR contém instruções de teste local.
d) A aprovação cria milestone, issues, tarefas, conversas e pendências.
e) Falta de decisão usa blocked/blocked:decision e vira pendência; pode voltar
   a qualquer fase, inclusive brainstorm.
f) O PO define prioridade; o PM propõe a ordem técnica.

3.36 Arquitetura.

a) A arquitetura é sequencial: problema, solução, infraestrutura e consolidação
   da feature.
b) O problema formaliza o que será resolvido; a solução define como; a
   infraestrutura define onde e como roda.
c) A solução inclui domínio em TypeScript, testes em Bun, portas, contratos,
   modelo lógico de dados, repositórios e workspace-deps.yaml.
d) A consolidação da feature gera index.html, dependencies.svg e
   architecture.yaml; o merge libera o planejamento da feature.
e) A consolidação do workspace é gerada em lote a partir dos fragmentos das
   features e não bloqueia o planejamento individual.
f) Cada etapa tem PR e pendência próprios. O PR não precisa de draft; o merge
   ocorre depois da aprovação na conversa.

3.35 Brainstorm e especificação.

a) O brainstorm é exploratório e investigativo: entender, expandir, criticar,
   comparar alternativas, pesquisar e ampliar possibilidades. Não consolidar,
   não priorizar e não declarar feature consolidada durante a conversa.
b) Toda feature, capacidade ou hipótese percebida aparece na árvore, mesmo sem
   confirmação e mesmo vaga; a extração cobre a conversa inteira e não tem
   limite artificial de três.
b.1) O PM não pede para cortar, abandonar ou adiar escopo. Se o PO quer tudo, o
   escopo completo é válido; o PM organiza dependências, riscos e sequência.
c) A feature draft nasce quando uma capacidade ou hipótese é percebida, não
   quando o valor de negócio já está fechado. Ela pode ser alterada, dividida
   ou removida durante a conversa; confirmação é uma decisão posterior.
d) Uma conversa pode terminar com nenhuma, uma ou várias features. Sem feature,
   não há arquivo em docs/.
e) A feature fica draft até o merge. O índice docs/features/INDEX.txt registra a
   identificação e a fase depois do merge.
f) A documentação é de features, com especificação consolidada e histórico
   separado. O nível A e o glossário entram no mesmo PR quando mudarem.
g) O brainstorm mantém um mapa leve de repositórios; o grafo detalhado pertence
   à arquitetura.
h) Ao concluir, o Fred cria uma branch a partir de main, grava as especificações,
   traduz as linhas alteradas quando houver segundo idioma e abre um PR draft.
i) O merge é o portão de saída. Depois dele, cada feature avança para
   prototipação e o PM cria tarefas, delega e avisa o PO quando o PR de
   protótipos estiver pronto.
j) O agente nunca aprova nem faz merge do próprio PR.

3.34 PRs, branch e brainstorm.

a) A branch exibida é a branch cadastrada no workspace; não é escolha do PM.
b) O painel de pendências lista tarefas e PRs abertos, com draft, base, head e
   dependência entre PRs.
c) Brainstorm de refactor não é bloqueado por PR e não cria branch. A branch de
   execução só nasce quando o PO manda executar.
d) Se a branch ativa for head de um PR aberto, uma execução que dependa dela é
   bloqueada até o PR ser resolvido; o Fred explica qual PR e qual dependência.
e) O domínio de leitura deve ser main; enquanto o workspace estiver em uma
   branch de trabalho, o Fred precisa dizer isso e mostrar a cadeia de PRs.

3.33 Tarefas delegadas.

a) O PM pode dividir um pedido amplo em até quatro tarefas independentes.
b) Cada tarefa vira um registro em agent_jobs, um worktree isolado e uma
   conversa interna do OpenHands; a conversa principal acompanha.
c) O agente executa sem conversa com o PO e devolve o resultado para a conversa
   principal.
d) O worktree fica em DATA_DIR/workspaces/<workspace>/worktrees/job-<id> e a
   branch em agent/job-<id>-<titulo>.
e) O status vai de queued para running e termina em done ou error.
f) O OpenHands pode criar PR, mas não aprova, faz merge, cria tag ou faz deploy.
g) Ao concluir uma tarefa com mudanças, o Fred copia as mudanças para um
   worktree de PR, commita, empurra a branch e abre o PR em draft usando o token
   GitHub do PO. Sem mudanças, não abre PR. Sem token ou com push recusado,
   preserva o worktree e informa o motivo.
h) O PR contém o tipo do entregável e volta para a conversa; o popover oferece
   revisão no Fred.

3.31 Análise do workspace pelo PM.

a) Em brainstorm, refactor, arquitetura, documentação, skills, bug ou análise,
   o Fred lê o workspace ativo antes de responder: git, arquivos, docs, skills,
   símbolos do código e histórico recente da conversa.
b) O contexto é limitado e não inclui segredos; documentação, skills e estrutura
   bastam para decidir sem pedir checkout, anexos ou arquivos ao PO.
c) O PM organiza por áreas nomeadas, não por números; decide o que a
   documentação permite. Faz pergunta apenas quando ela desbloqueia o próximo
   passo e não pede priorização nem corte de escopo.
d) Skills locais seguem .agents/skills/nome/SKILL.md. O Fred inclui as skills
   encontradas no contexto.

3.30 Ciclo de vida da conversa.

a) status idle, working, ticket e PR; resolvida é removida.
b) Criar tarefa com conversationId marca ticket; URL de PR ou review marca PR.
c) Tarefa concluída, PR mergeado, pendências concluídas ou pedido explícito do
   PO removem a conversa automaticamente.
d) A lista mostra ticket e PR; o cabeçalho mostra o estágio atual e o ícone
   abre um popover enxuto com tipo, título, estado, papel, ticket, PR e ações.
   Workspace, GitHub e execução ficam no painel do workspace.

3.29 Papéis dos agentes.

a) PM é o papel padrão. DBA, UX, UI, PD, SecOps, SRE, DE, DS e DA são papéis
   especialistas.
b) O texto do PO define o papel; sem indicação, a conversa mantém o papel
   anterior. Em brainstorm o papel é PM, mesmo que o texto mencione segurança,
   infraestrutura, banco ou interface.
c) Cada mensagem do agente guarda o papel e mostra prefixo, avatar colorido e
   tooltip com nome e missão.
d) Mensagens do agente ficam à esquerda; mensagens do PO ficam à direita.
e) GET /api/roles devolve o catálogo sem segredo.

3.27 Publicar.

a) Publicar ou publique significa executar git add, git commit, git push e o
   deploy manual em https://fred.teintinu.com.
b) Publicar não inclui merge, marcar PR como pronto, force push nem promoção de
   beta.
c) O deploy usa scripts/deploy-k8s.sh com versão alfa explícita.

4. ARQUITETURA E FRONTEIRAS

4.1 O projeto segue Clean Architecture com quatro camadas conceituais:

a) Domínio: entidades e regras puras. Não importa adapters nem infraestrutura.
b) Casos de uso: orquestram domínio e ports. Não conhecem fornecedor.
c) Ports: contratos de integração e de persistência.
d) Adapters e infraestrutura: implementam os ports com fornecedor real.

4.2 Regra de dependência: as setas apontam para dentro. Domínio e casos de uso não
importam src/providers/, src/server.ts ou bun:sqlite. O adapter pode importar o
domínio; o domínio não importa o adapter.

4.3 Todo fornecedor tem quatro elementos obrigatórios:

a) Um descriptor com id, rótulo, capacidade, disponibilidade, motivo e
   documentação.
b) Uma implementação do contrato da capacidade.
c) Um teste que prove disponibilidade e ausência de segredo no catálogo público.
d) Uma variável de ambiente documentada em docs/06-integracoes-abstratas.txt.

4.4 Stack e restrições deliberadas:

a) Backend em Bun e TypeScript, com bun:sqlite. Sem ORM.
b) Frontend em HTML, CSS e JavaScript puros, servido pelo próprio backend. Sem
   etapa de build no frontend nesta fase.
c) Sem dependências npm no backend nesta fase. Adicionar dependência exige
   justificativa no histórico e aprovação do PO.
d) OpenHands é runtime externo, integrado por URL. Não empacote o OpenHands
   dentro do Pod do Fred nesta fase.
e) Voz padrão é cascata: reconhecimento, LLM e síntese separados. O microfone
   abre apenas durante a fala e o botão Parar interrompe tudo.
f) Chaves e modelos ficam no configurador, cifrados no SQLite. A interface só
   informa se o campo está configurado.

4.5 Um arquivo, uma responsabilidade. Não crie arquivo "util" genérico. Se o
arquivo passar de aproximadamente 900 linhas, proponha divisão ao PO.

5. ESTRUTURA DE ARQUIVOS

+ fred/
  + AGENTS.md                      Regras vinculantes (este arquivo)
  + README.txt                     Índice curto
  + docs/                          Fonte de verdade em texto plano
  | + 10-arquitetura-ux-ui.txt     Sistema de design e experiência
  | + 11-workspaces.txt            Workspaces, raiz e submódulos
  | + 12-brainstorm.txt            Anotação rápida e sessões de brainstorm
  | + 13-pendencias-e-review.txt   Pendências, review de PR e merge
  | + 14-configuracao-assistida.txt Configuração por LLM e JSON dinâmico
  | + 15-conversas-por-workspace.txt Conversas, status e remoção
  | + 16-papeis-dos-agentes.txt Papéis, avatares e tooltips
  | + 17-tarefas-delegadas.txt Tarefas paralelas, worktrees e agent_jobs
  | + 19-arquitetura.txt Fases de arquitetura, consolidação e PRs
  | + 20-planejamento.txt Planejamento no GitHub, tarefas e aprovação
  | + 21-implementacao.txt PRs, branches, worktrees e skills
  | + 22-deploy.txt Alfa, beta, producao, homologacao e rollback
  + rascunhos/                     Material legado, leitura só sob pedido
  + src/
  | + config.ts                    Leitura de ambiente e defaults
  | + auth.ts                      Sessão assinada, código do dono, throttle
  | + store.ts                     SQLite, tabelas e consultas
  | + settings.ts                  Configurador cifrado e schema de campos
  | + attachments.ts               Upload, extração de texto e contexto
  | + prototypes.ts                Geração, sanitização e sandbox
  | + workspaces.ts                Clone da raiz e submódulos Git
  | + topics.ts                    Divisão de prompt longo em tópicos
  | + voice.ts                     STT/TTS em cascata e descritores
  | + router.ts                    Intenção de voz/texto para ações
  | + workspace.ts                 Diff, métricas e protótipos
  | + server.ts                    HTTP, rotas, auth, estáticos, fallback
  | + providers/
  |   + types.ts                   Ports e tipos de provedor
  |   + registry.ts                Catálogo, seleção, adapters e fallbacks
  + public/
  | + index.html                   Shell do PWA
  | + app.css                      Estilos dos dois modos
  | + app.js                       Estado, voz, orbe, canvas, instalação
  | + login.html, login.js         Entrada do dono
  | + manifest.webmanifest         Manifesto do PWA
  | + sw.js                        Service worker
  | + offline.html                 Fallback offline
  | + icons/                       Ícones 192, 512, maskable, Apple
  + tests/                         Testes bun:test
  + deploy/kubernetes.yaml         Namespace, Deployment, Service, Ingress
  + deploy/Dockerfile.runtime      Imagem bun com git
  + scripts/deploy-k8s.sh          Deploy manual e verificável
  + scripts/build-runtime-image.sh Imagem de runtime com git
  + scripts/checkpoint.sh          Commit, push e PR draft a cada ~10 min
  + data/                          SQLite, anexos e estado local (ignorado)

6. CONTRATOS INTERNOS E ROTAS

6.1 Capacidades abstratas: voice, llm, runtime, scm, issues.

6.2 Endpoints públicos: /health, /ready, /manifest.webmanifest, /sw.js,
/login, /app.css, /app.js, /icons/.

6.3 Endpoints protegidos por sessão: /api/state, /api/config (GET e PUT),
/api/providers, /api/providers (POST), /api/integrations/test,
/api/teintinu/test, /api/attachments (GET, POST e DELETE),
/api/attachments/:id/content, /api/prototypes, /api/prototypes/generate,
/api/prototypes/:id/content, /api/prototypes/:id (DELETE), /api/workspaces,
/api/workspaces/:id/sync, /api/workspaces/:id/active,
/api/workspaces/:id/repos, /api/workspaces/:id/repos/:repoId (DELETE),
/api/workspaces/:id (DELETE), /api/voice/config,
/api/voice/stt, /api/voice/tts, /api/voice/session, /api/diff, /api/metrics,
/api/command, /api/features/:id/priority, /api/versions, /api/deploy/promote,
/api/events, /api/openhands/status, /api/llm-schedule,
/api/llm-schedule/suggest, /api/llm-schedule/prices, /api/laya/test,
/api/openhands/conversation, /api/openhands/configure,
/api/brainstorms, /api/brainstorms/:id, /api/brainstorms/:id/notes,
/api/brainstorms/:id/close, /api/conversation, /api/live, /api/notifications,
/api/pending, /api/pending/complete, /api/pending/skip,
/api/review/start, /api/review/:id, /api/review/:id/approve,
/api/review/:id/explain, /api/review/:id/note, /api/review/:id/ask,
/api/review/:id/merge, /api/config/json, /api/config-assistant,
/api/laya/proxy, /api/roles, /api/conversations, /api/conversations/:id,
/api/conversations/:id/status, /api/conversations/:id/resolve,
/api/conversations/:id/brief, /api/conversations/:id/brief/refresh,
/api/conversations/:id/openhands,
/api/tasks,
/api/tasks/:id/status, /api/tasks/:id (DELETE).

6.4 Toda resposta de erro usa JSON com code, error e, quando aplicável,
recovery. Nunca devolva pilha de erro ao cliente.

6.5 O comando de voz sempre devolve intenção, resposta falada, resposta escrita e
lista de ações. O cliente nunca inventa ação; ele executa a lista.

7. ESTADO E DADOS

7.1 SQLite em DATA_DIR/fred.db com WAL. Tabelas: settings, features, tasks,
events, versions, attachments, generated_prototypes, workspaces e
workspace_repos, product_briefs, product_brief_versions, brainstorm_sessions,
brainstorm_notes, conversations,
conversation_messages, pending_sessions, review_sessions, review_files e
review_notes. conversations tem agent_role, openhands_conversation_id, openhands_url e
openhands_updated_at; conversation_messages tem conversation_id e agent_role.
Anexos ficam em
DATA_DIR/uploads, protótipos em DATA_DIR/generated e clones em
DATA_DIR/workspaces.

7.2 O banco nasce vazio. Não há seed, features, tarefas, eventos, versões,
métricas ou protótipos de exemplo. O diff usa o clone do workspace ativo; sem
workspace, a interface mostra estado vazio com o caminho para criar um.

7.3 Nunca apague data/ de produção. Backup antes de migração.

8. SEGURANÇA

8.1 Acesso por código do dono, comparado em tempo constante, com cookie assinado
por HMAC, HttpOnly, SameSite Lax e validade de 30 dias.

8.2 Throttle de tentativas por IP. Em produção, FRED_ACCESS_CODE é obrigatório;
o servidor se recusa a subir sem ele.

8.3 Cabeçalhos de segurança obrigatórios: CSP, nosniff, frame-ancestors,
permissions-policy e HSTS em produção.

8.4 Segredos de fornecedor ficam no servidor. Chaves do configurador são
cifradas com AES-256-GCM no SQLite. O cliente recebe apenas token efêmero de
sessão de voz, quando o provedor exigir, e nunca recebe chave gravada.

8.5 Nunca registre áudio do PO. A transcrição existe apenas em memória do
navegador e, no servidor, apenas o texto do comando é registrado como evento.

9. DESENVOLVIMENTO, TESTES E ACEITE

9.1 Comandos:

a) bun run dev — servidor local em 127.0.0.1:17010.
b) bun test — testes unitários e de integração HTTP.
c) bun run build — bundle do servidor em build/server.js.
d) bun run start — executa o servidor local.

9.2 Antes de entregar:

a) bun test passa.
b) bun run build passa.
c) A rota /health responde 200.
d) Login, modo voz em cascata, parar, anexos, tópicos, configurador, modo
   texto, workspaces, programação de LLMs, notificações, canvas, instalação e
   offline foram verificados.
e) Documentação afetada foi atualizada em docs/.
f) Evento de histórico registrado com data e hora reais.
g) Pull Request em draft existe e foi atualizado com o checkpoint.

9.3 Não use qualquer, nem desative checagem de tipo para "fazer passar". Sem
teste, a tarefa não está pronta.

10. REGRAS DE DOCUMENTAÇÃO

10.1 Documentação nova é sempre texto plano com extensão .txt, sem Markdown.
Proibido usar asterisco, cerquilha, crase e colchete de link.

10.2 Diagramas e tabelas são desenhados apenas com caracteres ASCII.

10.3 Tópicos usam numeração hierárquica: 1, 1.1, 1.1.1. Enumerações internas
usam letras minúsculas seguidas de fecha parêntese: a), b), c). Proibido hífen
ou ponto como marcador de lista.

10.4 A documentação consolidada em docs/ reflete apenas o estado atual, escrita
como se o sistema sempre tivesse sido assim. Nada de "antes era", "talvez" ou
"descartado".

10.5 Toda mudança de decisão entra em docs/HISTORICO-DECISOES.txt com data,
hora, o que mudou e o motivo.

10.6 Este arquivo AGENTS.md é a exceção de nome, não de formato: seu conteúdo é
texto plano, sem sintaxe Markdown.

10.7 Atualização contínua. A documentação é atualizada durante a conversa, no
idioma em que a pessoa está falando, ao fim de cada tópico ou decisão. Não
acumule várias decisões para o fim do trabalho.

10.8 Prompt longo. Ver 3.9. Divida em tópicos, discuta um por vez e registre
cada decisão antes de passar ao próximo.

11. FEATURE FLAGS, TAGS E VERSÕES

11.1 A fonte de verdade de versão é a Git tag semântica: vX.Y.Z, vX.Y.Z-alpha.N,
vX.Y.Z-beta.N.

11.2 Toda funcionalidade nova nasce protegida por flag nomeada no formato
ff.nome-da-mudanca.

11.3 Alfa sobe automático a partir de merge na branch de integração. Beta e
produção são promoções manuais do PO.

11.4 package.json não controla versão de lançamento. APP_VERSION vem da tag
injetada no deploy.

12. DEPLOY E OPERAÇÃO

12.1 Produção: https://fred.teintinu.com no cluster k3s de teintinu-net.

12.2 Namespace fred. Deployment fred. Imagem fred-runtime:1.3-git, que é a
imagem Bun com git instalado. Bundle em hostPath /srv/fred no nó
srv1550081.hstgr.cloud. SQLite e workspaces em /srv/fred/data.

12.3 Deploy é manual: scripts/deploy-k8s.sh. O script não executa Git, não faz
commit e não publica por merge.

12.4 Verificação obrigatória após deploy: rollout concluído, /health 200 em
HTTPS e login funcionando.

12.5 Rollback: kubectl rollout undo deployment/fred no namespace fred, seguido de
verificação de /health.

13. PROIBIÇÕES

13.1 Proibido ler rascunhos/ sem pedido explícito do PO.

13.2 Proibido expor chave, token, código de acesso ou segredo em log, tela, teste
ou documentação.

13.3 Proibido prometer deploy, merge ou aprovação que não aconteceu.

13.4 Proibido usar Markdown na documentação, inclusive em comentários de arquivo
.txt.

13.5 Proibido instalar dependência, trocar stack ou mover arquitetura sem pedido
do PO.

13.6 Proibido apagar dados de produção.

13.7 Proibido marcar tarefa como pronta sem teste e sem evidência.

13.8 Proibido fazer merge, marcar PR como pronto, fazer force push ou publicar
deploy sem pedido explícito do PO.

14. CHECKLIST FINAL DE ENTREGA

a) Li a documentação obrigatória.
b) Não li rascunhos/ sem pedido.
c) Mantive domínio isolado de fornecedor.
d) Adicionei teste para o comportamento novo.
e) Rodei bun test e bun run build.
f) Atualizei docs/ e HISTORICO-DECISOES.txt no idioma da conversa.
g) Verifiquei o PWA instalável e o fallback offline.
h) Verifiquei voz em cascata, botão Parar, anexos, workspaces, programação de
   LLMs, notificações e configurador.
i) Não commitei segredo.
j) Atualizei o PR em draft com o checkpoint.
k) Informei ao PO o que está pronto, o que é demonstrativo e o que falta.
